package app.kurokawa.manga.store

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.RepoFault
import app.kurokawa.manga.index.Catalogue
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Libs
import app.kurokawa.manga.index.Listing
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.SourceEntry
import app.kurokawa.manga.index.Warning
import app.kurokawa.manga.net.age
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutorService

/** How a repository stands: its list as it was read last, and what went wrong the last time it was asked. */
class RepoState(val repo: Repo, val on: Boolean, val list: List<ExtensionEntry>, val at: Long, val fault: Fault?) { val count: Int get() = list.size }

/**
 * The repositories, the built-in ones and the reader's own, and their lists of extensions, kept on disk so that the section
 * opens without a network and without waiting. A list that cannot be read never replaces the good one that is there, nor
 * does one that has lost most of its extensions until it was the same half a day later; one that names another key stops
 * its repository until the reader has looked at it.
 */
class IndexStore(
    private val dir: File,
    private val builtIn: List<Repo>,
    private val reader: IndexReader,
    private val threads: ExecutorService,
    /** The entry as it goes on from the file that is here, when there is one that was found good. */
    private val kept: (ExtensionEntry) -> ExtensionEntry? = { null },
    private val fits: (ExtensionEntry) -> Boolean = { Libs.runs(it.lib) },
    /** What [kept] and [fits] go by, in one word: as long as it is the same, their answers are. */
    private val stand: () -> Any = { Any() },
    private val now: () -> Long = System::currentTimeMillis,
) {
    /** [left]: extensions that were in it once and are in use here. [held]: since when it answers with a list too short to be believed. */
    private class Known(val at: Long, val list: List<ExtensionEntry>, val left: List<ExtensionEntry> = emptyList(), val held: Long? = null)

    /** [had]: the packages in its list when the reader added it. */
    @Serializable private data class Own(val id: String, val name: String, val url: String, val key: String, val had: Set<String>? = null)
    /** [stopped]: the key a repository had when it began to name another one. [pins]: by package, the repository the reader wants it from. */
    @Serializable private data class Choice(
        val off: Set<String> = emptySet(), val own: List<Own> = emptyList(), val stopped: Map<String, String> = emptyMap(), val pins: Map<String, String> = emptyMap(),
    )

    private val choiceFile = File(dir, "_repos.json")
    private var choice: Choice
    private val known = HashMap<String, Known>()
    private val faults = HashMap<String, Fault>()
    /** Files that were not signed with their repository's key: another repository that has the extension is used. */
    private val distrusted = HashSet<Triple<String, String, Long>>()
    private var tried = 0L
    @Volatile private var built: Built
    private class Built(val catalogue: Catalogue, val stand: Any)
    /** How often everything was weighed: some thousand extensions each time. */
    @Volatile internal var builds = 0
        private set
    private val refreshing = Any()

    init {
        dir.mkdirs()
        choice = runCatching { json.decodeFromString<Choice>(choiceFile.readText()) }.getOrElse { Choice() }
        for (r in repos()) read(r)?.let { known[r.id] = it }
        // Added by an earlier version, which did not write down what was in it.
        if (choice.own.any { it.had == null && it.id in known }) choice = choice.copy(own = choice.own.map { o -> if (o.had == null) o.copy(had = known[o.id]?.list?.packages()) else o })
        built = build()
    }

    private fun repos(): List<Repo> = builtIn + choice.own.map { Repo(it.id, it.url, it.key, name = it.name, builtIn = false) }
    private fun on(): List<Repo> = repos().filter { it.id !in choice.off }
    private fun stopped(r: Repo) = choice.stopped[r.id] == r.key
    private fun List<ExtensionEntry>.packages() = mapTo(HashSet()) { it.pkg }

    /** What [r] has to give: its list, and what goes on although it is in there no more. */
    private fun of(r: Repo): List<ExtensionEntry> {
        val k = known[r.id] ?: return emptyList()
        val had = choice.own.firstOrNull { it.id == r.id }?.had
        val listed = if (stopped(r)) emptyList() else k.list.map { if (had == null || it.pkg in had) it else it.copy(late = true) }
        return listed + (if (stopped(r)) k.list + k.left else k.left).mapNotNull(kept)
    }

    private fun build(without: String? = null): Built {
        // (Before the weighing: what is found out meanwhile counts for the next one.)
        val at = stand()
        builds++
        return Built(Catalogue(on().filter { it.id != without }.map(::of), choice.pins, { Triple(it.repo.id, it.pkg, it.code) in distrusted }, fits), at)
    }
    private fun choose(c: Choice) { choice = c; choiceFile.replaceWith(json.encodeToString(c)); built = build() }

    fun catalogue(): Catalogue = built.catalogue

    /** As things stand now: weighed again when something was found out about a file since, which may have changed which one is the best. */
    fun again(): Catalogue = built.let { if (it.stand == stand()) it.catalogue else weigh() }
    @Synchronized private fun weigh(): Catalogue { if (built.stand != stand()) built = build(); return built.catalogue }

    /** The copy of [pkg] out of [repo] is used from now on, whatever the others have; without one the best is again. */
    @Synchronized fun pin(pkg: String, repo: String?) {
        if (repo != null && catalogue().copies(pkg).none { it.repo.id == repo }) throw Fault(FaultKind.GONE, "that repository does not have it")
        choose(choice.copy(pins = if (repo == null) choice.pins - pkg else choice.pins + (pkg to repo)))
    }

    @Synchronized fun isPinned(e: ExtensionEntry): Boolean = choice.pins[e.pkg] == e.repo.id

    @Synchronized fun ids(): Set<String> = repos().mapTo(HashSet()) { it.id }

    @Synchronized fun states(): List<RepoState> = repos().map { r ->
        RepoState(r, r.id !in choice.off, known[r.id]?.list.orEmpty(), known[r.id]?.at ?: 0, if (stopped(r)) faults[r.id] ?: IndexReader.keyChanged(r) else faults[r.id])
    }

    /** A list missing or older than a day; a failed try is not repeated for some minutes. */
    @Synchronized fun wantsRefresh(): Boolean = on().any(::isDue) && age(tried, now()) > PAUSE

    private fun isDue(r: Repo): Boolean { val k = known[r.id] ?: return true; return age(k.at, now()) > DAY || (k.held != null && age(k.held, now()) >= HOLD) }

    /** Something is switched on, and nothing of it is known. */
    @Synchronized fun isEmpty(): Boolean = on().let { l -> l.isNotEmpty() && l.none { it.id in known } }

    /** Asks every repository that is on at the same time. [force] asks those too that were read today. */
    fun refresh(force: Boolean = false) = synchronized(refreshing) {
        val due = synchronized(this) { tried = now(); on().filter { force || isDue(it) } }
        if (due.isEmpty()) return@synchronized
        val asked = due.map { r -> r to threads.submit<Any> { runCatching { reader.read(r) }.getOrElse { it } } }
        for ((repo, answer) in asked) {
            val got = answer.get()
            @Suppress("UNCHECKED_CAST")
            took(repo, (got as? List<ExtensionEntry>)?.takeIf { it.isNotEmpty() }, got as? Throwable)
        }
    }

    @Synchronized private fun took(repo: Repo, list: List<ExtensionEntry>?, e: Throwable?) {
        // Removed, or added again with another key, while its answer was on the way.
        if (repos().none { it.id == repo.id && it.key == repo.key }) return
        val stopped = choice.stopped - repo.id
        if (list != null) {
            known[repo.id] = next(known[repo.id], list)
            faults.remove(repo.id)
            write(repo)
            if (stopped != choice.stopped) return choose(choice.copy(stopped = stopped))
        } else {
            val f = fault(repo, e)
            faults[repo.id] = f
            if (RepoFault.of(f) == RepoFault.KEY_CHANGED) return choose(choice.copy(stopped = stopped + (repo.id to repo.key)))
        }
        built = build()
    }

    private fun next(had: Known?, list: List<ExtensionEntry>): Known {
        if (had == null) return Known(now(), list)
        val since = had.held?.takeIf { age(it, now()) < Long.MAX_VALUE }
        if (had.list.size - list.size > FEW && list.size * 2 < had.list.size && (since == null || age(since, now()) < HOLD)) return Known(now(), had.list, had.left, since ?: now())
        return Known(now(), list, gone(had, list))
    }

    /** What was in [had], is in [list] no more, and has a file here. */
    private fun gone(had: Known, list: List<ExtensionEntry>): List<ExtensionEntry> { val here = list.packages(); return (had.list + had.left).filter { it.pkg !in here && kept(it) != null } }

    private fun fault(repo: Repo, e: Throwable?): Fault = when (e) {
        is Fault -> e
        is IOException -> Fault(FaultKind.NETWORK, "${repo.id}: ${e.message ?: e.javaClass.simpleName}", cause = e)
        else -> Fault(FaultKind.SOURCE_ERROR, "${repo.id}: ${e?.message ?: "an empty list"}", cause = e)
    }

    // ---- the reader's own

    /** What is at this address, without keeping anything of it. */
    fun look(url: String): Listing = try { reader.look(url) } catch (e: IOException) { throw Fault(FaultKind.NETWORK, e.message ?: e.javaClass.simpleName, cause = e, repo = RepoFault.NO_ANSWER) }

    /** The packages that no repository here has. */
    @Synchronized fun fresh(l: Listing): List<ExtensionEntry> { val had = known.values.flatMapTo(HashSet()) { k -> k.list.map { it.pkg } }; return l.list.filter { it.pkg !in had } }

    /** Those of [l] that would be used in place of one that is here, were it added now. */
    @Synchronized fun replaced(l: Listing): List<ExtensionEntry> {
        val id = idOf(l.url)
        val others by lazy { build(without = id).catalogue }
        return l.list.filter { e ->
            val had = catalogue().copies(e.pkg).filter { it.repo.id != id }
            // (No other repository has the package: it may still bring a source that another package has here.)
            if (had.isEmpty()) return@filter e.sources.any { s -> others.of(s.id)?.let { others.claim(e) < others.claim(it) } == true }
            choice.pins[e.pkg]?.let { p -> had.any { it.repo.id == p } } != true && had.all { catalogue().better(e, it) }
        }
    }

    private fun idOf(url: String) = "own" + url.toByteArray().sha().take(12)

    /** The repository that [l] already is. */
    @Synchronized fun has(l: Listing): String? {
        val all = repos()
        all.firstOrNull { it.index == l.url }?.let { return it.id }
        val pkgs = l.list.mapTo(HashSet()) { it.pkg }
        return all.firstOrNull { r -> r.key == l.key && known[r.id]?.list?.mapTo(HashSet()) { it.pkg } == pkgs }?.id
    }

    /**
     * [key] is the one the reader was shown: from now on every file has to match it. [replace]: what it has now may be used
     * in place of another repository's; what it brings later never is by itself.
     */
    fun add(url: String, key: String, replace: Boolean = true): String {
        val l = look(url)
        val shown = key.lowercase().filter { it in '0'..'9' || it in 'a'..'f' }
        if (l.key != shown) throw Fault(FaultKind.UNTRUSTED, "signed with another key than the one that was shown", repo = RepoFault.KEY_CHANGED)
        synchronized(this) {
            val fixed = builtIn.firstOrNull { it.index == l.url }
            if (fixed != null) {
                if (fixed.key != l.key) throw Fault(FaultKind.UNTRUSTED, "signed with another key than the one this app knows", repo = RepoFault.KEY_CHANGED)
                on(fixed.id, true)
                return fixed.id
            }
            val id = idOf(l.url)
            val repo = Repo(id, l.url, l.key, name = l.name, builtIn = false)
            val list = l.list.map { it.copy(repo = repo) }
            // Added again, to be asked about what is new in it: what goes on from its file goes on, but not under another key.
            known[id] = Known(now(), list, known[id]?.let { gone(it, list) }.orEmpty().filter { it.repo.key == l.key }.map { it.copy(repo = repo) })
            faults.remove(id)
            distrusted.removeAll { it.first == id }
            write(repo)
            val at = choice.own.indexOfFirst { it.id == id }
            val mine = Own(id, l.name, l.url, l.key, if (replace) list.packages() else emptySet())
            choose(choice.copy(off = choice.off - id, own = if (at < 0) choice.own + mine else choice.own.map { if (it.id == id) mine else it }, stopped = choice.stopped - id))
            return id
        }
    }

    @Synchronized fun remove(id: String) {
        if (choice.own.none { it.id == id }) throw Fault(FaultKind.GONE, "not one of the reader's own repositories")
        known.remove(id)
        faults.remove(id)
        File(dir, "$id.json").drop()
        choose(Choice(choice.off - id, choice.own.filter { it.id != id }, choice.stopped - id, choice.pins.filterValues { it != id }))
    }

    @Synchronized fun on(id: String, on: Boolean) {
        if (repos().none { it.id == id }) throw Fault(FaultKind.GONE, "no such repository")
        // Its list may be old, or was never read.
        if (on) tried = 0
        choose(choice.copy(off = if (on) choice.off - id else choice.off + id))
    }

    /** The file of [e] was not what its repository vouches for. True when another repository has the source [id] too. */
    @Synchronized fun distrust(e: ExtensionEntry, id: Long): Boolean {
        val what = Triple(e.repo.id, e.pkg, e.code)
        if (!distrusted.add(what)) return false
        val without = build()
        if (without.catalogue.of(id) == null) { distrusted.remove(what); return false }
        built = without
        return true
    }

    // One line per extension would be nicer to look at; one text is quicker to read back on a phone.
    @Serializable private class Kept(val key: String, val at: Long, val list: List<Row>, val left: List<Row> = emptyList(), val held: Long? = null)
    @Serializable private class Row(val name: String, val pkg: String, val jar: String? = null, val apk: String? = null, val lib: String, val code: Long, val version: String, val warning: Warning, val sources: List<Src>, val icon: String? = null)
    @Serializable private class Src(val id: Long, val name: String, val lang: String, val home: String)

    private fun file(repo: Repo) = File(dir, "${repo.id}.json")

    private fun read(repo: Repo): Known? = runCatching {
        val k = json.decodeFromString<Kept>(file(repo).readText())
        // The app was updated and trusts another key now: what the old one listed is not offered any more.
        if (k.key != repo.key) return null
        fun entry(r: Row) = ExtensionEntry(repo, r.name, r.pkg, r.jar, r.apk, r.lib, r.code, r.version, r.warning, r.sources.map { SourceEntry(it.id, it.name, it.lang, it.home) }, r.icon)
        Known(k.at, k.list.map(::entry), k.left.map(::entry), k.held)
    }.getOrNull()

    private fun write(repo: Repo) {
        val k = known[repo.id] ?: return
        fun row(e: ExtensionEntry) = Row(e.name, e.pkg, e.jar, e.apk, e.lib, e.code, e.version, e.warning, e.sources.map { Src(it.id, it.name, it.lang, it.home) }, e.icon)
        file(repo).replaceWith(json.encodeToString(Kept(repo.key, k.at, k.list.map(::row), k.left.map(::row), k.held)))
    }

    private companion object {
        const val DAY = 24 * 3600 * 1000L
        const val PAUSE = 10 * 60 * 1000L
        /** How long a list that has shrunk so much waits for a second look, and how many it may lose without one. */
        const val HOLD = 12 * 3600 * 1000L
        const val FEW = 20
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    }
}
