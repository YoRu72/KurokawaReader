package app.kurokawa.manga.run

import android.content.Context
import app.kurokawa.manga.store.Format
import app.kurokawa.manga.verify.Why
import java.io.Closeable
import java.io.File

/** What the engine needs from the machine it runs on: Android's own classes on a phone, the stand-ins on a computer. */
interface Host {
    /** The Application an extension asks for. */
    val context: Context
    val dataDir: File
    val cacheDir: File
    val versionCode: Int
    val versionName: String

    /** What the window the reader passes a site's check in calls itself: a pass is only good for the same name. */
    val userAgent: String

    /** The files this machine can run, the best first. */
    val formats: List<Format>

    /** The classes of a checked extension, over [parent]; closed when the extension is put away, if it can be. */
    fun load(file: File, parent: ClassLoader): ClassLoader

    fun unload(loader: ClassLoader) { (loader as? Closeable)?.close() }

    /** A reason only this machine has against an extension. */
    fun check(file: File): Why? = null
}
