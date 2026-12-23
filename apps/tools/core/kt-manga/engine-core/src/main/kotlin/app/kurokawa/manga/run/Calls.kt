package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import kotlinx.coroutines.Job
import kotlinx.coroutines.runBlocking
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/** One question to a source, which whoever asked may give up on. */
class Asked {
    private val job = Job()
    private val over = CountDownLatch(1)
    private var thread: Thread? = null
    @Volatile var givenUp = false
        private set

    internal val context get() = job

    @Synchronized internal fun begin(t: Thread): Boolean { if (givenUp) return false; thread = t; t.start(); return true }

    internal fun end() = over.countDown()

    internal fun await(ms: Long): Boolean = over.await(ms, TimeUnit.MILLISECONDS)

    /** Stops waiting at once, and tells the source's code to stop: most does, some never looks. */
    @Synchronized fun giveUp() {
        givenUp = true
        job.cancel()
        thread?.interrupt()
        over.countDown()
    }
}

/**
 * Runs a source's code on a thread of its own: code that hangs, loops or throws anything at all costs its own source some
 * of its places and nobody else anything.
 */
class Calls(private val places: Int = 8) {
    private val slots = ConcurrentHashMap<String, Semaphore>()

    fun <T> run(who: String, ms: Long, asked: Asked = Asked(), block: suspend () -> T): T {
        val until = System.nanoTime() + ms * 1_000_000
        val slot = slots.getOrPut(who) { Semaphore(places) }
        if (!slot.tryAcquire(ms, TimeUnit.MILLISECONDS)) throw late(ms)
        var result: Result<T>? = null
        val thread = Thread(null, {
            try {
                result = try { Result.success(runBlocking(asked.context) { block() }) } catch (t: Throwable) { Result.failure(t) }
            } finally {
                slot.release()
                asked.end()
            }
        }, "source $who").apply { isDaemon = true }
        try { if (!asked.begin(thread)) { slot.release(); throw gone() } } catch (e: OutOfMemoryError) { slot.release(); throw e }
        val inTime = asked.await(maxOf(1, (until - System.nanoTime()) / 1_000_000))
        if (asked.givenUp) throw gone()
        if (!inTime) { asked.giveUp(); throw late(ms) }
        return result!!.getOrThrow()
    }

    private fun late(ms: Long) = Fault(FaultKind.NETWORK, "no answer in ${ms / 1000} s")
    private fun gone() = Fault(FaultKind.NETWORK, "nobody waits for it any more")
}
