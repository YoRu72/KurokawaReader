// More extensions of our own, for the drive on a phone (tests/drive/mangaandroid.mjs). They are kept apart from the
// others because two of them hold what the engine refuses an extension for. Their sources' ids are in no real repository
// (small ones are: 11 is a real site's), and the same in mangaext.py; what a number of JavaScript holds exactly.
package one.example.shelf

import android.app.Application
import android.webkit.WebView
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.model.SMangaUpdate
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

class Shelves : SourceFactory { override fun createSources(): List<Source> = listOf(Named(4808000000011, "Paper Shelf")) }
open class Named(id: Long, override val name: String) : Shelf(id, "en") {
    // (Many sources read one made-up site: which of them asks is said to it, for the drive's count of languages.)
    override fun headersBuilder() = super.headersBuilder().set("X-Shelf", "$id")
    // (The app joins what has one number at AniList, and asks for it there: each work has its own, and AniList has none of them.)
    override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean): SMangaUpdate {
        val told = super.getMangaUpdate(manga, chapters, fetchDetails, fetchChapters)
        return SMangaUpdate(
            manga = suspend { told.manga().apply { trackers = mapOf(SManga.Tracker.AniList to "${2_000_000_000 + ("$id${manga.url}".hashCode() and 0xffffff)}") } },
            chapters = told.chapters,
        )
    }
}

/** Its site wants to see its reader first. (Another name of the same machine: a site of its own to the engine.) */
class Guarded : Named(4808000000021, "Guarded Shelf") {
    override val baseUrl get() = "http://localhost:48080/guarded"
}

/** Its file is signed by somebody else than the one its list names. */
class Stranger : Shelf(4808000000031, "en") { override val name = "Stranger Shelf" }

/** Has in it what an extension passes a site's check with by itself. Nothing of it is ever run. */
class Solving : Shelf(4808000000041, "en") {
    override val name = "Solving Shelf"
    fun field() = "cf-turnstile-response"
}

/** Makes a web page of its own, which nobody sees, and names a site's check: that check would run there. (A phone loads one
 *  that makes a page and names none.) */
class Paging : Shelf(4808000000042, "en") {
    override val name = "Paging Shelf"
    fun asked(page: String) = "captcha" in page
    fun page() = WebView(Injekt.get<Application>())
}

/** Ends the engine's whole process while it is loaded, as a fault in a library of native code does. */
class Falling : SourceFactory {
    override fun createSources(): List<Source> {
        val process = Class.forName("android.os.Process")
        process.getMethod("sendSignal", Int::class.java, Int::class.java).invoke(null, process.getMethod("myPid").invoke(null), 11)
        Thread.sleep(60_000)
        return emptyList()
    }
}
