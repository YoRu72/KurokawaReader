package app.kurokawa.manga.http

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WIRE
import app.kurokawa.manga.WireChapter
import app.kurokawa.manga.WireError
import app.kurokawa.manga.WireRoom
import app.kurokawa.manga.net.Pool
import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.Engine
import app.kurokawa.manga.run.PictureSink
import app.kurokawa.manga.run.Pictures
import app.kurokawa.manga.run.look
import app.kurokawa.manga.store.replaceWith
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import okio.ByteString.Companion.toByteString
import java.io.Closeable
import java.security.SecureRandom

/**
 * The engine as the page reaches it, on 127.0.0.1 only: questions on three ports, covers on one and the pages of a chapter
 * on one. A browser opens six connections to one address: on one port the seventh question would wait in the browser, slow
 * covers would keep the page being read waiting, and nobody would know why.
 *
 * Any program and any web page on the machine can reach the ports. So a question needs the session's key in a header, the
 * port's own name in `Host` (a web page cannot get there under a name of its own), and an `Origin` that is the app's.
 */
class EngineServer(private val engine: Engine, private val origins: Set<String>) : Closeable {
    private val threads = Pool("manga server")

    /** For the page, over the app's own bridge and nothing else. */
    val key: String = ByteArray(32).also { SecureRandom().nextBytes(it) }.toByteString().base64Url().trimEnd('=')

    private val questions = List(3) { HttpServer(threads, 0, { r -> mine(r, port) && Pictures.same(r.header("X-Key").orEmpty(), key) }) { r, reply, asked -> guard(r, reply, port, asked) { cors -> ask(r, reply, cors, asked) } } }
    // (The same ports as the last time, when they are free: with them the addresses of covers stay what they were.)
    private val before = try { engine.ports.readText().split(' ').map { it.toInt() }.filter { it in 1..65535 } } catch (_: Exception) { emptyList() }
    private val covers = pictures(before.getOrNull(0))
    private val pages = pictures(before.getOrNull(1))

    private fun pictures(wanted: Int?) = HttpServer(threads, wanted ?: HttpServer.lasting(), { false }) { r, reply, asked -> guard(r, reply, port, asked) { cors -> picture(r, reply, cors, asked) } }

    /** The first for questions: all that a page needs to know, which is told about the others by `/health`. */
    val port: Int get() = questions[0].port

    init {
        engine.coverBase = "http://127.0.0.1:${covers.port}"; engine.pageBase = "http://127.0.0.1:${pages.port}"
        listOf(covers.port, pages.port).let { if (it != before) engine.ports.replaceWith(it.joinToString(" ")) }
    }

    /** The page's own address, as its questions name it. */
    @Volatile private var app: String? = null

    /** What is being answered, and when that was over last. */
    private var busy = 0
    private var last = System.nanoTime()
    private val clock = Any()

    /** For how many ms nobody has wanted anything; 0 while something is answered. (Who only listens to the queue, or looks whether we live, wants nothing.) */
    fun quiet(): Long = synchronized(clock) { if (busy > 0) 0 else (System.nanoTime() - last) / 1_000_000 }

    private inline fun wanted(run: () -> Unit) {
        synchronized(clock) { busy++ }
        try { run() } finally { synchronized(clock) { busy--; last = System.nanoTime() } }
    }

    private fun mine(r: Request, port: Int) = r.header("Host") == "127.0.0.1:$port" && r.header("Origin").let { it == null || it in origins }

    private fun guard(r: Request, reply: Reply, port: Int, asked: Asked, run: (cors: Map<String, String>) -> Unit) {
        val origin = r.header("Origin")
        if (origin != null && origin in origins) app = origin
        val cors = if (origin != null && origin in origins) mapOf("Access-Control-Allow-Origin" to origin, "Vary" to "Origin") else emptyMap()
        try {
            if (!mine(r, port)) throw Fault(FaultKind.NO_ENGINE, "not for you")
            run(cors)
        } catch (t: Throwable) {
            if (reply.started) throw t
            val f = t as? Fault ?: Fault(FaultKind.CRASHED, t.message ?: t.javaClass.simpleName, cause = t)
            json(reply, (t as? BadQuestion)?.let { 400 } ?: f.kind.status, cors + began(asked), WIRE.encodeToString(Failed(WireError(f))))
        }
    }

    private class BadQuestion(why: String) : Exception(why)

    @Serializable private class Failed(val error: WireError)
    /** [ports]: every one that takes questions, all the same. [covers] and [pages] are in the pictures' own addresses already.
     *  [byWork]: a chapter is told from another work's of the same address when `/pages` says its work (`of`). */
    @Serializable private class Health(val ok: Boolean, val ports: List<Int>, val covers: Int, val pages: Int, val byWork: Boolean)
    @Serializable private class Queue(val jobs: List<JsonObject>)
    @Serializable private class Done(val ok: Boolean = true)

