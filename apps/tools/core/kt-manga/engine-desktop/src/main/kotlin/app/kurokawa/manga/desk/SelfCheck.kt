package app.kurokawa.manga.desk

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import app.cash.quickjs.QuickJs
import java.io.ByteArrayOutputStream
import java.nio.charset.Charset
import java.text.SimpleDateFormat
import java.util.Base64
import java.util.Locale
import java.util.TimeZone
import javax.net.ssl.SSLContext

/**
 * What a runtime cut down to the needed parts can be missing, tried once when the pack is made: pictures, text, scripts,
 * the languages of dates, old charsets, secure connections. Nothing is asked of any site.
 */
internal fun selfCheck(): Int {
    val wrong = ArrayList<String>()
    fun part(name: String, run: () -> Boolean) {
        val said = try { if (run()) null else "wrong" } catch (e: Throwable) { e.toString() }
        System.err.println("$name: ${said ?: "ok"}")
        if (said != null) wrong += name
    }
    part("pictures") {
        val made = Bitmap.createBitmap(64, 48, Bitmap.Config.ARGB_8888)
        Canvas(made).apply { drawColor(Color.RED); drawText("a", 8f, 40f, Paint().apply { textSize = 40f; color = Color.BLACK }) }
        val back = ByteArrayOutputStream().also { made.compress(Bitmap.CompressFormat.JPEG, 90, it) }.toByteArray().let { BitmapFactory.decodeByteArray(it, 0, it.size) }!!
        val webp = Base64.getDecoder().decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==").let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        val seen = IntArray(64 * 48).also { back.getPixels(it, 0, 64, 0, 0, 64, 48) }
        Color.red(seen[0]) > 200 && seen.any { Color.red(it) < 90 } && webp != null && webp.width == 1
    }
    part("scripts") { QuickJs.create().use { it.evaluate("[1,2,3].map(x => x * 2).join('-')") } == "2-4-6" }
    part("zstd") { Class.forName("com.squareup.zstd.Zstd").getMethod("loadNativeLibrary").invoke(null); true }
    part("dates") {
        fun month(lang: String) = SimpleDateFormat("MMMM", Locale.forLanguageTag(lang)).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(0)
        month("tr") == "Ocak" && month("es") == "enero" && month("ar") != "January" && month("ja") == "1\u6708" && month("vi") != "January"
    }
    part("charsets") { listOf("GBK", "Shift_JIS", "EUC-KR", "windows-1251", "windows-1256").all(Charset::isSupported) }
    part("secure connections") { SSLContext.getDefault().supportedSSLParameters.let { "TLSv1.3" in it.protocols && it.cipherSuites.any { c -> "ECDHE_ECDSA" in c } } }
    return if (wrong.isEmpty()) 0 else 1
}
