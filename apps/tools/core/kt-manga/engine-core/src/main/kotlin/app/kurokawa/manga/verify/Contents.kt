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
    MISSING("missing"),
    /** What was fetched is not what the key of its repository has signed: not looked at again for a few minutes. */
    UNTRUSTED("untrusted"),
    /** The whole engine ended twice while it was at work: left alone until there is another version of it. */
    CRASHES("crashes");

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
        // Proofs of work by the names only their answers have, and what a slider or a widget hands in once it is solved. (The
        // marks of a check's page are not here: an extension that knows one may only say «open the site».)
        "gatekeeper-pow" to Why.OWN_SOLVER,
        "_basedflare_pow" to Why.OWN_SOLVER,
        "cerberus-auth" to Why.OWN_SOLVER,
        "mpo_welcome_w" to Why.OWN_SOLVER,
        "hashcash" to Why.OWN_SOLVER,
        "geetest_validate" to Why.OWN_SOLVER,
        "geetest_seccode" to Why.OWN_SOLVER,
        "frc-captcha-solution" to Why.OWN_SOLVER,
        "mcaptcha__token" to Why.OWN_SOLVER,
        "sucuri_cloudproxy_uuid_" to Why.OWN_SOLVER,
        "captcha-delivery.com/captcha/check" to Why.OWN_SOLVER,
        // Services that pass them for money, and the known program that does it on a computer.
        "flaresolverr" to Why.OWN_SOLVER,
        "capsolver.com" to Why.OWN_SOLVER,
        "2captcha.com" to Why.OWN_SOLVER,
        "anti-captcha.com" to Why.OWN_SOLVER,
        "capmonster" to Why.OWN_SOLVER,
        "deathbycaptcha" to Why.OWN_SOLVER,
        "rucaptcha" to Why.OWN_SOLVER,
        "solvecaptcha" to Why.OWN_SOLVER,
        "yescaptcha" to Why.OWN_SOLVER,
        "nopecha" to Why.OWN_SOLVER,
        "byparr" to Why.OWN_SOLVER,
        "org/chromium/net/" to Why.OWN_NETWORK,
        "dalvik/system/dexclassloader" to Why.OWN_LOADER,
        "dalvik/system/inmemorydexclassloader" to Why.OWN_LOADER,
        "dalvik/system/pathclassloader" to Why.OWN_LOADER,
    )

    /**
     * A proof of work of a site's own has no name to look for. What finds one makes hashes and counts the zeros they begin
     * with, for a «challenge» or a «nonce»; in the published extensions nothing else does all three.
     */
    private val work = listOf(listOf("numberofleadingzeros"), listOf("sha-256"), listOf("challenge", "nonce"))

    /**
     * What else sites' checks are known by. An extension may name one to tell its reader about it. One that also makes a
     * web page of its own would let the check run there unseen, which only a phone could do (PhoneHost, Pages).
     */
    private val checks = listOf(
        "challenges.cloudflare.com", "_cf_chl_opt", "captcha", "aws-waf", "anubis", ".within.website",
        "__guard_trust", "wsidchk", "wssplashchk", "one moment, please",
    )

    /** [against]: the first reason in the order above, with the text that gave it away. [reaches]: see [Reach]. [bytes]: of its classes. */
    class Look(val against: Pair<Why, String>?, val reaches: Boolean, val bytes: Long)

    fun reasonAgainst(file: File): Pair<Why, String>? = look(file).against

    fun look(file: File): Look = look(Archive(file.readBytes()))

    fun look(files: Archive): Look {
        val hit = HashSet<Int>()
        val worked = BooleanArray(work.size)
        var reaches = false
        var size = 0L
        for (name in files.names) {
            if (!looked(name)) continue
            val code = isCode(name)
            val bytes = files[name]!!
            reaches = reaches || Reach.of(name, bytes)
            if (code) size += bytes.size
            val text = small(bytes)
            marks.forEachIndexed { i, (mark, _) -> if (i !in hit && mark in text) hit += i }
            if (code) work.forEachIndexed { i, any -> if (!worked[i]) worked[i] = any.any { it in text } }
        }
        val first = hit.minOrNull()?.let { marks[it].second to marks[it].first }
        return Look(if (worked.all { it } && first?.first != Why.OWN_SOLVER) Why.OWN_SOLVER to "a proof of work of its own" else first, reaches, size)
    }

    /** The first of the checks an extension names, if it names any. */
    fun check(files: Archive): String? = files.names.asSequence().filter(::looked).map { small(files[it]!!) }.firstNotNullOfOrNull { t -> checks.firstOrNull { it in t } }

    private fun isCode(name: String) = name.endsWith(".class") || name.endsWith(".dex")
    // (Code is looked at wherever it lies: a package may be called «res».)
    private fun looked(name: String) = isCode(name) || !name.endsWith("/") && !name.startsWith("res/") && !name.startsWith("META-INF/") && name != "resources.arsc"
    // (The archive gives an array of its own each time: small letters are written into it.)
    private fun small(b: ByteArray): String { for (i in b.indices) if (b[i] in 65..90) b[i] = (b[i] + 32).toByte(); return String(b, Charsets.ISO_8859_1) }
}
