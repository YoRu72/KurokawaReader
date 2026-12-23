package eu.kanade.tachiyomi.network.interceptor

import app.kurokawa.manga.net.NeedsPageException
import app.kurokawa.manga.net.Refusals
import okhttp3.Interceptor
import okhttp3.Response

/**
 * Our own, and only a doorbell: it recognises the check a site puts in front of its pages and reports it. It opens nothing
 * and solves nothing. The class keeps this package and name because extensions look for it by name in the client they are
 * given, and refuse to start without it.
 */
class CloudflareInterceptor(private val refusals: Refusals) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val response = chain.proceed(request)
        if (response.code == 429 || response.code == 503) {
            val wait = response.header("Retry-After")?.trim()?.toIntOrNull()?.takeIf { it in 1..86_400 }
            refusals.note(Refusals.Seen(System.nanoTime(), null, wait, request.url.host))
        }
        if (!isCheck(response)) return response
        response.close()
        // The address that was refused, when a browser can open it: a check may guard some of a site's pages only.
        val page = if (request.method == "GET") request.url else request.url.newBuilder("/")!!.build()
        val refused = NeedsPageException(page.toString(), request.header("User-Agent").orEmpty())
        refusals.note(Refusals.Seen(System.nanoTime(), refused, null, request.url.host))
        throw refused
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
