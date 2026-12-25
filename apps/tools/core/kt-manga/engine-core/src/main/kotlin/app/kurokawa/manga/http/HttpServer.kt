package app.kurokawa.manga.http

import app.kurokawa.manga.run.Asked
import java.io.BufferedInputStream
import java.io.Closeable
import java.io.IOException
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.SecureRandom
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** [cut]: whoever asks did not know the key; the much they sent along was not read, and the connection ends with the answer. */
internal class Request(val method: String, val path: String, val query: String, private val headers: Map<String, String>, val body: ByteArray, val cut: Boolean = false) {
    fun header(name: String): String? = headers[name.lowercase()]
}

/** One answer: either [send] at once, or [begin] and then [write]. */
internal class Reply(private val out: OutputStream, private val close: Boolean) {
    var started = false
        private set
    /** The answer's length is not known: its end is the connection's. */
    var endsWithConnection = close
        private set

    fun begin(status: Int, headers: Map<String, String>, length: Long) {
        check(!started)
        started = true
        if (length < 0) endsWithConnection = true
        val head = StringBuilder("HTTP/1.1 ").append(status).append(' ').append(if (status < 400) "OK" else "Error").append("\r\n")
        for ((k, v) in headers) head.append(k).append(": ").append(v.replace(Regex("[\\r\\n]"), " ")).append("\r\n")
        if (length >= 0 && status != 204 && status != 304) head.append("Content-Length: ").append(length).append("\r\n")
        head.append("Connection: ").append(if (endsWithConnection) "close" else "keep-alive").append("\r\n\r\n")
        out.write(head.toString().toByteArray(Charsets.ISO_8859_1))
    }

    fun write(bytes: ByteArray, n: Int = bytes.size) = out.write(bytes, 0, n)

    fun send(status: Int, headers: Map<String, String>, body: ByteArray) { begin(status, headers, body.size.toLong()); write(body) }
}

/**
 * A server for this machine only, on a port the system picks. Small on purpose: requests of known length, one at a time
 * per connection. While an answer is made it keeps listening on the connection, because a page that is left closes it,
 * and then nobody wants the answer any more. [known]: whether the head says that the body is worth reading; any program
 * on the machine can send one. [wanted]: the port to be on when nobody else is; 0: any.
 */
internal class HttpServer(private val threads: ExecutorService, wanted: Int = 0, private val known: HttpServer.(Request) -> Boolean = { true }, private val answer: HttpServer.(Request, Reply, Asked) -> Unit) : Closeable {
    private val socket = listen(wanted)
    private val open = Collections.synchronizedSet(HashSet<Socket>())
    private val count = AtomicInteger()
    private val over = CountDownLatch(1)
    val port: Int get() = socket.localPort

    init {
        threads.execute {
            while (!socket.isClosed) {
                val s = try { socket.accept() } catch (_: IOException) { continue }
                if (count.incrementAndGet() > MOST_CONNECTIONS) { count.decrementAndGet(); s.quietly(); continue }
                open += s
                threads.execute { try { serve(s) } catch (_: IOException) {} catch (_: InterruptedException) {} finally { open -= s; count.decrementAndGet(); s.quietly() } }
            }
            over.countDown()
        }
    }

    private fun serve(s: Socket) {
        s.tcpNoDelay = true
        s.soTimeout = 10_000
        val from = BufferedInputStream(s.getInputStream(), 16 * 1024)
        val out = s.getOutputStream().buffered(16 * 1024)
        while (true) {
            val r = read(from, out) ?: return
            val asked = Asked()
            val done = CountDownLatch(1)
            val reply = Reply(out, close = r.cut || r.header("connection").equals("close", ignoreCase = true))
            threads.execute {
                try {
                    answer(r, reply, asked)
                    out.flush()
                    if (reply.endsWithConnection) s.quietly()
                } catch (_: Throwable) {
                    // Half an answer cannot be taken back; the browser sees that it is cut.
                    s.quietly()
                } finally { done.countDown() }
            }
            // The next question, or the other side going away.
            val more = waitForMore(from, done)
            if (!more) asked.giveUp()
            done.await()
            if (!more || s.isClosed) return
        }
    }

