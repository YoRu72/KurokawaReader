package app.kurokawa.manga

import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.SourceEntry
import app.kurokawa.manga.index.Warning
import app.kurokawa.manga.verify.Contents
import app.kurokawa.manga.verify.Verifier
import app.kurokawa.manga.verify.Why
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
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
        fun why(text: String, name: String = "a/b/One.class") = Contents.reasonAgainst(zip(mapOf("x" to ByteArray(3), name to ("..." + text + "...").toByteArray()), File(dir, "c.jar")))?.first
        assertEquals(Why.OWN_SOLVER, why("https://challenges.cloudflare.com/Turnstile/v0/api.js"))
        assertEquals(Why.OWN_SOLVER, why("FlareSolverr"))
        assertEquals(Why.OWN_NETWORK, why("Lorg/chromium/net/CronetEngine;"))
        assertEquals(Why.OWN_LOADER, why("dalvik/system/DexClassLoader", "classes.dex"))
        assertEquals(Why.OWN_SOLVER, why("cf-turnstile-response dalvik/system/DexClassLoader"))
        assertNull(why("https://one.example/api")); assertNull(why("flaresolverr", "res/raw/note.txt"))
    }

    /** With published files at hand (KT_MANGA_SAMPLES: folders of jar and apk files, KT_MANGA_INDEXES as in IndexTest). Nothing in them is run. */
    @Test fun `the published files`() {
        val dir = System.getenv("KT_MANGA_SAMPLES")?.let(::File); val lists = System.getenv("KT_MANGA_INDEXES")?.let(::File)
        assumeTrue(dir != null && lists != null)
        val all = Repo.builtIn().flatMap { r -> IndexReader { url -> (if (url.endsWith("/repo.json")) File(lists, "${r.id}-repo.json") else File(lists, "${r.id}." + url.substringAfterLast('.'))).readBytes() }.read(r) }.groupBy { it.pkg }
        var good = 0
        val why = HashMap<String, MutableList<String>>()
        for (f in dir!!.walkTopDown().filter { it.isFile && (it.extension == "jar" || it.extension == "apk") }) {
            val said = all.values.flatten().filter { f.name.startsWith(it.pkg) || it.pkg.endsWith(f.name.substringAfter('-').substringBeforeLast('.').substringBefore("-v")) || it.pkg.endsWith("." + f.nameWithoutExtension) }.map { e -> runCatching { verifier.check(f, e); null }.getOrElse { it.message } }
            if (said.any { it == null }) good++ else println("note ${f.name}: ${said.firstOrNull() ?: "not in a list"}")
            Contents.reasonAgainst(f)?.let { (w, mark) -> why.getOrPut("${w.wire} $mark") { ArrayList() } += f.nameWithoutExtension.substringAfter("extension.") }
        }
        println("note $good files hold"); why.forEach { (k, v) -> println("note $k: $v") }
        assertTrue(good > 0)
    }
}
