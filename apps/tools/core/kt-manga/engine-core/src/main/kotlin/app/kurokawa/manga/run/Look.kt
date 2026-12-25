package app.kurokawa.manga.run

import app.kurokawa.manga.WireChapter
import app.kurokawa.manga.WireMoved
import okio.ByteString.Companion.encodeUtf8

// The questions of whoever looks for new chapters: the list of what came out last, and a work's chapters. What he wants to
// know is whether anything changed, and most of the time nothing did: then that is the whole answer, and nobody on the
// other side reads, compares or writes a list of hundreds.

/** The chapters of the work at [url], or [WireMoved.same] alone when they are as they were when they had the mark [known]. */
fun Engine.look(id: Long, url: String, known: String?, asked: Asked = Asked(), note: String? = null, title: String? = null): WireMoved {
    val list = chapters(id, url, asked, note, title)
    val mark = mark(list)
    return if (mark == known) WireMoved(mark, same = true) else WireMoved(mark, items = list)
}

/** Which works stand in the list of what came out last, by their addresses and in its order. */
fun Engine.look(id: Long, page: Int, asked: Asked = Asked()): WireMoved {
    val list = latest(id, page, asked)
    val urls = list.items.map { it.url }
    return WireMoved(mark(urls.asSequence()), urls = urls, more = list.more)
}

/** (Without the dates: a site that says «three hours ago» says another moment each time it is asked. Nor what a source
 *  writes to itself, which may hold a word that is good for a day.) */
private fun mark(list: List<WireChapter>): String = mark(list.asSequence().flatMap { sequenceOf(it.url, it.name, it.number?.toString(), it.volume, it.scanlator, it.lang, it.access) })

private fun mark(parts: Sequence<String?>): String = parts.joinToString("\u0001") { it.orEmpty() }.encodeUtf8().sha1().hex().take(16)
