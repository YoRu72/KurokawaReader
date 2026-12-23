package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;

/**
 * Getting around in the app's browser, without Android: what a page is called and what is said under it, what fits the
 * words typed in the address field, one step of Back, the pages of a tab that Back passes over, when the bars slide
 * away, when a pull down reloads. The computer's browsenav.rs answers the first two the same (tests/data/navsuggest.tsv,
 * run on both by tests/browsernav.cjs and the crate's own test).
 */
final class KtBrowserNav {
    private KtBrowserNav() {}
    /** The start page's own address: a blank page, over which the app draws it. */
    static final String START = "about:blank";
    static boolean start(String url) { return url == null || url.isEmpty() || url.startsWith(START); }

    /* ---------- names ---------- */
    /** An address as it is read: no scheme, no «www.», no last «/». */
    static String bare(String url) {
        String u = url == null ? "" : url.trim().replaceFirst("(?i)^https?://", "").replaceFirst("(?i)^www\\.", "");
        return u.endsWith("/") && u.indexOf('/') == u.length() - 1 ? u.substring(0, u.length() - 1) : u;
    }
    static String host(String url) { String b = bare(url); int i = 0; while (i < b.length() && "/?#".indexOf(b.charAt(i)) < 0) i++; return b.substring(0, i).toLowerCase(Locale.ROOT); }
    /** A page's name: its title; without one — or where the title is only the address — its site. */
    static String name(String title, String url) { String t = title == null ? "" : title.trim(); return t.isEmpty() || bare(t).equalsIgnoreCase(bare(url)) ? host(url) : t; }
    /** What is said under the name: the site, or where on the site when the name is the site already; never the same twice. */
    static String under(String title, String url) { String h = host(url); if (!name(title, url).equalsIgnoreCase(h)) return h; String b = bare(url); return b.length() > h.length() ? b.substring(h.length()) : ""; }

    /* ---------- what fits the words typed ---------- */
    static final class Page {
        /** tab, mark, seen; the tab's id. */
        final String kind, id, url, title; final int n; int fit;
        Page(String kind, String id, String url, String title, int n) { this.kind = kind; this.id = id; this.url = url; this.title = title == null ? "" : title; this.n = n; }
    }
    /** How well a page fits: 3 its site starts so, 2 a word of its title does, 1 the words are in it somewhere, 0 not at all. */
    static int fit(String q, String url, String title) {
        String b = bare(url).toLowerCase(Locale.ROOT), t = title.toLowerCase(Locale.ROOT), h = host(url); String[] ws = q.split("\\s+"); for (String w : ws) if (!b.contains(w) && !t.contains(w)) return 0;
        if (ws.length == 1) { if (b.startsWith(q)) return 3; for (int i = h.indexOf('.'); i >= 0; i = h.indexOf('.', i + 1)) if (h.startsWith(q, i + 1) && h.indexOf('.', i + 1) > 0) return 3; }
        for (int i = t.indexOf(ws[0]); i >= 0; i = t.indexOf(ws[0], i + 1)) if (i == 0 || !Character.isLetterOrDigit(t.charAt(i - 1))) return 2;
        return 1;
    }
    /** Open tabs, then bookmarks, then what was opened before (each: the better fit, then the more used, then the newer), an address once. */
    static List<Page> suggest(String typed, List<Page> all, int max) {
        String q = bare(typed).toLowerCase(Locale.ROOT); List<Page> out = new ArrayList<>(); if (q.isEmpty()) return out; HashSet<String> seen = new HashSet<>();
        for (String kind : new String[] { "tab", "mark", "seen" }) {
            List<Page> l = new ArrayList<>(); for (Page p : all) if (p.kind.equals(kind) && (p.fit = fit(q, p.url, p.title)) > 0) l.add(p);
            java.util.Collections.sort(l, (a, b) -> a.fit != b.fit ? b.fit - a.fit : b.n - a.n); int left = kind.equals("tab") ? 2 : kind.equals("mark") ? 3 : max;
            // (Pages of one site with one name cannot be told apart in a list: the most used stands for them.)
            for (Page p : l) { String named = p.title.isEmpty() ? null : host(p.url) + "\n" + p.title; if (left > 0 && out.size() < max && !seen.contains(named) && seen.add(bare(p.url).toLowerCase(Locale.ROOT))) { out.add(p); left--; if (named != null) seen.add(named); } }
        }
        return out;
    }

