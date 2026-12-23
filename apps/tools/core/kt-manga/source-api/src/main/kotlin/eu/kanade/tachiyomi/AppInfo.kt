package eu.kanade.tachiyomi

import eu.kanade.tachiyomi.source.model.SManga

/** Our own; what an extension may ask about the app it runs in. The host fills it in before any extension is loaded. */
@Suppress("UNUSED")
object AppInfo {
    @Volatile internal var code = 1
    @Volatile internal var name = "1.0"
    @Volatile internal var rating = SManga.ContentRating.Mature

    fun getVersionCode(): Int = code

    fun getVersionName(): String = name

    fun getSupportedImageMimeTypes(): List<String> = listOf("image/jpeg", "image/png", "image/gif", "image/webp", "image/avif")

    /** The strongest the reader allows; adult works are hidden until switched on. */
    fun getMaxContentRating(): SManga.ContentRating = rating
}

/** For the engine: extensions see only the questions above. */
fun describeApp(versionCode: Int, versionName: String, adult: Boolean) {
    AppInfo.code = versionCode
    AppInfo.name = versionName
    AppInfo.rating = if (adult) SManga.ContentRating.Adults else SManga.ContentRating.Mature
}
