// Our own extension for the tests, written the way published ones are: it links to the source classes only, finds the app
// through injection, and checks the client it is given like the published base class does.
package one.example.shelf

import android.app.Application
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.MultiSelectListPreference
import androidx.preference.PreferenceScreen
import androidx.preference.SwitchPreferenceCompat
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.model.Filter
import eu.kanade.tachiyomi.source.model.FilterList
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.model.SMangaUpdate
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Headers
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.jsoup.Jsoup
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

// (On a phone nobody says where the site is: tests/drive/mangasite.mjs is always there.)
private val site: String get() = System.getProperty("kt.site") ?: "http://127.0.0.1:48080"

class Factory : SourceFactory {
    override fun createSources(): List<Source> = listOf(Shelf(1, "en"), Shelf(2, "ja"), Old(), Trouble())
}

@Serializable class Work(val slug: String, val title: String, val cover: String? = null, val note: String? = null)
@Serializable class Works(val list: List<Work>, val more: Boolean)
@Serializable class Chap(val slug: String, val name: String, val at: Long = 0, val locked: Boolean = false, val note: String? = null)

/** The present way: suspending calls and a note («memo») to itself. */
open class Shelf(override val id: Long, override val lang: String) : HttpSource(), ConfigurableSource {
    override val name = "Shelf"
    override val baseUrl get() = site
    override val supportsLatest = true
    private val json: Json = Injekt.get()
    private val prefs = Injekt.get<Application>().getSharedPreferences("source_$id", 0)
    private val quality = prefs.getString("quality", "high")

    init {
        // As the published base class does.
        HttpSource::class.java.getDeclaredField("headers\$delegate").apply { isAccessible = true }.set(this, object : Lazy<Headers> {
            override val value: Headers get() = headersBuilder().build()
            override fun isInitialized() = true
        })
    }

    final override val client: OkHttpClient by lazy {
        network.client.newBuilder().apply {
            for (n in listOf("UncaughtExceptionInterceptor", "UserAgentInterceptor", "CloudflareInterceptor")) check(interceptors().any { it.javaClass.simpleName == n }) { n }
            check(networkInterceptors().none { it.javaClass.simpleName == "IgnoreGzipInterceptor" || it.javaClass.simpleName == "BrotliInterceptor" })
        }.build()
    }

    override fun headersBuilder() = super.headersBuilder().set("Referer", "$baseUrl/").set("X-Quality", quality!!)

    private suspend inline fun <reified T> read(path: String): T = json.decodeFromString(client.newCall(GET(baseUrl + path, headers)).awaitSuccess().use { it.body.string() })
    private fun Works.page() = MangasPage(list.map { w -> SManga.create().apply { url = "/w/${w.slug}"; title = w.title; thumbnail_url = w.cover?.let { baseUrl + it } } }, more)

    override suspend fun getPopularManga(page: Int) = read<Works>("/api/popular?page=$page&lang=$lang").page()
    override suspend fun getLatestUpdates(page: Int) = read<Works>("/api/latest?page=$page").page()
    override suspend fun getSearchManga(page: Int, query: String, filters: FilterList): MangasPage {
        val said = filters.joinToString(";") { f -> if (f is Filter.Group<*>) f.state.joinToString(",") { (it as Filter<*>).state.toString() } else f.state.toString() }
        return read<Works>("/api/search?" + okhttp3.FormBody.Builder().add("q", query).add("f", said).build().let { b -> (0 until b.size).joinToString("&") { b.encodedName(it) + "=" + b.encodedValue(it) } }).page()
    }

