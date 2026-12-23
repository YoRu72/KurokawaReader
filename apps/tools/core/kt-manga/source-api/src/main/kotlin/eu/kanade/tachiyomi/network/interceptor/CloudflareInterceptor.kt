package eu.kanade.tachiyomi.network.interceptor

import app.kurokawa.manga.net.Checks
import app.kurokawa.manga.net.Manners
import app.kurokawa.manga.net.NeedsPageException
import app.kurokawa.manga.net.Places
import app.kurokawa.manga.net.Refusals
import okhttp3.CacheControl
import okhttp3.Interceptor
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody

/**
 * Our own, and only a doorbell: it recognises the check a site puts in front of its pages, whoever made it ([Checks]), and
 * reports it, and keeps the pause a site asks for. It opens nothing and solves nothing. The class keeps this package and
 * name because extensions look for it by name in the client they are given, and refuse to start without it.
 */
class CloudflareInterceptor(private val refusals: Refusals, private val manners: Manners, private val places: Places) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val host = request.url.host
        leftAlone(request)?.let { return it }
        var response = chain.proceed(request)
        val picture = places.isPicture(request.url)
        val asked = if (picture) Checks.Asked.PICTURE else if (wantsData(request)) Checks.Asked.DATA else Checks.Asked.PAGE
        var pause = pause(response)
        var said = Checks.of(response, asked)
        // (A check sent as an ordinary page may have been kept as one: the site itself is asked, once.)
        if (said.family == Checks.Family.CHECK && response.networkResponse == null) {
            response.close()
            response = chain.proceed(request.newBuilder().cacheControl(CacheControl.FORCE_NETWORK).build())
            pause = pause(response)
            said = Checks.of(response, asked)
        }
        // (Whoever answered in the end asks for the pause: one site may lead to another.)
        val from = response.request.url.host
        if (said.family != Checks.Family.CHECK) {
            pause?.let { refusals.note(Refusals.Seen(System.nanoTime(), null, it, host, picture)) }
            if (said.family in NO) refusals.note(Refusals.Seen(System.nanoTime(), null, null, host, picture, said))
            if (response.isSuccessful) { refusals.answered(host, request.url.toString()); if (response.networkResponse != null) manners.answered(from) }
            return response
        }
        response.close()
        if (pause != null) manners.unsaid(from)
        // The address that was refused, when a browser can open it: a check may guard some of a site's pages only.
        val page = if (request.method == "GET") request.url else request.url.newBuilder("/")!!.build()
        val refused = NeedsPageException(page.toString(), request.header("User-Agent").orEmpty(), said, response.code)
        refusals.note(Refusals.Seen(System.nanoTime(), refused, null, host, picture))
        refusals.refused(host, refused, request)
        throw refused
    }

    /**
     * A site that asked for a pause gets it: until it is over the extension hears at once what the site said, and the site
     * hears nothing.
     */
    private fun leftAlone(request: Request): Response? {
        val seconds = manners.rests(request.url.host)
        if (seconds == 0) return null
        refusals.note(Refusals.Seen(System.nanoTime(), null, seconds, request.url.host, places.isPicture(request.url)))
        return Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(429).message("Too Many Requests").header("Retry-After", seconds.toString()).body(ByteArray(0).toResponseBody()).build()
    }

    /**
     * The pause this answer asks for, which holds from now on for whoever stands in the line behind. None for a check, which
     * may come with «try again in two minutes»; one that only its text gives away takes the pause back. Said twice of one
     * answer (at the network, and here) it is one pause.
     */
    internal fun pause(response: Response): Int? =
        if ((response.code != 429 && response.code != 503) || Checks.judge(response.code, response.headers) { null }.family == Checks.Family.CHECK) null
        else manners.said(response.request.url.host, response.code, response.headers)

    /** Asked for by a script on the site's own pages, or said outright: then a web page is not what was wanted. */
    private fun wantsData(request: Request): Boolean {
        val accept = request.header("Accept")?.lowercase() ?: return request.header("X-Requested-With").equals("XMLHttpRequest", ignoreCase = true)
        return "json" in accept && "html" !in accept
    }

    private companion object {
        /** It said no, and a page of the site would only say it again. */
        val NO = setOf(Checks.Family.REFUSED, Checks.Family.COUNTRY, Checks.Family.LOCKED)
    }
}
