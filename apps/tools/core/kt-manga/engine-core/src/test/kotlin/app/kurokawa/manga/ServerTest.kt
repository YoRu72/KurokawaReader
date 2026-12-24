package app.kurokawa.manga

import app.kurokawa.manga.http.EngineServer
import app.kurokawa.manga.run.Engine
import app.kurokawa.manga.run.Picture
import app.kurokawa.manga.run.Pictures
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import mockwebserver3.MockResponse
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.Buffer
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.concurrent.TimeUnit

class ServerTest {
    @TempDir lateinit var dir: File
    private lateinit var site: Site
    private lateinit var engine: Engine
    private lateinit var server: EngineServer
    private var time = System.currentTimeMillis()
    private val web = OkHttpClient.Builder().dispatcher(Dispatcher().apply { maxRequestsPerHost = 32 }).readTimeout(20, TimeUnit.SECONDS).build()

    @BeforeEach fun up() { System.clearProperty("kt.stop"); site = Site(dir); engine = site.engine { time }; server = EngineServer(engine, EngineServer.APP) }
    @AfterEach fun down() { System.setProperty("kt.stop", "1"); web.dispatcher.executorService.shutdown(); web.connectionPool.evictAll(); server.close(); site.close() }

    private fun request(path: String, body: JsonObject? = null, key: String? = server.key, headers: Map<String, String> = mapOf("Origin" to "https://localhost")) = Request.Builder().url("http://127.0.0.1:${server.port}$path").apply {
        if (body != null) post(body.toString().toRequestBody())
        if (key != null) header("X-Key", key)
        headers.forEach { (k, v) -> header(k, v) }
    }.build()
    private fun send(r: Request): Response = web.newCall(r).execute()
    private fun get(url: String, vararg h: Pair<String, String>) = send(Request.Builder().url(url).apply { h.forEach { header(it.first, it.second) } }.build())
    private fun Response.json(): JsonElement = use { WIRE.parseToJsonElement(it.body.string()) }
    private fun ask(path: String, body: JsonObject? = null) = send(request(path, body)).also { assertEquals(200, it.code, path) }.json()
    @Test fun `an answer says when the source began`() {
        send(request("/popular", source("1"))).use { assertTrue(it.header("X-Began")!!.toLong() >= 0); assertEquals("x-began", it.header("Access-Control-Expose-Headers")) }
        send(request("/health")).use { assertNull(it.header("X-Began")) }
        assertEquals("""{"ready":1,"left":0,"failed":0}""", ask("/ahead", buildJsonObject { put("ids", JsonArray(listOf(JsonPrimitive("1"), JsonPrimitive("x")))) }).toString())
        site.other["/api/popular"] = { MockResponse(code = 500) }; send(request("/popular", source("1"))).use { assertEquals(502, it.code); assertTrue(it.header("X-Began") != null) }
        send(request("/popular", source("50"))).use { assertEquals(501, it.code); assertNull(it.header("X-Began")) }
    }

    @Test fun `a question nobody waits for gives way to everything else`() {
        val seen = mutableListOf<Int>(); site.other["/api/popular"] = { seen += Thread.getAllStackTraces().keys.filter { it.name.startsWith("source ") }.minOf { it.priority }; MockResponse(code = 500) }
        send(request("/popular", source("1"))).close(); send(request("/popular", source("1", "calm" to JsonPrimitive(true)))).close()
        assertEquals(listOf(Thread.NORM_PRIORITY, Thread.NORM_PRIORITY - 1), seen)
    }

    private fun source(id: String, vararg more: Pair<String, Any>) = buildJsonObject { put("sourceId", id); for ((k, v) in more) when (v) { is Int -> put(k, v); is JsonElement -> put(k, v); else -> put(k, v.toString()) } }

