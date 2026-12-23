package app.kurokawa.manga

import app.kurokawa.manga.run.Engine
import kotlinx.serialization.json.JsonPrimitive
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
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** The reader's own repositories, and sites that want to see their reader. */
class RepoTest {
    @TempDir lateinit var dir: File
    private lateinit var site: Site
    private lateinit var engine: Engine
    private var time = 1_000_000_000_000L

    @BeforeEach fun up() { site = Site(dir); engine = site.engine { time }.also { it.sources() } }
    @AfterEach fun down() = site.close()

    private fun fault(run: () -> Unit) = assertThrows(Fault::class.java) { run() }
    private fun Engine.of(id: String) = sources().firstOrNull { it.id == id }
    private val second get() = "${site.base}/two/index.pb"

    @Test fun `looked at, added, switched off, removed`() {
        site.second("two", Site.SECOND, 106005)
        val l = engine.lookRepo(second)
        assertEquals(listOf("A repository", Site.SECOND.print, 2, 1, listOf("en", "fr", "ja"), 1, 1, null), listOf(l.name, l.key, l.extensions, l.adult, l.langs, l.fresh, l.freshAdult, l.has))
        assertEquals(1, engine.repos(false).size) // Looking keeps nothing.
        assertEquals(106001, engine.of("1")!!.version)
        val r = engine.addRepo(second, l.key.uppercase().chunked(2).joinToString(":"))
        assertFalse(r.builtIn); assertTrue(r.on); assertEquals(2 to 1, r.extensions to r.only); assertEquals(1, r.onlyAdult); assertNull(r.error); assertEquals(second, r.url)
        // Everything knows it at once: the newer file is its, and its other source is there.
        assertEquals(r.id to 106005L, engine.of("1")!!.let { it.repo to it.version }); assertEquals("adult", engine.of("70")!!.warning)
        assertEquals("Work A en", engine.popular(1, 1).items[0].title); assertTrue(site.asked.any { it.url.encodedPath == "/two/shelf-106005.jar" })
        assertEquals(r.id, engine.lookRepo(second).has)
        site.engine { time }.let { again -> assertEquals(listOf("one", r.id), again.repos(false).map { it.id }); assertEquals(r.id, again.of("1")!!.repo) }
        engine.setRepo(r.id, false)
        assertEquals("one", engine.of("1")!!.repo); assertNull(engine.of("70")); assertEquals("Work A en", engine.popular(1, 1).items[0].title)
        engine.repos(false)[1].let { assertFalse(it.on); assertEquals(2, it.extensions) }
        engine.setRepo(r.id, true); assertEquals(r.id, engine.of("1")!!.repo)
        engine.removeRepo(r.id); assertEquals(listOf("one"), engine.repos(false).map { it.id }); assertNull(engine.of("70"))
        assertEquals(r.id, engine.addRepo(second, l.key).id)
        // Those that came with the app are only switched off.
        assertEquals(FaultKind.GONE, fault { engine.removeRepo("one") }.kind)
        engine.setRepo("one", false); assertNull(engine.of("50")); engine.setRepo(r.id, false); assertTrue(engine.sources().isEmpty())
    }

    @Test fun `the same file twice is the built-in one's`() {
        site.second("two", Site.SECOND, 106001); engine.addRepo(second, Site.SECOND.print)
        assertEquals("one", engine.of("1")!!.repo)
    }

    @Test fun `what comes later into a repository of his is offered, not used`() {
        site.second("two", Site.SECOND, 106005, shelf = false); val id = engine.addRepo(second, Site.SECOND.print).id
        assertEquals("one", engine.of("1")!!.repo); assertNull(engine.of("1")!!.copies)
        site.second("two", Site.SECOND, 106005); engine.repos(refresh = true)
        fun copies(e: Engine) = e.of("1")!!.let { s -> s.repo to s.copies?.map { Triple(it.repo, it.version, it.offered) } }
        val both = listOf(Triple("one", 106001L, null), Triple(id, 106005L, true))
        assertEquals("one" to both, copies(engine)); assertNull(engine.of("1")!!.pinned)
        // Unless he says so, also after a restart, and until he takes it back.
        engine.pin("one.example.shelf", id); assertEquals(id to both, copies(engine)); assertEquals(true, engine.of("1")!!.pinned)
        site.engine { time }.let { assertEquals(id, it.of("1")!!.repo) }
        engine.pin("one.example.shelf", null); assertEquals("one" to both, copies(engine))
        assertEquals(FaultKind.GONE, fault { engine.pin("one.example.shelf", "nobody") }.kind)
        // What it had when it was added is another matter, and he may leave that out too.
        with(engine.lookRepo(second)) { assertEquals(listOf(1, 0, listOf("Shelf")), listOf(replaces, replacesAdult, replaced)) }
        engine.addRepo(second, Site.SECOND.print, replace = false); assertEquals("one", engine.of("1")!!.repo)
        engine.addRepo(second, Site.SECOND.print); assertEquals(id, engine.of("1")!!.repo); assertEquals(1, engine.lookRepo(second).replaces)
        // Not even in the place of one whose file is broken.
        site.second("two", Site.SECOND, 106005, shelf = false); engine.addRepo(second, Site.SECOND.print); site.second("two", Site.SECOND, 106005); engine.repos(refresh = true)
        val good = site.published("/shelf-106001.jar"); site.file("/shelf-106001.jar", site.published("/two/shelf-106005.jar"))
        assertEquals(FaultKind.UNTRUSTED, fault { engine.popular(1, 1) }.kind); assertEquals("one" to both, copies(engine)); site.file("/shelf-106001.jar", good)
        assertEquals(FaultKind.UNTRUSTED, fault { engine.popular(1, 1) }.kind); engine.repos(refresh = true); engine.popular(1, 1)
        // His own choice goes over a newer one of anybody's.
        engine.pin("one.example.shelf", "one"); assertEquals("one", engine.of("1")!!.repo); assertEquals(0, engine.lookRepo(second).replaces)
    }

