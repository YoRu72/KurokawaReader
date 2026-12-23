package app.kurokawa.manga

import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.Warning
import app.kurokawa.manga.run.Marks
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

class MarksTest {
    @TempDir lateinit var dir: File
    private var time = 1_000_000L
    private fun marks(fell: Boolean) = Marks(File(dir, "m"), fell) { time }
    private fun entry(pkg: String, code: Long = 5) = ExtensionEntry(Repo("one", "https://repo.example/index.pb", "ab".repeat(32)), pkg, pkg, null, null, "1.6", code, "1", Warning.SAFE, emptyList())

    @Test fun `twice at work when the engine ended, and it is left alone`() {
        val a = entry("one.a"); val b = entry("one.b"); val c = entry("one.c")
        marks(false).run { end(begin(c), c, true); begin(a); begin(b); assertFalse(marked(a)) }
        // (Once is no proof, and two were at it.)
        marks(true).run { assertFalse(marked(a) || marked(b) || marked(c)); val p = begin(b); end(p, b, true); begin(a); begin(b) }
        marks(true).run {
            assertTrue(marked(a)); assertFalse(marked(b) || marked(c))
            assertFalse(marked(entry("one.a", 6))); time += 8 * 24 * 3600_000L; assertFalse(marked(a))
        }
    }

    @Test fun `ended by the app itself, whatever was at work did nothing wrong`() {
        val a = entry("one.a")
        repeat(3) { marks(false).run { assertFalse(marked(a)); begin(a) } }
        marks(false).run { repeat(100) { begin(a) }; end(-1, a, false); assertFalse(marked(a)) }
    }
}
