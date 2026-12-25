package app.kurokawa.manga.run

import android.app.Application
import android.content.Context
import android.webkit.CookieManager
import androidx.preference.PreferenceScreen
import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.RepoFault
import app.kurokawa.manga.WIRE
import app.kurokawa.manga.WireAgain
import app.kurokawa.manga.WireAhead
import app.kurokawa.manga.WireChapter
import app.kurokawa.manga.WireCheck
import app.kurokawa.manga.WireKept
import app.kurokawa.manga.WireList
import app.kurokawa.manga.WireLook
import app.kurokawa.manga.WireManga
import app.kurokawa.manga.WirePage
import app.kurokawa.manga.WirePref
import app.kurokawa.manga.WireRepo
import app.kurokawa.manga.WireRoom
import app.kurokawa.manga.WireSite
import app.kurokawa.manga.WireSource
import app.kurokawa.manga.WireStopped
import app.kurokawa.manga.WireWaiting
import app.kurokawa.manga.index.Catalogue
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.IndexReader
import app.kurokawa.manga.index.Repo
import app.kurokawa.manga.index.Warning
import app.kurokawa.manga.jobs.Chapters
import app.kurokawa.manga.jobs.Jobs
import app.kurokawa.manga.jobs.Standing
import app.kurokawa.manga.net.Manners
import app.kurokawa.manga.net.Places
import app.kurokawa.manga.net.Pool
import app.kurokawa.manga.net.Refusals
import app.kurokawa.manga.store.ChapterCache
import app.kurokawa.manga.store.Downloader
import app.kurokawa.manga.store.ExtensionStore
import app.kurokawa.manga.store.IndexStore
import app.kurokawa.manga.store.TtlDiskCache
import app.kurokawa.manga.store.replaceWith
import app.kurokawa.manga.store.secret
import app.kurokawa.manga.store.sha
import eu.kanade.tachiyomi.describeApp
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import eu.kanade.tachiyomi.source.sourcePreferences
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.protobuf.ProtoBuf
import nl.adaptivity.xmlutil.XmlDeclMode
import nl.adaptivity.xmlutil.core.XmlVersion
import nl.adaptivity.xmlutil.serialization.XML
import okhttp3.CacheControl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request
import okhttp3.Response
import okio.ByteString.Companion.encodeUtf8
import okio.utf8Size
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.InjektScope
import uy.kohesive.injekt.api.addFactory
import uy.kohesive.injekt.api.addSingleton
import uy.kohesive.injekt.api.addSingletonFactory
import uy.kohesive.injekt.registry.default.DefaultRegistrar
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.util.Collections
import java.util.WeakHashMap

/** Where a picture goes: its type once, then its bytes. */
interface PictureSink {
    fun begin(type: String, length: Long)
    fun write(bytes: ByteArray, n: Int)
}

/**
 * The sources, as the page asks for them. Every call blocks until there is an answer, a [Fault] or the time is up, and may
 * be made from any number of threads at once. One per process: extensions find the app through one global place.
 */
