package app.kurokawa.manga.run

import android.app.Application
import android.webkit.CookieManager
import androidx.preference.PreferenceScreen
import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WireChapter
import app.kurokawa.manga.WireError
import app.kurokawa.manga.WireList
import app.kurokawa.manga.WireManga
import app.kurokawa.manga.WirePage
import app.kurokawa.manga.WirePref
import app.kurokawa.manga.WireRepo
import app.kurokawa.manga.WireSite
import app.kurokawa.manga.WireSource
import app.kurokawa.manga.index.Catalogue
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.store.Downloader
import app.kurokawa.manga.store.ExtensionStore
import app.kurokawa.manga.store.IndexStore
import eu.kanade.tachiyomi.describeApp
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import eu.kanade.tachiyomi.source.sourcePreferences
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.protobuf.ProtoBuf
import nl.adaptivity.xmlutil.XmlDeclMode
import nl.adaptivity.xmlutil.core.XmlVersion
import nl.adaptivity.xmlutil.serialization.XML
import okhttp3.Response
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.InjektScope
import uy.kohesive.injekt.api.addSingleton
import uy.kohesive.injekt.api.addSingletonFactory
import uy.kohesive.injekt.registry.default.DefaultRegistrar
import java.io.Closeable
import java.io.File
import java.util.concurrent.Executors

/** Where a picture goes: its type once, then its bytes. */
interface PictureSink {
    fun begin(type: String, length: Long)
    fun write(bytes: ByteArray, n: Int)
}

/**
 * The sources, as the page asks for them. Every call blocks until there is an answer, a [Fault] or the time is up, and may
 * be made from any number of threads at once. One per process: extensions find the app through one global place.
 */
