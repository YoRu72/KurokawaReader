package app.kurokawa.manga.net

import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Threads that are there while there is work and end ten seconds after it: on a phone each idle one costs memory for
 * nothing. A thread is as important as the one that made it, and a pool's lives on for others: so each begins as important
 * as any, and is as important as whoever gives it a piece of work only as long as that lasts.
 */
class Pool(name: String) : ThreadPoolExecutor(0, Int.MAX_VALUE, 10, TimeUnit.SECONDS, SynchronousQueue(), { r ->
    Thread(r, name).apply { isDaemon = true; priority = Thread.NORM_PRIORITY; contextClassLoader = Pool::class.java.classLoader }
}) {
    override fun execute(command: Runnable) {
        val mine = Thread.currentThread().priority
        if (mine == Thread.NORM_PRIORITY) super.execute(command)
        else super.execute { val t = Thread.currentThread(); t.priority = mine; try { command.run() } finally { t.priority = Thread.NORM_PRIORITY } }
    }
}
