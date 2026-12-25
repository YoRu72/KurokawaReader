package app.kurokawa.manga.store

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.net.Manners
import okhttp3.Cache
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okio.Buffer
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/** For the repositories only: no cookies, nothing of the sources' own client. [local] lets the tests serve from this machine. */
class Downloader(cacheDir: File, private val local: Boolean = false, reach: (OkHttpClient.Builder) -> Unit = {}, private val manners: Manners = Manners()) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).callTimeout(3, TimeUnit.MINUTES)
        .followSslRedirects(false)
        .cache(Cache(File(cacheDir, "index_cache"), 12L * 1024 * 1024))
        .apply(reach)
        .build()

    /** A list of extensions. Unchanged lists cost one small question. */
    fun bytes(url: String, most: Long = 16L * 1024 * 1024): ByteArray = get(url, CacheControl.Builder().noCache().build()).use { r ->
        val out = Buffer()
        val from = r.body.source()
        while (true) { val n = from.read(out, 64 * 1024); if (n < 0) break; if (out.size > most) throw IOException("too large") }
        out.readByteArray()
    }

    fun file(url: String, to: File, most: Long = 32L * 1024 * 1024) {
        get(url, CacheControl.Builder().noStore().build()).use { r ->
            if (r.body.contentLength() > most) throw Fault(FaultKind.UNTRUSTED, "the file is too large to be an extension")
            to.parentFile.mkdirs()
            to.drop()
            to.createNewFile()
            // Phones refuse to load code from a file that can still be written: closed to others before anything is in it.
            to.outputStream().use { out ->
                to.setReadOnly()
                val part = ByteArray(64 * 1024)
                val from = r.body.byteStream()
                var total = 0L
                while (true) {
                    val n = from.read(part)
                    if (n < 0) break
                    total += n
                    if (total > most) throw Fault(FaultKind.UNTRUSTED, "the file is too large to be an extension")
                    out.write(part, 0, n)
                }
            }
        }
    }

    private fun get(url: String, how: CacheControl): Response {
        if (!url.startsWith("https://") && !(local && url.startsWith("http://127.0.0.1:"))) throw Fault(FaultKind.UNTRUSTED, "not a secure address: $url")
        val request = Request.Builder().url(url).cacheControl(how).build()
        manners.rests(request.url.host).let { if (it > 0) throw Fault(FaultKind.LIMITED, "the repository asked for a pause", retryAfter = it) }
        val r = client.newCall(request).execute()
        if (r.isSuccessful) { manners.answered(request.url.host); return r }
        r.close()
        // (Where it came from in the end: a list may lead to another machine.)
        val wait = manners.said(r.request.url.host, r.code, r.headers)
        val kind = when (r.code) { 401, 403, 404, 410, 451 -> FaultKind.GONE; else -> if (wait != null) FaultKind.LIMITED else FaultKind.NETWORK }
        throw Fault(kind, "the repository answered ${r.code}", retryAfter = wait)
    }

    /** What is kept of their answers, in bytes. */
    fun kept(): Long = try { client.cache?.size() ?: 0 } catch (_: IOException) { 0 }

    fun clearKept() { try { client.cache?.evictAll() } catch (_: IOException) { /* it stays */ } }

    fun close() {
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
        runCatching { client.cache?.close() }
    }
}