    @Test fun `the whole way of a reader`() {
        val all = ask("/sources").jsonArray.map { it.jsonObject }
        // The page's own shape, by name: src/manga/engine.ts, EngineSource.
        assertTrue(all.first().keys.containsAll(listOf("id", "name", "lang", "home", "repo", "pkg", "version", "warning", "ownServer", "supported", "filters", "prefs", "latest")))
        assertEquals("1", all.first().getValue("id").toString().trim('"')); assertTrue(all.first().getValue("id").jsonPrimitive.isString)
        val list = ask("/popular", source("1", "page" to 1)).jsonObject
        assertEquals("true", list.getValue("more").toString())
        val a = list.getValue("items").jsonArray[0].jsonObject
        assertEquals("1", a.getValue("sourceId").jsonPrimitive.content)
        assertArrayEquals(PNG, get(a.getValue("cover").jsonPrimitive.content).use { assertEquals("image/png", it.header("Content-Type")); it.body.bytes() })
        assertEquals("q|1", ask("/search", source("1", "q" to "q", "page" to 1, "filters" to JsonArray(emptyList()))).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("title").jsonPrimitive.content.replace(Regex("\\|0;(\\d).*"), "|$1"))
        assertEquals("Work A", ask("/details", source("1", "url" to "/w/a")).jsonObject.getValue("title").jsonPrimitive.content)
        // An address kept from another day is fetched through the source again; never one at home, nor one with a name in it.
        assertTrue(ask("/cover", source("1", "url" to "https://covers.example/a.jpg")).jsonPrimitive.content.contains("/i/c/"))
        for (no in listOf("http://127.0.0.1:${server.port}/a.jpg", "http://192.168.1.2/a.jpg", "http://[::1]/a.jpg", "https://me:word@covers.example/a.jpg", "file:///a.jpg", "")) assertEquals(501, send(request("/cover", source("1", "url" to no))).use { it.code }, no)
        val chapters = ask("/chapters", source("1", "url" to "/w/a")).jsonArray
        assertEquals(3, chapters.size); assertNull(chapters[1].jsonObject["at"])
        // A chapter whose address another work has too: the page says whose is meant.
        for (w in listOf("x", "y")) site.other["/api/w/$w/chapters"] = { MockResponse(body = """[{"slug":"chapter-1","name":"Chapter 1","note":"${w}1"}]""") }
        site.other["/api/c/chapter-1/pages"] = { MockResponse(body = """["/img/1.png"]""") }
        for (w in listOf("x", "y")) ask("/chapters", source("1", "url" to "/w/$w")); ask("/pages", source("1", "chapterUrl" to "/c/chapter-1", "of" to "/w/x"))
        assertEquals("x1", site.asked.last { it.url.encodedPath.endsWith("/pages") }.url.queryParameter("note"))
        val pages = ask("/pages", source("1", "chapterUrl" to "/c/a1")).jsonArray
        assertEquals(listOf(0, 1), pages.map { it.jsonObject.getValue("index").jsonPrimitive.int })
        // The second page's address is only known after asking for it: that is done when the picture is.
        for (p in pages) assertArrayEquals(PNG, get(p.jsonObject.getValue("src").jsonPrimitive.content).use { it.body.bytes() })
        assertEquals(4, ask("/prefs", source("1")).jsonArray.size); ask("/setPref", source("1", "key" to "adult", "value" to JsonPrimitive(true)))
        assertEquals("true", ask("/prefs", source("1")).jsonArray.first { it.jsonObject["key"] == JsonPrimitive("adult") }.jsonObject.getValue("value").toString())
        assertEquals(7, ask("/filters", source("1")).jsonArray.size)
        assertEquals("${site.base}/read/w/a", ask("/site", source("1", "url" to "/w/a")).jsonObject.getValue("url").jsonPrimitive.content)
        assertEquals("one", ask("/repos").jsonArray.single().jsonObject.getValue("id").jsonPrimitive.content)
        for (p in listOf("/options", "/rest", "/cookies")) ask(p, buildJsonObject { put("url", site.base) })
    }

