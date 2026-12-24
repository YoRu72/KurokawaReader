package app.kurokawa.manga

import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream

/** Writes the published index' wire form by its field numbers, so that the reader is not tested against itself. */
class Proto {
    private val out = ByteArrayOutputStream()

    private fun varint(v: Long) { var x = v; while (x and 0x7fL.inv() != 0L) { out.write((x.toInt() and 0x7f) or 0x80); x = x ushr 7 }; out.write(x.toInt()) }
    fun num(field: Int, v: Long) = apply { varint((field.toLong() shl 3)); varint(v) }
    fun bytes(field: Int, v: ByteArray) = apply { varint((field.toLong() shl 3) or 2); varint(v.size.toLong()); out.write(v) }
    fun text(field: Int, v: String) = bytes(field, v.toByteArray())
    fun msg(field: Int, make: Proto.() -> Unit) = bytes(field, Proto().apply(make).done())
    fun done(): ByteArray = out.toByteArray()
}

fun gzip(b: ByteArray): ByteArray = ByteArrayOutputStream().also { o -> GZIPOutputStream(o).use { it.write(b) } }.toByteArray()

class Src(val id: Long, val name: String = "One", val lang: String = "en", val home: String = "https://one.example")

fun Proto.extension(pkg: String, code: Long, name: String = "One", lib: String = "1.6", warning: Long = 1, jar: String? = "https://files.example/$pkg.jar", apk: String? = null, sources: List<Src> = listOf(Src(1))) = msg(1) {
    text(1, name); text(2, pkg)
    msg(3) { if (apk != null) text(1, apk); text(2, "https://files.example/icon.png"); if (jar != null) text(501, jar) }
    text(4, lib); num(5, code); text(6, "$lib.${code % 1000}"); num(7, warning)
    for (s in sources) msg(8) { num(1, s.id); text(2, s.name); text(3, s.lang); text(4, s.home) }
}

fun index(key: String, extensions: Proto.() -> Unit): ByteArray =
    gzip(Proto().apply { text(1, "A repository"); text(2, "AR"); text(3, key); msg(4) { text(1, "https://repo.example") }; msg(101, extensions) }.done())
