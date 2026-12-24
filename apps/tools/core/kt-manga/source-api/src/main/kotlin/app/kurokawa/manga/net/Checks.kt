package app.kurokawa.manga.net

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.Headers
import okhttp3.Response
import java.io.IOException

/**
 * What a site's answer is when it is not what was asked for: a check to be passed, a refusal, a country shut out, «too many
 * requests». The page decides alike (src/siteChecks.ts): both read site-checks.json, and tests/data/site-answers.json holds
 * both to the same answers. It only names what is there: nothing here opens, solves or times a check.
 */
object Checks {
    enum class Family { CHECK, REFUSED, COUNTRY, LIMITED, LOCKED, GONE, DOWN, NONE; val wire = name.lowercase() }

    /** What was wanted: a web page instead of data or a picture is looked at more closely. */
    enum class Asked { PAGE, DATA, PICTURE }

    /** [who] passes it: `self` (the page, while it is shown), `person`, or `either`. [asks]: what for. [pass]: how the cookies it leaves begin. */
    class Verdict(val family: Family, val kind: String = "", val who: String? = null, val asks: String? = null, val pass: List<String> = emptyList())

    @Serializable private class Wall(val text: Int, val links: Int, val okText: Int, val okScripts: Int, val okLength: Int)
    @Serializable private class Kind(val who: String, val asks: String, val pass: List<String> = emptyList())
    @Serializable private class Head(val name: String, val kind: String, val `is`: List<String>? = null, val starts: List<String> = emptyList(), val status: List<Int>? = null, val cookie: List<String>? = null, val family: String? = null)
    @Serializable private class Rule(val kind: String, val marks: List<List<String>>, val shown: List<List<String>>? = null, val wall: Boolean = false, val ok: Boolean = false)
    @Serializable private class Table(val note: String, val wall: Wall, val kinds: Map<String, Kind>, val headers: List<Head>, val pages: List<Rule>, val data: List<Rule>, val widgets: List<Rule>, val refusals: List<Rule>, val words: Map<String, List<String>>, val patterns: Map<String, String>)

    private const val PEEK = 65536
    private val t: Table by lazy { Json.decodeFromString<Table>(Checks::class.java.getResourceAsStream("/site-checks.json")!!.use { it.readBytes().decodeToString() }) }
    private val patterns: Map<String, Regex> by lazy { t.patterns.mapValues { Regex(it.value) } }
    private fun rx(name: String) = patterns.getValue(name)
    private fun any(words: String, text: String) = t.words.getValue(words).any { it in text }
    private fun said(marks: List<List<String>>, text: String) = marks.any { all -> all.all { it in text } }
    private fun Rule.said(text: String) = said(marks, text)

    /**
     * Answers that say no: there a widget's script alone tells the check. An ordinary page, or one that is missing, may be
     * an empty shell its own script draws, which loads the widget for its login.
     */
    private val NO = setOf(401, 403, 405, 418, 429, 503)

    /** A page that holds next to nothing: only there does a widget or a word tell a check from a login or a comment form. */
    private class Page(val text: String) {
        val html = rx("html").containsMatchIn(text)
        val length by lazy { rx("hidden").replace(text, " ").replace(SPACE, " ").trim().length }
        val wall by lazy { html && rx("link").findAll(text).take(t.wall.links + 1).count() <= t.wall.links && length < t.wall.text }
    }
    private val SPACE = Regex("\\s+")

    /** [response] as it came, for [asked]. Its body can be read afterwards as if nobody had looked. */
    fun of(response: Response, asked: Asked = Asked.PAGE): Verdict = judge(response.code, response.headers, asked) {
        // (A body that is still packed says nothing; one that breaks off breaks off for the source as well.)
        val packed = response.header("Content-Encoding")?.let { !it.equals("identity", ignoreCase = true) } ?: false
        if (packed || response.request.method == "HEAD") null else try { response.peekBody(PEEK.toLong()).string() } catch (_: IOException) { null }
    }

