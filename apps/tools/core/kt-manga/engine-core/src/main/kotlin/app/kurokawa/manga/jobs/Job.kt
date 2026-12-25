package app.kurokawa.manga.jobs

import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WireChapter
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.security.MessageDigest

/** One address a chapter can be had from. [release]: its upload; two of the same upload hold the same pictures. [of]: the work it stands under, where [url] does not say. */
internal class Way(val source: Long, val url: String, val release: JsonObject, val note: String?, val of: String?) {
    /** The chapter for its source, as the page's words about it have it. */
    fun row(info: JsonObject?): WireChapter {
        val n = info?.real("number")?.let { a -> info.number("part")?.takeIf { a % 1 == 0.0 }?.let { "${a.toLong()}.$it".toDouble() } ?: a }
        val name = release.text("title") ?: info?.text("title") ?: n?.let { "Chapter " + it.toBigDecimal().stripTrailingZeros().toPlainString() }.orEmpty()
        return WireChapter(url, name, n, info?.text("volume"), release.words("groups"), release.number("at")?.takeIf { it > 0 }, release.text("lang")?.takeIf { it != "all" && it != "other" }, note = note)
    }
    val upload = release.text("id") ?: "$source|$url"
}

/** What went wrong with one way, as the page names it (jobsNative.ts, JobError). */
internal class Tried(val place: Int, val error: String)

/** A chapter to download: what the page [asked] stays as it wrote it, and what changes meanwhile stands beside it (JobLive). */
internal class Job(val asked: JsonObject) {
    val id = asked.text("id") ?: throw IllegalArgumentException("a job without an id")
    val key = MessageDigest.getInstance("SHA-1").digest(id.toByteArray()).joinToString("") { "%02x".format(it) }.take(20)

    var stage = asked.text("stage") ?: WAITING
    var pause = asked.text("pause")
    var error = asked.text("error")
    var place = asked.number("place")?.toInt() ?: 0
    var tried = (asked["tried"] as? JsonArray).orEmpty().mapNotNull { t -> (t as? JsonObject)?.let { Tried(it.number("place")?.toInt() ?: return@mapNotNull null, it.text("error") ?: return@mapNotNull null) } }
    var done = asked.number("done")?.toInt() ?: 0
    var total = asked.number("total")?.toInt() ?: 0
    var bytes = asked.number("bytes") ?: 0
    var speed = 0L
    var file = asked.text("file")
    var doneAt = asked.number("doneAt")
    /** Who it comes from, by name: true also when that extension is long gone. */
    var from: JsonObject? = asked["from"] as? JsonObject

    /** Counted since it was last told to go on: how often a site asked for a pause. */
    var limits = 0
    /** The machine had no room or no net for it: looked at again then. */
    var notBefore = 0L
    /** When it last changed, in the queue's own count. */
    var seq = 0L

    val folder = asked.text("folder").orEmpty()
    val name = asked.text("name").orEmpty()
    private val releases = listOfNotNull(asked["release"] as? JsonObject) + (asked["next"] as? JsonArray).orEmpty().filterIsInstance<JsonObject>()
    /** jobsNative.ts, placesOf: every open address, the best upload's first. */
    val ways: List<Way> = releases.flatMap { r ->
        (r["places"] as? JsonArray).orEmpty().filterIsInstance<JsonObject>().filter { (it.text("access") ?: "open") == "open" }
            .map { Way(it.text("sourceId")?.toLongOrNull() ?: 0, it.text("url").orEmpty(), r, it.text("note"), it.text("of")) }
    }

    val ready get() = stage == READY
    /** Goes on by itself, now or later. */
    val alive get() = !ready && error == null && pause != "user"

    fun live(): JsonObject = buildJsonObject {
        put("id", id); put("stage", stage)
        pause?.let { put("pause", it) }
        error?.let { put("error", it) }
        put("place", place)
        if (tried.isNotEmpty()) put("tried", buildJsonArray { tried.forEach { t -> add(buildJsonObject { put("place", t.place); put("error", t.error) }) } })
        put("done", done); put("total", total); put("bytes", bytes)
        if (stage == RUNNING && speed > 0) put("speed", speed)
        file?.let { put("file", it) }
        doneAt?.let { put("doneAt", it) }
        from?.let { put("from", it) }
    }

