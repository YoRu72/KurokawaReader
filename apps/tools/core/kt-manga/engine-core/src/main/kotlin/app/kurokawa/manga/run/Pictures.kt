package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.encodeUtf8
import okio.ByteString.Companion.toByteString
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** A cover or a page to fetch through its source. */
@Serializable
class Picture(val url: String, val image: String? = null, val index: Int = 0)

/**
 * Addresses for pictures. The page puts them into `img` tags, which send no key, so each address carries proof that this
 * session made it, for which source, for what, and until when: nobody can have the engine fetch an address of their own.
 */
class Pictures(private val now: () -> Long = System::currentTimeMillis) {
    class Link(val source: Long, val page: Boolean, val picture: Picture)

    private val secret = ByteArray(32).also { SecureRandom().nextBytes(it) }
    private val long = LinkedHashMap<String, String>(64, 0.75f, true)
    private var held = 0L
    /** The oldest go when they are too much together: some hold a whole picture each. */
    private fun hold(name: String, text: String) = synchronized(long) {
        if (long.put(name, text) == null) held += text.length
        val all = long.values.iterator()
        while (held > LONG && long.size > 1) { held -= all.next().length; all.remove() }
    }

    fun address(source: Long, page: Boolean, picture: Picture): String {
        val text = json.encodeToString(picture)
        // Some sources write the picture itself, or a page of text, into its address: that stays here under a name.
        val what = if (text.length <= 3000) text.encodeUtf8().base64Url().trimEnd('=') else "~" + text.encodeUtf8().sha256().hex().also { hold(it, text) }
        // The end is rounded, so that the same picture keeps its address for a while and the browser's copy is used again.
        val until = (now() / WINDOW + 2) * WINDOW / 1000
        val said = "${if (page) "p" else "c"}/$source/$until/$what"
        return "/i/$said/${sign(said)}"
    }

    /** What an address asks for; an error when this session did not make it or its time is over. */
    fun read(path: String): Link {
        val said = path.removePrefix("/i/").substringBeforeLast('/')
        val part = said.split('/')
        if (!path.startsWith("/i/") || part.size != 4 || !same(sign(said), path.substringAfterLast('/'))) throw no()
        if (part[2].toLong() * 1000 < now()) throw no()
        val text = if (part[3].startsWith("~")) synchronized(long) { long[part[3].drop(1)] } ?: throw no() else part[3].decodeBase64()!!.utf8()
        return Link(part[1].toLong(), part[0] == "p", json.decodeFromString(text))
    }

    private fun sign(said: String): String = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(secret, "HmacSHA256")); doFinal(said.toByteArray()) }.copyOf(18).toByteString().base64Url()

    private fun no() = Fault(FaultKind.NO_ENGINE, "that address is not good any more")

    companion object {
        private const val WINDOW = 30 * 60 * 1000L
        /** Letters: about 16 MB, or twice that where one is written in another script. */
        private const val LONG = 16_000_000L
        private val json = Json { explicitNulls = false }

        internal fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())

        /** What a picture is by its own first bytes, whatever the site calls it; null when it is not one a page can show. */
        fun type(b: ByteArray, n: Int = b.size): String? {
            fun at(i: Int, s: String) = i + s.length <= n && s.indices.all { b[i + it] == s[it].code.toByte() }
            return when {
                n > 3 && b[0] == 0xff.toByte() && b[1] == 0xd8.toByte() && b[2] == 0xff.toByte() -> "image/jpeg"
                n > 8 && b[0] == 0x89.toByte() && at(1, "PNG\r\n") -> "image/png"
                at(0, "GIF8") -> "image/gif"
                at(0, "RIFF") && at(8, "WEBP") -> "image/webp"
                at(4, "ftypavif") || at(4, "ftypavis") -> "image/avif"
                at(4, "ftypheic") || at(4, "ftypheix") || at(4, "ftypmif1") || at(4, "ftypmsf1") -> "image/heic"
                (n > 1 && b[0] == 0xff.toByte() && b[1] == 0x0a.toByte()) || at(4, "JXL \r\n") -> "image/jxl"
                at(0, "BM") -> "image/bmp"
                else -> null
            }
        }
    }
}
