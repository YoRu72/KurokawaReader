package app.kurokawa.manga

import android.app.Application
import android.content.Context
import android.webkit.CookieManager
import app.kurokawa.manga.desk.DeskContext
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.run.Engine
import app.kurokawa.manga.run.Host
import app.kurokawa.manga.store.Format
import app.kurokawa.manga.verify.Verified
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okio.Buffer
import java.io.Closeable
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

val PNG = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) + ByteArray(90_000) { (it % 251).toByte() }

/** A made-up site and a made-up repository on this machine, and an engine that knows nothing else. */
class Site(val dir: File, var code: Long = 106001) : Closeable {
    private val web = MockWebServer()
    val base get() = "http://127.0.0.1:${web.port}"
    /** Answers that differ from the usual, by path. */
    val other = HashMap<String, (RecordedRequest) -> MockResponse>()
    /** Nobody can be reached. */
    @Volatile var down = false
    val asked = CopyOnWriteArrayList<RecordedRequest>()
    private val files = HashMap<String, ByteArray>()
    val loaders = CopyOnWriteArrayList<ClassLoader>()
    val putAway = CopyOnWriteArrayList<ClassLoader>()
    var room = 9L * 1024 * 1024
    var rest: Long? = null
    var covers = 100L * 1024 * 1024
    /** On the thread that makes an extension ready, while it does. */
    var loading: () -> Unit = {}
    private class Also(val pkg: String, val make: String, val sources: List<Src>, val code: Long)
    private val also = ArrayList<Also>()

