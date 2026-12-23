package app.kurokawa.manga.net

import eu.kanade.tachiyomi.network.interceptor.RateLimitInterceptor
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.io.IOException
import java.io.InterruptedIOException
import java.util.ArrayDeque
import java.util.Queue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/** So many wait for this site already that it would not be this one's turn for long: come back in [seconds]. Nobody's fault. */
class BusyException(val seconds: Int, message: String = "The site is being asked as much as it may be") : IOException(message)

/**
 * How much one site is asked, whatever asks it: two lists and four pictures at the same time, and no more than two lists a
 * second where the source sets no limit of its own. It sits at the network, where a request waits for nothing but the
 * site's answer; were it further out, a source that asks a second thing while its first one is being made would wait for
 * itself. [windowMs] is for the tests: 0 asks as fast as it goes. [rests]: how many seconds of the pause a host asked for
 * are left ([Manners]): it may have begun while a request stood in the line, or another site may have led here.
 */
class Places(private val site: (String) -> String = { it }, private val windowMs: Long = 2000, private val lists: Int = 2, private val pictures: Int = 4, private val rests: (host: String) -> Int = { 0 }) : Interceptor {
    private class Pace(val most: Int, val ms: Long) { val begun = ArrayDeque<Long>() }
    /** A limit the site has published. It holds for all of its languages and whatever the source thinks. */
    private class Known(val site: String, val path: String, val most: Int, val ms: Long)

    private val slots = ConcurrentHashMap<String, Semaphore>()
    private val paces = ConcurrentHashMap<String, Pace>()
    private val shown = ConcurrentHashMap.newKeySet<String>()
    /** Whether every source that was seen at a site holds back on its own. */
    private val own = ConcurrentHashMap<String, Boolean>()
    /** This thread is making a request already: what it asks meanwhile, for the same answer, needs no place of its own. */
    private val inside = ThreadLocal<Boolean>()

    /** Hears each answer before the place goes to the next in the line: a pause it asks for holds for that one already. */
    internal var heard: (Response) -> Unit = {}

    /** What is asked for at [url] while [run] runs is a picture. */
    suspend fun <T> picture(url: String, run: suspend () -> T): T {
        val key = url.toHttpUrlOrNull()?.let(::plain) ?: return run()
        val mine = shown.add(key)
        try { return run() } finally { if (mine) shown.remove(key) }
    }

    private fun plain(url: HttpUrl) = url.toString().substringBefore('#')

    fun isPicture(url: HttpUrl): Boolean = plain(url) in shown

    override fun intercept(chain: Interceptor.Chain): Response {
        val url = chain.request().url
        if (inside.get() == true) { left(url); return chain.proceed(chain.request()) }
        val picture = isPicture(url)
        val slot = slots.getOrPut("${site(url.host)} $picture") { Semaphore(if (picture) pictures else lists, true) }
        val mine = try { slot.tryAcquire(PATIENCE, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) { throw InterruptedIOException() }
        if (!mine) throw BusyException(5)
        try {
            if (!picture) pace(url, chain)
            left(url)
            inside.set(true)
            return chain.proceed(chain.request()).also(heard)
        } finally {
            inside.remove()
            slot.release()
        }
    }

    private fun left(url: HttpUrl) { val s = rests(url.host); if (s > 0) throw BusyException(s, "The site asked for a pause") }

    private fun pace(url: HttpUrl, chain: Interceptor.Chain) {
        val s = site(url.host)
        val known = KNOWN.filter { it.site == s && url.encodedPath.startsWith(it.path) }
        if (known.isEmpty()) { if (windowMs > 0 && own[s] != true) wait(paces.getOrPut(s) { Pace(4, windowMs) }) }
        else for (k in known) wait(paces.getOrPut(k.site + k.path) { Pace(k.most, k.ms) })
        if (chain.call().isCanceled()) throw IOException("Canceled")
    }

    private fun wait(p: Pace) {
        val ms = synchronized(p) {
            val now = System.nanoTime() / 1_000_000
            val at = if (p.begun.size < p.most) now else maxOf(now, p.begun.first + p.ms)
            if (at - now > PATIENCE) throw BusyException(((at - now) / 1000).toInt() + 1)
            if (p.begun.size == p.most) p.begun.removeFirst()
            p.begun.addLast(at)
            at - now
        }
        if (ms > 0) try { Thread.sleep(ms) } catch (_: InterruptedException) { throw InterruptedIOException() }
    }

    /** A source of [host] asks with [client], and may have a limit of its own in it. */
    fun asks(host: String, client: OkHttpClient) { own.merge(site(host), (client.interceptors + client.networkInterceptors).any(::limits)) { a, b -> a && b } }

    // The published extensions bring a limit of their own along, under a name that says nothing: it is known by the queue in
    // it. One that is not recognised is only asked more slowly than it would like.
    private fun limits(i: Interceptor): Boolean = i is RateLimitInterceptor || "RateLimit" in i.javaClass.simpleName || queues(i) || try {
        i.javaClass.declaredFields.filter { List::class.java.isAssignableFrom(it.type) }.any { f -> f.isAccessible = true; (f.get(i) as? List<*>).orEmpty().any { it != null && queues(it) } }
    } catch (_: Exception) {
        false
    }

    private fun queues(o: Any): Boolean = try { o.javaClass.declaredFields.any { Queue::class.java.isAssignableFrom(it.type) || it.type == kotlin.collections.ArrayDeque::class.java } } catch (_: LinkageError) { false }

    private companion object {
        /** Longer than this nobody stands in the line of a site. */
        const val PATIENCE = 20_000L
        val KNOWN = listOf(Known("mangadex.org", "", 3, 1000), Known("mangadex.org", "/at-home/server/", 35, 60_000))
    }
}
