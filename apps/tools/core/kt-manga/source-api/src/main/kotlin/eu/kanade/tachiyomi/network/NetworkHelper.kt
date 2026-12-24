package eu.kanade.tachiyomi.network

import android.content.Context
import app.kurokawa.manga.net.Bounds
import app.kurokawa.manga.net.Manners
import app.kurokawa.manga.net.Places
import app.kurokawa.manga.net.Pool
import app.kurokawa.manga.net.Refusals
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import eu.kanade.tachiyomi.network.interceptor.UserAgentInterceptor
import okhttp3.Cache
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import java.io.File
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/**
 * Our own; the public members and their names are what extensions link to. Every source's client is made from [client]: it
 * must hold the three interceptors below under these class names and no network interceptor that unpacks answers, or the
 * extensions' base class refuses to start.
 */
class NetworkHelper(
    context: Context,
    @Volatile var userAgent: String,
    val refusals: Refusals = Refusals(),
    val manners: Manners = Manners(),
    val places: Places = Places(),
    reach: (OkHttpClient.Builder) -> Unit = {},
) {

    val cookieJar = AndroidCookieJar()

    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            // (Kurokawa: the same as OkHttp's own, but its threads end sooner and are not for ever as unimportant as the first question of one was.)
            .dispatcher(Dispatcher(Pool("OkHttp Dispatcher")))
            .cookieJar(cookieJar)
            .connectTimeout(30.seconds)
            .readTimeout(30.seconds)
            .callTimeout(2.minutes)
            // (Kurokawa: 20 MB, not 5. A check of a big library asks a few hundred pages; those still here are asked
            // «changed since?», and the site need not send them again.)
            .cache(Cache(File(context.cacheDir, "network_cache"), 20L * 1024 * 1024))
            .addInterceptor(UncaughtExceptionInterceptor())
            .addInterceptor(UserAgentInterceptor(::defaultUserAgentProvider))
            .addInterceptor(CloudflareInterceptor(refusals, manners, places).also { door -> places.heard = { door.pause(it) } })
            .addInterceptor(Bounds())
            .addNetworkInterceptor(places)
            .apply(reach)
            .build()
    }

    @Deprecated("The regular client is the same one")
    @Suppress("UNUSED")
    val cloudflareClient: OkHttpClient get() = client

    fun defaultUserAgentProvider(): String = userAgent
}
