package app.kurokawa.manga.phone

import android.app.ActivityManager
import android.content.Context
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebStorage
import app.kurokawa.manga.jobs.Ground
import app.kurokawa.manga.run.Host
import app.kurokawa.manga.store.Format
import app.kurokawa.manga.verify.Archive
import app.kurokawa.manga.verify.Contents
import app.kurokawa.manga.verify.Dex
import app.kurokawa.manga.verify.Why
import okhttp3.OkHttpClient
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI

/** A phone: extensions come as APK files and find Android's own classes. */
internal class PhoneHost(
    private val app: Context,
    override val versionCode: Int,
    override val versionName: String,
    override val userAgent: String,
    /**
     * The port of the app's own small proxy, there while the reader has chosen DNS over HTTPS; 0: as the phone reaches
     * everything. It may change while the engine runs: every new connection asks again.
     */
    @Volatile var proxy: Int,
    override val fell: Boolean = false,
) : Host {
    // (Not in a copy of the app's data for a new phone: extensions are fetched again there, and a site's pass is this phone's.)
    override val dataDir = File(app.noBackupFilesDir, "manga-engine")
    override val cacheDir = File(app.cacheDir, "manga-engine")
    private val own = OwnContext(app, File(dataDir, "extensions-own"), File(cacheDir, "extensions-own"))
    override val context: Context = OwnApplication(own)
    override val formats = listOf(Format.APK)

    private val small = (app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).let { a ->
        a.isLowRamDevice || a.memoryClass < 192 || ActivityManager.MemoryInfo().also(a::getMemoryInfo).totalMem < 3L shl 30
    }
    override val room = if (small) 5L * 1024 * 1024 else 9L * 1024 * 1024
    // (About thirty extensions, on a weak phone twenty.)
    override val roomAtRest = if (small) 2L * 1024 * 1024 else 3L * 1024 * 1024

    override fun load(file: File, parent: ClassLoader): ClassLoader {
        if (file.canWrite()) file.setReadOnly()
        return ApkLoader(file, parent)
    }

    override fun check(file: File): Why? = Pages.reasonAgainst(Archive(file.readBytes()))

    override fun reach(client: OkHttpClient.Builder) { client.proxySelector(way) }

    override val ground = object : Ground {
        private val nets = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        override fun net(): Ground.Net = try { if (nets.activeNetwork == null) Ground.Net.NONE else if (nets.isActiveNetworkMetered) Ground.Net.METERED else Ground.Net.FREE } catch (_: RuntimeException) { Ground.Net.FREE }
    }

    private val way = object : ProxySelector() {
        override fun select(uri: URI?): List<Proxy> = proxy.let { if (it > 0) listOf(Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", it))) else getDefault()?.select(uri) ?: listOf(Proxy.NO_PROXY) }
        override fun connectFailed(uri: URI?, address: SocketAddress?, e: IOException?) { if (proxy == 0) getDefault()?.connectFailed(uri, address, e) }
    }

    override fun forgetSite(host: String) {
        super.forgetSite(host)
        onMain { listOf("https", "http").forEach { WebStorage.getInstance().deleteOrigin("$it://$host") } }
    }

    /**
     * Everything sites and extensions have left here, the extensions themselves and the reader's own repositories. The
     * list of downloads stays: it says which files on the phone are chapters of what. (For when no engine runs.)
     */
    fun forgetAll() {
        CookieManager.getInstance().apply { removeAllCookies(null); flush() }
        onMain { WebStorage.getInstance().deleteAllData() }
        own.forget()
        File(dataDir, "manga").listFiles().orEmpty().filter { it.name != "jobs" }.forEach { it.deleteRecursively() }
        cacheDir.deleteRecursively()
    }

    private fun onMain(run: () -> Unit) { Handler(Looper.getMainLooper()).post { try { run() } catch (_: RuntimeException) { /* a phone without a web view */ } } }
}

/**
 * Some extensions read their site through a web page of their own, which nobody sees: a value the site keeps there, or a
 * chapter only its own script puts together. A phone has what they need for that. But where such an extension also knows a
 * site's check for people, the check would run in that page unseen. The app shows a check to its reader or not at all.
 */
internal object Pages {
    fun reasonAgainst(files: Archive): Why? {
        val code = files.names.filter { it.endsWith(".dex") }.map { Dex(files[it]!!) }
        // (Asking what the phone's browser calls itself makes no page.)
        val makes = code.any { d -> d.calls.any { it.owner == VIEW && it.name == "<init>" } || d.parents.any { it == VIEW } }
        return if (makes && Contents.check(files) != null) Why.OWN_SOLVER else null
    }

    private const val VIEW = "android/webkit/WebView"
}
