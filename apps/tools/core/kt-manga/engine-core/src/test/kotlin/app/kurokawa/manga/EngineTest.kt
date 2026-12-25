package app.kurokawa.manga

import android.app.Application
import android.content.Context
import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.Engine
import app.kurokawa.manga.run.Memory
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.source.model.SChapter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.protobuf.ProtoBuf
import mockwebserver3.MockResponse
import nl.adaptivity.xmlutil.serialization.XML
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import uy.kohesive.injekt.Injekt
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class EngineTest {
    @TempDir lateinit var dir: File
    private lateinit var site: Site
    private lateinit var engine: Engine

    @BeforeEach fun up() { System.clearProperty("kt.stop"); site = Site(dir); engine = site.engine().also { it.sources() } }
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
        with(after.getValue("3")) { assertFalse(known || prefs || latest); assertTrue(filters) }
        with(after.getValue("1")) { assertTrue(filters && prefs && latest) }
        engine.filters(3); with(engine.sources().first { it.id == "3" }) { assertTrue(known); assertFalse(filters) }
        // Known without opening it, the next time the app runs.
        assertTrue(site.engine().sources().first { it.id == "3" }.known)
    }

    @Test fun `lists, details, chapters and pages`() {
        val p = engine.popular(1, 1)
        assertEquals(listOf("Work A en", "Work B"), p.items.map { it.title }); assertTrue(p.more); assertEquals("/w/a", p.items[0].url)
        assertTrue(p.items[0].cover!!.startsWith("/i/c/")); assertNull(p.items[1].cover)
        assertFalse(engine.popular(2, 2).more); assertEquals("Work A ja", engine.popular(2, 1).items[0].title)
        assertEquals(1, engine.latest(1, 1).items.size)
        val d = engine.details(1, "/w/a")
        assertEquals("Work A", d.title); assertEquals("A. Writer", d.author); assertEquals(listOf("Action", "Drama"), d.genres); assertEquals(listOf("Tana"), d.altTitles); assertEquals("hiatus", d.status); assertEquals("About it.", d.description); assertEquals(p.items[0].cover, d.cover)
        // (What a few sources say in fields of their own; a catalogue the app has no name for, and an empty number, are left out.)
        assertEquals("everyone", d.rating); assertEquals("ja", d.origin); assertEquals(mapOf("al" to "11", "mal" to "22"), d.ids); assertEquals("rtl", d.reading)
        assertNull(p.items[0].rating); assertNull(p.items[0].ids); assertNull(engine.details(3, engine.popular(3, 1).items.single().url).rating)
        val c = engine.chapters(1, "/w/a")
        assertTrue(c.all { it.number == null && it.volume == null }); assertEquals(listOf(null, "{\"note\":\"key2\"}", null), c.map { it.note }); assertEquals(listOf("locked", "open", "open"), c.map { it.access })
        assertEquals(1700000000000, c[0].at); assertNull(c[1].at); assertEquals("One, Two", c[0].scanlator); assertEquals("en", c[0].lang)
        assertEquals(listOf(0, 1), engine.pages(1, "/c/a2").map { it.index })
        assertEquals("Test/1.0", site.asked.last().headers["User-Agent"]); assertEquals("${site.base}/", site.asked.last().headers["Referer"])
    }

    @Test fun `what a source wrote to itself comes back, also after the app was started again`() {
        engine.details(1, "/w/a"); engine.chapters(1, "/w/a"); engine.pages(1, "/c/a2")
        assertEquals("key2", site.asked.last().url.queryParameter("note"))
        val again = site.engine(now = { System.currentTimeMillis() + 2 * 3_600_000 }) // (the page list kept for an hour is over)
        val n = site.asked.size; again.pages(1, "/c/a2"); assertTrue(site.asked.size > n); assertEquals("key2", site.asked.last().url.queryParameter("note"))
        again.pages(1, "/c/a1"); assertEquals("none", site.asked.last().url.queryParameter("note"))
    }

    /** Two works whose chapters have the same addresses and are told apart by their notes only. */
    private fun alike(list: MutableList<Int> = mutableListOf(1, 2)) {
        for (w in listOf("x", "y")) site.other["/api/w/$w/chapters"] = { MockResponse(body = list.joinToString(",", "[", "]") { """{"slug":"chapter-$it","name":"Chapter $it","note":"$w$it"}""" }) }
        for (n in 1..3) site.other["/api/c/chapter-$n/pages"] = { MockResponse(body = """["/img/1.png"]""") }
    }
    private fun askedWith() = site.asked.last { it.url.encodedPath.endsWith("/pages") }.url.queryParameter("note")

    @Test fun `chapters called alike in two works - each opens its own, whichever list was read last`() {
        val list = mutableListOf(1, 2); alike(list); val x = engine.chapters(1, "/w/x"); engine.chapters(1, "/w/y"); assertEquals("/c/chapter-1", x[0].url)
        engine.pages(1, "/c/chapter-1", of = "/w/x"); assertEquals("x1", askedWith()); engine.pages(1, "/c/chapter-1", of = "/w/y"); assertEquals("y1", askedWith())
        val lists = { site.asked.count { it.url.encodedPath.endsWith("/chapters") } }; assertEquals(2, lists())
        // Started again, both are known as well; a chapter from the time before the page said its work goes by its note.
        val again = site.engine(); again.pages(1, "/c/chapter-2", of = "/w/x"); assertEquals("x2", askedWith()); again.pages(1, "/c/chapter-2", of = "/w/y"); assertEquals("y2", askedWith())
        again.pages(1, "/c/chapter-1", note = x[0].note); assertEquals("x1", askedWith()); assertEquals(FaultKind.GONE, fault { again.pages(1, "/c/chapter-1") }.kind); assertEquals(2, lists())
        // Nothing is kept of the one that is meant: its note is enough, or its list is read. One its work has no more is not the other's.
        fun bare() = site.engine().also { File(dir, "files/manga/notes").deleteRecursively(); File(dir, "cache/chapter_cache").deleteRecursively(); it.chapters(1, "/w/y") }
        bare().pages(1, "/c/chapter-1", note = x[0].note, of = "/w/x"); assertEquals("x1", askedWith()); val n = lists(); bare().pages(1, "/c/chapter-1", of = "/w/x"); assertEquals("x1", askedWith()); assertEquals(n + 2, lists())
        list += 3; val e = bare(); list -= 3; val before = site.asked.count { it.url.encodedPath.endsWith("/pages") }; assertEquals(FaultKind.GONE, fault { e.pages(1, "/c/chapter-3", of = "/w/x") }.kind); assertEquals(before, site.asked.count { it.url.encodedPath.endsWith("/pages") })
        assertEquals("${site.base}/read/c/chapter-1", engine.site(1, "/c/chapter-1").url)
    }

    @Test fun `chapters called alike in two works - the download is of the work it was asked for`() {
        alike(); engine.chapters(1, "/w/x"); engine.chapters(1, "/w/y")
        fun job(id: String, more: String) = Json.parseToJsonElement("""{"id":"$id","workKey":"$id","workTitle":"$id","chapterKey":"1","folder":"$id","name":"Ch. 1.cbz","place":0,"next":[],"release":{"id":"$id","lang":"en","places":[{"sourceId":"1","url":"/c/chapter-1"$more}]},"work":{}}""").jsonObject
        // By its work alone (its note was too long for the page), and one queued before the page said the work.
        for ((id, more) in listOf("x" to ",\"of\":\"/w/x\"", "old" to ",\"note\":\"{\\\"note\\\":\\\"x1\\\"}\"")) {
            site.asked.clear(); engine.jobs.add(listOf(job(id, more)), null, Json.parseToJsonElement("""{"root":"${File(dir, "books").path.replace('\\', '/')}"}""").jsonObject)
            fun stage() = engine.jobs.list().first { it["id"]?.jsonPrimitive?.content == id }["stage"]?.jsonPrimitive?.content
            for (i in 0 until 400) { if (stage() == "ready") break; Thread.sleep(50) }; assertEquals("ready", stage(), id); assertEquals("x1", askedWith(), id)
        }
    }

    @Test fun `what a source writes to itself about a work is as new as its last answer, also after a list of chapters`() {
        site.also("one.example.turning", "one.example.shelf.Turning", listOf(Src(7, "Turning", "en", site.base))); engine.repos(refresh = true)
        fun Engine.said(title: String? = null) = chapters(7, "/w/t", title = title).single().name
        // (The page knows what the work is called, an engine that was started since does not.)
        assertEquals("Work T after 0", engine.said("Work T")); assertEquals("Work T after 1", engine.said()); assertEquals("Work T after 2", site.engine().said())
    }

    @Test fun `a chapter called alike in two works does not make those of a third a riddle`() {
        alike(); engine.chapters(1, "/w/x"); engine.chapters(1, "/w/y"); engine.chapters(1, "/w/a")
        engine.pages(1, "/c/a2"); assertEquals("key2", askedWith()); site.engine().also { File(dir, "cache/chapter_cache").deleteRecursively() }.pages(1, "/c/a2"); assertEquals("key2", askedWith())
        assertEquals(FaultKind.GONE, fault { site.engine().pages(1, "/c/chapter-1") }.kind)
    }

    @Test fun `the notes of a whole library stay, and are read one work at a time`() {
        val at = File(dir, "lib"); fun memo(s: String) = JsonObject(mapOf("k" to JsonPrimitive(s)))
        fun list(w: Int) = (1..20).map { n -> SChapter.create().apply { url = "/w$w/c$n"; name = "Chapter $n"; number = "$n"; volume = "2"; scanlators = listOf("One", "Two"); date_upload = 5; language = "en"; memo = memo("$w/$n") } }
        // One round over seven hundred works of one source.
        Memory(at).let { m -> for (w in 0 until 700) { m.work(9, "/w$w"); m.keep(9, "/w$w", list(w)) } }
        val m = Memory(at); for (w in listOf(0, 350, 699)) with(m.chapter(9, "/w$w/c3")!!) { assertEquals("Chapter 3|3|2|One, Two|5|en|$w/3", listOf(name, number, volume, scanlators.joinToString(), date_upload, language, memo["k"]!!.jsonPrimitive.content).joinToString("|")) }
        // Far too many: the ones untouched for longest go, at the next start.
        val dir = File(at, "9"); for (i in 0 until 1200) File(dir, "old$i.json").apply { writeText("{}"); setLastModified(1000L + i) }
        Memory(at).let { it.keep(9, "/w1", list(1)); it.keep(9, "/w2", list(2)) }; assertEquals(1000, dir.list()!!.size); assertTrue(Memory(at).chapter(9, "/w0/c1") != null)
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

    @Test fun `the level of MangaDex's own setting goes with the switch for adults, and comes back`() {
        site.also("one.example.mangadex", "one.example.shelf.Leveled", listOf(Src(5, "Dex", "en", site.base))); engine.repos(refresh = true)
        fun level(): String? { engine.popular(5, 1); return site.asked.last().headers["X-Level"] }
        fun shown() = engine.prefs(5).single()
        assertEquals("suggestive", level()); with(shown()) { assertEquals(listOf("safe", "suggestive"), values!!.map { it.value }); assertEquals(JsonPrimitive("suggestive"), value) }
        engine.options(null, true); assertEquals("erotica", level()); assertEquals(4, shown().values!!.size)
        engine.setPref(5, "contentRatingLevel_en", JsonPrimitive("pornographic")); assertEquals("pornographic", level())
        engine.options(null, false); assertEquals("suggestive", level())
        // Off and on over a restart: the reader's own choice is still known.
        with(site.engine()) { popular(5, 1); options(null, true); popular(5, 1) }; assertEquals("pornographic", site.asked.last().headers["X-Level"])
        engine = site.engine(); assertEquals("suggestive", level())
        engine.setPref(5, "contentRatingLevel_en", JsonPrimitive("pornographic")); assertEquals("suggestive", level())
        engine.setPref(5, "contentRatingLevel_en", JsonPrimitive("safe")); assertEquals("safe", level()); engine.options(null, true); assertEquals("safe", level())
    }

    @Test fun `with works for adults switched off nothing of an extension that is for them is fetched, run or asked`() {
        site.publish(warning = 3); val engine = site.engine().apply { repos(refresh = true) }
        assertEquals(listOf("adult"), engine.sources().filter { it.pkg == "one.example.shelf" }.map { it.warning }.distinct())
        val before = site.asked.size
        val asks = mapOf<String, () -> Unit>(
            "popular" to { engine.popular(1, 1) }, "latest" to { engine.latest(1, 1) }, "search" to { engine.search(1, "q", 1, null) }, "filters" to { engine.filters(1) }, "details" to { engine.details(1, "/w/a") },
            "chapters" to { engine.chapters(1, "/w/a") }, "pages" to { engine.pages(1, "/c/a2") }, "prefs" to { engine.prefs(1) }, "setPref" to { engine.setPref(1, "quality", JsonPrimitive("low")) }, "site" to { engine.site(1, "/w/a") },
        )
        fun none() { for ((what, ask) in asks) with(fault(ask)) { assertEquals(FaultKind.GONE, kind, what); assertEquals("package", about, what) }; with(engine.ahead(listOf(1, 2, 3, 4))) { assertEquals(0, ready + left + failed) } }
        none(); assertEquals(before, site.asked.size); assertEquals(0, site.loaders.size)
        // Switched on it is one like any other, and switched off again it is put away.
        engine.options(null, true); for ((_, ask) in asks) ask(); assertEquals(1, engine.ahead(listOf(1)).ready); assertTrue(site.loaders.size > 0 && site.asked.size > before)
        engine.options(null, false); assertEquals(site.loaders.toSet(), site.putAway.toSet())
        val then = site.asked.size; none(); assertEquals(then, site.asked.size); assertEquals(site.loaders.size, site.putAway.size)
        // A chapter that was to be downloaded from it is not failed by that: it waits, and comes when it is switched on again.
        val job = Json.parseToJsonElement("""{"id":"d","workKey":"w","workTitle":"A","chapterKey":"1","folder":"A","name":"Ch. 1.cbz","place":0,"next":[],"release":{"id":"r","lang":"en","places":[{"sourceId":"1","url":"/c/a2"}]},"work":{"adult":true}}""").jsonObject
        fun word(k: String) = engine.jobs.list().single()[k]?.jsonPrimitive?.content
        engine.jobs.add(listOf(job), null, Json.parseToJsonElement("""{"root":"${File(dir, "books").path.replace('\\', '/')}"}""").jsonObject)
        assertEquals("adult", word("pause")); assertNull(word("error")); assertEquals(then, site.asked.size)
        engine.options(null, true); for (i in 0 until 400) { if (word("stage") == "ready") break; Thread.sleep(50) }; assertEquals("ready", word("stage"))
        // As it is when the app starts and has not said anything yet.
        assertEquals(FaultKind.GONE, fault { site.engine().popular(1, 1) }.kind)
    }

    @Test fun `a site that shows its check is shown to the reader`() {
        site.other["/api/popular"] = site::check
        val f = fault { engine.popular(1, 1) }
        assertEquals(FaultKind.NEEDS_PAGE, f.kind); assertEquals("${site.base}/api/popular?page=1&lang=en", f.url); assertEquals("Test/1.0", f.ua)
        assertEquals(1, site.asked.count { it.url.encodedPath == "/api/popular" }) // Asked once: nothing is tried on it.
        assertEquals(FaultKind.NEEDS_PAGE, fault { engine.search(4, "swallow", 1, null) }.kind)
        site.other["/api/popular"] = { MockResponse.Builder().code(403).addHeader("Server", "ddos-guard").addHeader("Set-Cookie", "__ddgmark_=1").build() }
        assertEquals(FaultKind.NEEDS_PAGE, fault { engine.popular(1, 1) }.kind)
        // An ordinary refusal is not a check, whoever's machines it comes from.
        for (r in listOf(MockResponse(code = 403), MockResponse.Builder().code(403).addHeader("Server", "ddos-guard").build())) { site.other["/api/popular"] = { r }; with(fault { engine.popular(1, 1) }) { assertEquals(FaultKind.SOURCE_ERROR, kind); assertEquals("refused", why) } }
        // The reader passed it: the window's cookies go along from now on.
        site.other["/api/popular"] = { r -> if (r.headers["Cookie"].orEmpty().contains("pass=yes")) MockResponse(body = """{"list":[],"more":false}""") else site.check(r) }
        engine.cookies(site.base, listOf("pass=yes; Path=/; Max-Age=600"))
        assertEquals(0, engine.popular(1, 1).items.size)
        assertEquals(0, site.engine().popular(1, 1).items.size)
    }

    private fun page(status: Int, html: String, vararg h: Pair<String, String>) = MockResponse.Builder().code(status).addHeader("Content-Type", "text/html; charset=utf-8").apply { h.forEach { addHeader(it.first, it.second) } }.body("<!DOCTYPE html><html><head></head><body>$html</body></html>").build()
    private val work = "<script id=\"anubis_challenge\" type=\"application/json\">{}</script>"

    @Test fun `every kind of check is told apart, and what it asks for`() {
        fun met(r: MockResponse) = site.run { other["/api/popular"] = { r }; fault { engine.popular(1, 1) }.also { assertEquals(FaultKind.NEEDS_PAGE, it.kind) }.check!!.let { "${it.kind} ${it.who} ${it.asks}" } }
        assertEquals("anubis self work", met(page(200, work)))
        // With «come back in ten minutes» on it all the same: it is the check that is told, and nobody rests.
        assertEquals("own-pow self work", met(page(503, "<script src=\"/challenge.js\"></script><p>verifying... please wait</p><script>x={\"difficultyBits\":16}</script>", "Retry-After" to "600")))
        assertEquals("hcaptcha person pictures", met(page(403, "<div class=\"h-captcha\"></div>")))
        assertEquals("aws-pictures person pictures", met(page(405, "", "x-amzn-waf-action" to "captcha")))
        assertEquals("qrator self browser", met(page(401, "", "Server" to "QRATOR")))
        // An ordinary page with such a thing in its comment form is read as ever, to the end.
        val shelf = "<p>${"word ".repeat(400)}</p><div class=\"h-captcha\"></div>" + (1..3000).joinToString("") { "<a class=\"work\" href=\"/old/w/$it\">One</a>" }
        site.other["/old/list"] = { page(200, shelf) }
        assertEquals(3000, engine.popular(3, 1).items.size)
    }

    @Test fun `a check that looks like any other page is passed when the site says so`() {
        site.other["/api/popular"] = { r -> if (r.headers["Cookie"].orEmpty().contains("cap=ok")) MockResponse(body = """{"list":[],"more":false}""") else page(200, work, "Cache-Control" to "max-age=600") }
        val f = fault { engine.popular(1, 1) }
        with(engine.site(1, f.url!!)) { assertTrue(waits); assertFalse(sure); assertEquals(listOf("techaro.lol-anubis-auth"), passes); assertEquals("work", check!!.asks) }
        // The window went on to a page, and it was the check again; then the reader is through.
        engine.cookies(f.url!!, listOf("other=1; Path=/"), false); assertFalse(engine.again(f.url!!).open); assertEquals(1, engine.waiting().size)
        engine.cookies(f.url!!, listOf("cap=ok; Path=/"), false); assertTrue(engine.again(f.url!!).open); assertTrue(engine.waiting().isEmpty())
        // The page of the check is not what is kept for the next time.
        assertEquals(0, engine.popular(1, 1).items.size)
        // One that came as a refusal needs no such question.
        site.other["/api/popular"] = site::check; val g = fault { engine.popular(1, 1) }
        with(engine.site(1, g.url!!)) { assertTrue(sure); assertEquals(listOf("cf_clearance"), passes); assertEquals("tap", check!!.asks) }
    }

    @Test fun `where there is nothing to pass, no page is offered`() {
        fun stopped() = engine.stopped().joinToString { "${it.why} ${it.sourceIds}" }
        fun say(r: MockResponse) { site.other["/api/popular"] = { r } }
        say(page(403, "<p>Not available in your country</p>")); with(fault { engine.popular(1, 1) }) { assertEquals(FaultKind.SOURCE_ERROR, kind); assertEquals("country", why) }
        fault { engine.popular(2, 1) }; assertEquals("country [1, 2]", stopped()); assertTrue(engine.waiting().isEmpty())
        // Swallowed by the source: «nothing there» would be a lie.
        say(page(403, "<title>Attention Required! | Cloudflare</title>")); assertEquals("refused", fault { engine.search(4, "nothing", 1, null) }.why); assertEquals("refused [4]", stopped())
        say(page(401, "")); assertEquals(FaultKind.LOCKED, fault { engine.popular(1, 1) }.kind); assertEquals("locked [1]", stopped())
        // Been to its page (to sign in): it says so only if it refuses again.
        engine.passed(site.base); assertEquals("", stopped()); fault { engine.popular(1, 1) }; assertEquals("locked [1]", stopped())
        site.other.remove("/api/popular"); engine.popular(1, 1); assertEquals("", stopped())
        say(MockResponse.Builder().code(429).addHeader("Retry-After", "600").build()); assertEquals(FaultKind.LIMITED, fault { engine.popular(1, 1) }.kind); assertEquals("limited [1]", stopped())
        assertTrue(engine.stopped().single().until!! - System.currentTimeMillis() in 500_000..600_000)
    }

    @Test fun `what went wrong, in words the page knows`() {
        fun answer(code: Int, vararg h: Pair<String, String>) { site.other["/api/latest"] = { MockResponse.Builder().code(code).apply { h.forEach { addHeader(it.first, it.second) } }.build() } }
        // Hours between them: a pause that was asked for is over by then.
        var time = System.currentTimeMillis(); val engine = site.engine(now = { time })
        fun kind(code: Int, vararg h: Pair<String, String>): FaultKind { answer(code, *h); return fault { engine.latest(1, 1) }.also { time += 2 * 3600_000 }.kind }
        assertEquals(FaultKind.GONE, kind(404)); assertEquals(FaultKind.LOCKED, kind(401)); assertEquals(FaultKind.NETWORK, kind(500)); assertEquals(FaultKind.LIMITED, kind(429))
        site.other["/api/latest"] = { MockResponse(body = "<html>") }; assertEquals(FaultKind.SOURCE_ERROR, fault { engine.latest(1, 1) }.kind)
        assertEquals("Log in on the site to read this", fault { engine.search(4, "said", 1, null) }.also { assertEquals(FaultKind.SOURCE_ERROR, it.kind) }.message)
        assertEquals(FaultKind.SOURCE_ERROR, fault { engine.search(4, "null", 1, null) }.kind)
        assertEquals(FaultKind.CRASHED, fault { engine.search(4, "deep", 1, null) }.kind)
        assertEquals(FaultKind.UNSUPPORTED, fault { engine.search(4, "missing", 1, null) }.kind)
        assertEquals(FaultKind.UNSUPPORTED, fault { engine.popular(50, 1) }.kind)
        assertEquals(FaultKind.GONE, fault { engine.popular(999, 1) }.kind)
        answer(429, "Retry-After" to "12"); assertEquals(12, fault { engine.latest(1, 1) }.retryAfter); time += 13_000
        // Whose trouble it is, and at which question.
        fun of(run: () -> Unit) = fault(run).let { it.about to it.ask }
        answer(500); assertEquals("site" to "list", of { engine.latest(1, 1) }); assertEquals("site" to "work", of { engine.details(1, "/w/none") }); assertEquals("site" to "pages", of { engine.pages(1, "/c/none") })
        assertEquals("package" to "list", of { engine.popular(50, 1) }); assertEquals("package" to "work", of { engine.chapters(999, "/w/a") }); assertEquals("package" to "list", of { engine.search(4, "missing", 1, null) }); assertEquals("site" to null, of { engine.setPref(1, "none", JsonPrimitive("x")) })
    }

    @Test fun `a pause is kept over a restart and answered at once`() {
        var time = System.currentTimeMillis(); engine = site.engine(now = { time }); engine.sources()
        site.other["/api/latest"] = { MockResponse.Builder().code(429).addHeader("X-RateLimit-Retry-After", "${time / 1000 + 300}").build() }
        assertEquals(FaultKind.LIMITED, fault { engine.latest(1, 1) }.kind); val seen = site.asked.size
        // Another source of the same site, another question, after a restart: the site hears nothing, and no extension is opened for it.
        site.loaders.clear(); time += 100_000; engine = site.engine(now = { time })
        for (run in listOf({ engine.popular(3, 1) }, { engine.details(1, "/w/a") }, { engine.pages(2, "/c/a1") })) with(fault { run() }) { assertEquals(FaultKind.LIMITED, kind); assertTrue(retryAfter in 198..201, "$retryAfter"); assertEquals("site", about) }
        assertEquals(seen, site.asked.size); assertEquals(0, site.loaders.size); assertEquals(4, engine.prefs(1).size); assertEquals(FaultKind.UNSUPPORTED, fault { engine.popular(50, 1) }.kind)
        time += 201_000; assertEquals(2, engine.popular(1, 1).items.size)
    }

    @Test fun `nothing there is not said when the site refused`() {
        site.other["/api/popular"] = { MockResponse(code = 429) }; assertEquals(FaultKind.LIMITED, fault { engine.search(4, "nothing", 1, null) }.kind)
        engine = site.engine(now = { System.currentTimeMillis() + 60_000 }); site.other["/api/popular"] = site::check; assertEquals(FaultKind.NEEDS_PAGE, fault { engine.search(4, "nothing", 1, null) }.kind)
        site.other.remove("/api/popular"); assertEquals(0, engine.search(4, "nothing", 1, null).items.size)
    }

    @Test fun `what an extension may ask the app for`() {
        for (type in listOf(Json::class, ProtoBuf::class, XML::class, NetworkHelper::class, JavaScriptEngine::class, Context::class, Application::class))
            assertTrue(type.isInstance(Injekt.getInstance<Any>(type.java)), "${type.simpleName}")
        assertEquals("KurokawaTools/0.28.0", System.getProperty("http.agent"))
        for (own in listOf(Json::class, ProtoBuf::class, XML::class)) assertTrue(Injekt.getInstance<Any>(own.java) !== Injekt.getInstance<Any>(own.java), "${own.simpleName}")
    }

    @Test fun `a source that hangs stops nobody else`() {
        val engine = site.engine(ms = 6000); assertEquals(2, engine.popular(1, 1).items.size)
        val stuck = listOf("wait", "sleep", "loop", "sleep", "loop").map { q -> var f: Fault? = null; thread { f = fault { engine.search(4, q, 1, null) } } to { f } }
        Thread.sleep(300)
        engine.popular(1, 1); assertTrue(stuck.all { (th) -> th.isAlive })
        stuck.forEach { (th, f) -> th.join(40_000); assertEquals(FaultKind.NETWORK, f()?.kind) }
        // Four of them never ended: the next one is told at once, and other questions are answered.
        val t = System.nanoTime(); assertEquals(FaultKind.NETWORK, fault { engine.search(4, "loop", 1, null) }.kind); assertTrue(System.nanoTime() - t < 4_000_000_000); engine.details(1, "/w/a")
    }

    private fun slowly(path: String, ms: Long) { val file = site.published(path); site.other[path] = { Thread.sleep(ms); MockResponse.Builder().body(okio.Buffer().write(file)).build() } }
    private fun fetched(path: String) = site.asked.count { it.url.encodedPath == path }

    @Test fun `a slow file is not the source's time, and is there when nobody waited for it`() {
        slowly("/shelf-106001.jar", 2500)
        val engine = site.engine(ms = 2000); val first = Asked(); val left = Asked()
        val gone = thread { Thread.sleep(300); left.giveUp() }
        val t = System.nanoTime(); fault { engine.popular(2, 1, left) }; assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t) < 2300); gone.join(); assertNull(left.began)
        assertEquals(2, engine.popular(1, 1, first).items.size); assertTrue(first.began!! in 1000..60_000, "${first.began}")
        val second = Asked(); engine.popular(1, 1, second); assertTrue(second.began!! < 1000)
        assertEquals(1, fetched("/shelf-106001.jar"))
    }

    @Test fun `fetched ahead and not run`() {
        site.also("one.example.lost", "one.example.shelf.Old", listOf(Src(90, "Lost", "en", site.base))); site.file("/one.example.lost-106001.jar", null); engine.repos(refresh = true)
        val ids = listOf(1L, 2L, 3L, 50L, 90L, 12345L)
        with(engine.ahead(ids)) { assertEquals(2, left); assertEquals(1, failed); assertEquals(0, ready) }
        for (i in 0..200) { if (engine.ahead(ids).left == 0) break; Thread.sleep(100) }
        with(engine.ahead(ids)) { assertEquals(1, ready); assertEquals(0, left); assertEquals(2, failed) }
        // Asked how far it is, it does not try again and again what cannot be had.
        assertEquals(1, fetched("/one.example.lost-106001.jar")); assertEquals(0, site.loaders.size); assertFalse(engine.sources().first { it.id == "1" }.known)
        engine.popular(1, 1); assertEquals(1, fetched("/shelf-106001.jar"))
    }

    @Test fun `extensions stay as long as their classes have room`() {
        for (i in 1..3) site.also("one.example.room$i", "one.example.shelf.Old", listOf(Src(3, "Room", "en", site.base)).map { Src(200L + i, "Room", "en", site.base) })
        engine.repos(refresh = true)
        // Its classes are the same in each: room for two and a half.
        val size = entries(File(System.getProperty("kt.testext"))).filterKeys { it.endsWith(".class") }.values.sumOf { it.size.toLong() }
        site.room = size * 5 / 2
        fun use(i: Int) { fault { engine.popular(200L + i, 1) } }
        use(1); use(2); assertEquals(0, site.putAway.size); use(3); assertEquals(listOf(site.loaders[0]), site.putAway.toList())
        use(2); assertEquals(3, site.loaders.size); use(1); assertEquals(listOf(site.loaders[0], site.loaders[2]), site.putAway.toList())
        // One that is larger than all the room is not loaded anew for each question.
        site.room = size / 2; engine.popular(1, 1); engine.popular(1, 2); assertEquals(5, site.loaders.size); assertEquals(4, site.putAway.size)
    }

    @Test fun `a question nobody waits for any more is dropped`() {
        val asked = Asked()
        thread { Thread.sleep(300); asked.giveUp() }
        val t = System.nanoTime(); fault { engine.search(4, "wait", 1, null, asked) }
        assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t) < 30_000)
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

    @Test fun `an extension that reaches out runs, and the page is told`() {
        engine.popular(1, 1); assertNull(engine.sources().first { it.id == "1" }.reaches)
        site.publish(106002, mapOf("one/example/shelf/Runs.class" to javaClass.classLoader.getResourceAsStream("app/kurokawa/manga/Key.class")!!.readBytes())); engine.repos(refresh = true)
        assertEquals(2, engine.popular(1, 1).items.size); assertEquals(true, engine.sources().first { it.id == "1" }.reaches); assertTrue(engine.sources().first { it.id == "1" }.supported)
        assertEquals(true, site.engine().sources().first { it.id == "1" }.reaches)
        site.publish(106003); engine.repos(refresh = true); engine.popular(1, 1); assertNull(engine.sources().first { it.id == "1" }.reaches)
    }

    @Test fun `the site's own page`() {
        assertEquals("${site.base}/read/w/a", engine.site(1, "/w/a").url); assertEquals("https://one.example/x", engine.site(1, "https://one.example/x").url); assertEquals(site.base, engine.site(1, "").url)
        engine.chapters(1, "/w/a"); assertEquals("${site.base}/read/c/a1", engine.site(1, "/c/a1").url)
        engine.options("Window/2.0", null); assertEquals("Window/2.0", engine.site(1, "").ua)
        // A window shows pages of the web and nothing else.
        for (bad in listOf("javascript:alert(1)", "file:///etc/passwd", "data:text/html,x")) { site.also("one.example.sly", "one.example.shelf.Sly", listOf(Src(6, "Sly", "en", site.base))); engine.repos(refresh = true); assertEquals(FaultKind.UNSUPPORTED, fault { engine.site(6, bad) }.kind, bad) }
        // Some leave out the scheme, or the site too.
        site.also("one.example.noted", "one.example.shelf.Noted", listOf(Src(1000, "Noted", "en", site.base))); engine.repos(refresh = true)
        assertEquals("${site.base}/read/3", engine.site(1000, "/3").url)
        val c = engine.chapters(1000, "/1")[2].url; assertEquals("${site.base}/read$c", engine.site(1000, c).url)
    }

    @Test fun `numbers only when the source says them`() {
        site.also("one.example.noted", "one.example.shelf.Noted", (1000L until 1200).map { Src(it, "Noted", "en", site.base) }); engine.repos(refresh = true)
        val c = engine.chapters(1000, "/1")
        assertEquals(listOf(null, null, null, 7.0, 19.3, 7.5, 20231225.0, null), c.map { it.number }); assertEquals(listOf(null, null, null, "7", "19c", "7.5b", "20231225", null), c.map { it.volume })
    }

    @Test fun `a source's note to itself goes to the page and comes back from it`() {
        site.also("one.example.noted", "one.example.shelf.Noted", (1000L until 1200).map { Src(it, "Noted", "en", site.base) }); engine.repos(refresh = true)
        val lists = (1000L until 1200).associateWith { engine.popular(it, 1).items }
        // A long one stays here, and is known as long as the engine remembers the work.
        assertTrue(lists.values.all { l -> l.size == 25 && l[0].note == null && l.drop(1).all { it.note!!.length in 150..400 } }); assertEquals("1199/0", engine.details(1199, "/0").title)
        // More than the engine remembers, and nothing at all after it was started again: the page has them.
        assertEquals("lost", engine.details(1000, "/3").title); val again = site.engine()
        for ((id, l) in lists) l.drop(1).filterIndexed { i, _ -> i % 8 == 0 }.forEach { w -> assertEquals("$id${w.url}", again.details(id, w.url, note = w.note).title) }
        val c = again.chapters(1005, "/7", note = lists.getValue(1005)[7].note); assertEquals("""{"of":"1005/7/2","more":"é"}""", c[2].note)
        assertEquals("1005/7/2", fault { site.engine().also { File(dir, "files/manga/notes").deleteRecursively() }.pages(1005, c[2].url, note = c[2].note) }.message)
        for (bad in listOf("", "[]", "{", "5", "null", "[".repeat(2000), "{\"of\":\"" + "x".repeat(3000) + "\"}")) assertEquals("lost", site.engine().details(1100, "/9", note = bad).title, bad.take(9))
    }

    @Test fun `one of forty sources is asked for its filters, the others are not`() {
        site.also("one.example.many", "one.example.shelf.Many", (100L until 140).map { Src(it, "Many", "en", site.base) }); engine.repos(refresh = true)
        site.other["/api/tags"] = { MockResponse(body = "tags") }
        fun asked() = site.asked.filter { it.url.encodedPath == "/api/tags" }.map { it.url.queryParameter("of") }
        engine.popular(107, 1); assertEquals(emptyList<String>(), asked()); assertTrue(engine.sources().filter { it.pkg == "one.example.many" }.all { !it.known && it.filters && it.prefs })
        engine.filters(107); assertEquals(listOf("107"), asked()); assertEquals(listOf("107"), engine.sources().filter { it.pkg == "one.example.many" && it.known }.map { it.id })
        engine.popular(108, 1); assertEquals(1, asked().size)
    }

    @Test fun `put away means gone`() {
        val gone = ArrayList<java.lang.ref.WeakReference<ClassLoader>>(); val classes = java.lang.management.ManagementFactory.getMemoryPoolMXBeans().first { it.name == "Metaspace" }
        // (A thread of the network's pool remembers who was at work when it was started, until it ends after a minute of
        // rest. A busy machine starts a second one: that many may still be held, never one for each time.)
        fun idle() = Thread.getAllStackTraces().keys.count { it.name == "OkHttp Dispatcher" }.coerceIn(1, 8)
        fun here(): Int { for (i in 0 until 50) { System.gc(); if (gone.count { it.get() != null } <= idle()) break; Thread.sleep(50) }; return gone.count { it.get() != null } }
        var early = 0L
        for (i in 1..200) {
            engine.popular(1, 1); engine.chapters(1, "/w/a"); engine.popular(3, 1); fault { engine.search(4, "said", 1, null) }
            engine.rest(); site.loaders.mapTo(gone) { java.lang.ref.WeakReference(it) }; site.loaders.clear(); site.putAway.clear()
            if (i == 20) { here(); early = classes.usage.used }
        }
        assertEquals(200, gone.size); val left = here(); val grown = classes.usage.used - early
        val each = entries(File(System.getProperty("kt.testext"))).filterKeys { it.endsWith(".class") }.values.sumOf { it.size }
        assertTrue(left <= idle(), "$left are still here"); assertTrue(grown < each * 180L / 4, "$grown bytes more, one is $each")
    }
}
