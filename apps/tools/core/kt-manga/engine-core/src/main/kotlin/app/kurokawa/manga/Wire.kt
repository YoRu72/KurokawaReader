package app.kurokawa.manga

import app.kurokawa.manga.net.Checks
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

// The answers, as src/manga/engine.ts describes them. A field that is not known is left out.

val WIRE = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }

@Serializable
class WireSource(
    val id: String, val name: String, val lang: String, val home: String, val repo: String, val pkg: String, val version: Long,
    val warning: String, val ownServer: Boolean, val supported: Boolean, val why: String? = null,
    val filters: Boolean, val prefs: Boolean, val latest: Boolean, val icon: String? = null,
    /** Whether the three above are known: all of them only after the source was asked for its filters or searched, and one that is not counts as true. */
    val known: Boolean = false,
    /** Its code starts programs, opens connections of its own or brings in more code: seen in its file, and it may run. */
    val reaches: Boolean? = null,
    /** In no list any more, or its repository has stopped: it goes on from the file that is here, and nothing newer comes. */
    val left: Boolean? = null,
    /** Every repository that has this extension, when there are several, and whether the reader chose this one ([repo]) themselves. */
    val copies: List<Copy>? = null, val pinned: Boolean? = null,
) {
    /** [offered]: came into the reader's own repository after they had added it, and is only used when they say so. */
    @Serializable
    class Copy(val repo: String, val version: Long, val offered: Boolean? = null)
}

@Serializable
class WireManga(
    val sourceId: String, val url: String, val title: String, val cover: String? = null, val author: String? = null, val artist: String? = null,
    val description: String? = null, val genres: List<String>? = null, val status: String? = null, val altTitles: List<String>? = null,
    /** What few sources say in fields of their own: «everyone», «teen», «mature» or «adults»; the language it was made in; its
     *  numbers in catalogues (al, mal, mu, mb, kt); «strip», «rtl» or «ltr». */
    val rating: String? = null, val origin: String? = null, val ids: Map<String, String>? = null, val reading: String? = null,
    /** What the source wrote to itself, as text: kept with the work and given back when its details or chapters are asked for. */
    val note: String? = null,
)

@Serializable
class WireList(val items: List<WireManga>, val more: Boolean)

@Serializable
class WireChapter(
    val url: String, val name: String,
    /** Both only when the source says so itself: what a name tells is read by the page, which sees the whole list. */
    val number: Double? = null, val volume: String? = null, val scanlator: String? = null, val at: Long? = null,
    val lang: String? = null, val access: String? = null,
    /** No source has said so yet. */
    val pages: Int? = null,
    /** As a work's: given back when its pages are asked for. */
    val note: String? = null,
)

@Serializable
class WirePage(val index: Int, val src: String)

/** Whether something changed: [hash] is the mark of what there is now. [same]: it is the one that was asked with, and there is
 *  nothing more to say; else the chapters, or of a list the addresses. */
@Serializable
class WireMoved(val hash: String, val same: Boolean? = null, val items: List<WireChapter>? = null, val urls: List<String>? = null, val more: Boolean? = null)

@Serializable
class WirePref(
    val key: String, val kind: String, val title: String, val summary: String? = null, val values: List<Choice>? = null, val value: JsonElement,
    /** A password or the like never goes back to the page: only that there is one. */
    val secret: Boolean? = null, val kept: Boolean? = null,
) {
    @Serializable
    class Choice(val value: String, val label: String)
}

@Serializable
class WireRepo(
    val id: String, val name: String, val url: String, val builtIn: Boolean, val on: Boolean, val key: String,
    val extensions: Int, val adult: Int, val only: Int, val onlyAdult: Int, val langs: List<String>, val ownServer: Boolean? = null,
    val at: Long, val error: Wrong? = null,
) {
    @Serializable
    class Wrong(val kind: String, val message: String)
}

@Serializable
class WireLook(
    val url: String, val name: String, val key: String, val extensions: Int, val adult: Int, val langs: List<String>,
    val fresh: Int, val freshAdult: Int, val has: String? = null,
    /** How many would be used in place of one that is here, those for adults among them, and the names of the others. */
    val replaces: Int = 0, val replacesAdult: Int = 0, val replaced: List<String> = emptyList(),
)

@Serializable
class WireWaiting(val host: String, val url: String, val sourceIds: List<String>, val since: Long, val check: WireCheck? = null)

/** Which check stands before a site: [who] passes it (`self`, `person`, `either`), and what it [asks] for (site-checks.json). */
@Serializable
class WireCheck(val kind: String, val who: String, val asks: String) {
    companion object { fun of(v: Checks.Verdict?): WireCheck? = if (v?.who == null) null else WireCheck(v.kind, v.who!!, v.asks!!) }
}

/** A site that does not answer, with nothing to pass there; [until]: when it may be asked again (`limited`). */
@Serializable
class WireStopped(val host: String, val why: String, val sourceIds: List<String>, val until: Long? = null)

/**
 * What to show to the reader, and as which browser. [waits]: the site has refused the engine and wants to see them. The
 * window then goes away by itself once they are through: with [sure], when a page of the site loads as it should; else
 * when a cookie that begins like one of [passes] is new; else the engine asks the site again ([Engine.again]).
 */
@Serializable
class WireSite(val url: String, val ua: String, val waits: Boolean = false, val sure: Boolean = true, val passes: List<String> = emptyList(), val check: WireCheck? = null)

/** Whether what was refused is answered now. */
@Serializable
class WireAgain(val open: Boolean)

/** How far «fetch these ahead» is: extensions that are here and checked, on their way, and those that cannot be had now. */
@Serializable
class WireKept(val covers: Long, val pages: Long, val web: Long, val repos: Long)

/** How many bytes the pictures of chapters and the covers may take here: the engine's part of the number the reader chose (src/manga/room.ts). */
@Serializable
class WireRoom(val pages: Long, val covers: Long)

@Serializable
class WireAhead(val ready: Int, val left: Int, val failed: Int)

@Serializable
class WireError(val kind: String, val message: String, val detail: Detail) {
    @Serializable
    class Detail(val url: String? = null, val ua: String? = null, val retryAfter: Int? = null, val repo: String? = null, val about: String? = null, val ask: String? = null, val check: WireCheck? = null, val why: String? = null)

    constructor(f: Fault) : this(f.kind.wire, f.message.orEmpty(), Detail(f.url, f.ua, f.retryAfter, f.repo?.wire, f.about, f.ask, WireCheck.of(f.check), f.why))
}
