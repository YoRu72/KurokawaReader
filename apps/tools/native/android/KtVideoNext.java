package app.kurokawa.tools;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * What happens next when a video download fails, and the sites that asked to slow down: the rows and rules of
 * core/kt-core/src/videonext.rs, which the computer uses (tests/videonext.cjs compares the rows, both sides read
 * videonext-cases.txt). No Android class: tests/native/video.sh runs it on a computer.
 */
final class KtVideoNext {
    private KtVideoNext() {}
    /** The kinds, in the order they are looked for: the first row with one of its words in the message wins. */
    static final String[][] TABLE = {
        { "person", "not a bot|not a robot|captcha|unusual traffic|automated queries|automated requests|anti-bot challenge|reached or login required" },
        { "person", "confirm your age|age-restrict|age restrict|inappropriate for some users|age verification|age-gate" },
        { "person", "private video|video is private|account is private|private account|private profile|protected tweet|protected post|protected account" },
        { "person", "members-only|members only|join this channel|this channel's members|premium members|paid subscription|requires a subscription" },
        { "person", "available in your country|available in your region|available from your location|geo-restrict|geo restrict|blocked in your|unavailable in your location" },
        { "disk", "no space left|enospc|errno 28|not enough space|not enough disk space|disk full|os error 112|winerror 112" },
        { "name", "name too long|errno 36|enametoolong|filename or extension is too long|winerror 206|path too long" },
        { "limited", "http error 429|too many requests|rate-limit|rate limit|try again later" },
        { "person", "sign in|log in to|login required|logged in|logged-in|use --cookies|requires authentication|requires login" },
        { "never", "drm protect|drm-protect|is drm|use drm|uses drm|drm protection" },
        { "engine", "kt-video:nostart|zipimport|no module named|can't open file|syntaxerror|importerror|cannot execute|exec format error|not a valid win32|os error 193|os error 225|os error 216" },
        { "after", "postprocessing:|preprocessing:|conversion failed|ffmpeg|ffprobe|merging of multiple|thumbnail embedding" },
        { "changed", "no such option|unable to extract|failed to extract|failed to parse|nsig extraction failed|player response|please report this issue|update yt-dlp|yt-dlp -u|signature solving failed|n challenge solving failed|unable to download api page" },
        { "expired", "http error 403|http error 410|url has expired|link has expired|url expired|needs to be reloaded" },
        { "changed", "requested format is not available|only images are available" },
        { "net", "network is unreachable|name resolution|getaddrinfo|no address associated|name or service not known|connection reset|connection refused|connection aborted|caused connection abort|remote end closed|no route to host|timed out|unexpected_eof|eof occurred" },
        { "busy", "http error 5|incomplete|did not get any data blocks|being used by another process|unable to rename file" },
        { "never", "unsupported url|no video formats found|is not a valid url|video unavailable|video is unavailable|has been removed|no longer available|does not exist|http error 404|account has been terminated|content isn't available|will begin in|premieres in" },
    };
    /** The kind of a failure, «other» when no row knows it. */
    static String kind(String err) {
        String e = err == null ? "" : err.toLowerCase(Locale.ROOT).replace('\u2019', '\'');
        for (String[] r : TABLE) for (String w : r[1].split("\\|")) if (e.contains(w)) return r[0];
        return "other";
    }

    /** What was tried already for one download (kept with it, forgotten when the person asks again). */
    static final class Tried {
        /** This run read the page saved a moment ago instead of asking the site. */
        boolean saved, read, update, back, slower, plain, shorter;
        int net, limited;
        /** A newer yt-dlp can be fetched; there is one that worked to go back to. */
        boolean canUpdate = true, canBack;
        /** The words kept in a download's meta («read update net=2»), and back. */
        static Tried of(String s) {
            Tried t = new Tried();
            for (String w : (s == null ? "" : s).trim().split("\\s+")) {
                if (w.equals("saved")) t.saved = true; else if (w.equals("read")) t.read = true; else if (w.equals("update")) t.update = true; else if (w.equals("back")) t.back = true; else if (w.equals("slower")) t.slower = true; else if (w.equals("plain")) t.plain = true; else if (w.equals("short")) t.shorter = true;
                else if (w.startsWith("net=")) t.net = num(w); else if (w.startsWith("limited=")) t.limited = num(w);
            }
            return t;
        }
        private static int num(String w) { try { return Integer.parseInt(w.substring(w.indexOf('=') + 1)); } catch (NumberFormatException e) { return 0; } }
        String text() { return ((read ? "read " : "") + (update ? "update " : "") + (back ? "back " : "") + (slower ? "slower " : "") + (plain ? "plain " : "") + (shorter ? "short " : "") + (net > 0 ? "net=" + net + " " : "") + (limited > 0 ? "limited=" + limited + " " : "")).trim(); }
    }
    static final int NET_TRIES = 6, LIMIT_TRIES = 5;

