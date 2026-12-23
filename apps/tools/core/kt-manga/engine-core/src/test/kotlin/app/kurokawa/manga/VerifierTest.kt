package app.kurokawa.manga

import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.SourceEntry
import app.kurokawa.manga.index.Warning
import app.kurokawa.manga.run.JarLoader
import app.kurokawa.manga.verify.Archive
import app.kurokawa.manga.verify.Contents
import app.kurokawa.manga.verify.Verifier
import app.kurokawa.manga.verify.Why
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

class VerifierTest {
    @TempDir lateinit var dir: File
    private val verifier = Verifier()

    companion object {
        val mine by lazy { Key("Mine") }
        val theirs by lazy { Key("Theirs") }

        fun entry(key: Key, pkg: String = "a.b.one", code: Long = 106005, lib: String = "1.6") =
            ExtensionEntry(Repo("one", "https://repo.example/index.pb", key.print), "One", pkg, "https://f.example/one.jar", "https://f.example/one.apk", lib, code, "1.6.5", Warning.SAFE, listOf(SourceEntry(1, "One", "en", "https://one.example")))

        fun parts(code: Long = 106005) = linkedMapOf("AndroidManifest.xml" to manifest("a.b.one", code), "a/b/One.class" to ByteArray(5000) { it.toByte() }, "META-INF/one.kotlin_module" to ByteArray(20))
    }

    private fun refused(file: File, entry: ExtensionEntry = entry(mine), kind: FaultKind = FaultKind.UNTRUSTED) {
        val f = assertThrows(Fault::class.java) { verifier.check(file, entry) }
        assertEquals(kind, f.kind, f.message)
    }

    @Test fun `a JAR signed with the known key`() {
        val ok = verifier.check(mine.signJar(parts(), File(dir, "one.jar")), entry(mine))
        assertEquals(listOf("a.b.one.One"), ok.classes); assertEquals(106005, ok.code); assertEquals("1.6", ok.lib)
        refused(theirs.signJar(parts(), File(dir, "theirs.jar")))
        refused(zip(parts(), File(dir, "bare.jar")))
    }

    @Test fun `nothing may be added, changed or left unsigned`() {
        val signed = entries(mine.signJar(parts(), File(dir, "one.jar")))
        refused(zip(signed + ("a/b/Two.class" to ByteArray(9)), File(dir, "added.jar")))
        refused(zip(signed + ("META-INF/services/x" to ByteArray(9)), File(dir, "meta.jar")))
        refused(zip(signed + ("a/b/One.class" to signed.getValue("a/b/One.class").clone().also { it[4000] = 1 }), File(dir, "changed.jar")))
        refused(zip(signed + ("AndroidManifest.xml" to manifest("a.b.one", 106005, classes = "x.y.Z")), File(dir, "manifest.jar")))
        // Signed again by somebody else on top: what is new is not ours.
        refused(theirs.signJar(signed + ("a/b/Two.class" to ByteArray(9)), File(dir, "twice.jar")))
        refused(File(dir, "text.jar").apply { writeText("<html>404</html>") })
        refused(File(dir, "cut.jar").apply { writeBytes(File(dir, "one.jar").readBytes().copyOf(2000)) })
    }

    @Test fun `no other file rides along, and what was checked is what runs`() {
        val name = "app.kurokawa.manga.Src"; val own = VerifierTest::class.java.classLoader.getResourceAsStream("app/kurokawa/manga/Src.class")!!.readBytes()
        val signed = mine.signJar(parts() + mapOf("app/kurokawa/manga/Src.class" to own, "a/words.txt" to "tin".toByteArray(), "a/nothing" to ByteArray(0)), File(dir, "one.jar"))
        val inside = entries(signed)
        // The line nobody signs: more places to take classes from.
        val main = inside.getValue("META-INF/MANIFEST.MF").decodeToString()
        refused(zip(inside + ("META-INF/MANIFEST.MF" to main.replaceFirst("\r\n", "\r\nClass-Path: evil.jar\r\n").toByteArray()), File(dir, "path.jar")))
        // Read once: changed or gone afterwards, it is still what was checked.
        val ok = verifier.check(signed, entry(mine)); signed.writeText("somebody else's")
        val loader = JarLoader(ok.files, javaClass.classLoader)
        assertSame(loader, loader.loadClass(name).classLoader); assertNotSame(loader, loader.loadClass("app.kurokawa.manga.Fault").classLoader)
        assertEquals("tin", loader.getResourceAsStream("a/words.txt")!!.readBytes().decodeToString()); assertEquals(0, loader.getResource("a/nothing")!!.readBytes().size); assertNull(loader.getResource("a/none"))
        assertEquals(1, loader.getResources("a/words.txt").toList().size); assertThrows(ClassNotFoundException::class.java) { loader.loadClass("a.b.Three") }
        loader.close(); assertNull(loader.getResource("a/words.txt"))
    }

