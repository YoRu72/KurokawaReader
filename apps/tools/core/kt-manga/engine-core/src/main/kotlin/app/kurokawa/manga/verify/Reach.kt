package app.kurokawa.manga.verify

import java.io.ByteArrayInputStream
import java.io.DataInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Whether an extension's own code reaches past the network client it is given: starts programs, opens connections of its
 * own, or brings in code while it runs. Nothing published today does, so it is worth a word to the reader. Such an
 * extension is not refused, and this is no wall: it finds what is called by its name.
 */
internal object Reach {
    /** Any use of these. */
    private val classes = setOf(
        "java/lang/ProcessBuilder", "java/net/Socket", "java/net/ServerSocket", "java/net/DatagramSocket", "java/net/MulticastSocket",
        "java/nio/channels/SocketChannel", "java/nio/channels/ServerSocketChannel", "java/nio/channels/DatagramChannel", "java/net/URLClassLoader",
    )
    private val members = setOf(
        "java/lang/Runtime.exec", "java/lang/Runtime.load", "java/lang/Runtime.loadLibrary", "java/lang/System.load", "java/lang/System.loadLibrary",
        "java/net/URL.openConnection", "java/net/URL.openStream",
    )

    private fun reaches(owner: String, name: String) = owner in classes || name == "defineClass" || "$owner.$name" in members

    /** For one entry of the file: a compiled class, or all of a phone's. A file that is neither says nothing. */
    fun of(name: String, bytes: ByteArray): Boolean = try {
        when {
            name.endsWith(".class") -> jvm(bytes)
            name.endsWith(".dex") -> dex(bytes)
            else -> false
        }
    } catch (_: Exception) {
        // What this cannot read is not what a compiler wrote: that is worth the same word.
        true
    }

    private fun jvm(bytes: ByteArray): Boolean {
        val d = DataInputStream(ByteArrayInputStream(bytes))
        require(d.readInt() == 0xCAFEBABE.toInt())
        d.readInt()
        val n = d.readUnsignedShort()
        val texts = arrayOfNulls<String>(n)
        val a = IntArray(n); val b = IntArray(n); val tag = IntArray(n)
        var i = 1
        while (i < n) {
            tag[i] = d.readUnsignedByte()
            when (tag[i]) {
                1 -> texts[i] = d.readUTF()
                7, 8, 16, 19, 20 -> a[i] = d.readUnsignedShort()
                9, 10, 11, 12, 17, 18 -> { a[i] = d.readUnsignedShort(); b[i] = d.readUnsignedShort() }
                15 -> { d.readUnsignedByte(); d.readUnsignedShort() }
                3, 4 -> d.readInt()
                5, 6 -> { d.readLong(); i++ }
                else -> throw IllegalArgumentException()
            }
            i++
        }
        return (1 until n).any { tag[it] in 9..11 && reaches(texts[a[a[it]]]!!, texts[a[b[it]]]!!) }
    }

    private fun dex(bytes: ByteArray): Boolean {
        require(bytes.size > 0x70 && bytes[0] == 'd'.code.toByte() && bytes[1] == 'e'.code.toByte() && bytes[2] == 'x'.code.toByte())
        val d = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        val strings = d.getInt(0x3c); val types = d.getInt(0x44); val methods = d.getInt(0x5c)
        fun text(i: Int): String {
            var at = d.getInt(strings + 4 * i)
            while (bytes[at++] < 0) Unit // its length
            var end = at
            while (bytes[end] != 0.toByte()) end++
            return String(bytes, at, end - at, Charsets.UTF_8)
        }
        return (0 until d.getInt(0x58)).any { m ->
            val owner = text(d.getInt(types + 4 * (d.getShort(methods + 8 * m).toInt() and 0xffff)))
            reaches(owner.removePrefix("L").removeSuffix(";"), text(d.getInt(methods + 8 * m + 4)))
        }
    }
}
