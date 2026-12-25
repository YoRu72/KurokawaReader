package app.kurokawa.manga

import app.kurokawa.manga.http.EngineServer
import app.kurokawa.manga.net.Pool
import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.Engine
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import kotlin.concurrent.thread

/** What the engine does not do twice, counted: a phone in use feels each of them. */
class LightTest {
    @TempDir lateinit var dir: File
    private lateinit var site: Site
    private lateinit var engine: Engine
    private lateinit var server: EngineServer
    private val web = OkHttpClient()

    @BeforeEach fun up() { site = Site(dir); engine = site.engine(); server = EngineServer(engine, EngineServer.APP) }
    @AfterEach fun down() { web.dispatcher.executorService.shutdown(); web.connectionPool.evictAll(); server.close(); site.close() }

    private fun ask(path: String, body: JsonObject = JsonObject(emptyMap()), at: EngineServer = server): JsonElement =
        web.newCall(Request.Builder().url("http://127.0.0.1:${at.port}$path").header("X-Key", at.key).post(body.toString().toRequestBody()).build()).execute().use { WIRE.parseToJsonElement(it.body.string()) }
    private fun list(have: String, at: EngineServer = server) = ask("/sources", buildJsonObject { put("have", have) }, at).jsonObject

    @Test fun `the list of sources is made once, and only named to a page that has it`() {
        // A page of before says nothing of what it has, and gets the list itself.
        val bare = ask("/sources").jsonArray; val all = list("")
        assertEquals(bare, all["sources"]); val version = all.getValue("version").jsonPrimitive.content
        val builds = engine.builds
        repeat(30) { assertEquals(JsonObject(mapOf("version" to JsonPrimitive(version))), list(version)) }
        for (i in 1..30) { engine.cover(1, "https://covers.example/$i.png"); runCatching { engine.pages(12345, "/x") } }
        println("30 lists, 30 covers and 30 chapters: ${engine.builds - builds} times weighed, ${engine.written} times written"); assertEquals(0, engine.builds - builds); assertEquals(1, engine.written)
        // The same engine another day: the same word for the same list.
        val later = site.engine(); EngineServer(later, EngineServer.APP).use { assertEquals(setOf("version"), list(version, it).keys) }

        // Something was learned of a source: another list, of the same extensions.
        engine.latest(1, 1); val then = list(version); assertNotEquals(version, then.getValue("version").jsonPrimitive.content); assertEquals("true", then.getValue("sources").jsonArray[0].jsonObject["latest"].toString()); assertEquals(builds, engine.builds)
        // And something against one: weighed again, once.
        site.publish(106003, mapOf("one/example/shelf/Solver.class" to "https://challenges.cloudflare.com/turnstile/v0/api.js".toByteArray())); engine.repos(refresh = true); list(""); val b = engine.builds
        runCatching { engine.popular(1, 1) }; repeat(5) { assertEquals("false", list("").getValue("sources").jsonArray[0].jsonObject["supported"].toString()) }; assertEquals(b + 1, engine.builds)
    }

    private fun get(url: String, vararg h: Pair<String, String>) = web.newCall(Request.Builder().url(url).apply { h.forEach { header(it.first, it.second) } }.build()).execute()
    private fun code(url: String, vararg h: Pair<String, String>) = get(url, *h).use { it.body.bytes(); it.code }
    private fun source(id: Int) = buildJsonObject { put("sourceId", "$id") }
    private fun cover(at: EngineServer = server) = ask("/popular", source(1), at).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("cover").jsonPrimitive.content
    private fun fetched(path: String = "/img/a.png") = site.asked.count { it.url.encodedPath == path }
    /** The engine ends, and another one is started where it was. */
    private fun again() { server.close(); engine.close(); engine = site.engine { time }; server = EngineServer(engine, EngineServer.APP) }
    private var time = System.currentTimeMillis()

