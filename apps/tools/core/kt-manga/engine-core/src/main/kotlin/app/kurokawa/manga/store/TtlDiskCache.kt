// Ported from Mihon's TtlDiskCache.kt (core/common, mihon.core.common.cache) and ChapterCache.kt (mihon.data.cache), commit
// e432937015fd6a8ba91f9cfec4e1692e6a265c3c, Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project, Apache License 2.0
// (LICENSES/Apache-2.0-mihon.txt). Changed: no index file, the files' own times say when they were written; a bound in
// bytes and one in free room beside the age; blocking, for the engine's own threads; a page list that led to a picture
// which is not there any more is forgotten; one that goes by when a file was used last, as the disk cache of its covers does.
package app.kurokawa.manga.store

import okio.ByteString.Companion.encodeUtf8
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID

/**
 * Files that are gone [ttl] ms after they were written, and never more than [max] bytes together: the oldest go first. One
 * is written beside its place and moved there when it is whole, so a crash leaves the old one or none. [used]: their time
 * begins anew whenever they are used, and the longest unused go first.
 *
 * Files are read with [Files.newInputStream]: Windows lets nobody delete one that is open in Java's older way.
 */
class TtlDiskCache(val directory: File, private val ttl: Long, private var max: Long, private val free: Long = 200L * 1024 * 1024, private val used: Boolean = false, private val now: () -> Long = System::currentTimeMillis) {
    private class Entry(val file: File, val size: Long, var at: Long)

    /** In the order they were written, or used. */
    private val entries = LinkedHashMap<String, Entry>(16, 0.75f, used)
    private var loaded = false
    private var size = 0L

    @Synchronized fun total(): Long { load(); entries.values.filterNot { it.file.exists() }.forEach(::drop); return size }

    /** Null: there is none, its time is over, or the system took it. [mark]: a few letters that are kept in the file's name, for [clear]. */
    @Synchronized fun get(key: String, mark: String = ""): File? {
        load(); settle()
        val e = entries[mark + name(key)] ?: return null
        if (over(e) || !e.file.exists()) { drop(e); return null }
        // (The file says it for the next start; to the hour is enough.)
        if (used && now() - e.at > HOUR) { e.at = now(); e.file.setLastModified(e.at) }
        return e.file
    }

    /** Its text and how old it is; null as [get]. */
    @Synchronized fun text(key: String, mark: String = ""): Pair<String, Long>? = get(key, mark)?.let { f -> try { String(Files.readAllBytes(f.toPath())) to now() - entries.getValue(f.name).at } catch (_: IOException) { null } }

    /** Whether there is room on the disk to keep anything. */
    fun open(): Boolean = generateSequence(directory) { it.parentFile }.first { it.exists() }.usableSpace >= free

    /** Its room is another one from now on: what is too much for it goes at once. */
    @Synchronized fun room(bytes: Long) { if (bytes == max) return; max = bytes; if (loaded) sweep(null) else load() }

    @Synchronized fun remove(key: String, mark: String = "") { load(); entries[mark + name(key)]?.let(::drop) }

    @Synchronized fun clear(mark: String = "") { load(); entries.values.filter { it.file.name.startsWith(mark) }.forEach(::drop) }

    /** What is written to it is there only after [Writer.keep]. A disk that is full costs the copy, never the picture. */
    inner class Writer(key: String, mark: String = "") : Closeable {
        private val name = mark + name(key)
        private val temp = File(directory, "$name.$TEMP${UUID.randomUUID()}")
        private val out = try { synchronized(this@TtlDiskCache) { load() }; directory.mkdirs(); if (directory.usableSpace < free) null else temp.outputStream() } catch (_: IOException) { null }
        private var whole = out != null

        fun write(bytes: ByteArray, n: Int) { if (whole) try { out!!.write(bytes, 0, n) } catch (_: IOException) { whole = false } }

        fun keep() {
            if (!whole) return
            try {
                out!!.close()
                val file = File(directory, name)
                synchronized(this@TtlDiskCache) {
                    entries[name]?.let(::drop)
                    Files.move(temp.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
                    val e = Entry(file, file.length(), now()); entries[name] = e; size += e.size
                    settle(); sweep(e)
                }
            } catch (_: IOException) { /* the next one is fetched again */ }
        }

        override fun close() { try { out?.close() } catch (_: IOException) { /* gone with it */ }; temp.delete() }
    }

    fun put(key: String, bytes: ByteArray, mark: String = "") = Writer(key, mark).use { it.write(bytes, bytes.size); it.keep() }

    private fun load() {
        if (loaded) return
        loaded = true
        directory.listFiles().orEmpty().mapNotNull { f -> if (TEMP in f.name) null.also { f.delete() } else Entry(f, f.length(), f.lastModified()) }.sortedBy { it.at }.forEach { entries[it.file.name] = it; size += it.size }
        settle(); sweep(null)
    }

    /** Written after now: the clock was set back. They are as old as this moment, and none lives for ever. */
    private fun settle() { val t = now(); for (e in entries.values) if (e.at > t) { e.at = t; e.file.setLastModified(t) } }

    private fun sweep(but: Entry?) {
        for (e in entries.values.toList()) { if (e === but || (!over(e) && size <= max)) continue; drop(e) }
    }

    private fun over(e: Entry) = now() - e.at >= ttl

    private fun drop(e: Entry) { if (entries.remove(e.file.name) != null) size -= e.size; e.file.delete() }

    private fun name(key: String) = key.encodeUtf8().sha256().hex()

    private companion object { const val TEMP = "tmp-"; const val HOUR = 3_600_000L }
}

/**
 * The page lists and the pictures of chapters read online: opened again within a day, a chapter is there at once and its
 * site is not asked. Many sites sign the addresses in a list, so it is only good for an hour; it is kept as long as the
 * pictures, for whoever needs no more than what is here, or cannot reach the site.
 */
class ChapterCache(root: File, now: () -> Long = System::currentTimeMillis, most: Long) {
    private val lists = TtlDiskCache(File(root, "pages"), 24 * HOUR, 4L * 1024 * 1024, now = now)
    private val images = TtlDiskCache(File(root, "images"), 24 * HOUR, most, now = now)

    class PageList(val text: String, val fresh: Boolean)

    /** [chapter]: which one it is; [key]: that, and how it was asked for. */
    fun list(chapter: String, key: String): PageList? = lists.text(key, "$chapter-")?.let { (text, age) -> PageList(text, age < HOUR) }
    fun list(chapter: String, key: String, text: String) = lists.put(key, text.toByteArray(), "$chapter-")
    /** A picture of it cannot be had: its address may have run out, and the list is asked for anew. */
    fun failed(chapter: String) = lists.clear("$chapter-")

    fun image(picture: String): File? = images.get(picture)
    fun writer(picture: String) = images.Writer(picture)
    /** Whether a picture that is shown now can stay here. */
    fun open() = images.open()

    fun total() = lists.total() + images.total()
    /** For the pictures; the lists have their own few megabytes. */
    fun room(bytes: Long) = images.room(bytes)
    fun clear() { lists.clear(); images.clear() }

    private companion object { const val HOUR = 3_600_000L }
}
