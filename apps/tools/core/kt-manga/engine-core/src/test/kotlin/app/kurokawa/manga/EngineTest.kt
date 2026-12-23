package app.kurokawa.manga

import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.ChapterNumbers
import app.kurokawa.manga.run.Engine
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class EngineTest {
    @TempDir lateinit var dir: File
    private lateinit var site: Site
    private lateinit var engine: Engine

    @BeforeEach fun up() { System.clearProperty("kt.stop"); site = Site(dir, callMs = 3000); engine = site.engine().also { it.sources() } }
    @AfterEach fun down() { System.setProperty("kt.stop", "1"); site.close() }

    private fun fault(run: () -> Unit) = assertThrows(Fault::class.java) { run() }

    @Test fun `what can be read, before and after a source was opened`() {
        val before = engine.sources().associateBy { it.id }
        assertEquals(setOf("1", "2", "3", "4", "50", "60"), before.keys)
        with(before.getValue("1")) { assertEquals("Shelf", name); assertEquals("en", lang); assertEquals("one", repo); assertEquals(106001, version); assertEquals("mixed", warning); assertTrue(supported); assertFalse(known); assertTrue(filters && prefs && latest) }
        with(before.getValue("50")) { assertFalse(supported); assertEquals("phone-only", why) }
        assertTrue(before.getValue("60").ownServer); assertFalse(before.getValue("50").ownServer)
        assertEquals(0, site.loaders.size)
        engine.popular(3, 1)
        val after = engine.sources().associateBy { it.id }
        with(after.getValue("3")) { assertTrue(known); assertFalse(filters || prefs || latest) }
        with(after.getValue("1")) { assertTrue(known && filters && prefs && latest) }
        // Known without opening it, the next time the app runs.
        assertTrue(site.engine().sources().first { it.id == "3" }.known)
    }

    @Test fun `lists, details, chapters and pages`() {
        val p = engine.popular(1, 1)
        assertEquals(listOf("Work A en", "Work B"), p.items.map { it.title }); assertTrue(p.more); assertEquals("/w/a", p.items[0].url)
        assertTrue(p.items[0].cover!!.startsWith("/i/c/1/")); assertNull(p.items[1].cover)
        assertFalse(engine.popular(2, 2).more); assertEquals("Work A ja", engine.popular(2, 1).items[0].title)
        assertEquals(1, engine.latest(1, 1).items.size)
        val d = engine.details(1, "/w/a")
        assertEquals("Work A", d.title); assertEquals("A. Writer", d.author); assertEquals(listOf("Action", "Drama"), d.genres); assertEquals(listOf("Tana"), d.altTitles); assertEquals("hiatus", d.status); assertEquals("About it.", d.description); assertEquals(p.items[0].cover, d.cover)
        val c = engine.chapters(1, "/w/a")
        assertEquals(listOf(3.0, 2.5, 1.0), c.map { it.number }); assertEquals(listOf(null, "1", null), c.map { it.volume }); assertEquals(listOf("locked", "open", "open"), c.map { it.access })
        assertEquals(1700000000000, c[0].at); assertNull(c[1].at); assertEquals("One, Two", c[0].scanlator); assertEquals("en", c[0].lang)
        assertEquals(listOf(0, 1), engine.pages(1, "/c/a2").map { it.index })
        assertEquals("Test/1.0", site.asked.last().headers["User-Agent"]); assertEquals("${site.base}/", site.asked.last().headers["Referer"])
    }

    @Test fun `what a source wrote to itself comes back, also after the app was started again`() {
        engine.details(1, "/w/a"); engine.chapters(1, "/w/a"); engine.pages(1, "/c/a2")
        assertEquals("key2", site.asked.last().url.queryParameter("note"))
        val again = site.engine()
        again.pages(1, "/c/a2"); assertEquals("key2", site.asked.last().url.queryParameter("note"))
        again.pages(1, "/c/a1"); assertEquals("none", site.asked.last().url.queryParameter("note"))
    }

    @Test fun `the older way of writing a source`() {
        val w = engine.popular(3, 1).items.single()
        assertEquals("/old/w/1?x=1", w.url); assertEquals("Old One", w.title)
        val d = engine.details(3, w.url)
        assertEquals("Old One", d.title); assertEquals(listOf("Action", "Drama"), d.genres); assertEquals("finished", d.status); assertEquals(w.cover, d.cover)
        val c = engine.chapters(3, w.url).single()
        assertEquals(7.5, c.number); assertEquals("Group", c.scanlator); assertEquals("The end", c.name)
        assertEquals(2, engine.pages(3, c.url).size)
        assertEquals(FaultKind.UNSUPPORTED, fault { engine.latest(3, 1) }.kind)
        assertTrue(engine.prefs(3).isEmpty() && engine.filters(3).isEmpty())
    }

    @Test fun `filters go out and come back`() {
        val f = engine.filters(1)
        assertEquals(listOf("header", "select", "text", "check", "sort", "separator", "group"), f.map { it.jsonObject.getValue("kind").jsonPrimitive.content })
        assertEquals("""{"kind":"select","name":"Order","values":["Name","Date"],"state":1}""", f[1].toString())
        assertEquals("""{"kind":"sort","name":"Sort","values":["A","B"],"state":{"index":0,"ascending":false}}""", f[4].toString())
        assertEquals("""[{"kind":"tri","name":"Action","state":0},{"kind":"tri","name":"Drama","state":0}]""", f[6].jsonObject.getValue("fields").toString())
        fun said(chosen: String?) = engine.search(1, "q", 1, chosen?.let { WIRE.parseToJsonElement(it).jsonArray }).items.single().title.substringAfter('|')
        assertEquals("0;1;;false;Selection(index=0, ascending=false);0;0,0", said(null)); assertEquals(said(null), said(f.toString()))
        val chosen = f.toString().replace("\"state\":1", "\"state\":0").replace("\"name\":\"Writer\",\"state\":\"\"", "\"name\":\"Writer\",\"state\":\"me\"").replace("\"state\":false", "\"state\":true")
            .replace("{\"index\":0,\"ascending\":false}", "{\"index\":1,\"ascending\":true}").replace("\"name\":\"Drama\",\"state\":0", "\"name\":\"Drama\",\"state\":2")
        assertEquals("0;0;me;true;Selection(index=1, ascending=true);0;0,2", said(chosen))
        // Wrong values and another source's fields change nothing.
        assertEquals(said(null), said(f.toString().replace("\"state\":1", "\"state\":9").replace("\"Writer\"", "\"Else\"")))
        assertEquals(said(null), said("[5,null,{}]"))
    }

    @Test fun `settings`() {
        val p = engine.prefs(1).associateBy { it.key }
        assertEquals(setOf("quality", "adult", "address", "langs"), p.keys)
        with(p.getValue("quality")) { assertEquals("list", kind); assertEquals("Now: High", summary); assertEquals(listOf("high" to "High", "low" to "Low"), values!!.map { it.value to it.label }); assertEquals(JsonPrimitive("high"), value) }
        assertEquals("switch" to "Hidden", p.getValue("adult").let { it.kind to it.summary }); assertEquals(JsonPrimitive("https://one.example"), p.getValue("address").value); assertEquals("""["en"]""", p.getValue("langs").value.toString())
        engine.popular(1, 1); assertEquals("high", site.asked.last().headers["X-Quality"])
        engine.setPref(1, "quality", JsonPrimitive("low")); engine.setPref(1, "adult", JsonPrimitive(true)); engine.setPref(1, "langs", JsonArray(listOf(JsonPrimitive("ar"))))
        // A source reads its settings when it is made: it is made again.
        engine.popular(1, 1); assertEquals("low", site.asked.last().headers["X-Quality"])
        engine.popular(2, 1); assertEquals("high", site.asked.last().headers["X-Quality"])
        for ((k, v) in listOf("quality" to JsonPrimitive("best"), "address" to JsonPrimitive("ftp://x"), "langs" to JsonPrimitive("en"), "hidden" to JsonPrimitive("x"), "none" to JsonPrimitive("x"))) assertEquals(FaultKind.SOURCE_ERROR, fault { engine.setPref(1, k, v) }.kind, k)
        val again = site.engine().prefs(1).associateBy { it.key }
        assertEquals(listOf("\"low\"", "true", "\"https://one.example\"", "[\"ar\"]"), listOf("quality", "adult", "address", "langs").map { again.getValue(it).value.toString() }); assertEquals("Shown", again.getValue("adult").summary)
    }

    @Test fun `a site that shows its check is shown to the reader`() {
        site.other["/api/popular"] = site::check
        val f = fault { engine.popular(1, 1) }
        assertEquals(FaultKind.NEEDS_PAGE, f.kind); assertEquals("${site.base}/api/popular?page=1&lang=en", f.url); assertEquals("Test/1.0", f.ua)
        assertEquals(1, site.asked.count { it.url.encodedPath == "/api/popular" }) // Asked once: nothing is tried on it.
        assertEquals(FaultKind.NEEDS_PAGE, fault { engine.search(4, "swallow", 1, null) }.kind)
        site.other["/api/popular"] = { MockResponse.Builder().code(403).addHeader("Server", "ddos-guard").build() }
        assertEquals(FaultKind.NEEDS_PAGE, fault { engine.popular(1, 1) }.kind)
        // An ordinary refusal is not a check.
        site.other["/api/popular"] = { MockResponse(code = 403) }
        assertEquals(FaultKind.SOURCE_ERROR, fault { engine.popular(1, 1) }.kind)
        // The reader passed it: the window's cookies go along from now on.
        site.other["/api/popular"] = { r -> if (r.headers["Cookie"].orEmpty().contains("pass=yes")) MockResponse(body = """{"list":[],"more":false}""") else site.check(r) }
        engine.cookies(site.base, listOf("pass=yes; Path=/; Max-Age=600"))
        assertEquals(0, engine.popular(1, 1).items.size)
        assertEquals(0, site.engine().popular(1, 1).items.size)
    }

    @Test fun `what went wrong, in words the page knows`() {
        fun answer(code: Int, vararg h: Pair<String, String>) { site.other["/api/latest"] = { MockResponse.Builder().code(code).apply { h.forEach { addHeader(it.first, it.second) } }.build() } }
        fun kind(code: Int, vararg h: Pair<String, String>): FaultKind { answer(code, *h); return fault { engine.latest(1, 1) }.kind }
        assertEquals(FaultKind.GONE, kind(404)); assertEquals(FaultKind.LOCKED, kind(401)); assertEquals(FaultKind.NETWORK, kind(500)); assertEquals(FaultKind.LIMITED, kind(429))
        answer(429, "Retry-After" to "12"); assertEquals(12, fault { engine.latest(1, 1) }.retryAfter)
        site.other["/api/latest"] = { MockResponse(body = "<html>") }; assertEquals(FaultKind.SOURCE_ERROR, fault { engine.latest(1, 1) }.kind)
        assertEquals("Log in on the site to read this", fault { engine.search(4, "said", 1, null) }.also { assertEquals(FaultKind.SOURCE_ERROR, it.kind) }.message)
        assertEquals(FaultKind.SOURCE_ERROR, fault { engine.search(4, "null", 1, null) }.kind)
        assertEquals(FaultKind.CRASHED, fault { engine.search(4, "deep", 1, null) }.kind)
        assertEquals(FaultKind.UNSUPPORTED, fault { engine.search(4, "missing", 1, null) }.kind)
        assertEquals(FaultKind.UNSUPPORTED, fault { engine.popular(50, 1) }.kind)
        assertEquals(FaultKind.GONE, fault { engine.popular(999, 1) }.kind)
    }

    @Test fun `a source that hangs stops nobody else`() {
        val stuck = listOf("wait", "sleep", "loop", "sleep", "loop").map { q -> var f: Fault? = null; thread { f = fault { engine.search(4, q, 1, null) } } to { f } }
        Thread.sleep(300)
        val t = System.nanoTime(); engine.popular(1, 1); assertTrue(System.nanoTime() - t < 2_000_000_000)
        stuck.forEach { (th, f) -> th.join(8000); assertEquals(FaultKind.NETWORK, f()?.kind) }
    }

    @Test fun `a question nobody waits for any more is dropped`() {
        val asked = Asked()
        thread { Thread.sleep(300); asked.giveUp() }
        val t = System.nanoTime(); fault { engine.search(4, "wait", 1, null, asked) }
        assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t) < 2000)
        fault { engine.popular(1, 1, asked) }
    }

    @Test fun `a new version is used once nobody uses the old one, one that passes checks never`() {
        engine.popular(1, 1); assertEquals(1, site.loaders.size)
        engine.popular(2, 1); assertEquals(1, site.loaders.size)
        site.publish(106002); engine.repos(refresh = true)
        engine.popular(1, 1); assertEquals(2, site.loaders.size); assertEquals(106002, engine.sources().first { it.id == "1" }.version)
        site.publish(106003, mapOf("one/example/shelf/Solver.class" to "https://challenges.cloudflare.com/turnstile/v0/api.js".toByteArray())); engine.repos(refresh = true)
        assertEquals(FaultKind.OWN_SOLVER, fault { engine.popular(1, 1) }.kind)
        engine.sources().first { it.id == "1" }.let { assertFalse(it.supported); assertEquals("own-solver", it.why) }
        assertEquals(2, site.loaders.size)
    }

    @Test fun `the site's own page`() {
        assertEquals("${site.base}/read/w/a", engine.site(1, "/w/a").url); assertEquals("https://one.example/x", engine.site(1, "https://one.example/x").url); assertEquals(site.base, engine.site(1, "").url)
        engine.chapters(1, "/w/a"); assertEquals("${site.base}/read/c/a1", engine.site(1, "/c/a1").url)
        engine.options("Window/2.0", null); assertEquals("Window/2.0", engine.site(1, "").ua)
    }

    @Test fun `numbers of chapters`() {
        fun numbers(title: String, vararg names: String) = ChapterNumbers.parseChapterNumbers(title, names.map { ChapterNumbers.Named(it, "nan", null) }).map { it.chapter }
        assertEquals(listOf("12", "11.5", "10"), numbers("Level 99", "Level 99 Ch. 12", "Level 99 Ch.11.5: Two", "Chapter 10"))
        assertEquals(listOf("4", "3", "2"), numbers("X", "Ch. 4", "The missing one", "Ch. 2"))
        assertEquals(listOf("7"), ChapterNumbers.parseChapterNumbers("X", listOf(ChapterNumbers.Named("Ch. 9", "7", null))).map { it.chapter })
        assertEquals(listOf(null), numbers("X", "Announcement"))
    }
}