    @Test fun `a cover is fetched once, whenever and however often the engine is started`() {
        val first = cover(); val seen = ArrayList<String>()
        repeat(5) { start ->
            if (start > 0) { again(); time += 5 * 3_600_000 }
            val had = site.loaders.size
            // (Shown at once from an address of last time, with nothing asked before.)
            get(first).use { assertEquals("private, max-age=31536000, immutable", it.header("Cache-Control")); assertArrayEquals(PNG, it.body.bytes()) }
            assertEquals(had, site.loaders.size); repeat(3) { seen += cover() }
        }
        println("5 starts, 20 times asked for: ${seen.toSet().size} address, ${fetched()} fetched"); assertEquals(setOf(first), seen.toSet()); assertEquals(1, fetched())
        // What a page keeps of an image is good for its script too: the answer names the page although an image does not.
        assertEquals(200, web.newCall(Request.Builder().url("http://127.0.0.1:${server.port}/health").header("X-Key", server.key).header("Origin", "https://localhost").build()).execute().use { it.code })
        get(first).use { assertEquals("https://localhost", it.header("Access-Control-Allow-Origin")); assertEquals(null, it.header("Vary")) }
        // Not trusted by the page: from the site again. Put away with the rest that is only kept: likewise.
        assertEquals(200, code(first, "Cache-Control" to "no-cache")); assertEquals(2, fetched())
        assertTrue(ask("/kept").jsonObject.getValue("covers").jsonPrimitive.content.toLong() >= PNG.size); ask("/clear"); assertEquals("0", ask("/kept").jsonObject.getValue("covers").toString()); assertEquals(200, code(first)); assertEquals(3, fetched())
        // One that is no picture is not kept, nor one that broke off.
        ask("/clear"); site.other["/img/a.png"] = { mockwebserver3.MockResponse(body = "<html>") }; assertEquals(502, code(first)); site.other.clear(); assertEquals(200, code(first)); assertEquals(5, fetched())
    }

    private fun room(pages: Long, covers: Long) = ask("/options", buildJsonObject { put("room", buildJsonObject { put("pages", pages); put("covers", covers) }) })
    private fun kept(what: String) = ask("/kept").jsonObject.getValue(what).jsonPrimitive.content.toLong()

    @Test fun `it keeps as much as it is told, from that moment on and when it is started without being told`() {
        for (i in 1..6) site.other["/img/$i.png"] = { mockwebserver3.MockResponse.Builder().body(okio.Buffer().write(PNG)).build() }; site.other["/api/c/a1/pages"] = { mockwebserver3.MockResponse(body = (1..6).joinToString(",", "[", "]") { "\"now:/img/$it.png\"" }) }
        val all = (1..6).map { engine.coverBase + engine.pictures.address(1, false, app.kurokawa.manga.run.Picture("${site.base}/img/$it.png")) }; engine.repos(true)
        all.forEach { code(it); time += 1000 }; engine.pages(1, "/c/a1").forEach { code(it.src); time += 1000 }; assertEquals(6L * PNG.size, kept("covers")); assertTrue(kept("pages") > 6L * PNG.size)
        // Less: the oldest of each go before anything new comes. More: what is here stays.
        room(PNG.size * 4L, PNG.size * 3L); assertEquals(3L * PNG.size, kept("covers")); assertTrue(kept("pages") in 4L * PNG.size..4L * PNG.size + 5000); room(1L shl 30, PNG.size * 4L); assertEquals(3L * PNG.size, kept("covers"))
        all.forEach { code(it); time += 1000 }; assertEquals(4L * PNG.size, kept("covers"))
        again(); (1..6).forEach { code(engine.coverBase + engine.pictures.address(1, false, app.kurokawa.manga.run.Picture("${site.base}/img/$it.png"))); time += 1000 }; assertEquals(4L * PNG.size, kept("covers"))
        // A page of before says nothing of it, and nonsense changes nothing.
        ask("/options", buildJsonObject { put("adult", false) }); room(0, 0); assertEquals(4L * PNG.size, kept("covers"))
    }

    @Test fun `everything it keeps to be quicker is counted and goes, and a cover is kept in one place`() {
        engine.repos(true); val c = cover(); val web = kept("web"); assertTrue(web > 0); assertEquals(200, code(c)); assertEquals(web, kept("web")); assertEquals(PNG.size.toLong(), kept("covers"))
        assertTrue(kept("repos") > 0); val had = list("").getValue("sources"); ask("/clear"); assertEquals(List(4) { 0L }, listOf("covers", "pages", "web", "repos").map(::kept))
        // … and nothing that was no copy: the same sources, with nothing asked of a repository.
        assertEquals(had, list("").getValue("sources")); assertEquals(200, code(c))
    }

