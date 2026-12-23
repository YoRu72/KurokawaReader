package app.kurokawa.manga.phone

import dalvik.system.PathClassLoader
import java.io.File
import java.net.URL
import java.util.Collections
import java.util.Enumeration

/**
 * An extension's classes on a phone, from its checked file, which nobody can write to any more (Android 14 loads no other).
 * It looks in the extension before the engine, the way extensions are built for: one may bring its own version of a library
 * the engine also has.
 */
internal class ApkLoader(file: File, parent: ClassLoader) : PathClassLoader(file.path, null, parent) {
    // (No lock: two threads that ask for the same class get the same one from Android itself.)
    override fun loadClass(name: String, resolve: Boolean): Class<*> =
        findLoadedClass(name)
            ?: try { SYSTEM.loadClass(name) } catch (_: ClassNotFoundException) { null }
            ?: try { findClass(name) } catch (_: ClassNotFoundException) { super.loadClass(name, resolve) }

    override fun getResource(name: String): URL? = findResource(name) ?: super.getResource(name)

    override fun getResources(name: String): Enumeration<URL> = Collections.enumeration(Collections.list(findResources(name)) + Collections.list(parent.getResources(name)))

    private companion object {
        /** Android's own classes only. */
        val SYSTEM: ClassLoader = android.content.Context::class.java.classLoader!!
    }
}