    @Test fun `a copy that may not run leaves its place to one that may`() {
        val solver = mapOf("one/check.txt" to "cf-turnstile".toByteArray())
        fun jars() = site.asked.count { it.url.encodedPath.endsWith(".jar") }
        site.second("two", Site.SECOND, 106005, extra = solver); val id = engine.addRepo(second, Site.SECOND.print).id; assertEquals(id, engine.of("1")!!.repo)
        assertEquals("Work A en", engine.popular(1, 1).items[0].title); assertEquals("one" to true, engine.of("1")!!.let { it.repo to it.supported }); assertEquals(2, jars())
        // When none may, it is said once, and nobody goes round in circles.
        site.publish(106002, solver); engine.repos(refresh = true)
        repeat(2) { assertEquals(FaultKind.OWN_SOLVER, fault { engine.popular(1, 1) }.kind); assertEquals(3, jars()) }
        assertEquals("own-solver", engine.of("1")!!.why)
    }

    @Test fun `another signer does not get what was entered for the first`() {
        fun login() = engine.prefs(4).first { it.key == "login" }.kept
        engine.setPref(4, "login", JsonPrimitive("tin kettle")); engine.setPref(4, "server", JsonPrimitive("https://a.example")); engine.cookies(site.base, listOf("mine=yes; Path=/"))
        site.second("two", Site.SECOND, 106005); val id = engine.addRepo(second, Site.SECOND.print).id
        assertEquals(id, engine.of("4")!!.repo); assertEquals(false, login())
        engine.popular(1, 1); assertFalse(site.asked.last { it.url.encodedPath == "/api/popular" }.headers["Cookie"].orEmpty().contains("mine"))
        engine.setPref(4, "login", JsonPrimitive("other")); engine.pin("one.example.shelf", "one")
        // Both have their own again when they are back.
        assertEquals(true, login()); assertEquals(JsonPrimitive("https://a.example"), engine.prefs(4).first { it.key == "server" }.value)
        engine.pin("one.example.shelf", id); assertEquals(true, login()); assertFalse(engine.prefs(4).first { it.key == "server" }.value == JsonPrimitive("https://a.example"))
    }

    @Test fun `an app that is stopped while settings change hands loses nobody's`() {
        engine.setPref(4, "login", JsonPrimitive("tin kettle")); engine.cookies(site.base, listOf("mine=yes; Path=/"))
        site.second("two", Site.SECOND, 106005); val id = engine.addRepo(second, Site.SECOND.print).id
        val state = File(dir, "files/manga/extensions/state.json"); val before = state.readText()
        engine.prefs(4)
        // Who signed what is written last: as if the app had been stopped just before.
        val key = Regex("\"signers\":\\{[^}]*}"); state.writeText(key.replace(state.readText(), key.find(before)!!.value))
        engine = site.engine { time }; assertEquals(id, engine.of("4")!!.repo); assertEquals(false, engine.prefs(4).first { it.key == "login" }.kept)
        engine.setPref(4, "login", JsonPrimitive("")); engine.pin("one.example.shelf", "one"); assertEquals(true, engine.prefs(4).first { it.key == "login" }.kept)
        assertEquals("tin kettle", site.host.context.getSharedPreferences("source_4", 0).getString("login", null))
    }

