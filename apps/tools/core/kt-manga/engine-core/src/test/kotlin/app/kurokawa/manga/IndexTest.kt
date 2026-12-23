package app.kurokawa.manga

import app.kurokawa.manga.index.Catalogue
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.SourceEntry
import app.kurokawa.manga.index.Warning
import app.kurokawa.manga.store.IndexStore
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors

class IndexTest {
    private val key = "ab".repeat(32)
    private val other = "cd".repeat(32)
    private val repo = Repo("one", "https://repo.example/index.pb", key, first = true)

    private fun read(repo: Repo, files: Map<String, ByteArray>) = IndexReader { url -> files[url] ?: throw IOException("404 $url") }.read(repo)

    @Test fun `the six built-in repositories, each with its own key`() {
        val all = Repo.builtIn()
        assertEquals(listOf("keiyoushi", "felipegfa", "mojuru", "littlesurvival", "suwayomi", "kareadita"), all.map { it.id })
        assertEquals(6, all.map { it.key }.toSet().size)
        assertTrue(all.all { it.index.startsWith("https://raw.githubusercontent.com/") })
        assertEquals(listOf("suwayomi", "kareadita"), all.filter { it.ownServer }.map { it.id })
        assertEquals(listOf("keiyoushi"), all.filter { it.first }.map { it.id })
    }

    @Test fun `reads the packed list`() {
        val list = read(repo, mapOf(repo.index to index(key.uppercase()) {
            extension("a.b.one", 106004, name = "One", warning = 3, sources = listOf(Src(6172938124938124321, "One", "en"), Src(-5, "One", "ja")))
            extension("a.b.two", 104003, lib = "1.4", warning = 0, jar = null, apk = "https://files.example/two.apk", sources = listOf(Src(9)))
        }))
        assertEquals(2, list.size)
        val (one, two) = list
        assertEquals("One", one.name); assertEquals(106004, one.code); assertEquals("1.6", one.lib); assertEquals("1.6.4", one.version); assertEquals(Warning.ADULT, one.warning)
        assertEquals("https://files.example/a.b.one.jar", one.jar); assertNull(one.apk)
        assertEquals(listOf(6172938124938124321L, -5L), one.sources.map { it.id }); assertEquals(listOf("en", "ja"), one.sources.map { it.lang })
        assertEquals("https://files.example/two.apk", two.apk); assertNull(two.jar); assertEquals(Warning.SAFE, two.warning)
    }

    @Test fun `follows a list kept in another file, and the JSON form`() {
        val far = "https://repo.example/list.pb"
        val head = Proto().apply { text(1, "R"); text(3, key); text(102, far) }.done()
        val body = Proto().apply { extension("a.b.one", 106001) }.done()
        assertEquals(listOf("a.b.one"), read(repo, mapOf(repo.index to head, far to gzip(body))).map { it.pkg })
        val json = """{"name":"R","badgeLabel":"R","signingKey":"$key","contact":{"website":""},"extensionList":{"extensions":[
            {"name":"J","packageName":"a.b.j","resources":{"apkUrl":"https://f.example/j.apk","iconUrl":""},"extensionLib":"1.6","versionCode":106002,"versionName":"1.6.2","contentWarning":"CONTENT_WARNING_MIXED",
             "sources":[{"id":7,"name":"J","language":"ko","homeUrl":"https://j.example","mirrorUrls":[]}]}]}}"""
        val j = read(repo, mapOf(repo.index to json.toByteArray())).single()
        assertEquals("a.b.j", j.pkg); assertEquals(Warning.MIXED, j.warning); assertEquals("ko", j.sources.single().lang); assertNull(j.jar)
    }

    @Test fun `reads the older list with its key beside it`() {
        val r = Repo("old", "https://repo.example/x/index.min.json", key)
        val list = """[{"name":"Tachiyomi: Shelf","pkg":"a.b.shelf","apk":"shelf-v1.4.4.apk","lang":"all","code":4,"version":"1.4.4","nsfw":1,"sources":[{"name":"Shelf","lang":"all","id":"3","baseUrl":""}]}]"""
        fun files(k: String) = mapOf(r.index to list.toByteArray(), "https://repo.example/x/repo.json" to """{"meta":{"name":"R","website":"","signingKeyFingerprint":"$k"}}""".toByteArray())
        val e = read(r, files(key)).single()
        assertEquals("Shelf", e.name); assertEquals("https://repo.example/x/apk/shelf-v1.4.4.apk", e.apk); assertEquals("1.4", e.lib); assertEquals(Warning.ADULT, e.warning); assertEquals(3L, e.sources.single().id)
        assertEquals(FaultKind.UNTRUSTED, assertThrows(Fault::class.java) { read(r, files(other)) }.kind)
        assertThrows(IOException::class.java) { read(r, files(key) - "https://repo.example/x/repo.json") }
    }

