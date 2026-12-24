package app.kurokawa.manga

import app.kurokawa.manga.http.EngineServer
import app.kurokawa.manga.run.look
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mockwebserver3.MockResponse
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

/** What whoever looks for new chapters asks: only whether something changed. */
class LookTest {
    @TempDir lateinit var dir: File
    private lateinit var site: Site
    @BeforeEach fun up() { System.clearProperty("kt.stop"); site = Site(dir) }
    @AfterEach fun down() { System.setProperty("kt.stop", "1"); site.close() }

    private fun chapters(vararg c: Pair<String, Long>) { site.other["/api/w/a/chapters"] = { MockResponse(body = c.joinToString(",", "[", "]") { (n, at) -> """{"slug":"a$n","name":"Chapter $n","at":$at,"note":"$at"}""" }) } }

    @Test fun `an answer like the last one is one word`() {
        val engine = site.engine(); chapters("2" to 1_700_000_000_000, "1" to 1_690_000_000_000)
        val first = engine.look(1, "/w/a", null); assertEquals(listOf("Chapter 2", "Chapter 1"), first.items!!.map { it.name }); assertNull(first.same)
        // The same chapters, said to be from another moment: nothing changed.
        chapters("2" to 1_700_000_360_000, "1" to 1_690_000_360_000); val again = engine.look(1, "/w/a", first.hash); assertEquals(true, again.same); assertNull(again.items); assertEquals(first.hash, again.hash)
        chapters("3" to 1_700_000_900_000, "2" to 1_700_000_360_000, "1" to 1_690_000_360_000); val more = engine.look(1, "/w/a", first.hash); assertEquals(3, more.items!!.size); assertNull(more.same); assertNotEquals(first.hash, more.hash)
    }

    @Test fun `over the wire, and a list by its addresses`() {
        EngineServer(site.engine(), EngineServer.APP).use { server ->
            val web = OkHttpClient(); chapters("1" to 1)
            fun ask(body: String): JsonObject = web.newCall(Request.Builder().url("http://127.0.0.1:${server.port}/look").header("X-Key", server.key).post(body.toRequestBody()).build()).execute().use { assertEquals(200, it.code); Json.parseToJsonElement(it.body.string()).jsonObject }
            val hash = ask("""{"sourceId":"1","url":"/w/a","known":"","calm":true}""").getValue("hash").toString()
            assertEquals("""{"hash":$hash,"same":true}""", ask("""{"sourceId":"1","url":"/w/a","known":$hash}""").toString())
            val list = ask("""{"sourceId":"1","page":1}"""); assertEquals("""["/w/s"]""", list.getValue("urls").toString()); assertEquals("false", list.getValue("more").toString()); assertNull(list["items"])
            web.dispatcher.executorService.shutdown(); web.connectionPool.evictAll()
        }
    }
}
