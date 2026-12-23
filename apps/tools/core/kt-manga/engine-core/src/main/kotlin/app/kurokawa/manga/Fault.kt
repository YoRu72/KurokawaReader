package app.kurokawa.manga

import app.kurokawa.manga.net.Checks

/** What went wrong, in the page's own words (src/manga/engine.ts, EngineErrorKind). */
enum class FaultKind(val wire: String, val status: Int) {
    NEEDS_PAGE("needs-page", 428),
    UNTRUSTED("untrusted", 422),
    UNSUPPORTED("unsupported", 501),
    OWN_SOLVER("own-solver", 501),
    NETWORK("network", 502),
    LIMITED("limited", 429),
    LOCKED("locked", 423),
    GONE("gone", 410),
    SOURCE_ERROR("source-error", 502),
    CRASHED("crashed", 500),
    NO_ENGINE("no-engine", 403),
}

/** What is wrong with a repository, in the page's own words (RepoFault). */
enum class RepoFault(val wire: String) {
    NOT_A_REPO("not-a-repo"),
    NO_ANSWER("no-answer"),
    UNSIGNED("unsigned"),
    KEY_CHANGED("key-changed");

    companion object {
        fun of(f: Fault): RepoFault = f.repo ?: when (f.kind) {
            FaultKind.UNTRUSTED -> KEY_CHANGED
            FaultKind.GONE, FaultKind.SOURCE_ERROR -> NOT_A_REPO
            else -> NO_ANSWER
        }
    }
}

class Fault(
    val kind: FaultKind,
    message: String,
    val url: String? = null,
    val ua: String? = null,
    val retryAfter: Int? = null,
    cause: Throwable? = null,
    val repo: RepoFault? = null,
    /** `package`: the extension's file, its list, its start; `site`: what the source and its site did afterwards. */
    val about: String? = null,
    /** What was asked: `list`, `work`, `pages` or `picture`. */
    val ask: String? = null,
    /** The check that stands before the page (needs-page). */
    val check: Checks.Verdict? = null,
    /** `refused` or `country`: the site itself said no, and there is nothing to pass. */
    val why: String? = null,
) : Exception(message, cause) {
    internal fun about(about: String, ask: String?) = Fault(kind, message.orEmpty(), url, ua, retryAfter, this, repo, about, ask, check, why)
}
