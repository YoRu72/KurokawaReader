package app.kurokawa.tools;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The app's browser's plain rules (no Android). What a page may do to the window — open another, leave for another
 * site, start another app —: decide(), the same table as the computer's popguard.rs (tests/data/navguard.tsv, run by
 * tests/browseguard.cjs). And what is typed in its address bar becomes. The same rule as the page's
 * (src/browser.ts addressOf) and the computer's bar (browser.rs INIT_JS addr); tests/browsewalk.cjs runs all three on
 * one table (this one with javac). An address with its scheme as it is; a local name or number (localhost,
 * 192.168.1.5:8080) on plain http, as local servers are; a name with a dot in any script, a port allowed
 * (example.org:8443, a non-Latin name) on https; anything else — words, a space — a web search on `search`.
 */
final class KtWebRules {
    private KtWebRules() {}

    private static final Pattern SCHEME = Pattern.compile("(?i)^(https?|magnet):.*", Pattern.DOTALL);
    private static final Pattern LOCAL = Pattern.compile("(?i)^(localhost|\\d{1,3}(\\.\\d{1,3}){3}|\\[[0-9a-f:.]+\\])(:\\d{1,5})?$");
    private static final Pattern NAME = Pattern.compile("^(?:[\\p{L}\\p{N}-]+\\.)+([\\p{L}\\p{N}-]{2,})(?::\\d{1,5})?$");
    private static final Pattern LETTER = Pattern.compile("\\p{L}");

    /** The address for `text`, or "" for nothing typed. */
    static String addressOf(String text, String search) {
        String t = text == null ? "" : text.trim(); if (t.isEmpty()) return "";
        if (SCHEME.matcher(t).matches()) return t;
        if (!t.matches("(?s).*\\s.*")) {
            String host = t.split("[/?#]", 2)[0];
            if (LOCAL.matcher(host).matches()) return "http://" + t;
            Matcher m = NAME.matcher(host); if (m.matches() && LETTER.matcher(m.group(1)).find()) return "https://" + t;
        }
        try { return search + java.net.URLEncoder.encode(t, "UTF-8").replace("+", "%20"); } catch (Exception e) { return search; }
    }

    /* ---------- which site an address belongs to ---------- */

    /** Second-level names under a country's («co.uk», «com.sa») and hosts whose every name is someone else's site. */
    private static final Pattern SECOND = Pattern.compile("^(co|com|net|org|gov|edu|ac|or|ne|go|gob|nom|web|ltd|sch|id)$");
    private static final String[] SHARED = { "github.io", "gitlab.io", "pages.dev", "workers.dev", "vercel.app", "netlify.app", "web.app", "firebaseapp.com", "blogspot.com", "herokuapp.com", "onrender.com", "wordpress.com", "tumblr.com", "itch.io", "neocities.org", "surge.sh", "r2.dev", "b-cdn.net", "cloudfront.net" };

