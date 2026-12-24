package app.kurokawa.manga.run

import android.content.SharedPreferences
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.MultiSelectListPreference
import androidx.preference.Preference
import androidx.preference.PreferenceGroup
import androidx.preference.PreferenceScreen
import androidx.preference.TwoStatePreference
import app.kurokawa.manga.Fault
import app.kurokawa.manga.FaultKind
import app.kurokawa.manga.WirePref
import eu.kanade.tachiyomi.source.model.Filter
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

/** A source's filters, to the page and back. */
internal object Filters {

    fun write(list: List<*>): JsonArray = buildJsonArray { list.filterIsInstance<Filter<*>>().forEach { add(write(it)) } }

    private fun kind(f: Filter<*>): String = when (f) {
        is Filter.Header -> "header"
        is Filter.Separator -> "separator"
        is Filter.Select<*> -> "select"
        is Filter.Text -> "text"
        is Filter.CheckBox -> "check"
        is Filter.TriState -> "tri"
        is Filter.Sort -> "sort"
        is Filter.Group<*> -> "group"
    }

    private fun write(f: Filter<*>): JsonObject = buildJsonObject {
        put("kind", kind(f))
        put("name", f.name)
        when (f) {
            is Filter.Select<*> -> { put("values", texts(f.values)); put("state", f.state) }
            is Filter.Text -> put("state", f.state)
            is Filter.CheckBox -> put("state", f.state)
            is Filter.TriState -> put("state", f.state)
            is Filter.Sort -> {
                put("values", texts(f.values))
                put("state", f.state?.let { s -> buildJsonObject { put("index", s.index); put("ascending", s.ascending) } } ?: JsonNull)
            }
            is Filter.Group<*> -> put("fields", write(f.state))
            else -> Unit
        }
    }

    private fun texts(values: Array<*>) = JsonArray(values.map { JsonPrimitive(it.toString()) })

    /**
     * Sets what the reader chose on the source's own fresh list. Fields are matched by their place and checked by kind and
     * name: a source may have fetched a longer list since, and then what no longer fits is left as it comes.
     */
    fun apply(to: List<*>, chosen: JsonArray) {
        val filters = to.filterIsInstance<Filter<*>>()
        filters.zip(chosen).forEach { (f, c) ->
            if (c !is JsonObject || c.text("kind") != kind(f) || c.text("name") != f.name) return@forEach
            val state = c["state"]
            when (f) {
                is Filter.Select<*> -> state.int()?.takeIf { it in f.values.indices }?.let { f.state = it }
                is Filter.Text -> (state as? JsonPrimitive)?.contentOrNull?.let { f.state = it }
                is Filter.CheckBox -> (state as? JsonPrimitive)?.booleanOrNull?.let { f.state = it }
                is Filter.TriState -> state.int()?.takeIf { it in 0..2 }?.let { f.state = it }
                is Filter.Sort -> when (state) {
                    is JsonNull -> f.state = null
                    is JsonObject -> state["index"].int()?.takeIf { it in f.values.indices }?.let { f.state = Filter.Sort.Selection(it, (state["ascending"] as? JsonPrimitive)?.booleanOrNull ?: false) }
                    else -> Unit
                }
                is Filter.Group<*> -> (c["fields"] as? JsonArray)?.let { apply(f.state, it) }
                else -> Unit
            }
        }
    }

    private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.contentOrNull
    private fun JsonElement?.int() = (this as? JsonPrimitive)?.intOrNull
}

/** A source's settings, to the page and back. */
internal object Settings {
    /** Whose settings these are, beside them: written in one go with them, so that a stop half way mixes up nobody's. */
    const val SIGNER = "kt.signer"

    /** Everything in [from] is in [to] afterwards, as [signer]'s, and nothing else is. False: the disk did not take it. */
    fun copy(from: SharedPreferences, to: SharedPreferences, signer: String): Boolean {
        val e = to.edit().clear()
        for ((k, v) in from.all) if (k != SIGNER) when (v) {
            is String -> e.putString(k, v)
            is Set<*> -> e.putStringSet(k, v.filterIsInstance<String>().toSet())
            is Boolean -> e.putBoolean(k, v)
            is Int -> e.putInt(k, v)
            is Long -> e.putLong(k, v)
            is Float -> e.putFloat(k, v)
        }
        return e.putString(SIGNER, signer).commit()
    }

    private fun all(g: PreferenceGroup): List<Preference> =
        (0 until g.preferenceCount).map { g.getPreference(it) }.flatMap { if (it is PreferenceGroup) all(it) else listOf(it) }

    /** Those a reader can set: a line of text that only explains, or a hidden one, has nothing to answer. */
    private fun usable(screen: PreferenceScreen) = all(screen).filter { it.hasKey() && it.isVisible && it.isEnabled }

    fun write(screen: PreferenceScreen): List<WirePref> = usable(screen).mapNotNull { p ->
        val title = (p.title ?: p.key).toString()
        val summary = p.summary?.toString()?.trim()?.ifEmpty { null }
        when (p) {
            is TwoStatePreference -> WirePref(p.key, "switch", title, summary, null, JsonPrimitive(p.isChecked))
            is EditTextPreference -> {
                val text = p.text.orEmpty()
                val says = summary ?: p.dialogMessage?.toString()
                // Some sources repeat the password under its name.
                if (p.isSecret || SECRET.containsMatchIn(p.key) || SECRET.containsMatchIn(title)) WirePref(p.key, "text", title, says?.takeIf { text.isEmpty() || text !in it }, null, JsonPrimitive(""), true, text.isNotEmpty())
                else WirePref(p.key, "text", title, says, null, JsonPrimitive(text))
            }
            is ListPreference -> WirePref(p.key, "list", title, summary, choices(p.entries, p.entryValues), JsonPrimitive(p.value.orEmpty()))
            is MultiSelectListPreference -> WirePref(p.key, "multi", title, summary, choices(p.entries, p.entryValues), JsonArray(p.values.map { JsonPrimitive(it) }))
            else -> null
        }
    }

    private val SECRET = Regex("passw|passphrase|token|secret|api.?key", RegexOption.IGNORE_CASE)

    private fun choices(labels: Array<CharSequence>?, values: Array<CharSequence>?): List<WirePref.Choice> =
        values.orEmpty().mapIndexed { i, v -> WirePref.Choice(v.toString(), (labels?.getOrNull(i) ?: v).toString()) }

    fun set(screen: PreferenceScreen, key: String, value: JsonElement) {
        val p = usable(screen).firstOrNull { it.key == key } ?: throw Fault(FaultKind.SOURCE_ERROR, "the source has no setting «$key»")
        val text = (value as? JsonPrimitive)?.contentOrNull
        val edit = p.sharedPreferences.edit()
        val now: Any? = when (p) {
            is TwoStatePreference -> (value as? JsonPrimitive)?.booleanOrNull?.also { edit.putBoolean(key, it) }
            is EditTextPreference -> text?.also { edit.putString(key, it) }
            is ListPreference -> text?.takeIf { p.findIndexOfValue(it) >= 0 }?.also { edit.putString(key, it) }
            is MultiSelectListPreference -> (value as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }?.takeIf { l -> l.all { p.findIndexOfValue(it) >= 0 } }?.toSet()?.also { edit.putStringSet(key, it) }
            else -> null
        }
        // The source has a say of its own, like a wrong address; what it does itself on a change happens here too.
        if (now == null || !p.callChangeListener(now)) throw Fault(FaultKind.SOURCE_ERROR, "the source does not take that value")
        edit.commit()
    }
}