    /* ---------- Back ---------- */
    /** One step back, in the order of the app's own rule (src/ui/backstack.ts): what is open over the page — a video's full
     *  screen, a list or the tabs, the address being typed, the box that asks —, the search in the page, the page's history,
     *  the page that opened this tab, and out, the tabs kept. */
    static String back(boolean video, boolean panel, boolean typing, boolean ask, boolean find, boolean page, boolean opener) {
        return video ? "video" : panel ? "panel" : typing ? "typing" : ask ? "ask" : find ? "find" : page ? "page" : opener ? "opener" : "leave";
    }
    /** A tab's pages as the web view keeps them, each with whether Back passes over it: one that went on to another by
     *  itself, without a touch — a redirect, an address pushed to keep the user there —, is no place to come back to. */
    static final class Steps {
        private final List<String> urls = new ArrayList<>(); private final List<Boolean> pass = new ArrayList<>(); private int at = -1; private boolean touched;
        /** The user did something on the page, or the app sent it on. */
        void touch() { touched = true; }
        /** The web view's list, after a page came. */
        void now(List<String> l, int index) {
            int n = l.size(), had = at; if (index < 0 || index >= n) return;
            // (The list is full: its oldest page fell off when this one came.)
            // (Its own address changed where it stands: still the page the user touched.)
            boolean stays = had == index && n == urls.size() && KtWebRules.hostOf(l.get(index)).equals(KtWebRules.hostOf(urls.get(index)));
            boolean slid = had == index && n == urls.size() && n >= 50 && index == n - 1 && !l.get(index).equals(urls.get(index)) && l.get(index - 1).equals(urls.get(index));
            if (slid) { pass.set(index, !touched); pass.remove(0); pass.add(false); }
            else if (index == had + 1 && had >= 0 && n == index + 1 && !(urls.size() > index && urls.get(index).equals(l.get(index)))) { pass.set(had, !touched); while (pass.size() > index) pass.remove(pass.size() - 1); pass.add(false); }
            while (pass.size() > n) pass.remove(pass.size() - 1); while (pass.size() < n) pass.add(false);
            urls.clear(); urls.addAll(l); at = index; if (!stays || slid) touched = false;
        }
        int at() { return at; }
        /** The page Back goes to; -1: none left. */
        int back() { for (int i = at - 1; i >= 0; i--) if (!pass.get(i)) return i; return -1; }
        /** The page Forward goes to: past those passed over, the last one all the same. */
        int forward() { for (int i = at + 1; i < urls.size(); i++) if (!pass.get(i)) return i; return at >= 0 && at < urls.size() - 1 ? urls.size() - 1 : -1; }
        /** The pages behind (nearest first) or ahead, those passed over left out: their places in the web view's list. */
        List<Integer> places(boolean back) { List<Integer> o = new ArrayList<>(); if (back) { for (int i = at - 1; i >= 0; i--) if (!pass.get(i)) o.add(i); } else for (int i = at + 1; i < urls.size(); i++) if (!pass.get(i) || i == urls.size() - 1) o.add(i); return o; }
    }

    /* ---------- the bars ---------- */
    /** The bars slide away going down a page and are back at once going up; at the top, and on a page hardly taller than the screen, they stay. */
    static final class Bars {
        boolean away; private int run;
        /** The page moved from `was` to `y`, `range` its farthest: whether the bars change. `step`: the least way down that counts. */
        boolean moved(int y, int was, int range, int step) {
            int d = y - was; if (d == 0) return false; run = (d > 0) == (run > 0) ? run + d : d; boolean to = away;
            if (y <= step / 4 || range < step * 6) to = false; else if (run > step) to = true; else if (run < -step / 4) to = false;
            if (to == away) return false; away = to; run = 0; return true;
        }
        void back() { away = false; run = 0; }
    }

    /* ---------- pulled down to reload ---------- */
    /** Begun only at the page's very top, with one finger, once the web view itself says nothing in the page takes the
     *  movement (over: a scroller inside the page, a map, a drawing keep theirs). */
    static final class Pull {
        private boolean top, on; private float from, last; final float need; Pull(float need) { this.need = need; }
        void down(float y, boolean atTop) { top = atTop; on = false; last = y; }
        void over() { if (top && !on) { on = true; from = last; } }
        /** How far it is drawn (0: no pull under way); it gives less the farther it goes. */
        float move(float y, boolean atTop) { last = y; if (!atTop) { on = false; top = false; } if (!on) return 0; float d = y - from; return d <= 0 ? 0 : Math.min(need * 1.6f, d * .5f); }
        boolean ready(float drawn) { return on && drawn >= need; }
        /** The finger lifted: whether the page is loaded again. */
        boolean up(float drawn) { boolean r = ready(drawn); cancel(); return r; }
        void cancel() { on = false; top = false; }
    }
}
