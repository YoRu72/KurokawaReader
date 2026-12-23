package app.kurokawa.manga.store

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.index.ExtensionEntry
import app.kurokawa.manga.index.Libs
import app.kurokawa.manga.verify.Contents
import app.kurokawa.manga.verify.Verified
import app.kurokawa.manga.verify.Verifier
import app.kurokawa.manga.verify.Why
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException

/** The files an extension comes in: the first a host can run is taken. */
enum class Format(val ext: String) { JAR("jar"), APK("apk") }

/** What was learned about an extension by having had it open. */
@Serializable
data class Facts(val filters: Boolean, val prefs: Boolean, val latest: Boolean)

/**
 * The extensions on this machine: fetched when a source is opened for the first time, checked against the repository's key
 * before anything else, and checked again every time before they are loaded.
 */
class ExtensionStore(
    private val dir: File,
    private val formats: List<Format>,
    private val downloader: Downloader,
    private val verifier: Verifier = Verifier(),
    /** What the host itself has against a file, for reasons only that machine has. */
    private val hostCheck: (File) -> Why? = { null },
) {
    @Serializable private class Refused(val repo: String, val code: Long, val why: String)
    @Serializable private class State(val rules: Int = 0, val refused: MutableMap<String, Refused> = HashMap(), val facts: MutableMap<String, MutableMap<String, Facts>> = HashMap())

    private val stateFile = File(dir, "state.json")
    private val state: State = runCatching { json.decodeFromString<State>(stateFile.readText()) }.getOrElse { State() }
        // What an earlier version of the rules refused is looked at again.
        .let { if (it.rules == RULES) it else State(rules = RULES, facts = it.facts) }
    private val locks = HashMap<String, Any>()

    init {
        dir.mkdirs()
        dir.listFiles().orEmpty().forEach { d -> d.listFiles().orEmpty().filter { it.name.endsWith(".part") }.forEach { it.drop() } }
    }

    private fun lock(pkg: String): Any = synchronized(locks) { locks.getOrPut(pkg) { Any() } }

    private fun home(pkg: String): File {
        require(PACKAGE.matches(pkg)) { "not a package name" }
        return File(dir, pkg)
    }

    /** What is known against it without opening it: from its list entry, from an earlier try, or from what ships with the app. */
    fun whyNot(e: ExtensionEntry): Why? {
        if (!Libs.runs(e.lib)) return Why.LIB
        if (formats.none { address(e, it) != null }) return Why.PHONE_ONLY
        synchronized(this) { state.refused[e.pkg]?.takeIf { it.repo == e.repo.id && it.code >= e.code } }?.let { Why.of(it.why) }?.let { return it }
        return KNOWN[e.pkg]?.takeIf { it.repo == e.repo.id && it.code >= e.code }?.let { Why.of(it.why) }
    }

    fun facts(e: ExtensionEntry, source: Long): Facts? = synchronized(this) { state.facts[e.pkg]?.get(source.toString()) }

    fun learn(e: ExtensionEntry, facts: Map<Long, Facts>) = synchronized(this) {
        val now = facts.entries.associateTo(HashMap()) { it.key.toString() to it.value }
        if (state.facts[e.pkg] != now) { state.facts[e.pkg] = now; save() }
    }

    fun refuse(e: ExtensionEntry, why: Why) = synchronized(this) { state.refused[e.pkg] = Refused(e.repo.id, e.code, why.wire); save() }

    private fun save() = stateFile.replaceWith(json.encodeToString(state))

    private fun address(e: ExtensionEntry, f: Format): String? = when (f) { Format.JAR -> e.jar; Format.APK -> e.apk }

    private class Have(val file: File, val code: Long)

    /** The newest file here from the same repository. */
    private fun have(e: ExtensionEntry): Have? = home(e.pkg).listFiles().orEmpty().mapNotNull { f ->
        val m = FILE.matchEntire(f.name) ?: return@mapNotNull null
        if (m.groupValues[1] != e.repo.id || formats.none { it.ext == m.groupValues[3] }) null else Have(f, m.groupValues[2].toLong())
    }.maxByOrNull { it.code }

    fun installed(e: ExtensionEntry): Long? = have(e)?.code

    /**
     * A checked file of [e], fetched first when it is not here or an update is out. An older file from the list than the
     * one here is never taken, and a failed update leaves the working one in use.
     */
    fun ready(e: ExtensionEntry): Verified = synchronized(lock(e.pkg)) {
        whyNot(e)?.let { throw refusal(e, it) }
        val here = have(e)
        if (here != null && here.code >= e.code) {
            try { return@synchronized checked(here.file, e, here.code) } catch (f: Fault) { if (f.kind != FaultKind.UNTRUSTED) throw f; here.file.drop() }
        }
        try {
            fetch(e)
        } catch (x: Exception) {
            if (here == null || !here.file.exists() || (x as? Fault)?.kind in ABOUT_ITSELF) throw x
            runCatching { checked(here.file, e, here.code) }.getOrElse { throw x }
        }
    }

    private fun fetch(e: ExtensionEntry): Verified {
        val format = formats.first { address(e, it) != null }
        val file = File(home(e.pkg), "${e.repo.id}-${e.code}.${format.ext}")
        val part = File("${file.path}.part")
        try {
            try { downloader.file(address(e, format)!!, part) } catch (x: IOException) { throw Fault(FaultKind.NETWORK, "${e.pkg}: ${x.message ?: "could not be fetched"}", cause = x) }
            checked(part, e, e.code)
            file.drop()
            part.moveOver(file)
        } finally {
            part.drop()
        }
        home(e.pkg).listFiles().orEmpty().filter { it != file }.forEach { it.drop() }
        return verifier.check(file, e, e.code)
    }

    private fun checked(file: File, e: ExtensionEntry, code: Long): Verified {
        val ok = try { verifier.check(file, e, code) } catch (f: Fault) { if (f.kind == FaultKind.UNSUPPORTED) refuse(e, Why.LIB); throw f }
        val why = Contents.reasonAgainst(file)?.first ?: hostCheck(file) ?: return ok
        refuse(e, why)
        throw refusal(e, why)
    }

    fun remove(pkg: String) = synchronized(lock(pkg)) { home(pkg).listFiles().orEmpty().forEach { it.drop() }; home(pkg).delete() }

    companion object {
        /** Raised when the marks in [Contents] or what a host can do change. */
        const val RULES = 1

        private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
        private val PACKAGE = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+")
        private val FILE = Regex("([a-z0-9]+)-(\\d+)\\.(jar|apk)")
        private val ABOUT_ITSELF = setOf(FaultKind.OWN_SOLVER, FaultKind.UNSUPPORTED)

        /** Found by looking through published files beforehand, so that the page says so before anybody tries. */
        private val KNOWN: Map<String, Refused> by lazy {
            ExtensionStore::class.java.getResourceAsStream("/manga-refused.json")?.use { json.decodeFromString<Map<String, Refused>>(it.readBytes().decodeToString()) }.orEmpty()
        }

        fun refusal(e: ExtensionEntry, why: Why): Fault =
            Fault(if (why == Why.OWN_SOLVER) FaultKind.OWN_SOLVER else FaultKind.UNSUPPORTED, "${e.name}: ${why.wire}")
    }
}
