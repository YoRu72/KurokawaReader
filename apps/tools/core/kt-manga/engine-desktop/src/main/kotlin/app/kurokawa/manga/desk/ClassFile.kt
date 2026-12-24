package app.kurokawa.manga.desk

import java.io.ByteArrayInputStream
import java.io.DataInputStream

/** Which classes and members a compiled class names, and which members it has itself. Nothing in it is run. */
internal class ClassFile(bytes: ByteArray) {
    class Member(val owner: String, val name: String, val desc: String)

    val name: String
    val parent: String?
    val interfaces: List<String>
    /** Every class it names, arrays as what they are arrays of. */
    val classes: Set<String>
    val uses: List<Member>
    /** «name:descriptor» of its own fields and methods. */
    val members: Set<String>

    init {
        val d = DataInputStream(ByteArrayInputStream(bytes))
        require(d.readInt() == 0xCAFEBABE.toInt()) { "not a class" }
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
                else -> throw IllegalArgumentException("a class of another kind")
            }
            i++
        }
        fun classAt(k: Int) = texts[a[k]]!!
        classes = (1 until n).filter { tag[it] == 7 }.mapNotNullTo(HashSet()) { plain(classAt(it)) }
        uses = (1 until n).filter { tag[it] in 9..11 }.map { Member(classAt(a[it]), texts[a[b[it]]]!!, texts[b[b[it]]]!!) }
        d.readUnsignedShort()
        name = classAt(d.readUnsignedShort())
        parent = d.readUnsignedShort().takeIf { it != 0 }?.let(::classAt)
        interfaces = List(d.readUnsignedShort()) { classAt(d.readUnsignedShort()) }
        members = HashSet<String>().also { all ->
            repeat(2) {
                repeat(d.readUnsignedShort()) {
                    d.readUnsignedShort()
                    all += texts[d.readUnsignedShort()] + ":" + texts[d.readUnsignedShort()]
                    repeat(d.readUnsignedShort()) { d.readUnsignedShort(); d.skipNBytes(d.readInt().toLong()) }
                }
            }
        }
    }

    companion object {
        /** «[[Lone/Two;» → «one/Two»; null for an array of numbers. */
        fun plain(name: String): String? = name.trimStart('[').let { t -> if (t.length == name.length) t else if (t.startsWith("L")) t.drop(1).dropLast(1) else null }
    }
}