    @Test fun `a chapter downloaded by the engine itself`() {
        val job = WIRE.parseToJsonElement("""{"id":"w|n:1|en|main","workKey":"w","workTitle":"Work A","chapterKey":"n:1","release":{"id":"1|/c/a1","lang":"en","groups":[],"edition":"main","access":"open","covers":"whole","places":[{"sourceId":"1","url":"/c/a1"}]},
            "next":[],"stage":"waiting","done":0,"total":0,"bytes":0,"estimate":1,"addedAt":1,"folder":"Work A","name":"Ch. 001 [en].cbz","place":0,"info":{"number":1},"work":{"adult":false}}""").jsonObject
        ask("/jobs/add", buildJsonObject { put("jobs", JsonArray(listOf(job))); put("options", buildJsonObject { put("atOnce", 2); put("wifiOnly", false); put("quiet", false); put("root", File(dir, "books").path) }) })
        val id = job.getValue("id").jsonPrimitive.content; val ids = buildJsonObject { put("ids", JsonArray(listOf(JsonPrimitive(id)))) }
        var since = 0; var last: JsonObject? = null; val end = System.nanoTime() + 60_000_000_000
        while (last?.get("stage") != JsonPrimitive("ready")) {
            assertTrue(System.nanoTime() < end && last?.get("error") == null, "$last")
            val said = ask("/jobs/watch", buildJsonObject { put("since", since) }).jsonObject; since = said.getValue("seq").jsonPrimitive.int; said.getValue("jobs").jsonArray.lastOrNull()?.let { last = it.jsonObject }
        }
        assertEquals("2", last!!.getValue("total").toString()); assertEquals("Shelf", last!!.getValue("from").jsonObject.getValue("name").jsonPrimitive.content)
        val file = File(last!!.getValue("file").jsonPrimitive.content); assertEquals(File(dir, "books/Manga/Work A/Ch. 001 [en].cbz"), file)
        java.util.zip.ZipFile(file).use { z -> assertEquals(3, z.size()); assertArrayEquals(PNG, z.getInputStream(z.entries().asSequence().first { it.name.endsWith(".png") }).readBytes()) }
        // (The engine had never seen its list: its source hears what the page wrote.)
        assertEquals("Chapter 1|1|nan||0|en", site.asked.last { it.url.encodedPath.endsWith("/pages") }.url.queryParameter("said"))
        assertEquals("ready", ask("/jobs").jsonObject.getValue("jobs").jsonArray.single().jsonObject.getValue("stage").jsonPrimitive.content)
        ask("/jobs/pause", ids); ask("/jobs/resume", ids); assertTrue(file.exists())
        ask("/jobs/remove", ids); assertTrue(!file.exists()); assertEquals(0, ask("/jobs").jsonObject.getValue("jobs").jsonArray.size)
    }

    @Test fun `only the app's own page, with the session's key`() {
        fun code(r: Request) = send(r).use { it.code to it.header("Access-Control-Allow-Origin") }
        assertEquals(200 to "https://localhost", code(request("/health")))
        assertEquals(200 to null, code(request("/health", headers = emptyMap())))
        assertEquals(403 to "https://localhost", code(request("/health", key = null))); assertEquals(403, code(request("/health", key = server.key.dropLast(1) + "~")).first); assertEquals(403, code(request("/health", key = "")).first)
        for (o in listOf("https://evil.example", "http://localhost", "https://localhost:8443", "null")) assertEquals(403 to null, code(request("/health", headers = mapOf("Origin" to o))), o)
        // A page that has its own name point to this machine is refused by that name.
        for (h in listOf("evil.example:${server.port}", "localhost:${server.port}", "127.0.0.1")) assertEquals(403, code(request("/health", headers = mapOf("Host" to h))).first, h)
        val asked = request("/popular", headers = mapOf("Origin" to "https://localhost", "Access-Control-Request-Method" to "POST", "Access-Control-Request-Private-Network" to "true"), key = null)
        send(asked.newBuilder().method("OPTIONS", null).build()).use { assertEquals(204, it.code); assertEquals("true", it.header("Access-Control-Allow-Private-Network")); assertTrue("x-key" in it.header("Access-Control-Allow-Headers")!!) }
        assertEquals(403, code(asked.newBuilder().header("Origin", "https://evil.example").method("OPTIONS", null).build()).first)
        assertEquals("no-engine", send(request("/health", key = null)).json().jsonObject.getValue("error").jsonObject.getValue("kind").jsonPrimitive.content)
        // Nowhere but on this machine.
        for (a in NetworkInterface.networkInterfaces().flatMap { it.inetAddresses() }.filter { !it.isLoopbackAddress && it.address.size == 4 }.toList()) assertThrows(java.io.IOException::class.java) { Socket(a as InetAddress, server.port).close() }
    }

