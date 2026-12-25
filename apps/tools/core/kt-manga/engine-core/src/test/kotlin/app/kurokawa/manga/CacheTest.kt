package app.kurokawa.manga

import app.kurokawa.manga.run.Engine
import app.kurokawa.manga.run.PictureSink
import app.kurokawa.manga.store.TtlDiskCache
import mockwebserver3.MockResponse
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.random.Random

/** Pages read online and their lists are kept for a day, never beyond a size (after Mihon's TtlDiskCache). */
class CacheTest {
    @TempDir lateinit var dir: File

    @Test fun `goes when its time is over, the oldest first when there is too much`() {
        var t = 1_000_000_000_000L
        val c = TtlDiskCache(File(dir, "a"), 1000, 100, free = 0) { t }
        c.put("one", ByteArray(40)); t += 10; c.put("two", ByteArray(40)); t += 10; c.put("three", ByteArray(40))
        assertNull(c.get("one")); assertEquals(80, c.total())
        t += 990; assertNull(c.get("two")); assertEquals(40, c.get("three")!!.length())
        // The clock set back: it lives as long again, not for ever.
        t -= 500_000; assertTrue(c.get("three") != null); t += 1000; assertNull(c.get("three"))
        // One broken off half way leaves nothing, and what an earlier run left half written is taken away.
        c.Writer("half").use { it.write(ByteArray(9), 9) }; assertNull(c.get("half")); File(dir, "a/x.tmp-1").writeText("half")
        assertEquals(0, TtlDiskCache(File(dir, "a"), 1000, 100, free = 0) { t }.total()); assertEquals(0, File(dir, "a").list()!!.size)
    }

    @Test fun `the longest unused goes first, also after a restart and while it is read`() {
        var t = System.currentTimeMillis(); fun cache(max: Long = 100) = TtlDiskCache(File(dir, "c"), Long.MAX_VALUE, max, free = 0, used = true) { t }
        fun TtlDiskCache.new(key: String, mark: String = "") = Writer(key, mark).use { it.write(ByteArray(30), 30); it.keep() }
        var c = cache(); for (k in listOf("a", "b", "c")) { c.new(k); t += 7_200_000 }
        assertTrue(c.get("a") != null); t += 7_200_000; c = cache(); c.new("d"); assertNull(c.get("b")); assertTrue(c.get("a") != null && c.get("c") != null)
        // Years later it is still here; and one that somebody reads can go all the same (Windows).
        t += 100_000_000_000L; val open = java.nio.file.Files.newInputStream(c.get("a")!!.toPath()); c.clear(); assertEquals(0, c.total()); open.use { assertEquals(30, it.readBytes().size) }; assertEquals(0, File(dir, "c").list()!!.size)
        c.new("a"); c.new("b", "x-"); assertNull(c.get("b")); assertTrue(c.get("b", "x-") != null); c.clear("x-"); assertNull(c.get("b", "x-")); assertTrue(c.get("a") != null)
    }

    @Test fun `given less room, what is too much goes at once, also before it was looked at`() {
        var t = 1_000_000_000_000L; fun cache() = TtlDiskCache(File(dir, "r"), Long.MAX_VALUE, 400, free = 0, used = true) { t }
        val c = cache(); for (k in 1..8) { c.put("$k", ByteArray(40)); t += 7_200_000 }; c.get("1"); t += 7_200_000
        c.room(100); assertEquals(80, c.total()); assertTrue(c.get("1") != null && c.get("8") != null); c.room(1000); assertEquals(80, c.total())
        val later = cache(); later.room(50); assertEquals(1, File(dir, "r").list()!!.size); assertEquals(40, later.total())
    }

    @Test fun `half a year of reading stays within a size`() {
        var t = 1_700_000_000_000L; val chance = Random(7); var before = 0L; var top = 0L
        var c = TtlDiskCache(File(dir, "b"), 24 * 3_600_000L, 4_000_000, free = 0) { t }
        for (day in 0 until 180) { repeat(chance.nextInt(0, 40)) { val n = chance.nextInt(20_000, 90_000); before += n; c.put("$day $it", ByteArray(n)); t += 20_000 }; t += 86_400_000L; top = maxOf(top, File(dir, "b").listFiles()!!.sumOf { it.length() }); if (day % 30 == 0) c = TtlDiskCache(File(dir, "b"), 24 * 3_600_000L, 4_000_000, free = 0) { t } }
        println("half a year: $before bytes were written, never more than $top kept"); assertTrue(before > 100_000_000); assertTrue(top <= 4_000_000)
    }

    private fun Engine.shown(src: String, fresh: Boolean = false): ByteArray = ByteArrayOutputStream().also { o -> picture(pictures.read(src), object : PictureSink { override fun begin(type: String, length: Long) = assertEquals("image/png", type); override fun write(bytes: ByteArray, n: Int) = o.write(bytes, 0, n) }, fresh = fresh) }.toByteArray()
    private val hour = 3_600_000L
    private fun Site.lists() = asked.count { it.url.encodedPath.endsWith("/pages") }
    private fun Site.pictures() = asked.count { it.url.encodedPath.startsWith("/img/") }
    /** A chapter of 24 pages; [like]: how the site writes them. */
    private fun Site.long(like: String = "now:", chapter: String = "a1") { other["/api/c/$chapter/pages"] = { MockResponse(body = (1..24).joinToString(",", "[", "]") { "\"$like/img/1.png?p=$it\"" }) } }

