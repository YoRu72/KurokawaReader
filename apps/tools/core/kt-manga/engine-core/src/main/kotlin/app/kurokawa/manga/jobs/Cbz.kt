package app.kurokawa.manga.jobs

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

/** A chapter as one file: what it is (ComicInfo.xml, as other readers know it) and its pictures in order, as they came. */
internal object Cbz {
    const val INFO = "ComicInfo.xml"

    fun write(to: File, info: String, pages: List<File>) {
        val wide = if (pages.size > 999) 4 else 3
        FileOutputStream(to).use { file ->
            val z = ZipOutputStream(file.buffered(128 * 1024))
            z.stored(INFO, info.toByteArray())
            pages.forEachIndexed { i, p -> z.stored("${(i + 1).toString().padStart(wide, '0')}.${p.extension}", p) }
            z.finish(); z.flush()
            // (On the disk before it takes its name: a phone may be switched off at any time.)
            file.fd.sync()
        }
    }

    private fun ZipOutputStream.stored(name: String, bytes: ByteArray) = put(name, bytes.size.toLong(), CRC32().apply { update(bytes) }.value) { it.write(bytes) }
    private fun ZipOutputStream.stored(name: String, f: File) {
        val crc = CRC32(); val part = ByteArray(64 * 1024)
        f.inputStream().use { s -> while (true) { val n = s.read(part); if (n < 0) break; crc.update(part, 0, n) } }
        put(name, f.length(), crc.value) { out -> f.inputStream().use { it.copyTo(out, 64 * 1024) } }
    }
    /** Pictures are packed already. */
    private fun ZipOutputStream.put(name: String, size: Long, crc: Long, body: (OutputStream) -> Unit) {
        putNextEntry(ZipEntry(name).apply { method = ZipEntry.STORED; this.size = size; compressedSize = size; this.crc = crc })
        body(this); closeEntry()
    }

    /** How many pictures are in it, and the note this app left there; null when it is no whole archive. */
    fun read(f: File): Pair<Int, String?>? = try {
        ZipFile(f).use { z ->
            val info = z.getEntry(INFO)?.let { e -> z.getInputStream(e).use { it.readBytes().decodeToString() } }
            z.entries().asSequence().count { it.name.substringAfterLast('.').lowercase() in Look.EXT.values } to info?.substringAfter("<Notes>", "")?.substringBefore("</Notes>")?.let(::plain)?.ifEmpty { null }
        }
    } catch (_: IOException) { null }

    /** [fields] in the order given; what is not known is left out. */
    fun info(fields: List<Pair<String, Any?>>): String = buildString {
        append("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<ComicInfo xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\">\n")
        for ((k, v) in fields) { val s = v?.toString()?.trim().orEmpty(); if (s.isNotEmpty()) append("  <").append(k).append('>').append(safe(s)).append("</").append(k).append(">\n") }
        append("</ComicInfo>\n")
    }

    private fun safe(s: String) = buildString(s.length) {
        for (c in s) when {
            c == '&' -> append("&amp;")
            c == '<' -> append("&lt;")
            c == '>' -> append("&gt;")
            // (Signs that no such file may hold.)
            c < ' ' && c != '\n' && c != '\t' || c == '\ufffe' || c == '\uffff' -> {}
            else -> append(c)
        }
    }
    private fun plain(s: String) = s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}