    @Test fun `a list that names another key is refused, a broken one is an error`() {
        assertEquals(FaultKind.UNTRUSTED, assertThrows(Fault::class.java) { read(repo, mapOf(repo.index to index(other) { extension("a.b.one", 1) })) }.kind)
        assertEquals(FaultKind.UNTRUSTED, assertThrows(Fault::class.java) { read(repo, mapOf(repo.index to index("") { extension("a.b.one", 1) })) }.kind)
        for (bad in listOf("", "<html>no</html>", "{\"a\":1}")) {
            assertEquals(FaultKind.SOURCE_ERROR, assertThrows(Fault::class.java) { read(repo, mapOf(repo.index to bad.toByteArray())) }.kind.takeUnless { it == FaultKind.UNTRUSTED } ?: FaultKind.SOURCE_ERROR, bad)
        }
    }

    @Test fun `an address that is not a web address is not taken`() {
        val e = read(repo, mapOf(repo.index to index(key) { extension("a.b.one", 1, jar = "file:///etc/passwd", apk = "http://files.example/x.apk") })).single()
        assertNull(e.jar); assertNull(e.apk)
    }

    private fun entry(repo: Repo, pkg: String, code: Long, lib: String = "1.6", vararg ids: Long) =
        read(repo, mapOf(repo.index to index(repo.key) { extension(pkg, code, lib = lib, sources = ids.map { Src(it) }) })).single()

    @Test fun `one extension per package`() {
        val two = Repo("two", "https://two.example/index.pb", other)
        val three = Repo("three", "https://three.example/index.pb", "ef".repeat(32))
        fun best(vararg e: ExtensionEntry) = Catalogue(listOf(e.toList())).extensions.single().let { "${it.repo.id} ${it.code}" }
        // The older generation only where nothing newer of the same package is there, wherever it is listed and whatever its number.
        assertEquals("two 5", best(entry(repo, "a.b.x", 900, "1.4", 1), entry(two, "a.b.x", 5, "1.6", 1)))
        assertEquals("two 5", best(entry(two, "a.b.x", 5, "1.6", 1), entry(repo, "a.b.x", 900, "1.4", 1)))
        assertEquals("two 7", best(entry(two, "a.b.x", 7, "1.4", 1)))
        // Then the first repository, then the higher version.
        assertEquals("one 5", best(entry(two, "a.b.x", 9, "1.6", 1), entry(repo, "a.b.x", 5, "1.6", 1)))
        assertEquals("three 9", best(entry(two, "a.b.x", 5, "1.6", 1), entry(three, "a.b.x", 9, "1.6", 1)))
        // Classes from the future lose to what can run.
        assertEquals("two 5", best(entry(repo, "a.b.x", 9, "1.9", 1), entry(two, "a.b.x", 5, "1.6", 1)))
    }

    @Test fun `one owner per source`() {
        val two = Repo("two", "https://two.example/index.pb", other)
        val c = Catalogue(listOf(listOf(entry(repo, "a.b.x", 1, "1.6", 1, 2)), listOf(entry(two, "a.b.y", 1, "1.6", 2, 3), entry(two, "a.b.z", 1, "1.6", 1))))
        assertEquals("a.b.x", c.of(2)?.pkg); assertEquals("a.b.y", c.of(3)?.pkg)
        assertEquals(listOf(3L), c.extensions[1].sources.map { it.id })
        assertEquals(2, c.extensions.size)
        assertNull(c.of(4))
    }

    @Test fun `sources that read the reader's own server`() {
        for (home in listOf("", "http://127.0.0.1:4567", "http://localhost:8080/", "smb://127.0.0.1", "http://192.168.1.10", "http://10.0.0.2:80", "http://172.20.0.1", "http://nas.local", "http://[::1]:80")) assertTrue(ExtensionEntry.atHome(home), home)
        for (home in listOf("https://one.example", "https://10manga.example", "https://localhost.example.com", "http://172.200.0.1")) assertFalse(ExtensionEntry.atHome(home), home)
        assertTrue(entry(Repo("mine", "https://m.example/i.pb", key, ownServer = true), "a.b.x", 1, "1.6", 1).ownServer)
    }

