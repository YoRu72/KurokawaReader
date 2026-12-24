package app.kurokawa.manga.desk

import app.kurokawa.manga.verify.Why
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.TimeUnit
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import javax.tools.ToolProvider

class ProgramTest {
    @TempDir lateinit var dir: File

    /** An extension of [code], compiled against [phone] classes that only a phone has. */
    private fun extension(code: Map<String, String>, phone: Map<String, String> = emptyMap()): File {
        val src = File(dir, "src").apply { deleteRecursively(); mkdirs() }; val out = File(dir, "out").apply { deleteRecursively(); mkdirs() }
        val files = (code + phone).map { (name, text) -> File(src, name.replace('.', '/') + ".java").apply { parentFile.mkdirs(); writeText(text) }.path }
        check(ToolProvider.getSystemJavaCompiler().run(null, null, null, "-cp", System.getProperty("java.class.path"), "-d", out.path, *files.toTypedArray()) == 0)
        return File(dir, "x.jar").apply {
            ZipOutputStream(outputStream()).use { z ->
                fun put(name: String, bytes: ByteArray) { z.putNextEntry(ZipEntry(name)); z.write(bytes); z.closeEntry() }
                put("AndroidManifest.xml", """<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="a.b" android:versionCode="1" android:versionName="1.6.1"><uses-feature android:name="tachiyomi.extension"/><application><meta-data android:name="tachiyomi.extension.class" android:value=".One"/><meta-data android:name="tachiyomix.extensionLib" android:value="1.6"/></application></manifest>""".toByteArray())
                for (name in code.keys) put(name.replace('.', '/') + ".class", File(out, name.replace('.', '/') + ".class").readBytes())
            }
        }
    }

    @Test fun `what an extension wants and is not here is found without running it`() {
        val check = LinkCheck(javaClass.classLoader)
        val view = mapOf("android.webkit.WebView" to "package android.webkit; public class WebView { public void go() {} }")
        val fancy = mapOf("android.media.Fancy" to "package android.media; public class Fancy { public static int x; }")
        assertNull(check.reasonAgainst(extension(mapOf("a.b.One" to "package a.b; public class One { android.net.Uri u = android.net.Uri.parse(\"x\"); String s = \"a\" + u; }"))))
        assertEquals(Why.NEEDS_BROWSER, check.reasonAgainst(extension(mapOf("a.b.One" to "package a.b; public class One { Object o() { return new Two(); } }", "a.b.Two" to "package a.b; class Two { void f(android.webkit.WebView w) { w.go(); } }"), view)))
        assertEquals(Why.MISSING, check.reasonAgainst(extension(mapOf("a.b.One" to "package a.b; public class One { int o() { return android.media.Fancy.x; } }"), fancy)))
        // A screen for links opened on a phone is in nearly every extension, and nobody opens it here.
        assertNull(check.reasonAgainst(extension(mapOf("a.b.One" to "package a.b; public class One {}", "a.b.Screen" to "package a.b; class Screen { android.webkit.WebView w; int o() { return android.media.Fancy.x; } }"), view + fancy)))
        // A member that is missing in a class that is here.
        val f = extension(mapOf("a.b.One" to "package a.b; public class One { Object o(android.content.Context c) { return c.getPackageName(); } }"))
        assertEquals(emptySet<String>(), check.missing(f, listOf("a.b.One")))
    }

    private fun start(first: String): Process = ProcessBuilder(File(System.getProperty("java.home"), "bin/java").path, "-Djava.awt.headless=true", "-cp", System.getProperty("java.class.path"), "app.kurokawa.manga.desk.MainKt")
        .redirectError(File(dir, "said.txt")).start().also { it.outputStream.write((first + "\n").toByteArray()); it.outputStream.flush() }

    @Test fun `it says where it is, answers with the key only, and ends with the app`() {
        val key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
        val p = start("""{"data":${Json.encodeToString(File(dir, "data").path)},"cache":${Json.encodeToString(File(dir, "cache").path)},"ua":"Window/1.0","version":"0.28.0","code":28,"vault":"$key","repos":[]}""")
        try {
            val said = Json.parseToJsonElement(p.inputStream.bufferedReader().readLine()).jsonObject
            fun ask(path: String, key: String?): Int = (URI("http://127.0.0.1:${said.getValue("port").jsonPrimitive.content}$path").toURL().openConnection() as HttpURLConnection).run { key?.let { setRequestProperty("X-Key", it) }; responseCode }
            assertEquals(200, ask("/health", said.getValue("key").jsonPrimitive.content)); assertEquals(200, ask("/sources", said.getValue("key").jsonPrimitive.content)); assertEquals(403, ask("/health", null))
            p.outputStream.close()
            assertTrue(p.waitFor(5, TimeUnit.SECONDS)); assertEquals(0, p.exitValue())
        } finally { p.destroyForcibly() }
    }
}