    @Test fun `addresses of pictures cannot be made up, and end`() {
        val cover = ask("/popular", source("1")).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("cover").jsonPrimitive.content
        fun code(url: String, vararg h: Pair<String, String>) = get(url, *h).use { it.code }
        get(cover, "Origin" to "https://localhost").use { assertEquals("https://localhost", it.header("Access-Control-Allow-Origin")); assertEquals("default-src 'none'; sandbox", it.header("Content-Security-Policy")); assertEquals("nosniff", it.header("X-Content-Type-Options")) }
        assertEquals(403, code(cover, "Origin" to "https://evil.example")); assertEquals(403, code(cover, "Host" to "evil.example"))
        // No letter of either can be another one; and a page's says neither its site nor its picture.
        val sheet = ask("/pages", source("1", "chapterUrl" to "/c/a2")).jsonArray[0].jsonObject.getValue("src").jsonPrimitive.content; val sealed = sheet.substringAfterLast('/')
        assertTrue("img" !in String(java.util.Base64.getUrlDecoder().decode(sealed), Charsets.ISO_8859_1))
        val seen = site.asked.size
        for (a in listOf(cover, sheet).map { it.substring(it.indexOf("/i/")) }) { engine.pictures.read(a); for (i in 5 until a.length) assertThrows(Exception::class.java) { engine.pictures.read(a.replaceRange(i, i + 1, if (a[i] == 'A') "B" else "A")) } }
        for (u in listOf(cover, sheet)) { assertEquals(403, code("$u=")); assertEquals(403, code("$u/")); assertEquals(403, code(u.replaceRange(u.lastIndexOf('/'), u.lastIndexOf('/') + 1, ""))) }
        assertEquals(403, code(cover.replace("/i/c/", "/i/p/"))); assertEquals(403, code(sheet.replace("/i/p/", "/i/c/"))); assertEquals(403, code(cover.substringBefore("/i/") + "/i/")); assertEquals(403, code(cover.substringBefore("/i/") + "/sources", "X-Key" to server.key))
        assertEquals(seen, site.asked.size)
        // A page's is the same for a while, so that the browser keeps its copy; another one later, and then the first is over. A cover's stays.
        fun page() = ask("/pages", source("1", "chapterUrl" to "/c/a1")).jsonArray[0].jsonObject.getValue("src").jsonPrimitive.content
        val page = page(); assertEquals(page, page()); assertEquals("private, no-store", get(page).use { it.header("Cache-Control") })
        time += 29 * 60_000; assertEquals(200, code(page))
        time += 32 * 60_000; assertEquals(403, code(page)); assertEquals(200, code(page())); assertEquals(200, code(cover))
        assertEquals(cover, ask("/popular", source("1")).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("cover").jsonPrimitive.content)
        // Made by another engine.
        assertThrows(Fault::class.java) { Pictures().read(Pictures().address(1, false, Picture("https://one.example/a.png"))) }
        val p = Pictures(); val long = "https://one.example/#" + "x".repeat(50_000)
        assertTrue(p.address(1, true, Picture("", long)).length < 200); assertEquals(long, p.read(p.address(1, true, Picture("", long))).picture.image)
        // Whole pictures in their addresses: the oldest go before they fill the memory.
        val many = (0 until 60).map { p.address(1, true, Picture("", "https://one.example/$it#" + "x".repeat(300_000))) }
        assertThrows(Fault::class.java) { p.read(many.first()) }; assertTrue(p.read(many.last()).picture.image!!.startsWith("https://one.example/59#"))
    }

    /** What the page's own code reads in a cover's address (coverOf.ts `unsign`): tests/mangahttp.cjs reads the same file with it. */
    @Test fun `a cover's address is written as the page reads it`() {
        val lines = File("src/test/resources/cover-addresses.txt").readLines().filter { it.isNotBlank() }; assertEquals(3, lines.size / 2)
        val p = Pictures(secret = ByteArray(32) { it.toByte() })
        lines.chunked(2).forEach { (what, address) -> val (source, url) = what.split(' ', limit = 2); assertEquals(address, "http://127.0.0.1:22211" + p.address(source.toLong(), false, Picture(url))); with(p.read(address.substring(22))) { assertEquals(url, picture.url); assertEquals(source.toLong(), this.source) } }
    }

