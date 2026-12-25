package app.kurokawa.manga.jobs

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WireChapter
import app.kurokawa.manga.net.Pool
import app.kurokawa.manga.run.Asked
import app.kurokawa.manga.run.Picture
import app.kurokawa.manga.run.PictureSink
import app.kurokawa.manga.store.replaceWith
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/** What the queue asks of the engine: a chapter's pages and one picture, each a question like the page's own. */
interface Chapters {
    /** Who is asked when this source is: sources of one site stand in one line. */
    fun site(source: Long): String
    fun name(source: Long): String?
    /** [of]: the address of the chapter's work, where [url] does not say which that is. [row]: what is known of the chapter, for a source that asks for it. */
    fun pages(source: Long, url: String, note: String?, of: String?, row: WireChapter, asked: Asked): List<Picture>
    fun picture(source: Long, page: Picture, sink: PictureSink, asked: Asked)
    /** What the reader does at this site at the moment: they go first. */
    fun reader(site: String): Reader
    /** Not for a source for adults while the reader has them switched off: what is to come from there waits. */
    fun may(source: Long): Boolean = true
}
enum class Reader { AWAY, NEAR, WAITING }

/** What the queue asks of the machine. */
interface Ground {
    enum class Net { NONE, METERED, FREE }
    fun net(): Net
    fun room(dir: File): Long = dir.usableSpace
    /** A chapter's file is there. */
    fun written(file: File) {}
}

/** How long is waited for what, in milliseconds; the tests are quicker. */
class Steps(
    /** Between the tries of one page. */ val page: List<Long> = listOf(2_000, 5_000, 15_000),
    /** After a site asked for a pause without saying how long. */ val limit: List<Long> = listOf(30_000, 120_000, 600_000),
    /** A site that has lost three chapters in a row is left alone. */ val rest: List<Long> = listOf(300_000, 1_800_000, 7_200_000),
    val look: Long = 30_000, val event: Long = 250, val say: Long = 1000, val reader: Long = 200,
)

/** The queue as a notification tells it. [active]: chapters that go on by themselves; [running]: those under way now. */
class Standing(val active: Int, val running: Int, val ready: Int, val failed: Int, val speed: Long, val waits: String?, val title: String?)

/**
 * The chapters to download (src/manga/jobsNative.ts says what must hold): kept on the disk, one small file each, and going
 * on without the page. One line per site and one chapter at a time in each, so that no site is asked for more than a reader
 * would ask of it, and so that more chapters at once means more sites and never a harder pull at one.
 *
 * A chapter is written as a file only when every one of its pages is here and is a picture. Pages of two uploads never
 * meet in one file, unless they are proven to be the same upload at another place.
 */
class Jobs(private val dir: File, private val chapters: Chapters, private val ground: Ground, private val now: () -> Long = System::currentTimeMillis, private val steps: Steps = Steps(), private val told: (Standing) -> Unit = {}) : Closeable {
    private val lock = ReentrantLock()
    private val moved = lock.newCondition()
    private val threads = Pool("manga download")
    private val timer = ScheduledThreadPoolExecutor(1) { r -> Thread(r, "manga queue").apply { isDaemon = true } }.apply { setKeepAliveTime(10, TimeUnit.SECONDS); allowCoreThreadTimeOut(true) }
    private val pagesDir = File(dir, "pages")

    // ---- all of this under the lock
    private val jobs = LinkedHashMap<String, Job>()
    private val runs = HashMap<String, Run>()
    private val lanes = HashMap<String, Lane>()
    private val gone = ArrayDeque<Pair<Long, String>>()
    private var seq = 0L
    private var options = read(File(dir, "options.json")) ?: JsonObject(emptyMap())
    private var wake: ScheduledFuture<*>? = null
    private var closed = false
    /** Since the queue was last empty. */
    private var ready = 0
    private var failed = 0
    private var saidAt = 0L; private var saidActive = -1; private var saying: ScheduledFuture<*>? = null

