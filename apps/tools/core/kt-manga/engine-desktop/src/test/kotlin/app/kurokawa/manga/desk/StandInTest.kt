package app.kurokawa.manga.desk

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.preference.PreferenceManager
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.webkit.CookieManager
import app.cash.quickjs.QuickJs
import app.cash.quickjs.QuickJsException
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Base64
import java.util.Random
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam

/** What extensions use of Android, on Java's own classes. */
class StandInTest {
    private fun noise(w: Int, h: Int, seed: Long = 7): IntArray = Random(seed).let { r -> IntArray(w * h) { 0xff000000.toInt() or (r.nextInt() and 0xffffff) } }
    private fun Bitmap.all() = IntArray(width * height).also { getPixels(it, 0, width, 0, 0, width, height) }
    private fun Bitmap.png() = ByteArrayOutputStream().also { assertTrue(compress(Bitmap.CompressFormat.PNG, 100, it)) }.toByteArray()

    /** A page cut into tiles and laid out in another order, put right the way sources do it: not one pixel may change. */
    @Test fun `a page in pieces is put together exactly`() {
        val w = 203; val h = 157; val n = 5
        val right = noise(w, h)
        val tw = w / n; val th = h / n
        val order = (0 until n * n).shuffled(Random(3))
        val cut = right.copyOf()
        order.forEachIndexed { to, from ->
            for (y in 0 until th) for (x in 0 until tw) cut[(to / n * th + y) * w + to % n * tw + x] = right[(from / n * th + y) * w + from % n * tw + x]
        }
        val sent = Bitmap.createBitmap(cut, w, h, Bitmap.Config.ARGB_8888).png()
        val page = BitmapFactory.decodeStream(ByteArrayInputStream(sent))!!
        assertEquals(w to h, page.width to page.height)
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawBitmap(page, 0f, 0f, null)
        order.forEachIndexed { to, from ->
            canvas.drawBitmap(page, Rect(to % n * tw, to / n * th, (to % n + 1) * tw, (to / n + 1) * th), Rect(from % n * tw, from / n * th, (from % n + 1) * tw, (from / n + 1) * th), null)
        }
        assertArrayEquals(right, BitmapFactory.decodeByteArray(out.png(), 0, out.png().size)!!.all())
        // The other ways to move pixels about.
        assertArrayEquals(IntArray(6) { right[(3 + it / 3) * w + 2 + it % 3] }, Bitmap.createBitmap(page.copy(Bitmap.Config.ARGB_8888, true), 2, 3, 3, 2).let { b -> b.setPixels(IntArray(6) { right[(3 + it / 3) * w + 2 + it % 3] }, 0, 3, 0, 0, 3, 2); b.all() })
        val mirror = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(mirror).drawBitmap(page, Matrix().apply { setScale(-1f, 1f); postTranslate(w.toFloat(), 0f) }, null)
        assertEquals(cut[0], mirror.getPixel(w - 1, 0)); assertEquals(cut[w - 1], mirror.getPixel(0, 0))
    }

    private fun jpeg(kind: Int, colour: Int): ByteArray {
        val i = BufferedImage(32, 32, kind)
        for (y in 0 until 32) for (x in 0 until 32) if (kind == BufferedImage.TYPE_BYTE_GRAY) i.raster.setSample(x, y, 0, colour) else i.setRGB(x, y, colour)
        val out = ByteArrayOutputStream()
        val w = ImageIO.getImageWritersByFormatName("jpeg").next()
        ImageIO.createImageOutputStream(out).use { o -> w.output = o; w.write(null, IIOImage(i, null, null), w.defaultWriteParam.apply { compressionMode = ImageWriteParam.MODE_EXPLICIT; compressionQuality = 1f }) }
        return out.toByteArray()
    }

    @Test fun `grey pages stay as dark as they are`() {
        for (v in listOf(0, 40, 128, 200, 255)) {
            val b = jpeg(BufferedImage.TYPE_BYTE_GRAY, v).let { BitmapFactory.decodeByteArray(it, 0, it.size)!! }
            assertTrue(Math.abs(Color.red(b.getPixel(9, 9)) - v) <= 1, "$v became ${Color.red(b.getPixel(9, 9))}")
        }
        val c = jpeg(BufferedImage.TYPE_INT_RGB, 0x4060a0).let { BitmapFactory.decodeByteArray(it, 0, it.size)!! }.getPixel(5, 5)
        assertTrue(Math.abs(Color.red(c) - 0x40) < 4 && Math.abs(Color.green(c) - 0x60) < 4 && Math.abs(Color.blue(c) - 0xa0) < 4, Integer.toHexString(c))
        assertNull(BitmapFactory.decodeByteArray(ByteArray(40), 0, 40))
    }

