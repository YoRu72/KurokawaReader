package app.kurokawa.manga

import app.kurokawa.manga.net.Checks
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.Headers.Companion.toHeaders
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.File

/** The engine calls an answer what the page calls it: the same made-up answers as tests/sitechecks.cjs. */
class ChecksTest {
    @Serializable private class Pad(val text: Int, val links: Int)
    @Serializable private class Answer(val name: String, val status: Int, val headers: Map<String, String>, val asked: String = "page", val body: String? = null, val pad: Pad? = null, val want: String) {
        fun whole() = if (pad == null) body else body!!.replace("</body>", "<p>${"word ".repeat(pad.text / 5)}</p>${"<a href=\"/x\">x</a>".repeat(pad.links)}</body>")
    }

    @Test fun `every answer is what the page takes it for`() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "tests/data/site-answers.json") }.first { it.exists() }
        val answers = Json.decodeFromString<List<Answer>>(file.readText())
        assertTrue(answers.size > 80)
        val wrong = answers.mapNotNull { a ->
            val v = Checks.judge(a.status, a.headers.toHeaders(), Checks.Asked.valueOf(a.asked.uppercase())) { a.whole() }
            val got = listOfNotNull(v.family.wire, v.kind.ifEmpty { null }, v.who, v.asks).joinToString(" ")
            if (got == a.want) null else "${a.name}: $got, not ${a.want}"
        }
        assertEquals(emptyList<String>(), wrong)
    }

    @Test fun `an answer that needs no look at its text is not read`() {
        fun read(status: Int, vararg h: Pair<String, String>): Boolean { var asked = false; Checks.judge(status, mapOf(*h).toHeaders()) { asked = true; null }; return asked }
        assertEquals(listOf(false, false, false, false, false, true, true, true), listOf(
            read(200, "Content-Type" to "image/webp"), read(200, "Content-Type" to "application/json"), read(304, "Content-Type" to "text/html"), read(206, "Content-Type" to "video/mp4"),
            read(403, "Content-Type" to "text/html", "cf-mitigated" to "challenge"), read(200, "Content-Type" to "text/html"), read(403, "Content-Type" to "application/json"), read(503),
        ))
    }

    @Test fun `a page made to be slow is not`() {
        for (x in listOf("<!--", "<script ", "<a ", "<", "document.cookie=", "<input ", "data:;base64,")) for (status in listOf(200, 403)) {
            val from = System.nanoTime()
            Checks.judge(status, mapOf("Content-Type" to "text/html").toHeaders()) { "<html>" + x.repeat(65536 / x.length) }
            assertTrue(System.nanoTime() - from < 4_000_000_000, x)
        }
    }
}
