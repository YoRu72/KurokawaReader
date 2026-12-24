package app.kurokawa.manga.store

import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.security.SecureRandom

/** Whole or not at all: a program stopped half way leaves the old file. A file that cannot be written is no reason to stop. */
internal fun File.replaceWith(text: String) {
    try {
        val part = File("$path.part")
        part.writeText(text)
        part.moveOver(this)
    } catch (_: IOException) {
    }
}

internal fun File.moveOver(target: File) { Files.move(toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING) }

internal fun ByteArray.sha(): String = MessageDigest.getInstance("SHA-256").digest(this).joinToString("") { "%02x".format(it) }

/** [n] bytes nobody can guess, the same every time the app is started: made once, and read by nobody but the app. */
internal fun File.secret(n: Int): ByteArray {
    try { readBytes().takeIf { it.size == n }?.let { return it } } catch (_: IOException) { /* the first time */ }
    val new = ByteArray(n).also { SecureRandom().nextBytes(it) }
    try {
        parentFile.mkdirs()
        val part = File("$path.part")
        part.writeBytes(new)
        // (On a phone the whole folder is the app's own.)
        part.setReadable(false, false); part.setReadable(true, true)
        part.moveOver(this)
    } catch (_: IOException) { /* good for as long as this one runs */ }
    return new
}

/** Windows does not delete a read-only file. */
internal fun File.drop(): Boolean { setWritable(true); return !exists() || delete() }