    @Test fun `a chapter opened again today asks its site nothing, wherever its server is by then`() {
        for (like in listOf("", "now:")) Site(File(dir, "s$like".dropLast(1)).apply { mkdirs() }).use { site ->
            site.long(like); var t = System.currentTimeMillis(); val e = site.engine(now = { t }); e.repos(true)
            fun Engine.open(n: Int = 24) = pages(1, "/c/a1").also { assertEquals(24, it.size) }.take(n).map { shown(it.src) }
            val first = e.open(); assertEquals(1 to 24, site.lists() to site.pictures())
            t += hour / 2; e.open().zip(first).forEach { (a, b) -> assertArrayEquals(b, a) }; t += 61 * 60_000; e.open()
            // Also by an engine that was started since, and with no connection at all.
            val later = site.engine(now = { t }); later.open(); site.down = true; val n = site.asked.size; later.open(); assertEquals(n, site.asked.size); site.down = false
            assertEquals(1 to 24, site.lists() to site.pictures(), like)
            t += 24 * hour; later.open(); assertEquals(2 to 48, site.lists() to site.pictures())
        }
    }

    @Test fun `one that was not read to its end is asked for again after an hour, and what was read is here`() {
        Site(dir).use { site ->
            site.long(); var t = System.currentTimeMillis(); val e = site.engine(now = { t }); e.repos(true)
            e.pages(1, "/c/a1").take(10).forEach { e.shown(it.src) }; t += 61 * 60_000
            // The site cannot be reached: what was read is shown, and the next one says why it is not.
            site.down = true; val old = e.pages(1, "/c/a1"); old.take(10).forEach { assertEquals(PNG.size, e.shown(it.src).size) }; assertEquals(FaultKind.NETWORK, assertThrows(Fault::class.java) { e.shown(old[10].src) }.kind); site.down = false
            // It says no, and is heard.
            site.other["/api/c/a1/pages"] = { MockResponse(body = "sold out") }; assertTrue(assertThrows(Fault::class.java) { e.pages(1, "/c/a1") }.kind != FaultKind.NETWORK); site.long()
            val had = site.lists() to site.pictures(); e.pages(1, "/c/a1").forEach { e.shown(it.src) }; assertEquals(had.first + 1 to had.second + 14, site.lists() to site.pictures())
        }
    }

    @Test fun `a picture that is not there any more - its list is not trusted either, also when the engine was started since`() {
        Site(dir).use { site ->
            val e = site.engine(); e.repos(true); e.pages(1, "/c/a2"); val list = e.pages(1, "/c/a1"); site.other["/img/1.png"] = { MockResponse(code = 404) }
            val later = site.engine(); assertTrue(runCatching { later.shown(list[0].src) }.isFailure); val n = site.lists(); later.pages(1, "/c/a2"); assertEquals(n, site.lists()); later.pages(1, "/c/a1"); assertEquals(n + 1, site.lists())
        }
    }

    @Test fun `a picture that came broken is fetched anew when somebody says so, and that one is kept`() {
        Site(dir).use { site ->
            site.other["/img/1.png"] = { MockResponse.Builder().body(okio.Buffer().write(PNG, 0, 5000)).build() }; val e = site.engine(); e.repos(true); val src = e.pages(1, "/c/a1")[0].src
            assertEquals(5000, e.shown(src).size); site.other.clear(); assertEquals(5000, e.shown(src).size); assertEquals(1, site.pictures())
            assertEquals(PNG.size, e.shown(src, fresh = true).size); assertEquals(PNG.size, e.shown(src).size); assertEquals(2, site.pictures())
            // One that cannot be had anew leaves what was here.
            site.down = true; assertTrue(runCatching { e.shown(src, fresh = true) }.isFailure); assertEquals(PNG.size, e.shown(src).size); site.down = false
            e.forgetSite("127.0.0.1"); assertEquals(0, File(dir, "cache/chapter_cache/images").list()!!.size)
        }
    }

    @Test fun `two chapters whose pictures have one address keep their own`() {
        Site(dir).use { site ->
            // (Which chapter it is stands only in what leads to the picture.)
            for (c in listOf("a1", "a2")) site.other["/api/c/$c/pages"] = { MockResponse(body = "[\"now:/img/1.png\"]") }
            var n = 5000; site.other["/img/1.png"] = { MockResponse.Builder().body(okio.Buffer().write(PNG, 0, n++)).build() }
            val e = site.engine(); e.repos(true); fun open(c: String) = e.shown(e.pages(1, "/c/$c")[0].src).size
            assertEquals(listOf(5000, 5001, 5000, 5001), listOf(open("a1"), open("a2"), open("a1"), open("a2")))
        }
    }
}
