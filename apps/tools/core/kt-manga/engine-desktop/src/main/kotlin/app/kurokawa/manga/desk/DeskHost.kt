package app.kurokawa.manga.desk

import android.app.Application
import android.content.Context
import android.webkit.CookieManager
import app.kurokawa.manga.run.Host
import app.kurokawa.manga.run.JarLoader
import app.kurokawa.manga.run.Sites
import app.kurokawa.manga.store.Format
import app.kurokawa.manga.verify.Why
import okhttp3.OkHttpClient
import java.io.File

/** A computer: extensions come as JAR files, and Android's classes are the stand-ins of android-shim. */
class DeskHost(
    override val dataDir: File,
    override val cacheDir: File,
    override val versionCode: Int,
    override val versionName: String,
    override val userAgent: String,
    packageName: String,
    cover: Cover = Cover.NONE,
    private val through: Through? = null,
    override val fell: Boolean = false,
) : Host {
    // (Made outside of `apply`: in there these names are the Application's own folders.)
    private val base = DeskContext(dataDir, cacheDir, packageName, cover)
    override val context: Context = Application().apply { attach(base) }
    override val formats = listOf(Format.JAR)
    override val room = 28L * 1024 * 1024
    override val covers = 250L * 1024 * 1024
    override val loads = 4
    private val links = LinkCheck(DeskHost::class.java.classLoader)

    init { CookieManager.getInstance().keepIn(File(dataDir, "manga/cookies"), cover) }

    override fun load(file: File, parent: ClassLoader): ClassLoader = JarLoader(file, parent)
    override fun check(file: File): Why? = links.reasonAgainst(file)
    override fun reach(client: OkHttpClient.Builder) { through?.let { client.proxy(it.proxy).proxyAuthenticator(it) } }
    override fun forgetSite(host: String) = CookieManager.getInstance().forget { Sites.near(it, host) }
}
