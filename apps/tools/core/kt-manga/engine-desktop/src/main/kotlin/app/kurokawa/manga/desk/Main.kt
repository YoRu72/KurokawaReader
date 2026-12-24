package app.kurokawa.manga.desk

import app.kurokawa.manga.WIRE
import app.kurokawa.manga.http.EngineServer
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.run.Engine
import kotlinx.serialization.Serializable
import okio.ByteString.Companion.decodeBase64
import java.io.File
import java.io.IOException
import java.io.PrintStream
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.system.exitProcess

/** What the app says when it starts this program: one line of JSON on standard input, so that nothing of it can be read off the list of running programs. */
@Serializable
internal class Start(
    val data: String,
    val cache: String,
    val ua: String,
    val version: String = "0",
    val code: Int = 0,
    val adult: Boolean? = null,
    /** 32 bytes the app keeps for the user with the system's own protection. */
    val vault: String? = null,
    val proxy: Through? = null,
    /** The one before this ended by itself. */
    val fell: Boolean = false,
    /** For the tests: a list on this machine instead of the built-in repositories. */
    val repos: List<Repo>? = null,
)

/** The answer, one line on standard output: where the engine listens, and the key its questions need. */
@Serializable
internal class Started(val port: Int, val key: String)

/**
 * The engine for the app on a computer. It ends when the app closes its standard input, which the system does too when the
 * app is gone: nobody is left with an engine that nothing belongs to.
 */
fun main(args: Array<String>) {
    if (args.firstOrNull() == "--look") return look(args.drop(1))
    if (args.firstOrNull() == "--check") exitProcess(selfCheck())
    // An extension may print; the one line belongs to the app.
    val out = System.out
    System.setOut(PrintStream(System.err, true))
    val input = System.`in`.bufferedReader()
    val start = WIRE.decodeFromString<Start>(input.readLine() ?: return)
    val local = start.repos != null
    val host = DeskHost(File(start.data), File(start.cache), start.code, start.version, start.ua, "app.kurokawa.tools", Cover(start.vault?.decodeBase64()?.toByteArray()), start.proxy, start.fell)
    val engine = Engine(host, start.repos ?: Repo.builtIn(), local = local)
    if (start.adult != null) engine.options(null, start.adult)
    val server = EngineServer(engine, if (local) EngineServer.APP + "http://127.0.0.1" else EngineServer.APP)
    out.println(WIRE.encodeToString(Started(server.port, server.key)))
    out.flush()
    try { while (input.read() >= 0) Unit } catch (_: IOException) {}
    // Whatever a source's code is still doing has two seconds to end.
    thread(isDaemon = true) { TimeUnit.SECONDS.sleep(2); Runtime.getRuntime().halt(0) }
    server.close()
    engine.close()
    exitProcess(0)
}