    private fun waitForMore(from: BufferedInputStream, done: CountDownLatch): Boolean {
        var idle = 0
        while (true) {
            from.mark(1)
            try {
                val b = from.read()
                if (b >= 0) from.reset()
                return b >= 0
            } catch (_: SocketTimeoutException) {
                if (done.count == 0L && ++idle >= 3) return false
            } catch (_: IOException) {
                return false
            }
        }
    }

    private fun read(from: BufferedInputStream, out: OutputStream): Request? {
        val line = StringBuilder()
        var left = MOST_HEAD
        // From its first byte on: a question that comes a byte at a time would keep a connection for ever.
        var ends = 0L
        fun came() { if (ends == 0L) ends = System.nanoTime() + MOST_TIME else if (System.nanoTime() > ends) throw IOException("too slow") }
        fun line(): String? {
            line.setLength(0)
            while (true) {
                val b = from.read()
                if (b < 0) return null
                came()
                if (--left < 0) throw IOException("too long")
                if (b == '\n'.code) { if (line.isNotEmpty() && line.last() == '\r') line.setLength(line.length - 1); return line.toString() }
                line.append(b.toChar())
            }
        }
        fun bad(status: Int): Request? { Reply(out, close = true).send(status, emptyMap(), ByteArray(0)); out.flush(); return null }

        val first = (line() ?: return null).split(' ')
        if (first.size != 3 || !first[2].startsWith("HTTP/1.") || !first[1].startsWith("/")) return bad(400)
        val headers = HashMap<String, String>()
        while (true) {
            val h = line() ?: return null
            if (h.isEmpty()) break
            val at = h.indexOf(':')
            // Twice the same header is how two readers are made to see two different questions.
            if (at < 1 || headers.put(h.substring(0, at).trim().lowercase(), h.substring(at + 1).trim()) != null) return bad(400)
        }
        if ("transfer-encoding" in headers) return bad(411)
        val n = headers["content-length"]?.let { it.toIntOrNull() ?: return bad(400) } ?: 0
        if (n < 0 || n > MOST_BODY) return bad(413)
        val head = Request(first[0], first[1].substringBefore('?'), first[1].substringAfter('?', ""), headers, ByteArray(0), cut = n > SMALL)
        if (n > SMALL && !known(head)) return head
        val body = ByteArray(n)
        var got = 0
        while (got < n) { val m = from.read(body, got, n - got); if (m < 0) return null; came(); got += m }
        return Request(head.method, head.path, head.query, headers, body)
    }

    override fun close() {
        socket.quietly()
        // (Broken off, not said goodbye to: one that waits for the other side's goodbye holds the port, and Windows gives it to nobody meanwhile.)
        synchronized(open) { open.toList() }.forEach { try { it.setSoLinger(true, 0) } catch (_: IOException) {}; it.quietly() }
        // (The port is only free when nobody listens any more, and the next one may want it.)
        over.await(1, TimeUnit.SECONDS)
    }

    private fun Closeable.quietly() { try { close() } catch (_: IOException) {} }

    companion object {
        /** A port to stay on: one that no program is given for a connection it makes, so that it is free the next time too. */
        fun lasting(): Int = 20_000 + SecureRandom().nextInt(12_000)

        private fun listen(wanted: Int): ServerSocket {
            val here = InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))
            fun at(port: Int) = try { ServerSocket(port, 64, here) } catch (_: IOException) { null }
            // (The one before may be a moment in letting go of it: another port is another address for every cover.)
            if (wanted > 0) { for (turn in 0..15) { if (turn > 0) Thread.sleep(100); at(wanted)?.let { return it } }; repeat(2) { at(lasting())?.let { return it } } }
            return ServerSocket(0, 64, here)
        }

        private const val MOST_CONNECTIONS = 64
        private const val MOST_HEAD = 32 * 1024
        private const val MOST_TIME = 5_000_000_000
        // (A hundred chapters are added at once, each with every place it can be had at.)
        private const val MOST_BODY = 16 * 1024 * 1024
        private const val SMALL = 64 * 1024
    }
}