    private val atOnce get() = (options.number("atOnce")?.toInt() ?: 2).coerceIn(1, 5)
    private val root get() = options.text("root")?.let(::File)

    /** One site: until when it is left alone, and how many pictures are asked for at once. */
    private class Lane { var until = 0L; var limits = 0; var lost = 0; var rests = 0; @Volatile var most = MOST; var good = 0; /** Left alone by our own choice, not by the site's word. */ var resting = false }

    init {
        dir.mkdirs()
        val all = dir.listFiles().orEmpty().filter { it.extension == "json" && it.nameWithoutExtension.length == 20 }.mapNotNull { f -> read(f)?.let { runCatching { Job(it) }.getOrNull() } }.associateByTo(HashMap()) { it.key }
        val order = (runCatching { JSON.parseToJsonElement(File(dir, "order.json").readText()) as JsonArray }.getOrNull().orEmpty()).mapNotNull { (it as? JsonPrimitive)?.content }
        (order.mapNotNull(all::remove) + all.values.sortedBy { it.asked.number("addedAt") ?: 0 }).forEach { j ->
            // A chapter whose file somebody took away is not here any more, while the folder it was in is.
            val f = j.file?.let(::File)
            if (j.ready && f != null && !f.exists() && f.parentFile?.parentFile?.isDirectory == true) { File(dir, "${j.key}.json").delete(); return@forEach }
            if (!j.ready) { j.stage = Job.WAITING; if (j.pause != "user") j.pause = null }
            jobs[j.id] = j
        }
        pagesDir.listFiles().orEmpty().filter { d -> jobs.values.none { it.key == d.name && !it.ready } }.forEach { it.deleteRecursively() }
        lock.withLock { seq = 1; jobs.values.forEach { it.seq = 1 }; turn(); say() }
    }

    // ---- what the page asks

    fun add(more: List<JsonObject>, order: List<String>?, options: JsonObject?) = lock.withLock {
        if (options != null) { this.options = options; File(dir, "options.json").replaceWith(options.toString()); jobs.values.filter { it.error == "folder" }.forEach { it.error = null; touch(it) } }
        for (o in more) {
            val j = Job(JsonObject(o - Job.LIVE)); val had = jobs[j.id]
            if (had?.ready == true && File(had.file.orEmpty()).exists()) continue
            had?.let(::halt)
            j.total = j.ways.firstOrNull()?.release?.number("pages")?.toInt() ?: 0
            j.done = had?.done ?: 0
            j.pause = o.text("pause")?.takeIf { it == "user" }
            // (The place it had in the queue stays its place.)
            jobs[j.id] = j; save(j); touch(j)
        }
        if (order != null) {
            val at = order.withIndex().associate { it.value to it.index }; val line = jobs.values.toMutableList()
            val slots = line.indices.filter { line[it].id in at }; val sorted = slots.map { line[it] }.sortedBy { at.getValue(it.id) }
            slots.forEachIndexed { i, s -> line[s] = sorted[i] }
            jobs.clear(); line.forEach { jobs[it.id] = it }
        }
        if (more.isNotEmpty() || order != null) saveOrder()
        turn()
    }

    fun pause(ids: List<String>) = lock.withLock {
        for (j in ids.mapNotNull(jobs::get)) if (!j.ready) { halt(j); j.stage = Job.WAITING; j.pause = "user"; save(j); touch(j) }
        turn()
    }

    fun resume(ids: List<String>) = lock.withLock { for (j in ids.mapNotNull(jobs::get)) goOn(j); turn() }

    private fun goOn(j: Job) {
        if (j.ready) return
        j.pause = null; j.limits = 0; j.notBefore = 0
        when (j.error) {
            null, "space" -> {}
            "folder" -> jobs.values.filter { it.error == "folder" && it !== j }.forEach { it.error = null; save(it); touch(it) }
            // The way the reader has just opened, and not the first one again.
            "needs-page" -> j.tried = emptyList()
            else -> { j.place = 0; j.tried = emptyList() }
        }
        j.error = null
        j.ways.getOrNull(j.place)?.let { lanes[chapters.site(it.source)] }?.let { if (it.resting) { it.until = 0; it.lost = 0; it.resting = false } }
        save(j); touch(j)
    }

