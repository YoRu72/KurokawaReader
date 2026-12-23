package app.kurokawa.manga.http

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WIRE
import app.kurokawa.manga.WireError
import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.Engine
import app.kurokawa.manga.run.PictureSink
import app.kurokawa.manga.run.Pictures
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import okio.ByteString.Companion.toByteString
import java.io.Closeable
import java.security.SecureRandom
import java.util.concurrent.Executors

/**
 * The engine as the page reaches it, on 127.0.0.1 only: questions on three ports, covers on one and the pages of a chapter
 * on one. A browser opens six connections to one address: on one port the seventh question would wait in the browser, slow
 * covers would keep the page being read waiting, and nobody would know why.
 *
 * Any program and any web page on the machine can reach the ports. So a question needs the session's key in a header, the
 * port's own name in `Host` (a web page cannot get there under a name of its own), and an `Origin` that is the app's.
 */
class EngineServer(private val engine: Engine, private val origins: Set<String>) : Closeable {
    private val threads = Executors.newCachedThreadPool { r -> Thread(r, "manga server").apply { isDaemon = true } }

    /** For the page, over the app's own bridge and nothing else. */
    val key: String = ByteArray(32).also { SecureRandom().nextBytes(it) }.toByteString().base64Url().trimEnd('=')

    private val questions = List(3) { HttpServer(threads, { r -> mine(r, port) && Pictures.same(r.header("X-Key").orEmpty(), key) }) { r, reply, asked -> guard(r, reply, port, asked) { cors -> ask(r, reply, cors, asked) } } }
    private val covers = pictures()
    private val pages = pictures()

    private fun pictures() = HttpServer(threads, { false }) { r, reply, asked -> guard(r, reply, port, asked) { cors -> picture(r, reply, cors, asked) } }

    /** The first for questions: all that a page needs to know, which is told about the others by `/health`. */
    val port: Int get() = questions[0].port

    init { engine.coverBase = "http://127.0.0.1:${covers.port}"; engine.pageBase = "http://127.0.0.1:${pages.port}" }

    private fun mine(r: Request, port: Int) = r.header("Host") == "127.0.0.1:$port" && r.header("Origin").let { it == null || it in origins }

