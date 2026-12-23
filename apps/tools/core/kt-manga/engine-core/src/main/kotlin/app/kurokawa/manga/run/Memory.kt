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
 */
internal class Memory(private val dir: File) {
    private class Lru<K, V>(private val most: Int) : LinkedHashMap<K, V>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = size > most
    }

    @Serializable private class Kept(val url: String, val title: String, val memo: JsonObject, val chapters: List<Chapter>)
    @Serializable private class Chapter(val url: String, val name: String, val number: String? = null, val memo: JsonObject)

    // Copies in the app's own classes: a source's would keep its whole extension in memory.
    private val works = Lru<String, SManga>(3000)
    private val chapters = Lru<String, SChapter>(30_000)
    private val opened = HashSet<Long>()

    /** A copy: what a source does to it stays its own business until it is handed back. */
    @Synchronized fun work(source: Long, url: String): SManga {
        read(source)
        return works["$source|$url"]?.copy() ?: SManga.create().also { it.url = url; it.title = "" }
    }

    @Synchronized fun chapter(source: Long, url: String): SChapter {
        read(source)
        return SChapter.create().also { c -> val had = chapters["$source|$url"]; if (had != null) c.copyFrom(had) else { c.url = url; c.name = "" } }
    }

    /** A work or a chapter by the address of either; a work when it could be both. */
    @Synchronized fun isChapter(source: Long, url: String): Boolean { read(source); return "$source|$url" in chapters && "$source|$url" !in works }

    /** Seen in a list. Only what is opened goes to the disk. */
    @Synchronized fun seen(source: Long, work: SManga) { works["$source|${work.url}"] = work.copy() }

    @Synchronized fun keep(source: Long, url: String, work: SManga) {
        works["$source|$url"] = work.copy()
        if (work.memo.isNotEmpty()) write(source, url)
    }

    @Synchronized fun keep(source: Long, url: String, list: List<SChapter>) {
        for (c in list) chapters["$source|${c.url}"] = SChapter.create().also { it.copyFrom(c) }
        if (list.any { it.memo.isNotEmpty() } || works["$source|$url"]?.memo?.isNotEmpty() == true) write(source, url, list)
    }

    private fun folder(source: Long) = File(dir, source.toString())
    private fun file(source: Long, url: String) = File(folder(source), MessageDigest.getInstance("SHA-1").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }.take(20) + ".json")

    private fun write(source: Long, url: String, list: List<SChapter>? = null) {
        val file = file(source, url)
        val work = works["$source|$url"]
        // Details asked again without the chapters do not lose the chapters' notes.
        val kept = list?.map { Chapter(it.url, it.name, it.number, it.memo) } ?: runCatching { json.decodeFromString<Kept>(file.readText()).chapters }.getOrElse { emptyList() }
        file.parentFile.mkdirs()
        file.replaceWith(json.encodeToString(Kept(url, work?.title.orEmpty(), work?.memo ?: JsonObject(emptyMap()), kept)))
        val all = file.parentFile.listFiles().orEmpty()
        if (all.size > MOST) all.sortedBy { it.lastModified() }.take(all.size - MOST).forEach { it.delete() }
    }

    private fun read(source: Long) {
        if (!opened.add(source)) return
        for (f in folder(source).listFiles().orEmpty().sortedBy { it.lastModified() }) {
            val k = runCatching { json.decodeFromString<Kept>(f.readText()) }.getOrNull() ?: continue
            works["$source|${k.url}"] = SManga.create().also { it.url = k.url; it.title = k.title; it.memo = k.memo }
            for (c in k.chapters) chapters["$source|${c.url}"] = SChapter.create().also { it.url = c.url; it.name = c.name; it.number = c.number; it.memo = c.memo }
        }
    }

    private companion object {
        const val MOST = 300
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    }
}