    @Test fun `one that left its list goes on from its file`() {
        val tin = "one.example.tin"; val clay = "one.example.clay"
        site.also(tin, "one.example.shelf.Noted", listOf(Src(1000, "Tin", "en", site.base))); site.also(clay, "one.example.shelf.Noted", listOf(Src(2000, "Clay", "en", site.base)))
        engine.repos(refresh = true); val made = engine.sources().filter { it.pkg == tin }
        assertEquals(1, made.size); engine.filters(1000)
        site.drop(tin); site.drop(clay); engine.repos(refresh = true)
        // The one that was never opened has no file: it is gone.
        assertNull(engine.of("2000")); assertEquals(true to true, engine.of("1000")!!.let { it.left to it.supported })
        val n = site.asked.size; engine.rest(); engine.filters(1000); assertEquals(0, site.asked.drop(n).count { it.url.encodedPath.endsWith(".jar") })
        site.engine { time }.let { assertEquals(true, it.of("1000")!!.left); it.filters(1000) }
        // Back in the list, it is as before; a file that was exchanged meanwhile is not used, and no other is fetched.
        site.also(tin, "one.example.shelf.Noted", listOf(Src(1000, "Tin", "en", site.base))); engine.repos(refresh = true); assertNull(engine.of("1000")!!.left)
        site.drop(tin); engine.repos(refresh = true); engine.rest()
        File(dir, "files/manga/extensions/$tin").listFiles()!!.single().let { it.setWritable(true); it.writeBytes(it.readBytes().also { b -> b[b.size / 2] = (b[b.size / 2] + 1).toByte() }) }
        fault { engine.filters(1000) }; assertNull(engine.of("1000"))
    }

    @Test fun `a repository that has stopped goes on with the files that are here`() {
        site.second("two", Site.SECOND, 106005); val id = engine.addRepo(second, Site.SECOND.print).id; engine.setRepo("one", false)
        engine.popular(1, 1)
        site.second("two", Site.KEY, 106006); engine.repos(refresh = true)
        assertEquals(Triple(id, 106005L, true), engine.of("1")!!.let { Triple(it.repo, it.version, it.left) }); assertNull(engine.of("70"))
        engine.rest(); engine.popular(1, 1)
        // The new signer's list is another one: nothing of the old goes on under it.
        engine.addRepo(second, Site.KEY.print); assertEquals(106006L to null, engine.of("1")!!.let { it.version to it.left })
    }

    @Test fun `a repository with a wrong key loads nothing`() {
        // The list names one key, its files are signed with another.
        site.second("two", Site.SECOND, 106005, named = Site.KEY); engine.setRepo("one", false)
        engine.addRepo(second, Site.KEY.print)
        assertEquals(FaultKind.UNTRUSTED, fault { engine.popular(1, 1) }.kind); assertEquals(0, site.loaders.size)
        // Where another repository has it, that one's is used.
        engine.setRepo("one", true)
        assertEquals("Work A en", engine.popular(1, 1).items[0].title); assertEquals("one", engine.of("1")!!.repo)
    }

    @Test fun `a key that changes stops the repository until the reader looks again`() {
        site.second("two", Site.SECOND, 106005); val id = engine.addRepo(second, Site.SECOND.print).id
        site.second("two", Site.KEY, 106006)
        assertEquals("key-changed", engine.repos(refresh = true).last().error?.kind); assertEquals("one", engine.of("1")!!.repo); assertNull(engine.of("70"))
        assertEquals("one", site.engine { time }.of("1")!!.repo)
        // What was shown before does not count for the new one.
        assertEquals(RepoFault.KEY_CHANGED, fault { engine.addRepo(second, Site.SECOND.print) }.repo)
        assertEquals(Site.KEY.print, engine.lookRepo(second).key)
        assertNull(engine.addRepo(second, Site.KEY.print).error); assertEquals(id to 106006L, engine.of("1")!!.let { it.repo to it.version })
        engine.popular(1, 1)
    }

    @Test fun `links that are no repository`() {
        fun wrong(url: String) = fault { engine.lookRepo(url) }.repo
        assertEquals(RepoFault.NOT_A_REPO, wrong("${site.base}/nothing"))
        site.file("/page/index.pb", "<!DOCTYPE html><p>Hello".toByteArray()); assertEquals(RepoFault.NOT_A_REPO, wrong("${site.base}/page/index.pb"))
        site.file("/old/repo.json", """{"meta":{"name":"Old","signingKeyFingerprint":"${Site.KEY.print}"}}""".toByteArray()); assertEquals(RepoFault.NOT_A_REPO, wrong("${site.base}/old/repo.json"))
        site.file("/plain/index.pb", index("") { extension("a.b.c", 1) }); assertEquals(RepoFault.UNSIGNED, wrong("${site.base}/plain/index.pb"))
        site.other["/down/index.pb"] = { MockResponse(code = 503) }; assertEquals(RepoFault.NO_ANSWER, wrong("${site.base}/down/index.pb"))
        // (A machine that is tired is left alone for ten seconds.)
        assertEquals(FaultKind.LIMITED, fault { engine.lookRepo("${site.base}/old/index.min.json") }.kind); time += 11_000
        assertEquals(RepoFault.NO_ANSWER, wrong("http://127.0.0.1:1/index.pb"))
        // The older shape works too, without a name of its own.
        site.file("/old/index.min.json", """[{"name":"Tachiyomi: Tin","pkg":"one.example.tin","apk":"tin.apk","lang":"en","code":3,"version":"1.4.3","nsfw":0,"sources":[{"id":"90","lang":"en","name":"Tin","baseUrl":"https://tin.example"}]}]""".toByteArray())
        with(engine.lookRepo("${site.base}/old/index.min.json")) { assertEquals("Old", name); assertEquals(1, fresh) }
    }