    @Test fun `an archive two readers could see two ways is refused`() {
        val good = zip(linkedMapOf("a" to "one".repeat(99).toByteArray(), "b" to ByteArray(0), "c/" to ByteArray(0)), File(dir, "a.zip")).readBytes()
        with(Archive(good)) { assertEquals(setOf("a", "b", "c/"), names); assertEquals(297, size); assertEquals("one".repeat(99), get("a")!!.decodeToString()); assertEquals(0, get("b")!!.size); assertNull(get("d")) }
        fun broken(b: ByteArray) = assertThrows(java.util.zip.ZipException::class.java) { Archive(b).let { z -> z.names.forEach { z[it] } } }
        val list = good.toString(Charsets.ISO_8859_1).indexOf("PK\u0001\u0002")
        fun with(at: Int, v: Int) = good.clone().also { it[at] = v.toByte() }
        broken(good + 0); broken(byteArrayOf(0) + good); broken(good.copyOf(good.size - 1)); broken(ByteArray(0)); broken(ByteArray(500))
        broken(with(30, 'x'.code)); broken(with(35, 1)); broken(with(list + 8, 1)); broken(with(list + 10, 9)); broken(with(list + 24, 1)); broken(with(list + 25, 9)); broken(with(list + 27, 0x80)); broken(with(list + 16, 1)); broken(with(list + 46, 'b'.code))
        broken(good.copyOf(list) + good.copyOfRange(good.size - 22, good.size))
    }

    @Test fun `an interrupted check is not a wrong signature`() {
        val jar = mine.signJar(parts(), File(dir, "one.jar")); val apk = mine.signApk(linkedMapOf("AndroidManifest.xml" to packedManifest("a.b.one", 106005), "classes.dex" to ByteArray(3000)), File(dir, "one.apk"))
        try { for (f in listOf(jar, apk)) { Thread.currentThread().interrupt(); assertEquals(106005, verifier.check(f, entry(mine)).code) } } finally { Thread.interrupted() }
        assertThrows(java.io.IOException::class.java) { verifier.check(File(dir, "gone.jar"), entry(mine)) }
    }

    @Test fun `the right key on the wrong extension`() {
        val file = mine.signJar(parts(), File(dir, "one.jar"))
        refused(file, entry(mine, pkg = "a.b.two"))
        // An old file handed out for the new version, and the other way round.
        refused(file, entry(mine, code = 106006)); refused(file, entry(mine, code = 106004))
        refused(mine.signJar(parts() + ("AndroidManifest.xml" to manifest("a.b.one", 106005, feature = "a.phone")), File(dir, "app.jar")))
        refused(mine.signJar(parts() + ("AndroidManifest.xml" to manifest("a.b.one", 106005, lib = "1.9")), File(dir, "new.jar")), kind = FaultKind.UNSUPPORTED)
        refused(mine.signJar(parts() + ("AndroidManifest.xml" to "<!DOCTYPE x [<!ENTITY a SYSTEM \"file:///etc/passwd\">]><manifest package=\"&a;\"/>".toByteArray()), File(dir, "dtd.jar")))
    }

