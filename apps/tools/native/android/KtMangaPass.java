package app.kurokawa.tools;

import java.util.Locale;

/**
 * Whether a site has let its reader through, from what the browser itself says about the pages it loads
 * (KtMangaPageActivity). Pure, tests/native/mangapass.sh; the computer's twin is in desktop-tauri mangarun.rs.
 *
 * `sure` and `passes` are the engine's word on the check that stands there. Sure: it was sent as a refusal, so a page of
 * the site that loads as it should is the site's own. Otherwise it looks like any page from outside: it is over when a new
 * cookie is there whose name begins like one of `passes`, or when the site, asked once more by the engine, answers.
 */
final class KtMangaPass {
    static final int NO = 0, YES = 1, ASK = 2;
    /** So often the engine asks a site again for one window. */
    private static final int ASKS = 3;
    private static final int NONE = -1;
    private final String host, had; private final boolean waits, sure; private final String[] passes;
    private int status = 0, next = NONE, pages = 0, asked = 0; private boolean whole = false; private String at = "";

    /** `cookies`: what the site has been given here before («a=1; b=2»), or null. */
    KtMangaPass(String url, boolean waits, boolean sure, String[] passes, String cookies) { host = hostOf(url); this.waits = waits; this.sure = sure; this.passes = passes; had = pass(cookies); }

    static String hostOf(String url) { try { String h = new java.net.URI(url.replaceAll("[\\s|{}^`\\\\\"<>]", "_")).getHost(); return h == null ? "" : h.toLowerCase(Locale.ROOT).replaceFirst("^www\\.", ""); } catch (Exception e) { return ""; } }
    /** The cookies by which the site knows a reader who has passed its check. */
    String pass(String cookies) {
        StringBuilder b = new StringBuilder(); if (cookies == null) return "";
        for (String c : cookies.split(";")) { String t = c.trim(), name = t.toLowerCase(Locale.ROOT); int eq = t.indexOf('='); if (eq < 1 || eq == t.length() - 1) continue; for (String p : passes) if (!p.isEmpty() && name.substring(0, eq).startsWith(p)) { b.append(t).append(';'); break; } }
        return b.toString();
    }
    static boolean letIn(int status) { return status >= 200 && status < 300 || status == 404; }

    /** A page of the window begins to load. The browser tells of refusals only, and tells of one BEFORE it says that the page
     *  begins (a page begins when its first bytes are shown; older ones say it the other way round): what was said since the
     *  last page is about this one. Where nothing was said, it is an answer like any. */
    void begins(String url) { at = hostOf(url); status = next == NONE ? 200 : next; next = NONE; whole = false; pages++; }
    /** The page that comes, or that has just begun, was answered with a refusal. */
    void refused(int code) { status = next = code; }
    /** It did not come at all. */
    void failed() { status = next = 0; }
    /** The page is there: YES, the window has done what it was opened for; ASK, only the site itself can tell (which the
     *  engine asks at most three times, and never after the first page: that is the check itself). */
    int loaded(String cookies) {
        whole = true; next = NONE; if (!waits || !through()) return NO;
        if (sure || fresh(cookies)) return YES;
        return pages > 1 && asked++ < ASKS ? ASK : NO;
    }

    private boolean through() { return whole && letIn(status) && !host.isEmpty() && host.equals(at); }
    private boolean fresh(String cookies) { String p = pass(cookies); return !p.isEmpty() && !p.equals(had); }
    /** For when the reader closes it: whether they are through; ASK where only the site can tell. */
    int passed(String cookies) { return fresh(cookies) || through() && (!waits || sure) ? YES : waits && through() ? ASK : NO; }
}