    /** Everything any question may say. */
    @Serializable
    private class Said(
        val sourceId: String = "", val page: Int = 1, val q: String = "", val filters: JsonArray? = null, val url: String = "", val chapterUrl: String = "",
        val key: String = "", val value: JsonElement? = null, val refresh: Boolean = false, val cookies: List<String> = emptyList(), val ua: String? = null, val adult: Boolean? = null, val room: WireRoom? = null,
        val jobs: List<JsonObject> = emptyList(), val order: List<String>? = null, val options: JsonObject? = null, val since: Long = -1,
        val id: String = "", val on: Boolean = true, val host: String = "", val ids: List<String> = emptyList(), val note: String? = null, val title: String? = null, val of: String? = null, val row: WireChapter? = null, val pkg: String = "", val replace: Boolean = true,
        val calm: Boolean = false, val have: String? = null, val known: String? = null,
    ) {
        val source: Long get() = sourceId.toLongOrNull() ?: throw BadQuestion("sourceId is missing")
    }

    private fun ask(r: Request, reply: Reply, cors: Map<String, String>, asked: Asked) {
        if (r.method == "OPTIONS") return preflight(reply, cors)
        if (!Pictures.same(r.header("X-Key").orEmpty(), key)) throw Fault(FaultKind.NO_ENGINE, "wrong key")
        val s = if (r.body.isEmpty()) Said() else try { WIRE.decodeFromString<Said>(r.body.decodeToString()) } catch (e: IllegalArgumentException) { throw BadQuestion("not a question: ${e.message?.lineSequence()?.first()}") }
        asked.calm = s.calm
        if (r.path == "/health" || r.path == "/jobs/watch") answer(r, s, reply, cors, asked) else wanted { answer(r, s, reply, cors, asked) }
    }

    private fun answer(r: Request, s: Said, reply: Reply, cors: Map<String, String>, asked: Asked) {
        val get = r.method == "GET"
        if (!get && r.method != "POST") throw BadQuestion("GET or POST")
        val body = when (if (get) "GET ${r.path}" else r.path) {
            "GET /health" -> to(Health(true, questions.map { it.port }, covers.port, pages.port, true))
            "GET /sources", "/sources" -> return sources(s.have, reply, cors + began(asked))
            "GET /repos", "/repos" -> to(engine.repos(s.refresh))
            "/lookRepo" -> to(engine.lookRepo(s.url))
            "/addRepo" -> to(engine.addRepo(s.url, s.key, s.replace))
            "/removeRepo" -> { engine.removeRepo(s.id); to(Done()) }
            "/pin" -> { engine.pin(s.pkg, s.id.ifEmpty { null }); to(Done()) }
            "/setRepo" -> { engine.setRepo(s.id, s.on); to(Done()) }
            "GET /waiting", "/waiting" -> to(engine.waiting())
            "/stopped" -> to(engine.stopped())
            "/forgetSite" -> { engine.forgetSite(s.host); to(Done()) }
            "/ahead" -> to(engine.ahead(s.ids.mapNotNull { it.toLongOrNull() }))
            "/popular" -> to(engine.popular(s.source, s.page, asked))
            "/latest" -> to(engine.latest(s.source, s.page, asked))
            "/search" -> to(engine.search(s.source, s.q, s.page, s.filters, asked))
            "/filters" -> to(engine.filters(s.source, asked))
            "/details" -> to(engine.details(s.source, s.url, asked, s.note, s.title))
            "/cover" -> to(engine.cover(s.source, s.url))
            "/chapters" -> to(engine.chapters(s.source, s.url, asked, s.note, s.title))
            "/look" -> to(if (s.url.isEmpty()) engine.look(s.source, s.page, asked) else engine.look(s.source, s.url, s.known, asked, s.note, s.title))
            "/pages" -> to(engine.pages(s.source, s.chapterUrl, asked, s.note, s.of, s.row))
            "/prefs" -> to(engine.prefs(s.source, asked))
            "/setPref" -> { engine.setPref(s.source, s.key, s.value ?: throw BadQuestion("value is missing"), asked); to(Done()) }
            "/site" -> to(engine.site(s.source, s.url, asked, s.of))
            "/cookies" -> { engine.cookies(s.url, s.cookies); to(Done()) }
            "/again" -> { engine.cookies(s.url, s.cookies, false); to(engine.again(s.url)) }
            "/options" -> { engine.options(s.ua, s.adult, s.room); to(Done()) }
            "/rest" -> { engine.rest(); to(Done()) }
            "GET /kept", "/kept" -> to(engine.kept())
            "/clear" -> { engine.clearKept(); to(Done()) }
            // The downloads (src/manga/jobsNative.ts), asked by the app's own shell for the page.
            "/jobs/add" -> { try { engine.jobs.add(s.jobs, s.order, s.options) } catch (e: IllegalArgumentException) { throw BadQuestion(e.message.orEmpty()) }; to(Done()) }
            "/jobs/pause" -> { engine.jobs.pause(s.ids); to(Done()) }
            "/jobs/resume" -> { engine.jobs.resume(s.ids); to(Done()) }
            "/jobs/remove" -> { engine.jobs.remove(s.ids); to(Done()) }
            "GET /jobs", "/jobs/list" -> to(Queue(engine.jobs.list()))
            "/jobs/watch" -> to(engine.jobs.watch(s.since, 25_000))
            else -> throw BadQuestion("no such question: ${r.path}")
        }
        json(reply, 200, cors + began(asked), body)
    }