    @Test fun `bounds`() {
        val file = mine.signJar(parts() + ("a/b/Big.class" to ByteArray(3_000_000)), File(dir, "one.jar"))
        verifier.check(file, entry(mine))
        assertThrows(Fault::class.java) { Verifier(mostBytes = 2_000_000).check(file, entry(mine)) }
        assertThrows(Fault::class.java) { Verifier(mostEntries = 3).check(file, entry(mine)) }
        refused(mine.signJar(parts() + ("../out.class" to ByteArray(3)), File(dir, "out.jar")))
    }

    @Test fun `an APK signed with the known key`() {
        val inside = linkedMapOf("AndroidManifest.xml" to packedManifest("a.b.one", 106005), "classes.dex" to ByteArray(3000) { it.toByte() })
        val file = mine.signApk(inside, File(dir, "one.apk"))
        val ok = verifier.check(file, entry(mine))
        assertEquals(listOf("a.b.one.One"), ok.classes); assertEquals("1.6", ok.lib)
        refused(theirs.signApk(inside, File(dir, "theirs.apk")))
        refused(zip(inside, File(dir, "bare.apk")))
        refused(File(dir, "changed.apk").apply { writeBytes(file.readBytes().also { it[it.size / 3] = (it[it.size / 3] + 1).toByte() }) })
        refused(file, entry(mine, code = 106006))
    }

    @Test fun `code that passes checks or loads code is noticed`() {
        // Wherever its code lies.
        for (n in listOf("res/One.class", "META-INF/One.class")) assertEquals(Why.OWN_SOLVER, Contents.reasonAgainst(zip(mapOf(n to "cf-turnstile".toByteArray()), File(dir, "hidden.jar")))?.first, n)
        fun why(text: String, name: String = "a/b/One.class") = Contents.reasonAgainst(zip(mapOf("x" to ByteArray(3), name to ("..." + text + "...").toByteArray()), File(dir, "c.jar")))?.first
        assertEquals(Why.OWN_SOLVER, why("https://challenges.cloudflare.com/Turnstile/v0/api.js"))
        assertEquals(Why.OWN_SOLVER, why("FlareSolverr")); assertEquals(Why.OWN_SOLVER, why("https://docs.opencv.org/4.5.0/opencv.js")); assertEquals(Why.OWN_SOLVER, why("aws-waf-token"))
        // Every other kind of check the same: proofs of work, sliders, and the services that pass them for money.
        for (x in listOf("/.within.website/x/cmd/anubis/api/pass-challenge", "gatekeeper-pow-v1:", "_basedflare_pow", "geetest_validate", "frc-captcha-solution", "https://api.capmonster.cloud", "nopecha")) assertEquals(Why.OWN_SOLVER, why(x), x)
        // One that a site made itself: a hash, its zeros, and what they are for; any two of them have other uses.
        assertEquals(Why.OWN_SOLVER, why("SHA-256 challenge java/lang/Integer numberOfLeadingZeros")); assertNull(why("SHA-256 challenge")); assertNull(why("numberOfLeadingZeros SHA-256"))
        // One that only says «open the site» when it meets a check does nothing of the kind.
        assertNull(why("anubis_challenge /.lsrecap/recaptcha Open the site and pass its verification"))
        assertEquals(Why.OWN_NETWORK, why("Lorg/chromium/net/CronetEngine;"))
        assertEquals(Why.OWN_LOADER, why("dalvik/system/DexClassLoader", "classes.dex"))
        assertEquals(Why.OWN_SOLVER, why("cf-turnstile-response dalvik/system/DexClassLoader"))
        assertNull(why("https://one.example/api")); assertNull(why("flaresolverr", "res/raw/note.txt"))
    }

