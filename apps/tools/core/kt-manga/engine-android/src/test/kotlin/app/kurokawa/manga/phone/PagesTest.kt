package app.kurokawa.manga.phone

import android.webkit.WebView
import app.kurokawa.manga.verify.Archive
import app.kurokawa.manga.verify.Why
import com.android.tools.r8.D8
import com.android.tools.r8.D8Command
import com.android.tools.r8.DexIndexedConsumer
import com.android.tools.r8.ByteDataView
import com.android.tools.r8.DiagnosticsHandler
import com.android.tools.r8.origin.Origin
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Which extensions would let a site's check run in a web page of their own, seen in the files a phone gets. */
class PagesTest {
    class Asks { fun name(): String = WebView.agent(this) }
    class Makes { fun page(): Any = Factory().run { WebView(this) } }
    class Factory
    class Tells { fun said() = "Solve the Captcha in WebView" }
    class Passes { fun page(): Any = Factory().run { WebView(this) }; fun cookie() = "__guard_trust=" }
    class Own : WebView("") { fun lets(host: String) = host == "Challenges.Cloudflare.com" }

    @Test fun `a page of its own is welcome where no check for people would run in it`() {
        assertEquals(null, of(Asks::class.java))
        assertEquals(null, of(Makes::class.java))
        // (It says so to its reader, and has no page the check could be passed in.)
        assertEquals(null, of(Tells::class.java))
        assertEquals(Why.OWN_SOLVER, of(Passes::class.java))
        assertEquals(Why.OWN_SOLVER, of(Own::class.java))
        // (Also when one is in the second of its files, or beside its code.)
        assertEquals(Why.OWN_SOLVER, Pages.reasonAgainst(apk(dex(Tells::class.java), dex(Makes::class.java))))
        assertEquals(Why.OWN_SOLVER, Pages.reasonAgainst(apk(dex(Makes::class.java), beside = mapOf("assets/page.js" to "if (window._cf_chl_opt) wait()", "res/a.txt" to ""))))
        assertEquals(null, Pages.reasonAgainst(apk(dex(Makes::class.java), beside = mapOf("res/a.txt" to "captcha", "META-INF/b" to "captcha"))))
    }

    private fun of(c: Class<*>) = Pages.reasonAgainst(apk(dex(c)))

    private fun dex(c: Class<*>): ByteArray {
        var out = ByteArray(0)
        val keep = object : DexIndexedConsumer.ForwardingConsumer(null) { override fun accept(i: Int, data: ByteDataView, names: Set<String>?, h: DiagnosticsHandler?) { out = data.copyByteData() } }
        D8.run(D8Command.builder().addClassProgramData(c.getResourceAsStream("/${c.name.replace('.', '/')}.class")!!.readBytes(), Origin.unknown()).setMinApiLevel(26).setDisableDesugaring(true).setProgramConsumer(keep).build())
        return out
    }

    private fun apk(vararg dex: ByteArray, beside: Map<String, String> = emptyMap()) = Archive(ByteArrayOutputStream().also { b ->
        ZipOutputStream(b).use { z -> dex.forEachIndexed { i, d -> z.putNextEntry(ZipEntry("classes${if (i == 0) "" else i + 1}.dex")); z.write(d); z.closeEntry() }; for ((n, t) in beside) { z.putNextEntry(ZipEntry(n)); z.write(t.toByteArray()); z.closeEntry() } }
    }.toByteArray())
}