    @Test fun `sites that wait for their reader`() {
        site.other["/api/popular"] = site::check
        assertTrue(engine.waiting().isEmpty())
        fault { engine.popular(1, 1) }; time += 1000; fault { engine.popular(2, 1) }
        val w = engine.waiting().single()
        assertEquals("127.0.0.1", w.host); assertEquals(listOf("1", "2"), w.sourceIds); assertEquals(1_000_000_000_000L, w.since); assertTrue(w.url.contains("/api/popular"))
        with(engine.site(1, w.url)) { assertTrue(waits); assertEquals("Test/1.0", ua) }
        // Another part of the site answers: it still waits for this one. Then it lets the reader through.
        engine.details(2, "/w/a").also { assertEquals(1, engine.waiting().size) }
        site.other["/api/popular"] = { r -> if (r.headers["Cookie"].orEmpty().contains("pass=yes")) MockResponse(body = """{"list":[],"more":false}""") else site.check(r) }
        engine.cookies(w.url, listOf("pass=yes; Path=/; Max-Age=600"))
        assertTrue(engine.waiting().isEmpty()); engine.popular(1, 1); assertFalse(engine.site(1, "").waits)
        engine.forgetSite("127.0.0.1"); assertEquals(FaultKind.NEEDS_PAGE, fault { engine.popular(1, 1) }.kind); assertEquals(1, engine.waiting().size)
        time += 25 * 3600 * 1000; assertTrue(engine.waiting().isEmpty())
    }

    @Test fun `a check in front of the pictures is met once`() {
        val pages = engine.pages(1, "/c/a1")
        site.other["/img/1.png"] = site::check
        fun show() = fault { engine.picture(engine.pictures.read(pages[0].src), object : app.kurokawa.manga.run.PictureSink { override fun begin(type: String, length: Long) {}; override fun write(bytes: ByteArray, n: Int) {} }) }.kind
        repeat(5) { assertEquals(FaultKind.NEEDS_PAGE, show()) }
        assertEquals(1, site.asked.count { it.url.encodedPath == "/img/1.png" }); assertEquals(listOf("1"), engine.waiting().single().sourceIds)
        engine.cookies(site.base, emptyList()); show(); assertEquals(2, site.asked.count { it.url.encodedPath == "/img/1.png" })
    }

    @Test fun `a site that asks for a pause gets it`() {
        site.other["/api/latest"] = { MockResponse.Builder().code(429).addHeader("Retry-After", "60").build() }
        assertEquals(60, fault { engine.latest(1, 1) }.retryAfter)
        site.other.clear(); val n = site.asked.size
        time += 20_000; with(fault { engine.latest(1, 1) }) { assertEquals(FaultKind.LIMITED, kind); assertEquals(40, retryAfter) }
        assertEquals(n, site.asked.size)
        time += 41_000; engine.latest(1, 1)
    }

    @Test fun `a site is asked two things at a time`() {
        val now = AtomicInteger(); val most = AtomicInteger()
        site.other["/api/latest"] = { most.accumulateAndGet(now.incrementAndGet(), ::maxOf); Thread.sleep(150); now.decrementAndGet(); MockResponse(body = """{"list":[],"more":false}""") }
        (1..6).map { thread { engine.latest(1, it) } }.forEach { it.join() }
        assertEquals(2, most.get()); assertEquals(6, site.asked.count { it.url.encodedPath == "/api/latest" })
    }

    @Test fun `a password stays here`() {
        engine.setPref(4, "login", JsonPrimitive("tin kettle"))
        val p = engine.prefs(4).associateBy { it.key }
        with(p.getValue("login")) { assertEquals(JsonPrimitive(""), value); assertEquals(true, secret); assertEquals(true, kept); assertNull(summary) }
        assertNull(p.getValue("server").secret)
        engine.setPref(4, "login", JsonPrimitive("")); assertEquals(false, engine.prefs(4).first { it.key == "login" }.kept)
    }
}
