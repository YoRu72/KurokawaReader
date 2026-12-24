package app.kurokawa.manga.desk

import kotlinx.serialization.Serializable
import okhttp3.Authenticator
import okhttp3.Credentials
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import java.net.InetSocketAddress
import java.net.Proxy

/**
 * The app's own small proxy, there while the reader has chosen DNS over HTTPS: names are looked up by the app, as for its
 * downloads, and never asked of the network's DNS by this program.
 */
@Serializable
class Through(private val at: String, private val user: String, private val password: String) : Authenticator {
    val proxy: Proxy get() = at.substringAfter("://").trimEnd('/').let { Proxy(Proxy.Type.HTTP, InetSocketAddress(it.substringBeforeLast(':'), it.substringAfterLast(':').toInt())) }

    override fun authenticate(route: Route?, response: Response): Request? {
        // (Sent once: a proxy that refuses it would be asked for ever.)
        if (response.request.header(HEADER) != null) return null
        return response.request.newBuilder().header(HEADER, Credentials.basic(user, password)).build()
    }

    private companion object { const val HEADER = "Proxy-Authorization" }
}
