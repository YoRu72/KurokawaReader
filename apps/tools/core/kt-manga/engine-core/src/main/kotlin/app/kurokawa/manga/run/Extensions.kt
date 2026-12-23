package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.store.ExtensionStore
import app.kurokawa.manga.store.Facts
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.locks.ReentrantLock

/** An extension in memory. */
internal class Loaded(val entry: ExtensionEntry, val code: Long, val loader: ClassLoader, val sources: Map<Long, Source>) {
    var users = 0
    /** To be put away as soon as nobody uses it: its settings changed, or a newer one is out. */
    var stale = false
}

/** Keeps a few extensions in memory, the last used. Each is loaded when a source of it is asked something. */
internal class Extensions(private val host: Host, private val store: ExtensionStore, private val most: Int = 6) {
    private val loaded = LinkedHashMap<String, Loaded>(16, 0.75f, true)
    private val locks = ConcurrentHashMap<String, ReentrantLock>()

    suspend fun <T> use(e: ExtensionEntry, id: Long, run: suspend (Source) -> T): T {
        val l = take(e)
        try {
            return run(l.sources[id] ?: throw Fault(FaultKind.GONE, "${e.name}: no such source in the extension any more"))
        } finally {
            give(l)
        }
    }

    private fun take(e: ExtensionEntry): Loaded {
        here(e)?.let { return it }
        // One extension is loaded once; somebody waiting for it can still be told to stop.
        val lock = locks.getOrPut(e.pkg) { ReentrantLock() }
        lock.lockInterruptibly()
        try {
            here(e)?.let { return it }
            val now = load(e)
            synchronized(this) { loaded.put(e.pkg, now)?.let { it.stale = true; if (it.users == 0) close(it) }; now.users = 1; trim() }
            return now
        } finally {
            lock.unlock()
        }
    }

    @Synchronized private fun here(e: ExtensionEntry): Loaded? = loaded[e.pkg]?.takeIf { !it.stale && it.entry.repo.id == e.repo.id && it.code >= e.code }?.also { it.users++ }

    @Synchronized private fun give(l: Loaded) { l.users--; if (l.users == 0 && (l.stale || loaded[l.entry.pkg] !== l)) { if (loaded[l.entry.pkg] === l) loaded.remove(l.entry.pkg); close(l) } }

    private fun trim() {
        val idle = loaded.values.filter { it.users == 0 }.iterator()
        while (loaded.size > most && idle.hasNext()) { val l = idle.next(); loaded.remove(l.entry.pkg); close(l) }
    }

    private fun close(l: Loaded) { try { host.unload(l.loader) } catch (_: Exception) {} }

    private fun load(e: ExtensionEntry): Loaded {
        val file = store.ready(e)
        val loader = host.load(file.file, javaClass.classLoader!!)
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
        store.learn(e, sources.mapValues { (_, s) -> Facts(filters = try { s.getFilterList().isNotEmpty() } catch (_: Throwable) { true }, prefs = s is ConfigurableSource, latest = s.supportsLatest) })
        return Loaded(e, file.code, loader, sources)
    }

    /** After a setting was changed: sources read theirs once, when they are made. */
    @Synchronized fun forget(pkg: String) { val l = loaded[pkg] ?: return; l.stale = true; if (l.users == 0) { loaded.remove(pkg); close(l) } }

    @Synchronized fun clear() { loaded.values.toList().forEach { it.stale = true; if (it.users == 0) { loaded.remove(it.entry.pkg); close(it) } } }
}
