package app.kurokawa.manga.run

import app.kurokawa.manga.store.replaceWith
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.security.MessageDigest

/**
 * The page names a work or a chapter by its address, but a source may want back the whole thing it handed out: some put
 * what they need next into a note of their own («memo»). What was seen is kept here; a note is kept on disk too, so that a
 * chapter of last week opens without its work being looked up again.
 *
 * Many sites call their chapters alike in all their works («chapter-45») and tell them apart by the note alone: such a
 * chapter is kept once more under its work, or the list read last would answer for every work of the site.
 *
 * A work's file is read when that work is asked for, and not before: a library has many hundreds of them.
 */
internal class Memory(private val dir: File) {
    private class Lru<K, V>(private val most: Int) : LinkedHashMap<K, V>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = size > most
    }

    @Serializable private class Kept(val url: String, val title: String, val memo: JsonObject, val chapters: List<Chapter>)
    @Serializable private class Chapter(val url: String, val name: String, val number: String? = null, val memo: JsonObject, val volume: String? = null, val groups: List<String> = emptyList(), val at: Long = 0, val lang: String? = null)
    /** A chapter as the list of [work] had it. */
    private class Seen(val work: String, val chapter: SChapter)

    // Copies in the app's own classes: a source's would keep its whole extension in memory.
    private val works = Lru<String, SManga>(3000)
    private val chapters = Lru<String, Seen>(30_000)
    /** By source, the names of its files that were not read yet; and which sources' folders were tidied. */
    private val unread = HashMap<Long, HashSet<String>>()
    private val tidied = HashSet<Long>()
    /** Addresses that chapters of two works were seen to have, and those that were looked for in all files. */
    private val shared = Lru<String, Unit>(30_000)
    private val searched = Lru<String, Unit>(30_000)

    /** A copy: what a source does to it stays its own business until it is handed back. */
    @Synchronized fun work(source: Long, url: String): SManga {
        read(source, url)
        return works["$source|$url"]?.copy() ?: SManga.create().also { it.url = url; it.title = "" }
    }

    /**
     * [of]: the address of its work, [note]: what came with the chapter, [said]: the chapter as it was given out, wherever
     * they were kept since. Null when nothing here says which work's chapter is meant: never another one's in its place.
     */
    @Synchronized fun chapter(source: Long, url: String, of: String? = null, note: JsonObject? = null, said: SChapter? = null): SChapter? {
        if (of != null) read(source, of) else if (note == null || (said == null && chapters["$source|$url"]?.chapter?.memo != note)) search(source, url)
        val last = chapters["$source|$url"]?.chapter
        val had = of?.let { chapters[under(source, it, url)]?.chapter } ?: last?.takeIf { it.memo.isEmpty() || it.memo == note || (of == null && "$source|$url" !in shared) }
        if (had == null && note == null && (of != null || last != null)) return null
        return SChapter.create().also { c -> (had ?: said)?.let(c::copyFrom) ?: run { c.name = "" }; c.url = url; if (c.memo.isEmpty() && note != null) c.memo = note }
    }

    /** Seen by its address, for a page of the site to show. */
    @Synchronized fun lastChapter(source: Long, url: String, of: String?): SChapter = chapter(source, url, of) ?: SChapter.create().also { it.copyFrom(chapters.getValue("$source|$url").chapter) }

    /** A work or a chapter by the address of either; a work when it could be both. */
    @Synchronized fun isChapter(source: Long, url: String): Boolean { read(source, url); if ("$source|$url" in works) return false; search(source, url); return "$source|$url" in chapters }

    /** Seen in a list. Only what is opened goes to the disk. */
    @Synchronized fun seen(source: Long, work: SManga) { works["$source|${work.url}"] = work.copy() }

    @Synchronized fun keep(source: Long, url: String, work: SManga) {
        works["$source|$url"] = work.copy()
        if (work.memo.isNotEmpty()) write(source, url)
    }

    @Synchronized fun keep(source: Long, url: String, list: List<SChapter>) {
        read(source, url)
        for (c in list) put(source, url, SChapter.create().also { it.copyFrom(c) })
        if (list.any { it.memo.isNotEmpty() } || works["$source|$url"]?.memo?.isNotEmpty() == true) write(source, url, list)
    }

    private fun under(source: Long, work: String, url: String) = "$source|$url\n$work"
    /** [before]: read from its file, and what is known already is newer. */
    private fun put(source: Long, work: String, c: SChapter, before: Boolean = false) {
        val at = "$source|${c.url}"; val had = chapters[at]; val now = Seen(work, c)
        if (c.memo.isNotEmpty()) { if (had != null && had.work != work && had.chapter.memo != c.memo) shared[at] = Unit; under(source, work, c.url).let { if (!before || it !in chapters) chapters[it] = now } }
        if (!before || had == null) chapters[at] = now
    }

    private fun folder(source: Long) = File(dir, source.toString())
    private fun name(url: String) = MessageDigest.getInstance("SHA-1").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }.take(20) + ".json"
    private fun left(source: Long) = unread.getOrPut(source) { folder(source).list().orEmpty().filterTo(HashSet()) { it.endsWith(".json") } }

    private fun write(source: Long, url: String, list: List<SChapter>? = null) {
        val file = File(folder(source), name(url)); left(source).remove(file.name)
        val work = works["$source|$url"]
        // Details asked again without the chapters do not lose the chapters' notes.
        val kept = list?.map { Chapter(it.url, it.name, it.number, it.memo, it.volume, it.scanlators, it.date_upload, it.language) } ?: runCatching { json.decodeFromString<Kept>(file.readText()).chapters }.getOrElse { emptyList() }
        file.parentFile.mkdirs()
        file.replaceWith(json.encodeToString(Kept(url, work?.title.orEmpty(), work?.memo ?: JsonObject(emptyMap()), kept)))
        // (Once in a run: a round over a large library would list the folder at each of its works, and push out the first of them for the last.)
        if (!tidied.add(source)) return
        val all = file.parentFile.listFiles().orEmpty()
        if (all.size > MOST) all.sortedBy { it.lastModified() }.take(all.size - MOST).forEach { left(source).remove(it.name); it.delete() }
    }

    /** What was kept of the work at [url]: also of one that was known and had to make room since. */
    private fun read(source: Long, url: String) {
        val known = "$source|$url" in works; if (known && left(source).isEmpty()) return
        val n = name(url); if (left(source).remove(n) || !known) File(folder(source), n).takeIf { it.isFile }?.let { take(source, runCatching { it.readText() }.getOrNull()) }
    }

    /** Every work that has a chapter at [url]: the address alone does not say which file that is in. */
    private fun search(source: Long, url: String) {
        if (searched.put("$source|$url", Unit) != null) return
        val word = "\"url\":" + json.encodeToString(url)
        for (n in left(source).toList()) { val text = runCatching { File(folder(source), n).readText() }.getOrNull(); if (text == null || word in text) { left(source).remove(n); take(source, text) } }
    }

    private fun take(source: Long, text: String?) {
        val k = text?.let { runCatching { json.decodeFromString<Kept>(it) }.getOrNull() } ?: return
        works.getOrPut("$source|${k.url}") { SManga.create().also { it.url = k.url; it.title = k.title; it.memo = k.memo } }
        for (c in k.chapters) put(source, k.url, SChapter.create().also { it.url = c.url; it.name = c.name; it.number = c.number; it.memo = c.memo; it.volume = c.volume; it.scanlators = c.groups; it.date_upload = c.at; it.language = c.lang }, before = true)
    }

    private companion object {
        const val MOST = 1000
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    }
}