    /** Its reader was on this site's page. */
    fun passed(site: String) = lock.withLock {
        for (j in jobs.values.toList()) if (j.error == "needs-page" && j.ways.getOrNull(j.place)?.let { chapters.site(it.source) } == site) goOn(j)
        turn()
    }

    fun remove(ids: List<String>) = lock.withLock {
        for (id in ids) {
            val j = jobs.remove(id) ?: continue
            halt(j)
            File(dir, "${j.key}.json").delete()
            File(pagesDir, j.key).deleteRecursively()
            j.file?.let(::File)?.let { f -> if (f.extension == "cbz" && made(j, f) && f.delete()) f.parentFile?.let { d -> if (d.list()?.isEmpty() == true) d.delete() } }
            gone += ++seq to id; while (gone.size > 2000) gone.removeFirst()
        }
        moved.signalAll(); saveOrder(); turn()
    }

    /** The very file this queue wrote for it: not another one its reader has put under that name since. */
    private fun made(j: Job, f: File) = f.length() == j.bytes || j.isIn(Cbz.read(f)?.second)

    fun list(): List<JsonObject> = lock.withLock { jobs.values.map { it.whole() } }

    /** What changed after [since] (-1: from now on), as soon as something has, or after [ms]. */
    fun watch(since: Long, ms: Long): JsonObject = lock.withLock {
        // (A larger count than ours is that of an engine before this one.)
        val from = if (since < 0) seq else if (since > seq) 0 else since
        fun any() = seq > from
        var left = TimeUnit.MILLISECONDS.toNanos(if (since < 0) 0 else ms)
        while (!any() && left > 0 && !closed) left = moved.awaitNanos(left)
        // (Several at once are told together, four times a second at most.)
        if (any() && since >= 0) { var few = TimeUnit.MILLISECONDS.toNanos(steps.event); while (few > 0 && !closed) few = moved.awaitNanos(few) }
        buildJsonObject {
            put("seq", seq); put("jobs", JsonArray(jobs.values.filter { it.seq > from }.map { it.live() }))
            gone.filter { it.first > from && it.second !in jobs }.map { JsonPrimitive(it.second) }.distinct().let { if (it.isNotEmpty()) put("gone", JsonArray(it)) }
        }
    }

    fun standing(): Standing = lock.withLock {
        val alive = jobs.values.filter(::goes); val busy = alive.filter { it.stage == Job.RUNNING }
        Standing(active(), busy.size, ready, failed, busy.sumOf { it.speed }, if (busy.isEmpty()) alive.firstOrNull()?.pause else null, busy.firstOrNull()?.takeIf { !options.flag("quiet") || (it.asked["work"] as? JsonObject)?.flag("adult") != true }?.asked?.text("workTitle"))
    }

    /** The machine's net or its disk may be another now, or what the reader wants to see. */
    fun look() = lock.withLock { jobs.values.forEach { it.notBefore = 0 }; turn() }

    override fun close() {
        lock.withLock { closed = true; runs.values.forEach { it.stop() }; moved.signalAll(); wake?.cancel(false) }
        timer.shutdownNow()
        threads.shutdownNow()
    }

    // ---- the queue

    private fun touch(j: Job) { j.seq = ++seq; moved.signalAll(); say() }
    /** (Not once it is closed: how a chapter was then is how the next one finds it, whatever its threads still say while they end.) */
    private fun save(j: Job) { if (!closed) File(dir, "${j.key}.json").replaceWith(j.whole().toString()) }
    private fun saveOrder() = File(dir, "order.json").replaceWith(JsonArray(jobs.values.map { JsonPrimitive(it.key) }).toString())
    private fun halt(j: Job) { runs.values.filter { it.job === j }.forEach { it.stop() } }