    /** Headers first; the text only of a web page, or of one that does not say what it is. */
    fun judge(status: Int, headers: Headers, asked: Asked = Asked.PAGE, body: () -> String?): Verdict {
        val cookies by lazy { headers.values("Set-Cookie").joinToString().lowercase() }
        for (r in t.headers) {
            val v = headers[r.name]?.trim()?.lowercase() ?: continue
            if (r.status != null && status !in r.status || r.cookie != null && r.cookie.none { it in cookies }) continue
            if (if (r.`is` != null) r.`is`.isNotEmpty() && v !in r.`is` else r.starts.none(v::startsWith)) continue
            return if (r.family != null) Verdict(Family.valueOf(r.family.uppercase()), r.kind) else check(r.kind)
        }
        val type = headers["Content-Type"].orEmpty().lowercase()
        if (readable(status, type)) body()?.takeIf { it.isNotEmpty() }?.let { raw ->
            var text = raw.take(PEEK).lowercase()
            if (";base64," in text) text = rx("data").replace(text, "data:")
            (if ("json" in type) t.data.firstOrNull { it.said(text) }?.let { check(it.kind) } else read(text, status, asked))?.let { return it }
        }
        return when {
            status == 451 -> Verdict(Family.COUNTRY, "451")
            status == 429 -> Verdict(Family.LIMITED, "429")
            status == 401 || status == 402 -> Verdict(Family.LOCKED, "$status")
            status == 404 || status == 410 -> Verdict(Family.GONE, "$status")
            status == 403 -> Verdict(Family.REFUSED, "403")
            status >= 500 -> Verdict(Family.DOWN, "$status")
            else -> Verdict(Family.NONE, if (status >= 400) "$status" else "")
        }
    }

    private fun readable(status: Int, type: String): Boolean =
        status >= 200 && status != 204 && (status < 300 || status >= 400) && (type.isEmpty() || "html" in type || status >= 400 && ("json" in type || "text/plain" in type))

    private fun check(kind: String, inside: Rule? = null): Verdict {
        // (A check may leave the asking to another one: then it is that one's pictures or slider the person will see.)
        val own = t.kinds.getValue(kind)
        val k = if (inside != null && own.who != "either") t.kinds.getValue(inside.kind) else own
        return Verdict(Family.CHECK, kind, k.who, k.asks, own.pass)
    }

    private fun read(text: String, status: Int, asked: Asked): Verdict? {
        val p = Page(text)
        val bad = status >= 400
        fun widget() = t.widgets.firstOrNull { it.said(text) }
        for (r in t.pages) if (r.said(text) && (!r.wall || p.wall)) return check(r.kind, widget())
        for (r in t.refusals) {
            if (!(bad || r.ok) || !r.said(text) || r.wall && !p.wall) continue
            if (r.kind != "cloudflare") return Verdict(Family.REFUSED, r.kind)
            if (status in 520..530) return Verdict(Family.DOWN, "$status")
            val code = rx("errorCode").find(text)?.groupValues?.get(1)
            return Verdict(when (code) { "1009" -> Family.COUNTRY; "1015" -> Family.LIMITED; else -> Family.REFUSED }, if (code != null) "cloudflare-$code" else "cloudflare")
        }
        if (bad && any("country", text) && p.length < t.wall.text) return Verdict(Family.COUNTRY, "words")
        if (!p.wall) return null
        val words = any("checking", text)
        fun there() = if (words || status in NO) widget() else t.widgets.firstOrNull { said(it.shown ?: it.marks, text) }
        if (bad || asked != Asked.PAGE) {
            there()?.let { return check(it.kind) }
            val work = any("work", text)
            val script = rx("checkScript").containsMatchIn(text)
            return when {
                work && (script || words) -> check("own-pow")
                script && (words || any("script", text) && widget() == null) -> check("unknown")
                rx("cookieScript").containsMatchIn(text) -> check("cookie-script")
                else -> null
            }
        }
        if (rx("password").containsMatchIn(text) || rx("scripts").findAll(text).count() > t.wall.okScripts || p.length >= t.wall.okText) return null
        there()?.let { return check(it.kind) }
        if (words && any("work", text)) return check("own-pow")
        return if (text.length < t.wall.okLength && rx("cookieScript").containsMatchIn(text)) check("cookie-script") else null
    }
}