    @Test fun `code that reaches past the client it is given is noticed, and not refused`() {
        fun made(type: String) = VerifierTest::class.java.classLoader.getResourceAsStream("$type.class")!!.readBytes()
        fun look(vararg parts: Pair<String, ByteArray>) = Contents.look(zip(mapOf(*parts), File(dir, "r.jar")))
        // Two classes of these tests: one starts a program, one does nothing of the kind.
        with(look("a/Key.class" to made("app/kurokawa/manga/Key"))) { assertTrue(reaches); assertNull(against) }
        assertFalse(look("a/Site.class" to made("app/kurokawa/manga/Src"), "note.txt" to "java/net/Socket".toByteArray()).reaches)
        assertTrue(look("a/Cut.class" to made("app/kurokawa/manga/Src").copyOf(300)).reaches)
        // The same in a phone's file.
        assertTrue(look("classes.dex" to dex("Ljava/net/URL;" to "openStream")).reaches); assertTrue(look("classes2.dex" to dex("Ljava/net/Socket;" to "close")).reaches); assertTrue(look("classes.dex" to dex("La/b;" to "defineClass")).reaches)
        assertFalse(look("classes.dex" to dex("Ljava/net/URL;" to "getHost", "Ljava/lang/System;" to "nanoTime")).reaches)
    }

    /** The tables of a DEX file that say which methods it calls, and nothing else. */
    private fun dex(vararg calls: Pair<String, String>): ByteArray {
        val texts = calls.flatMap { listOf(it.first, it.second) }
        val b = java.nio.ByteBuffer.allocate(4000).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        val strings = 0x70; val types = strings + 4 * texts.size; val methods = types + 4 * calls.size
        b.put("dex\n035\u0000".toByteArray()); b.putInt(0x38, texts.size).putInt(0x3c, strings).putInt(0x40, calls.size).putInt(0x44, types).putInt(0x58, calls.size).putInt(0x5c, methods)
        var at = methods + 8 * calls.size
        texts.forEachIndexed { i, t -> b.putInt(strings + 4 * i, at); b.put(at++, t.length.toByte()); t.forEach { b.put(at++, it.code.toByte()) }; b.put(at++, 0) }
        calls.indices.forEach { b.putInt(types + 4 * it, 2 * it).putShort(methods + 8 * it, it.toShort()).putInt(methods + 8 * it + 4, 2 * it + 1) }
        return b.array()
    }

    /** With published files at hand (KT_MANGA_SAMPLES: folders of jar and apk files, KT_MANGA_INDEXES as in IndexTest). Nothing in them is run. */
    @Test fun `the published files`() {
        val dir = System.getenv("KT_MANGA_SAMPLES")?.let(::File); val lists = System.getenv("KT_MANGA_INDEXES")?.let(::File)
        assumeTrue(dir != null && lists != null)
        val all = Repo.builtIn().flatMap { r -> IndexReader { url -> (if (url.endsWith("/repo.json")) File(lists, "${r.id}-repo.json") else File(lists, "${r.id}." + url.substringAfterLast('.'))).readBytes() }.read(r) }.groupBy { it.pkg }
        var good = 0; var classes = 0
        fun made(v: app.kurokawa.manga.verify.Verified) { if (v.file.extension == "jar") JarLoader(v.files, javaClass.classLoader).use { l -> v.classes.forEach { assertSame(l, Class.forName(it, false, l).classLoader); classes++ } } }
        val why = HashMap<String, MutableList<String>>()
        for (f in dir!!.walkTopDown().filter { it.isFile && (it.extension == "jar" || it.extension == "apk") }) {
            val said = all.values.flatten().filter { f.name.startsWith(it.pkg) || it.pkg.endsWith(f.name.substringAfter('-').substringBeforeLast('.').substringBefore("-v")) || it.pkg.endsWith("." + f.nameWithoutExtension) }.map { e -> runCatching { made(verifier.check(f, e)); null }.getOrElse { it.toString() } }
            if (said.any { it == null }) good++ else println("note ${f.name}: ${said.firstOrNull() ?: "not in a list"}")
            val look = Contents.look(f); if (look.reaches) why.getOrPut("reaches out") { ArrayList() } += f.nameWithoutExtension.substringAfter("extension.")
            look.against?.let { (w, mark) -> why.getOrPut("${w.wire} $mark") { ArrayList() } += f.nameWithoutExtension.substringAfter("extension.") }
        }
        println("note $good files hold, of the JARs $classes classes were made and none started"); why.forEach { (k, v) -> println("note $k: $v") }
        assertTrue(good > 0)
    }
}