    /** Chapters that go on by themselves: none but those under way, while the folder they go to cannot be written. */
    private fun active() = if (stuck()) runs.size else jobs.values.count(::goes)
    private fun goes(j: Job) = j.alive && !held(j)
    private fun held(j: Job) = j.ways.getOrNull(j.place)?.let { !chapters.may(it.source) } == true
    private fun stuck() = jobs.values.any { it.error == "folder" }

    /** Told once a second, and at once when nothing is left to do or something is again. */
    private fun say() {
        if (closed) return
        val active = active(); val left = saidAt + steps.say - now()
        // (Whoever starts the app next sees by this file that there is something to go on with.)
        if ((active > 0) != (saidActive > 0) || saidActive < 0) File(dir, "unfinished").let { if (active > 0) it.writeText(active.toString()) else it.delete() }
        val turned = (active > 0) != (saidActive > 0)
        saidActive = active
        if (!turned && saying?.isDone == false) return
        saying = timer.schedule({
            val s = standing(); lock.withLock { saidAt = now(); if (s.active == 0) { ready = 0; failed = 0 } }
            try { told(s) } catch (_: Exception) {}
        }, if (turned) 0 else left.coerceIn(0, steps.say), TimeUnit.MILLISECONDS)
    }

    /** Starts what can be started, and says of the rest what it waits for. */
    private fun turn() {
        if (closed) return
        // (Neither failed nor counted: it goes on where it was once its source is there again.)
        runs.values.filter { held(it.job) }.forEach { r -> r.job.pause = HIDDEN; r.stop() }
        jobs.values.filter { it.alive && it.stage == Job.WAITING && it.pause != HIDDEN && held(it) }.forEach { it.pause = HIDDEN; touch(it) }
        val waiting = jobs.values.filter { goes(it) && it.stage == Job.WAITING }
        val net = if (waiting.isEmpty() && runs.isEmpty()) Ground.Net.FREE else ground.net()
        val hold = when {
            net == Ground.Net.NONE -> "net"
            net == Ground.Net.METERED && options.flag("wifiOnly") -> "wifi"
            waiting.isNotEmpty() && full() -> "space"
            else -> null
        }
        if (hold == "wifi" || hold == "net") runs.values.forEach { r -> r.job.pause = hold; r.stop() }
        var due = Long.MAX_VALUE
        for (j in waiting) {
            var why = hold
            if (why == null && j.notBefore > now()) { why = j.pause; due = minOf(due, j.notBefore) }
            else if (why == null) {
                val t = now()
                // A place at a site that is left alone for long gives way to one that is not.
                while (true) {
                    val w = j.ways.getOrNull(j.place) ?: break
                    val l = lane(chapters.site(w.source)); val at = l.until - t
                    if (!l.resting || at <= PATIENCE || !elsewhere(j, chapters.site(w.source))) break
                    lost(j, "network"); save(j); touch(j)
                }
                val way = j.ways.getOrNull(j.place); val site = way?.let { chapters.site(it.source) }.orEmpty(); val l = lane(site)
                if (way == null) { j.error = "gone"; j.pause = null; save(j); touch(j); failed++; continue }
                if (l.until > t) { why = "limit"; due = minOf(due, l.until) }
                else if (site !in runs && runs.size < atOnce && runs.values.none { it.job.id == j.id } && !stuck()) {
                    j.stage = Job.RUNNING; j.pause = null; j.speed = 0
                    j.from = from(way, site)
                    val r = Run(j, site); runs[site] = r; save(j); touch(j)
                    threads.execute(r::go); continue
                }
            }
            if (j.pause != why) { j.pause = why; touch(j) }
        }
        // (One that only waited and was taken away touches no other: without a word the phone would keep its service for an empty queue.)
        if (active() != saidActive) say()
        wake?.cancel(false)
        if (jobs.values.any(::goes)) wake = timer.schedule({ lock.withLock { turn() } }, (due - now()).coerceIn(1, steps.look), TimeUnit.MILLISECONDS)
    }

