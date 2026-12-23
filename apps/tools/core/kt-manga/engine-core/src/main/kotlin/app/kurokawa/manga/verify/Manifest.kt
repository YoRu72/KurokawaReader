package app.kurokawa.manga.verify

import app.kurokawa.manga.index.compareLib
import com.android.apksig.internal.apk.AndroidBinXmlParser
import org.w3c.dom.Element
import java.io.ByteArrayInputStream
import java.nio.ByteBuffer
import javax.xml.parsers.DocumentBuilderFactory

/** What an extension's own manifest says; read only after its signature held. */
internal class Manifest(
    val pkg: String,
    val code: Long,
    val version: String,
    val features: Set<String>,
    private val meta: Map<String, String>,
) {
    val isExtension: Boolean get() = FEATURE in features

    /** The classes to make: a source each, or something that makes sources. */
    val classes: List<String>
        get() = meta[CLASSES].orEmpty().split(';').map { it.trim() }.filter { it.isNotEmpty() }.map { if (it.startsWith(".")) pkg + it else it }

    val lib: String get() = meta[LIB]?.takeIf { compareLib(it, "1") >= 0 } ?: version.split('.').take(2).joinToString(".")

    companion object {
        const val FEATURE = "tachiyomi.extension"
        const val CLASSES = "tachiyomi.extension.class"
        const val LIB = "tachiyomix.extensionLib"
        private const val ANDROID = "http://schemas.android.com/apk/res/android"

        fun read(bytes: ByteArray): Manifest = if (bytes.firstOrNull() == 3.toByte()) packed(bytes) else plain(bytes)

        /** The JAR keeps the manifest as it was written. */
        private fun plain(bytes: ByteArray): Manifest {
            val text = bytes.decodeToString()
            // Nothing in one needs them, and they can read other files.
            require("<!DOCTYPE" !in text && "<!ENTITY" !in text) { "a manifest with a document type" }
            val root = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder().parse(ByteArrayInputStream(bytes)).documentElement
            fun all(tag: String): List<Element> = root.getElementsByTagName(tag).let { l -> (0 until l.length).map { l.item(it) as Element } }
            fun Element.of(name: String) = getAttributeNS(ANDROID, name)
            return Manifest(
                root.getAttribute("package"), root.of("versionCode").toLong(), root.of("versionName"),
                all("uses-feature").mapTo(HashSet()) { it.of("name") },
                all("meta-data").associate { it.of("name") to it.of("value") },
            )
        }

        /** The APK keeps it in Android's binary form. */
        private fun packed(bytes: ByteArray): Manifest {
            var pkg = ""; var version = ""; var code = 0L; var high = 0L
            val features = HashSet<String>(); val meta = HashMap<String, String>()
            val p = AndroidBinXmlParser(ByteBuffer.wrap(bytes))
            while (true) {
                val event = p.next()
                if (event == AndroidBinXmlParser.EVENT_END_DOCUMENT) break
                if (event != AndroidBinXmlParser.EVENT_START_ELEMENT) continue
                val at = HashMap<String, String>()
                for (i in 0 until p.attributeCount) {
                    val value = when (p.getAttributeValueType(i)) {
                        AndroidBinXmlParser.VALUE_TYPE_INT, AndroidBinXmlParser.VALUE_TYPE_REFERENCE -> p.getAttributeIntValue(i).toString()
                        AndroidBinXmlParser.VALUE_TYPE_BOOLEAN -> p.getAttributeBooleanValue(i).toString()
                        AndroidBinXmlParser.VALUE_TYPE_STRING -> p.getAttributeStringValue(i)
                        else -> runCatching { p.getAttributeStringValue(i) }.getOrNull() ?: continue
                    }
                    at[p.getAttributeName(i)] = value
                }
                when (p.name) {
                    "manifest" -> { pkg = at["package"].orEmpty(); version = at["versionName"].orEmpty(); code = at["versionCode"]?.toLong() ?: 0; high = at["versionCodeMajor"]?.toLong() ?: 0 }
                    "uses-feature" -> at["name"]?.let { features += it }
                    "meta-data" -> at["name"]?.let { meta[it] = at["value"].orEmpty() }
                }
            }
            return Manifest(pkg, (high shl 32) or (code and 0xffffffffL), version, features, meta)
        }
    }
}
