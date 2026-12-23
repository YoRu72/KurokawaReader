package app.kurokawa.manga

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

// The answers, as src/manga/engine.ts describes them. A field that is not known is left out.

val WIRE = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }

@Serializable
class WireSource(
    val id: String, val name: String, val lang: String, val home: String, val repo: String, val pkg: String, val version: Long,
    val warning: String, val ownServer: Boolean, val supported: Boolean, val why: String? = null,
    val filters: Boolean, val prefs: Boolean, val latest: Boolean,
    /** Whether the three above are known: they are only after the source was open once, and count as true until then. */
    val known: Boolean,
)

@Serializable
class WireManga(
    val sourceId: String, val url: String, val title: String, val cover: String? = null, val author: String? = null, val artist: String? = null,
    val description: String? = null, val genres: List<String>? = null, val status: String? = null, val altTitles: List<String>? = null,
)

@Serializable
class WireList(val items: List<WireManga>, val more: Boolean)

@Serializable
class WireChapter(
    val url: String, val name: String, val number: Double? = null, val volume: String? = null, val scanlator: String? = null, val at: Long? = null,
    val lang: String? = null, val access: String? = null,
)

@Serializable
class WirePage(val index: Int, val src: String)

@Serializable
class WirePref(val key: String, val kind: String, val title: String, val summary: String? = null, val values: List<Choice>? = null, val value: JsonElement) {
    @Serializable
    class Choice(val value: String, val label: String)
}

@Serializable
class WireRepo(val id: String, val count: Int, val at: Long, val error: WireError? = null)

/** What to show to the reader, and as which browser. */
@Serializable
class WireSite(val url: String, val ua: String)

@Serializable
class WireError(val kind: String, val message: String, val detail: Detail) {
    @Serializable
    class Detail(val url: String? = null, val ua: String? = null, val retryAfter: Int? = null)

    constructor(f: Fault) : this(f.kind.wire, f.message.orEmpty(), Detail(f.url, f.ua, f.retryAfter))
}