    @Test fun `lists are kept, a bad answer never replaces a good one`(@TempDir dir: File) {
        val threads = Executors.newCachedThreadPool()
        try {
            var time = 1_000_000_000_000L
            var answer: () -> ByteArray = { index(key) { extension("a.b.one", 5) } }
            fun store() = IndexStore(dir, listOf(repo), IndexReader { answer() }, threads) { time }
            val s = store()
            assertTrue(s.isEmpty()); assertTrue(s.wantsRefresh())
            s.refresh()
            assertEquals(5, s.catalogue().of(1)?.code); assertFalse(s.wantsRefresh())
            for ((kind, bad) in listOf<Pair<FaultKind, () -> ByteArray>>(FaultKind.NETWORK to { throw IOException("down") }, FaultKind.SOURCE_ERROR to { index(key) {} })) {
                answer = bad
                s.refresh(force = true)
                assertEquals(kind, s.states().single().fault?.kind)
                assertEquals(5, s.catalogue().of(1)?.code)
            }
            // Signed by somebody else: nothing of it is offered until the list is what it was, also after a restart.
            answer = { index(other) { extension("a.b.one", 9) } }
            s.refresh(force = true)
            assertEquals(FaultKind.UNTRUSTED, s.states().single().fault?.kind); assertNull(s.catalogue().of(1)); assertEquals(1, s.states().single().count)
            store().let { assertNull(it.catalogue().of(1)); assertEquals(RepoFault.KEY_CHANGED, it.states().single().fault?.repo) }
            answer = { index(key) { extension("a.b.one", 5) } }
            s.refresh(force = true); assertEquals(5, s.catalogue().of(1)?.code)
            // Another run of the app: there without asking, and asked again after a day.
            val again = store()
            assertEquals("a.b.one", again.catalogue().of(1)?.pkg); assertNull(again.states().single().fault)
            answer = { index(key) { extension("a.b.one", 6) } }
            again.refresh(); assertEquals(5, again.catalogue().of(1)?.code)
            time += 25 * 3600 * 1000
            assertTrue(again.wantsRefresh()); again.refresh(); assertEquals(6, again.catalogue().of(1)?.code)
            // An app that trusts another key now does not offer what the old key signed.
            assertTrue(IndexStore(dir, listOf(repo.copy(key = other)), IndexReader { answer() }, threads).isEmpty())
        } finally { threads.shutdownNow() }
    }

    @Test fun `a list that has lost most of its extensions is looked at twice`(@TempDir dir: File) {
        val threads = Executors.newCachedThreadPool()
        try {
            var time = 1_000_000_000_000L; val hour = 3600 * 1000L
            var n = 60
            val s = IndexStore(dir, listOf(repo), IndexReader { index(key) { repeat(n) { extension("a.b.x$it", 5, sources = listOf(Src(it + 1L))) } } }, threads) { time }
            fun here() = s.catalogue().extensions.size
            s.refresh(); assertEquals(60, here())
            // The half and twenty: less is only what happens.
            n = 30; s.refresh(force = true); assertEquals(30, here())
            n = 10; s.refresh(force = true); assertEquals(10, here())
            n = 60; s.refresh(force = true); n = 20; s.refresh(force = true)
            assertEquals(60, here()); assertFalse(s.wantsRefresh())
            // Asked again in between, it is still the first look that counts; and one that is whole again was never short.
            time += 6 * hour; s.refresh(force = true); assertEquals(60, here())
            n = 60; s.refresh(force = true); time += 7 * hour; assertFalse(s.wantsRefresh())
            n = 20; s.refresh(force = true); assertEquals(60, here())
            val again = IndexStore(dir, listOf(repo), IndexReader { index(key) { repeat(n) { extension("a.b.x$it", 5, sources = listOf(Src(it + 1L))) } } }, threads) { time }
            assertEquals(60, again.catalogue().extensions.size); assertFalse(again.wantsRefresh())
            time += 12 * hour; assertTrue(again.wantsRefresh()); again.refresh(); assertEquals(20, again.catalogue().extensions.size)
        } finally { threads.shutdownNow() }
    }

    @Test fun `a clock that was a year ahead does not keep a list for a year`(@TempDir dir: File) {
        val threads = Executors.newCachedThreadPool()
        try {
            var time = 1_000_000_000_000L; val year = 365 * 24 * 3600 * 1000L
            val s = IndexStore(dir, listOf(repo), IndexReader { index(key) { extension("a.b.one", 5) } }, threads) { time }
            time += year; s.refresh(); assertFalse(s.wantsRefresh())
            time -= year; assertTrue(s.wantsRefresh()); s.refresh(); assertFalse(s.wantsRefresh())
        } finally { threads.shutdownNow() }
    }

    @Test fun `a source belongs to who lists it, then to who had it, then to who came later`() {
        fun one(id: String, pkg: String, late: Boolean = false, left: Boolean = false) = ExtensionEntry(repo.copy(id = id), pkg, pkg, "https://x/$pkg.jar", null, "1.6", 5, "1.6.5", Warning.SAFE, listOf(SourceEntry(7, "Seven", "en", "https://x.example")), late = late, left = left)
        val left = one("one", "a.b.old", left = true); val late = one("own1", "a.b.sly", late = true); val listed = one("own2", "a.b.new")
        assertEquals("a.b.new", Catalogue(listOf(listOf(left), listOf(late), listOf(listed))).of(7)?.pkg)
        assertEquals("a.b.old", Catalogue(listOf(listOf(late), listOf(left))).of(7)?.pkg)
    }