    override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean) = SMangaUpdate(
        manga = suspend {
            if (!fetchDetails) manga else read<Work>("/api${manga.url}").let { w ->
                manga.copy().apply { title = w.title; author = "A. Writer"; genres = listOf("Action", "Drama"); altTitles = listOf("Tana"); status = SManga.ON_HIATUS; description = " About it. "; contentRating = SManga.ContentRating.Everyone; originalLanguage = "ja"; trackers = mapOf(SManga.Tracker.AniList to "11", SManga.Tracker.MyAnimeList to "22", SManga.Tracker.Bangumi to "33", SManga.Tracker.Kitsu to " "); readingMode = SManga.ReadingMode.RightToLeft; w.note?.let { memo = JsonObject(mapOf("note" to JsonPrimitive(it))) } }
            }
        },
        chapters = suspend {
            read<List<Chap>>("/api${manga.url}/chapters").map { c ->
                SChapter.create().apply {
                    url = "/c/${c.slug}"; name = c.name; date_upload = c.at; scanlators = listOf("One", "Two"); language = lang
                    if (c.locked) contentAccess = SChapter.ContentAccess.Locked
                    c.note?.let { memo = JsonObject(mapOf("note" to JsonPrimitive(it))) }
                }
            }
        },
    )

    override suspend fun getPageList(chapter: SChapter): List<Page> {
        val note = chapter.memo["note"]?.jsonPrimitive?.content ?: "none"
        // (What some read of a chapter although they have its address.)
        val said = java.net.URLEncoder.encode(listOf(chapter.name, chapter.number, chapter.volume, chapter.scanlators.joinToString("+"), chapter.date_upload, chapter.language).joinToString("|"), "UTF-8")
        return read<List<String>>("/api${chapter.url}/pages?note=$note&said=$said").mapIndexed { i, p ->
            when { p.startsWith("later:") -> Page(i, "$baseUrl${p.drop(6)}"); p.startsWith("now:") -> Page(i, "$baseUrl,${System.nanoTime()}", p.drop(4)); else -> Page(i, "", baseUrl + p) }
        }
    }

    /** One whose server is only known today, as MangaDex writes them. */
    override fun imageRequest(page: Page): Request = if (page.imageUrl!!.startsWith("/")) GET(page.url.substringBefore(',') + page.imageUrl, headers) else super.imageRequest(page)

    override suspend fun getImageUrl(page: Page): String = baseUrl + client.newCall(GET(page.url, headers)).awaitSuccess().use { it.body.string() }
    override fun getMangaUrl(manga: SManga) = "$baseUrl/read${manga.url}"
    override fun getChapterUrl(chapter: SChapter) = "$baseUrl/read${chapter.url}"

    private class Pick : Filter.Select<String>("Order", arrayOf("Name", "Date"), 1)
    private class Word : Filter.Text("Writer")
    private class Box(name: String) : Filter.CheckBox(name)
    private class Three(name: String) : Filter.TriState(name)
    private class By : Filter.Sort("Sort", arrayOf("A", "B"), Selection(0, false))
    private class Tags : Filter.Group<Filter.TriState>("Tags", listOf(Three("Action"), Three("Drama")))

    override fun getFilterList() = FilterList(Filter.Header("Choose"), Pick(), Word(), Box("Finished"), By(), Filter.Separator(), Tags())

    override fun setupPreferenceScreen(screen: PreferenceScreen) {
        val c = screen.context
        ListPreference(c).apply { key = "quality"; title = "Quality"; entries = arrayOf("High", "Low"); entryValues = arrayOf("high", "low"); setDefaultValue("high"); summary = "Now: %s" }.also(screen::addPreference)
        SwitchPreferenceCompat(c).apply { key = "adult"; title = "Adult"; setDefaultValue(false); summaryOn = "Shown"; summaryOff = "Hidden" }.also(screen::addPreference)
        EditTextPreference(c).apply { key = "address"; title = "Address"; setDefaultValue("https://one.example"); setOnPreferenceChangeListener { _, v -> (v as String).startsWith("https://") } }.also(screen::addPreference)
        MultiSelectListPreference(c).apply { key = "langs"; title = "Languages"; entries = arrayOf("English", "Arabic"); entryValues = arrayOf("en", "ar"); setDefaultValue(setOf("en")) }.also(screen::addPreference)
        EditTextPreference(c).apply { key = "hidden"; title = "Hidden"; isVisible = false }.also(screen::addPreference)
    }
}

/** The older way: a request and a parser for each question, over Rx. */
class Old : HttpSource() {
    override val id = 3L
    override val name = "Old Shelf"
    override val lang = "en"
    override val baseUrl get() = site
    override val supportsLatest = false

    override fun popularMangaRequest(page: Int) = GET("$baseUrl/old/list?page=$page", headers)
    override fun popularMangaParse(response: Response): MangasPage {
        val doc = Jsoup.parse(response.body.string(), baseUrl)
        return MangasPage(doc.select("a.work").map { a -> SManga.create().apply { setUrlWithoutDomain(a.absUrl("href")); title = a.text(); thumbnail_url = a.selectFirst("img")?.absUrl("src") } }, doc.selectFirst(".next") != null)
    }
    override fun searchMangaRequest(page: Int, query: String, filters: FilterList): Request = popularMangaRequest(page)
    override fun searchMangaParse(response: Response) = popularMangaParse(response)
    override fun mangaDetailsParse(response: Response) = SManga.create().apply { genre = "Action, Drama, Action"; status = SManga.COMPLETED; description = Jsoup.parse(response.body.string()).selectFirst("p")!!.text() }
    override fun chapterListParse(response: Response) = Jsoup.parse(response.body.string(), baseUrl).select("a.chapter").map { a -> SChapter.create().apply { setUrlWithoutDomain(a.absUrl("href")); name = a.text(); chapter_number = 7.5f; scanlator = "Group" } }
    override fun pageListParse(response: Response) = Jsoup.parse(response.body.string(), baseUrl).select("img").mapIndexed { i, img -> Page(i, imageUrl = img.absUrl("src")) }
}

/** Everything that can go wrong inside an extension. */
class Trouble : Shelf(4, "en") {
    // What a source for a server at home asks for.
    override fun setupPreferenceScreen(screen: PreferenceScreen) {
        screen.addPreference(EditTextPreference(screen.context).apply { key = "server"; title = "Address"; setDefaultValue("") })
        screen.addPreference(EditTextPreference(screen.context).apply { key = "login"; title = "Kennwort"; summary = text; setDefaultValue(""); setOnBindEditTextListener { it.inputType = 0x81 } })
    }

    override suspend fun getSearchManga(page: Int, query: String, filters: FilterList): MangasPage {
        when (query) {
            "wait" -> delay(3_600_000)
            "sleep" -> while (true) try { Thread.sleep(3_600_000) } catch (_: InterruptedException) {}
            "loop" -> while (System.getProperty("kt.stop") == null) spin++
            "null" -> throw NullPointerException()
            "said" -> throw Exception("Log in on the site to read this")
            "deep" -> deep(1)
            "missing" -> throw NoClassDefFoundError("one/example/Gone")
            // Some swallow the site's answer and fail over something else.
            "swallow" -> try { getPopularManga(1) } catch (_: Exception) { throw IllegalStateException("Cannot read the list") }
            // Others take a refusal for an empty list.
            "nothing" -> { try { getPopularManga(1) } catch (_: Exception) {}; return MangasPage(emptyList(), false) }
        }
        return super.getSearchManga(page, query, filters)
    }

    private fun deep(n: Int): Int = deep(n + 1) + 1

    @Volatile private var spin = 0L
}
