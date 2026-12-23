package app.kurokawa.manga.run

import app.kurokawa.manga.jobs.Reader

/** Who is reading at which site just now: a chapter being downloaded there steps back, and never keeps a page on the screen waiting. */
internal class Readers(private val now: () -> Long) {
    private class At { var asking = 0; var last = 0L }
    private val at = HashMap<String, At>()

    fun <T> at(site: String, run: () -> T): T {
        val a = synchronized(at) { at.getOrPut(site) { At() }.also { it.asking++ } }
        try { return run() } finally { synchronized(at) { a.asking--; a.last = now() } }
    }

    fun of(site: String): Reader = synchronized(at) { val a = at[site]; when { a == null -> Reader.AWAY; a.asking > 0 -> Reader.WAITING; now() - a.last < 60_000 -> Reader.NEAR; else -> Reader.AWAY } }
}