    fun whole() = JsonObject(asked.filterKeys { it !in LIVE } + live())

    /** ComicInfo.xml for this chapter as [way] gave it. */
    fun info(way: Way, pages: Int): String {
        val i = asked["info"] as? JsonObject ?: JsonObject(emptyMap()); val w = asked["work"] as? JsonObject; val r = way.release
        val lang = r.text("lang")?.takeIf { it != "all" && it != "other" }
        val number = i.real("number")?.let { n -> (if (n % 1 == 0.0) n.toLong().toString() else n.toString()) + (i.number("part")?.let { p -> if (n % 1 == 0.0) ".$p" else "$p" } ?: "") }
        val at = r.number("at")?.takeIf { it > 0 }?.let { java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC")).apply { timeInMillis = it } }
        val mark = buildJsonObject {
            put("work", asked.text("workKey")); put("key", asked.text("chapterKey")); put("lang", r.text("lang")); put("edition", r.text("edition"))
            put("release", way.upload); put("source", way.source.toString()); put("pages", pages); i["ids"]?.let { put("ids", it) }
        }
        return Cbz.info(listOf(
            "Title" to (i.text("title") ?: r.text("title")), "Series" to asked.text("workTitle"), "Number" to number, "Count" to i.number("count"),
            "Volume" to i.text("volume")?.toIntOrNull(), "Summary" to i.text("summary"), "Notes" to "$MARK$mark",
            "Year" to at?.get(java.util.Calendar.YEAR), "Month" to at?.let { it.get(java.util.Calendar.MONTH) + 1 }, "Day" to at?.get(java.util.Calendar.DAY_OF_MONTH),
            "Writer" to i.words("authors"), "Penciller" to i.words("artists"), "Translator" to r.words("groups"), "Genre" to i.words("genres"), "Web" to i.text("web"),
            "PageCount" to pages, "LanguageISO" to lang, "Manga" to if (i.flag("rtl")) "YesAndRightToLeft" else null, "AgeRating" to if (w?.flag("adult") == true) "Adults Only 18+" else null,
        ))
    }

    /** The same chapter, as the note in a file says it. */
    fun isIn(note: String?): Boolean = note != null && note.startsWith(MARK) && runCatching { kotlinx.serialization.json.Json.parseToJsonElement(note.removePrefix(MARK)) as JsonObject }.getOrNull()
        ?.let { n -> n.text("key") == asked.text("chapterKey") && n.text("work") == asked.text("workKey") && ways.any { it.upload == n.text("release") } } == true

    companion object {
        const val WAITING = "waiting"; const val RUNNING = "downloading"; const val READY = "ready"
        private const val MARK = "kt1 "
        val LIVE = setOf("stage", "pause", "error", "place", "tried", "done", "total", "bytes", "speed", "file", "doneAt", "from")

        /** The engine's reasons that another look at the same address will not change. */
        fun final(k: FaultKind) = k != FaultKind.NETWORK && k != FaultKind.LIMITED && k != FaultKind.NEEDS_PAGE
    }
}

internal fun JsonObject.text(k: String): String? = (this[k] as? JsonPrimitive)?.contentOrNull?.ifEmpty { null }
internal fun JsonObject.number(k: String): Long? = (this[k] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() }
internal fun JsonObject.real(k: String): Double? = (this[k] as? JsonPrimitive)?.doubleOrNull
internal fun JsonObject.flag(k: String): Boolean = (this[k] as? JsonPrimitive)?.booleanOrNull == true
private fun JsonObject.words(k: String): String? = (this[k] as? JsonArray)?.mapNotNull { e: JsonElement -> (e as? JsonPrimitive)?.contentOrNull?.trim()?.ifEmpty { null } }?.joinToString(", ")?.ifEmpty { null }