    private fun from(way: Way, site: String) = buildJsonObject { put("sourceId", way.source.toString()); chapters.name(way.source)?.let { put("name", it) }; put("site", site) }
    private fun lane(site: String) = lanes.getOrPut(site) { Lane() }
    private fun full() = ground.room(dir) < ROOM || root?.let { ground.room(generateSequence(it) { p -> p.parentFile }.firstOrNull(File::isDirectory) ?: it) < ROOM } == true
    private fun elsewhere(j: Job, site: String) = j.ways.drop(j.place + 1).any { chapters.site(it.source) != site }

    /** This way is used up: the next one, or none is left. Answers whether there is one. */
    private fun lost(j: Job, error: String): Boolean {
        j.tried = j.tried.filter { it.place != j.place } + Tried(j.place, error)
        if (j.place + 1 < j.ways.size) { j.place++; j.limits = 0; return true }
        // The reader can open the page of one that only wants to see them: that one is said, and gone on with.
        val page = j.tried.firstOrNull { it.error == "needs-page" }
        if (page != null) j.place = page.place
        j.error = page?.error ?: error
        return false
    }

    /** How a chapter's turn ended. */
    private sealed class End {
        class Ready(val file: File, val pages: Int) : End()
        class Lost(val error: String) : End()
        /** The site wants a pause, until then. */
        class Pause(val until: Long) : End()
        /** The machine: no net, no room («net», «space»); or its source is not to be asked now ([HIDDEN]). */
        class Hold(val why: String) : End()
        object Folder : End()
        /** The same address again, with a new list. */
        object Stale : End()
    }
    private class Stopped : Exception()

