package app.kurokawa.manga.index

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * A place extensions come from. [key] is the SHA-256 of the certificate its extensions are signed with and ships with the
 * app: an index cannot name another one, and one repository's key opens nothing of another's.
 */
@Serializable
data class Repo(
    val id: String,
    val index: String,
    val key: String,
    /** Its extensions win over the same ones elsewhere, whatever the version. */
    val first: Boolean = false,
    /** Everything in it reads a server the reader runs at home. */
    val ownServer: Boolean = false,
    val name: String = "",
    /** False for the reader's own: [key] is then the one they were shown when they added it. */
    val builtIn: Boolean = true,
) {
    init { require(key.length == 64 && key.all { it in '0'..'9' || it in 'a'..'f' }) { "$id: the key is not a SHA-256" } }

    companion object {
        fun builtIn(): List<Repo> =
            Json.decodeFromString(Repo::class.java.getResourceAsStream("/manga-repos.json")!!.use { it.readBytes().decodeToString() })
    }
}

enum class Warning(val wire: String) { SAFE("safe"), MIXED("mixed"), ADULT("adult") }

data class SourceEntry(val id: Long, val name: String, val lang: String, val home: String)

data class ExtensionEntry(
    val repo: Repo,
    val name: String,
    val pkg: String,
    val jar: String?,
    val apk: String?,
    /** «1.6»: the generation of the source classes it was built for. */
    val lib: String,
    val code: Long,
    val version: String,
    val warning: Warning,
    val sources: List<SourceEntry>,
    val icon: String? = null,
    /** Came into a list of the reader's own after they had added it: never used by itself where another repository has it too. */
    val late: Boolean = false,
    /** In no list any more, or in one that has stopped: the file that is here goes on, and nothing newer comes. */
    val left: Boolean = false,
) {
    val ownServer: Boolean get() = repo.ownServer || (sources.isNotEmpty() && sources.all { atHome(it.home) })

    companion object {
        private val NAME = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+")
        /** Whether [pkg] is the name of a package at all: its files are kept under it. */
        fun isName(pkg: String): Boolean = NAME.matches(pkg)

        /** A placeholder on the reader's own machine or network: the address is theirs to enter. */
        fun atHome(home: String): Boolean {
            val host = home.substringAfter("://", "").substringBefore('/').substringAfter('@').let { if (it.startsWith("[")) it.substringBefore(']').drop(1) else it.substringBefore(':') }
            return host.isEmpty() || host == "localhost" || host == "0.0.0.0" || host == "::1" || host.startsWith("127.") || host.startsWith("192.168.") ||
                host.startsWith("10.") || Regex("""172\.(1[6-9]|2\d|3[01])\..*""").matches(host) || host.endsWith(".local")
        }
    }
}

/** «1.10» is newer than «1.9». */
internal fun compareLib(a: String, b: String): Int {
    fun parts(v: String) = v.split('.').map { it.toIntOrNull() ?: 0 }
    val x = parts(a); val y = parts(b)
    for (i in 0 until maxOf(x.size, y.size)) { val d = (x.getOrElse(i) { 0 }).compareTo(y.getOrElse(i) { 0 }); if (d != 0) return d }
    return 0
}

/** The generations the source classes here can run. */
object Libs {
    const val OLDEST = "1.4"
    const val NEWEST = "1.6"
    /** Kept only where the same extension has nothing newer. */
    fun old(lib: String) = compareLib(lib, "1.6") < 0
    fun runs(lib: String) = compareLib(lib, OLDEST) >= 0 && compareLib(lib, NEWEST) <= 0
}
