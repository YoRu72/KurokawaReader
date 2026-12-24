package app.kurokawa.manga.verify

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** What a phone's compiled file names. Nothing in it is run, and one that is not whole throws. */
class Dex(private val bytes: ByteArray) {
    class Call(val owner: String, val name: String)

    init { require(bytes.size > 0x70 && bytes[0] == 'd'.code.toByte() && bytes[1] == 'e'.code.toByte() && bytes[2] == 'x'.code.toByte()) { "not a compiled file" } }

    private val d = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    private val strings = d.getInt(0x3c); private val types = d.getInt(0x44)

    private fun text(i: Int): String {
        var at = d.getInt(strings + 4 * i)
        while (bytes[at++] < 0) Unit // its length
        var end = at
        while (bytes[end] != 0.toByte()) end++
        return String(bytes, at, end - at, Charsets.UTF_8)
    }

    private fun type(i: Int) = text(d.getInt(types + 4 * i)).removePrefix("L").removeSuffix(";")

    /** Every method it calls or has, by its owner («a/B») and name. */
    val calls: Sequence<Call> get() {
        val at = d.getInt(0x5c)
        return (0 until d.getInt(0x58)).asSequence().map { Call(type(d.getShort(at + 8 * it).toInt() and 0xffff), text(d.getInt(at + 8 * it + 4))) }
    }

    /** What the classes in it are made from. */
    val parents: Sequence<String> get() {
        val at = d.getInt(0x64)
        return (0 until d.getInt(0x60)).asSequence().map { d.getInt(at + 32 * it + 8) }.filter { it >= 0 }.map(::type)
    }
}