    /** The host's site: its registrable name (www.a.example → a.example, a.b.co.uk → b.co.uk); an address of numbers as it is. */
    static String siteOf(String host) {
        String h = host == null ? "" : host.trim().toLowerCase(java.util.Locale.ROOT); while (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.isEmpty() || h.startsWith("[") || h.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return h;
        String[] p = h.split("\\."); int keep = 2;
        if (p.length > 2 && p[p.length - 1].length() == 2 && SECOND.matcher(p[p.length - 2]).matches()) keep = 3;
        for (String s : SHARED) if (h.endsWith("." + s)) { keep = 3; break; }
        if (p.length <= keep) return h;
        StringBuilder b = new StringBuilder(); for (int i = p.length - keep; i < p.length; i++) { if (b.length() > 0) b.append('.'); b.append(p[i]); } return b.toString();
    }
    private static final Pattern HTTP = Pattern.compile("(?i)^https?://(?:[^/?#@]*@)?(\\[[^\\]]*\\]|[^/?#:]*)");
    /** The host of an http(s) address, "" for any other. */
    static String hostOf(String url) { Matcher m = HTTP.matcher(url == null ? "" : url); return m.find() ? m.group(1).toLowerCase(java.util.Locale.ROOT) : ""; }
    /** The site of an http(s) address, "" for any other. */
    static String siteOfUrl(String url) { return siteOf(hostOf(url)); }

    /* ---------- what a page may do ---------- */

    /** Hosts that serve ads, trackers or pop-under scripts — the usual on download and streaming sites (popguard.rs AD_HOSTS: the same names). */
    static final String AD_HOSTS = "doubleclick.net googlesyndication.com googleadservices.com adservice.google.com google-analytics.com googletagmanager.com googletagservices.com adnxs.com adsrvr.org advertising.com criteo.com criteo.net taboola.com outbrain.com popads.net popcash.net propellerads.com propellerclick.com adsterra.com hilltopads.net hilltopads.com exoclick.com exosrv.com juicyads.com trafficjunky.net trafficjunky.com adcash.com clickadu.com onclickads.net onclicka.com pushwoosh.com mgid.com revcontent.com zedo.com yieldmanager.com bidvertiser.com adroll.com scorecardresearch.com quantserve.com moatads.com hotjar.com mouseflow.com mc.yandex.ru amazon-adsystem.com media.net adform.net rubiconproject.com pubmatic.com openx.net smartadserver.com casalemedia.com 33across.com bttrack.com realsrv.com tsyndicate.com a-ads.com coinzilla.com coinzilla.io cointraffic.io ad-maven.com admaven.com clkmon.com monetag.com richads.com galaksion.com evadav.com pushground.com datadoghq.com sentry.io bugsnag.com";
    private static final java.util.Set<String> ADS = new java.util.HashSet<>(java.util.Arrays.asList(AD_HOSTS.split(" ")));
    static boolean adHost(String host) {
        String h = host == null ? "" : host.toLowerCase(java.util.Locale.ROOT);
        for (;;) { if (ADS.contains(h)) return true; int i = h.indexOf('.'); if (i < 0) return false; h = h.substring(i + 1); }
    }
    private static final Pattern FILE = Pattern.compile("(?i)^https?://[^?#]*\\.(zip|7z|rar|tar|gz|xz|apk|xapk|apkm|exe|msi|dmg|iso|pdf|epub|cbz|cbr|mp4|mkv|webm|avi|mov|m4v|mp3|m4a|flac|ogg|opus|wav|ass|srt|vtt|torrent)([?#].*)?$");
    private static final Pattern SEARCH = Pattern.compile("^(duckduckgo\\.com|bing\\.com|google\\.[a-z.]{2,6})$");

    /**
     * What becomes of a page's try to open a window («open»), go to another address («leave»), a server's redirect on
     * the way («hop») or another app's link («app»): "go", "tab" (a new tab), "ask" (the box) or "drop" (nothing, only
     * counted). The same site is never stopped; a choice kept for the place it goes to comes first, then the ad list,
     * then the user's own tap on a link they could see, then the choice kept for the page it comes from.
     */
    static String decide(String kind, String from, String to, boolean tapped, boolean link, boolean visited, boolean refused, String ruleTo, String ruleFrom, boolean list) {
        String a = siteOfUrl(from), b = siteOfUrl(to); boolean open = "open".equals(kind), app = "app".equals(kind);
        if (!app && !b.isEmpty() && b.equals(a)) return open ? (tapped || "allow".equals(ruleFrom) ? "tab" : "drop") : "go";
        if (a.isEmpty() && !open && !app) return "go";
        if (!b.isEmpty()) {
            if ("block".equals(ruleTo)) return "drop";
            if ("allow".equals(ruleTo)) return open ? "tab" : "go";
            if (list && adHost(hostOf(to))) return "drop";
        }
        if (link && "leave".equals(kind)) return "go";
        if ("block".equals(ruleFrom)) return "drop";
        if ("allow".equals(ruleFrom) && !app) return open ? "tab" : "go";
        if ("hop".equals(kind) && (SEARCH.matcher(a).matches() || FILE.matcher(to).matches())) return "go";
        if (visited && !open && !app) return "go";
        if (!tapped && (open || app || refused)) return "drop";
        return "ask";
    }
}
