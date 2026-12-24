// The three shapes of a published index. The field numbers follow the published schema
// (github.com/mihonapp/tachiyomix, index/index.proto; field 501 is the extensions' own addition), Apache-2.0.
@file:OptIn(ExperimentalSerializationApi::class)

package app.kurokawa.manga.index

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.RepoFault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.protobuf.ProtoBuf
import kotlinx.serialization.protobuf.ProtoNumber
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.zip.GZIPInputStream

@Serializable
internal class WireIndex(
    @ProtoNumber(1) val name: String = "",
    @ProtoNumber(3) val signingKey: String = "",
    @ProtoNumber(101) val extensionList: WireList? = null,
    @ProtoNumber(102) val extensionListUrl: String? = null,
)

@Serializable
internal class WireList(@ProtoNumber(1) val extensions: List<WireExtension> = emptyList())

@Serializable
internal class WireExtension(
    @ProtoNumber(1) val name: String = "",
    @ProtoNumber(2) val packageName: String,
    @ProtoNumber(3) val resources: WireResources = WireResources(),
    @ProtoNumber(4) val extensionLib: String = "",
    @ProtoNumber(5) val versionCode: Long = 0,
    @ProtoNumber(6) val versionName: String = "",
    @ProtoNumber(7) val contentWarning: WireWarning = WireWarning.UNSPECIFIED,
    @ProtoNumber(8) val sources: List<WireSource> = emptyList(),
)

@Serializable
internal class WireResources(@ProtoNumber(1) val apkUrl: String = "", @ProtoNumber(2) val iconUrl: String = "", @ProtoNumber(501) val jarUrl: String = "")

@Serializable
internal class WireSource(
    @ProtoNumber(1) val id: Long,
    @ProtoNumber(2) val name: String = "",
    @ProtoNumber(3) val language: String = "",
    @ProtoNumber(4) val homeUrl: String = "",
)

@Serializable
internal enum class WireWarning {
    @ProtoNumber(0) @JsonNames("CONTENT_WARNING_UNSPECIFIED") UNSPECIFIED,
    @ProtoNumber(1) @JsonNames("CONTENT_WARNING_SAFE") SAFE,
    @ProtoNumber(2) @JsonNames("CONTENT_WARNING_MIXED") MIXED,
    @ProtoNumber(3) @JsonNames("CONTENT_WARNING_NSFW") NSFW,
}

/** The older shape: a bare list, with the key in a file beside it. */
@Serializable
internal class WireLegacy(
    val name: String,
    val pkg: String,
    val apk: String,
    val lang: String = "",
    val code: Long,
    val version: String,
    val nsfw: Int = 0,
    val sources: List<Source> = emptyList(),
) {
    @Serializable
    class Source(val id: Long, val lang: String = "", val name: String = "", val baseUrl: String = "")
}

@Serializable
internal class WireLegacyRepo(@SerialName("index_v2") val indexV2: String? = null, val meta: Meta) {
    @Serializable
    class Meta(val name: String = "", val signingKeyFingerprint: String)
}

/** A list looked at before its repository is trusted: [key] is the one it names itself. */
class Listing(val url: String, val name: String, val key: String, val list: List<ExtensionEntry>)

/** Reads a repository's index and refuses one that names another signing key. [fetch] gets an address' bytes. */
class IndexReader(private val fetch: (url: String) -> ByteArray) {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

    fun read(repo: Repo): List<ExtensionEntry> = readable(repo.id) { read({ key, _ -> if (clean(key) != repo.key) throw keyChanged(repo); repo }, repo.id, repo.index, 0) }

    fun look(url: String): Listing {
        var found: Repo? = null
        val list = readable(url) {
            read({ key, name ->
                val k = clean(key)
                if (k.length != 64 || k.any { it !in '0'..'9' && it !in 'a'..'f' }) throw Fault(FaultKind.UNTRUSTED, "the list names no signing key", repo = RepoFault.UNSIGNED)
                Repo("look", url, k, name = name.trim().take(80).ifEmpty { place(url) }, builtIn = false).also { found = it }
            }, url, url, 0)
        }
        if (list.isEmpty()) throw Fault(FaultKind.SOURCE_ERROR, "the list of extensions is empty", repo = RepoFault.NOT_A_REPO)
        return found!!.let { Listing(url, it.name, it.key, list) }
    }

    private fun <T> readable(who: String, read: () -> T): T = try { read() } catch (e: IllegalArgumentException) {
        // (What cannot be decoded is one of these too.)
        throw Fault(FaultKind.SOURCE_ERROR, "$who: the list of extensions cannot be read", cause = e)
    }