    @Test fun `webp, and only the size of a picture`() {
        for (text in listOf("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")) {
            val bytes = Base64.getDecoder().decode(text)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)!!.let { assertEquals(1 to 1, it.width to it.height) }
        }
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        val p = Bitmap.createBitmap(30, 20, Bitmap.Config.ARGB_8888).png()
        assertNull(BitmapFactory.decodeByteArray(p, 0, p.size, o)); assertEquals(30 to 20, o.outWidth to o.outHeight); assertEquals("image/png", o.outMimeType)
    }

    @Test fun `colours turned round, words written on a page`() {
        val b = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).apply { eraseColor(0xff102030.toInt()) }
        val out = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888)
        Canvas(out).drawBitmap(b, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(ColorMatrix(floatArrayOf(-1f, 0f, 0f, 0f, 255f, 0f, -1f, 0f, 0f, 255f, 0f, 0f, -1f, 0f, 255f, 0f, 0f, 0f, 1f, 0f))) })
        assertEquals(0xffefdfcf.toInt(), out.getPixel(1, 1))
        val paint = TextPaint().apply { color = Color.BLACK; textSize = 24f; isAntiAlias = true }
        val words = StaticLayout.Builder.obtain("One two three four five six seven eight nine ten", 0, 48, paint, 200).setAlignment(Layout.Alignment.ALIGN_CENTER).build()
        assertTrue(words.lineCount in 2..6); assertTrue(words.height > 40)
        val page = Bitmap.createBitmap(200, words.height, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
        words.draw(Canvas(page))
        assertTrue(page.all().count { it != Color.WHITE } > 300)
    }

    @Test fun addresses() {
        val u = Uri.parse("https://me@one.example:81/a%20b/c?x=1+2&y=%D8%A7&x=3#top")
        assertEquals(listOf("https", "one.example", 81, listOf("a b", "c"), "1 2", "ا", listOf("1 2", "3"), "top", "c"), listOf(u.scheme, u.host, u.port, u.pathSegments, u.getQueryParameter("x"), u.getQueryParameter("y"), u.getQueryParameters("x"), u.fragment, u.lastPathSegment))
        assertEquals("https://one.example/list/new%2Fold?q=a%26b%20c", Uri.parse("https://one.example").buildUpon().appendPath("list").appendPath("new/old").appendQueryParameter("q", "a&b c").build().toString())
        assertNull(u.getQueryParameter("z")); assertNull(Uri.parse("one/two").host)
    }

    @Test fun scripts() {
        QuickJs.create().use { js ->
            assertEquals(listOf<Any?>(3, 2.5, "ab", true, null), listOf(js.evaluate("1+2"), js.evaluate("5/2"), js.evaluate("'a'+'b'"), js.evaluate("1<2"), js.evaluate("undefined")))
            assertArrayEquals(arrayOf<Any?>("a", 1), js.evaluate("['a',1]") as Array<*>)
            js.evaluate("var kept = 4; function twice(x) { return x * 2 }"); assertEquals(8, js.evaluate("twice(kept)"))
            assertEquals(42, js.execute(js.compile("6*7", "x.js")))
            assertThrows(QuickJsException::class.java) { js.evaluate("throw new Error('no')") }
            // No way out of it: neither files nor the network are there.
            assertEquals("undefined,undefined,undefined", js.evaluate("[typeof require, typeof fetch, typeof std].join()"))
        }
    }

    @Test fun `what a site let in is written under the key`(@TempDir dir: File) {
        val key = ByteArray(32) { it.toByte() }
        val file = File(dir, "cookies"); val jar = CookieManager.getInstance()
        jar.keepIn(file, Cover(key)); jar.setCookie("https://www.one.example/", "pass=tin-kettle; Max-Age=600; Domain=one.example"); jar.setCookie("https://two.example/", "other=1; Max-Age=600"); jar.setCookie("https://two.example/", "short=1")
        assertFalse(file.readBytes().decodeToString().contains("kettle"))
        jar.keepIn(file, Cover(key)); assertEquals("pass=tin-kettle", jar.getCookie("https://img.one.example/x")); assertEquals("other=1", jar.getCookie("https://two.example/"))
        jar.keepIn(file, Cover(ByteArray(32))); assertFalse(jar.hasCookies())
        jar.keepIn(file, Cover(key)); jar.forget { it == "one.example" }; jar.keepIn(file, Cover(key)); assertNull(jar.getCookie("https://one.example/")); assertEquals("other=1", jar.getCookie("https://two.example/"))
        val c = DeskContext(File(dir, "f"), File(dir, "c"), "a.b", Cover(key))
        PreferenceManager.getDefaultSharedPreferences(c).edit().putString("server pass", "tin=kettle\nü").putStringSet("s", setOf("a", "b:c")).commit()
        val prefs = File(dir, "f/prefs").listFiles()!!.single(); assertFalse(prefs.readBytes().decodeToString().contains("kettle"))
        val again = DeskContext(File(dir, "f"), File(dir, "c"), "a.b", Cover(key)).getSharedPreferences("a.b_preferences", Context.MODE_PRIVATE)
        assertEquals("tin=kettle\nü", again.getString("server pass", null)); assertEquals(setOf("a", "b:c"), again.getStringSet("s", null))
        jar.keepIn(null)
    }
}