class Engine(
    private val host: Host,
    repos: List<Repo> = Repo.builtIn(),
    /** For the tests: lists and extensions may come from this machine. */
    local: Boolean = false,
    private val callMs: Long = 90_000,
    private val pictureMs: Long = 120_000,
    private val now: () -> Long = System::currentTimeMillis,
    /** For the tests: 0 asks a site as fast as it answers. */
    paceMs: Long = 2000,
    roundMs: Long = Extensions.ROUND,
) : Closeable {
    private val threads = Pool("manga engine")
    private val manners = Manners(now, Sites::of, File(host.dataDir, "manga/rests.json"))
    private val downloader = Downloader(host.cacheDir, local, host::reach, manners)
    private val marks = Marks(File(host.dataDir, "manga/marks"), host.fell, now)
    private val store = ExtensionStore(File(host.dataDir, "manga/extensions"), host.formats, downloader, hostCheck = host::check, marked = marks::marked)
    private val index = IndexStore(File(host.dataDir, "manga/lists"), repos, IndexReader(downloader::bytes), threads, store::kept, { store.whyNot(it) == null }, { store.stand() to marks.stand() }, now)
    private val extensions = Extensions(host, store, threads, startMs = callMs, hurry = { ahead.hurry(it) }, roundMs, ::handOver)
    private val ahead = Ahead(store, threads, now)
    private val memory = Memory(File(host.dataDir, "manga/notes"))
    /** What it was told last of its room: it may be started without the page, for its downloads. */
    private val roomFile = File(host.dataDir, "manga/room")
    private var keeps = try { roomFile.readText().split(' ').map { it.toLong() }.let { WireRoom(it[0], it[1]) } } catch (_: Exception) { host.keeps }
    /** The pages read online, for a day. */
    private val read = ChapterCache(File(host.cacheDir, "chapter_cache"), now, keeps.pages)
    /** Covers as their sites sent them, for as long as there is room: a site is not asked for one twice. */
    private val covers = TtlDiskCache(File(host.cacheDir, "cover_cache"), Long.MAX_VALUE, keeps.covers, used = true, now = now)
    private val calls = Calls()
    private val network = NetworkHelper(host.context, host.userAgent, Refusals(now), manners, Places(Sites::of, paceMs, rests = manners::rests), host::reach)
    private val works = object : LinkedHashMap<String, Mutex>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Mutex>?) = size > 200 && !eldest!!.value.isLocked
    }

    /** Works for adults are hidden until the reader switches them on: until then nothing of an extension that is for them is fetched or run. */
    @Volatile private var adult = false
    private fun may(e: ExtensionEntry) = adult || e.warning != Warning.ADULT

    internal val pictures = Pictures(now, File(host.dataDir, "manga/pictures.key").secret(32))
    /** Where the server writes down its ports: they are part of the pictures' addresses. */
    internal val ports = File(host.dataDir, "manga/ports")
    /** Where the addresses of covers and of a chapter's pages lead; set by the server. */
    @Volatile var coverBase = ""
    @Volatile var pageBase = ""

    init {
        store.tidy(index.ids())
        provide()
    }

    /** What an extension may ask the app for, by type. */
    @OptIn(ExperimentalSerializationApi::class)
    private fun provide() {
        describeApp(host.versionCode, host.versionName, adult)
        // Some call themselves by it, and only a phone has one.
        if (System.getProperty("http.agent").isNullOrEmpty()) System.setProperty("http.agent", "KurokawaTools/${host.versionName}")
        Injekt = InjektScope(DefaultRegistrar()).apply {
            // (Each under the type it is asked for by, said out loud: left to itself, ProtoBuf goes in as its own companion.)
            addSingleton<Context>(host.context)
            (host.context as? Application)?.let { addSingleton<Application>(it) }
            addSingleton<NetworkHelper>(network)
            addSingletonFactory<JavaScriptEngine> { JavaScriptEngine(host.context) }
            // Made anew for whoever asks: each remembers the classes it has read, and would keep every extension in memory for good.
            addFactory<Json> { Json { ignoreUnknownKeys = true; explicitNulls = false } }
            addFactory<ProtoBuf> { ProtoBuf {} }
            addFactory<XML> {
                XML.v1 {
                    policy { ignoreUnknownChildren(); autoPolymorphic = true }
                    xmlDeclMode = XmlDeclMode.Charset
                    xmlVersion = XmlVersion.XML10
                    setIndent(2)
                }
            }
        }
    }

    // ---- lists

    /** The lists as they are here; waited for only when there is none at all, which may be while a shelf is opened. */
    private fun catalogue(): Catalogue {
        if (index.isEmpty()) {
            index.refresh()
            if (index.isEmpty()) throw index.states().firstNotNullOfOrNull { it.fault } ?: Fault(FaultKind.NETWORK, "no list of sources")
        } else if (index.wantsRefresh()) {
            threads.execute { index.refresh() }
        }
        return index.catalogue()
    }

    /** The list of sources as it is sent, and the word that stands for it: the same text has the same one, also after the engine was started again. */
    class Told internal constructor(internal val of: Catalogue, internal val learned: Int, val text: ByteArray) { val version = text.sha().take(20) }
    @Volatile private var told: Told? = null
    /** How often the text was written: more than a megabyte with every repository. */
    @Volatile internal var written = 0
        private set
    internal val builds get() = index.builds
    /** How often an extension was read, checked and made ready to be asked. */
    internal val loads get() = extensions.loads

    /** The list as text, ready for the next one who asks, until something in it changes. */
    fun told(): Told {
        catalogue()
        fun good(t: Told?) = t?.takeIf { it.learned == store.learned() && it.of === index.again() }
        return good(told) ?: synchronized(telling) {
            good(told) ?: store.learned().let { l -> val all = index.again(); written++; Told(all, l, WIRE.encodeToString(sources(all)).toByteArray()) }.also { told = it }
        }
    }
    private val telling = Any()

    fun sources(): List<WireSource> { catalogue(); return sources(index.again()) }

    private fun sources(all: Catalogue): List<WireSource> {
        return all.extensions.flatMap { e ->
            val why = store.whyNot(e)
            val copies = all.copies(e.pkg).takeIf { it.size > 1 }?.map { WireSource.Copy(it.repo.id, it.code, it.late.takeIf { l -> l }) }
            val pinned = (copies != null && index.isPinned(e)).takeIf { it }
            val reaches = store.reaches(e).takeIf { it }
            e.sources.map { s ->
                val f = store.facts(e, s.id)
                WireSource(
                    s.id.toString(), s.name.ifEmpty { e.name }, s.lang, s.home, e.repo.id, e.pkg, e.code, e.warning.wire, e.ownServer, why == null, why?.wire,
                    f?.filters ?: true, f?.prefs ?: true, f?.latest ?: true, e.icon, f?.filters != null, reaches, e.left.takeIf { it }, copies, pinned,
                )
            }
        }
    }

    /** Extensions somebody will want soon: fetched and checked, not run. */
    fun ahead(ids: List<Long>): WireAhead { val all = catalogue(); return ahead.want(ids.mapNotNull(all::of).filter(::may)) }

    // ---- repositories

    fun repos(refresh: Boolean): List<WireRepo> {
        if (refresh) { store.lookAgain(); index.refresh(force = true) } else if (index.isEmpty()) index.refresh()
        val all = index.states()
        val holders = HashMap<String, Int>()
        all.forEach { r -> r.list.mapTo(HashSet()) { it.pkg }.forEach { holders.merge(it, 1, Int::plus) } }
        return all.map { r ->
            val alone = r.list.filter { holders[it.pkg] == 1 }
            WireRepo(
                r.repo.id, r.repo.name.ifEmpty { r.repo.id }, r.repo.index, r.repo.builtIn, r.on, r.repo.key, r.count, r.list.adult(), alone.size, alone.adult(), r.list.langs(),
                r.repo.ownServer.takeIf { it }, r.at, r.fault?.let { WireRepo.Wrong(RepoFault.of(it).wire, it.message.orEmpty()) },
            )
        }
    }

    private fun List<ExtensionEntry>.adult() = count { it.warning == Warning.ADULT }
    private fun List<ExtensionEntry>.langs() = flatMapTo(sortedSetOf()) { e -> e.sources.map { it.lang } }.toList()

    /** What the reader sees before they add a repository. */
    fun lookRepo(url: String): WireLook = repoFault {
        val l = index.look(url)
        val fresh = index.fresh(l)
        val instead = index.replaced(l)
        WireLook(
            l.url, l.name, l.key, l.list.size, l.list.adult(), l.list.langs(), fresh.size, fresh.adult(), index.has(l),
            instead.size, instead.adult(), instead.filter { it.warning != Warning.ADULT }.map { it.name },
        )
    }

    /** [replace]: whether what it has now may be used in place of another repository's. */
    fun addRepo(url: String, key: String, replace: Boolean = true): WireRepo = repoFault {
        val id = index.add(url, key, replace)
        extensions.clear()
        repos(refresh = false).first { it.id == id }
    }

    /** The extension [pkg] is used as [repo] has it, or as the best one has it again. */
    fun pin(pkg: String, repo: String?) { index.pin(pkg, repo); extensions.forget(pkg) }

    fun removeRepo(id: String) { index.remove(id); extensions.clear() }

    fun setRepo(id: String, on: Boolean) {
        index.on(id, on)
        extensions.clear()
        if (on && index.wantsRefresh()) threads.execute { index.refresh() }
    }

    private fun <T> repoFault(run: () -> T): T = try { run() } catch (f: Fault) { throw if (f.repo != null) f else Fault(f.kind, f.message.orEmpty(), retryAfter = f.retryAfter, cause = f, repo = RepoFault.of(f)) }

    // ---- sites that want to see their reader

    fun waiting(): List<WireWaiting> = network.refusals.waiting().map { w ->
        // One found by its pictures belongs to the source that led there.
        WireWaiting(bare(w.host), w.page.url, w.sources.map { it.toString() }, w.since, WireCheck.of(w.page.check))
    }

    /** Sites that do not answer and have nothing to pass: a pause, a sign-in, a country shut out, a refusal. */
    fun stopped(): List<WireStopped> = network.refusals.stopped().mapNotNull { s ->
        val left = if (s.why == "limited") manners.rests(s.host) else 0
        if (s.why == "limited" && left == 0) null else WireStopped(bare(s.host), s.why, s.sources.map { it.toString() }, if (left > 0) now() + left * 1000L else null)
    }

    /** Whatever the site left here is gone, and it asks again. */
    fun forgetSite(site: String) {
        val h = site.substringAfter("://").substringBefore('/').lowercase()
        if (h.isEmpty()) return
        host.forgetSite(h)
        network.refusals.clear { Sites.near(it, h) }
        network.refusals.goesOn { Sites.near(it, h) }
        network.client.connectionPool.evictAll()
        read.clear()
    }

    private fun bare(host: String) = host.removePrefix("www.")

    // ---- one source

    private fun entry(id: Long): ExtensionEntry {
        val e = catalogue().of(id) ?: throw Fault(FaultKind.GONE, "the source is in no list any more")
        // (The page leaves these out before it asks. It is said again here, where the extension would be loaded.)
        if (!may(e)) throw Fault(FaultKind.GONE, "works for adults are switched off")
        return e
    }

    /** What a question is about. An extension is asked eight of a kind at once; how much its site is asked is less: [Places]. */
    private enum class Kind(val wire: String?) { LIST("list"), WORK("work"), PAGES("pages"), PICTURE("picture"), INSIDE(null) }

    /** [hosts]: where it leads, when not to the source's own site. */
    private fun <T> ask(id: Long, asked: Asked, kind: Kind, hosts: Set<String>? = null, run: suspend (Source) -> T): T {
        val e = try { entry(id) } catch (f: Fault) { throw f.about("package", kind.wire) }
        val from = System.nanoTime()
        val homes = hosts ?: e.sources.filter { it.id == id }.mapTo(HashSet()) { hostOf(it.home) }
        var about = "package"
        val mark = marks.begin(e); var good = false
        try {
            if (kind != Kind.INSIDE && store.whyNot(e) == null) homes.maxOfOrNull(manners::rests)?.let { if (it > 0) { about = "site"; throw Fault(FaultKind.LIMITED, "the site asked for a pause", retryAfter = it) } }
            // First the extension, for as long as fetching it takes; the time its source has begins afterwards.
            val l = extensions.take(e, asked)
            about = "site"
            val answer = calls.run("${e.pkg} $kind", if (kind == Kind.PICTURE) pictureMs else callMs, asked, done = { extensions.give(l) }) { l.source(id).let { s -> meet(e, s, homes); run(s) } }
            if (kind != Kind.INSIDE && kind != Kind.PICTURE) network.refusals.goesOn { h -> homes.any { Sites.near(it, h) } }
            if (kind == Kind.LIST && (answer as? WireList)?.items?.isEmpty() == true || kind == Kind.WORK && (answer as? List<*>)?.isEmpty() == true) Faults.swallowed(network.refusals, from, homes)?.let { throw it }
            good = true
            return answer
        } catch (t: Throwable) {
            // (Whatever took the memory: the extensions that nobody is using give theirs back.)
            if (generateSequence(t) { it.cause }.take(16).any { it is OutOfMemoryError }) extensions.clear()
            val f = Faults.of(t, network.refusals, from, homes)
            if (f.kind == FaultKind.NEEDS_PAGE && f.url != null) { network.refusals.by(hostOf(f.url), id); network.refusals.goesOn { h -> Sites.near(h, hostOf(f.url)) } }
            else if (kind != Kind.INSIDE && kind != Kind.PICTURE && about == "site") homes.firstOrNull()?.let { h -> stop(f, h)?.let { network.refusals.stopped(h, it, id) } }
            // The newest that can be verified: a file somebody else signed is not taken, the next repository's is.
            if (f.kind == FaultKind.UNTRUSTED && !asked.givenUp && index.distrust(e, id)) return ask(id, asked, kind, hosts, run)
            // Nor one that this machine cannot or may not run, when another repository's can.
            if ((f.kind == FaultKind.OWN_SOLVER || f.kind == FaultKind.UNSUPPORTED) && about == "package" && !asked.givenUp && index.again().of(id)?.let { it != e && store.whyNot(it) == null } == true) return ask(id, asked, kind, hosts, run)
            // A class or a method that is missing here is the extension's trouble, whenever it is found.
            throw f.about(if (f.kind == FaultKind.UNSUPPORTED && f.cause != null) "package" else about, kind.wire)
        } finally {
            marks.end(mark, e, good)
        }
    }

    private fun stop(f: Fault, host: String): String? = when {
        f.kind == FaultKind.LOCKED -> "locked"
        f.kind == FaultKind.LIMITED && manners.rests(host) > 0 -> "limited"
        else -> f.why
    }

    private fun hostOf(url: String) = url.substringAfter("://").substringBefore('/').substringBefore('?').substringAfter('@').substringBefore(':')

    fun popular(id: Long, page: Int, asked: Asked = Asked()): WireList = ask(id, asked, Kind.LIST) { list(id, it.getPopularManga(page)) }

    fun latest(id: Long, page: Int, asked: Asked = Asked()): WireList = ask(id, asked, Kind.LIST) {
        if (!it.supportsLatest) throw Fault(FaultKind.UNSUPPORTED, "the source has no list of new chapters")
        list(id, it.getLatestUpdates(page))
    }

    fun search(id: Long, q: String, page: Int, filters: JsonArray?, asked: Asked = Asked()): WireList = ask(id, asked, Kind.LIST) { s ->
        val all = filterList(id, s)
        if (filters != null) Filters.apply(all, filters)
        list(id, s.getSearchManga(page, q, all))
    }

    fun filters(id: Long, asked: Asked = Asked()): JsonArray = ask(id, asked, Kind.INSIDE) { Filters.write(filterList(id, it)) }

    private fun filterList(id: Long, s: Source) = s.getFilterList().also { store.filters(entry(id), id, it.isNotEmpty()) }

    /** Details and chapters of one work are asked one after the other: sources share what they fetched between the two. */
    private suspend fun <T> alone(id: Long, url: String, run: suspend () -> T): T = synchronized(works) { works.getOrPut("$id|$url") { Mutex() } }.withLock { run() }

    /** The work as the source knows it. What it wrote to itself is as new here as the page's [note], or lost. */
    private fun known(id: Long, url: String, note: String?, title: String?): SManga = memory.work(id, url).also { if (it.memo.isEmpty()) memo(note)?.let { m -> it.memo = m }; if (it.title.isBlank() && title != null) it.title = title }

    /** [note], [title]: what came with the work, wherever it was kept since. */
    fun details(id: Long, url: String, asked: Asked = Asked(), note: String? = null, title: String? = null): WireManga = ask(id, asked, Kind.WORK) { s ->
        alone(id, url) {
            val had = known(id, url, note, title)
            val now = s.getMangaUpdate(had.copy(), emptyList(), fetchDetails = true, fetchChapters = false).manga()
            // The address the page asked with stays: it is how the work is kept. Older sources fill in neither it nor the title.
            now.url = url
            if (now.title.isBlank()) now.title = had.title
            if (now.thumbnail_url.isNullOrEmpty()) now.thumbnail_url = had.thumbnail_url
            if (now.memo.isEmpty()) now.memo = had.memo
            memory.keep(id, url, now)
            work(id, now)
        }
    }

    fun chapters(id: Long, url: String, asked: Asked = Asked(), note: String? = null, title: String? = null): List<WireChapter> = ask(id, asked, Kind.WORK) { s ->
        alone(id, url) {
            val had = known(id, url, note, title)
            val update = s.getMangaUpdate(had.copy(), emptyList(), fetchDetails = false, fetchChapters = true)
            val list = update.chapters()
            // (What it writes to itself about the work may be new with every answer, and be needed for the next.)
            val memo = try { update.manga().memo } catch (e: Throwable) { if (e is CancellationException || e is VirtualMachineError) throw e; had.memo }
            if (memo.isNotEmpty() && memo != had.memo) { had.memo = memo; memory.seen(id, had) }
            @Suppress("DEPRECATION")
            if (s is HttpSource) list.forEach { s.prepareNewChapter(it, had) }
            memory.keep(id, url, list)
            list.map(::chapter)
        }
    }

    /** [of]: the address of the chapter's work, where its own does not say which that is ([Memory]). [row]: the chapter as it was given out, wherever it was kept since. */
    fun pages(id: Long, chapterUrl: String, asked: Asked = Asked(), note: String? = null, of: String? = null, row: WireChapter? = null): List<WirePage> {
        // (Kept under its work and its note as well: many sites call their chapters alike in all their works.)
        val chapter = chapterKey(id, chapterUrl, of); val key = "$id $chapterUrl\n${of.orEmpty()}\n${note.orEmpty()}"
        val kept = read.list(chapter, key); val had = kept?.let { try { WIRE.decodeFromString<List<Picture>>(it.text) } catch (_: IllegalArgumentException) { null } }
        // (What is kept is shown only from a source that may still be asked.)
        if (had != null) try { entry(id) } catch (f: Fault) { throw f.about("package", Kind.PAGES.wire) }
        // (Its addresses may have run out after an hour; nobody needs them while every picture is here.)
        val good = had?.takeIf { kept.fresh || it.all { p -> read.image(keyOf(id, p)) != null } }
        val list = good ?: try {
            readers.at(siteOf(id)) { pageList(id, chapterUrl, asked, note, of, row) }.also { l -> if (l.sumOf { it.url.length + (it.image?.length ?: 0) } < 1_000_000) read.list(chapter, key, WIRE.encodeToString(l)) }
        } catch (f: Fault) {
            // (No connection: what is here can be read, and the rest is asked for page by page. A site that says no is heard.)
            had?.takeIf { f.kind == FaultKind.NETWORK } ?: throw f
        }
        return list.map { p -> WirePage(p.index, pageBase + pictures.address(id, true, p)) }
    }

    /** One chapter, in letters that can stand in a file's name. */
    private fun chapterKey(id: Long, url: String, of: String?) = "$id $url\n${of.orEmpty()}".encodeUtf8().sha256().hex().take(20)

    /** A page by its place in its chapter and its picture's address. What leads to the picture says another thing each time at some sites (MangaDex: which server, and when): it counts only when there is nothing else. */
    private fun keyOf(id: Long, p: Picture) = "$id ${p.of.orEmpty()} ${p.index} ${p.image?.ifEmpty { null } ?: p.url}"

    private fun pageList(id: Long, chapterUrl: String, asked: Asked, note: String?, of: String?, row: WireChapter?): List<Picture> {
        val memo = memo(note) ?: memo(row?.note)
        // (Nothing here says whose it is: the list of its work is read first. And never is it another work's.)
        if (of != null && memory.chapter(id, chapterUrl, of, memo) == null) chapters(id, of, asked)
        return ask(id, asked, Kind.PAGES) { s ->
            val list = s.getPageList(memory.chapter(id, chapterUrl, of, memo, row?.let(::told)) ?: throw Fault(FaultKind.GONE, "the chapter is not in the list of its work any more"))
            if (list.isEmpty()) throw Fault(FaultKind.SOURCE_ERROR, "the source found no pages")
            val chapter = chapterKey(id, chapterUrl, of)
            list.mapIndexed { i, p -> Picture(p.url, p.imageUrl, i, chapter) }
        }
    }

    // ---- settings

    /**
     * Before [e] runs for the first time in the place of somebody else's extension: what the reader entered there, and the
     * site's cookies, were for the other one. Its settings are put aside, and are there again when it is. Nothing is taken
     * away before it is in the other place: the app may be stopped between any two of these steps.
     */
    private fun handOver(e: ExtensionEntry) {
        val ids = e.sources.map { it.id }
        val strangers = HashSet<Long>()
        for (id in ids) {
            val now = host.context.getSharedPreferences("source_$id", Context.MODE_PRIVATE)
            val signed = store.signer(id)
            if (signed != null && signed != e.repo.key) strangers += id
            val other = now.getString(Settings.SIGNER, null) ?: signed ?: continue
            if (other == e.repo.key) continue
            strangers += id
            fun aside(key: String) = host.context.getSharedPreferences("aside_${key.take(16)}_$id", Context.MODE_PRIVATE)
            if (!Settings.copy(now, aside(other), other) || !Settings.copy(aside(e.repo.key), now, e.repo.key)) throw Fault(FaultKind.CRASHED, "${e.name}: the settings of another one could not be put aside")
        }
        if (strangers.isNotEmpty()) e.sources.filter { it.id in strangers }.mapTo(HashSet()) { hostOf(it.home) }.filter { it.isNotEmpty() }.forEach(host::forgetSite)
        store.signed(ids, e.repo.key)
    }

    private fun screen(s: Source): PreferenceScreen? = (s as? ConfigurableSource)?.let { c ->
        PreferenceScreen(host.context).also { it.bind(c.sourcePreferences()); c.setupPreferenceScreen(it) }
    }

    fun prefs(id: Long, asked: Asked = Asked()): List<WirePref> = ask(id, asked, Kind.INSIDE) { s -> screen(s)?.let(Settings::write).orEmpty().map { Level.shown(it, adult) } }

    fun setPref(id: Long, key: String, value: JsonElement, asked: Asked = Asked()) {
        ask(id, asked, Kind.INSIDE) { s ->
            Settings.set(screen(s) ?: throw Fault(FaultKind.UNSUPPORTED, "the source has no settings"), key, value)
            if (Level.isLevel(key)) Level.chosen((s as ConfigurableSource).sourcePreferences(), key, adult)
        }
        extensions.forget(entry(id).pkg)
    }

    /** Sources whose own limit is known. */
    private val met = Collections.newSetFromMap(WeakHashMap<Source, Boolean>())

    private fun meet(e: ExtensionEntry, s: Source, homes: Set<String>) {
        level(e, s)
        // (Its address may be another one than its list says: some let the reader choose.)
        if (s is HttpSource && synchronized(met) { met.add(s) }) runCatching { (homes + hostOf(s.baseUrl)).forEach { network.places.asks(it, s.client) } }
    }

    /** Sources whose level is as the switch for adults has it now. */
    private val leveled = Collections.newSetFromMap(WeakHashMap<Source, Boolean>())

    private fun level(e: ExtensionEntry, s: Source) {
        if (!Level.of(e.pkg) || s !is ConfigurableSource) return
        synchronized(leveled) {
            if (s in leveled) return
            val prefs = s.sourcePreferences(); val screen = screen(s) ?: return
            (0 until screen.preferenceCount).mapNotNull { screen.getPreference(it).key }.filter(Level::isLevel).forEach { Level.hold(prefs, it, adult) }
            leveled += s
        }
    }

    // ---- the site itself

    /** The page to show for an address of this source, and what the window showing it must call itself. */
    fun site(id: Long, url: String, asked: Asked = Asked(), of: String? = null): WireSite = ask(id, asked, Kind.INSIDE) { s ->
        val h = s as? HttpSource
        val page = when {
            url.startsWith("http://") || url.startsWith("https://") -> url
            h == null -> throw Fault(FaultKind.UNSUPPORTED, "the source has no site")
            url.isEmpty() -> h.getHomeUrl()
            memory.isChapter(id, url) -> h.getChapterUrl(memory.lastChapter(id, url, of))
            else -> h.getMangaUrl(memory.work(id, url))
        }.let { p -> h?.baseUrl?.let { whole(p, it) } ?: p }
        // What a source gives is opened in a window: a page of the web, and never a file or a line of code.
        if (page.toHttpUrlOrNull() == null) throw Fault(FaultKind.UNSUPPORTED, "the source has no page for it")
        val at = hostOf(page)
        val waits = network.refusals.waiting().firstOrNull { it.host == at } ?: network.refusals.waiting().firstOrNull { Sites.near(it.host, at) }
        // As the request that was refused called itself: a pass is only good for the same name.
        val ua = waits?.page?.ua?.ifEmpty { null } ?: h?.headers?.get("User-Agent") ?: network.userAgent
        if (waits == null) WireSite(page, ua) else WireSite(page, ua, true, waits.page.sure, waits.page.check?.pass.orEmpty(), WireCheck.of(waits.page.check))
    }

    /** Some sources leave the scheme out of an address, or the site too: a window opens neither. */
    private fun whole(page: String, home: String): String {
        val at = home.toHttpUrlOrNull()
        return when {
            at == null || SCHEME.containsMatchIn(page) -> page
            hostOf(page).let { '.' in it && Sites.near(it, at.host) } -> "${at.scheme}://$page"
            else -> at.resolve(page)?.toString() ?: page
        }
    }

    /** The cookies the reader got by opening a site's page, on a machine where the window's own are not the engine's. */
    fun cookies(url: String, cookies: List<String>, passed: Boolean = true) {
        val m = CookieManager.getInstance()
        cookies.forEach { m.setCookie(url, it) }
        m.flush()
        if (passed) passed(url)
    }

    /** The reader was on the site's page: it is asked again, and waits for them (or for a sign-in) only if it refuses again. */
    fun passed(url: String) {
        network.refusals.clear { Sites.near(it, hostOf(url)) }
        network.refusals.goesOn { Sites.near(it, hostOf(url)) }
        if (queue.isInitialized()) queue.value.passed(Sites.of(hostOf(url)))
    }

    /**
     * What the site at [url] refused is asked once more, with the cookies the reader's window has brought: some checks look
     * like any other page from outside, and only the answer tells whether they are passed. One request, and only when the
     * window has gone on to another page or was closed.
     */
    fun again(url: String): WireAgain {
        val at = hostOf(url)
        val w = network.refusals.waiting().let { l -> l.firstOrNull { it.host == at } ?: l.firstOrNull { Sites.near(it.host, at) } } ?: return WireAgain(true)
        val request = w.request ?: Request.Builder().url(w.page.url).header("User-Agent", w.page.ua).build()
        return try {
            // (Whatever else it answers is its own; refused or put off, the page stays before the reader.)
            val open = network.client.newCall(request.newBuilder().cacheControl(CacheControl.FORCE_NETWORK).build()).execute().use { it.code < 500 && it.code != 403 && it.code != 429 }
            if (open) passed(url)
            WireAgain(open)
        } catch (_: java.io.IOException) {
            WireAgain(false)
        }
    }

    fun options(userAgent: String?, adult: Boolean?, room: WireRoom? = null) {
        if (!userAgent.isNullOrBlank()) network.userAgent = userAgent
        if (adult != null && adult != this.adult) {
            this.adult = adult
            describeApp(host.versionCode, host.versionName, adult)
            synchronized(leveled) { leveled.clear() }
            if (!adult) { ahead.want(emptyList()); extensions.clear() }
            if (queue.isInitialized()) queue.value.look()
        }
        // (Said at every start too: they may have been switched off while no engine ran.)
        if (adult == false) covers.clear(ADULT)
        if (room != null && room.pages > 0 && room.covers > 0) {
            read.room(room.pages); covers.room(room.covers)
            if (room.pages != keeps.pages || room.covers != keeps.covers) { keeps = room; roomFile.replaceWith("${room.pages} ${room.covers}") }
        }
    }

    /** What is kept here only so that it need not be fetched again, in bytes. */
    fun kept(): WireKept = WireKept(covers.total(), read.total(), try { network.client.cache?.size() ?: 0 } catch (_: IOException) { 0 }, downloader.kept())

    fun clearKept() { covers.clear(); read.clear(); downloader.clearKept(); try { network.client.cache?.evictAll() } catch (_: IOException) {} }

    /** The way out is another one now: nothing goes on over the one before. */
    fun reachChanged() { network.client.connectionPool.evictAll(); if (queue.isInitialized()) queue.value.look() }

    /** Puts everything away that is not in use, when the section is left or memory is short. */
    fun rest() { extensions.clear(); told = null }

    override fun close() {
        if (queue.isInitialized()) queue.value.close()
        extensions.clear()
        threads.shutdownNow()
        marks.close()
        downloader.close()
        network.client.dispatcher.cancelAll()
        network.client.dispatcher.executorService.shutdown()
        network.client.connectionPool.evictAll()
        try { network.client.cache?.close() } catch (_: java.io.IOException) {}
    }

    // ---- chapters to download

    private val readers = Readers(now)
    private fun siteOf(id: Long): String = index.again().of(id)?.let { e -> Sites.of(hostOf(e.sources.first { it.id == id }.home)) }?.ifEmpty { null } ?: "source $id"

    /** Told how the queue stands, about once a second while it moves. */
    @Volatile var onJobs: (Standing) -> Unit = {}
    private val queue = lazy {
        Jobs(File(host.dataDir, "manga/jobs"), object : Chapters {
            override fun site(source: Long) = siteOf(source)
            override fun name(source: Long) = index.again().of(source)?.let { e -> e.sources.first { it.id == source }.name.ifEmpty { e.name } }
            override fun pages(source: Long, url: String, note: String?, of: String?, row: WireChapter, asked: Asked) = pageList(source, url, asked, note, of, row)
            override fun picture(source: Long, page: Picture, sink: PictureSink, asked: Asked) { Pictures.Link(source, true, page, "").let { if (!again(it, sink)) load(it, sink, asked) } }
            override fun reader(site: String) = readers.of(site)
            override fun may(source: Long) = index.again().of(source)?.let(::may) != false
        }, host.ground, told = { onJobs(it) })
    }
    /** The queue, which goes on with what it has as soon as somebody looks at it. */
    val jobs: Jobs get() = queue.value

    // ---- pictures

    /** [fresh]: whoever asks has reason not to trust the copy that is here. */
    fun picture(link: Pictures.Link, sink: PictureSink, asked: Asked = Asked(), fresh: Boolean = false) {
        if (!link.page) return giveCover(link, sink, asked, fresh)
        if (!fresh && again(link, sink)) return
        val key = keyOf(link.source, link.picture)
        try {
            read.writer(key).use { copy -> readers.at(siteOf(link.source)) { load(link, both(sink, copy), asked) }; copy.keep() }
        } catch (f: Fault) { if (f.kind == FaultKind.SOURCE_ERROR || f.kind == FaultKind.GONE || f.kind == FaultKind.LOCKED) link.picture.of?.let(read::failed); throw f }
    }

    /** Whether the pages that are shown stay here: then nobody else has to keep them. */
    internal fun keepsPages() = read.open()

    private fun both(sink: PictureSink, copy: TtlDiskCache.Writer) = object : PictureSink {
        override fun begin(type: String, length: Long) = sink.begin(type, length)
        override fun write(bytes: ByteArray, n: Int) { copy.write(bytes, n); sink.write(bytes, n) }
    }

    /**
     * The copy, without a word to the site or its extension; or the site's, which is the copy from then on. Those of an
     * extension that is for adults are marked: they go when the reader switches that off, and none is given then.
     */
    private fun giveCover(link: Pictures.Link, sink: PictureSink, asked: Asked, fresh: Boolean) {
        val e = whose(link)
        if (!fresh && copy(link, e)?.let { send(it, sink) } == true) return
        // (Too long for its address, and from before this start: it has to be asked for again.)
        if (link.picture.url.isEmpty()) throw Pictures.no()
        covers.Writer(link.key, mark(e)).use { copy -> load(link, both(sink, copy), asked); copy.keep() }
        if (!may(e)) covers.remove(link.key, mark(e))
    }

    private fun whose(link: Pictures.Link): ExtensionEntry = try { entry(link.source) } catch (f: Fault) { throw f.about("package", Kind.PICTURE.wire) }
    private fun mark(e: ExtensionEntry) = if (e.warning == Warning.ADULT) ADULT else ""
    private fun copy(link: Pictures.Link, e: ExtensionEntry): File? = covers.get(link.key, mark(e))

    /** What a browser may do with a cover: keep it for good, or ask each time whether it may still be shown. [size]: of the copy that is here. */
    internal class Keep(val forGood: Boolean, val size: Long?)
    internal fun keep(link: Pictures.Link): Keep = whose(link).let { e -> Keep(e.warning != Warning.ADULT, copy(link, e)?.length()) }

    /** The page as it was fetched before, today. */
    private fun again(link: Pictures.Link, sink: PictureSink): Boolean {
        val file = read.image(keyOf(link.source, link.picture)) ?: return false
        whose(link)
        return send(file, sink)
    }

    private fun send(file: File, sink: PictureSink): Boolean {
        // (Read this way it can be put away meanwhile, also on Windows.)
        val from = try { Files.newInputStream(file.toPath()) } catch (_: IOException) { return false }
        from.use {
            val part = ByteArray(64 * 1024)
            var n = 0
            while (n < 32) { val m = it.read(part, n, part.size - n); if (m < 0) break; n += m }
            sink.begin(Pictures.type(part, n) ?: return false, file.length())
            while (n > 0) { sink.write(part, n); n = it.read(part) }
        }
        return true
    }

    private fun load(link: Pictures.Link, sink: PictureSink, asked: Asked) = ask(link.source, asked, Kind.PICTURE, setOf(hostOf(link.picture.image ?: link.picture.url))) { s ->
        val h = s as? HttpSource ?: throw Fault(FaultKind.UNSUPPORTED, "the source gives no pictures")
        network.refusals.justRefused(hostOf(link.picture.image ?: link.picture.url))?.let { throw it.page }
        fetch(h, link).use { r ->
            val from = r.body.byteStream()
            val part = ByteArray(64 * 1024)
            var n = 0
            while (n < 32) { val m = from.read(part, n, part.size - n); if (m < 0) break; n += m }
            sink.begin(Pictures.type(part, n) ?: throw Fault(FaultKind.SOURCE_ERROR, "the site sent something that is not a picture"), r.body.contentLength())
            var total = 0L
            while (n >= 0) {
                sink.write(part, n)
                total += n
                if (total > MOST) throw Fault(FaultKind.SOURCE_ERROR, "the picture is too large")
                n = from.read(part)
            }
        }
    }

    private suspend fun fetch(s: HttpSource, link: Pictures.Link): Response {
        val p = link.picture
        if (!link.page) return network.places.picture(p.url) { s.client.newCall(GET(p.url, s.headers).newBuilder().cacheControl(ONCE).build()).awaitSuccess() }
        @Suppress("DEPRECATION")
        val page = Page(p.index, p.url, p.image)
        if (page.imageUrl.isNullOrEmpty()) page.imageUrl = network.places.picture(p.url) { s.getImageUrl(page) }
        return network.places.picture(page.imageUrl.orEmpty()) { s.getImage(page) }
    }

    // ---- shapes

    private fun list(id: Long, page: MangasPage): WireList {
        val items = page.mangas.filter { m -> try { m.url.isNotEmpty() } catch (_: UninitializedPropertyAccessException) { false } }
        items.forEach { m -> val had = memory.work(id, m.url); if (m.memo.isEmpty()) m.memo = had.memo; memory.seen(id, m) }
        return WireList(items.map { work(id, it) }, page.hasNextPage)
    }

    private fun work(id: Long, m: SManga) = WireManga(
        id.toString(), m.url, m.title, shown(id, m.thumbnail_url), m.author.text(), m.artist.text(), m.description.text(),
        m.genres.filter { it.isNotBlank() }.ifEmpty { null }, status(m.status), m.altTitles.filter { it.isNotBlank() }.ifEmpty { null },
        m.contentRating?.name?.lowercase(), m.originalLanguage.text(), m.trackers.mapNotNull { (k, v) -> CATALOGUES[k]?.let { n -> v.text()?.let { n to it } } }.toMap().ifEmpty { null },
        when (m.readingMode) { SManga.ReadingMode.LongStrip -> "strip"; SManga.ReadingMode.RightToLeft -> "rtl"; SManga.ReadingMode.LeftToRight -> "ltr"; null -> null },
        note(m.memo),
    )

    /**
     * A cover's own address, kept from an earlier session or told by a backup, as one that is fetched through this source:
     * many sites give their pictures to nobody else. Never one on the reader's own machine or network.
     */
    fun cover(id: Long, url: String): String {
        val u = url.toHttpUrlOrNull()?.takeIf { it.username.isEmpty() && it.password.isEmpty() && !ExtensionEntry.atHome(it.toString()) && !it.host.contains(':') } ?: throw Fault(FaultKind.UNSUPPORTED, "not an address of a picture")
        return shown(id, u.toString())!!
    }

    private fun shown(id: Long, url: String?): String? = when {
        url.isNullOrBlank() -> null
        url.startsWith("data:image/") -> url
        url.startsWith("http://") || url.startsWith("https://") -> coverBase + pictures.address(id, false, Picture(url))
        else -> null
    }

    private fun chapter(c: SChapter) = WireChapter(
        c.url, c.name, given(c.number)?.let(::number), given(c.volume), c.scanlators.joinToString(", ").text(), c.date_upload.takeIf { it > 0 }, c.language.text(),
        when (c.contentAccess) { is SChapter.ContentAccess.Locked, is SChapter.ContentAccess.Scheduled -> "locked"; else -> "open" }, note = note(c.memo),
    )

    /** The other way round. */
    private fun told(c: WireChapter): SChapter = SChapter.create().also {
        it.url = c.url; it.name = c.name; it.date_upload = c.at ?: 0; it.language = c.lang; it.scanlators = c.scanlator?.split(", ").orEmpty()
        c.number?.let { n -> it.number = n.toBigDecimal().stripTrailingZeros().toPlainString() }; c.volume?.let { v -> it.volume = v }
        if (c.access == "locked") it.contentAccess = SChapter.ContentAccess.Locked
    }

    private fun given(n: String?): String? = n?.takeIf(NUMBER::matches)

    /** 19a as 19.1, up to i; a letter after decimals says nothing. */
    private fun number(n: String): Double {
        val plain = n.trimEnd { it.isLetter() }
        return if (n.last() in 'a'..'i' && '.' !in n) "$plain.${n.last() - 'a' + 1}".toDouble() else plain.toDouble()
    }

    /** What a source wrote to itself, for the page to keep; a long one is only kept here ([Memory]). */
    private fun note(memo: JsonObject): String? = if (memo.isEmpty()) null else memo.toString().takeIf { it.utf8Size() <= NOTE }

    private fun memo(note: String?): JsonObject? = note?.takeIf { it.length <= NOTE }?.let { runCatching { WIRE.parseToJsonElement(it) as? JsonObject }.getOrNull() }

    private fun String?.text(): String? = this?.trim()?.ifEmpty { null }

    private fun status(s: Int): String? = when (s) {
        SManga.ONGOING -> "ongoing"
        SManga.COMPLETED, SManga.PUBLISHING_FINISHED -> "finished"
        SManga.ON_HIATUS -> "hiatus"
        SManga.CANCELLED, SManga.DROPPED -> "cancelled"
        SManga.LICENSED -> "licensed"
        SManga.UPCOMING -> "upcoming"
        else -> null
    }

    private companion object {
        const val MOST = 96L * 1024 * 1024
        /** How the files of covers from extensions for adults begin. */
        const val ADULT = "x-"
        /** A cover is kept in its own place alone: not among the answers of sites as well, which it would push out. */
        val ONCE = CacheControl.Builder().noStore().build()
        const val NOTE = 2048L
        val SCHEME = Regex("^[A-Za-z][A-Za-z0-9+.-]*://")
        /** As sources are told to write them; «nan» stands for one that is not known. */
        val NUMBER = Regex("""\d+(?:\.\d+)?[a-z]?""")
        val CATALOGUES = mapOf(SManga.Tracker.AniList to "al", SManga.Tracker.MyAnimeList to "mal", SManga.Tracker.MangaUpdates to "mu", SManga.Tracker.MangaBaka to "mb", SManga.Tracker.Kitsu to "kt")
    }
}