    private fun guard(r: Request, reply: Reply, port: Int, asked: Asked, run: (cors: Map<String, String>) -> Unit) {
        val origin = r.header("Origin")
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
    /** [ports]: every one that takes questions, all the same. [covers] and [pages] are in the pictures' own addresses already. */
    @Serializable private class Health(val ok: Boolean, val ports: List<Int>, val covers: Int, val pages: Int)
    @Serializable private class Queue(val jobs: List<JsonObject>)
    @Serializable private class Done(val ok: Boolean = true)

    /** Everything any question may say. */
    @Serializable
    private class Said(
        val sourceId: String = "", val page: Int = 1, val q: String = "", val filters: JsonArray? = null, val url: String = "", val chapterUrl: String = "",
        val key: String = "", val value: JsonElement? = null, val refresh: Boolean = false, val cookies: List<String> = emptyList(), val ua: String? = null, val adult: Boolean? = null,
        val jobs: List<JsonObject> = emptyList(), val order: List<String>? = null, val options: JsonObject? = null, val since: Long = -1,
        val id: String = "", val on: Boolean = true, val host: String = "", val ids: List<String> = emptyList(), val note: String? = null, val pkg: String = "", val replace: Boolean = true,
    ) {
        val source: Long get() = sourceId.toLongOrNull() ?: throw BadQuestion("sourceId is missing")
    }

    private fun ask(r: Request, reply: Reply, cors: Map<String, String>, asked: Asked) {
        if (r.method == "OPTIONS") return preflight(reply, cors)
        if (!Pictures.same(r.header("X-Key").orEmpty(), key)) throw Fault(FaultKind.NO_ENGINE, "wrong key")
        val s = if (r.body.isEmpty()) Said() else try { WIRE.decodeFromString<Said>(r.body.decodeToString()) } catch (e: IllegalArgumentException) { throw BadQuestion("not a question: ${e.message?.lineSequence()?.first()}") }
        val get = r.method == "GET"
        if (!get && r.method != "POST") throw BadQuestion("GET or POST")
        val body = when (if (get) "GET ${r.path}" else r.path) {
            "GET /health" -> to(Health(true, questions.map { it.port }, covers.port, pages.port))
            "GET /sources", "/sources" -> to(engine.sources())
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
            "/details" -> to(engine.details(s.source, s.url, asked, s.note))
            "/cover" -> to(engine.cover(s.source, s.url))
            "/chapters" -> to(engine.chapters(s.source, s.url, asked, s.note))
            "/pages" -> to(engine.pages(s.source, s.chapterUrl, asked, s.note))
            "/prefs" -> to(engine.prefs(s.source, asked))
            "/setPref" -> { engine.setPref(s.source, s.key, s.value ?: throw BadQuestion("value is missing"), asked); to(Done()) }
            "/site" -> to(engine.site(s.source, s.url, asked))
            "/cookies" -> { engine.cookies(s.url, s.cookies); to(Done()) }
            "/again" -> { engine.cookies(s.url, s.cookies, false); to(engine.again(s.url)) }
            "/options" -> { engine.options(s.ua, s.adult); to(Done()) }
            "/rest" -> { engine.rest(); to(Done()) }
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

    /** How long the question waited before the source's own code began: the page counts a source's time from there. */
    private fun began(asked: Asked): Map<String, String> = asked.began?.let { mapOf("X-Began" to it.toString(), "Access-Control-Expose-Headers" to "x-began") }.orEmpty()

    private inline fun <reified T> to(value: T): String = WIRE.encodeToString(value)

    private fun json(reply: Reply, status: Int, cors: Map<String, String>, text: String) =
        reply.send(status, cors + mapOf("Content-Type" to "application/json", "Cache-Control" to "no-store") + SAFE, text.toByteArray())

    private fun preflight(reply: Reply, cors: Map<String, String>) {
        if (cors.isEmpty()) throw Fault(FaultKind.NO_ENGINE, "not for you")
        reply.send(204, cors + mapOf("Access-Control-Allow-Methods" to "GET, POST", "Access-Control-Allow-Headers" to "content-type, x-key", "Access-Control-Allow-Private-Network" to "true", "Access-Control-Max-Age" to "600"), ByteArray(0))
    }

    private fun picture(r: Request, reply: Reply, cors: Map<String, String>, asked: Asked) {
        if (r.method == "OPTIONS") return preflight(reply, cors)
        if (r.method != "GET") throw BadQuestion("GET")
        val link = try { engine.pictures.read(r.path) } catch (e: Fault) { throw e } catch (_: Exception) { throw Fault(FaultKind.NO_ENGINE, "that is no address of ours") }
        engine.picture(link, object : PictureSink {
            override fun begin(type: String, length: Long) =
                // Shown as a picture and nothing else, whatever is in it; and kept by the browser only as long as the address is good.
                reply.begin(200, cors + mapOf("Content-Type" to type, "Cache-Control" to "private, max-age=1800, immutable", "Cross-Origin-Resource-Policy" to "cross-origin", "Content-Security-Policy" to "default-src 'none'; sandbox") + SAFE, length)
            override fun write(bytes: ByteArray, n: Int) = reply.write(bytes, n)
        }, asked)
    }

    override fun close() {
        (questions + covers + pages).forEach { it.close() }
        threads.shutdownNow()
    }

    companion object {
        private val SAFE = mapOf("X-Content-Type-Options" to "nosniff", "Referrer-Policy" to "no-referrer")

        /** The pages of the app: Android's, and Windows' under either scheme. */
        val APP = setOf("https://localhost", "http://tauri.localhost", "https://tauri.localhost", "tauri://localhost")
    }
}
