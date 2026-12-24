package app.kurokawa.manga

import app.kurokawa.manga.jobs.Chapters
import app.kurokawa.manga.jobs.Ground
import app.kurokawa.manga.jobs.Jobs
import app.kurokawa.manga.jobs.Reader
import app.kurokawa.manga.jobs.Standing
import app.kurokawa.manga.jobs.Steps
import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.Picture
import app.kurokawa.manga.run.PictureSink
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.ZipFile

/** The queue on made-up sites: source 1x is of site «a», 2x of «b», and so on; an address is «chapter:how many pages». */
class JobsTest {
    @TempDir lateinit var dir: File
    private val root get() = File(dir, "books")
    private val asked = CopyOnWriteArrayList<String>()
    /** What stands in the way, by «source|address» or «source|address|page»: thrown before the answer. */
    private val bad = java.util.concurrent.ConcurrentHashMap<String, () -> Unit>()
    private val gates = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.CountDownLatch>()
    /** Which pictures a page is: another word makes other pictures of the same shape. */
    @Volatile private var look = "x"
    @Volatile private var wide = 100
    @Volatile private var keys = ""
    @Volatile private var net = Ground.Net.FREE
    @Volatile private var room = 1L shl 40
    @Volatile private var reader = Reader.AWAY
    /** Sources for adults, while the reader has them switched off. */
    @Volatile private var hidden = emptySet<Long>()
    private val most = HashMap<String, Int>(); private val at = HashMap<String, Int>()
    private val said = CopyOnWriteArrayList<Standing>()
    private var jobs: Jobs? = null

    private fun open(steps: Steps = Steps(page = listOf(1, 1, 1), limit = listOf(20, 20, 20), rest = listOf(60_000), look = 30, event = 1, say = 1, reader = 2)) = Jobs(File(dir, "queue"), object : Chapters {
        override fun site(source: Long) = "abcdef"[(source / 10 - 1).toInt()].toString()
        override fun name(source: Long) = "Source $source"
        override fun pages(source: Long, url: String, note: String?, of: String?, row: WireChapter, asked: Asked): List<Picture> {
            this@JobsTest.asked += "$source|$url"
            bad["$source|$url"]?.invoke()
            return (0 until url.substringAfter(':').toInt()).map { Picture("", "https://${site(source)}.example/$keys$url/$it.png?t=${System.nanoTime()}", it) }
        }
        override fun picture(source: Long, page: Picture, sink: PictureSink, asked: Asked) {
            val url = page.image!!.substringAfter(".example/").substringBeforeLast('/').removePrefix(keys); val s = site(source)
            this@JobsTest.asked += "$source|$url|${page.index}"
            synchronized(at) { at[s] = (at[s] ?: 0) + 1; most[s] = maxOf(most[s] ?: 0, at[s]!!) }
            try {
                Thread.sleep(2)
                bad["$source|$url|${page.index}"]?.invoke()
                // (A question that was left ends, as the engine's own do.)
                gates["$source|$url|${page.index}"]?.let { while (!it.await(5, java.util.concurrent.TimeUnit.MILLISECONDS)) if (asked.givenUp) throw Fault(FaultKind.NETWORK, "left") }
                val b = png(wide + page.index, 150, look + page.index)
                sink.begin("image/png", b.size.toLong()); sink.write(b, b.size)
            } finally { synchronized(at) { at[s] = at[s]!! - 1 } }
        }
        override fun reader(site: String) = reader
        override fun may(source: Long) = source !in hidden
    }, object : Ground {
        override fun net() = net
        override fun room(dir: File) = room
    }, steps = steps, told = { said += it }).also { jobs = it }

    @AfterEach fun down() { jobs?.close() }

