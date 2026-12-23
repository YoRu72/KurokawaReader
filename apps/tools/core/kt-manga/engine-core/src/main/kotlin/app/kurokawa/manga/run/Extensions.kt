package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.store.ExtensionStore
import app.kurokawa.manga.store.Facts
import app.kurokawa.manga.verify.Verified
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutorService
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/** An extension in memory. */
internal class Loaded(val entry: ExtensionEntry, val code: Long, val loader: ClassLoader, val sources: Map<Long, Source>, val bytes: Long) {
    var users = 0
    /** To be put away as soon as nobody uses it: its settings changed, or a newer one is out. */
    var stale = false

    fun source(id: Long): Source = sources[id] ?: throw Fault(FaultKind.GONE, "${entry.name}: no such source in the extension any more")
}

/**
 * Keeps extensions in memory, the last used, as many as their classes have room for. Each is made ready when a source of it
 * is asked something, on a thread of the engine: whoever asked may stop waiting, and it is there for the next question.
 */
internal class Extensions(private val host: Host, private val store: ExtensionStore, private val threads: ExecutorService, private val startMs: Long, private val before: (ExtensionEntry) -> Unit) {
    private val loaded = LinkedHashMap<String, Loaded>(16, 0.75f, true)
    private val coming = HashMap<String, Coming>()
    /** Fetching and checking many at once would keep the phone busy with those nobody waits for longest. */
    private val gate = Semaphore(host.loads)

    private class Coming(val entry: ExtensionEntry) {
        val result = CompletableFuture<Loaded>()
        var waiting = 0
        var loaded: Loaded? = null
        /** When its own code began to run. */
        @Volatile var started = 0L
    }

    /** One more user of [e], who says [give] in the end. Waits for as long as the file takes; its own code has [startMs] to start. */
    fun take(e: ExtensionEntry, asked: Asked): Loaded {
        val c = synchronized(this) {
            here(e)?.let { return it }
            (coming[e.pkg]?.takeIf { it.entry.repo.id == e.repo.id && it.entry.code >= e.code } ?: start(e)).also { it.waiting++ }
        }
        try {
            return asked.wait(c.result) {
                if (c.started != 0L && System.nanoTime() - c.started > TimeUnit.MILLISECONDS.toNanos(startMs)) throw Fault(FaultKind.SOURCE_ERROR, "${e.name} did not start in ${startMs / 1000} s")
            }
        } catch (t: Throwable) {
            synchronized(this) { val l = c.loaded; if (l != null) give(l) else c.waiting-- }
            throw t
        }
    }

    private fun start(e: ExtensionEntry): Coming {
        val c = Coming(e)
        coming[e.pkg] = c
        threads.execute {
            val made = try {
                gate.acquire()
                val file = try { store.ready(e) } finally { gate.release() }
                c.started = System.nanoTime()
                Result.success(make(e, file))
            } catch (t: Throwable) {
                Result.failure(t)
            }
            synchronized(this) {
                // Not the one that is wanted any more, when everything was put away meanwhile: those who waited have it to the end.
                val wanted = coming[e.pkg] === c
                if (wanted) coming.remove(e.pkg)
                made.getOrNull()?.let { l ->
                    l.users = c.waiting
                    c.loaded = l
                    if (wanted) loaded.put(e.pkg, l)?.let { it.stale = true; if (it.users == 0) close(it) } else if (l.users == 0) close(l)
                    trim()
                }
            }
            made.fold({ c.result.complete(it) }, { c.result.completeExceptionally(it) })
        }
        return c
    }

    private fun here(e: ExtensionEntry): Loaded? = loaded[e.pkg]?.takeIf { !it.stale && it.entry.repo.id == e.repo.id && (it.code >= e.code || store.isBehind(e)) }?.also { it.users++ }

    @Synchronized fun give(l: Loaded) {
        l.users--
        if (l.users == 0 && (l.stale || loaded[l.entry.pkg] !== l)) { if (loaded[l.entry.pkg] === l) loaded.remove(l.entry.pkg); close(l) }
        trim()
    }

    /** The longest unused go first; the last used one stays, however large it is. */
    private fun trim() {
        var bytes = loaded.values.sumOf { it.bytes }
        val idle = loaded.values.toList().dropLast(1).filter { it.users == 0 }.iterator()
        while (bytes > host.room && idle.hasNext()) { val l = idle.next(); loaded.remove(l.entry.pkg); bytes -= l.bytes; close(l) }
    }

    private fun close(l: Loaded) { try { host.unload(l.loader) } catch (_: Exception) {} }

    private fun make(e: ExtensionEntry, file: Verified): Loaded {
        before(e)
        val loader = host.load(file, javaClass.classLoader!!)
        val made = try {
            file.classes.flatMap { name ->
                when (val o = Class.forName(name, false, loader).getDeclaredConstructor().newInstance()) {
                    is Source -> listOf(o)
                    is SourceFactory -> o.createSources()
                    else -> throw Fault(FaultKind.UNSUPPORTED, "${e.name}: $name is not a source")
                }
            }
        } catch (t: Throwable) {
            try { host.unload(loader) } catch (_: Exception) {}
            // The constructor's own trouble, not that it was called by name.
            throw (t as? java.lang.reflect.InvocationTargetException)?.cause ?: t
        }
        val sources = made.associateBy { it.id }
        // An older file may be in use, while the list already speaks of the next: what is learned is still the best guess.
        // (Not their filters: many ask their site for them, and one file may hold forty sources.)
        store.learn(e, sources.mapValues { (id, s) -> Facts(store.facts(e, id)?.filters, prefs = s is ConfigurableSource, latest = s.supportsLatest) })
        return Loaded(e, file.code, loader, sources, file.bytes)
    }

    /** After a setting was changed: sources read theirs once, when they are made. */
    @Synchronized fun forget(pkg: String) { val l = loaded[pkg] ?: return; l.stale = true; if (l.users == 0) { loaded.remove(pkg); close(l) } }

    @Synchronized fun clear() { coming.clear(); loaded.values.toList().forEach { it.stale = true; if (it.users == 0) { loaded.remove(it.entry.pkg); close(it) } } }
}
