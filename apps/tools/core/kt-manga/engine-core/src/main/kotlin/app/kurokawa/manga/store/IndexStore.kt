package app.kurokawa.manga.store

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.Catalogue
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.SourceEntry
import app.kurokawa.manga.index.Warning
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutorService

/** How a repository's list stands: when it was read last, and what went wrong the last time it was asked. */
class RepoState(val repo: Repo, val count: Int, val at: Long, val fault: Fault?)

/**
 * The lists of extensions, kept on disk so that the section opens without a network and without waiting. A list that
 * cannot be read, or that names another key, never replaces the good one that is there.
 */
class IndexStore(
    private val dir: File,
    val repos: List<Repo>,
    private val reader: IndexReader,
    private val threads: ExecutorService,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private class Known(val at: Long, val list: List<ExtensionEntry>)

    private val known = HashMap<String, Known>()
    private val faults = HashMap<String, Fault>()
    private var tried = 0L
    @Volatile private var catalogue: Catalogue
    private val refreshing = Any()

    init {
        dir.mkdirs()
        for (r in repos) read(r)?.let { known[r.id] = it }
        catalogue = Catalogue(repos.mapNotNull { known[it.id]?.list })
    }

    fun catalogue(): Catalogue = catalogue

    @Synchronized fun states(): List<RepoState> = repos.map { r -> RepoState(r, known[r.id]?.list?.size ?: 0, known[r.id]?.at ?: 0, faults[r.id]) }

    /** A list missing or older than a day; a failed try is not repeated for some minutes. */
    @Synchronized fun wantsRefresh(): Boolean = repos.any { now() - (known[it.id]?.at ?: 0) > DAY } && now() - tried > PAUSE

    @Synchronized fun isEmpty(): Boolean = known.isEmpty()

    /** Asks every repository at the same time. [force] asks those too that were read today. */
    fun refresh(force: Boolean = false) = synchronized(refreshing) {
        val due = synchronized(this) { tried = now(); repos.filter { force || now() - (known[it.id]?.at ?: 0) > DAY } }
        if (due.isEmpty()) return@synchronized
        val asked = due.map { r -> r to threads.submit<Any> { runCatching { reader.read(r) }.getOrElse { it } } }
        for ((repo, answer) in asked) {
            val got = answer.get()
            @Suppress("UNCHECKED_CAST")
            val list = (got as? List<ExtensionEntry>)?.takeIf { it.isNotEmpty() }
            synchronized(this) {
                if (list != null) { known[repo.id] = Known(now(), list); faults.remove(repo.id) }
                else faults[repo.id] = fault(repo, got as? Throwable)
            }
            if (list != null) write(repo, list)
        }
        catalogue = synchronized(this) { Catalogue(repos.mapNotNull { known[it.id]?.list }) }
    }

    private fun fault(repo: Repo, e: Throwable?): Fault = when (e) {
        is Fault -> e
        is IOException -> Fault(FaultKind.NETWORK, "${repo.id}: ${e.message ?: e.javaClass.simpleName}", cause = e)
        else -> Fault(FaultKind.SOURCE_ERROR, "${repo.id}: ${e?.message ?: "an empty list"}", cause = e)
    }

    // One line per extension would be nicer to look at; one text is quicker to read back on a phone.
    @Serializable private class Kept(val key: String, val at: Long, val list: List<Row>)
    @Serializable private class Row(val name: String, val pkg: String, val jar: String? = null, val apk: String? = null, val lib: String, val code: Long, val version: String, val warning: Warning, val sources: List<Src>)
    @Serializable private class Src(val id: Long, val name: String, val lang: String, val home: String)

    private fun file(repo: Repo) = File(dir, "${repo.id}.json")

    private fun read(repo: Repo): Known? = runCatching {
        val k = json.decodeFromString<Kept>(file(repo).readText())
        // The app was updated and trusts another key now: what the old one listed is not offered any more.
        if (k.key != repo.key) return null
        Known(k.at, k.list.map { r -> ExtensionEntry(repo, r.name, r.pkg, r.jar, r.apk, r.lib, r.code, r.version, r.warning, r.sources.map { SourceEntry(it.id, it.name, it.lang, it.home) }) })
    }.getOrNull()

    private fun write(repo: Repo, list: List<ExtensionEntry>) {
        val kept = Kept(repo.key, now(), list.map { e -> Row(e.name, e.pkg, e.jar, e.apk, e.lib, e.code, e.version, e.warning, e.sources.map { Src(it.id, it.name, it.lang, it.home) }) })
        file(repo).replaceWith(json.encodeToString(kept))
    }

    private companion object {
        const val DAY = 24 * 3600 * 1000L
        const val PAUSE = 10 * 60 * 1000L
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    }
}