    @Test fun `covers never take more than their room`() {
        room(1L shl 30, PNG.size * 5L / 2); again(); for (i in 1..4) site.other["/img/$i.png"] = { mockwebserver3.MockResponse.Builder().body(okio.Buffer().write(PNG)).build() }
        val all = (1..4).map { engine.coverBase + engine.pictures.address(1, false, app.kurokawa.manga.run.Picture("${site.base}/img/$it.png")) }
        all.forEach { code(it); time += 7_200_000 }; assertEquals(2L * PNG.size, engine.kept().covers)
        // The two that were used last are here; the first is fetched again.
        code(all[3]); code(all[2]); assertEquals(1, fetched("/img/4.png")); assertEquals(1, fetched("/img/3.png")); code(all[0]); assertEquals(2, fetched("/img/1.png")); assertEquals(1, fetched("/img/3.png"))
        // An address that does not fit into one is only known as long as its engine runs, its picture longer.
        val long = engine.coverBase + engine.pictures.address(1, false, app.kurokawa.manga.run.Picture("${site.base}/img/a.png?" + "x".repeat(4000))); assertTrue(long.length < 200); assertEquals(200, code(long)); again(); assertEquals(200, code(long)); assertEquals(1, fetched())
        ask("/clear"); assertEquals(403, code(long))
    }

    @Test fun `covers of what is for adults are gone with the switch`() {
        site.publish(warning = 3); engine.repos(refresh = true); fun switch(on: Boolean) = ask("/options", buildJsonObject { put("adult", on) })
        switch(true); val c = cover(); val files = { File(dir, "cache/cover_cache").list().orEmpty().size }
        val mark = get(c).use { it.body.bytes(); assertEquals("private, no-cache", it.header("Cache-Control")); it.header("ETag")!! }
        // The browser asks every time, and is told in a word that its copy is good.
        get(c, "If-None-Match" to mark).use { assertEquals(304, it.code); assertEquals(0, it.body.bytes().size) }; assertEquals(200, code(c, "If-None-Match" to "\"x\"")); assertEquals(1, fetched()); assertEquals(1, files())
        switch(false); assertEquals(410, code(c)); assertEquals(410, code(c, "If-None-Match" to mark)); assertEquals(0, files())
        switch(true); assertEquals(200, code(c)); assertEquals(2, fetched())
        // Switched off while no engine ran: nothing is given before it is told, and then the files go.
        again(); assertEquals(410, code(c)); assertEquals(1, files()); switch(false); assertEquals(0, files())
    }

    @Test fun `its ports are free the moment it ends, whoever still held a line to it`() {
        // (As Windows gives them out: to nobody while a connection of before is not quite over. Java asks Linux to look away.)
        val url = java.net.URI(cover()); assertEquals(200, code("$url")); assertTrue(web.connectionPool.connectionCount() > 0); server.close()
        java.net.ServerSocket().use { it.reuseAddress = false; it.bind(java.net.InetSocketAddress(url.host, url.port)) }
        // Somebody is a moment in letting go of it: waited for, or every cover would have another address.
        val held = java.net.ServerSocket(url.port, 5, java.net.InetAddress.getByName(url.host)); thread { Thread.sleep(400); held.close() }; again(); assertEquals("$url", cover())
    }

    @Test fun `an address of another engine is none of ours`() {
        val c = cover(); File(dir, "files/manga/pictures.key").delete(); again(); assertEquals(403, code(c)); assertTrue(cover() != c); assertEquals(0, fetched())
        // The port is somebody else's meanwhile: another one, and all the rest as before.
        val port = java.net.URI(cover()).port; server.close(); java.net.ServerSocket(port, 5, java.net.InetAddress.getByName("127.0.0.1")).use { again(); assertTrue(java.net.URI(cover()).port != port); assertEquals(200, code(cover())) }
        val now = cover(); again(); assertEquals(now, cover())
    }

    /** As many small extensions as [n], each with one source: 201, 202 … */
    private fun many(n: Int) { for (i in 1..n) site.also("one.example.many$i", "one.example.shelf.Old", listOf(Src(200L + i, "Many", "en", site.base))); engine.repos(refresh = true) }
    private val size by lazy { entries(File(System.getProperty("kt.testext"))).filterKeys { it.endsWith(".class") }.values.sumOf { it.size.toLong() } }
    private fun use(i: Int, asked: Asked = Asked()) = runCatching { engine.popular(200L + i, 1, asked) }

    @Test fun `none is loaded twice in one round, and afterwards only a few stay`() {
        // Room for six at rest and twenty in a round.
        site.rest = size * 6; site.room = size * 20; engine = site.engine(roundMs = 1500); many(16)
        for (turn in 1..3) (1..16).chunked(8).forEach { wave -> wave.map { i -> thread { use(i) } }.forEach { it.join() } }
        // The one used last: of eight asked at once nobody can say which that was, so it is asked alone.
        use(16)
        val end = System.nanoTime() + 20_000_000_000; while (site.putAway.size < 10 && System.nanoTime() < end) Thread.sleep(50)
        println("16 sources asked three times each: ${engine.loads} loads, ${16 - site.putAway.size} stay"); assertEquals(16, engine.loads); assertEquals(10, site.putAway.size)
        use(16); assertEquals(16, engine.loads); use(1); assertEquals(17, engine.loads)
    }

