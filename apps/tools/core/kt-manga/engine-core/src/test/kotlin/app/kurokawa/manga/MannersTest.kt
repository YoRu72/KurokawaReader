package app.kurokawa.manga

import android.app.Application
import app.kurokawa.manga.desk.DeskContext
import app.kurokawa.manga.net.BusyException
import app.kurokawa.manga.net.Manners
import app.kurokawa.manga.net.Places
import app.kurokawa.manga.net.age
import app.kurokawa.manga.run.Sites
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.network.interceptor.rateLimit
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.Headers.Companion.headersOf
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.net.InetAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlin.time.Duration.Companion.milliseconds

class MannersTest {
    @TempDir lateinit var dir: File

    @Test fun `which addresses are one site`() {
        for ((host, site) in listOf(
            "one.blogspot.com" to "one.blogspot.com", "www.one.blogspot.com" to "one.blogspot.com", "img.two.blogspot.com" to "two.blogspot.com", "blogspot.com" to "blogspot.com",
            "api.one.example" to "one.example", "WWW.One.Example." to "one.example", "one.example" to "one.example", "read.one.co.uk" to "one.co.uk", "one.com.br" to "one.com.br", "a.one.com.br" to "one.com.br",
            "m.one.to" to "one.to", "a.b.my.id" to "b.my.id", "192.168.1.20" to "192.168.1.20", "localhost" to "localhost",
        )) assertEquals(site, Sites.of(host), host)
        assertFalse(Sites.near("one.blogspot.com", "two.blogspot.com")); assertTrue(Sites.near("img.one.example", "api.one.example"))
    }

    @Test fun `every way to say slow down`() {
        val now = 1_700_000_000_000; fun said(vararg h: String) = Manners.said(headersOf(*h), now)
        assertEquals(12, said("Retry-After", "12")); assertEquals(2, said("Retry-After", " 1.5 ")); assertEquals(90, said("Retry-After", "Tue, 14 Nov 2023 22:14:50 GMT"))
        assertEquals(40, said("X-RateLimit-Retry-After", "1700000040")); assertEquals(40, said("X-RateLimit-Reset", "1700000040000")); assertEquals(7, said("RateLimit-Reset", "7"))
        // By the site's own clock, when ours is a year ahead.
        assertEquals(60, Manners.said(headersOf("Date", "Tue, 14 Nov 2023 22:13:20 GMT", "Retry-After", "Tue, 14 Nov 2023 22:14:20 GMT"), now + 365L * 24 * 3600_000))
        assertEquals(40, Manners.said(headersOf("Date", "Tue, 14 Nov 2023 22:13:20 GMT", "X-RateLimit-Retry-After", "1700000040"), now + 365L * 24 * 3600_000))
        assertEquals(Manners.MOST, said("Retry-After", "99999999")); assertEquals(Manners.MOST, said("Retry-After", "Tue, 14 Nov 2034 22:14:50 GMT"))
        for (no in listOf("", "0", "-5", "soon", "Tue, 14 Nov 2020 22:14:50 GMT", "NaN")) assertNull(said("Retry-After", no), no)
        assertNull(said())
    }

    @Test fun `a pause is kept, grows when nothing is said, and ends`() {
        var time = 1_700_000_000_000; val file = File(dir, "manga/rests.json"); val none = headersOf()
        fun manners() = Manners({ time }, Sites::of, file)
        var m = manners()
        fun later(s: Int) { time += s * 1000L }
        assertNull(m.said("a.one.example", 200, none)); assertNull(m.said("a.one.example", 500, none)); assertEquals(0, m.rests("a.one.example"))
        assertEquals(30, m.said("a.one.example", 429, none)); later(10); assertEquals(20, m.said("a.one.example", 429, none)); assertEquals(20, m.rests("img.one.example")); assertEquals(0, m.rests("two.example"))
        m = manners(); assertEquals(20, m.rests("one.example")); later(20); assertEquals(0, m.rests("one.example"))
        for (s in listOf(120, 600, 3600, 3600)) { assertEquals(s, manners().said("one.example", 429, none)); later(s) }
        m = manners(); m.answered("one.example"); assertEquals(30, m.said("one.example", 429, none))
        // What the site says itself counts, but never makes a pause shorter.
        assertEquals(100, m.said("one.example", 429, headersOf("Retry-After", "100"))); assertEquals(100, m.said("one.example", 429, headersOf("Retry-After", "5"))); m.answered("one.example"); assertEquals(100, m.rests("one.example"))
        // A tired machine is not the whole site, unless it says for how long.
        assertEquals(10, m.said("img.two.example", 503, none)); assertEquals(0, m.rests("two.example")); assertEquals(10, m.rests("img.two.example")); assertEquals(9, m.said("img.two.example", 503, headersOf("Retry-After", "9"))); assertEquals(9, m.rests("two.example"))
        // Two blogs of one host.
        m.said("one.blogspot.com", 429, none); assertEquals(0, m.rests("two.blogspot.com")); assertEquals(30, m.rests("one.blogspot.com"))
    }

