package app.kurokawa.tools;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the app's browser keeps, in a preferences file of its own («ktbrowser»): the choices for sites (allow, block),
 * the book — bookmarks and their folders, history, the tabs closed last, a few choices (KtBrowserBook changes them) —,
 * the tabs open when it was left. The page reads and changes the first two through KtPlugin.browserData
 * (src/browserData.ts), in the shape op() answers.
 */
final class KtBrowserStore {
    private KtBrowserStore() {}

    private static SharedPreferences sp(Context c) { return c.getSharedPreferences("ktbrowser", Context.MODE_PRIVATE); }
    private static JSONArray list(Context c, String k) { try { return new JSONArray(sp(c).getString(k, "[]")); } catch (Exception e) { return new JSONArray(); } }

    /* ---------- the choices for sites ---------- */
    static String rule(Context c, String site) { try { return site == null || site.isEmpty() ? "ask" : new JSONObject(sp(c).getString("rules", "{}")).optString(site, "ask"); } catch (Exception e) { return "ask"; } }
    static void setRule(Context c, String site, String rule) {
        String s = KtWebRules.siteOf(site); if (s.isEmpty()) return;
        try { JSONObject o = new JSONObject(sp(c).getString("rules", "{}")); if ("allow".equals(rule) || "block".equals(rule)) o.put(s, rule); else o.remove(s); sp(c).edit().putString("rules", o.toString()).apply(); } catch (Exception ignored) {}
    }
    /** The ad and tracker list's switch (kept where it was before this file). */
    static boolean adblock(Context c) { return c.getSharedPreferences("kt", Context.MODE_PRIVATE).getBoolean("adblock", true); }
    static void setAdblock(Context c, boolean on) { c.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putBoolean("adblock", on).apply(); }

    /* ---------- the book: bookmarks, history, the tabs closed last, the choices ---------- */
    private static final String[] BOOK = { "bookmarks", "folders", "history", "closed", "prefs" };
    /** (Read once and held: the bar and the start page look things up at every keystroke and every page. A changed list is a new one, so one being read stays whole.) */
    private static JSONObject book; private static final Object LOCK = new Object();
    static JSONObject book(Context c) {
        synchronized (LOCK) {
            if (book != null) return book; JSONObject b = new JSONObject();
            try { for (String k : BOOK) if (k.equals("prefs")) b.put(k, new JSONObject(sp(c).getString(k, "{}"))); else b.put(k, list(c, k)); } catch (Exception ignored) {} return book = b;
        }
    }
    /** Read again at the next look (a test's own start; a book put back from a copy). */
    static void reread() { synchronized (LOCK) { book = null; } }
    /** One change (KtBrowserBook.apply), written down. */
    static void change(Context c, JSONObject o) {
        synchronized (LOCK) {
            try { JSONObject b = book(c); java.util.Map<String, Object> was = new java.util.HashMap<>(); for (String k : BOOK) was.put(k, b.opt(k)); KtBrowserBook.apply(b, o, System.currentTimeMillis()); SharedPreferences.Editor e = sp(c).edit(); for (String k : BOOK) if (b.opt(k) != was.get(k) || k.equals("prefs")) e.putString(k, String.valueOf(b.opt(k))); e.apply(); } catch (Exception ignored) {}
        }
    }
    static JSONObject o(String op, Object... kv) { JSONObject o = new JSONObject(); try { o.put("op", op); for (int i = 0; i + 1 < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); } catch (Exception ignored) {} return o; }
    static JSONArray bookmarks(Context c) { return KtBrowserBook.list(book(c), "bookmarks"); }
    static JSONArray history(Context c) { return KtBrowserBook.list(book(c), "history"); }
    static JSONArray closed(Context c) { return KtBrowserBook.list(book(c), "closed"); }
    static boolean marked(Context c, String url) { return KtBrowserBook.marked(book(c), url) != null; }
    static void mark(Context c, String url, String title, boolean on) { change(c, o(on ? "mark" : "unmark", "url", url, "title", title == null ? "" : title)); }
    /** A list put back as it was before a change («Undo»). */
    static void back(Context c, String k, JSONArray was) { synchronized (LOCK) { try { book(c).put(k, was); sp(c).edit().putString(k, was.toString()).apply(); } catch (Exception ignored) {} } }
    static JSONObject prefs(Context c) { JSONObject p = book(c).optJSONObject("prefs"); return p == null ? new JSONObject() : p; }
    static String[] engine(Context c) { return KtBrowserBook.engine(prefs(c).optString("engine")); }
    static void pref(Context c, String k, Object v) { change(c, o("pref", "key", k, "value", v)); }

    /* ---------- the tabs left open; the words and colours last given ---------- */
    static JSONArray tabs(Context c) { return list(c, "tabs"); }
    static int activeTab(Context c) { return sp(c).getInt("tab", 0); }
    static void keepTabs(Context c, JSONArray tabs, int active) { sp(c).edit().putString("tabs", tabs.toString()).putInt("tab", active).apply(); }
    static JSONObject dress(Context c) { try { return new JSONObject(sp(c).getString("dress", "{}")); } catch (Exception e) { return new JSONObject(); } }
    static void keepDress(Context c, JSONObject words, JSONObject look) { if (words == null) return; try { sp(c).edit().putString("dress", new JSONObject().put("words", words).put("look", look == null ? new JSONObject() : look).toString()).apply(); } catch (Exception ignored) {} }

    /** The page's door: { op: state | rule | adblock, or one of KtBrowserBook's } → everything it may show, after. */
    static JSONObject op(Context c, JSONObject o) throws org.json.JSONException {
        switch (o.optString("op", "state")) {
            case "rule": setRule(c, o.optString("site"), o.optString("rule")); break;
            case "adblock": setAdblock(c, o.optBoolean("on", true)); break;
            case "state": break;
            default: change(c, o);
        }
        JSONObject rules; try { rules = new JSONObject(sp(c).getString("rules", "{}")); } catch (Exception e) { rules = new JSONObject(); }
        JSONArray sites = new JSONArray(); java.util.TreeSet<String> names = new java.util.TreeSet<>(); for (java.util.Iterator<String> it = rules.keys(); it.hasNext(); ) names.add(it.next());
        for (String n : names) sites.put(new JSONObject().put("site", n).put("rule", rules.optString(n)));
        return new JSONObject().put("sites", sites).put("adblock", adblock(c)).put("bookmarks", bookmarks(c)).put("folders", KtBrowserBook.list(book(c), "folders")).put("history", history(c)).put("prefs", prefs(c));
    }
}