    @Test fun `what nobody waits for is loaded in the background, until somebody does`() {
        many(4); val calm = Thread.NORM_PRIORITY - 1; val on = java.util.concurrent.LinkedBlockingQueue<Thread>(); val go = java.util.concurrent.CountDownLatch(1); fun quiet() = Asked().also { it.calm = true }
        use(4); site.loading = { on += Thread.currentThread(); go.await() }
        val quiet = thread { use(1, quiet()) }; val loader = on.take(); assertEquals(calm, loader.priority)
        val open = thread { use(1) }; val end = System.nanoTime() + 20_000_000_000; while (loader.priority == calm && System.nanoTime() < end) Thread.sleep(5); assertEquals(Thread.NORM_PRIORITY, loader.priority)
        go.countDown(); quiet.join(); open.join(); site.loading = {}; assertEquals(2, engine.loads)

        // Files that take their time: the quiet ones leave a place for a question somebody waits for, and one left meanwhile is not begun.
        val slow = java.util.concurrent.CountDownLatch(1); for (i in 1..2) { val path = "/one.example.many$i-106002.jar"; site.also("one.example.many$i", "one.example.shelf.Old", listOf(Src(200L + i, "Many", "en", site.base)), 106002); val file = site.published(path); site.other[path] = { slow.await(); mockwebserver3.MockResponse.Builder().body(okio.Buffer().write(file)).build() } }
        engine.repos(refresh = true); val first = quiet(); val left = quiet(); val both = listOf(thread { use(1, first) }, thread { while (site.asked.none { "many1-106002" in it.url.encodedPath }) Thread.sleep(5); use(2, left) })
        while (site.asked.none { "many1-106002" in it.url.encodedPath }) Thread.sleep(5); Thread.sleep(100)
        use(3); assertEquals(3, engine.loads); assertEquals(0, fetched("/one.example.many2-106002.jar")); left.giveUp(); both[1].join(); slow.countDown(); both[0].join(); assertEquals(4, engine.loads); Thread.sleep(100); assertEquals(0, fetched("/one.example.many2-106002.jar"))
    }

    @Test fun `a thread is as important as its work, and ends soon after`() {
        val pool = Pool("a pool"); val had = java.util.concurrent.LinkedBlockingQueue<Pair<Thread, Int>>(); fun give() { pool.execute { had += Thread.currentThread() to Thread.currentThread().priority } }
        thread(priority = Thread.NORM_PRIORITY - 1) { give() }.join(); val quiet = had.take(); Thread.sleep(50); give(); val open = had.take()
        assertEquals(Thread.NORM_PRIORITY - 1, quiet.second); assertEquals(Thread.NORM_PRIORITY, open.second); assertTrue(pool.getKeepAliveTime(java.util.concurrent.TimeUnit.SECONDS) <= 10); assertEquals(0, pool.corePoolSize); pool.shutdown()
    }

    @Test fun `it knows for how long nobody has wanted anything`() {
        ask("/popular", source(1)); Thread.sleep(300); assertTrue(server.quiet() >= 290)
        // Who listens to the queue, looks whether it lives, or has no key: that is nobody.
        val ear = thread { runCatching { ask("/jobs/watch", buildJsonObject { put("since", -1) }) } }
        web.newCall(Request.Builder().url("http://127.0.0.1:${server.port}/health").header("X-Key", server.key).build()).execute().close(); assertEquals(403, code("http://127.0.0.1:${server.port}/sources")); assertTrue(server.quiet() >= 290)
        // While something is answered it is not quiet at all, however long that takes.
        val go = java.util.concurrent.CountDownLatch(1); val on = java.util.concurrent.CountDownLatch(1); site.other["/img/a.png"] = { on.countDown(); go.await(); mockwebserver3.MockResponse.Builder().body(okio.Buffer().write(PNG)).build() }
        val c = cover(); val picture = thread { code(c) }; on.await(); Thread.sleep(50); assertEquals(0, server.quiet()); go.countDown(); picture.join(); assertTrue(server.quiet() < 5000); server.close(); ear.join()
    }
}
