package app.kurokawa.manga.run

import app.kurokawa.manga.verify.Archive
import java.io.ByteArrayInputStream
import java.io.Closeable
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler
import java.util.Collections
import java.util.Enumeration

/**
 * An extension's classes on a computer, made from the bytes that were checked: no file is opened again, and no other file
 * that this one may name is looked at. It looks in the extension before the app, the way extensions are built for: one may
 * bring its own version of a library the app also has.
 */
class JarLoader(files: Archive, parent: ClassLoader) : ClassLoader(parent), Closeable {
    constructor(file: File, parent: ClassLoader) : this(Archive(file.readBytes()), parent)

    @Volatile private var files: Archive? = files

    override fun loadClass(name: String, resolve: Boolean): Class<*> = synchronized(getClassLoadingLock(name)) {
        val c = findLoadedClass(name)
            ?: runCatching { SYSTEM.loadClass(name) }.getOrNull()
            ?: try { findClass(name) } catch (_: ClassNotFoundException) { super.loadClass(name, false) }
        if (resolve) resolveClass(c)
        c
    }

    override fun findClass(name: String): Class<*> {
        val b = files?.get(name.replace('.', '/') + ".class") ?: throw ClassNotFoundException(name)
        return defineClass(name, b, 0, b.size)
    }

    override fun findResource(name: String): URL? = if (name.endsWith("/") || files?.contains(name) != true) null else URL("extension", "", -1, "/$name", inside)

    override fun findResources(name: String): Enumeration<URL> = Collections.enumeration(listOfNotNull(findResource(name)))

    override fun getResource(name: String): URL? = findResource(name) ?: super.getResource(name)

    override fun getResources(name: String): Enumeration<URL> =
        Collections.enumeration(Collections.list(findResources(name)) + Collections.list(parent.getResources(name)))

    override fun close() { files = null }

    private val inside = object : URLStreamHandler() {
        override fun openConnection(u: URL): URLConnection = object : URLConnection(u) {
            override fun connect() {}
            override fun getInputStream(): InputStream = ByteArrayInputStream(files?.get(u.file.removePrefix("/")) ?: throw FileNotFoundException(u.toString()))
        }
    }

    private companion object {
        /** Java's own classes only: above it is the app. */
        val SYSTEM: ClassLoader = getSystemClassLoader().let { it.parent ?: it }
    }
}
