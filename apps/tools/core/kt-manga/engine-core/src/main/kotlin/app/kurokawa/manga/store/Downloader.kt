package app.kurokawa.manga.store

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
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
class Downloader(cacheDir: File, private val local: Boolean = false) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).callTimeout(3, TimeUnit.MINUTES)
        .followSslRedirects(false)
        .cache(Cache(File(cacheDir, "index_cache"), 12L * 1024 * 1024))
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
        val r = client.newCall(Request.Builder().url(url).cacheControl(how).build()).execute()
        if (r.isSuccessful) return r
        r.close()
        throw Fault(if (r.code == 429) FaultKind.LIMITED else FaultKind.NETWORK, "the repository answered ${r.code}", retryAfter = r.header("Retry-After")?.toIntOrNull())
    }

    fun close() {
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
        runCatching { client.cache?.close() }
    }
}
