package app.kurokawa.manga.verify

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.Libs
import com.android.apksig.ApkVerifier
import java.io.File
import java.security.MessageDigest
import java.security.cert.Certificate
import java.util.jar.JarFile
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

/** A file that may be loaded, and the classes to make from it. */
class Verified internal constructor(val file: File, val pkg: String, val code: Long, val lib: String, val classes: List<String>)

/**
 * Says whether a downloaded extension is the one its repository signed. Everything in the file must be covered by the one
 * certificate this app knows for that repository; only then is anything in it read, and only then is it ever loaded.
 */
class Verifier(private val mostBytes: Long = 64L * 1024 * 1024, private val mostEntries: Int = 20_000) {

    fun check(file: File, entry: ExtensionEntry, code: Long = entry.code): Verified {
        val manifest = try {
            shape(file)
            if (file.name.endsWith(".apk") || file.name.endsWith(".apk.part")) apk(file, entry.repo.key) else jar(file, entry.repo.key)
            Manifest.read(ZipFile(file).use { zip -> zip.getInputStream(zip.getEntry(MANIFEST) ?: refuse("no manifest")).use { it.readBytes() } })
        } catch (e: Fault) {
            throw e
        } catch (e: Exception) {
            // SecurityException, a broken archive, a signature that cannot be read: all the same to whoever asked.
            throw Fault(FaultKind.UNTRUSTED, "${entry.pkg}: the file is not what was signed", cause = e)
        }
        if (manifest.pkg != entry.pkg) refuse("${entry.pkg}: the file is another extension (${manifest.pkg})")
        if (manifest.code != code) refuse("${entry.pkg}: the file is version ${manifest.code}, not $code")
        if (!manifest.isExtension || manifest.classes.isEmpty()) refuse("${entry.pkg}: the file is not an extension")
        if (!Libs.runs(manifest.lib)) throw Fault(FaultKind.UNSUPPORTED, "${entry.pkg}: made for the source classes ${manifest.lib}")
        return Verified(file, manifest.pkg, manifest.code, manifest.lib, manifest.classes)
    }

    /** Bounds first, so that a small file cannot unpack into a full disk; and no name twice, or two readers could see two files. */
    private fun shape(file: File) = ZipFile(file).use { zip ->
        val names = HashSet<String>()
        var total = 0L
        for (e in zip.entries()) {
            if (!names.add(e.name)) refuse("${e.name} is there twice")
            if (names.size > mostEntries) refuse("too many files inside")
            if (e.name.startsWith("/") || '\\' in e.name || e.name.split('/').any { it == ".." }) refuse("a file outside its place: ${e.name}")
            total += maxOf(0L, e.size)
            if (total > mostBytes) refuse("too large")
        }
    }

    private fun jar(file: File, key: String) = JarFile(file, true).use { jar ->
        val part = ByteArray(64 * 1024)
        var left = mostBytes
        val signed = HashSet<Certificate>()
        for (e in jar.entries()) {
            if (e.isDirectory) continue
            // Reading to the end is what checks an entry's digest; the signers are known only afterwards.
            jar.getInputStream(e).use { s -> while (true) { val n = s.read(part); if (n < 0) break; left -= n; if (left < 0) refuse("too large") } }
            if (isSignature(e)) continue
            val signers = e.codeSigners
            if (signers.isNullOrEmpty()) refuse("${e.name} is not signed")
            if (signers.none { s -> s.signerCertPath.certificates.first().let { it in signed || (fingerprint(it) == key && signed.add(it)) } }) refuse("${e.name} is signed with another key")
        }
        if (signed.isEmpty()) refuse("nothing in it is signed")
    }

    private fun apk(file: File, key: String) {
        val r = ApkVerifier.Builder(file).setMinCheckedPlatformVersion(26).build().verify()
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
