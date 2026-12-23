package app.kurokawa.manga.store

import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest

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

/** Windows does not delete a read-only file. */
internal fun File.drop(): Boolean { setWritable(true); return !exists() || delete() }
