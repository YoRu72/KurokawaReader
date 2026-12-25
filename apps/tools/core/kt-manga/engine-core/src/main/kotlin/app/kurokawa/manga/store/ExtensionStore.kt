package app.kurokawa.manga.store

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.Libs
import app.kurokawa.manga.verify.Archive
import app.kurokawa.manga.verify.Contents
import app.kurokawa.manga.verify.Verified
import app.kurokawa.manga.verify.Verifier
import app.kurokawa.manga.verify.Why
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** The files an extension comes in: the first a host can run is taken. */
enum class Format(val ext: String) { JAR("jar"), APK("apk") }

/** What was learned about a source by having had its extension open. [filters]: only once this very source was asked for them. */
@Serializable
data class Facts(val filters: Boolean? = null, val prefs: Boolean, val latest: Boolean)

/**
 * The extensions on this machine: fetched when a source is opened for the first time, checked against the repository's key
 * before anything else, and checked again every time before they are loaded.
 */
class ExtensionStore(
    private val dir: File,
    private val formats: List<Format>,
    private val downloader: Downloader,
    private val verifier: Verifier = Verifier(),
    /** What the host itself has against a file, for reasons only that machine has. */
    private val hostCheck: (File) -> Why? = { null },
    /** Whether it is left alone for what it did here. */
    private val marked: (ExtensionEntry) -> Boolean = { false },
) {
    @Serializable private class Refused(val code: Long, val why: String)
    /** An entry of manga-refused.json: [repo] and [code] say which file was looked at. [clean]: from this number on a file was looked at again and is welcome. */
    @Serializable private class Known(val repo: String, val code: Long, val why: String, val clean: Long? = null)
    /**
     * A file that was found good: signed with [key], nothing against it in [Contents]. As long as it is the same file, by its
     * [sha], it is not looked through again, unless [RULES] have changed since: [rules] are those it was looked through by.
     */
    @Serializable private class Checked(
        val repo: String, val key: String, val code: Long, val size: Long, val at: Long, val sha: String,
        val lib: String, val classes: List<String>, val bytes: Long, val reaches: Boolean = false, val rules: Int = 0,
    )
    @Serializable private class State(
        /** [refused]: by package and repository, so that the copies of two repositories do not make each other welcome again. */
        val rules: Int = 0, val refused: MutableMap<String, Refused> = HashMap(), val facts: MutableMap<String, MutableMap<String, Facts>> = HashMap(),
        /** [checked]: likewise, so that one that left its list is still known when another repository's copy was used meanwhile. */
        val checked: MutableMap<String, Checked> = HashMap(),
        /** By source: the key of whoever its settings here were made with. */
        val signers: MutableMap<String, String> = HashMap(),
    )

    private val stateFile = File(dir, "state.json")
    private val state: State = runCatching { json.decodeFromString<State>(stateFile.readText()) }.getOrElse { State() }
        // What an earlier version of the rules refused is looked at again.
        .let { if (it.rules == RULES) it else State(rules = RULES, facts = it.facts, checked = it.checked, signers = it.signers) }
    private val locks = HashMap<String, Any>()
    /** Updates that could not be had, by file, and when. */
    private val failed = HashMap<String, Long>()
    /** Files that were not what their key had signed, and when: every question would fetch them again otherwise. */
    private val unsigned = HashMap<String, Long>()

    /** Counts what may give [whyNot] or [kept] another answer than before; [learned] what else is told about a source. */
    private val turns = AtomicInteger()
    private val learns = AtomicInteger()
    /** Whose [kept] was asked for: a file that comes or goes changes nothing for the others. */
    private val weighed: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** The same as long as [whyNot] and [kept] would say the same of everything. */
    fun stand(): Int {
        // (Their time ends by itself.)
        synchronized(unsigned) { if (unsigned.isNotEmpty() && unsigned.values.removeAll { !isLate(it) }) turns.incrementAndGet() }
        return turns.get()
    }
    fun learned(): Int = learns.get()
    private fun moved(e: ExtensionEntry) { if (e.of() in weighed) turns.incrementAndGet() }

    /** The lists are asked for anew by hand: a file that was not as it should be may have been put right. */
    fun lookAgain() { synchronized(unsigned) { unsigned.clear() }; turns.incrementAndGet() }

    init {
        dir.mkdirs()
        dir.listFiles().orEmpty().forEach { d -> d.listFiles().orEmpty().filter { it.name.endsWith(".part") || isPast(it) }.forEach { it.drop() } }
    }

    /** A repository's copy of a package. */
    private fun ExtensionEntry.of() = "$pkg ${repo.id}"

    private fun lock(pkg: String): Any = synchronized(locks) { locks.getOrPut(pkg) { Any() } }

    private fun home(pkg: String): File {
        require(ExtensionEntry.isName(pkg)) { "not a package name" }
        return File(dir, pkg)
    }

    /** What is known against it without opening it: from its list entry, from an earlier try, or from what ships with the app. */
    fun whyNot(e: ExtensionEntry): Why? {
        if (!Libs.runs(e.lib)) return Why.LIB
        if (!e.left && formats.none { address(e, it) != null }) return Why.PHONE_ONLY
        synchronized(this) { state.refused[e.of()]?.takeIf { it.code >= e.code } }?.let { Why.of(it.why) }?.let { return it }
        if (lately(unsigned, e)) return Why.UNTRUSTED
        if (marked(e)) return Why.CRASHES
        // By its name alone: another repository's copy is the same extension, and a higher number says nothing about what is
        // in it. Some of these cannot be told by [Contents], so only a file that was looked at for a release lifts it.
        return KNOWN[e.pkg]?.takeIf { it.clean == null || e.code < it.clean }?.let { Why.of(it.why) }
    }

    /** Its code reaches past the network client it is given ([app.kurokawa.manga.verify.Reach]), as far as a file of it was seen. */
    fun reaches(e: ExtensionEntry): Boolean = synchronized(this) { state.checked[e.of()]?.reaches == true }

    fun facts(e: ExtensionEntry, source: Long): Facts? = synchronized(this) { state.facts[e.pkg]?.get(source.toString()) }

    fun filters(e: ExtensionEntry, source: Long, any: Boolean) = synchronized(this) {
        val had = state.facts[e.pkg]?.get(source.toString())
        if (had != null && had.filters != any) { state.facts.getValue(e.pkg)[source.toString()] = had.copy(filters = any); learns.incrementAndGet(); save() }
    }

    fun learn(e: ExtensionEntry, facts: Map<Long, Facts>) = synchronized(this) {
        val now = facts.entries.associateTo(HashMap()) { it.key.toString() to it.value }
        if (state.facts[e.pkg] != now) { state.facts[e.pkg] = now; learns.incrementAndGet(); save() }
    }

    /** [code]: the number of the file that was looked at, which may be an older one than its list offers. */
    fun refuse(e: ExtensionEntry, why: Why, code: Long = e.code) = synchronized(this) { state.refused[e.of()] = Refused(code, why.wire); turns.incrementAndGet(); save() }

    private fun save() = stateFile.replaceWith(json.encodeToString(state))

    private fun address(e: ExtensionEntry, f: Format): String? = when (f) { Format.JAR -> e.jar; Format.APK -> e.apk }

    private class Have(val file: File, val code: Long)

    /** The newest file here from the same repository. */
    private fun have(e: ExtensionEntry): Have? = home(e.pkg).listFiles().orEmpty().mapNotNull { f ->
        val m = FILE.matchEntire(f.name) ?: return@mapNotNull null
        if (m.groupValues[1] != e.repo.id || formats.none { it.ext == m.groupValues[3] }) null else Have(f, m.groupValues[2].toLong())
    }.maxByOrNull { it.code }

    fun installed(e: ExtensionEntry): Long? = have(e)?.code

    /** [e] as it goes on when no list has it any more: from the file here that was found good, and never another one. */
    fun kept(e: ExtensionEntry): ExtensionEntry? {
        weighed += e.of()
        val c = synchronized(this) { state.checked[e.of()] }?.takeIf { it.key == e.repo.key } ?: return null
        return if (have(e)?.code == c.code) e.copy(code = c.code, version = if (c.code == e.code) e.version else c.code.toString(), lib = c.lib, left = true) else null
    }

    /** The key of whoever the settings of [source] here were made with. */
    fun signer(source: Long): String? = synchronized(this) { state.signers[source.toString()] }

    fun signed(ids: List<Long>, key: String) = synchronized(this) { if (ids.count { state.signers.put(it.toString(), key) != key } > 0) save() }

    /** The newest there is, checked: nothing has to be fetched to use it. */
    fun isReady(e: ExtensionEntry): Boolean {
        val here = have(e) ?: return false
        return (here.code >= e.code || isBehind(e)) && synchronized(this) { state.checked[e.of()]?.let { it.rules == RULES && it.key == e.repo.key && it.code == here.code && it.size == here.file.length() } == true }
    }

    /** Its update was tried a moment ago and could not be had: until it is tried again the file that is here is the newest there is. */
    fun isBehind(e: ExtensionEntry): Boolean = lately(failed, e)

    private fun lately(what: HashMap<String, Long>, e: ExtensionEntry) = synchronized(what) { what["${e.of()} ${e.code}"]?.let(::isLate) == true }
    private fun isLate(at: Long) = System.nanoTime() - at < TimeUnit.MINUTES.toNanos(AGAIN)
    private fun note(what: HashMap<String, Long>, e: ExtensionEntry) { synchronized(what) { what["${e.of()} ${e.code}"] = System.nanoTime() }; if (what === unsigned) turns.incrementAndGet() }

    /**
     * A checked file of [e], fetched first when it is not here or an update is out. An older file from the list than the
     * one here is never taken, and a failed update leaves the working one in use.
     */
    fun ready(e: ExtensionEntry): Verified = synchronized(lock(e.pkg)) {
        whyNot(e)?.let { throw refusal(e, it) }
        val here = have(e)
        if (here != null && (here.code >= e.code || isBehind(e))) {
            try { return@synchronized checked(here.file, e, here.code) } catch (f: Fault) { if (f.kind != FaultKind.UNTRUSTED) throw f; here.file.drop(); moved(e) }
        }
        if (e.left) throw Fault(FaultKind.GONE, "${e.name}: in no list any more, and its file is gone")
        try {
            fetch(e)
        } catch (x: Exception) {
            // (Only where there is no older one that goes on: that one is as good as before.)
            if (here == null || !here.file.exists() || (x as? Fault)?.kind in ABOUT_ITSELF) { if ((x as? Fault)?.kind == FaultKind.UNTRUSTED) note(unsigned, e); throw x }
            runCatching { checked(here.file, e, here.code) }.getOrElse { throw x }.also { note(failed, e) }
        }
    }

    private fun fetch(e: ExtensionEntry): Verified {
        val format = formats.first { address(e, it) != null }
        val file = File(home(e.pkg), "${e.repo.id}-${e.code}.${format.ext}")
        val part = File("${file.path}.part")
        try {
            try {
                downloader.file(address(e, format)!!, part)
            } catch (x: IOException) {
                throw Fault(FaultKind.NETWORK, "${e.pkg}: ${x.message ?: "could not be fetched"}", cause = x)
            } catch (x: Fault) {
                // A file its list still names is not a source that has ended: the list is behind, and a new one is out soon.
                if (x.kind == FaultKind.GONE) throw Fault(FaultKind.NETWORK, "${e.pkg}: ${x.message}", cause = x)
                throw x
            }
            checked(part, e, e.code)
            file.drop()
            part.moveOver(file)
        } finally {
            part.drop()
        }
        // Another repository's copy stays: it may be in no list any more, and he may go back to it.
        setAside(e, home(e.pkg).listFiles().orEmpty().filter { it != file && it.name.startsWith("${e.repo.id}-") })
        moved(e)
        // The same as was checked, now in its place.
        return checked(file, e, e.code)
    }

    /**
     * The version before the one just fetched stays for [KEPT] days, and only that one: a repository mostly has its newest
     * file alone, so what is deleted here cannot be had again. Under its name nothing finds it, so it is never used by itself.
     */
    private fun setAside(e: ExtensionEntry, others: List<File>) {
        fun code(f: File) = (FILE.matchEntire(f.name.removeSuffix(OLD))?.groupValues?.get(2)?.toLong() ?: -1).takeIf { it in 0 until e.code && whyNot(e.copy(code = it)) == null }
        val last = others.filter { code(it) != null }.maxWithOrNull(compareBy({ code(it) }, { it.name.endsWith(OLD) }))
        others.forEach { if (it != last) it.drop() }
        if (last == null || last.name.endsWith(OLD)) return
        // (Windows changes neither the name nor the date of a read-only file.)
        runCatching { last.setWritable(true); last.setLastModified(System.currentTimeMillis()); File("${last.path}$OLD").let { last.moveOver(it); it.setReadOnly() } }.onFailure { last.drop() }
    }

    /** Set aside too long ago, or, by a clock that was wrong, some day to come. */
    private fun isPast(f: File): Boolean = f.name.endsWith(OLD) && System.currentTimeMillis() - f.lastModified() !in -TimeUnit.DAYS.toMillis(1)..TimeUnit.DAYS.toMillis(KEPT)

    private fun checked(file: File, e: ExtensionEntry, code: Long): Verified {
        val bytes = try { file.readBytes() } catch (x: IOException) { throw unread(e, x) }
        val sha = bytes.sha()
        synchronized(this) { state.checked[e.of()] }?.takeIf { it.rules == RULES && it.key == e.repo.key && it.code == code && it.sha == sha }
            ?.let { return Verified(file, Archive(bytes), e.pkg, code, it.lib, it.classes, it.bytes) }
        val ok = try { verifier.check(file, e, code, bytes) } catch (f: Fault) { if (f.kind == FaultKind.UNSUPPORTED) refuse(e, Why.LIB, code); throw f } catch (x: IOException) { throw unread(e, x) }
        val look = Contents.look(ok.files)
        val why = look.against?.first ?: hostCheck(file) ?: return synchronized(this) {
            val had = state.checked[e.of()]
            state.checked[e.of()] = Checked(e.repo.id, e.repo.key, code, file.length(), System.currentTimeMillis(), sha, ok.lib, ok.classes, look.bytes, look.reaches, RULES)
            if ((had?.reaches == true) != look.reaches) learns.incrementAndGet()
            moved(e)
            save()
            Verified(file, ok.files, ok.pkg, code, ok.lib, ok.classes, look.bytes)
        }
        refuse(e, why, code)
        throw refusal(e, why)
    }

    /** The disk's trouble, not the signer's: the file stays, and is read again the next time. */
    private fun unread(e: ExtensionEntry, x: IOException) = Fault(FaultKind.NETWORK, "${e.pkg}: its file could not be read (${x.message ?: x.javaClass.simpleName})", cause = x)

    /** Files of a repository that is not here any more, and those set aside long enough. */
    fun tidy(repos: Set<String>) = dir.listFiles().orEmpty().filter { it.isDirectory }.forEach { d ->
        d.listFiles().orEmpty().filter { f -> isPast(f) || FILE.matchEntire(f.name.removeSuffix(OLD))?.let { it.groupValues[1] !in repos } == true }.forEach { it.drop() }
    }

    fun remove(pkg: String) = synchronized(lock(pkg)) { home(pkg).listFiles().orEmpty().forEach { it.drop() }; turns.incrementAndGet(); home(pkg).delete() }

    companion object {
        /** Raised when the marks in [Contents] or what a host can do change. */
        const val RULES = 6
        /** Minutes until an update that could not be had, or a file that was not signed as it should be, is tried again. */
        private const val AGAIN = 10L
        /** Days that the version before stays, and what its name ends in meanwhile. */
        private const val KEPT = 14L
        private const val OLD = ".old"

        private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
        private val FILE = Regex("([a-z0-9]+)-(\\d+)\\.(jar|apk)")
        private val ABOUT_ITSELF = setOf(FaultKind.OWN_SOLVER, FaultKind.UNSUPPORTED)

        /** Found by looking through published files beforehand, so that the page says so before anybody tries. */
        private val KNOWN: Map<String, Known> by lazy {
            ExtensionStore::class.java.getResourceAsStream("/manga-refused.json")?.use { json.decodeFromString<Map<String, Known>>(it.readBytes().decodeToString()) }.orEmpty()
        }

        fun refusal(e: ExtensionEntry, why: Why): Fault =
            Fault(when (why) { Why.OWN_SOLVER -> FaultKind.OWN_SOLVER; Why.UNTRUSTED -> FaultKind.UNTRUSTED; else -> FaultKind.UNSUPPORTED }, "${e.name}: ${why.wire}")
    }
}
