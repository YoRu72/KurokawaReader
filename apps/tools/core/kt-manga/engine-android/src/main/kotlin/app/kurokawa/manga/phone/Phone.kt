package app.kurokawa.manga.phone

import android.content.Context
import android.os.Bundle
import android.util.Log
import app.kurokawa.manga.http.EngineServer
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.run.Engine
import java.util.function.Consumer

/**
 * The engine as the app's own service holds it (native/android/KtMangaService.java). The two are built apart and share no
 * class but Java's and Android's: what goes between them is here, called by its name.
 */
object Phone {
    private class Running(val host: PhoneHost, val engine: Engine, val server: EngineServer) { val door = Bundle().apply { putInt("port", server.port); putString("key", server.key) } }

    private var running: Running? = null

    /** Starts it, or answers with the one that runs: where it listens, and the key its questions need. [start]: ua, version, code, adult («on», «off», nothing), proxy. [queue] is told how the downloads stand. */
    @JvmStatic @Synchronized fun open(app: Context, start: Bundle, queue: Consumer<Bundle>): Bundle {
        running?.let { r -> start.getString("adult")?.let { r.engine.options(null, it == "on") }; return r.door }
        val host = PhoneHost(app.applicationContext, start.getInt("code"), start.getString("version", "0"), start.getString("ua", ""), start.getInt("proxy"), start.getBoolean("fell"))
        val engine = Engine(host, Repo.builtIn())
        engine.onJobs = { s -> queue.accept(Bundle().apply { putInt("active", s.active); putBoolean("idle", s.running == 0); putInt("ready", s.ready); putInt("failed", s.failed); putLong("speed", s.speed); putString("waits", s.waits); putString("title", s.title) }) }
        start.getString("adult")?.let { engine.options(null, it == "on") }
        return try { Running(host, engine, EngineServer(engine, EngineServer.APP)).also { running = it }.door } catch (t: Throwable) { engine.close(); throw t }
    }

    /** The reader's choice of DNS is another one now ([PhoneHost.proxy]). */
    @JvmStatic fun reach(proxy: Int) { now()?.run { if (host.proxy != proxy) { host.proxy = proxy; engine.reachChanged() } } }

    /** The reader was on a site's page, and its cookies are here already: the site is asked again, once. */
    @JvmStatic fun passed(url: String) { now()?.engine?.passed(url) }

    /** The engine as on its first day, but for the chapters that were downloaded. The next question starts it anew. */
    @JvmStatic fun wipe(app: Context) { close(); PhoneHost(app.applicationContext, 0, "0", "", 0).forgetAll() }

    /** Memory is short: what is not in use is put away. */
    @JvmStatic fun rest() { now()?.engine?.rest() }

    /** For how many ms nobody has wanted anything. */
    @JvmStatic fun quiet(): Long = now()?.server?.quiet() ?: 0

    @JvmStatic fun close() {
        val r = synchronized(this) { running.also { running = null } } ?: return
        r.server.close()
        r.engine.close()
    }

    @Synchronized private fun now() = running

    /** An extension's own thread that fails ends itself, and not the engine. The phone's main thread cannot go on without what it was doing. */
    @JvmStatic fun guard(main: Thread) {
        val before = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e -> if (t === main) before?.uncaughtException(t, e) else Log.w("manga", "a thread ended: ${t.name}", e) }
    }
}
