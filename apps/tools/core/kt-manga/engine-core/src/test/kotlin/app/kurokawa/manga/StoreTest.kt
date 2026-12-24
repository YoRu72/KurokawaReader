package app.kurokawa.manga

import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.store.Downloader
import app.kurokawa.manga.store.ExtensionStore
import app.kurokawa.manga.store.Facts
import app.kurokawa.manga.store.Format
import app.kurokawa.manga.verify.Why
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okio.Buffer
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

class StoreTest {
    @TempDir lateinit var dir: File
    private val web = MockWebServer()
    private val files = HashMap<String, ByteArray>()
    private lateinit var downloader: Downloader

    @BeforeEach fun up() {
        web.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = files[request.url.encodedPath]?.let { MockResponse.Builder().body(Buffer().write(it)).build() } ?: MockResponse(code = 404)
        }
        web.start()
        downloader = Downloader(File(dir, "cache"), local = true)
    }

    @AfterEach fun down() { downloader.close(); web.close() }

    private fun publish(code: Long, key: Key = VerifierTest.mine, manifestCode: Long = code, extra: Map<String, ByteArray> = emptyMap()): ExtensionEntry {
        files["/one-$code.jar"] = key.signJar(VerifierTest.parts(manifestCode) + extra, File(dir, "made.jar")).readBytes()
        return VerifierTest.entry(VerifierTest.mine, code = code).copy(jar = "http://127.0.0.1:${web.port}/one-$code.jar", apk = null)
    }

    private fun store(check: (File) -> Why? = { null }) = ExtensionStore(File(dir, "extensions"), listOf(Format.JAR), downloader, hostCheck = check)
    private fun kind(run: () -> Unit) = assertThrows(Fault::class.java) { run() }.kind
    private fun here() = File(dir, "extensions/a.b.one").list().orEmpty().sorted()

    @Test fun `fetched once, updated, never put back`() {
        val five = publish(106005)
        assertEquals("one-106005.jar", store().ready(five).file.name)
        assertFalse(File(dir, "extensions/a.b.one/one-106005.jar").canWrite() && System.getProperty("user.name") != "root")
        store().ready(five)
        assertEquals(1, web.requestCount)
        val six = publish(106006)
        assertEquals(106006, store().ready(six).code); assertEquals(listOf("one-106005.jar.old", "one-106006.jar"), here())
        // A list that offers the older one again does not bring it back.
        assertEquals(106006, store().ready(five).code); assertEquals(2, web.requestCount)
    }

    @Test fun `a bad update leaves the working one`() {
        store().ready(publish(106005))
        val bad = publish(106006, key = VerifierTest.theirs)
        assertEquals(106005, store().ready(bad).code)
        files.clear()
        assertEquals(106005, store().ready(bad.copy(code = 106007)).code)
        assertEquals(listOf("one-106005.jar"), here())
    }

    @Test fun `a wrongly signed file is fetched once and not at every question`() {
        val s = store(); val bad = publish(106005, key = VerifierTest.theirs)
        repeat(3) { assertEquals(FaultKind.UNTRUSTED, kind { s.ready(bad) }) }
        assertEquals(1, web.requestCount); assertEquals(Why.UNTRUSTED, s.whyNot(bad)); assertEquals(emptyList<String>(), here())
        // The next version is another file, and an update like that takes nothing away from the one that works.
        val good = publish(106006); assertNull(s.whyNot(good)); assertEquals(106006, s.ready(good).code)
        val worse = publish(106007, key = VerifierTest.theirs); assertEquals(106006, s.ready(worse).code); assertNull(s.whyNot(worse)); assertEquals(106006, s.ready(worse).code)
    }

    @Test fun `the version before stays for two weeks, alone and unused`() {
        val folder = File(dir, "extensions/a.b.one"); val old = File(folder, "one-106006.jar.old")
        val first = publish(106005); store().ready(first); store().ready(publish(106006)); val seven = publish(106007); store().ready(seven)
        assertEquals(listOf("one-106006.jar.old", "one-106007.jar"), here()); assertEquals(106007L, store().installed(first)); assertTrue(System.currentTimeMillis() - old.lastModified() < 60_000)
        // The new one spoiled and out of reach: the old one is not taken instead, and a new copy of the same leaves it.
        val file = File(folder, "one-106007.jar"); file.setWritable(true); file.writeBytes(ByteArray(10)); val bytes = files.remove("/one-106007.jar")!!
        assertEquals(FaultKind.NETWORK, kind { store().ready(seven) }); assertNull(store().installed(seven)); assertEquals(listOf(old.name), here())
        files["/one-106007.jar"] = bytes; store().ready(seven); assertEquals(listOf(old.name, "one-106007.jar"), here())
        // Another repository's update is not this one's; its own repository gone, it goes too.
        val two = publish(106008).let { it.copy(repo = it.repo.copy(id = "two")) }; store().ready(two); assertEquals(listOf(old.name, "one-106007.jar", "two-106008.jar"), here())
        val day = 24 * 3600_000L; old.setWritable(true); old.setLastModified(System.currentTimeMillis() - 13 * day); store(); assertTrue(old.exists()); store().tidy(setOf("one", "two")); assertTrue(old.exists())
        old.setLastModified(System.currentTimeMillis() - 15 * day); store(); assertFalse(old.exists()); assertEquals(listOf("one-106007.jar", "two-106008.jar"), here())
        store().ready(publish(106009)); assertEquals(listOf("one-106007.jar.old", "one-106009.jar", "two-106008.jar"), here()); store().tidy(setOf("two")); assertEquals(listOf("two-106008.jar"), here())
    }

    @Test fun `a version that was refused is not set aside`() {
        store().ready(publish(106005)); newRules(); val s = store { if (it.name.startsWith("one-106005")) Why.NEEDS_BROWSER else null }
        assertEquals(FaultKind.UNSUPPORTED, kind { s.ready(publish(106005)) }); s.ready(publish(106006)); assertEquals(listOf("one-106006.jar"), here())
    }

    @Test fun `a file that cannot be read is not one that is wrongly signed`() {
        val e = publish(106005); store().ready(e); files.clear()
        // (A folder of its name: a disk that fails, for a test.)
        val f = File(dir, "extensions/a.b.one/one-106005.jar"); f.setWritable(true); f.delete(); f.mkdir()
        assertEquals(FaultKind.NETWORK, kind { store().ready(e) }); assertTrue(f.exists())
    }

    @Test fun `nothing unsigned is ever kept`() {
        assertEquals(FaultKind.UNTRUSTED, kind { store().ready(publish(106005, key = VerifierTest.theirs)) })
        assertEquals(FaultKind.UNTRUSTED, kind { store().ready(publish(106005, manifestCode = 106001)) })
        assertEquals(emptyList<String>(), here())
        files.clear(); assertEquals(FaultKind.NETWORK, kind { store().ready(VerifierTest.entry(VerifierTest.mine).copy(jar = "http://127.0.0.1:${web.port}/none.jar")) })
        assertEquals(FaultKind.UNTRUSTED, kind { store().ready(VerifierTest.entry(VerifierTest.mine).copy(jar = "http://one.example/one.jar")) })
        assertThrows(IllegalArgumentException::class.java) { store().ready(publish(106005).copy(pkg = "../../etc")) }
    }

    @Test fun `a file changed on the disk is fetched again`() {
        val e = publish(106005)
        val file = store().ready(e).file
        file.setWritable(true); file.writeBytes(file.readBytes().also { it[it.size / 2] = (it[it.size / 2] + 1).toByte() })
        assertEquals(106005, store().ready(e).code); assertEquals(2, web.requestCount)
        file.setWritable(true); file.writeBytes(ByteArray(10)); files.clear()
        assertEquals(FaultKind.NETWORK, kind { store().ready(e) })
    }

    @Test fun `one that passes checks by itself is refused, and says so from then on`() {
        val e = publish(106005, extra = mapOf("a/b/Solve.class" to "https://challenges.cloudflare.com/turnstile/v0/".toByteArray()))
        assertNull(store().whyNot(e))
        assertEquals(FaultKind.OWN_SOLVER, kind { store().ready(e) }); assertEquals(1, web.requestCount); assertEquals(emptyList<String>(), here())
        assertEquals(Why.OWN_SOLVER, store().whyNot(e)); assertEquals(FaultKind.OWN_SOLVER, kind { store().ready(e) }); assertEquals(1, web.requestCount)
        // A later version without it is welcome.
        val next = publish(106006)
        assertNull(store().whyNot(next)); assertEquals(106006, store().ready(next).code)
    }

    @Test fun `why an extension is left out before anybody tries`() {
        val e = VerifierTest.entry(VerifierTest.mine)
        assertEquals(Why.PHONE_ONLY, store().whyNot(e.copy(jar = null))); assertEquals(Why.LIB, store().whyNot(e.copy(lib = "1.7"))); assertNull(store().whyNot(e.copy(lib = "1.4")))
        val known = e.copy(pkg = "eu.kanade.tachiyomi.extension.ru.puremanga", repo = e.repo.copy(id = "keiyoushi"), code = 1)
        assertEquals(Why.OWN_SOLVER, store().whyNot(known))
        val p = publish(106005)
        assertEquals(FaultKind.UNSUPPORTED, kind { store { Why.NEEDS_BROWSER }.ready(p) }); assertEquals(Why.NEEDS_BROWSER, store().whyNot(p))
    }

    @Test fun `one that is known to pass checks is refused from every repository, and with a higher number too`() {
        val mine = publish(106005)
        for (name in listOf("en.comix", "zh.baozimanhua", "all.mangafire")) for (repo in listOf("keiyoushi", "felipegfa", "own0a1b2c3d4e5f")) for (code in listOf(1L, 106999L, Long.MAX_VALUE)) {
            val e = mine.copy(pkg = "eu.kanade.tachiyomi.extension.$name", repo = mine.repo.copy(id = repo), code = code)
            assertEquals(Why.OWN_SOLVER, store().whyNot(e), "$name $repo $code"); assertEquals(FaultKind.OWN_SOLVER, kind { store().ready(e) })
        }
        assertEquals(0, web.requestCount)
        assertNull(store().whyNot(mine.copy(pkg = "eu.kanade.tachiyomi.extension.en.comixextra")))
        val listed = ExtensionStore::class.java.getResource("/manga-refused.json")!!.readText()
        assertEquals(75, Regex("\"eu\\.kanade\\.tachiyomi\\.extension\\.").findAll(listed).count())
    }

    @Test fun `what is refused is the file that was looked at`() {
        store().ready(publish(106005))
        // New rules, no network: the old file is looked at again, and the new one is not blamed for it.
        val next = publish(106006); files.clear()
        newRules()
        assertEquals(FaultKind.NETWORK, kind { store { Why.NEEDS_BROWSER }.ready(next) })
        assertNull(store().whyNot(next)); assertEquals(Why.NEEDS_BROWSER, store().whyNot(next.copy(code = 106005)))
    }

    @Test fun `new rules do not lose one that left its list, nor does another repository's copy`() {
        val e = publish(106005); store().ready(e); files.clear()
        newRules()
        val left = store().kept(e.copy(code = 106009))!!; assertEquals(106005L to true, left.code to left.left); assertFalse(store().isReady(left)); assertEquals(106005, store().ready(left).code); assertTrue(store().isReady(left))
        val two = publish(106007).let { it.copy(repo = it.repo.copy(id = "two")) }; store().ready(two)
        assertEquals(listOf("one-106005.jar", "two-106007.jar"), here()); assertEquals(106005L, store().kept(e)?.code); assertEquals(106007L, store().kept(two)?.code)
        // What the new rules have against it counts for it too.
        newRules(); assertEquals(FaultKind.UNSUPPORTED, kind { store { Why.NEEDS_BROWSER }.ready(left) }); assertEquals(Why.NEEDS_BROWSER, store().whyNot(left))
    }

    @Test fun `an update that cannot be had is not tried at every question`() {
        val s = store(); s.ready(publish(106005)); val next = publish(106006); files.clear()
        assertFalse(s.isReady(next)); assertEquals(106005, s.ready(next).code); val n = web.requestCount
        assertEquals(106005, s.ready(next).code); assertTrue(s.isReady(next)); assertEquals(n, web.requestCount)
        assertEquals(106007, s.ready(publish(106007)).code)
    }

    private fun newRules() = File(dir, "extensions/state.json").run { val had = readText(); val was = "\"rules\":${ExtensionStore.RULES}"; assertTrue(was in had); writeText(had.replace(was, "\"rules\":1")) }

    @Test fun `a file that was found good is looked through once`() {
        val looked = ArrayList<String>(); val check = { f: File -> looked += f.name; null }
        val e = publish(106005)
        assertFalse(store(check).isReady(e)); store(check).ready(e); assertEquals(listOf("one-106005.jar.part"), looked); assertTrue(store(check).isReady(e))
        with(store(check).ready(e)) { assertEquals(listOf("a.b.one.One"), classes); assertEquals("1.6", lib); assertEquals(5000, bytes) }
        assertEquals(1, looked.size)
        // Another key, other rules: looked at again.
        files.clear(); val other = e.copy(repo = e.repo.copy(key = VerifierTest.theirs.print))
        assertFalse(store(check).isReady(other)); newRules(); assertFalse(store(check).isReady(e)); store(check).ready(e); assertEquals(2, looked.size)
        assertEquals(FaultKind.NETWORK, kind { store(check).ready(other) }); assertEquals(2, looked.size); assertEquals(emptyList<String>(), here())
    }

    @Test fun `what was learned is kept`() {
        val e = publish(106005)
        assertNull(store().facts(e, 1))
        store().learn(e, mapOf(1L to Facts(filters = true, prefs = false, latest = true)))
        assertEquals(Facts(true, false, true), store().facts(e, 1)); assertNull(store().facts(e, 2))
    }

    @Test fun `too large to be an extension`() {
        files["/big"] = ByteArray(5000)
        val to = File(dir, "big.jar.part")
        assertEquals(FaultKind.UNTRUSTED, kind { downloader.file("http://127.0.0.1:${web.port}/big", to, most = 4999) })
        downloader.file("http://127.0.0.1:${web.port}/big", to, most = 5000); assertTrue(to.length() == 5000L)
    }
}
