package app.kurokawa.manga.desk

import app.kurokawa.manga.verify.Contents
import app.kurokawa.manga.verify.Manifest
import java.io.File
import java.util.zip.ZipFile

/** `--look <folder or files>`: what there is against published extensions, one line each. Reads them and runs nothing. */
internal fun look(args: List<String>) {
    val links = LinkCheck(LinkCheck::class.java.classLoader)
    args.map(::File).flatMap { if (it.isDirectory) it.listFiles().orEmpty().filter { f -> f.extension == "jar" }.sorted() else listOf(it) }.parallelStream().forEach { f ->
        val line = try {
            val m = manifest(f)
            val why = Contents.reasonAgainst(f)
            listOf(f.name, m.pkg, m.code, why?.first?.wire ?: links.reasonAgainst(f)?.wire ?: "", why?.second ?: links.missing(f, m.classes).joinToString(" "))
        } catch (e: Exception) { listOf(f.name, "", "", "unreadable", e.toString()) }
        synchronized(links) { println(line.joinToString("\t")) }
    }
}

internal fun manifest(f: File): Manifest = Manifest.read(ZipFile(f).use { z -> z.getInputStream(z.getEntry("AndroidManifest.xml")).use { it.readBytes() } })
