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
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/** A cover or a page to fetch through its source. */
@Serializable
class Picture(val url: String, val image: String? = null, val index: Int = 0, /** A page's chapter, as a short word ([Engine.pages]). */ val of: String? = null)

/**
 * Addresses for pictures. The page puts them into `img` tags, which send no key, so each address carries proof that this
 * engine made it, for which source and for what: nobody can have the engine fetch an address of their own.
 *
 * A cover's address is the same for as long as the [secret] is, which is kept with the app's own files: the browser and the
 * engine keep one copy of a cover, over every start. The page reads in it whose cover it is and where the site has it
 * (coverOf.ts `unsign`, coverSet.ts `unsigned`): that is what it keeps of a work, and how it knows two covers for the same.
 * So its shape is a promise, `/i/c/<source>/<until>/<base64 of {"url":…}>/<proof>`, and `until` never comes.
 *
 * A page's address ends after half an hour, and nobody has to read it. Other programs on the machine can reach the port, or
 * wait on it while no engine runs and hear what is asked for, so it is a sealed letter: what it is about is not to be read
 * in it, and nothing can be changed or made up. It is sealed in the way of RFC 5297 (the proof of the text is what it is
 * enciphered with, so the same text is the same letter).
 */
class Pictures(private val now: () -> Long = System::currentTimeMillis, secret: ByteArray = ByteArray(32).also { SecureRandom().nextBytes(it) }) {
    /** [key]: the word a cover is kept under. The address in [picture] is empty when only that is left of it. */
    class Link(val source: Long, val page: Boolean, val picture: Picture, val key: String)

    private val proof = SecretKeySpec(mac(SecretKeySpec(secret, MAC), "proof".toByteArray()), MAC)
    private val cipher = SecretKeySpec(mac(SecretKeySpec(secret, MAC), "cipher".toByteArray()), "AES")

    private val long = LinkedHashMap<String, String>(64, 0.75f, true)
    private var held = 0L
    /** The oldest go when they are too much together: some hold a whole picture each. */
    private fun hold(name: String, text: String) = synchronized(long) {
        if (long.put(name, text) == null) held += text.length
        val all = long.values.iterator()
        while (held > LONG && long.size > 1) { held -= all.next().length; all.remove() }
    }

    fun address(source: Long, page: Boolean, picture: Picture): String {
        val text = if (page) json.encodeToString(picture) else picture.url
        // Some sources write the picture itself, or a page of text, into its address: that stays here under a name.
        val what = if (text.length <= 3000) text else "~" + text.encodeUtf8().sha256().hex().also { hold(it, text) }
        // The end is rounded, so that the same page keeps its address for a while and the browser's copy is used again.
        if (page) return "/i/p/" + seal("p$source ${(now() / WINDOW + 2) * WINDOW / 1000} $what")
        val said = "c/$source/$NEVER/${json.encodeToString(Picture(what)).encodeUtf8().base64Url().trimEnd('=')}"
        return "/i/$said/${sign(said)}"
    }

    /** What an address asks for; an error when this engine did not make it or its time is over. */
    fun read(path: String): Link {
        if (path.startsWith("/i/c/")) return cover(path.substring(3))
        if (!path.startsWith("/i/p/")) throw no()
        val said = open(path.substring(5))?.takeIf { it[0] == 'p' }?.substring(1) ?: throw no()
        val (source, until, what) = said.split(' ', limit = 3)
        if (until.toLong() * 1000 < now()) throw no()
        return Link(source.toLong(), true, json.decodeFromString(whole(what) ?: throw no()), said)
    }

    private fun cover(path: String): Link {
        val said = path.substringBeforeLast('/'); val part = said.split('/')
        if (part.size != 4 || !same(sign(said), path.substringAfterLast('/'))) throw no()
        val what = json.decodeFromString<Picture>(part[3].decodeBase64()!!.utf8()).url
        return Link(part[1].toLong(), false, Picture(whole(what).orEmpty()), "${part[1]} $what")
    }

    private fun whole(what: String): String? = if (what.startsWith("~")) synchronized(long) { long[what.drop(1)] } else what

    private fun sign(said: String) = mac(proof, said.toByteArray()).copyOf(18).toByteString().base64Url()

    private fun mac(key: SecretKeySpec, text: ByteArray): ByteArray = Mac.getInstance(MAC).run { init(key); doFinal(text) }
    private fun run(mode: Int, iv: ByteArray, text: ByteArray): ByteArray = Cipher.getInstance("AES/CTR/NoPadding").run { init(mode, cipher, IvParameterSpec(iv)); doFinal(text) }

    private fun seal(text: String): String { val b = text.toByteArray(); val iv = mac(proof, b).copyOf(IV); return (iv + run(Cipher.ENCRYPT_MODE, iv, b)).toByteString().base64Url().trimEnd('=') }

    /** Null: not one of ours, as it is. */
    private fun open(sealed: String): String? {
        val all = sealed.decodeBase64() ?: return null
        if (all.size <= IV || all.base64Url().trimEnd('=') != sealed) return null
        val iv = all.substring(0, IV).toByteArray(); val b = run(Cipher.DECRYPT_MODE, iv, all.substring(IV).toByteArray())
        return if (MessageDigest.isEqual(mac(proof, b).copyOf(IV), iv)) b.decodeToString() else null
    }

    companion object {
        private const val WINDOW = 30 * 60 * 1000L
        /** Seconds: the end of the year 9999. */
        private const val NEVER = 253_402_300_799L
        /** Letters: about 16 MB, or twice that where one is written in another script. */
        private const val LONG = 16_000_000L
        private const val MAC = "HmacSHA256"
        private const val IV = 16
        private val json = Json { explicitNulls = false }

        internal fun no() = Fault(FaultKind.NO_ENGINE, "that address is not good any more")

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
