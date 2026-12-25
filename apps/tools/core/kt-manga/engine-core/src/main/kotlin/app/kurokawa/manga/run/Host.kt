package app.kurokawa.manga.run

import android.content.Context
import android.webkit.CookieManager
import app.kurokawa.manga.WireRoom
import app.kurokawa.manga.jobs.Ground
import app.kurokawa.manga.store.Format
import app.kurokawa.manga.verify.Verified
import app.kurokawa.manga.verify.Why
import okhttp3.OkHttpClient
import java.io.Closeable
import java.io.File
import java.net.NetworkInterface

/** What the engine needs from the machine it runs on: Android's own classes on a phone, the stand-ins on a computer. */
interface Host {
    /** The Application an extension asks for. */
    val context: Context
    val dataDir: File
    val cacheDir: File
    val versionCode: Int
    val versionName: String

    /** What the window the reader passes a site's check in calls itself: a pass is only good for the same name. */
    val userAgent: String

    /** The files this machine can run, the best first. */
    val formats: List<Format>

    /**
     * How many bytes of classes the extensions in memory may have together while a round over many sources goes on. One has
     * about 100 KB, seldom 150: 5 MB (a phone with little memory) are fifty of them, 9 (other phones) ninety, 28 (a
     * computer) all that anybody has. A round of the page asks eight at once, four on a weak phone, and forty in the end.
     */
    val room: Long get() = 9L * 1024 * 1024

    /** The same once a round is over: what the next one begins with. */
    val roomAtRest: Long get() = room

    /** How many bytes of read pages and of covers stay here until the page says otherwise ([Engine.options]). */
    val keeps: WireRoom get() = WireRoom(200L * 1024 * 1024, 60L * 1024 * 1024)

    /** How many extensions are fetched, checked and made ready at once: 2 on a phone, 4 on a computer. */
    val loads: Int get() = 2

    /** The classes of a checked extension, over [parent]; closed when the extension is put away, if it can be. */
    fun load(checked: Verified, parent: ClassLoader): ClassLoader = if (checked.file.name.endsWith(".jar")) JarLoader(checked.files, parent) else load(checked.file, parent)

    /** The same for a phone's file, where its code cannot be made from [Verified.files]. */
    fun load(file: File, parent: ClassLoader): ClassLoader

    fun unload(loader: ClassLoader) { (loader as? Closeable)?.close() }

    /** Clears what a site left here: its cookies, and what its page kept where it was shown. */
    fun forgetSite(host: String) {
        val all = CookieManager.getInstance()
        val parts = host.split('.')
        // A cookie does not say which domain it is for: it is ended for each it can have.
        val domains = (0..parts.size - 2).map { parts.drop(it).joinToString(".") }
        for (scheme in listOf("https", "http")) {
            val url = "$scheme://$host/"
            all.getCookie(url)?.split(';')?.map { it.substringBefore('=').trim() }?.forEach { name ->
                all.setCookie(url, "$name=; Max-Age=0; Path=/")
                domains.forEach { all.setCookie(url, "$name=; Max-Age=0; Path=/; Domain=$it") }
            }
        }
        all.flush()
    }

    /** How this app reaches the net (the reader's own DNS choice): each client of the engine is made with it, and the sources' are made from one. */
    fun reach(client: OkHttpClient.Builder) {}

    /** What the download queue asks of this machine. */
    val ground: Ground get() = object : Ground {
        override fun net() = if (runCatching { NetworkInterface.getNetworkInterfaces().asSequence().any { n -> n.isUp && !n.isLoopback && n.inetAddresses.asSequence().any { !it.isLinkLocalAddress } } }.getOrDefault(true)) Ground.Net.FREE else Ground.Net.NONE
    }

    /** Whether the engine before this one ended by itself, and not because it was told to: [Marks]. */
    val fell: Boolean get() = false

    /** A reason only this machine has against an extension. */
    fun check(file: File): Why? = null
}
