package app.kurokawa.manga.jobs

import app.kurokawa.manga.run.Pictures
import java.io.File
import java.io.RandomAccessFile

/** What can be told of a picture's file without unpacking it. */
internal object Look {
    val EXT = mapOf("image/jpeg" to "jpg", "image/png" to "png", "image/gif" to "gif", "image/webp" to "webp", "image/avif" to "avif", "image/heic" to "heic", "image/jxl" to "jxl", "image/bmp" to "bmp")

    /** Whether its end is there, for the kinds that have one. (Some sites cut theirs themselves: [Jobs] asks twice.) */
    fun whole(f: File): Boolean = RandomAccessFile(f, "r").use { r ->
        val head = r.part(0, 32)
        when (Pictures.type(head)) {
            "image/jpeg" -> r.tail(64 * 1024).let { t -> (t.size - 2 downTo 0).any { t[it] == 0xff.toByte() && t[it + 1] == 0xd9.toByte() } }
            "image/png" -> r.tail(4096).decodeToString().contains("IEND")
            "image/gif" -> r.tail(64).any { it == 0x3b.toByte() }
            "image/webp" -> r.length() + 1 >= 8 + int(head, 4)
            null -> false
            else -> true
        }
    }

    /** Width and height, null for a kind that is not read here. */
    fun shape(f: File): Pair<Int, Int>? = try {
        RandomAccessFile(f, "r").use { r ->
            val h = r.part(0, 40)
            when (Pictures.type(h)) {
                "image/png" -> big(h, 16, 4) to big(h, 20, 4)
                "image/gif" -> small(h, 6) to small(h, 8)
                "image/webp" -> when (h.copyOfRange(12, 16).decodeToString()) {
                    "VP8X" -> 1 + (small(h, 24) or (u(h, 26) shl 16)) to 1 + (small(h, 27) or (u(h, 29) shl 16))
                    "VP8L" -> int(h, 21).toInt().let { (it and 0x3fff) + 1 to (it ushr 14 and 0x3fff) + 1 }
                    "VP8 " -> (small(h, 26) and 0x3fff) to (small(h, 28) and 0x3fff)
                    else -> null
                }
                "image/jpeg" -> jpeg(r)
                else -> null
            }
        }?.takeIf { it.first > 0 && it.second > 0 }
    } catch (_: java.io.IOException) { null } catch (_: IndexOutOfBoundsException) { null }

    private fun jpeg(r: RandomAccessFile): Pair<Int, Int>? {
        var at = 2L
        while (at + 9 < r.length()) {
            val m = r.part(at, 9)
            if (m[0] != 0xff.toByte()) return null
            val kind = u(m, 1)
            if (kind == 0xff) { at++; continue }
            // (The start of a frame, whatever it is packed by; three numbers in between mean something else.)
            if (kind in 0xc0..0xcf && kind != 0xc4 && kind != 0xc8 && kind != 0xcc) return big(m, 7, 2) to big(m, 5, 2)
            at += 2 + if (kind == 0x01 || kind in 0xd0..0xd8) 0 else big(m, 2, 2)
        }
        return null
    }

    /** The same picture at another place: as wide for its height, within one part in a hundred. */
    fun alike(a: File, b: File): Boolean {
        val (x, y) = shape(a) ?: return false; val (v, w) = shape(b) ?: return false
        return kotlin.math.abs(x.toDouble() / y / (v.toDouble() / w) - 1) <= 0.01
    }

    private fun RandomAccessFile.part(at: Long, n: Int): ByteArray { seek(at); val b = ByteArray(minOf(n.toLong(), maxOf(0, length() - at)).toInt()); readFully(b); return b }
    private fun RandomAccessFile.tail(n: Int) = part(maxOf(0, length() - n), n)
    private fun u(b: ByteArray, i: Int) = b[i].toInt() and 0xff
    private fun small(b: ByteArray, i: Int) = u(b, i) or (u(b, i + 1) shl 8)
    private fun int(b: ByteArray, i: Int) = (small(b, i).toLong() or (small(b, i + 2).toLong() shl 16))
    private fun big(b: ByteArray, i: Int, n: Int) = (0 until n).fold(0) { a, k -> (a shl 8) or u(b, i + k) }
}
