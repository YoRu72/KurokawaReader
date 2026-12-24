package app.kurokawa.manga.run

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import kotlinx.coroutines.Job
import kotlinx.coroutines.runBlocking
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Future
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger

/** One question to a source, which whoever asked may give up on. */
class Asked {
    private val job = Job()
    @Volatile private var over = CountDownLatch(1)
    private var thread: Thread? = null
    private val made = System.nanoTime()
    @Volatile var givenUp = false
        private set

    /** Nobody waits for it, or the app is not in sight: its code gives way to everything else on the device. */
    @Volatile var calm = false

    /** Milliseconds until the source's own code began: what came before (its file, a place in the line) is none of its doing. */
    @Volatile var began: Long? = null
        private set

    internal val context get() = job

    /** May be called again: the same question to another file of the extension. */
    @Synchronized internal fun begin(t: Thread): Boolean {
        if (givenUp) return false
        over = CountDownLatch(1); thread = t; began = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - made)
        t.start()
        return true
    }

    internal fun end() = over.countDown()

    internal fun await(ms: Long): Boolean = over.await(ms, TimeUnit.MILLISECONDS)

    /** Waits for something of the engine's own, which goes on when the question is given up. [look] may lose its patience. */
    internal fun <T> wait(what: Future<T>, look: () -> Unit): T {
        while (true) {
            if (givenUp) throw gone()
            try { return what.get(STEP, TimeUnit.MILLISECONDS) } catch (_: TimeoutException) { look() } catch (e: ExecutionException) { throw e.cause ?: e }
        }
    }

    /** A place in the line, in short steps: nobody stands in it for a question that was given up. */
    internal fun place(line: Semaphore, ms: Long): Boolean {
        val until = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(ms)
        while (!givenUp && System.nanoTime() < until) if (line.tryAcquire(STEP, TimeUnit.MILLISECONDS)) return true
        return false
    }

    /** Stops waiting at once, and tells the source's code to stop: most does, some never looks. */
    @Synchronized fun giveUp() {
        givenUp = true
        job.cancel()
        thread?.interrupt()
        over.countDown()
    }

    internal companion object {
        private const val STEP = 50L
        fun gone() = Fault(FaultKind.NETWORK, "nobody waits for it any more")
    }
}

/**
 * Runs a source's code on a thread of its own: code that hangs, loops or throws anything at all costs its own source some
 * of its places and nobody else anything.
 */
class Calls(private val most: Int = 8) {
    private val slots = ConcurrentHashMap<String, Semaphore>()
    /** How many are still busy although their time is over: Java cannot end them. */
    private val stuck = ConcurrentHashMap<String, AtomicInteger>()

    /**
     * Never more than [places] at once for [who]. The [ms] an answer may take count from when [block] begins. [done] is
     * called once, when [block] has ended, which may be long after nobody waits for it any more, or will never begin.
     */
    fun <T> run(who: String, ms: Long, asked: Asked = Asked(), places: Int = most, done: () -> Unit = {}, block: suspend () -> T): T {
        val slot = slots.getOrPut(who) { Semaphore(places) }
        val hanging = stuck.getOrPut(who) { AtomicInteger() }
        // The next one would hang as they do: said now, and not after its time, and no core more is kept busy.
        if (hanging.get() >= HANGING) { done(); throw late(ms) }
        if (!asked.place(slot, ms)) { done(); throw if (asked.givenUp) Asked.gone() else late(ms) }
        var result: Result<T>? = null
        // 1 when it is over, or counted as one that hangs: whichever comes first.
        val state = AtomicInteger()
        val thread = Thread(null, {
            try {
                result = try { Result.success(runBlocking(asked.context) { block() }) } catch (t: Throwable) { Result.failure(t) }
            } finally {
                slot.release()
                if (!state.compareAndSet(0, 1)) hanging.decrementAndGet()
                try { done() } finally { asked.end() }
            }
        }, "source $who").apply {
            isDaemon = true
            // (On Android the background group: what is left over by the screen, and by what somebody does wait for.)
            if (asked.calm) priority = CALM
        }
        val begun = try { asked.begin(thread) } catch (e: OutOfMemoryError) { slot.release(); done(); throw e }
        if (!begun) { slot.release(); done(); throw Asked.gone() }
        val inTime = asked.await(maxOf(1, ms))
        if (asked.givenUp) throw Asked.gone()
        if (!inTime) { hanging.incrementAndGet(); if (!state.compareAndSet(0, 1)) hanging.decrementAndGet(); asked.giveUp(); throw late(ms) }
        return result!!.getOrThrow()
    }

    private fun late(ms: Long) = Fault(FaultKind.NETWORK, "no answer in ${ms / 1000} s")

    internal companion object { private const val HANGING = 3; const val CALM = Thread.NORM_PRIORITY - 1 }
}
