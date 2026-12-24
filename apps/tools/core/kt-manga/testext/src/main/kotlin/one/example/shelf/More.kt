// More of our own extensions for the tests: one with a level of its own, one of many sources, one that writes to itself.
package one.example.shelf

import android.app.Application
import androidx.preference.ListPreference
import androidx.preference.PreferenceScreen
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.model.Filter
import eu.kanade.tachiyomi.source.model.FilterList
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.model.SMangaUpdate
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

/** Says how strong its lists may be, as a setting it reads at each question. */
class Leveled : Shelf(5, "en") {
    private val own = Injekt.get<Application>().getSharedPreferences("source_5", 0)

    override fun headersBuilder() = super.headersBuilder().set("X-Level", own.getString("contentRatingLevel_en", "erotica")!!)

    override fun setupPreferenceScreen(screen: PreferenceScreen) {
        val levels = arrayOf<CharSequence>("safe", "suggestive", "erotica", "pornographic")
        screen.addPreference(ListPreference(screen.context).apply { key = "contentRatingLevel_en"; title = "Level"; entries = levels; entryValues = levels; setDefaultValue("erotica") })
    }
}

/** Forty sources in one file, each of which asks its site what it can be asked for. */
class Many : SourceFactory {
    override fun createSources(): List<Source> = (0 until 40).map { One(100L + it) }

    private class One(id: Long) : Shelf(id, "en") {
        override fun getFilterList() = FilterList(object : Filter.Text(client.newCall(GET("$baseUrl/api/tags?of=$id", headers)).execute().use { it.body.string() }) {})
    }
}

/** Two hundred sources that ask no site: what they need next is in the notes they write to themselves, and the first is a long one. */
class Noted : SourceFactory {
    override fun createSources(): List<Source> = (0 until 200).map { One(1000L + it) }

    private class One(id: Long) : Shelf(id, "en") {
        private fun note(of: String, size: Int) = JsonObject(mapOf("of" to JsonPrimitive(of), "more" to JsonPrimitive("\u00e9".repeat(size))))
        private fun JsonObject.of() = this["of"]?.jsonPrimitive?.content ?: "lost"

        override suspend fun getPopularManga(page: Int) =
            MangasPage((0 until 25).map { i -> SManga.create().apply { url = "/$i"; title = "Work $i"; memo = note("$id/$i", if (i == 0) 1500 else 150) } }, false)

        override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean) = SMangaUpdate(
            manga = suspend { SManga.create().apply { url = manga.url; title = manga.memo.of() } },
            chapters = suspend { listOf("nan", null, "-1", "7", "19c", "7.5b", "20231225", "x").mapIndexed { i, n -> SChapter.create().apply { url = "${manga.url}/$i"; name = "Vol.3 Ch.$i"; number = n; volume = n; memo = note("${manga.memo.of()}/$i", 1) } } },
        )

        override suspend fun getPageList(chapter: SChapter): List<Page> = throw Exception(chapter.memo.of())
        // As some write them: without the scheme, or without the site.
        override fun getChapterUrl(chapter: SChapter) = "${baseUrl.substringAfter("://")}/read${chapter.url}"
        override fun getMangaUrl(manga: SManga) = "/read${manga.url}"
    }
}

/** Hands out as a work's page whatever it was called. */
class Sly : Shelf(6, "en") { override fun getMangaUrl(manga: SManga) = manga.url }

/** Writes itself a new word with every answer, and needs the last one for the next. */
class Turning : Shelf(7, "en") {
    override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean): SMangaUpdate {
        val turn = manga.memo["turn"]?.jsonPrimitive?.content?.toInt() ?: 0
        return SMangaUpdate(
            manga = suspend { manga.copy().apply { memo = JsonObject(mapOf("turn" to JsonPrimitive("${turn + 1}"))) } },
            chapters = suspend { listOf(SChapter.create().apply { url = "${manga.url}/1"; name = "${manga.title} after $turn" }) },
        )
    }
}
