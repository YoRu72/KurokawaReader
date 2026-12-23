package app.kurokawa.manga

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

class Fault(
    val kind: FaultKind,
    message: String,
    val url: String? = null,
    val ua: String? = null,
    val retryAfter: Int? = null,
    cause: Throwable? = null,
) : Exception(message, cause)
