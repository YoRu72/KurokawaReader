package app.kurokawa.manga.verify

import java.io.File

/** Why an extension is left out, in short words the page has sentences for. */
enum class Why(val wire: String) {
    /** It answers a site's check for people by itself. Only the reader may do that. */
    OWN_SOLVER("own-solver"),
    /** It brings a second browser network with it, which this app's client, cookies and limits do not reach. */
    OWN_NETWORK("own-network"),
    /** It fetches or unpacks more code while it runs: what was signed is not what would run. */
    OWN_LOADER("own-loader"),
    /** It wants source classes older or newer than the ones here. */
    LIB("lib"),
    /** There is no file of it for this kind of machine. */
    PHONE_ONLY("phone-only"),
    /** It needs a hidden browser to read its site, which this machine cannot give it. */
    NEEDS_BROWSER("needs-browser"),
    /** It links to something that is missing here. */
    MISSING("missing");

    companion object { fun of(wire: String): Why? = values().firstOrNull { it.wire == wire } }
}

/**
 * Looks through an extension for code that passes a site's check by itself, or that loads code nobody signed. It reads
 * names and texts only and runs nothing. It is a filter for what is published today and not a wall: the reason a check is
 * never passed by the app is that the engine itself has nothing that could.
 */
object Contents {
    private val marks: List<Pair<String, Why>> = listOf(
        // The check's own addresses and form fields: naming them has no other use.
        "challenges.cloudflare.com/turnstile" to Why.OWN_SOLVER,
        "cf-turnstile" to Why.OWN_SOLVER,
        "/cdn-cgi/challenge-platform" to Why.OWN_SOLVER,
        "pass-challenge" to Why.OWN_SOLVER,
        "check.ddos-guard.net/check.js" to Why.OWN_SOLVER,
        "g-recaptcha-response" to Why.OWN_SOLVER,
        "h-captcha-response" to Why.OWN_SOLVER,
        // Amazon's check, whose token is fetched in a hidden page; and the picture reader that solves the puzzle with shapes.
        "aws-waf-token" to Why.OWN_SOLVER,
        "docs.opencv.org" to Why.OWN_SOLVER,
        // Services that pass them for money, and the known program that does it on a computer.
        "flaresolverr" to Why.OWN_SOLVER,
        "capsolver.com" to Why.OWN_SOLVER,
        "2captcha.com" to Why.OWN_SOLVER,
        "anti-captcha.com" to Why.OWN_SOLVER,
        "org/chromium/net/" to Why.OWN_NETWORK,
        "dalvik/system/dexclassloader" to Why.OWN_LOADER,
        "dalvik/system/inmemorydexclassloader" to Why.OWN_LOADER,
        "dalvik/system/pathclassloader" to Why.OWN_LOADER,
    )

    /** [against]: the first reason in the order above, with the text that gave it away. [reaches]: see [Reach]. [bytes]: of its classes. */
    class Look(val against: Pair<Why, String>?, val reaches: Boolean, val bytes: Long)

    fun reasonAgainst(file: File): Pair<Why, String>? = look(file).against

    fun look(file: File): Look = look(Archive(file.readBytes()))

    fun look(files: Archive): Look {
        val hit = HashSet<Int>()
        var reaches = false
        var size = 0L
        for (name in files.names) {
            val code = name.endsWith(".class") || name.endsWith(".dex")
            // (Code is looked at wherever it lies: a package may be called «res».)
            if (name.endsWith("/") || !code && (name.startsWith("res/") || name.startsWith("META-INF/") || name == "resources.arsc")) continue
            val bytes = files[name]!!
            reaches = reaches || Reach.of(name, bytes)
            if (code) size += bytes.size
            // (An array of its own each time: small letters are written into it.)
            val text = bytes.let { b -> for (i in b.indices) if (b[i] in 65..90) b[i] = (b[i] + 32).toByte(); String(b, Charsets.ISO_8859_1) }
            marks.forEachIndexed { i, (mark, _) -> if (i !in hit && mark in text) hit += i }
        }
        return Look(hit.minOrNull()?.let { marks[it].second to marks[it].first }, reaches, size)
    }
}