    /** [meet] is told the key a list names and what it calls itself, before anything else of it is read. */
    private fun read(meet: (key: String, name: String) -> Repo, who: String, url: String, hops: Int): List<ExtensionEntry> {
        val bytes = unpack(fetch(url))
        return when (bytes.firstOrNull { it > ' '.code }?.toInt()?.toChar()) {
            null -> throw Fault(FaultKind.SOURCE_ERROR, "$who: the list of extensions is empty")
            '[' -> legacy(meet, url, bytes)
            '{' -> {
                val text = bytes.decodeToString()
                val v2 = runCatching { json.decodeFromString<WireLegacyRepo>(text) }.getOrNull()
                if (v2 != null) {
                    meet(v2.meta.signingKeyFingerprint, v2.meta.name)
                    read(meet, who, v2.indexV2?.takeIf { hops == 0 } ?: throw Fault(FaultKind.SOURCE_ERROR, "$who: no list of extensions there"), 1)
                } else current(meet, who, json.decodeFromString<WireIndex>(text)) { json.decodeFromString<WireList>(it.decodeToString()) }
            }
            else -> current(meet, who, ProtoBuf.decodeFromByteArray(WireIndex.serializer(), bytes)) { ProtoBuf.decodeFromByteArray(WireList.serializer(), it) }
        }
    }

    private fun clean(key: String) = key.lowercase().replace(":", "").trim()

    private fun current(meet: (String, String) -> Repo, who: String, index: WireIndex, list: (ByteArray) -> WireList): List<ExtensionEntry> {
        val repo = meet(index.signingKey, index.name)
        val all = index.extensionList ?: index.extensionListUrl?.let { list(unpack(fetch(it))) }
            ?: throw Fault(FaultKind.SOURCE_ERROR, "$who: no list of extensions there")
        return all.extensions.filter { ExtensionEntry.isName(it.packageName) }.map { e ->
            ExtensionEntry(
                repo, e.name, e.packageName, web(e.resources.jarUrl), web(e.resources.apkUrl), e.extensionLib, e.versionCode, e.versionName,
                when (e.contentWarning) { WireWarning.NSFW -> Warning.ADULT; WireWarning.MIXED -> Warning.MIXED; else -> Warning.SAFE },
                e.sources.map { SourceEntry(it.id, it.name, it.language, it.homeUrl) }, web(e.resources.iconUrl),
            )
        }
    }

    private fun legacy(meet: (String, String) -> Repo, url: String, bytes: ByteArray): List<ExtensionEntry> {
        val base = url.substringBeforeLast('/')
        val repo = json.decodeFromString<WireLegacyRepo>(unpack(fetch("$base/repo.json")).decodeToString()).meta.let { meet(it.signingKeyFingerprint, it.name) }
        return json.decodeFromString<List<WireLegacy>>(bytes.decodeToString()).filter { ExtensionEntry.isName(it.pkg) }.map { e ->
            ExtensionEntry(
                repo, e.name.substringAfter("Tachiyomi: "), e.pkg, null, web("$base/apk/${e.apk}"), e.version.split('.').take(2).joinToString("."), e.code, e.version,
                if (e.nsfw == 1) Warning.ADULT else Warning.SAFE,
                e.sources.map { SourceEntry(it.id, it.name, it.lang, it.baseUrl) }, web("$base/icon/${e.pkg}.png"),
            )
        }
    }

    /** Only a web address; which one does not matter, because what comes from it is checked against the key. */
    private fun web(url: String): String? = url.takeIf { it.startsWith("https://") || it.startsWith("http://127.0.0.1:") }

    companion object {
        private const val MOST = 32 * 1024 * 1024

        /** For a list that does not say what it is called. */
        private fun place(url: String): String {
            val part = url.substringAfter("://").split('/')
            return if (part[0] == "raw.githubusercontent.com" && part.size > 2) "${part[1]}/${part[2]}" else part[0]
        }

        fun keyChanged(repo: Repo) = Fault(FaultKind.UNTRUSTED, "${repo.id}: its extensions are signed with another key now than the one this app knows", repo = RepoFault.KEY_CHANGED)

        internal fun unpack(bytes: ByteArray): ByteArray {
            if (bytes.size < 2 || bytes[0] != 0x1f.toByte() || bytes[1] != 0x8b.toByte()) return bytes
            val out = ByteArrayOutputStream(bytes.size * 6)
            GZIPInputStream(ByteArrayInputStream(bytes)).use { zip ->
                val part = ByteArray(64 * 1024)
                while (true) {
                    val n = zip.read(part)
                    if (n < 0) break
                    if (out.size() + n > MOST) throw IOException("the list of extensions is too large")
                    out.write(part, 0, n)
                }
            }
            return out.toByteArray()
        }
    }
}
