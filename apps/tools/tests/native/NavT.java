package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** tests/browsernav.cjs's driver for KtBrowserNav and KtBrowserBook: argument 1 navsuggest.tsv, 2 navbook.json; «ok» or «FAIL» a line on stdout. */
public class NavT {
    static java.io.PrintStream out; static void ok(String what, boolean b, Object got) { out.println((b ? "ok   " : "FAIL ") + what + (b ? "" : "  " + got)); }
    static List<String> l(String... s) { return new ArrayList<>(Arrays.asList(s)); }
    static List<KtBrowserNav.Page> hits(List<KtBrowserNav.Page> all, String q) { return KtBrowserNav.suggest(q, all, 6); }

    public static void main(String[] a) throws Exception {
        out = new java.io.PrintStream(System.out, true, "UTF-8");
        List<KtBrowserNav.Page> all = new ArrayList<>(); int n = 0;
        for (String line : new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(a[0])), "UTF-8").split("\n")) {
            if (line.startsWith("#") || line.isEmpty()) continue; String[] c = line.split("\t", -1); n++;
            if (c[0].equals("P")) all.add(new KtBrowserNav.Page(c[1], "", c[3], c[4], Integer.parseInt(c[2])));
            else if (c[0].equals("Q")) { List<String> got = new ArrayList<>(), want = new ArrayList<>(Arrays.asList(c).subList(2, c.length)); for (KtBrowserNav.Page p : hits(all, c[1])) got.add(p.kind + ":" + p.url); ok("[suggest] «" + c[1] + "»", got.equals(want), got); }
            else if (c[0].equals("N")) ok("[name] " + c[2], KtBrowserNav.name(c[1], c[2]).equals(c[3]) && KtBrowserNav.under(c[1], c[2]).equals(c[4]), KtBrowserNav.name(c[1], c[2]) + " | " + KtBrowserNav.under(c[1], c[2]));
        }
        org.json.JSONArray cases = new org.json.JSONArray(new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(a[1])), "UTF-8"));
        for (int i = 0; i < cases.length(); i++) {
            org.json.JSONObject c = cases.getJSONObject(i), b = new org.json.JSONObject(), want = c.getJSONObject("want"); org.json.JSONArray ops = c.getJSONArray("ops"); for (int k = 0; k < ops.length(); k++) KtBrowserBook.apply(b, ops.getJSONObject(k), 1000);
            boolean same = true; for (String k : want.keySet()) { Object x = want.get(k), y = b.opt(k); same &= x instanceof org.json.JSONArray ? ((org.json.JSONArray) x).similar(y) : ((org.json.JSONObject) x).similar(y); } ok("[book] " + c.getString("name"), same, b);
        }
        org.json.JSONObject b = new org.json.JSONObject(); for (int i = 0; i < KtBrowserBook.HISTORY + 5; i++) KtBrowserBook.apply(b, new org.json.JSONObject().put("op", "visited").put("url", "https://a.example/" + i), i); for (int i = 0; i < 30; i++) KtBrowserBook.apply(b, new org.json.JSONObject().put("op", "closed").put("tab", new org.json.JSONObject().put("url", "https://a.example/" + i)), 1);
        ok("[book] the history and the closed tabs have an end", b.getJSONArray("history").length() == KtBrowserBook.HISTORY && b.getJSONArray("closed").length() == 25 && b.getJSONArray("closed").getJSONObject(0).getString("url").endsWith("/29"), b.getJSONArray("closed").length());

        // Back: a page left without a touch is passed over.
        KtBrowserNav.Steps s = new KtBrowserNav.Steps(); s.touch(); s.now(l("a"), 0); s.touch(); s.now(l("a", "hop"), 1); s.now(l("a", "hop", "trap"), 2); s.now(l("a", "hop", "trap", "trap#1"), 3); s.now(l("a", "hop", "trap", "trap#1", "trap#2"), 4);
        ok("[back] redirects and addresses pushed without a touch are passed over", s.back() == 0 && s.places(true).equals(Arrays.asList(0)), s.places(true));
        s.touch(); s.now(l("a", "hop", "trap", "trap#1", "trap#2"), 0); ok("[forward] … and so is the way there; the last page is kept", s.forward() == 4 && s.back() == -1, s.forward());
        s.touch(); s.now(l("a", "b"), 1); s.touch(); s.now(l("a", "b", "c"), 2); ok("[back] the user's own pages one by one", s.back() == 1 && s.places(true).equals(Arrays.asList(1, 0)), s.places(true));
        s.now(l("a", "b", "c?x"), 2); s.touch(); s.now(l("a", "b", "c?x", "d"), 3); ok("[back] an address changed in place is one page", s.back() == 2, s.back());
        KtBrowserNav.Steps w = new KtBrowserNav.Steps(); w.touch(); w.now(l("https://a.example/"), 0); w.touch(); w.now(l("https://a.example/?q=1"), 0); w.now(l("https://a.example/?q=1", "https://b.example/"), 1); ok("[back] a page that changed its own address is still the one touched", w.back() == 0, w.back());
        w.touch(); w.now(l("https://a.example/?q=1", "https://c.example/"), 1); w.now(l("https://a.example/?q=1", "https://c.example/", "https://d.example/"), 2); ok("[back] another site put in its place is not", w.back() == 0, w.back());
        KtBrowserNav.Steps r = new KtBrowserNav.Steps(); r.now(l("a", "b", "c"), 2); ok("[back] a tab brought back knows its pages", r.back() == 1 && r.forward() == -1, r.back());
        KtBrowserNav.Steps f = new KtBrowserNav.Steps(); List<String> full = new ArrayList<>(); for (int i = 0; i < 50; i++) { full.add("p" + i); f.touch(); f.now(new ArrayList<>(full), i); } full.remove(0); full.add("p50"); f.now(new ArrayList<>(full), 49); ok("[back] a full list slides: the page left untouched is passed over", f.back() == 47 && f.at() == 49, f.back());
        ok("[back] one order", KtBrowserNav.back(true, true, true, true, true, true, true).equals("video") && KtBrowserNav.back(false, true, true, true, true, true, true).equals("panel") && KtBrowserNav.back(false, false, true, true, true, true, true).equals("typing") && KtBrowserNav.back(false, false, false, true, true, true, true).equals("ask") && KtBrowserNav.back(false, false, false, false, true, true, true).equals("find") && KtBrowserNav.back(false, false, false, false, false, true, true).equals("page") && KtBrowserNav.back(false, false, false, false, false, false, true).equals("opener") && KtBrowserNav.back(false, false, false, false, false, false, false).equals("leave"), "");

        KtBrowserNav.Bars bars = new KtBrowserNav.Bars(); int y = 0; boolean went = false; for (int i = 0; i < 10; i++) { went |= bars.moved(y + 30, y, 9000, 100); y += 30; } ok("[bars] away going down", went && bars.away, bars.away);
        boolean back = bars.moved(y - 30, y, 9000, 100); ok("[bars] back at once going up", back && !bars.away, bars.away); for (int i = 0; i < 10; i++) { bars.moved(y + 30, y, 400, 100); y += 30; } ok("[bars] a short page keeps them", !bars.away, bars.away);
        bars.moved(900, 0, 9000, 100); boolean top = bars.moved(0, 900, 9000, 100); ok("[bars] the top of the page has them", top && !bars.away, bars.away);

        KtBrowserNav.Pull p = new KtBrowserNav.Pull(64); p.down(100, true); ok("[pull] a page's own scroller keeps its movement", p.move(400, true) == 0 && !p.up(0), ""); p.down(100, true); p.move(110, true); p.over(); float d1 = p.move(200, true), d2 = p.move(260, true); ok("[pull] pulled past the top: loads again", d1 > 0 && !p.ready(d1) && p.up(d2), d1 + " " + d2);
        p.down(100, false); p.over(); ok("[pull] only from the very top", p.move(400, true) == 0, ""); p.down(100, true); p.over(); p.move(300, true); ok("[pull] scrolled meanwhile: no pull", p.move(320, false) == 0 && p.move(400, true) == 0, ""); p.down(100, true); p.over(); p.cancel(); ok("[pull] a second finger ends it", p.move(400, true) == 0, "");
    }
}
