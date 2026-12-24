package app.kurokawa.manga.net

import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okio.Buffer
import java.io.IOException

/**
 * The site shows its own check («are you a person?») instead of an answer. The engine does nothing about it: the page is
 * shown to the reader, who passes it, and the call is made again. [ua] is what the refused request called itself, because a
 * pass is only good for the browser that got it. [check]: which kind it is; [status]: what it was answered with.
 */
class NeedsPageException(val url: String, val ua: String, val check: Checks.Verdict? = null, val status: Int = 403) : IOException("The site wants to be opened once: $url") {
    /** The check came as a refusal: a page of the site that loads as it should is then the site's own, and not its check again. */
    val sure get() = status >= 400 && status != 404
}

/**
 * What sites answered lately, for telling the reader why a call failed: some extensions swallow a refusal and then fail
 * over something else, and the wait a site asks for is lost by the time an extension reports «HTTP error 429». Also which
 * sites wait for the reader.
 */
class Refusals(private val now: () -> Long = System::currentTimeMillis) {
    /** [no]: it refused, and there is nothing to pass. */
    class Seen(val at: Long, val needsPage: NeedsPageException?, val retryAfter: Int?, val host: String, val picture: Boolean, val no: Checks.Verdict? = null)

    /** A site that wants to see its reader since [since]; [last] is when it said so last. [request]: what it refused. */
    class Waiting(val host: String, val page: NeedsPageException, val since: Long, val last: Long, val part: String, val sources: Set<Long>, val request: Request?)

    /** A site that does not answer [sources], and that no page of its own opens: `limited`, `locked`, `country` or `refused`. */
    class Stopped(val host: String, val why: String, val since: Long, val sources: Set<Long>)

    private val last = ArrayDeque<Seen>()
    private val waits = LinkedHashMap<String, Waiting>()
    private val stops = LinkedHashMap<String, Stopped>()

    @Synchronized internal fun note(seen: Seen) {
        if (last.size >= 64) last.removeFirst()
        last.addLast(seen)
    }

    /** The newest refusal since [from] (System.nanoTime) that [pick] accepts. */
    @Synchronized fun since(from: Long, pick: (Seen) -> Boolean): Seen? = last.lastOrNull { it.at - from >= 0 && pick(it) }

    // ---- who waits

    @Synchronized internal fun refused(host: String, page: NeedsPageException, request: Request? = null) {
        val had = waits[host]
        waits[host] = Waiting(host, page, had?.since ?: now(), now(), part(page.url), had?.sources.orEmpty(), request?.let(::plain))
    }

    /** The same request with nothing of the extension's in it, which can then be put away; none when it cannot be sent twice. */
    private fun plain(r: Request): Request? {
        val body = r.body?.let { b ->
            if (b.isOneShot() || b.isDuplex() || b.contentLength() !in 0L..65536L) return null
            Buffer().also(b::writeTo).readByteString().toRequestBody(b.contentType())
        }
        return Request.Builder().url(r.url).headers(r.headers).method(r.method, body).build()
    }

    /** A site that guards some of its pages only still waits when it answers for another; one that has not asked for a while does not. */
    @Synchronized internal fun answered(host: String, url: String) { val w = waits[host] ?: return; if (w.part == part(url) || age(w.last, now()) > 600_000) waits.remove(host) }

    /** [source] ran into the site. */
    @Synchronized fun by(host: String, source: Long) { waits[host]?.let { waits[host] = Waiting(host, it.page, it.since, it.last, it.part, it.sources + source, it.request) } }

    /** The reader was on the site's page, or the site is to be forgotten: it is asked again. */
    @Synchronized fun clear(pick: (host: String) -> Boolean) { waits.keys.removeAll { pick(it) } }

    @Synchronized fun waiting(): List<Waiting> = waits.values.filter { age(it.last, now()) < DAY }.sortedBy { it.since }

    /** Refused a moment ago: asking for the next picture would only be refused again. */
    @Synchronized fun justRefused(host: String): Waiting? = waits[host]?.takeIf { age(it.last, now()) < 15_000 }

    // ---- who does not answer, and has nothing to pass

    @Synchronized fun stopped(host: String, why: String, source: Long) {
        val had = stops[host]?.takeIf { it.why == why }
        stops[host] = Stopped(host, why, now(), had?.sources.orEmpty() + source)
    }

    /** It answers again, or asks for its check instead. */
    @Synchronized fun goesOn(pick: (host: String) -> Boolean) { stops.keys.removeAll { pick(it) } }

    @Synchronized fun stopped(): List<Stopped> = stops.values.filter { age(it.since, now()) < DAY }

    private fun part(url: String) = url.substringBefore('?').substringAfter("://").substringAfter('/', "").substringBeforeLast('/', "")

    private companion object { const val DAY = 24 * 3600 * 1000L }
}
