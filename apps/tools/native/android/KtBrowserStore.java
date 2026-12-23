package app.kurokawa.tools;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the app's browser keeps, in a preferences file of its own («ktbrowser»): the choices for sites (allow, block),
 * bookmarks, history (the newest HISTORY pages), the tabs open when it was left. The page reads and changes the first
 * three through KtPlugin.browserData (src/browserData.ts), in the shape op() answers.
 */
final class KtBrowserStore {
    private KtBrowserStore() {}
    private static final int HISTORY = 400;

    private static SharedPreferences sp(Context c) { return c.getSharedPreferences("ktbrowser", Context.MODE_PRIVATE); }
    private static JSONArray list(Context c, String k) { try { return new JSONArray(sp(c).getString(k, "[]")); } catch (Exception e) { return new JSONArray(); } }
    private static JSONArray without(JSONArray a, String field, String v) { JSONArray out = new JSONArray(); for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && !v.equals(o.optString(field))) out.put(o); } return out; }

    /* ---------- the choices for sites ---------- */
    static String rule(Context c, String site) { try { return site == null || site.isEmpty() ? "ask" : new JSONObject(sp(c).getString("rules", "{}")).optString(site, "ask"); } catch (Exception e) { return "ask"; } }
    static void setRule(Context c, String site, String rule) {
        String s = KtWebRules.siteOf(site); if (s.isEmpty()) return;
        try { JSONObject o = new JSONObject(sp(c).getString("rules", "{}")); if ("allow".equals(rule) || "block".equals(rule)) o.put(s, rule); else o.remove(s); sp(c).edit().putString("rules", o.toString()).apply(); } catch (Exception ignored) {}
    }
    /** The ad and tracker list's switch (kept where it was before this file). */
    static boolean adblock(Context c) { return c.getSharedPreferences("kt", Context.MODE_PRIVATE).getBoolean("adblock", true); }
    static void setAdblock(Context c, boolean on) { c.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putBoolean("adblock", on).apply(); }

    /* ---------- bookmarks and history ---------- */
    static JSONArray bookmarks(Context c) { return list(c, "bookmarks"); }
    static boolean marked(Context c, String url) { JSONArray a = bookmarks(c); for (int i = 0; i < a.length(); i++) if (url.equals(a.optJSONObject(i) == null ? null : a.optJSONObject(i).optString("url"))) return true; return false; }
    static void mark(Context c, String url, String title, boolean on) {
        try { JSONArray rest = without(bookmarks(c), "url", url), out = new JSONArray(); if (on) out.put(new JSONObject().put("url", url).put("title", title == null || title.isEmpty() ? url : title)); for (int i = 0; i < rest.length(); i++) out.put(rest.get(i)); sp(c).edit().putString("bookmarks", out.toString()).apply(); } catch (Exception ignored) {}
    }
    static JSONArray history(Context c) { return list(c, "history"); }
    static void visited(Context c, String url, String title) {
        try { JSONArray rest = without(history(c), "url", url), out = new JSONArray(); out.put(new JSONObject().put("url", url).put("title", title == null || title.isEmpty() ? url : title).put("at", System.currentTimeMillis())); for (int i = 0; i < rest.length() && i < HISTORY - 1; i++) out.put(rest.get(i)); sp(c).edit().putString("history", out.toString()).apply(); } catch (Exception ignored) {}
    }
    static void forget(Context c, String url) { sp(c).edit().putString("history", without(history(c), "url", url).toString()).apply(); }
    static void clearHistory(Context c) { sp(c).edit().remove("history").apply(); }

    /* ---------- the tabs left open; the words and colours last given ---------- */
    static JSONArray tabs(Context c) { return list(c, "tabs"); }
    static int activeTab(Context c) { return sp(c).getInt("tab", 0); }
    static void keepTabs(Context c, JSONArray tabs, int active) { sp(c).edit().putString("tabs", tabs.toString()).putInt("tab", active).apply(); }
    static JSONObject dress(Context c) { try { return new JSONObject(sp(c).getString("dress", "{}")); } catch (Exception e) { return new JSONObject(); } }
    static void keepDress(Context c, JSONObject words, JSONObject look) { if (words == null) return; try { sp(c).edit().putString("dress", new JSONObject().put("words", words).put("look", look == null ? new JSONObject() : look).toString()).apply(); } catch (Exception ignored) {} }

    /** The page's door: { op: state | rule | adblock | unmark | clearHistory } → everything it may show, after. */
    static JSONObject op(Context c, JSONObject o) throws org.json.JSONException {
        switch (o.optString("op", "state")) {
            case "rule": setRule(c, o.optString("site"), o.optString("rule")); break;
            case "adblock": setAdblock(c, o.optBoolean("on", true)); break;
            case "unmark": mark(c, o.optString("url"), null, false); break;
            case "clearHistory": clearHistory(c); break;
            default: break;
        }
        JSONObject rules; try { rules = new JSONObject(sp(c).getString("rules", "{}")); } catch (Exception e) { rules = new JSONObject(); }
        JSONArray sites = new JSONArray(); java.util.TreeSet<String> names = new java.util.TreeSet<>(); for (java.util.Iterator<String> it = rules.keys(); it.hasNext(); ) names.add(it.next());
        for (String n : names) sites.put(new JSONObject().put("site", n).put("rule", rules.optString(n)));
        return new JSONObject().put("sites", sites).put("adblock", adblock(c)).put("bookmarks", bookmarks(c)).put("history", history(c));
    }
}
