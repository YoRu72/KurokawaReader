package app.kurokawa.manga.run

import android.content.SharedPreferences
import app.kurokawa.manga.WirePref

/**
 * How strong MangaDex's lists and covers may be is a setting of its own extension, one for each language, and it is
 * «erotica» until somebody changes it. While works for adults are switched off it is held at «suggestive»; what it was is
 * kept beside it and comes back with the switch.
 */
internal object Level {
    private const val KEY = "contentRatingLevel_"
    private const val HAD = "kt.had."
    private const val MOST = "suggestive"
    private val LEVELS = listOf("safe", MOST, "erotica", "pornographic")

    fun of(pkg: String) = pkg.endsWith(".mangadex")
    fun isLevel(key: String) = key.startsWith(KEY)

    fun hold(prefs: SharedPreferences, key: String, adult: Boolean) {
        val had = prefs.getString(HAD + key, null)
        val edit = prefs.edit()
        if (adult) {
            if (had == null) return
            if (had.isEmpty()) edit.remove(key) else edit.putString(key, had)
            edit.remove(HAD + key).commit()
        } else {
            val now = prefs.getString(key, null)
            if (now != null && LEVELS.indexOf(now) in 0..LEVELS.indexOf(MOST)) return
            edit.putString(HAD + key, now.orEmpty()).putString(key, MOST).commit()
        }
    }

    /** The reader chose one: that is what counts from now on, as far as it may be shown. */
    fun chosen(prefs: SharedPreferences, key: String, adult: Boolean) { prefs.edit().remove(HAD + key).commit(); hold(prefs, key, adult) }

    /** What is not shown is not offered either. */
    fun shown(p: WirePref, adult: Boolean): WirePref =
        if (adult || !isLevel(p.key)) p else WirePref(p.key, p.kind, p.title, p.summary, p.values?.filter { LEVELS.indexOf(it.value) in 0..LEVELS.indexOf(MOST) }, p.value, p.secret, p.kept)
}
