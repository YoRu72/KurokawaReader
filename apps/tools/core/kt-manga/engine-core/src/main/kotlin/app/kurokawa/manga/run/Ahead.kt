package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WireAhead
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.store.ExtensionStore
import java.util.concurrent.ExecutorService

/** Fetches and checks extensions before anybody asks them something, two at a time, giving way to all else. Nothing of them is run. */
internal class Ahead(private val store: ExtensionStore, private val threads: ExecutorService, private val now: () -> Long) {
    private val next = ArrayDeque<ExtensionEntry>()
    private val getting = HashMap<String, Errand>()
    private val failed = HashMap<String, Long>()
    private var workers = 0

    /** Takes the place of what was wanted before; asked again with the same, it says how far it is. */
    @Synchronized fun want(all: List<ExtensionEntry>): WireAhead {
        next.clear()
        var ready = 0; var bad = 0; var busy = 0
        for (e in all.distinctBy { it.pkg }) when {
            store.whyNot(e) != null -> bad++
            store.isReady(e) -> ready++
            e.pkg in getting -> busy++
            now() - (failed[e.key()] ?: 0) in 0..PAUSE -> bad++
            else -> next += e
        }
        while (workers < AT_ONCE && workers < getting.size + next.size) { workers++; threads.execute(::work) }
        return WireAhead(ready, next.size + busy, bad)
    }

    private fun work() {
        while (true) {
            val e = synchronized(this) { next.removeFirstOrNull()?.also { getting[it.pkg] = Errand(calm = true) } ?: run { workers--; return } }
            var trouble: Throwable? = null
            try { synchronized(this) { getting.getValue(e.pkg) }.run { store.ready(e) } } catch (t: Throwable) { trouble = t }
            synchronized(this) {
                getting -= e.pkg
                if (trouble != null) failed[e.key()] = now()
                // Where the files are has asked for a pause.
                if ((trouble as? Fault)?.kind == FaultKind.LIMITED) next.clear()
            }
        }
    }

    /** A question waits for [pkg] now. */
    @Synchronized fun hurry(pkg: String) { getting[pkg]?.raise() }

    private fun ExtensionEntry.key() = "${repo.id} $pkg $code"

    private companion object {
        const val AT_ONCE = 2
        const val PAUSE = 10 * 60 * 1000L
    }
}
