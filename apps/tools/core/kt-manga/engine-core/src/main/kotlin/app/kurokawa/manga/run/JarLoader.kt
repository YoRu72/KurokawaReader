package app.kurokawa.manga.run

import java.io.File
import java.net.URL
import java.net.URLClassLoader
import java.util.Collections
import java.util.Enumeration

/**
 * An extension's classes on a computer. It looks in the extension before the app, the way extensions are built for: one
 * may bring its own version of a library the app also has.
 */
class JarLoader(file: File, parent: ClassLoader) : URLClassLoader(arrayOf(file.toURI().toURL()), parent) {

    override fun loadClass(name: String, resolve: Boolean): Class<*> = synchronized(getClassLoadingLock(name)) {
        val c = findLoadedClass(name)
            ?: runCatching { SYSTEM.loadClass(name) }.getOrNull()
            ?: try { findClass(name) } catch (_: ClassNotFoundException) { super.loadClass(name, false) }
        if (resolve) resolveClass(c)
        c
    }

    override fun getResource(name: String): URL? = findResource(name) ?: super.getResource(name)

    override fun getResources(name: String): Enumeration<URL> =
        Collections.enumeration(Collections.list(findResources(name)) + Collections.list(parent.getResources(name)))

    private companion object {
        /** Java's own classes only: above it is the app. */
        val SYSTEM: ClassLoader = getSystemClassLoader().let { it.parent ?: it }
    }
}
