package app.kurokawa.manga.verify

import java.util.zip.CRC32
import java.util.zip.Inflater
import java.util.zip.ZipException

/**
 * The files inside a JAR or an APK, out of its bytes in memory: the file on the disk is read once, and what was checked is
 * what is looked through and what is run. Stricter than the usual readers, so that no two of them can see two different
 * files: nothing before, behind or between its parts that they disagree on, no name twice, no encryption, no parts beyond
 * four gigabytes.
 */
class Archive(private val bytes: ByteArray) {
    private class Part(val method: Int, val at: Int, val packed: Int, val size: Int, val crc: Long)
    private val parts = LinkedHashMap<String, Part>()

    /** Folders too: their names end with a slash. */
    val names: Set<String> get() = parts.keys
    /** How much all of it unpacks to, by its own word; more than that is never unpacked. */
    val size: Long

    init {
        val end = (bytes.size - 22 downTo maxOf(0, bytes.size - 22 - 0xffff)).firstOrNull { int(it) == END && it + 22 + short(it + 20) == bytes.size } ?: broken("no end")
        val n = short(end + 10); val start = int(end + 16)
        if (int(end + 4) != 0 || short(end + 8) != n || start < 0 || start.toLong() + int(end + 12) != end.toLong()) broken("its list is not where it should be")
        var at = start
        var total = 0L
        repeat(n) {
            if (at + 46 > end || int(at) != ENTRY) broken("its list ends early")
            val name = text(at + 46, short(at + 28))
            val from = int(at + 42); val packed = int(at + 20); val size = int(at + 24)
            if (short(at + 8) and 1 != 0 || packed < 0 || size < 0 || from < 0 || from + 30 > start || int(from) != LOCAL || text(from + 30, short(from + 26)) != name) broken("$name is not where it should be")
            val data = from + 30L + short(from + 26) + short(from + 28)
            val method = short(at + 10)
            if (data + packed > start || (method != 0 && method != 8) || (method == 0 && packed != size)) broken("$name cannot be read")
            if (parts.put(name, Part(method, data.toInt(), packed, size, int(at + 16).toLong() and 0xffffffffL)) != null) broken("$name is there twice")
            total += size
            at += 46 + short(at + 28) + short(at + 30) + short(at + 32)
        }
        if (at != end) broken("something is behind its list")
        size = total
    }

    operator fun contains(name: String) = name in parts

    operator fun get(name: String): ByteArray? {
        val p = parts[name] ?: return null
        val out = if (p.method == 0) bytes.copyOfRange(p.at, p.at + p.size) else unpack(name, p)
        if (CRC32().apply { update(out) }.value != p.crc) broken("$name is damaged")
        return out
    }

    private fun unpack(name: String, p: Part): ByteArray {
        val out = ByteArray(p.size)
        val i = Inflater(true)
        try {
            i.setInput(bytes, p.at, p.packed)
            var n = 0
            while (n < out.size) { val m = i.inflate(out, n, out.size - n); if (m == 0) break; n += m }
            // Its end is only seen by asking for more, and there must be none.
            if (n != out.size || (!i.finished() && (i.inflate(ByteArray(1)) != 0 || !i.finished()))) broken("$name is not as long as it says")
            return out
        } catch (e: java.util.zip.DataFormatException) {
            throw ZipException("$name: ${e.message}")
        } finally {
            i.end()
        }
    }

    private fun short(at: Int) = (bytes[at].toInt() and 0xff) or ((bytes[at + 1].toInt() and 0xff) shl 8)
    private fun int(at: Int) = short(at) or (short(at + 2) shl 16)
    private fun text(at: Int, n: Int): String { if (at + n > bytes.size) broken("a name is cut off"); return String(bytes, at, n, Charsets.UTF_8) }

    private companion object {
        const val END = 0x06054b50
        const val ENTRY = 0x02014b50
        const val LOCAL = 0x04034b50
        fun broken(why: String): Nothing = throw ZipException(why)
    }
}
