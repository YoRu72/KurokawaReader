// The three shapes of a published index. The field numbers follow the published schema
// (github.com/mihonapp/tachiyomix, index/index.proto; field 501 is the extensions' own addition), Apache-2.0.
@file:OptIn(ExperimentalSerializationApi::class)

package app.kurokawa.manga.index

import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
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
internal class WireResources(@ProtoNumber(1) val apkUrl: String = "", @ProtoNumber(501) val jarUrl: String = "")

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

/** Reads a repository's index and refuses one that names another signing key. [fetch] gets an address' bytes. */
class IndexReader(private val fetch: (url: String) -> ByteArray) {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

    fun read(repo: Repo): List<ExtensionEntry> = try {
        read(repo, repo.index, 0)
    } catch (e: SerializationException) {
        throw Fault(FaultKind.SOURCE_ERROR, "${repo.id}: the list of extensions cannot be read", cause = e)
    } catch (e: IllegalArgumentException) {
        throw Fault(FaultKind.SOURCE_ERROR, "${repo.id}: the list of extensions cannot be read", cause = e)
    }

    private fun read(repo: Repo, url: String, hops: Int): List<ExtensionEntry> {
        val bytes = unpack(fetch(url))
        return when (bytes.firstOrNull { it > ' '.code }?.toInt()?.toChar()) {
            null -> throw Fault(FaultKind.SOURCE_ERROR, "${repo.id}: the list of extensions is empty")
            '[' -> legacy(repo, url, bytes)
            '{' -> {
                val text = bytes.decodeToString()
                val v2 = runCatching { json.decodeFromString<WireLegacyRepo>(text) }.getOrNull()
                if (v2 != null) {
                    pin(repo, v2.meta.signingKeyFingerprint)
                    read(repo, v2.indexV2?.takeIf { hops == 0 } ?: throw Fault(FaultKind.SOURCE_ERROR, "${repo.id}: no list of extensions there"), 1)
                } else current(repo, json.decodeFromString<WireIndex>(text)) { json.decodeFromString<WireList>(it.decodeToString()) }
            }
            else -> current(repo, ProtoBuf.decodeFromByteArray(WireIndex.serializer(), bytes)) { ProtoBuf.decodeFromByteArray(WireList.serializer(), it) }
        }
    }

    private fun pin(repo: Repo, named: String) {
        if (named.lowercase().replace(":", "") != repo.key) {
            throw Fault(FaultKind.UNTRUSTED, "${repo.id}: its extensions are signed with another key now than the one this app knows")
        }
    }

    private fun current(repo: Repo, index: WireIndex, list: (ByteArray) -> WireList): List<ExtensionEntry> {
        pin(repo, index.signingKey)
        val all = index.extensionList ?: index.extensionListUrl?.let { list(unpack(fetch(it))) }
            ?: throw Fault(FaultKind.SOURCE_ERROR, "${repo.id}: no list of extensions there")
        return all.extensions.map { e ->
            ExtensionEntry(
                repo, e.name, e.packageName, web(e.resources.jarUrl), web(e.resources.apkUrl), e.extensionLib, e.versionCode, e.versionName,
                when (e.contentWarning) { WireWarning.NSFW -> Warning.ADULT; WireWarning.MIXED -> Warning.MIXED; else -> Warning.SAFE },
                e.sources.map { SourceEntry(it.id, it.name, it.language, it.homeUrl) },
            )
        }
    }

    private fun legacy(repo: Repo, url: String, bytes: ByteArray): List<ExtensionEntry> {
        val base = url.substringBeforeLast('/')
        pin(repo, json.decodeFromString<WireLegacyRepo>(unpack(fetch("$base/repo.json")).decodeToString()).meta.signingKeyFingerprint)
        return json.decodeFromString<List<WireLegacy>>(bytes.decodeToString()).map { e ->
            ExtensionEntry(
                repo, e.name.substringAfter("Tachiyomi: "), e.pkg, null, web("$base/apk/${e.apk}"), e.version.split('.').take(2).joinToString("."), e.code, e.version,
                if (e.nsfw == 1) Warning.ADULT else Warning.SAFE,
                e.sources.map { SourceEntry(it.id, it.name, it.lang, it.baseUrl) },
            )
        }
    }

    /** Only a web address; which one does not matter, because what comes from it is checked against the key. */
    private fun web(url: String): String? = url.takeIf { it.startsWith("https://") || it.startsWith("http://127.0.0.1:") }

    companion object {
        private const val MOST = 32 * 1024 * 1024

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