    private fun png(w: Int, h: Int, what: String) = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13) + "IHDR".toByteArray() + byteArrayOf(0, 0, (w shr 8).toByte(), w.toByte(), 0, 0, (h shr 8).toByte(), h.toByte(), 8, 2, 0, 0, 0) + ByteArray(5000) { what[it % what.length].code.toByte() } + "IEND".toByteArray() + ByteArray(4)

    private fun release(id: String, vararg places: String) = """{"id":"$id","chapterKey":"12","edition":"tl","lang":"en","at":1700000000000,"groups":["A & B"],"official":false,"places":[${places.joinToString(",") { """{"sourceId":"${it.substringBefore('|')}","url":"${it.substringAfter('|')}"}""" }}]}"""
    private fun job(id: String, first: String, vararg next: String, name: String = "Ch. $id [en] (1).cbz") = Json.parseToJsonElement("""{"id":"$id","workKey":"w1","workTitle":"A <Work>","chapterKey":"12","release":$first,"next":[${next.joinToString(",")}],
        "stage":"waiting","done":0,"total":0,"bytes":0,"addedAt":1,"folder":"A Work","name":"$name","place":0,"estimate":1,"info":{"number":12,"part":2,"volume":"3","title":"T","rtl":true},"work":{"adult":false},"cover":"c"}""").jsonObject
    private fun options(more: String = "") = Json.parseToJsonElement("""{"atOnce":3,"wifiOnly":false,"quiet":false,"root":${kotlinx.serialization.json.JsonPrimitive(root.path)}$more}""").jsonObject

    private fun of(id: String) = jobs!!.list().first { it.text("id") == id }
    private fun JsonObject.text(k: String) = this[k]?.jsonPrimitive?.content
    private fun until(what: String, ms: Long = 8000, test: () -> Boolean) { val end = System.nanoTime() + ms * 1_000_000; while (!test()) { if (System.nanoTime() > end) throw AssertionError("$what: ${jobs!!.list().map { j -> listOf("id", "stage", "pause", "error", "place", "tried", "done", "total").associateWith { j[it] } }} asked ${asked.takeLast(12)}"); Thread.sleep(3) } }
    private fun ready(id: String) = until("$id is ready") { of(id).text("stage") == "ready" }
    private fun ended(id: String, error: String) = until("$id ends with $error") { of(id).text("error") == error }
    private fun fault(k: FaultKind, after: Int? = null): () -> Unit = { throw Fault(k, k.wire, retryAfter = after) }
    private fun once(run: () -> Unit): () -> Unit { val n = AtomicInteger(); return { if (n.getAndIncrement() == 0) run() } }
    private fun cbz(id: String) = File(of(id).text("file")!!)
    private fun names(f: File) = ZipFile(f).use { z -> z.entries().asSequence().map { it.name }.toList() }
    private fun read(f: File, name: String) = ZipFile(f).use { z -> z.getInputStream(z.getEntry(name)).readBytes() }

    @Test fun `a chapter becomes one file with every page in order and what it is`() {
        val q = open(); q.add(listOf(job("j1", release("r1", "10|/a:12"))), null, options())
        ready("j1")
        val f = cbz("j1"); assertEquals(File(root, "Manga/A Work/Ch. j1 [en] (1).cbz"), f)
        assertEquals(listOf("ComicInfo.xml") + (1..12).map { "%03d.png".format(it) }, names(f))
        assertTrue(read(f, "012.png").contentEquals(png(111, 150, "x11")))
        val info = read(f, "ComicInfo.xml").decodeToString()
        for (s in listOf("<Series>A &lt;Work&gt;</Series>", "<Number>12.2</Number>", "<Volume>3</Volume>", "<Translator>A &amp; B</Translator>", "<LanguageISO>en</LanguageISO>", "<Manga>YesAndRightToLeft</Manga>", "<Year>2023</Year>", "<PageCount>12</PageCount>")) assertTrue(s in info, "$s in $info")
        assertFalse("AgeRating" in info)
        with(of("j1")) { assertEquals("12", text("done")); assertEquals(f.length().toString(), text("bytes")); assertEquals("a", this["from"]!!.jsonObject.text("site")); assertEquals("Source 10", this["from"]!!.jsonObject.text("name")); assertEquals("c", text("cover")); assertNull(this["speed"]) }
        assertTrue(File(dir, "queue/pages").list().orEmpty().isEmpty())
        // The same is not fetched again: neither when it is asked for once more, nor when the queue has forgotten it.
        val n = asked.size; q.add(listOf(job("j1", release("r1", "10|/a:12"))), null, null); q.close()
        File(dir, "queue").deleteRecursively()
        open().add(listOf(job("j1", release("r1", "10|/a:12"))), null, options()); ready("j1"); assertEquals(n, asked.size)
        until("its end is said") { said.last().active == 0 }; assertFalse(File(dir, "queue/unfinished").exists())
        jobs!!.remove(listOf("j1")); assertFalse(f.exists()); assertFalse(f.parentFile.exists()); assertTrue(jobs!!.list().isEmpty())
    }

    @Test fun `taken away while it only waited, its end is said as well`() {
        val q = open(); room = 1000; q.add(listOf(job("j1", release("r1", "10|/a:3")), job("j2", release("r2", "20|/b:3"))), null, options())
        until("both wait") { said.lastOrNull()?.active == 2 && File(dir, "queue/unfinished").exists() }
        q.remove(listOf("j1")); until("one is left") { said.last().active == 1 }
        q.remove(listOf("j2")); until("nothing goes on") { said.last().active == 0 && !File(dir, "queue/unfinished").exists() }
    }

    @Test fun `one chapter of a site at a time and three of its pictures, in the order asked`() {
        val q = open(); q.pause(emptyList())
        q.add((1..4).map { job("j$it", release("r$it", "1$it|/c$it:9")) } + job("b1", release("rb", "20|/b:9")), listOf("j3", "j1", "j4", "j2"), options())
        listOf("j1", "j2", "j3", "j4", "b1").forEach(::ready)
        assertTrue(most["a"]!! <= 3 && most["a"]!! > 1, "$most")
        val lists = asked.filter { it.count { c -> c == '|' } == 1 && it.startsWith("1") }
        // (The first began before the order was told.)
        assertEquals(listOf("j3", "j1", "j4", "j2", "b1"), q.list().map { it.text("id") })
        assertEquals(4, lists.size)
        for (l in lists) { val from = asked.indexOf(l); val next = lists.getOrNull(lists.indexOf(l) + 1)?.let(asked::indexOf) ?: asked.size; assertTrue(asked.subList(from, next).filter { it.startsWith("1") }.all { it.startsWith(l) }) }
    }

    @Test fun `a page that will not come at one place is had at the next, and never a short chapter`() {
        // Source 10 has lost page 5 for good; 20 has another upload with other pictures; 30 the first upload again.
        bad["10|/a:9|5"] = fault(FaultKind.GONE); bad["20|/b:9"] = fault(FaultKind.LOCKED)
        val q = open(); q.add(listOf(job("j1", release("r1", "10|/a:9", "30|/a:9"), release("r2", "20|/b:9"))), null, options())
        ready("j1")
        with(of("j1")) { assertEquals("1", text("place")); assertEquals(listOf("pages"), this["tried"]!!.jsonArray.map { it.jsonObject.text("error") }) }
        // The other eight were the same upload's: only the first and the last were looked at again, and page 5 fetched.
        assertEquals(setOf("30|/a:9", "30|/a:9|0", "30|/a:9|8", "30|/a:9|5"), asked.filter { it.startsWith("30") }.toSet())
        // Nowhere whole: said so, with nothing written.
        bad["30|/z:9|5"] = fault(FaultKind.GONE); bad["10|/z:9|5"] = fault(FaultKind.GONE)
        q.add(listOf(job("j2", release("r3", "10|/z:9", "30|/z:9"))), null, null); ended("j2", "pages")
        assertNull(of("j2").text("file")); assertEquals(1, File(root, "Manga/A Work").list()!!.size)
        // Told to try again, it starts from the first place, with the pages it has.
        bad.clear(); val n = asked.size; q.resume(listOf("j2")); ready("j2"); assertTrue(asked.drop(n).count { it.count { c -> c == '|' } == 2 } <= 3)
    }

    @Test fun `pages of two uploads never meet in one file`() {
        bad["10|/a:6|4"] = fault(FaultKind.SOURCE_ERROR)
        val q = open()
        bad["20|/b:6"] = { look = "other" }
        q.add(listOf(job("j1", release("r1", "10|/a:6"), release("r2", "20|/b:6"))), null, options()); ready("j1")
        assertEquals(6, asked.count { it.startsWith("20|/b:6|") })
        (1..6).forEach { assertTrue(read(cbz("j1"), "%03d.png".format(it)).contentEquals(png(99 + it, 150, "other${it - 1}")), "page $it") }
        // And at another place of the «same» upload: pictures of another shape are not its.
        look = "x"; bad.clear(); bad["10|/c:6|4"] = fault(FaultKind.SOURCE_ERROR); bad["20|/d:6"] = { look = "new"; wide = 200 }
        q.add(listOf(job("j2", release("r3", "10|/c:6", "20|/d:6"))), null, null); ready("j2")
        (1..6).forEach { assertTrue(read(cbz("j2"), "%03d.png".format(it)).contentEquals(png(199 + it, 150, "new${it - 1}")), "page $it") }
    }

    @Test fun `it goes on where it stopped when the app is started again`() {
        val gate = java.util.concurrent.CountDownLatch(1)
        listOf(6, 7, 8).forEach { bad["10|/a:9|$it"] = { gate.await(); throw Fault(FaultKind.NETWORK, "over") } }
        val q = open(); q.add(listOf(job("j1", release("r1", "10|/a:9")), job("j2", release("r2", "10|/b:3"))), null, options())
        until("six are here") { of("j1").text("done") == "6" }; assertTrue(File(dir, "queue/unfinished").exists())
        // (Its threads are ended wherever they are, and what they say of it is not how the chapter is.)
        q.close(); until("they have ended") { Thread.getAllStackTraces().keys.none { it.name == "manga download" } }
        assertTrue(dir.walk().filter { it.extension == "json" }.none { "crashed" in it.readText() })
        gate.countDown(); bad.clear(); val n = asked.size
        open(); assertEquals(listOf("j1", "j2"), jobs!!.list().map { it.text("id") }); ready("j1"); ready("j2")
        assertEquals(setOf("10|/a:9", "10|/a:9|6", "10|/a:9|7", "10|/a:9|8"), asked.drop(n).filter { "/a:9" in it }.toSet())
        // A file its reader took away is not here any more; its folder gone too is a card that is out.
        jobs!!.close(); cbz("j1").delete(); open(); assertEquals(listOf("j2"), jobs!!.list().map { it.text("id") })
        jobs!!.close(); root.deleteRecursively(); open(); assertEquals(listOf("j2"), jobs!!.list().map { it.text("id") })
    }

    @Test fun `a site's pause is kept to, and its own page is waited for`() {
        bad["10|/a:5|2"] = once(fault(FaultKind.LIMITED, 1))
        val q = open(); q.add(listOf(job("j1", release("r1", "10|/a:5")), job("b", release("rb", "20|/b:3"))), null, options())
        until("it waits") { of("j1").text("pause") == "limit" }; ready("b"); assertNull(of("j1").text("error"))
        val before = asked.count { it.startsWith("10|/a:5|2") }; ready("j1"); assertEquals(before + 1, asked.count { it.startsWith("10|/a:5|2") })
        // A long one is not waited for when the chapter is elsewhere too.
        bad["10|/l:3"] = fault(FaultKind.LIMITED, 3600)
        q.add(listOf(job("j2", release("r2", "10|/l:3"), release("r2b", "20|/l:3"))), null, null); ready("j2"); assertEquals("1", of("j2").text("place"))
        bad["30|/p:3"] = fault(FaultKind.NEEDS_PAGE)
        q.add(listOf(job("j3", release("r3", "30|/p:3")), job("j4", release("r4", "20|/q:3"))), null, null); ended("j3", "needs-page"); ready("j4")
        bad.remove("30|/p:3"); q.passed("a"); assertEquals("needs-page", of("j3").text("error")); q.passed("c"); ready("j3")
    }

    @Test fun `no net, no Wi-Fi, no room, no folder`() {
        net = Ground.Net.METERED
        val q = open(); q.add(listOf(job("j1", release("r1", "10|/a:3"))), null, options(""","x":1""").let { JsonObject(it + ("wifiOnly" to Json.parseToJsonElement("true"))) })
        assertEquals("wifi", of("j1").text("pause")); assertTrue(asked.isEmpty())
        net = Ground.Net.NONE; q.look(); assertEquals("net", of("j1").text("pause"))
        net = Ground.Net.FREE; room = 1000; q.look(); assertEquals("space", of("j1").text("pause")); assertTrue(asked.isEmpty())
        room = 1L shl 40; q.look(); ready("j1")
        // The net goes while a page is fetched: nobody is blamed.
        bad["10|/b:3|1"] = once { net = Ground.Net.NONE; throw Fault(FaultKind.NETWORK, "gone") }
        q.add(listOf(job("j2", release("r2", "10|/b:3"))), null, null); until("it waits") { of("j2").text("pause") == "net" }
        net = Ground.Net.FREE; q.look(); ready("j2"); assertNull(of("j2")["tried"])
        // A folder that cannot be written stops the queue once, until another is chosen.
        val file = File(dir, "file").apply { writeText("x") }
        q.add(listOf(job("j3", release("r3", "10|/c:3")), job("j4", release("r4", "10|/d:3"))), null, JsonObject(options() + ("root" to kotlinx.serialization.json.JsonPrimitive(file.path)))); ended("j3", "folder")
        Thread.sleep(80); assertEquals("waiting", of("j4").text("stage")); until("nothing goes on") { said.last().active == 0 }
        q.add(emptyList(), null, options()); ready("j3"); ready("j4")
    }

    @Test fun `what comes from a source that is switched off waits and is not lost`() {
        gates["10|/a:5|3"] = java.util.concurrent.CountDownLatch(1)
        val q = open(); q.add(listOf(job("j1", release("r1", "10|/a:5")), job("j2", release("r2", "10|/b:3")), job("j3", release("r3", "20|/c:3"))), null, options())
        until("four are here") { of("j1").text("done") == "4" }; ready("j3")
        // Switched off in the middle of one: it stops there, nothing failed, and nobody is told that there is more to come.
        hidden = setOf(10); q.look(); until("both wait") { listOf("j1", "j2").all { of(it).text("stage") == "waiting" && of(it).text("pause") == "adult" } }
        val n = asked.size; q.resume(listOf("j1", "j2")); q.look(); Thread.sleep(80); assertEquals(n, asked.size)
        for (j in listOf("j1", "j2")) { assertNull(of(j)["error"]); assertNull(of(j)["tried"]) }; assertEquals("4", of("j1").text("done"))
        until("nothing goes on") { q.standing().active == 0 && !File(dir, "queue/unfinished").exists() }; assertEquals(0, said.sumOf { it.failed })
        // The same after a start, and when the engine only finds out by asking.
        q.close(); val p = open(); assertEquals("adult", of("j2").text("pause")); assertEquals(n, asked.size)
        hidden = emptySet(); bad["10|/b:3"] = once { hidden = setOf(10); throw Fault(FaultKind.GONE, "switched off") }; p.pause(listOf("j1")); p.look()
        until("found out") { of("j2").text("pause") == "adult" }; assertNull(of("j2")["error"])
        // Switched on again it goes on with the pages it has.
        gates.clear(); hidden = emptySet(); p.resume(listOf("j1")); p.look(); ready("j1"); ready("j2")
        assertEquals(1, asked.count { it == "10|/a:5|0" })
    }

    @Test fun `stopped, taken away, and told to whoever listens`() {
        gates["10|/a:5|3"] = java.util.concurrent.CountDownLatch(1)
        val q = open(); val from = q.watch(-1, 0)["seq"]!!.jsonPrimitive.content.toLong()
        q.add(listOf(job("j1", release("r1", "10|/a:5")), job("j2", release("r2", "10|/b:3"))), null, options())
        until("four are here") { of("j1").text("done") == "4" }
        q.pause(listOf("j1")); assertEquals("user", of("j1").text("pause")); ready("j2"); assertEquals("4", of("j1").text("done"))
        gates.clear(); q.resume(listOf("j1")); ready("j1")
        val seen = q.watch(from, 1000); assertEquals(setOf("j1", "j2"), seen["jobs"]!!.jsonArray.map { it.jsonObject.text("id") }.toSet())
        assertTrue(seen["jobs"]!!.jsonArray.all { it.jsonObject.keys.none { k -> k in setOf("release", "folder", "info") } })
        val now = seen["seq"]!!.jsonPrimitive.content.toLong()
        assertEquals(JsonArray(emptyList()), q.watch(now, 20)["jobs"])
        q.remove(listOf("j2")); assertEquals("j2", q.watch(now, 1000)["gone"]!!.jsonArray.single().jsonPrimitive.content)
        // An engine started anew counts from the beginning: everything is told.
        q.close(); assertEquals(1, open().watch(now + 500, 1000)["jobs"]!!.jsonArray.size)
    }

    @Test fun `a stranger's file is left where it is, and the reader goes first`() {
        File(root, "Manga/A Work").mkdirs(); val theirs = File(root, "Manga/A Work/Ch. j1 [en] (1).cbz")
        java.util.zip.ZipOutputStream(theirs.outputStream()).use { z -> z.putNextEntry(java.util.zip.ZipEntry("1.png")); z.write(1); z.closeEntry() }
        reader = Reader.NEAR
        open().add(listOf(job("j1", release("r1", "10|/a:8"))), null, options()); ready("j1")
        assertEquals("Ch. j1 [en] (1) (2).cbz", cbz("j1").name); assertEquals(listOf("1.png"), names(theirs)); assertEquals(1, most["a"])
        assertNotNull(names(cbz("j1")).firstOrNull { it == "008.png" })
        // Nor one that is no archive at all; and what its reader put in the place of ours is not deleted with the chapter.
        val odd = File(root, "Manga/A Work/odd.cbz").apply { writeText("Rar!") }
        jobs!!.add(listOf(job("j3", release("r3", "10|/d:2"), name = "odd.cbz")), null, null); ready("j3"); assertEquals("odd (2).cbz", cbz("j3").name); assertEquals("Rar!", odd.readText())
        val mine = cbz("j3").apply { writeText("another") }; val first = cbz("j1"); jobs!!.remove(listOf("j1", "j3")); assertFalse(first.exists()); assertEquals("another", mine.readText())
        // Names that would lead out of the folder are not written to at all.
        jobs!!.add(listOf(job("j2", release("r2", "10|/b:2"), name = "../x.cbz")), null, null); ended("j2", "folder"); assertFalse(File(root, "Manga/x.cbz").exists())
    }
}