    @Test fun `a page fetched anew is not the copy that is here`() {
        val src = ask("/pages", source("1", "chapterUrl" to "/c/a1")).jsonArray[0].jsonObject.getValue("src").jsonPrimitive.content; val at = { site.asked.count { it.url.encodedPath == "/img/1.png" } }
        repeat(2) { get(src).use { r -> assertEquals(200, r.code); r.body.bytes() } }; assertEquals(1, at()); get(src, "Cache-Control" to "no-cache").use { r -> assertArrayEquals(PNG, r.body.bytes()) }; assertEquals(2, at())
    }

    @Test fun `an engine that knows nothing of a chapter asks with what the page says of it`() {
        fun said() = site.asked.last { it.url.encodedPath.endsWith("/pages") }.url.queryParameter("said")
        for (c in listOf("a3", "a4")) site.other["/api/c/$c/pages"] = { mockwebserver3.MockResponse(body = """["/img/1.png"]""") }
        ask("/pages", source("1", "chapterUrl" to "/c/a3")); assertEquals("|nan|nan||0|null", said())
        ask("/pages", buildJsonObject { put("sourceId", "1"); put("chapterUrl", "/c/a4"); put("row", buildJsonObject { put("url", "/c/a4"); put("name", "Chapter 4"); put("number", 4.5); put("volume", "2"); put("scanlator", "One, Two"); put("at", 1700000000000); put("lang", "en"); put("access", "open") }) })
        assertEquals("Chapter 4|4.5|2|One+Two|1700000000000|en", said())
        // What it knows itself is the newer word.
        ask("/chapters", source("1", "url" to "/w/a")); ask("/pages", buildJsonObject { put("sourceId", "1"); put("chapterUrl", "/c/a1"); put("row", buildJsonObject { put("url", "/c/a1"); put("name", "Old") }) }); assertEquals("Chapter 1|nan|nan|One+Two|0|en", said())
    }

    @Test fun `mistakes come as the page expects them`() {
        ask("/sources")
        site.other["/api/popular"] = site::check
        send(request("/popular", source("1", "page" to 3))).use { r ->
            assertEquals(428, r.code); assertEquals("https://localhost", r.header("Access-Control-Allow-Origin"))
            val e = r.json().jsonObject.getValue("error").jsonObject
            assertEquals("needs-page", e.getValue("kind").jsonPrimitive.content); assertEquals("""{"url":"${site.base}/api/popular?page=3&lang=en","ua":"Test/1.0","about":"site","ask":"list","check":{"kind":"cloudflare","who":"either","asks":"tap"}}""", e.getValue("detail").toString())
        }
        fun code(path: String, body: String) = send(request(path).newBuilder().post(body.toRequestBody()).build()).use { it.code }
        assertEquals(400, code("/popular", "{}")); assertEquals(400, code("/popular", "[")); assertEquals(400, code("/nothing", "{}")); assertEquals(400, code("/setPref", """{"sourceId":"1","key":"x"}"""))
        assertEquals(410, code("/popular", """{"sourceId":"12345"}""")); assertEquals(501, code("/popular", """{"sourceId":"50"}"""))
        assertEquals(500, code("/search", """{"sourceId":"4","q":"deep"}"""))
        // A page where a picture should be.
        site.other["/img/a.png"] = { MockResponse.Builder().addHeader("Content-Type", "image/png").body("<svg onload=alert(1)>").build() }
        site.other.remove("/api/popular")
        val cover = ask("/popular", source("1")).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("cover").jsonPrimitive.content
        assertEquals(502, get(cover).use { it.code })
        site.other["/img/a.png"] = site::check; assertEquals("needs-page", get(cover).json().jsonObject.getValue("error").jsonObject.getValue("kind").jsonPrimitive.content)
    }

