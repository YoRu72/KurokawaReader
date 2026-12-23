package eu.kanade.tachiyomi.network

import android.content.Context
import app.kurokawa.manga.net.Bounds
import app.kurokawa.manga.net.Manners
import app.kurokawa.manga.net.Places
import app.kurokawa.manga.net.Refusals
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import eu.kanade.tachiyomi.network.interceptor.UserAgentInterceptor
import okhttp3.Cache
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
            .cookieJar(cookieJar)
            .connectTimeout(30.seconds)
            .readTimeout(30.seconds)
            .callTimeout(2.minutes)
            .cache(Cache(File(context.cacheDir, "network_cache"), 5L * 1024 * 1024))
            .addInterceptor(UncaughtExceptionInterceptor())
            .addInterceptor(UserAgentInterceptor(::defaultUserAgentProvider))
            .addInterceptor(CloudflareInterceptor(refusals, manners, places))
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
