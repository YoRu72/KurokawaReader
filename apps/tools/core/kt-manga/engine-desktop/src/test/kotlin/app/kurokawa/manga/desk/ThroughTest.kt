package app.kurokawa.manga.desk

import eu.kanade.tachiyomi.network.NetworkHelper
import okhttp3.Credentials
import okhttp3.Request
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.IOException
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

class ThroughTest {
    /** A proxy as the app's own (kt-core dohproxy.rs): it wants its password, and refuses with 407. */
    private class Small(private val password: String) : AutoCloseable {
        private val server = ServerSocket(0)
        val at = "http://127.0.0.1:${server.localPort}"
        val heads = CopyOnWriteArrayList<List<String>>()
        init {
            thread(isDaemon = true) {
                while (true) {
                    val c = try { server.accept() } catch (_: IOException) { break }
                    c.use {
                        val from = c.getInputStream().bufferedReader()
                        val head = generateSequence { from.readLine() }.takeWhile { it.isNotEmpty() }.toList()
                        heads += head
                        val let = "Proxy-Authorization: ${Credentials.basic("app", password)}" in head
                        val says = if (let) "200 OK" else "407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=\"kt\""
                        c.getOutputStream().write("HTTP/1.1 $says\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".toByteArray())
                    }
                }
            }
        }
        override fun close() = server.close()
    }

    private fun client(dir: File, through: Through?) = DeskHost(dir, File(dir, "cache"), 1, "1", "ua", "app.test", through = through).let { NetworkHelper(it.context, it.userAgent, reach = it::reach).client }

    @Test fun `with the reader's DNS choice the app looks the names up, not this program`(@TempDir dir: File) = Small("secret").use { p ->
        // (A name that no DNS knows: an answer means that nobody here asked for it.)
        val ask = Request.Builder().url("http://site.invalid/a").build()
        client(dir, Through(p.at, "app", "secret")).newCall(ask).execute().use { assertEquals("ok", it.body.string()) }
        assertTrue(p.heads.all { it.first() == "GET http://site.invalid/a HTTP/1.1" }, p.heads.toString())
        // A secure site is reached by the proxy too, with the password in the first question.
        p.heads.clear()
        assertThrows(IOException::class.java) { client(dir, Through(p.at, "app", "secret")).newCall(Request.Builder().url("https://site.invalid/").build()).execute() }
        assertEquals("CONNECT site.invalid:443 HTTP/1.1", p.heads.first().first())
        assertTrue(p.heads.first().any { it.startsWith("Proxy-Authorization: Basic ") })
    }

    @Test fun `a wrong password is not tried for ever, and without the choice nobody is between`(@TempDir dir: File) = Small("secret").use { p ->
        val ask = Request.Builder().url("http://site.invalid/a").build()
        client(dir, Through(p.at, "app", "wrong")).newCall(ask).execute().use { assertEquals(407, it.code) }
        assertEquals(2, p.heads.size)
        assertThrows(IOException::class.java) { client(dir, null).newCall(ask).execute() }
        assertEquals(2, p.heads.size)
    }
}
