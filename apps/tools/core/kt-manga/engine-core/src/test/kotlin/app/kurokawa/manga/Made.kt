package app.kurokawa.manga

import app.kurokawa.manga.verify.Verifier
import com.android.apksig.ApkSigner
import jdk.security.jarsigner.JarSigner
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.CertPath
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

/** A key of our own, made while the tests run: none is kept anywhere. */
class Key(name: String) {
    val private: PrivateKey
    val cert: X509Certificate
    val print: String get() = Verifier.fingerprint(cert)

    init {
        val store = Files.createTempDirectory("kt-key").resolve("k.p12").toFile()
        val p = ProcessBuilder(File(System.getProperty("java.home"), "bin/keytool").path, "-genkeypair", "-alias", "k", "-keyalg", "RSA", "-keysize", "2048", "-dname", "CN=$name", "-validity", "3650", "-storetype", "PKCS12", "-keystore", store.path, "-storepass", "testtest")
            .redirectErrorStream(true).start()
        val said = p.inputStream.readBytes().decodeToString()
        check(p.waitFor() == 0) { said }
        val ks = KeyStore.getInstance("PKCS12").apply { store.inputStream().use { load(it, "testtest".toCharArray()) } }
        private = ks.getKey("k", "testtest".toCharArray()) as PrivateKey
        cert = ks.getCertificate("k") as X509Certificate
        store.parentFile.deleteRecursively()
    }

    fun signJar(entries: Map<String, ByteArray>, to: File): File {
        val plain = zip(entries, File("${to.path}.plain"))
        val path: CertPath = CertificateFactory.getInstance("X.509").generateCertPath(listOf(cert))
        ZipFile(plain).use { z -> to.outputStream().use { JarSigner.Builder(private, path).digestAlgorithm("SHA-256").build().sign(z, it) } }
        plain.delete()
        return to
    }

    fun signApk(entries: Map<String, ByteArray>, to: File): File {
        val plain = zip(entries, File("${to.path}.plain"))
        ApkSigner.Builder(listOf(ApkSigner.SignerConfig.Builder("k", private, listOf(cert)).build())).setInputApk(plain).setOutputApk(to)
            .setMinSdkVersion(26).setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(true).build().sign()
        plain.delete()
        return to
    }
}

fun zip(entries: Map<String, ByteArray>, to: File): File = to.apply {
    ZipOutputStream(outputStream()).use { z -> for ((name, bytes) in entries) { z.putNextEntry(ZipEntry(name)); z.write(bytes); z.closeEntry() } }
}

fun entries(file: File): LinkedHashMap<String, ByteArray> = ZipFile(file).use { z -> z.entries().asSequence().filter { !it.isDirectory }.associateTo(LinkedHashMap()) { it.name to z.getInputStream(it).readBytes() } }

fun manifest(pkg: String, code: Long, lib: String = "1.6", classes: String = ".One", feature: String = "tachiyomi.extension"): ByteArray = """<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$pkg" android:versionCode="$code" android:versionName="$lib.${code % 1000}">
  <uses-feature android:name="$feature" />
  <application android:label="Tachiyomi: One">
    <meta-data android:name="tachiyomi.extension.class" android:value="$classes" />
    <meta-data android:name="tachiyomix.extensionLib" android:value="$lib" />
  </application>
</manifest>""".toByteArray()

/** The same manifest in the binary form an APK has. */
fun packedManifest(pkg: String, code: Int, lib: String = "1.6", classes: String = ".One"): ByteArray {
    val ns = "http://schemas.android.com/apk/res/android"
    // The names of android's own attributes come first, with their numbers in a table beside the texts.
    val strings = arrayListOf("versionCode", "versionName", "name", "value")
    val numbers = listOf(0x0101021b, 0x0101021c, 0x01010003, 0x01010024)
    fun id(s: String) = strings.indexOf(s).takeIf { it >= 0 } ?: run { strings += s; strings.size - 1 }
    fun buffer(n: Int) = ByteBuffer.allocate(n).order(ByteOrder.LITTLE_ENDIAN)
    val body = ByteArrayOutputStream()
    fun start(name: String, vararg at: Triple<String, String?, Any>) {
        val b = buffer(36 + 20 * at.size)
        b.putShort(0x0102).putShort(16).putInt(b.capacity()).putInt(1).putInt(-1)
        b.putInt(-1).putInt(id(name)).putShort(20).putShort(20).putShort(at.size.toShort()).putShort(0).putShort(0).putShort(0)
        for ((n, space, v) in at) {
            b.putInt(if (space == null) -1 else id(space)).putInt(id(n))
            if (v is Int) b.putInt(-1).putShort(8).put(0).put(0x10).putInt(v) else { val s = id(v as String); b.putInt(s).putShort(8).put(0).put(3).putInt(s) }
        }
        body.write(b.array())
    }
    fun end(name: String) { val b = buffer(24); b.putShort(0x0103).putShort(16).putInt(24).putInt(1).putInt(-1).putInt(-1).putInt(id(name)); body.write(b.array()) }
    start("manifest", Triple("versionCode", ns, code), Triple("versionName", ns, "$lib.$code"), Triple("package", null, pkg))
    start("uses-feature", Triple("name", ns, "tachiyomi.extension")); end("uses-feature")
    start("application")
    start("meta-data", Triple("name", ns, "tachiyomi.extension.class"), Triple("value", ns, classes)); end("meta-data")
    start("meta-data", Triple("name", ns, "tachiyomix.extensionLib"), Triple("value", ns, lib)); end("meta-data")
    end("application"); end("manifest")
    val texts = strings.map { s -> buffer(4 + s.length * 2).putShort(s.length.toShort()).also { b -> s.forEach { b.putChar(it) } }.putShort(0).array() }
    val textBytes = texts.sumOf { it.size }.let { (it + 3) / 4 * 4 }
    val pool = buffer(28 + 4 * strings.size + textBytes)
    pool.putShort(1).putShort(28).putInt(pool.capacity()).putInt(strings.size).putInt(0).putInt(0).putInt(28 + 4 * strings.size).putInt(0)
    var at = 0; for (t in texts) { pool.putInt(at); at += t.size }; for (t in texts) pool.put(t)
    val table = buffer(8 + 4 * numbers.size); table.putShort(0x0180).putShort(8).putInt(table.capacity()); numbers.forEach { table.putInt(it) }
    val all = buffer(8 + pool.capacity() + table.capacity() + body.size())
    return all.putShort(3).putShort(8).putInt(all.capacity()).put(pool.array()).put(table.array()).put(body.toByteArray()).array()
}
