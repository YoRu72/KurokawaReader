package app.kurokawa.manga.phone

import android.app.Application
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.content.SharedPreferences
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.os.Bundle
import android.os.Handler
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

/**
 * The app as extensions see it: folders, databases and settings of their own, none of the app's, and nothing they could
 * open or start. This keeps them apart by name and is no wall: they run as the same user of the phone.
 */
internal class OwnContext(app: Context, private val home: File, private val cache: File) : ContextWrapper(app) {
    lateinit var application: Application

    override fun getApplicationContext(): Context = application

    private fun made(name: String) = File(home, name).apply { mkdirs() }
    override fun getDataDir(): File = home.apply { mkdirs() }
    override fun getFilesDir(): File = made("files")
    override fun getNoBackupFilesDir(): File = made("no_backup")
    override fun getDir(name: String, mode: Int): File = made("app_${plain(name)}")
    override fun getCacheDir(): File = cache.apply { mkdirs() }
    override fun getCodeCacheDir(): File = File(cache, "code").apply { mkdirs() }
    override fun getExternalFilesDir(type: String?): File = made("external/${plain(type.orEmpty().ifEmpty { "files" })}")
    override fun getExternalFilesDirs(type: String?): Array<File> = arrayOf(getExternalFilesDir(type))
    override fun getExternalCacheDir(): File = File(cache, "external").apply { mkdirs() }
    override fun getExternalCacheDirs(): Array<File> = arrayOf(externalCacheDir)
    override fun getObbDir(): File = made("obb")
    override fun getFileStreamPath(name: String): File = File(filesDir, plain(name))
    override fun openFileInput(name: String): FileInputStream = FileInputStream(getFileStreamPath(name))
    override fun openFileOutput(name: String, mode: Int): FileOutputStream = FileOutputStream(getFileStreamPath(name), mode and Context.MODE_APPEND != 0)
    override fun deleteFile(name: String): Boolean = getFileStreamPath(name).delete()
    override fun fileList(): Array<out String> = filesDir.list().orEmpty()

    override fun getDatabasePath(name: String): File = File(made("databases"), plain(name))
    override fun openOrCreateDatabase(name: String, mode: Int, factory: SQLiteDatabase.CursorFactory?): SQLiteDatabase = SQLiteDatabase.openOrCreateDatabase(getDatabasePath(name), factory)
    override fun openOrCreateDatabase(name: String, mode: Int, factory: SQLiteDatabase.CursorFactory?, errors: DatabaseErrorHandler?): SQLiteDatabase = SQLiteDatabase.openOrCreateDatabase(getDatabasePath(name).path, factory, errors)
    override fun deleteDatabase(name: String): Boolean = SQLiteDatabase.deleteDatabase(getDatabasePath(name))
    override fun databaseList(): Array<out String> = made("databases").list().orEmpty()

    override fun getSharedPreferences(name: String, mode: Int): SharedPreferences = super.getSharedPreferences(MARK + name, Context.MODE_PRIVATE)
    override fun deleteSharedPreferences(name: String): Boolean = super.deleteSharedPreferences(MARK + name)

    override fun createDeviceProtectedStorageContext(): Context = this
    override fun createPackageContext(name: String, flags: Int): Context = this

    // Nothing is opened, started or told from here: a site's page is shown by the app, when its reader asks for it.
    override fun startActivity(i: Intent?) {}
    override fun startActivity(i: Intent?, options: Bundle?) {}
    override fun startActivities(i: Array<out Intent>?) {}
    override fun startActivities(i: Array<out Intent>?, options: Bundle?) {}
    override fun startService(i: Intent?): ComponentName? = null
    override fun startForegroundService(i: Intent?): ComponentName? = null
    override fun stopService(i: Intent?): Boolean = false
    override fun bindService(i: Intent, c: ServiceConnection, flags: Int): Boolean = false
    override fun sendBroadcast(i: Intent?) {}
    override fun sendBroadcast(i: Intent?, permission: String?) {}
    override fun sendOrderedBroadcast(i: Intent?, permission: String?) {}
    override fun registerReceiver(r: BroadcastReceiver?, f: IntentFilter?): Intent? = null
    override fun registerReceiver(r: BroadcastReceiver?, f: IntentFilter?, flags: Int): Intent? = null
    override fun registerReceiver(r: BroadcastReceiver?, f: IntentFilter?, permission: String?, h: Handler?): Intent? = null
    override fun registerReceiver(r: BroadcastReceiver?, f: IntentFilter?, permission: String?, h: Handler?, flags: Int): Intent? = null
    override fun unregisterReceiver(r: BroadcastReceiver?) {}

    /** All settings made here, for when everything is wiped. */
    fun forget() {
        val dir = File(baseContext.dataDir, "shared_prefs")
        dir.list().orEmpty().filter { it.startsWith(MARK) }.forEach { super.deleteSharedPreferences(it.removeSuffix(".bak").removeSuffix(".xml")) }
        home.deleteRecursively()
        cache.deleteRecursively()
    }

    private companion object {
        /** Before the name of each file of settings, in the app's one folder for them. */
        const val MARK = "manga."
        /** A name, and never a way out of the folder. */
        fun plain(name: String): String = name.replace('/', '_').let { if (it == ".." || it == ".") "_" else it }
    }
}

/** What an extension gets when it asks for the application. */
internal class OwnApplication(base: OwnContext) : Application() {
    init { attachBaseContext(base); base.application = this }
}