    init {
        web.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                asked += request
                if (down) return MockResponse.Builder().onResponseStart(mockwebserver3.SocketEffect.CloseSocket()).build()
                return other[request.url.encodedPath]?.invoke(request) ?: usual(request)
            }
        }
        web.start()
        System.setProperty("kt.site", base)
        publish()
    }

    /** One more extension in the list: [make] is what its file says is to be made. */
    fun also(pkg: String, make: String, sources: List<Src>, code: Long = 106001) {
        also.removeAll { it.pkg == pkg }; also += Also(pkg, make, sources, code)
        files["/$pkg-$code.jar"] = KEY.signJar(linkedMapOf("AndroidManifest.xml" to manifest(pkg, code, classes = make)) + classes(), File.createTempFile("also", ".jar", dir)).readBytes()
        publish()
    }

    /** Out of the list; its file stays where it was. */
    fun drop(pkg: String) { also.removeAll { it.pkg == pkg }; publish() }

    private fun classes() = entries(File(System.getProperty("kt.testext"))).filterKeys { it != "META-INF/MANIFEST.MF" }

    /** [warning]: 1 for everybody, 2 mixed, 3 for adults, as its repository says. */
    fun publish(code: Long = this.code, extra: Map<String, ByteArray> = emptyMap(), warning: Long = 2) {
        this.code = code
        val pkg = "one.example.shelf"
        val classes = classes()
        files["/shelf-$code.jar"] = KEY.signJar(linkedMapOf("AndroidManifest.xml" to manifest(pkg, code, classes = ".Factory")) + classes + extra, File.createTempFile("shelf", ".jar", dir)).readBytes()
        files["/index.pb"] = index(KEY.print) {
            extension(pkg, code, name = "Shelf", warning = warning, jar = "$base/shelf-$code.jar", sources = listOf(Src(1, "Shelf", "en", base), Src(2, "Shelf", "ja", base), Src(3, "Old Shelf", "en", base), Src(4, "Trouble", "en", base)))
            extension("one.example.far", 104001, name = "Far", lib = "1.4", jar = null, apk = "$base/far.apk", sources = listOf(Src(50, "Far", "ko", "https://far.example")))
            extension("one.example.home", 106001, name = "Home", jar = "$base/home.jar", sources = listOf(Src(60, "Home", "all", "")))
            for (a in also) extension(a.pkg, a.code, name = a.pkg.substringAfterLast('.'), jar = "$base/${a.pkg}-${a.code}.jar", sources = a.sources)
        }
    }

    /** A list of somebody else's, at /[name]/index.pb: it names [named], and its file is signed by [by]. [shelf]: it has the extension that the other one has too. */
    fun second(name: String, by: Key, code: Long, named: Key = by, shelf: Boolean = true, extra: Map<String, ByteArray> = emptyMap()) {
        val pkg = "one.example.shelf"
        val classes = classes()
        files["/$name/shelf-$code.jar"] = by.signJar(linkedMapOf("AndroidManifest.xml" to manifest(pkg, code, classes = ".Factory")) + classes + extra, File.createTempFile("shelf", ".jar", dir)).readBytes()
        files["/$name/index.pb"] = index(named.print) {
            if (shelf) extension(pkg, code, name = "Shelf", jar = "$base/$name/shelf-$code.jar", sources = listOf(Src(1, "Shelf", "en", base), Src(2, "Shelf", "ja", base), Src(3, "Old Shelf", "en", base), Src(4, "Trouble", "en", base)))
            extension("one.example.other", 106001, name = "Other", warning = 3, jar = "$base/$name/other.jar", sources = listOf(Src(70, "Other", "fr", "https://other.example")))
        }
    }

    fun published(path: String): ByteArray = files.getValue(path)

    fun file(path: String, bytes: ByteArray?) { if (bytes == null) files.remove(path) else files[path] = bytes }

    private fun usual(r: RecordedRequest): MockResponse {
        val u = r.url
        fun json(s: String) = MockResponse(body = s)
        files[u.encodedPath]?.let { return MockResponse.Builder().body(Buffer().write(it)).build() }
        return when (u.encodedPath) {
            "/api/popular" -> json("""{"list":[{"slug":"a","title":"Work A ${u.queryParameter("lang")}","cover":"/img/a.png"},{"slug":"b","title":"Work B"}],"more":${u.queryParameter("page") == "1"}}""")
            "/api/latest", "/api/search" -> json("""{"list":[{"slug":"s","title":"${u.queryParameter("q")}|${u.queryParameter("f")}"}],"more":false}""")
            "/api/w/a" -> json("""{"slug":"a","title":"Work A","note":"n1"}""")
            "/api/w/a/chapters" -> json("""[{"slug":"a3","name":"Chapter 3","at":1700000000000,"locked":true},{"slug":"a2","name":"Vol.1 Ch.2.5","note":"key2"},{"slug":"a1","name":"Chapter 1"}]""")
            "/api/c/a2/pages", "/api/c/a1/pages" -> json("""["/img/1.png?n=${u.queryParameter("note")}","later:/ask/2"]""")
            "/ask/2" -> json("/img/2.png")
            "/img/2.png" -> MockResponse.Builder().chunkedBody(Buffer().write(PNG), 7000).build()
            "/img/a.png", "/img/1.png" -> MockResponse.Builder().addHeader("Content-Type", "application/octet-stream").body(Buffer().write(PNG)).build()
            "/old/list" -> json("""<a class="work" href="/old/w/1?x=1">Old One<img src="/img/a.png"></a><b class="next"></b>""")
            "/old/w/1" -> json("""<p>An old one</p><a class="chapter" href="/old/c/1">The end</a>""")
            "/old/c/1" -> json("""<img src="/img/1.png"><img src="/img/2.png">""")
            else -> MockResponse(code = 404)
        }
    }

    fun check(r: RecordedRequest) = MockResponse.Builder().code(403).addHeader("Server", "cloudflare").addHeader("cf-mitigated", "challenge").body("<html>Just a moment...</html>").build()

    private val application = Application().apply { attach(DeskContext(File(dir, "files"), File(dir, "cache"), "app.kurokawa.test")) }

    val host = object : Host {
        override val context: Context = application
        override val dataDir = File(dir, "files")
        override val cacheDir = File(dir, "cache")
        override val versionCode = 28
        override val versionName = "0.28.0"
        override val userAgent = "Test/1.0"
        override val formats = listOf(Format.JAR)
        override val room get() = this@Site.room
        override val roomAtRest get() = rest ?: this@Site.room
        override val covers get() = this@Site.covers
        override fun load(checked: Verified, parent: ClassLoader) = super.load(checked, parent).also { loaders += it; loading() }
        override fun load(file: File, parent: ClassLoader): ClassLoader = throw AssertionError("not from the disk again")
        override fun unload(loader: ClassLoader) { super.unload(loader); putAway += loader }
    }

    init { CookieManager.getInstance().keepIn(File(dir, "cookies.txt")) }

    private val engines = ArrayList<Engine>()
    /** The same machine after the app was started again. [ms]: how long an answer may take; long, for a test machine with a lot to do. */
    fun engine(ms: Long = 60_000, paceMs: Long = 0, roundMs: Long = 60_000, now: () -> Long = System::currentTimeMillis) = Engine(host, listOf(Repo("one", "$base/index.pb", KEY.print, first = true)), local = true, callMs = ms, pictureMs = ms, now = now, paceMs = paceMs, roundMs = roundMs).also { engines += it }

    override fun close() { engines.forEach { it.close() }; web.close() }

    companion object { val KEY by lazy { Key("Shelf") }; val SECOND by lazy { Key("Second") } }
}
