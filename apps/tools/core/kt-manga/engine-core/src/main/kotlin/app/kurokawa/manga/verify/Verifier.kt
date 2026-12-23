package app.kurokawa.manga.verify

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.Libs
import com.android.apksig.ApkVerifier
import com.android.apksig.util.DataSources
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.InterruptedIOException
import java.nio.ByteBuffer
import java.nio.channels.ClosedByInterruptException
import java.security.MessageDigest
import java.security.cert.Certificate
import java.util.jar.JarFile
import java.util.zip.ZipEntry

/**
 * A file that may be loaded, and the classes to make from it. [bytes]: how much its classes are, once it was looked
 * through. [files]: what is in it, as it was checked; whoever loads it from [file] again relies on nobody having changed it.
 */
class Verified internal constructor(val file: File, val files: Archive, val pkg: String, val code: Long, val lib: String, val classes: List<String>, val bytes: Long = 0)

/**
 * Says whether a downloaded extension is the one its repository signed. Everything in the file must be covered by the one
 * certificate this app knows for that repository; only then is anything in it read, and only then is it ever loaded.
 */
class Verifier(private val mostBytes: Long = 64L * 1024 * 1024, private val mostEntries: Int = 20_000) {

    /** [bytes]: the file, read once. One that cannot be read is an [IOException], and says nothing about who signed it. */
    fun check(file: File, entry: ExtensionEntry, code: Long = entry.code, bytes: ByteArray = file.readBytes()): Verified {
        val files: Archive
        val manifest = try {
            files = Archive(bytes)
            shape(files)
            if (file.name.endsWith(".apk") || file.name.endsWith(".apk.part")) apk(bytes, entry.repo.key) else jar(file, files, entry.repo.key)
            Manifest.read(files[MANIFEST] ?: refuse("no manifest"))
        } catch (e: Fault) {
            throw e
        } catch (e: InterruptedIOException) {
            throw e
        } catch (e: ClosedByInterruptException) {
            throw e
        } catch (e: Exception) {
            // (A JAR is opened by its name for its signatures. The disk may fail there, or the file be gone.)
            if (!runCatching { file.readBytes().contentEquals(bytes) }.getOrDefault(false)) throw IOException("${entry.pkg}: the file cannot be read", e)
            // SecurityException, a broken archive, a signature that cannot be read: all the same to whoever asked.
            throw Fault(FaultKind.UNTRUSTED, "${entry.pkg}: the file is not what was signed", cause = e)
        } catch (e: NoSuchMethodError) {
            // (Android 8 lacks what it takes to read the oldest kind of signature. A file that has no newer one cannot be checked there.)
            throw Fault(FaultKind.UNTRUSTED, "${entry.pkg}: signed in a way this device cannot check", cause = e)
        }
        if (manifest.pkg != entry.pkg) refuse("${entry.pkg}: the file is another extension (${manifest.pkg})")
        if (manifest.code != code) refuse("${entry.pkg}: the file is version ${manifest.code}, not $code")
        if (!manifest.isExtension || manifest.classes.isEmpty()) refuse("${entry.pkg}: the file is not an extension")
        if (!Libs.runs(manifest.lib)) throw Fault(FaultKind.UNSUPPORTED, "${entry.pkg}: made for the source classes ${manifest.lib}")
        return Verified(file, files, manifest.pkg, manifest.code, manifest.lib, manifest.classes)
    }

    /** Bounds first, so that a small file cannot unpack into a full memory. */
    private fun shape(files: Archive) {
        if (files.names.size > mostEntries) refuse("too many files inside")
        if (files.size > mostBytes) refuse("too large")
        for (n in files.names) if (n.startsWith("/") || '\\' in n || n.split('/').any { it == ".." }) refuse("a file outside its place: $n")
    }

    /** Java says who signed what; that it saw the same as [files] has is looked at here. */
    private fun jar(file: File, files: Archive, key: String) = JarFile(file, true).use { jar ->
        val seen = HashSet<String>()
        val signed = HashSet<Certificate>()
        // It is the one line in there that no signature covers and that means something: more files to run code from.
        if (jar.manifest?.mainAttributes?.getValue("Class-Path") != null) refuse("it names files outside of it")
        for (e in jar.entries()) {
            seen += e.name
            if (e.isDirectory) continue
            // Reading to the end is what checks an entry's digest; the signers are known only afterwards.
            val own = files[e.name] ?: refuse("${e.name} is not in it")
            if (!jar.getInputStream(e).use { same(it, own) }) refuse("${e.name} is two things")
            if (isSignature(e)) continue
            val signers = e.codeSigners
            if (signers.isNullOrEmpty()) refuse("${e.name} is not signed")
            if (signers.none { s -> s.signerCertPath.certificates.first().let { it in signed || (fingerprint(it) == key && signed.add(it)) } }) refuse("${e.name} is signed with another key")
        }
        if (seen != files.names) refuse("there is more in it than can be checked")
        if (signed.isEmpty()) refuse("nothing in it is signed")
    }

    private fun same(from: InputStream, own: ByteArray): Boolean {
        val part = ByteArray(16 * 1024)
        var at = 0
        while (true) {
            val n = from.read(part)
            if (n < 0) return at == own.size
            if (n > own.size - at) return false
            for (i in 0 until n) if (part[i] != own[at + i]) return false
            at += n
        }
    }

    private fun apk(bytes: ByteArray, key: String) {
        val r = ApkVerifier.Builder(DataSources.asDataSource(ByteBuffer.wrap(bytes))).setMinCheckedPlatformVersion(26).build().verify()
        if (!r.isVerified) refuse("the signature does not hold: ${r.allErrors.firstOrNull() ?: "none"}")
        // The certificate the file itself is signed with, not one it says it used to have.
        if (r.signerCertificates.size != 1 || fingerprint(r.signerCertificates[0]) != key) refuse("signed with another key")
    }

    companion object {
        private const val MANIFEST = "AndroidManifest.xml"
        private val SIGNATURE = Regex("META-INF/(MANIFEST\\.MF|[^/]+\\.(SF|RSA|DSA|EC)|SIG-[^/]+)", RegexOption.IGNORE_CASE)

        private fun isSignature(e: ZipEntry) = SIGNATURE.matches(e.name)

        private fun refuse(why: String): Nothing = throw Fault(FaultKind.UNTRUSTED, why)

        fun fingerprint(c: Certificate): String = MessageDigest.getInstance("SHA-256").digest(c.encoded).joinToString("") { "%02x".format(it) }
    }
}