    /**
     * Who names the version they [have] gets `{ version, sources }`, or `{ version }` alone when it is still the same. Who
     * names none is a page of before: the bare list.
     */
    private fun sources(have: String?, reply: Reply, headers: Map<String, String>) {
        val t = engine.told()
        val (before, after) = if (have == null) "" to "" else "{\"version\":\"${t.version}\"" + (if (have == t.version) "" else ",\"sources\":") to "}"
        val list = if (have == t.version) ByteArray(0) else t.text
        reply.begin(200, headers + JSON, (before.length + list.size + after.length).toLong())
        reply.write(before.toByteArray()); reply.write(list); reply.write(after.toByteArray())
    }

    /** How long the question waited before the source's own code began: the page counts a source's time from there. */
    private fun began(asked: Asked): Map<String, String> = asked.began?.let { mapOf("X-Began" to it.toString(), "Access-Control-Expose-Headers" to "x-began") }.orEmpty()

    private inline fun <reified T> to(value: T): String = WIRE.encodeToString(value)

    private fun json(reply: Reply, status: Int, cors: Map<String, String>, text: String) =
        reply.send(status, cors + JSON, text.toByteArray())

    private fun preflight(reply: Reply, cors: Map<String, String>) {
        if (cors.isEmpty()) throw Fault(FaultKind.NO_ENGINE, "not for you")
        reply.send(204, cors + mapOf("Access-Control-Allow-Methods" to "GET, POST", "Access-Control-Allow-Headers" to "content-type, x-key", "Access-Control-Allow-Private-Network" to "true", "Access-Control-Max-Age" to "600"), ByteArray(0))
    }

    private fun picture(r: Request, reply: Reply, cors: Map<String, String>, asked: Asked) {
        if (r.method == "OPTIONS") return preflight(reply, cors)
        if (r.method != "GET") throw BadQuestion("GET")
        val link = try { engine.pictures.read(r.path) } catch (e: Fault) { throw e } catch (_: Exception) { throw Fault(FaultKind.NO_ENGINE, "that is no address of ours") }
        // An `img` does not say whose it is. Its answer names the page all the same: what the browser keeps of it is then good for a `fetch` of the page too.
        val open = (cors["Access-Control-Allow-Origin"] ?: app).let { if (it == null) mapOf("Vary" to "Origin") else mapOf("Access-Control-Allow-Origin" to it) }
        // A page is kept by the engine; by the browser only where the engine has no room, as long as its address is good. A cover for good, unless a switch may forbid it: then the browser asks every time.
        val keep = if (link.page) null else engine.keep(link)
        val may = if (keep == null) if (engine.keepsPages()) "private, no-store" else "private, max-age=1800, immutable" else if (keep.forGood) "private, max-age=31536000, immutable" else "private, no-cache"
        fun mark(size: Long) = "\"${size.toString(36)}\""
        // (Asked for anew by the page itself, which could not read the copy.)
        val fresh = "no-cache" in r.header("Cache-Control").orEmpty()
        if (keep?.size != null && !fresh && r.header("If-None-Match") == mark(keep.size)) return reply.send(304, open + mapOf("Cache-Control" to may, "ETag" to mark(keep.size)), ByteArray(0))
        wanted { engine.picture(link, object : PictureSink {
            override fun begin(type: String, length: Long) =
                // Shown as a picture and nothing else, whatever is in it.
                reply.begin(200, open + mapOf("Content-Type" to type, "Cache-Control" to may, "Cross-Origin-Resource-Policy" to "cross-origin", "Content-Security-Policy" to "default-src 'none'; sandbox") + SAFE + (if (keep != null && length >= 0) mapOf("ETag" to mark(length)) else emptyMap()), length)
            override fun write(bytes: ByteArray, n: Int) = reply.write(bytes, n)
        }, asked, fresh) }
    }

    override fun close() {
        (questions + covers + pages).forEach { it.close() }
        threads.shutdownNow()
    }

    companion object {
        private val SAFE = mapOf("X-Content-Type-Options" to "nosniff", "Referrer-Policy" to "no-referrer")
        private val JSON = mapOf("Content-Type" to "application/json", "Cache-Control" to "no-store") + SAFE

        /** The pages of the app: Android's, and Windows' under either scheme. */
        val APP = setOf("https://localhost", "http://tauri.localhost", "https://tauri.localhost", "tauri://localhost")
    }
}
