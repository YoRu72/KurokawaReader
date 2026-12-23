package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.net.NeedsPageException
import app.kurokawa.manga.net.Refusals
import eu.kanade.tachiyomi.network.HttpException
import java.io.EOFException
import java.io.InterruptedIOException
import java.net.SocketException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/** Turns whatever a source's code threw into one of the few things the page can say something useful about. */
internal object Faults {

    /** [from] is when the question was asked, [hosts] where that source lives: for what its code kept to itself. */
    fun of(e: Throwable, refusals: Refusals, from: Long, hosts: Set<String>): Fault {
        val chain = generateSequence(e) { it.cause }.take(16).toList()
        fun note(pick: (Refusals.Seen) -> Boolean) = refusals.since(from) { s -> hosts.any { near(it, s.host) } && pick(s) }

        chain.firstNotNullOfOrNull { it as? NeedsPageException }?.let { return needsPage(it, e) }
        chain.firstNotNullOfOrNull { it as? Fault }?.let { return it }
        note { it.needsPage != null }?.let { return needsPage(it.needsPage!!, e) }

        val code = chain.firstNotNullOfOrNull { it as? HttpException }?.code
        val said = said(chain)
        return when {
            code == 429 || (code == 503 && note { it.retryAfter != null } != null) -> Fault(FaultKind.LIMITED, said, retryAfter = note { it.retryAfter != null }?.retryAfter, cause = e)
            code == 404 || code == 410 -> Fault(FaultKind.GONE, said, cause = e)
            code == 401 || code == 402 -> Fault(FaultKind.LOCKED, said, cause = e)
            code != null && code >= 500 -> Fault(FaultKind.NETWORK, said, cause = e)
            code != null -> Fault(FaultKind.SOURCE_ERROR, said, cause = e)
            chain.any { it is VirtualMachineError } -> Fault(FaultKind.CRASHED, said, cause = e)
            chain.any { it is LinkageError || it is ClassNotFoundException } -> Fault(FaultKind.UNSUPPORTED, said, cause = e)
            chain.any(::isNetwork) -> Fault(FaultKind.NETWORK, said, cause = e)
            chain.any { it is Error } -> Fault(FaultKind.CRASHED, said, cause = e)
            else -> Fault(FaultKind.SOURCE_ERROR, said, cause = e)
        }
    }

    private fun needsPage(p: NeedsPageException, e: Throwable) = Fault(FaultKind.NEEDS_PAGE, "the site wants to be opened once", url = p.url, ua = p.ua, cause = e)

    private fun isNetwork(t: Throwable) =
        t is SocketException || t is UnknownHostException || t is InterruptedIOException || t is SSLException || t is EOFException || t.javaClass.name.startsWith("okhttp3.internal.http2.")

    /** A source's own sentence if it has one («Log in to read this»), else what kind of thing it was. */
    private fun said(chain: List<Throwable>): String {
        val t = chain.firstOrNull { !it.message.isNullOrBlank() && it.message != it.cause?.toString() } ?: chain.last()
        val message = t.message?.lineSequence()?.firstOrNull { it.isNotBlank() }?.trim()
        return (if (message == null) t.javaClass.simpleName else if (t is LinkageError || t is ClassNotFoundException) "${t.javaClass.simpleName}: $message" else message).take(300)
    }

    /** The same site: img.one.example and api.one.example are both one.example's. */
    fun near(a: String, b: String): Boolean = site(a) == site(b)

    private fun site(host: String): String {
        val parts = host.lowercase().split('.')
        if (parts.size < 3 || parts.all { p -> p.all { it.isDigit() } }) return host.lowercase()
        // one.co.uk: a short last-but-one part is not a site of its own.
        return parts.takeLast(if (parts[parts.size - 2].length <= 3 && parts.last().length == 2) 3 else 2).joinToString(".")
    }
}
