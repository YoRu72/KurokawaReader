// More extensions of our own, for the drive on a phone (tests/drive/mangaandroid.mjs). They are kept apart from the
// others because two of them hold what the engine refuses an extension for.
package one.example.shelf

import android.app.Application
import android.webkit.WebView
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

class Shelves : SourceFactory { override fun createSources(): List<Source> = listOf(Named(11, "Paper Shelf")) }
open class Named(id: Long, override val name: String) : Shelf(id, "en")

/** Its site wants to see its reader first. (Another name of the same machine: a site of its own to the engine.) */
class Guarded : Shelf(21, "en") {
    override val name = "Guarded Shelf"
    override val baseUrl get() = "http://localhost:48080/guarded"
}

/** Its file is signed by somebody else than the one its list names. */
class Stranger : Shelf(31, "en") { override val name = "Stranger Shelf" }

/** Has in it what an extension passes a site's check with by itself. Nothing of it is ever run. */
class Solving : Shelf(41, "en") {
    override val name = "Solving Shelf"
    fun field() = "cf-turnstile-response"
}

/** Makes a web page of its own, which nobody sees, and names a site's check: that check would run there. (A phone loads one
 *  that makes a page and names none.) */
class Paging : Shelf(42, "en") {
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
