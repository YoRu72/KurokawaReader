package app.kurokawa.manga.run

import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.store.replaceWith
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

/**
 * Which extensions were at work when the engine ended by itself. An extension's code runs in the engine's own process, and
 * some faults (memory of the native parts, a stack that runs over) end all of it, with nobody left to say who it was. So
 * what is being asked is written into a small file first, which outlives the process, and is struck out again after it.
 *
 * One that was at work two such times in a row, with no good answer in between, is left alone until there is another
 * version of it, or for a week. [fell]: whether the process before this one did end so; the app that started it knows.
 */
internal class Marks(dir: File, fell: Boolean, private val now: () -> Long) : Closeable {
    @Serializable private class Strike(val code: Long, val times: Int, val at: Long)

    private val file = File(dir, "marks.json")
    private val strikes: HashMap<String, Strike> = runCatching { HashMap(json.decodeFromString<Map<String, Strike>>(file.readText())) }.getOrElse { HashMap() }
    private val lines: RandomAccessFile?
    private val free = ArrayDeque<Int>()

    init {
        dir.mkdirs()
        lines = try { RandomAccessFile(File(dir, "atwork"), "rw") } catch (_: IOException) { null }
        if (lines != null) try {
            val all = ByteArray(PLACES * LINE); val n = lines.length().coerceAtMost(all.size.toLong()).toInt()
            lines.seek(0); lines.readFully(all, 0, n)
            if (fell) {
                (0 until n / LINE).map { all.decodeToString(it * LINE, (it + 1) * LINE).substringBefore('\n').trim('\u0000', ' ') }.filter { it.isNotEmpty() }.toSet().forEach { l ->
                    val pkg = l.substringBefore(' '); val code = l.substringAfter(' ').toLongOrNull() ?: return@forEach
                    val had = strikes[pkg]?.takeIf { it.code == code }
                    strikes[pkg] = Strike(code, (had?.times ?: 0) + 1, now())
                }
                save()
            }
            lines.setLength(0); lines.setLength(all.size.toLong())
        } catch (_: IOException) {}
        repeat(PLACES) { free += it }
    }

    @Synchronized fun marked(e: ExtensionEntry): Boolean = strikes[e.pkg]?.let { e.code <= it.code && counts(it) } == true
    private fun counts(s: Strike) = s.times >= 2 && now() - s.at < WEEK

    /** The same as long as [marked] would say the same of everything. */
    @Synchronized fun stand(): Set<String> = if (strikes.isEmpty()) emptySet() else strikes.filterValues(::counts).keys.toSet()

    /** The place to give to [end] afterwards. */
    @Synchronized fun begin(e: ExtensionEntry): Int = (free.removeFirstOrNull() ?: -1).also { write(it, "${e.pkg} ${e.code}") }

    /** [good]: it gave an answer, so whatever happened before was not its doing or is over. */
    @Synchronized fun end(place: Int, e: ExtensionEntry, good: Boolean) {
        if (place >= 0) { write(place, ""); free.addFirst(place) }
        if (good && strikes.isNotEmpty() && strikes.remove(e.pkg) != null) save()
    }

    private fun write(place: Int, what: String) {
        if (place < 0) return
        try { lines?.run { seek(place.toLong() * LINE); write(what.toByteArray().copyOf(LINE).also { it[LINE - 1] = '\n'.code.toByte() }) } } catch (_: IOException) {}
    }
    private fun save() = file.replaceWith(json.encodeToString<Map<String, Strike>>(strikes))
    override fun close() { try { lines?.close() } catch (_: IOException) {} }

    private companion object {
        const val PLACES = 64
        const val LINE = 160
        const val WEEK = 7 * 24 * 3600_000L
        val json = Json { ignoreUnknownKeys = true }
    }
}