    @Test fun `a clock that is set does not make a pause endless`() {
        val year = 365L * 24 * 3600_000; var time = 1_700_000_000_000; val file = File(dir, "rests.json"); val none = headersOf("Retry-After", "600")
        Manners({ time }, file = file).said("one.example", 429, none); time += year; assertEquals(0, Manners({ time }, file = file).rests("one.example"))
        val m = Manners({ time }, file = file); m.said("two.example", 429, none); assertEquals(600, m.rests("two.example")); time -= year
        assertEquals(0, m.rests("two.example")); assertEquals(0, Manners({ time }, file = file).rests("two.example")); assertEquals(600, m.said("two.example", 429, none))
        file.writeText("""{"one.example":[${time - 1000},${time + year},0]}"""); assertEquals(Manners.MOST, Manners({ time }, file = file).rests("one.example")); time += 8L * 24 * 3600_000; assertEquals(0, Manners({ time }, file = file).rests("one.example"))
        file.writeText("[1"); assertEquals(0, Manners({ time }, file = file).rests("one.example"))
        assertEquals(5, age(10, 15)); assertEquals(0, age(1000, 10)); assertEquals(Long.MAX_VALUE, age(year, 0))
    }

    /** Asks [n] times at once and says when each question arrived, in milliseconds. */
    private fun asked(n: Int, answerMs: Long = 20, clients: List<OkHttpClient>, vararg hosts: String): Pair<Map<String, List<Long>>, Int> {
        val at = CopyOnWriteArrayList<Pair<String, Long>>(); val now = AtomicInteger(); var most = 0
        val web = MockWebServer().apply {
            dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse { at += request.url.host to System.nanoTime() / 1_000_000; val here = now.incrementAndGet(); synchronized(this) { most = maxOf(most, here) }; Thread.sleep(answerMs); now.decrementAndGet(); return MockResponse(body = "{}") } }
            start()
        }
        (0 until n).flatMap { i -> hosts.map { h -> thread { clients[i % clients.size].newCall(Request.Builder().url("http://$h:${web.port}/$i").build()).execute().close() } } }.forEach { it.join() }
        web.close(); return at.groupBy({ it.first }, { it.second }) to most
    }
    private fun network(windowMs: Long = 2000) = NetworkHelper(Application().apply { attach(DeskContext(File(dir, "files"), File(dir, "cache"), "app.test")) }, "Test/1.0", places = Places(Sites::of, windowMs), reach = { b -> b.dns { listOf(InetAddress.getLoopbackAddress()) } })
    private fun List<Long>.most(ms: Long) = sorted().let { l -> l.maxOf { a -> l.count { it in a until a + ms } } }

    @Test fun `two lists a second for each site, whoever asks`() {
        val c = network().client; val (at, _) = asked(8, 20, listOf(c, c.newBuilder().build()), "one.blogspot.com", "two.blogspot.com")
        // (A little early or late on the way is no matter.)
        for (h in listOf("one.blogspot.com", "two.blogspot.com")) { assertEquals(8, at.getValue(h).size); assertTrue(at.getValue(h).most(1700) <= 4, "$at"); assertTrue(at.getValue(h).max() - at.getValue(h).min() in 1700..3800, "$at") }
        // Two sites do not wait for each other.
        assertTrue(at.values.flatten().max() - at.values.flatten().min() < 4500)
    }

    @Test fun `a source with a limit of its own keeps to that, a published one holds for all`() {
        val n = network(); val c = n.client; val own = c.newBuilder().rateLimit(20, 100.milliseconds).build(); n.places.asks("one.example", own); n.places.asks("mangadex.org", own)
        assertTrue(asked(12, 5, listOf(own), "one.example").first.values.single().let { it.max() - it.min() } < 1500)
        // One that has none asks there too: held back again.
        n.places.asks("api.one.example", c); assertTrue(asked(8, 5, listOf(own), "one.example").first.values.single().let { it.max() - it.min() } > 1500)
        val dex = asked(3, 5, listOf(own, c), "api.mangadex.org", "mangadex.org").first.values.flatten(); assertEquals(6, dex.size); assertTrue(dex.most(800) <= 3, "$dex")
    }

    @Test fun `a pause that begins while others stand in the line holds for them, and for whoever is led there`() {
        val asked = CopyOnWriteArrayList<String>(); val manners = Manners(site = Sites::of)
        val web = MockWebServer().apply {
            dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse {
                asked += request.url.host
                if (request.url.host == "two.example") return MockResponse.Builder().code(302).addHeader("Location", "http://one.example:${request.url.port}/x").build()
                Thread.sleep(200); return MockResponse.Builder().code(429).addHeader("Retry-After", "60").build()
            } }
            start()
        }
        val c = NetworkHelper(Application().apply { attach(DeskContext(File(dir, "files"), File(dir, "cache"), "app.test")) }, "Test/1.0", manners = manners, places = Places(Sites::of, 0, rests = manners::rests), reach = { b -> b.dns { listOf(InetAddress.getLoopbackAddress()) } }).client
        fun ask(host: String) = runCatching { c.newCall(Request.Builder().url("http://$host:${web.port}/").build()).execute().use { it.code } }
        // The first to answer is one that was led there: the pause is for the one that asked for it.
        assertEquals(429, ask("two.example").getOrThrow()); assertEquals(0, manners.rests("two.example")); assertTrue(manners.rests("one.example") > 50); assertEquals(listOf("two.example", "one.example"), asked.toList())
        assertTrue((ask("two.example").exceptionOrNull() as BusyException).seconds > 50); assertEquals(listOf("two.example", "one.example", "two.example"), asked.toList())
        // Ten at once, two at a time, through a source's own client that takes its time over each answer.
        val slow = c.newBuilder().addInterceptor { chain -> chain.proceed(chain.request()).also { Thread.sleep(150) } }.build()
        fun later(host: String) = runCatching { slow.newCall(Request.Builder().url("http://$host:${web.port}/").build()).execute().close() }
        asked.clear(); val d = "three.example"; (1..10).map { thread { later(d) } }.forEach { it.join() }; assertEquals(listOf(d, d), asked.toList()); web.close()
    }

    @Test fun `an answer that unpacks into more than the memory is cut off`() {
        val big = okio.Buffer().also { b -> okio.GzipSink(b).let { z -> val zeros = okio.Buffer(); repeat(40) { zeros.write(ByteArray(1024 * 1024)); z.write(zeros, zeros.size) }; z.close() } }
        val web = MockWebServer().apply { dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = MockResponse.Builder().addHeader("Content-Encoding", "gzip").addHeader("Content-Type", if (request.url.encodedPath == "/zip") "application/zip" else "application/json; charset=utf-8").body(big.clone()).build() }; start() }
        val c = network(0).client; fun ask(path: String) = c.newCall(Request.Builder().url("http://one.example:${web.port}$path").build()).execute().use { it.body.bytes().size }
        assertTrue(runCatching { ask("/json") }.exceptionOrNull()!!.message!!.contains("too long")); assertEquals(40 * 1024 * 1024, ask("/zip")); web.close()
    }

    @Test fun `two at the same time, and nobody waits for ever`() {
        val c = network(0).client; assertEquals(2, asked(6, 100, listOf(c), "one.example").second)
        // What is asked while asking, on the same way, needs no place.
        val web = MockWebServer().apply { dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = MockResponse(body = "{}") }; start() }
        val twice = c.newBuilder().addNetworkInterceptor { chain -> c.newCall(Request.Builder().url("http://one.example:${web.port}/token").build()).execute().close(); chain.proceed(chain.request()) }.build()
        val t = System.nanoTime(); (0 until 4).map { thread { twice.newCall(Request.Builder().url("http://one.example:${web.port}/").build()).execute().close() } }.forEach { it.join() }; assertTrue(System.nanoTime() - t < 10_000_000_000)
        assertEquals(8, web.requestCount); web.close()
        // So many a minute that it would be the next one's turn in half a minute: told so at once.
        val m = network().client; val at = MockWebServer().apply { dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = MockResponse(body = "{}") }; start() }
        fun ask() = m.newCall(Request.Builder().url("http://api.mangadex.org:${at.port}/at-home/server/1").build()).execute().close()
        for (i in 1..35) ask()
        val from = System.nanoTime(); val busy = org.junit.jupiter.api.Assertions.assertThrows(BusyException::class.java) { ask() }; assertTrue(busy.seconds in 30..60); assertTrue(System.nanoTime() - from < 3_000_000_000); assertEquals(35, at.requestCount); at.close()
    }
}
