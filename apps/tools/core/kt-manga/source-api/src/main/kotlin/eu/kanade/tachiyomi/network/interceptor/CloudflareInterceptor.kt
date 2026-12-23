package eu.kanade.tachiyomi.network.interceptor

import app.kurokawa.manga.net.Manners
import app.kurokawa.manga.net.NeedsPageException
import app.kurokawa.manga.net.Places
import app.kurokawa.manga.net.Refusals
import okhttp3.Interceptor
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody

/**
 * Our own, and only a doorbell: it recognises the check a site puts in front of its pages and reports it, and keeps the
 * pause a site asks for. It opens nothing and solves nothing. The class keeps this package and name because extensions look
 * for it by name in the client they are given, and refuse to start without it.
 */
class CloudflareInterceptor(private val refusals: Refusals, private val manners: Manners, private val places: Places) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val host = request.url.host
        leftAlone(request)?.let { return it }
        val response = chain.proceed(request)
        if (!isCheck(response)) {
            // (Whoever answered in the end asks for the pause: one site may lead to another.)
            val from = response.request.url.host
            manners.said(from, response.code, response.headers)?.let { refusals.note(Refusals.Seen(System.nanoTime(), null, it, host, places.isPicture(request.url))) }
            if (response.isSuccessful) { refusals.answered(host, request.url.toString()); if (response.networkResponse != null) manners.answered(from) }
            return response
        }
        response.close()
        // The address that was refused, when a browser can open it: a check may guard some of a site's pages only.
        val page = if (request.method == "GET") request.url else request.url.newBuilder("/")!!.build()
        val refused = NeedsPageException(page.toString(), request.header("User-Agent").orEmpty())
        refusals.note(Refusals.Seen(System.nanoTime(), refused, null, host, places.isPicture(request.url)))
        refusals.refused(host, refused)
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

    companion object {
        private val SERVERS = setOf("cloudflare", "cloudflare-nginx")

        /**
         * The first service documents a mark that tells its check from the site's own answer. The other has none: what it
         * refuses is shown too, and the reader sees whether there is something to pass.
         */
        fun isCheck(response: Response): Boolean {
            val server = response.header("Server")?.lowercase()
            return (server in SERVERS && response.header("cf-mitigated").equals("challenge", ignoreCase = true)) || (server == "ddos-guard" && response.code == 403)
        }
    }
}