    private inner class Run(val job: Job, val site: String) {
        private val stopped = CountDownLatch(1)
        private val open = HashSet<Asked>()
        private val lane = lock.withLock { lane(site) }
        private val came = AtomicLong(); private var cameThen = 0L; private var then = now()
        private val off get() = stopped.count == 0L

        fun stop() { stopped.countDown(); synchronized(open) { open.toList() }.forEach { it.giveUp() } }
        private fun sleep(ms: Long) { if (stopped.await(ms, TimeUnit.MILLISECONDS)) throw Stopped() }
        private fun <T> ask(run: (Asked) -> T): T {
            val a = Asked(); synchronized(open) { open += a }
            if (off) a.giveUp()
            try { return run(a) } catch (e: Exception) { if (off) throw Stopped() else throw e } finally { synchronized(open) { open -= a } }
        }

        fun go() {
            val end = try { already() ?: ways() } catch (_: Stopped) { null } catch (e: Throwable) { if (off) null else End.Lost(FaultKind.CRASHED.wire) }
            lock.withLock {
                if (closed) return
                if (runs[site] === this) runs.remove(site)
                // Taken away, or asked for anew, meanwhile.
                if (jobs[job.id] === job) settle(end)
                else if (job.id !in jobs) { File(pagesDir, job.key).deleteRecursively(); (end as? End.Ready)?.file?.delete() }
                turn()
            }
        }

        private fun settle(end: End?) {
            val j = job
            j.speed = 0
            if (!j.ready) j.stage = Job.WAITING
            when (end) {
                is End.Ready -> { j.stage = Job.READY; j.pause = null; j.error = null; j.file = end.file.path; j.bytes = end.file.length(); j.total = end.pages; j.done = end.pages; j.doneAt = now(); ready++; lane.lost = 0; lane.rests = 0 }
                is End.Lost -> {
                    if (end.error == "network") strike()
                    if (!lost(j, end.error)) failed++
                }
                is End.Pause -> { lane.until = maxOf(lane.until, end.until); lane.resting = false }
                is End.Folder -> { j.error = "folder"; failed++ }
                is End.Hold -> { j.pause = end.why; j.notBefore = now() + steps.look }
                else -> {}
            }
            save(j); touch(j)
        }

        private fun strike() {
            if (++lane.lost < 3) return
            lane.until = now() + steps.rest[minOf(lane.rests, steps.rest.lastIndex)]; lane.rests++; lane.lost = 0; lane.resting = true
        }

        /** Its file is there and whole: the queue's own memory of it was lost. */
        private fun already(): End? {
            val f = File(lock.withLock { root } ?: return null, "Manga/${job.folder}/${job.name}")
            return Cbz.read(f)?.takeIf { it.first > 0 && job.isIn(it.second) }?.let { End.Ready(f, it.first) }
        }

        /** The ways at this site, one after the other; one at another site is that site's lane's. */
        private fun ways(): End {
            while (true) {
                val way = lock.withLock { job.ways[job.place] }
                val end = attempt(way).let { if (it is End.Stale) attempt(way, again = true) else it }
                if (end !is End.Lost || off) return end
                lock.withLock {
                    val next = job.ways.getOrNull(job.place + 1)
                    if (end.error == "network" || next == null || chapters.site(next.source) != site) return end
                    lost(job, end.error); save(job); touch(job)
                }
            }
        }

        private fun attempt(way: Way, again: Boolean = false): End {
            var turn = 0
            var list: List<Picture>
            while (true) {
                yieldToReader()
                try { list = ask { chapters.pages(way.source, way.url, way.note, way.of, way.row(job.asked["info"] as? JsonObject), it) }; break }
                catch (f: Fault) { wrong(f, turn, again || Job.final(f.kind) && f.kind != FaultKind.CRASHED)?.let { return it }; sleep(steps.page[turn++]) }
            }
            // (The first question of all: the lists were not here before it, and with them the name.)
            if (job.from?.containsKey("name") != true) lock.withLock { job.from = from(way, chapters.site(way.source)); save(job); touch(job) }
            val here = File(pagesDir, job.key)
            val shelf = try { shelf(here, way, list, again) } catch (e: Ended) { return e.end }
            progress(shelf, list.size)
            fetch(way, list, shelf, again)?.let { keepFuller(here); return it }
            return pack(way, shelf, list.size).also { if (it is End.Ready) here.deleteRecursively() }
        }

        /** What an answer that is none means; null: try once more after a moment. */
        private fun wrong(f: Fault, turn: Int, again: Boolean): End? = if (lock.withLock { held(job) }) End.Hold(HIDDEN) else when (f.kind) {
            FaultKind.NEEDS_PAGE -> End.Lost(f.kind.wire)
            FaultKind.LIMITED -> pause(f.retryAfter)
            FaultKind.NETWORK -> if (ground.net() == Ground.Net.NONE) End.Hold("net") else if (turn < steps.page.size) null else End.Lost(f.kind.wire)
            else -> if (again) End.Lost(f.kind.wire) else End.Stale
        }

        private fun pause(seconds: Int?): End = lock.withLock {
            val ms = seconds?.let { it * 1000L } ?: steps.limit[minOf(lane.limits, steps.limit.lastIndex)]
            lane.limits++; lane.most = 1; lane.good = 0
            val end = End.Pause(now() + ms)
            // (A long one is not waited for where the chapter can be had elsewhere, and a short one not for ever.)
            if (++job.limits > 5 || (ms > PATIENCE && elsewhere(job, site))) { lane.until = maxOf(lane.until, end.until); End.Lost(FaultKind.LIMITED.wire) } else end
        }

        /** Pages that were kept, if they are this list's; else a new shelf, beside the old one until the new chapter is whole. */
        private fun shelf(here: File, way: Way, list: List<Picture>, again: Boolean): Shelf {
            val keys = list.map(Shelf::key); val mine = Shelf.List(way.source, way.url, way.upload, keys)
            val a = Shelf(File(here, "a")); val b = Shelf(File(here, "b"))
            fun of(s: Shelf) = s.list?.let { it.source == way.source && it.url == way.url } == true
            for (s in listOf(a, b)) if (of(s)) {
                val had = s.list!!.keys; val same = if (had.size == keys.size) keys.indices.count { keys[it] == had[it] } else -1
                if (same * 10 >= keys.size * 9 || (same * 10 in 0..keys.size && s.size > 0 && proven(s, way, list, again) { x, y -> x.length() == y.length() && x.readBytes().contentEquals(y.readBytes()) })) s.of(mine) else { s.clear(); s.of(mine) }
                return s
            }
            if (a.list == null) return a.also { it.clear(); it.of(mine) }
            if (a.list!!.release == way.upload && a.list!!.keys.size == keys.size && a.size > 0 && proven(a, way, list, again, Look::alike)) return a.also { it.of(mine) }
            return b.also { it.clear(); it.of(mine) }
        }

        /** The first and the last page that are here, asked for again: whether they are what is on the shelf. */
        private fun proven(s: Shelf, way: Way, list: List<Picture>, again: Boolean, same: (File, File) -> Boolean): Boolean = s.kept().let { listOf(it.first(), it.last()).distinct() }.all { i ->
            val tmp = s.tmp(i)
            page(way, list[i], tmp, again)?.let { throw Ended(it) }
            same(s[i]!!, tmp).also { tmp.delete() }
        }
        private inner class Ended(val end: End) : Exception()

        /** Of two unfinished ones the fuller is kept, for when its site is back. */
        private fun keepFuller(here: File) {
            val a = Shelf(File(here, "a")); val b = Shelf(File(here, "b"))
            if (b.size > a.size && lock.withLock { job.place + 1 >= job.ways.size }) { a.dir.deleteRecursively(); b.dir.renameTo(a.dir) }
        }

        /** Every page that is not here yet. Null when all are. */
        private fun fetch(way: Way, list: List<Picture>, shelf: Shelf, again: Boolean): End? {
            val left = ArrayDeque(shelf.missing()); val broken = ArrayList<Int>(); var end: End? = null; val gate = Any()
            val workers = (0 until minOf(MOST, left.size)).map { me ->
                threads.submit {
                    try {
                        while (true) {
                            if (synchronized(gate) { end != null || left.isEmpty() }) return@submit
                            // The site has asked for a pause a while ago, or the reader is there: one at a time.
                            if (me >= (if (chapters.reader(site) == Reader.AWAY) lane.most else 1)) { sleep(steps.reader); continue }
                            yieldToReader()
                            val i = synchronized(gate) { left.removeFirstOrNull() } ?: return@submit
                            if (ground.room(shelf.dir) < ROOM) { synchronized(gate) { end = End.Hold("space") }; return@submit }
                            val tmp = shelf.tmp(i); val e = page(way, list[i], tmp, again)
                            when {
                                e == null -> { shelf.put(i, tmp, ext(tmp)); good(); progress(shelf, list.size) }
                                // (After a new list too: this one is missing there. The others are fetched all the same.)
                                e is End.Lost && again && e.error != "network" && e.error != "needs-page" && e.error != "limited" -> synchronized(gate) { broken += i }
                                else -> synchronized(gate) { if (end == null) end = e }
                            }
                        }
                    } catch (_: Stopped) {
                        synchronized(gate) { if (end == null) end = End.Hold("space") }
                    } catch (e: IOException) {
                        synchronized(gate) { if (end == null) end = End.Hold("space") }
                    }
                }
            }
            workers.forEach { it.get() }
            if (off) throw Stopped()
            return end ?: if (broken.isNotEmpty()) End.Lost("pages") else null
        }

        private fun ext(f: File) = f.inputStream().use { s -> val b = ByteArray(32); val n = s.read(b); Look.EXT.getValue(app.kurokawa.manga.run.Pictures.type(b, n)!!) }

        /** One picture into [to], tried again for as long as that may help. Null when it is there. */
        private fun page(way: Way, p: Picture, to: File, again: Boolean): End? {
            var turn = 0; var short = -1L
            while (true) {
                var full = false; var whole = -1L; var n = 0L
                val f: Fault = try {
                    FileOutputStream(to).use { out ->
                        ask { a ->
                            chapters.picture(way.source, p, object : PictureSink {
                                override fun begin(type: String, length: Long) { whole = length }
                                override fun write(bytes: ByteArray, count: Int) { try { out.write(bytes, 0, count) } catch (e: IOException) { full = true; throw e }; n += count; came.addAndGet(count.toLong()) }
                            }, a)
                        }
                    }
                    if (whole >= 0 && n != whole) throw Fault(FaultKind.NETWORK, "the picture was cut short")
                    // (Cut in the same place twice: that is how the site has it.)
                    if (!Look.whole(to) && short != n) { short = n; throw Fault(FaultKind.NETWORK, "the picture has no end") }
                    return null
                } catch (e: Fault) { e }
                to.delete()
                if (full) return End.Hold("space")
                wrong(f, turn, again)?.let { return it }
                sleep(steps.page[turn++])
            }
        }

        private fun good() = lock.withLock { lane.limits = 0; if (lane.most < MOST && ++lane.good >= 50) { lane.most = MOST; lane.good = 0 } }

        private fun yieldToReader() { var waited = 0L; while (chapters.reader(site) == Reader.WAITING && waited < 20_000) { sleep(steps.reader); waited += steps.reader } }

        private fun progress(s: Shelf, total: Int) = lock.withLock {
            if (off) return@withLock
            job.done = s.size; job.total = total; job.bytes = s.bytes()
            val t = now(); if (t - then >= 1000) { val c = came.get(); val v = (c - cameThen) * 1000 / (t - then); job.speed = if (job.speed == 0L) v else (job.speed * 6 + v * 4) / 10; cameThen = c; then = t }
            touch(job)
        }

        private fun pack(way: Way, s: Shelf, pages: Int): End {
            val top = lock.withLock { root } ?: return End.Folder
            if (!plain(job.folder) || !plain(job.name) || !job.name.endsWith(".cbz")) return End.Folder
            val folder = File(top, "Manga/${job.folder}"); folder.mkdirs()
            if (!folder.isDirectory) return End.Folder
            if (ground.room(folder) < s.bytes() + ROOM / 4) return End.Hold("space")
            val to = free(folder); val part = File("${to.path}.part")
            try {
                Cbz.write(part, job.info(way, pages), s.pages())
                if (Cbz.read(part)?.first != pages) throw IOException("not all of it was written")
                if (off) throw Stopped()
                if (!part.renameTo(to)) { to.delete(); if (!part.renameTo(to)) throw IOException("it cannot take its name") }
            } catch (e: IOException) {
                part.delete()
                return if (ground.room(folder) < ROOM / 4) End.Hold("space") else End.Folder
            } catch (e: Stopped) { part.delete(); throw e }
            try { ground.written(to) } catch (_: Exception) {}
            return End.Ready(to, pages)
        }

        /** Its name, short enough for where it goes; another one when a stranger's file has it — one that cannot be read is a stranger's too: ours take their name only when they are whole. */
        private fun free(folder: File): File {
            val end = job.name.removeSuffix(".cbz").let { n -> Regex("( \\([^()]*\\))? \\[[^\\[\\]]*]( \\(\\d+\\))?$").find(n)?.value.orEmpty() }
            val room = (if (File.separatorChar == '\\') 259 else 4000) - folder.path.length - ".cbz.part".length - 5
            var stem = job.name.removeSuffix(".cbz")
            if (stem.length > room) stem = stem.removeSuffix(end).take(maxOf(1, room - end.length)).trimEnd(' ', '.') + end
            return generateSequence(1) { it + 1 }.map { File(folder, "$stem${if (it > 1) " ($it)" else ""}.cbz") }.first { f -> !f.exists() || job.isIn(Cbz.read(f)?.second) }
        }
        private fun plain(s: String) = s.isNotEmpty() && s != "." && s != ".." && s.none { it == '/' || it == '\\' || it < ' ' }
    }

    private companion object {
        /** Pictures at once of one site. */
        const val MOST = 3
        /** Less than this is left alone: the phone needs it. */
        const val ROOM = 200L * 1024 * 1024
        const val PATIENCE = 120_000L
        const val HIDDEN = "adult"
        val JSON = Json { ignoreUnknownKeys = true }
        fun read(f: File): JsonObject? = runCatching { JSON.parseToJsonElement(f.readText()) as? JsonObject }.getOrNull()
    }
}
