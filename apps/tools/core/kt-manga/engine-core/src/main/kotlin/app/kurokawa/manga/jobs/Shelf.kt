package app.kurokawa.manga.jobs

import app.kurokawa.manga.run.Picture
import app.kurokawa.manga.store.replaceWith
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest

/** The pages of a chapter that is not whole yet, in the app's own folder: 007.jpg, and beside them which list they are of. */
internal class Shelf(val dir: File) {
    /** [source], [url]: the way they came. [keys]: a page's own mark, to know it again in a list that is asked for later. */
    @Serializable class List(val source: Long, val url: String, val release: String, val keys: kotlin.collections.List<String>)

    private val file = File(dir, "list.json")
    var list: List? = runCatching { json.decodeFromString<List>(file.readText()) }.getOrNull()
        private set
    private val have = sortedMapOf<Int, File>()

    init {
        for (f in dir.listFiles().orEmpty()) if (f.name.endsWith(".tmp")) f.delete() else f.nameWithoutExtension.toIntOrNull()?.let { have[it - 1] = f }
        if (list == null && have.isNotEmpty()) clear()
    }

    val size: Int @Synchronized get() = have.size
    @Synchronized operator fun get(i: Int): File? = have[i]
    @Synchronized fun missing(): kotlin.collections.List<Int> = list!!.keys.indices.filter { it !in have }
    @Synchronized fun kept(): kotlin.collections.List<Int> = have.keys.toList()
    @Synchronized fun pages(): kotlin.collections.List<File> = have.values.toList()
    @Synchronized fun bytes(): Long = have.values.sumOf { it.length() }

    fun tmp(i: Int) = File(dir.apply { mkdirs() }, "$i.tmp")
    @Synchronized fun put(i: Int, tmp: File, ext: String) {
        val f = File(dir, "${(i + 1).toString().padStart(3, '0')}.$ext")
        have[i]?.takeIf { it != f }?.delete()
        if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw java.io.IOException("a page cannot be kept") }
        have[i] = f
    }

    /** From now on they are this list's. */
    @Synchronized fun of(l: List) { dir.mkdirs(); file.replaceWith(json.encodeToString(l)); list = l }
    @Synchronized fun clear() { dir.deleteRecursively(); have.clear(); list = null }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }
        /** A page by its address, without what sites change every time. */
        fun key(p: Picture): String = MessageDigest.getInstance("SHA-1").digest((p.image ?: p.url).substringBefore('?').substringBefore('#').toByteArray()).joinToString("") { "%02x".format(it) }.take(12)
    }
}
