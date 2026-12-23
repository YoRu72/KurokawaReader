package app.kurokawa.manga.net

import okhttp3.Interceptor
import okhttp3.Response
import okhttp3.ResponseBody.Companion.asResponseBody
import okio.Buffer
import okio.ForwardingSource
import okio.buffer
import java.io.IOException

/**
 * How long an answer may be, counted as it is unpacked: a few hundred kilobytes can become hundreds of megabytes, and the
 * memory is every source's. [text]: for pages, lists and scripts, which are read whole; [other]: for pictures and archives.
 */
class Bounds(private val text: Long = 32L * 1024 * 1024, private val other: Long = 128L * 1024 * 1024) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val r = chain.proceed(chain.request())
        val type = r.body.contentType()
        val most = if (type == null || type.type == "text" || WORDS.any { it in type.subtype }) text else other
        if (r.body.contentLength() > most) { r.close(); throw TooLong() }
        val counted = object : ForwardingSource(r.body.source()) {
            private var n = 0L
            override fun read(sink: Buffer, byteCount: Long): Long {
                val m = super.read(sink, byteCount)
                if (m > 0) { n += m; if (n > most) throw TooLong() }
                return m
            }
        }
        return r.newBuilder().body(counted.buffer().asResponseBody(type, r.body.contentLength())).build()
    }

    private class TooLong : IOException("The site's answer is too long")

    private companion object { val WORDS = listOf("json", "html", "xml", "javascript") }
}