    @Test fun `a source in two packages is the one's that the reader added`(@TempDir dir: File) {
        fun one(r: Repo, pkg: String, vararg ids: Long, late: Boolean = false) = ExtensionEntry(r, pkg, pkg, "https://x/$pkg.jar", null, "1.6", 5, "1.6.5", Warning.SAFE, ids.map { SourceEntry(it, "S$it", "en", "https://x.example") }, late = late)
        val mine = repo.copy(id = "own1", builtIn = false); val lists = listOf(listOf(one(repo, "a.b.first", 7, 8)), listOf(one(mine, "c.d.mine", 7)))
        val c = Catalogue(lists)
        assertEquals("c.d.mine", c.of(7)?.pkg); assertEquals("a.b.first", c.of(8)?.pkg)
        // The list stays in the order of the repositories, and nothing is in it twice.
        assertEquals(listOf("a.b.first" to listOf(8L), "c.d.mine" to listOf(7L)), c.extensions.map { e -> e.pkg to e.sources.map { it.id } })
        // Not when it cannot be used here, when its file is not what its repository vouches for, when it came later, or when the reader wants the other.
        assertEquals("a.b.first", Catalogue(lists) { it.pkg == "a.b.first" }.of(7)?.pkg)
        assertEquals("a.b.first", Catalogue(lists, bad = { it.pkg == "c.d.mine" }) { true }.of(7)?.pkg)
        assertEquals("a.b.first", Catalogue(listOf(lists[0], listOf(one(mine, "c.d.mine", 7, late = true)))).of(7)?.pkg)
        assertEquals("a.b.first", Catalogue(lists, mapOf("a.b.first" to "one")).of(7)?.pkg)

        // Said before it is added, and left alone when the reader says so.
        val threads = Executors.newCachedThreadPool()
        try {
            val url = "https://mine.example/index.pb"
            val s = IndexStore(dir, listOf(repo), IndexReader { u -> if (u == url) index(other) { extension("c.d.mine", 5, sources = listOf(Src(1))); extension("c.d.more", 5, sources = listOf(Src(2))) } else index(key) { extension("a.b.one", 5) } }, threads)
            s.refresh(); assertEquals("a.b.one", s.catalogue().of(1)?.pkg)
            assertEquals(listOf("c.d.mine"), s.replaced(s.look(url)).map { it.pkg })
            s.add(url, other, replace = false); assertEquals("a.b.one", s.catalogue().of(1)?.pkg); assertEquals("c.d.more", s.catalogue().of(2)?.pkg)
            s.add(url, other); assertEquals("c.d.mine", s.catalogue().of(1)?.pkg); assertEquals(1, s.replaced(s.look(url)).size)
        } finally { threads.shutdownNow() }
    }

    @Test fun `what is no name of a package is not in the list`() {
        val l = IndexReader { index(key) { extension("../../etc", 5); extension("one", 5, sources = listOf(Src(2))); extension("a.b.one", 5, sources = listOf(Src(3))) } }.read(repo)
        assertEquals(listOf("a.b.one"), l.map { it.pkg })
    }

    /** With copies of the published lists at hand (KT_MANGA_INDEXES: a folder of <id>.pb|json and <id>-repo.json). */
    @Test fun `the published lists`() {
        val dir = System.getenv("KT_MANGA_INDEXES")?.let(::File)
        assumeTrue(dir != null)
        val reader = { r: Repo -> IndexReader { url -> (if (url.endsWith("/repo.json")) File(dir, "${r.id}-repo.json") else File(dir, "${r.id}." + url.substringAfterLast('.'))).readBytes() } }
        val lists = Repo.builtIn().map { reader(it).read(it) }
        Repo.builtIn().zip(lists).forEach { (r, l) -> println("${r.id}: ${l.size} extensions, ${l.sumOf { it.sources.size }} sources, ${l.count { it.lib == "1.4" }} older") }
        val c = Catalogue(lists)
        println("merged: ${c.extensions.size} extensions, ${c.extensions.sumOf { it.sources.size }} sources, by ${c.extensions.groupingBy { it.repo.id + " " + it.lib }.eachCount()}")
        println("own server: ${c.extensions.filter { it.ownServer }.map { it.pkg.substringAfter("extension.") }}")
        assertNotNull(c.extensions.firstOrNull { it.repo.id == "keiyoushi" })
        assertTrue(c.extensions.none { it.lib == "1.4" && lists.flatten().any { o -> o.pkg == it.pkg && o.lib == "1.6" } })
    }
}
