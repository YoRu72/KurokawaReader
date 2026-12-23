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

/** Which extensions have a web page of their own, seen in the files a phone gets. */
class PagesTest {
    class Asks { fun name(): String = WebView.agent(this) }
    class Makes { fun page(): Any = Factory().run { WebView(this) } }
    class Factory
    class Own : WebView("")

    @Test fun `a page of its own is seen and asking for the browser's name is none`() {
        assertEquals(null, of(Asks::class.java))
        assertEquals(Why.NEEDS_BROWSER, of(Makes::class.java))
        assertEquals(Why.NEEDS_BROWSER, of(Own::class.java))
        // (Also when it is in the second of its files.)
        assertEquals(Why.NEEDS_BROWSER, Pages.reasonAgainst(apk(dex(Asks::class.java), dex(Makes::class.java))))
    }

    private fun of(c: Class<*>) = Pages.reasonAgainst(apk(dex(c)))

    private fun dex(c: Class<*>): ByteArray {
        var out = ByteArray(0)
        val keep = object : DexIndexedConsumer.ForwardingConsumer(null) { override fun accept(i: Int, data: ByteDataView, names: Set<String>?, h: DiagnosticsHandler?) { out = data.copyByteData() } }
        D8.run(D8Command.builder().addClassProgramData(c.getResourceAsStream("/${c.name.replace('.', '/')}.class")!!.readBytes(), Origin.unknown()).setMinApiLevel(26).setDisableDesugaring(true).setProgramConsumer(keep).build())
        return out
    }

    private fun apk(vararg dex: ByteArray) = Archive(ByteArrayOutputStream().also { b ->
        ZipOutputStream(b).use { z -> dex.forEachIndexed { i, d -> z.putNextEntry(ZipEntry("classes${if (i == 0) "" else i + 1}.dex")); z.write(d); z.closeEntry() } }
    }.toByteArray())
}
