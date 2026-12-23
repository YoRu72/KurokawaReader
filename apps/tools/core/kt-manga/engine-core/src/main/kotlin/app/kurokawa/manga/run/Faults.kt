package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.net.BusyException
import app.kurokawa.manga.net.Checks
import app.kurokawa.manga.net.NeedsPageException
import app.kurokawa.manga.net.Refusals
import eu.kanade.tachiyomi.network.HttpException
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ProtocolException
import java.net.SocketException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/** Turns whatever a source's code threw into one of the few things the page can say something useful about. */
internal object Faults {

    /** [from] is when the question was asked, [hosts] where that source lives: for what its code kept to itself. */
    fun of(e: Throwable, refusals: Refusals, from: Long, hosts: Set<String>): Fault {
        val chain = generateSequence(e) { it.cause }.take(16).toList()
        fun note(pick: (Refusals.Seen) -> Boolean) = refusals.since(from) { s -> hosts.any { Sites.near(it, s.host) } && pick(s) }

        chain.firstNotNullOfOrNull { it as? NeedsPageException }?.let { return needsPage(it, e) }
        chain.firstNotNullOfOrNull { it as? Fault }?.let { return it }
        note { it.needsPage != null }?.let { return needsPage(it.needsPage!!, e) }

        chain.firstNotNullOfOrNull { it as? BusyException }?.let { return Fault(FaultKind.LIMITED, it.message.orEmpty(), retryAfter = it.seconds, cause = e) }

        val code = chain.firstNotNullOfOrNull { it as? HttpException }?.code
        val said = said(chain)
        // (Also when the source made something else of it: the site said so while it was asked.)
        val pause = note { it.retryAfter != null }?.retryAfter.takeIf { chain.none { it is Error } }
        val why = if (code == 451) "country" else note { it.no != null }?.no?.takeIf { code != 404 && chain.none { t -> t is Error } }?.let(::why)
        return when {
            code == 429 || (pause != null && (code == null || code == 503)) -> Fault(FaultKind.LIMITED, said, retryAfter = pause, cause = e)
            code == 404 || code == 410 -> Fault(FaultKind.GONE, said, cause = e)
            code == 401 || code == 402 -> Fault(FaultKind.LOCKED, said, cause = e)
            code != null && code >= 500 -> Fault(FaultKind.NETWORK, said, cause = e)
            code != null -> Fault(FaultKind.SOURCE_ERROR, said, cause = e, why = why)
            chain.any { it is VirtualMachineError } -> Fault(FaultKind.CRASHED, said, cause = e)
            chain.any { it is LinkageError || it is ClassNotFoundException } -> Fault(FaultKind.UNSUPPORTED, said, cause = e)
            chain.any(::isNetwork) -> Fault(FaultKind.NETWORK, said, cause = e)
            chain.any { it is Error } -> Fault(FaultKind.CRASHED, said, cause = e)
            else -> Fault(FaultKind.SOURCE_ERROR, said, cause = e, why = why)
        }
    }

    /** An empty answer, while the site refused what was asked for it: the source did not notice, and «nothing there» would be a lie. */
    fun swallowed(refusals: Refusals, from: Long, hosts: Set<String>): Fault? = refusals.since(from) { s -> !s.picture && (s.no == null || s.no!!.kind !in BARE) && hosts.any { Sites.near(it, s.host) } }?.let { s ->
        s.needsPage?.let { needsPage(it, it) } ?: s.no?.let { Fault(FaultKind.SOURCE_ERROR, "the site refused", why = why(it)) } ?: Fault(FaultKind.LIMITED, "the site asked for a pause", retryAfter = s.retryAfter)
    }

    private fun needsPage(p: NeedsPageException, e: Throwable) = Fault(FaultKind.NEEDS_PAGE, "the site wants to be opened once", url = p.url, ua = p.ua, cause = e, check = p.check)

    private fun why(v: Checks.Verdict): String? = v.family.wire.takeIf { v.family == Checks.Family.REFUSED || v.family == Checks.Family.COUNTRY }

    /** A status and no more: it may have been about one thing among others the source asked for. */
    private val BARE = setOf("401", "402", "403")

    private fun isNetwork(t: Throwable) =
        t is SocketException || t is UnknownHostException || t is InterruptedIOException || t is SSLException || t is EOFException || t.javaClass.name.startsWith("okhttp3.internal.http2.") ||
            // (What the network client itself gives up on, as a proxy that refuses; a source that throws the same kind has something to say.)
            (t is IOException && t !is ProtocolException && t.stackTrace.firstOrNull()?.className.orEmpty().startsWith("okhttp3.internal."))

    /** A source's own sentence if it has one («Log in to read this»), else what kind of thing it was. */
    private fun said(chain: List<Throwable>): String {
        val t = chain.firstOrNull { !it.message.isNullOrBlank() && it.message != it.cause?.toString() } ?: chain.last()
        val message = t.message?.lineSequence()?.firstOrNull { it.isNotBlank() }?.trim()
        return (if (message == null) t.javaClass.simpleName else if (t is LinkageError || t is ClassNotFoundException) "${t.javaClass.simpleName}: $message" else message).take(300)
    }
}
