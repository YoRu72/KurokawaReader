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
import java.util.concurrent.TimeUnit

/** An extension in memory. */
internal class Loaded(val entry: ExtensionEntry, val code: Long, val loader: ClassLoader, val sources: Map<Long, Source>, val bytes: Long) {
    var users = 0
    /** When it was used last. */
    var at = System.nanoTime()
    /** To be put away as soon as nobody uses it: its settings changed, or a newer one is out. */
    var stale = false

    fun source(id: Long): Source = sources[id] ?: throw Fault(FaultKind.GONE, "${entry.name}: no such source in the extension any more")
}

/** A piece of the engine's own work: gives way to everything else while only [calm] questions want it, and no longer once somebody waits for it. */
internal class Errand(@Volatile var calm: Boolean) {
    private var thread: Thread? = null

    /** On the thread it is called on, which is a pool's, and as important as before afterwards. */
    fun <T> run(what: () -> T): T {
        val t = Thread.currentThread(); val was = t.priority
        synchronized(this) { thread = t; t.priority = if (calm) Calls.CALM else Thread.NORM_PRIORITY }
        try { return what() } finally { synchronized(this) { thread = null; t.priority = was } }
    }

    @Synchronized fun raise() { calm = false; thread?.priority = Thread.NORM_PRIORITY }
}

/**
 * Keeps extensions in memory, the last used, as many as their classes have room for. Each is made ready when a source of it
 * is asked something, on a thread of the engine: whoever asked may stop waiting, and it is there for the next question.
 *
 * There are two rooms. A round over many sources comes back to each of them within the minute, for its covers and its next
 * page: none is put away and loaded again in it, up to [Host.room]. Once nobody has used it for [ROUND], what is beyond
 * [Host.roomAtRest] goes.
 */
internal class Extensions(
    private val host: Host, private val store: ExtensionStore, private val threads: ExecutorService, private val startMs: Long,
    /** Somebody waits for this package: what else is done for it hurries too. */
    private val hurry: (String) -> Unit = {},
    private val roundMs: Long = ROUND,
    private val before: (ExtensionEntry) -> Unit,
) {
    private val loaded = LinkedHashMap<String, Loaded>(16, 0.75f, true)
    private val coming = HashMap<String, Coming>()
    /** Not begun yet. Fetching and checking many at once would keep the phone busy with those nobody waits for longest. */
    private val line = ArrayList<Coming>()
    private var busy = 0
    /** Of [busy], those that only calm questions want: never all of them, so that a place is free for an open one. */
    private var calm = 0
    /** How often an extension was made ready. */
    @Volatile var loads = 0
        private set

    private class Coming(val entry: ExtensionEntry, calm: Boolean) {
        val result = CompletableFuture<Loaded>()
        val errand = Errand(calm)
        var waiting = 0
        var loaded: Loaded? = null
        /** It holds a place as a calm one. */
        var place = false
        /** When its own code began to run. */
        @Volatile var started = 0L
    }

    /** One more user of [e], who says [give] in the end. Waits for as long as the file takes; its own code has [startMs] to start. */
    fun take(e: ExtensionEntry, asked: Asked): Loaded {
        val c = synchronized(this) {
            here(e)?.let { return it }
            val had = coming[e.pkg]?.takeIf { it.entry.repo.id == e.repo.id && it.entry.code >= e.code }
            (had ?: Coming(e, asked.calm).also { coming[e.pkg] = it; line += it }).also {
                it.waiting++
                if (!asked.calm) { if (it.errand.calm) raise(it); hurry(e.pkg) }
                next()
            }
        }
        try {
            return asked.wait(c.result) {
                if (c.started != 0L && System.nanoTime() - c.started > TimeUnit.MILLISECONDS.toNanos(startMs)) throw Fault(FaultKind.SOURCE_ERROR, "${e.name} did not start in ${startMs / 1000} s")
            }
        } catch (t: Throwable) {
            synchronized(this) {
                val l = c.loaded
                if (l != null) give(l)
                // (Nobody wants it any more, and nothing was done for it yet: it is not begun for nobody.)
                else if (--c.waiting == 0 && line.remove(c) && coming[e.pkg] === c) coming.remove(e.pkg)
            }
            throw t
        }
    }

    private fun raise(c: Coming) { c.errand.raise(); if (c.place) { c.place = false; calm-- } }

    /** The next in line begins: first those somebody waits for. */
    private fun next() {
        while (busy < host.loads) {
            val c = line.firstOrNull { !it.errand.calm } ?: line.firstOrNull()?.takeIf { calm < maxOf(1, host.loads - 1) } ?: return
            line -= c
            busy++
            if (c.errand.calm) { c.place = true; calm++ }
            try { threads.execute { c.errand.run { bring(c) } } } catch (t: Throwable) { left(c); if (coming[c.entry.pkg] === c) coming.remove(c.entry.pkg); c.result.completeExceptionally(t) }
        }
    }

    @Synchronized private fun left(c: Coming) { busy--; if (c.place) { c.place = false; calm-- } }

    private fun bring(c: Coming) {
        val e = c.entry
        val made = try {
            val file = try { store.ready(e) } finally { synchronized(this) { left(c); next() } }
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
                loads++
                l.users = c.waiting
                c.loaded = l
                if (wanted) loaded.put(e.pkg, l)?.let { it.stale = true; if (it.users == 0) close(it) } else if (l.users == 0) close(l)
                trim()
            }
        }
        made.fold({ c.result.complete(it) }, { c.result.completeExceptionally(it) })
    }

    private fun here(e: ExtensionEntry): Loaded? = loaded[e.pkg]?.takeIf { !it.stale && it.entry.repo.id == e.repo.id && (it.code >= e.code || store.isBehind(e)) }?.also { it.users++; it.at = System.nanoTime() }

    @Synchronized fun give(l: Loaded) {
        l.users--
        l.at = System.nanoTime()
        if (l.users == 0 && (l.stale || loaded[l.entry.pkg] !== l)) { if (loaded[l.entry.pkg] === l) loaded.remove(l.entry.pkg); close(l) }
        trim()
    }

    /** The longest unused go first; the last used one stays, however large it is. */
    private fun trim() {
        var bytes = loaded.values.sumOf { it.bytes }
        if (bytes <= host.roomAtRest) return
        val now = System.nanoTime(); val round = TimeUnit.MILLISECONDS.toNanos(roundMs)
        for (l in loaded.values.toList().dropLast(1)) {
            if (bytes <= host.roomAtRest) return
            if (l.users > 0 || (bytes <= host.room && now - l.at < round)) continue
            loaded.remove(l.entry.pkg); bytes -= l.bytes; close(l)
        }
        if (bytes > host.roomAtRest) later()
    }

    /** One thread waits for the round to be over, while there is more than there is room for at rest. */
    private var sweeping = false
    private fun later() {
        if (sweeping || loaded.size < 2) return
        sweeping = true
        try {
            threads.execute {
                try { TimeUnit.MILLISECONDS.sleep(roundMs / 2 + 1) } catch (_: InterruptedException) { return@execute }
                synchronized(this) { sweeping = false; trim() }
            }
        } catch (_: java.util.concurrent.RejectedExecutionException) { /* it ends */ }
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

    companion object {
        /** How long a round over many sources may leave one of them alone and still come back to it. */
        const val ROUND = 60_000L
    }
}
