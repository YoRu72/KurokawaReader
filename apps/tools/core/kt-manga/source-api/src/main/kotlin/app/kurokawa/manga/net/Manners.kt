package app.kurokawa.manga.net

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import okhttp3.Headers
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlin.math.ceil

/** How long ago the stamp [at] was. One that lies in the future was made by a clock that has been put right since: long ago. */
fun age(at: Long, now: Long): Long = when {
    at <= now -> now - at
    at - now < 5 * 60_000 -> 0
    else -> Long.MAX_VALUE
}

/**
 * Which sites asked for a pause, and until when. Until then nobody asks them anything, whatever extension wants to; it is
 * kept on disk, because a site that said «in an hour» does not mean «or when you were started again». [site] tells which
 * addresses belong together.
 */
class Manners(private val now: () -> Long = System::currentTimeMillis, private val site: (String) -> String = { it }, private val file: File? = null) {
    /** [step]: how many pauses in a row were our own guess, because the site did not say how long. */
    private class Rest(val from: Long, val until: Long, val step: Int)

    private val rests = HashMap<String, Rest>()

    init {
        try {
            if (file != null && file.exists()) for ((k, v) in Json.parseToJsonElement(file.readText()).jsonObject) v.jsonArray.map { it.jsonPrimitive.long }.let { (from, until, step) -> rests[k] = Rest(from, until, step.toInt()) }
            rests.values.removeAll { age(it.until, now()) in DAY until Long.MAX_VALUE }
        } catch (_: Exception) {
            rests.clear()
        }
    }

    /** What the site at [host] answered, when it was «slow down» in any form: the seconds until it may be asked again. */
    @Synchronized fun said(host: String, code: Int, headers: Headers): Int? {
        if (code != 429 && code != 503) return null
        val said = said(headers, now())
        // «Too many» is about us, and holds for the whole site. «Not now» without a word may be one tired machine of it.
        val key = if (said == null && code == 503) "=$host" else site(host)
        val had = rests[key]
        val left = left(had)
        // Several were on their way when the pause began: one pause, not a longer one for each.
        if (said == null && left > 0) return seconds(left)
        val steps = if (code == 429) TOO_MANY else NOT_NOW
        val step = had?.step ?: 0
        val ms = (said ?: steps[minOf(step, steps.size - 1)]) * 1000L
        rests[key] = Rest(now(), now() + maxOf(ms, left), if (said == null) step + 1 else step)
        save()
        return seconds(maxOf(ms, left))
    }

    /** It was no «slow down» after all: the site at [host] wants to see its reader, who comes to it at once. */
    @Synchronized fun unsaid(host: String) {
        if (listOf("=$host", site(host)).count { rests.remove(it) != null } > 0) save()
    }

    /** It answered as it should. */
    @Synchronized fun answered(host: String) {
        var gone = false
        for (key in arrayOf("=$host", site(host))) if (key in rests && left(rests[key]) == 0L) { rests.remove(key); gone = true }
        if (gone) save()
    }

    /** How many seconds are left of the pause [host] asked for; 0: none. */
    @Synchronized fun rests(host: String): Int = seconds(maxOf(left(rests["=$host"]), left(rests[site(host)])))

    private fun left(r: Rest?): Long = if (r == null || age(r.from, now()) > MOST * 1000L) 0 else (r.until - now()).coerceIn(0, MOST * 1000L)
    private fun seconds(ms: Long): Int = ((ms + 999) / 1000).toInt()

    private fun save() {
        if (file == null) return
        try {
            file.absoluteFile.parentFile.mkdirs()
            val part = File("${file.path}.part")
            part.writeText(JsonObject(rests.mapValues { (_, r) -> JsonArray(listOf(r.from, r.until, r.step).map { JsonPrimitive(it) }) }).toString())
            Files.move(part.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
        } catch (_: IOException) {
        }
    }

    companion object {
        /** Seven days: whatever a site or a clock says, it is tried again then. */
        const val MOST = 7 * 24 * 3600
        private const val DAY = 24 * 3600 * 1000L
        private val TOO_MANY = intArrayOf(30, 120, 600, 3600)
        private val NOT_NOW = intArrayOf(10, 60, 600)
        private val NAMES = listOf("Retry-After", "X-RateLimit-Retry-After", "X-RateLimit-Reset", "RateLimit-Reset")

        /**
         * The seconds the site asks for: said as a number, as a date, or as the moment itself in seconds or milliseconds
         * (MangaDex). A moment is measured by the site's own clock, when it says what time it has.
         */
        fun said(headers: Headers, now: Long): Int? {
            val here = headers.getDate("Date")?.time ?: now
            for (name in NAMES) {
                val n = headers[name]?.trim()?.toDoubleOrNull()
                val seconds = when {
                    n == null -> headers.getDate(name)?.let { (it.time - here) / 1000.0 }
                    n > 1e12 -> (n - here) / 1000
                    n > 1e9 -> n - here / 1000.0
                    else -> n
                }
                if (seconds != null && seconds > 0) return ceil(seconds).coerceAtMost(MOST.toDouble()).toInt()
            }
            return null
        }
    }
}