    /** The next step: read, update, back, slower, plain, short, wait, pause, disk or stop (videonext.rs next). */
    static String next(String kind, Tried t) {
        switch (kind) {
            case "person": case "never": return "stop";
            case "disk": return "disk";
            case "name": return t.shorter ? "stop" : "short";
            case "limited": return t.limited >= LIMIT_TRIES ? "stop" : "pause";
            case "net": return t.net >= NET_TRIES ? "stop" : "wait";
            case "after": return t.plain ? "stop" : "plain";
            case "engine": return t.canBack && !t.back ? "back" : t.canUpdate && !t.update ? "update" : "stop";
            default:
        }
        if (t.saved || kind.equals("expired") && !t.read) return "read";
        if ((kind.equals("expired") || kind.equals("changed")) && t.canUpdate && !t.update) return "update";
        if (kind.equals("changed") && t.canBack && !t.back) return "back";
        if (kind.equals("busy") && !t.slower) return "slower";
        return "stop";
    }
    /** How long to wait before a cut connection is tried again, by how often it was: 3 s … 5 min. */
    static long netWaitMs(int n) { long[] m = { 3_000, 10_000, 30_000, 60_000, 120_000, 300_000 }; return m[Math.min(Math.max(n, 0), 5)]; }
    /** What each step adds to yt-dlp's list, after the page's own (yt-dlp takes the last of two). */
    static String[] stepArgs(String step, String err) {
        String e = err == null ? "" : err.toLowerCase(Locale.ROOT);
        if (step.equals("slower")) return new String[] { "--retry-sleep", "exp=1:30", "--sleep-requests", "1" };
        if (step.equals("short")) return new String[] { "--trim-filenames", "60" };
        if (!step.equals("plain")) return new String[0];
        String more = e.contains("ffmpeg is not installed") || e.contains("ffmpeg not found") ? " -f b/bv*+ba" : e.contains("conversion failed") || e.contains("merg") || e.contains("audio") ? " --merge-output-format mkv --audio-format best" : "";
        return ("--no-embed-metadata --no-embed-thumbnail --no-embed-subs --no-embed-chapters --no-split-chapters --no-sponsorblock" + more).split(" ");
    }

    /** The site a link belongs to, for the pause (videonext.rs site_of). */
    static String siteOf(String url) {
        String rest = url == null ? "" : url; int i = rest.indexOf("://"); if (i >= 0) rest = rest.substring(i + 3);
        String host = rest.split("[/?#]", 2)[0]; host = host.substring(host.lastIndexOf('@') + 1).split(":", 2)[0].toLowerCase(Locale.ROOT);
        String[] l = host.replaceAll("^\\.+", "").split("\\.+"); int n = l.length;
        if (n < 2 || host.matches("[\\d.]+")) return host;
        boolean two = l[n - 1].length() == 2 && l[n - 2].matches("co|com|net|org|ac|gov|edu|ne|or|go");
        StringBuilder s = new StringBuilder(); for (int k = Math.max(0, n - (two ? 3 : 2)); k < n; k++) s.append(s.length() > 0 ? "." : "").append(l[k]);
        String v = s.toString();
        return v.equals("youtu.be") || v.equals("youtube-nocookie.com") || v.equals("googlevideo.com") ? "youtube.com" : v.equals("x.com") ? "twitter.com" : v;
    }

    /** The sites that asked to slow down: none of a paused site's downloads starts before its time; then one alone; once
     *  that one gets through, the rest (videonext.rs Gate). */
    static final class Gate {
        private static final class Pause { long since, until, cleared; int level; String trial; }
        private final Map<String, Pause> sites = new HashMap<>();
        static final long FORGET_MS = 60 * 60_000L;
        static long waitMs(int level, boolean hour) { int[] m = hour ? new int[] { 15, 30, 60 } : new int[] { 2, 5, 15, 30, 60 }; return m[Math.min(Math.max(level, 1) - 1, m.length - 1)] * 60_000L; }
        synchronized long limited(String site, String id, long started, long now, String err) {
            Pause p = sites.get(site); if (p == null) sites.put(site, p = new Pause());
            if (now < p.until && started <= p.since) return p.until;
            if (p.cleared > 0 && now - p.cleared > FORGET_MS) p.level = 0;
            if (id.equals(p.trial)) p.trial = null;
            p.level++; p.since = now; p.cleared = 0; p.until = now + waitMs(p.level, err != null && err.toLowerCase(Locale.ROOT).contains("hour"));
            return p.until;
        }
        /** Whether `id` may start now: -1 yes; else not before then (0: another is being tried first). */
        synchronized long ask(String site, String id, long now) {
            Pause p = sites.get(site); if (p == null || p.cleared > 0) return -1;
            if (now < p.until) return p.until;
            if (p.trial != null && !p.trial.equals(id)) return 0;
            p.trial = id; return -1;
        }
        /** `id` got something from the site: whether that opened it for the others. */
        synchronized boolean through(String site, String id, long now) { Pause p = sites.get(site); if (p == null || p.cleared > 0 || !id.equals(p.trial)) return false; p.trial = null; p.until = 0; p.cleared = Math.max(1, now); return true; }
        /** `id` ended without getting through: the next may be the one tried. */
        synchronized void ended(String id) { for (Pause p : sites.values()) if (id.equals(p.trial)) p.trial = null; }
        /** The person asked for this site's download now: tried at once, alone. */
        synchronized void now(String site) { Pause p = sites.get(site); if (p != null) p.until = 0; }
    }

    static boolean joins(List<String> args) { int i = args.indexOf("-f"); return i >= 0 && i + 1 < args.size() && args.get(i + 1).contains("+"); }
}
