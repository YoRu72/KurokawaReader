package app.kurokawa.manga.net

import java.io.IOException

/**
 * The site shows its own check («are you a person?») instead of an answer. The engine does nothing about it: the page is
 * shown to the reader, who passes it, and the call is made again. [ua] is what the refused request called itself, because a
 * pass is only good for the browser that got it.
 */
class NeedsPageException(val url: String, val ua: String) : IOException("The site wants to be opened once: $url")

/**
 * What sites answered lately, for telling the reader why a call failed: some extensions swallow a refusal and then fail
 * over something else, and the wait a site asks for is lost by the time an extension reports «HTTP error 429».
 */
class Refusals {
    class Seen(val at: Long, val needsPage: NeedsPageException?, val retryAfter: Int?, val host: String)

    private val last = ArrayDeque<Seen>()

    @Synchronized internal fun note(seen: Seen) {
        if (last.size >= 64) last.removeFirst()
        last.addLast(seen)
    }

    /** The newest refusal of [hosts] since [from] (System.nanoTime) that [pick] accepts. */
    @Synchronized fun since(from: Long, hosts: Set<String>, pick: (Seen) -> Boolean): Seen? =
        last.lastOrNull { it.at - from >= 0 && it.host in hosts && pick(it) }
}
