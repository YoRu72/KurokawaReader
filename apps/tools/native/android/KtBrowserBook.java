package app.kurokawa.tools;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The browser's book, without Android: bookmarks (in the user's order, some in folders), the history, the tabs closed
 * last, a few choices — one object, changed by one op at a time. The computer's browserstore.rs does the same to the
 * same ops: tests/data/navbook.json, run on both.
 *
 * { bookmarks: [{ url, title, folder? }], folders: [name], history: [{ url, title, at, n }], closed: [{ url, title, … }],
 *   prefs: { engine, bottom, zoom } }
 */
final class KtBrowserBook {
    private KtBrowserBook() {}
    static final int HISTORY = 1000, CLOSED = 25;

    static JSONArray list(JSONObject b, String k) { JSONArray a = b.optJSONArray(k); return a == null ? new JSONArray() : a; }
    private static List<JSONObject> rows(JSONObject b, String k) { List<JSONObject> l = new ArrayList<>(); JSONArray a = list(b, k); for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && !o.optString("url").isEmpty()) l.add(o); } return l; }
    private static void put(JSONObject b, String k, List<?> l) throws JSONException { JSONArray a = new JSONArray(); for (Object o : l) a.put(o); b.put(k, a); }
    private static List<String> folders(JSONObject b) { List<String> l = new ArrayList<>(); JSONArray a = list(b, "folders"); for (int i = 0; i < a.length(); i++) { String s = a.optString(i); if (!s.isEmpty() && !l.contains(s)) l.add(s); } return l; }
    /** A title kept only where it says more than the address. */
    private static String title(String t, String url) { String s = t == null ? "" : t.trim(); return KtBrowserNav.bare(s).equalsIgnoreCase(KtBrowserNav.bare(url)) ? "" : s; }
    static JSONObject marked(JSONObject b, String url) { for (JSONObject o : rows(b, "bookmarks")) if (o.optString("url").equals(url)) return o; return null; }

    /** One change. An op not known here changes nothing. */
    static void apply(JSONObject b, JSONObject o, long now) throws JSONException {
        String op = o.optString("op"), url = o.optString("url"), folder = o.optString("folder"), site = o.optString("site");
        switch (op) {
            // (A page kept: at the top of its folder's, or of those in none; `after`: where it stood before it was taken off.)
            case "mark": {
                if (url.isEmpty()) return; List<JSONObject> l = rows(b, "bookmarks"); JSONObject had = marked(b, url); l.remove(had); JSONObject x = new JSONObject().put("url", url).put("title", title(o.optString("title"), url)); if (!folder.isEmpty()) { x.put("folder", folder); newFolder(b, folder); }
                l.add(Math.max(0, Math.min(l.size(), o.optInt("at", 0))), x); put(b, "bookmarks", l); return;
            }
            case "unmark": { List<JSONObject> l = rows(b, "bookmarks"); l.remove(marked(b, url)); put(b, "bookmarks", l); return; }
            // (Its name, its address, its folder changed where it stands.)
            case "editMark": {
                List<JSONObject> l = rows(b, "bookmarks"); JSONObject x = marked(b, url); if (x == null) return; String to = o.optString("to", url); if (to.isEmpty()) to = url; if (!to.equals(url)) l.remove(marked(b, to));
                x.put("url", to).put("title", title(o.optString("title", x.optString("title")), to)); if (o.has("folder")) { if (folder.isEmpty()) x.remove("folder"); else { x.put("folder", folder); newFolder(b, folder); } } put(b, "bookmarks", l); return;
            }
            // (Dragged: before another one, taking its folder; before none, to the end of `folder`.)
            case "moveMark": {
                List<JSONObject> l = rows(b, "bookmarks"); JSONObject x = marked(b, url), next = marked(b, o.optString("before")); if (x == null || x == next) return; l.remove(x); if (next != null) folder = next.optString("folder"); if (folder.isEmpty()) x.remove("folder"); else { x.put("folder", folder); newFolder(b, folder); }
                l.add(next == null ? l.size() : l.indexOf(next), x); put(b, "bookmarks", l); return;
            }
            case "addFolder": newFolder(b, o.optString("name").trim()); return;
            case "renameFolder": {
                String to = o.optString("name").trim(); List<String> f = folders(b); int i = f.indexOf(folder); if (i < 0 || to.isEmpty() || to.equals(folder)) return; if (f.contains(to)) f.remove(i); else f.set(i, to); put(b, "folders", f);
                List<JSONObject> l = rows(b, "bookmarks"); for (JSONObject x : l) if (folder.equals(x.optString("folder"))) x.put("folder", to); put(b, "bookmarks", l); return;
            }
            // (A folder taken away: what was in it stays, in none.)
            case "dropFolder": { List<String> f = folders(b); f.remove(folder); put(b, "folders", f); List<JSONObject> l = rows(b, "bookmarks"); for (JSONObject x : l) if (folder.equals(x.optString("folder"))) x.remove("folder"); put(b, "bookmarks", l); return; }
            case "visited": {
                if (url.isEmpty()) return; List<JSONObject> l = rows(b, "history"); int n = 0; String t = title(o.optString("title"), url); for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).optString("url").equals(url)) { JSONObject x = l.remove(i); n = Math.max(1, x.optInt("n", 1)); if (t.isEmpty()) t = x.optString("title"); }
                // (The same page told twice — its title a moment after it —: one visit.)
                boolean same = o.optBoolean("again"); l.add(0, new JSONObject().put("url", url).put("title", t).put("at", now).put("n", same ? Math.max(1, n) : n + 1)); while (l.size() > HISTORY) l.remove(l.size() - 1); put(b, "history", l); return;
            }
            case "forget": { List<JSONObject> l = rows(b, "history"); for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).optString("url").equals(url)) l.remove(i); put(b, "history", l); return; }
            case "forgetSite": { String s = KtWebRules.siteOf(site); if (s.isEmpty()) return; List<JSONObject> l = rows(b, "history"); for (int i = l.size() - 1; i >= 0; i--) if (KtWebRules.siteOfUrl(l.get(i).optString("url")).equals(s)) l.remove(i); put(b, "history", l); return; }
            case "clearHistory": put(b, "history", new ArrayList<>()); return;
            // (Put back: what is there by now stays, the rest among it by its time.)
            case "putHistory": {
                List<JSONObject> l = rows(b, "history"); java.util.Set<String> had = new java.util.HashSet<>(); for (JSONObject x : l) had.add(x.optString("url")); JSONArray a = o.optJSONArray("list"); for (int i = 0; a != null && i < a.length(); i++) { JSONObject x = a.optJSONObject(i); if (x != null && !x.optString("url").isEmpty() && had.add(x.optString("url"))) l.add(x); }
                l.sort((x, y) -> Long.compare(y.optLong("at"), x.optLong("at"))); while (l.size() > HISTORY) l.remove(l.size() - 1); put(b, "history", l); return;
            }
            case "closed": { JSONObject x = o.optJSONObject("tab"); if (x == null || x.optString("url").isEmpty()) return; List<JSONObject> l = rows(b, "closed"); l.add(0, x); while (l.size() > CLOSED) l.remove(l.size() - 1); put(b, "closed", l); return; }
            case "reopened": { List<JSONObject> l = rows(b, "closed"); int i = o.optInt("i", 0); if (i >= 0 && i < l.size()) l.remove(i); put(b, "closed", l); return; }
            case "clearClosed": put(b, "closed", new ArrayList<>()); return;
            case "pref": { JSONObject p = b.optJSONObject("prefs"); if (p == null) p = new JSONObject(); String k = o.optString("key"); if (k.equals("engine") || k.equals("bottom") || k.equals("zoom")) p.put(k, o.opt("value")); b.put("prefs", p); return; }
            default:
        }
    }
    private static void newFolder(JSONObject b, String name) throws JSONException { if (name.isEmpty()) return; List<String> f = folders(b); if (!f.contains(name)) f.add(name); put(b, "folders", f); }

    /* ---------- the search engines ---------- */
    /** By their own sites' names; the first is the one until another is chosen (src/browserData.ts and browserstore.rs: the same). */
    static final String[][] ENGINES = { { "duckduckgo.com", "https://duckduckgo.com/?q=" }, { "google.com", "https://www.google.com/search?q=" }, { "bing.com", "https://www.bing.com/search?q=" }, { "search.brave.com", "https://search.brave.com/search?q=" }, { "startpage.com", "https://www.startpage.com/sp/search?query=" }, { "ecosia.org", "https://www.ecosia.org/search?q=" } };
    static String[] engine(String id) { for (String[] e : ENGINES) if (e[0].equals(id)) return e; return ENGINES[0]; }
}