    @Test fun `what is not a question for us`() {
        fun raw(text: String): String = Socket("127.0.0.1", server.port).use { s -> s.soTimeout = 30_000; s.getOutputStream().write(text.toByteArray()); s.shutdownOutput(); s.getInputStream().readBytes().decodeToString().substringBefore("\r\n") }
        val host = "Host: 127.0.0.1:${server.port}\r\nX-Key: ${server.key}\r\n"
        assertEquals("HTTP/1.1 400 Error", raw("hello\r\n\r\n")); assertEquals("HTTP/1.1 400 Error", raw("GET /health HTTP/1.1\r\n${host}Host: evil.example\r\n\r\n"))
        assertEquals("HTTP/1.1 411 Error", raw("POST /popular HTTP/1.1\r\n${host}Transfer-Encoding: chunked\r\n\r\n")); assertEquals("HTTP/1.1 413 Error", raw("POST /popular HTTP/1.1\r\n${host}Content-Length: 99999999\r\n\r\n"))
        assertEquals("", raw("GET /" + "x".repeat(40_000) + " HTTP/1.1\r\n\r\n"))
        // Two megabytes are announced without the key: answered at once, and none of them waited for.
        Socket("127.0.0.1", server.port).use { s -> s.soTimeout = 30_000; s.getOutputStream().write("POST /popular HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nContent-Length: 2000000\r\n\r\n".toByteArray()); assertTrue(s.getInputStream().readBytes().decodeToString().startsWith("HTTP/1.1 403")) }
        assertEquals("true", ask("/health").jsonObject.getValue("ok").toString())
    }

    @Test fun `five ports, one key`() {
        val said = ask("/health").jsonObject; assertEquals("true", said.getValue("byWork").toString())
        val ports = said.getValue("ports").jsonArray.map { it.jsonPrimitive.int }; val covers = said.getValue("covers").jsonPrimitive.int; val pages = said.getValue("pages").jsonPrimitive.int
        // The one the app was told is one of them: a page that never asks goes on with it.
        assertEquals(server.port, ports[0]); assertEquals(3, ports.size); assertEquals(5, (ports + covers + pages).toSet().size)
        for (p in ports) {
            fun code(key: String?, host: String = "127.0.0.1:$p") = send(request("/popular", source("1"), key, mapOf("Host" to host)).newBuilder().url("http://127.0.0.1:$p/popular").build()).use { it.code }
            assertEquals(200, code(server.key)); assertEquals(403, code(null)); assertEquals(403, code(server.key, "127.0.0.1:${ports.first { it != p }}"))
        }
        val cover = ask("/popular", source("1")).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("cover").jsonPrimitive.content
        assertTrue(cover.startsWith("http://127.0.0.1:$covers/i/c/")); ask("/chapters", source("1", "url" to "/w/a"))
        assertTrue(ask("/pages", source("1", "chapterUrl" to "/c/a1")).jsonArray.all { it.jsonObject.getValue("src").jsonPrimitive.content.startsWith("http://127.0.0.1:$pages/i/p/") })
        // No question is answered where pictures are.
        for (p in listOf(covers, pages)) assertEquals(403, get("http://127.0.0.1:$p/sources", "X-Key" to server.key).use { it.code })
    }

    @Test fun `slow pictures and left questions keep nobody waiting`() {
        val cover = ask("/popular", source("1")).jsonObject.getValue("items").jsonArray[0].jsonObject.getValue("cover").jsonPrimitive.content
        site.other["/img/a.png"] = { MockResponse.Builder().addHeader("Content-Type", "image/png").body(Buffer().write(PNG)).bodyDelay(2, TimeUnit.SECONDS).build() }
        val calls = (1..12).map { web.newCall(Request.Builder().url(cover).build()) }
        val got = java.util.concurrent.LinkedBlockingQueue<Int>()
        calls.forEach { it.enqueue(object : okhttp3.Callback { override fun onFailure(call: okhttp3.Call, e: java.io.IOException) { got += -1 }; override fun onResponse(call: okhttp3.Call, response: Response) { got += response.use { it.body.bytes().size } } }) }
        Thread.sleep(200)
        var t = System.nanoTime(); ask("/popular", source("1", "page" to 2)); assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t) < 1500)
        repeat(12) { assertEquals(PNG.size, got.poll(15, TimeUnit.SECONDS)) }
        // Eight questions fill a source's places. When the page is left they are given up, and the ninth is answered at once.
        val stuck = (1..8).map { web.newCall(request("/search", source("4", "q" to "wait"))) }
        stuck.forEach { it.enqueue(object : okhttp3.Callback { override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {}; override fun onResponse(call: okhttp3.Call, response: Response) { response.close() } }) }
        Thread.sleep(700); stuck.forEach { it.cancel() }
        t = System.nanoTime(); ask("/search", source("4", "q" to "now")); assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t) < 2500)
    }
}