class Engine(
    private val host: Host,
    repos: List<Repo> = Repo.builtIn(),
    /** For the tests: lists and extensions may come from this machine. */
    local: Boolean = false,
    private val callMs: Long = 90_000,
    private val pictureMs: Long = 120_000,
    now: () -> Long = System::currentTimeMillis,
) : Closeable {
    private val threads = Executors.newCachedThreadPool { r -> Thread(r, "manga engine").apply { isDaemon = true } }
    private val downloader = Downloader(host.cacheDir, local)
    private val index = IndexStore(File(host.dataDir, "manga/lists"), repos, IndexReader(downloader::bytes), threads, now)
    private val store = ExtensionStore(File(host.dataDir, "manga/extensions"), host.formats, downloader, hostCheck = host::check)
    private val extensions = Extensions(host, store)
    private val memory = Memory(File(host.dataDir, "manga/notes"))
    private val calls = Calls()
    private val network = NetworkHelper(host.context, host.userAgent)
    private val works = object : LinkedHashMap<String, Mutex>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Mutex>?) = size > 200 && !eldest!!.value.isLocked
    }

    internal val pictures = Pictures(now)
    /** Where the pictures' addresses lead; set by the server. */
    @Volatile var pictureBase = ""

    init { provide() }

    /** What an extension may ask the app for, by type. */
    @OptIn(ExperimentalSerializationApi::class)
    private fun provide() {
        describeApp(host.versionCode, host.versionName, adult = false)
        Injekt = InjektScope(DefaultRegistrar()).apply {
            addSingleton(host.context)
            (host.context as? Application)?.let { addSingleton(it) }
            addSingleton(network)
            addSingletonFactory { JavaScriptEngine(host.context) }
            addSingletonFactory { Json { ignoreUnknownKeys = true; explicitNulls = false } }
            addSingletonFactory { ProtoBuf }
            addSingletonFactory {
                XML.v1 {
                    policy { ignoreUnknownChildren(); autoPolymorphic = true }
                    xmlDeclMode = XmlDeclMode.Charset
                    xmlVersion = XmlVersion.XML10
                    setIndent(2)
                }
            }
        }
    }

    // ---- lists

    /** The lists as they are here; waited for only when there is none at all, which may be while a shelf is opened. */
    private fun catalogue(): Catalogue {
        if (index.isEmpty()) {
            index.refresh()
            if (index.isEmpty()) throw index.states().firstNotNullOfOrNull { it.fault } ?: Fault(FaultKind.NETWORK, "no list of sources")
        } else if (index.wantsRefresh()) {
            threads.execute { index.refresh() }
        }
        return index.catalogue()
    }

    fun sources(): List<WireSource> {
        return catalogue().extensions.flatMap { e ->
            val why = store.whyNot(e)
            e.sources.map { s ->
                val f = store.facts(e, s.id)
                WireSource(
                    s.id.toString(), s.name.ifEmpty { e.name }, s.lang, s.home, e.repo.id, e.pkg, e.code, e.warning.wire, e.ownServer, why == null, why?.wire,
                    f?.filters ?: true, f?.prefs ?: true, f?.latest ?: true, f != null,
                )
            }
        }
    }

    fun repos(refresh: Boolean): List<WireRepo> {
        if (refresh) index.refresh(force = true)
        return index.states().map { WireRepo(it.repo.id, it.count, it.at, it.fault?.let(::WireError)) }
    }

    // ---- one source

    private fun entry(id: Long): ExtensionEntry = catalogue().of(id) ?: throw Fault(FaultKind.GONE, "the source is in no list any more")

    private fun <T> ask(id: Long, asked: Asked, ms: Long = callMs, places: String = "", run: suspend (Source) -> T): T {
        val e = entry(id)
        val from = System.nanoTime()
        try {
            return calls.run(e.pkg + places, ms, asked) { extensions.use(e, id, run) }
        } catch (t: Throwable) {
            throw Faults.of(t, network.refusals, from, e.sources.filter { it.id == id }.mapTo(HashSet()) { it.home.substringAfter("://").substringBefore('/').substringBefore(':') })
        }
    }

    fun popular(id: Long, page: Int, asked: Asked = Asked()): WireList = ask(id, asked) { list(id, it.getPopularManga(page)) }

    fun latest(id: Long, page: Int, asked: Asked = Asked()): WireList = ask(id, asked) {
        if (!it.supportsLatest) throw Fault(FaultKind.UNSUPPORTED, "the source has no list of new chapters")
        list(id, it.getLatestUpdates(page))
    }

    fun search(id: Long, q: String, page: Int, filters: JsonArray?, asked: Asked = Asked()): WireList = ask(id, asked) { s ->
        val all = s.getFilterList()
        if (filters != null) Filters.apply(all, filters)
        list(id, s.getSearchManga(page, q, all))
    }

    fun filters(id: Long, asked: Asked = Asked()): JsonArray = ask(id, asked) { Filters.write(it.getFilterList()) }

    /** Details and chapters of one work are asked one after the other: sources share what they fetched between the two. */
    private suspend fun <T> alone(id: Long, url: String, run: suspend () -> T): T = synchronized(works) { works.getOrPut("$id|$url") { Mutex() } }.withLock { run() }

    fun details(id: Long, url: String, asked: Asked = Asked()): WireManga = ask(id, asked) { s ->
        alone(id, url) {
            val had = memory.work(id, url)
            val now = s.getMangaUpdate(had.copy(), emptyList(), fetchDetails = true, fetchChapters = false).manga()
            // The address the page asked with stays: it is how the work is kept. Older sources fill in neither it nor the title.
            now.url = url
            if (now.title.isBlank()) now.title = had.title
            if (now.thumbnail_url.isNullOrEmpty()) now.thumbnail_url = had.thumbnail_url
            if (now.memo.isEmpty()) now.memo = had.memo
            memory.keep(id, url, now)
            work(id, now)
        }
    }

    fun chapters(id: Long, url: String, asked: Asked = Asked()): List<WireChapter> = ask(id, asked) { s ->
        alone(id, url) {
            val had = memory.work(id, url)
            val list = s.getMangaUpdate(had.copy(), emptyList(), fetchDetails = false, fetchChapters = true).chapters()
            @Suppress("DEPRECATION")
            if (s is HttpSource) list.forEach { s.prepareNewChapter(it, had) }
            memory.keep(id, url, list)
            val numbers = ChapterNumbers.parseChapterNumbers(had.title, list.map { ChapterNumbers.Named(it.name, it.number, it.volume) })
            list.zip(numbers) { c, n -> chapter(c, n) }
        }
    }

    fun pages(id: Long, chapterUrl: String, asked: Asked = Asked()): List<WirePage> = ask(id, asked) { s ->
        val list = s.getPageList(memory.chapter(id, chapterUrl))
        if (list.isEmpty()) throw Fault(FaultKind.SOURCE_ERROR, "the source found no pages")
        list.mapIndexed { i, p -> WirePage(i, pictureBase + pictures.address(id, true, Picture(p.url, p.imageUrl, i))) }
    }

    // ---- settings

    private fun screen(s: Source): PreferenceScreen? = (s as? ConfigurableSource)?.let { c ->
        PreferenceScreen(host.context).also { it.bind(c.sourcePreferences()); c.setupPreferenceScreen(it) }
    }

    fun prefs(id: Long, asked: Asked = Asked()): List<WirePref> = ask(id, asked) { s -> screen(s)?.let(Settings::write).orEmpty() }

    fun setPref(id: Long, key: String, value: JsonElement, asked: Asked = Asked()) {
        ask(id, asked) { s -> Settings.set(screen(s) ?: throw Fault(FaultKind.UNSUPPORTED, "the source has no settings"), key, value) }
        extensions.forget(entry(id).pkg)
    }

    // ---- the site itself

    /** The page to show for an address of this source, and what the window showing it must call itself. */
    fun site(id: Long, url: String, asked: Asked = Asked()): WireSite = ask(id, asked) { s ->
        val h = s as? HttpSource
        val page = when {
            url.startsWith("http://") || url.startsWith("https://") -> url
            h == null -> throw Fault(FaultKind.UNSUPPORTED, "the source has no site")
            url.isEmpty() -> h.getHomeUrl()
            memory.isChapter(id, url) -> h.getChapterUrl(memory.chapter(id, url))
            else -> h.getMangaUrl(memory.work(id, url))
        }
        WireSite(page, h?.headers?.get("User-Agent") ?: network.userAgent)
    }

    /** The cookies the reader got by opening a site's page, on a machine where the window's own are not the engine's. */
    fun cookies(url: String, cookies: List<String>) { val m = CookieManager.getInstance(); cookies.forEach { m.setCookie(url, it) }; m.flush() }

    fun options(userAgent: String?, adult: Boolean?) {
        if (!userAgent.isNullOrBlank()) network.userAgent = userAgent
        if (adult != null) describeApp(host.versionCode, host.versionName, adult)
    }

    /** Puts everything away that is not in use, when the section is left or memory is short. */
    fun rest() = extensions.clear()

    override fun close() {
        extensions.clear()
        threads.shutdownNow()
        downloader.close()
        network.client.dispatcher.cancelAll()
        network.client.dispatcher.executorService.shutdown()
        network.client.connectionPool.evictAll()
        try { network.client.cache?.close() } catch (_: java.io.IOException) {}
    }

    // ---- pictures

    fun picture(link: Pictures.Link, sink: PictureSink, asked: Asked = Asked()) = ask(link.source, asked, pictureMs, " pictures") { s ->
        val h = s as? HttpSource ?: throw Fault(FaultKind.UNSUPPORTED, "the source gives no pictures")
        fetch(h, link).use { r ->
            val from = r.body.byteStream()
            val part = ByteArray(64 * 1024)
            var n = 0
            while (n < 32) { val m = from.read(part, n, part.size - n); if (m < 0) break; n += m }
            sink.begin(Pictures.type(part, n) ?: throw Fault(FaultKind.SOURCE_ERROR, "the site sent something that is not a picture"), r.body.contentLength())
            var total = 0L
            while (n >= 0) {
                sink.write(part, n)
                total += n
                if (total > MOST) throw Fault(FaultKind.SOURCE_ERROR, "the picture is too large")
                n = from.read(part)
            }
        }
    }

    private suspend fun fetch(s: HttpSource, link: Pictures.Link): Response {
        val p = link.picture
        if (!link.page) return s.client.newCall(GET(p.url, s.headers)).awaitSuccess()
        @Suppress("DEPRECATION")
        val page = Page(p.index, p.url, p.image)
        if (page.imageUrl.isNullOrEmpty()) page.imageUrl = s.getImageUrl(page)
        return s.getImage(page)
    }

    // ---- shapes

    private fun list(id: Long, page: MangasPage): WireList {
        val items = page.mangas.filter { m -> try { m.url.isNotEmpty() } catch (_: UninitializedPropertyAccessException) { false } }
        items.forEach { m -> val had = memory.work(id, m.url); if (m.memo.isEmpty()) m.memo = had.memo; memory.seen(id, m) }
        return WireList(items.map { work(id, it) }, page.hasNextPage)
    }

    private fun work(id: Long, m: SManga) = WireManga(
        id.toString(), m.url, m.title, cover(id, m.thumbnail_url), m.author.text(), m.artist.text(), m.description.text(),
        m.genres.filter { it.isNotBlank() }.ifEmpty { null }, status(m.status), m.altTitles.filter { it.isNotBlank() }.ifEmpty { null },
    )

    private fun cover(id: Long, url: String?): String? = when {
        url.isNullOrBlank() -> null
        url.startsWith("data:image/") -> url
        url.startsWith("http://") || url.startsWith("https://") -> pictureBase + pictures.address(id, false, Picture(url))
        else -> null
    }

    private fun chapter(c: SChapter, n: ChapterNumbers.ChapterNumbering) = WireChapter(
        c.url, c.name, n.chapter?.let(ChapterNumbers::toDouble), n.volume, c.scanlators.joinToString(", ").text(), c.date_upload.takeIf { it > 0 }, c.language.text(),
        when (c.contentAccess) { is SChapter.ContentAccess.Locked, is SChapter.ContentAccess.Scheduled -> "locked"; else -> "open" },
    )

    private fun String?.text(): String? = this?.trim()?.ifEmpty { null }

    private fun status(s: Int): String? = when (s) {
        SManga.ONGOING -> "ongoing"
        SManga.COMPLETED, SManga.PUBLISHING_FINISHED -> "finished"
        SManga.ON_HIATUS -> "hiatus"
        SManga.CANCELLED, SManga.DROPPED -> "cancelled"
        SManga.LICENSED -> "licensed"
        SManga.UPCOMING -> "upcoming"
        else -> null
    }

    private companion object { const val MOST = 96L * 1024 * 1024 }
}
