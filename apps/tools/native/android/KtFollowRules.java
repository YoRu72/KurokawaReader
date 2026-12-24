package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What is new on a followed channel or list, from yt-dlp's own answer: the rules of src/video/follow.ts as far as they
 * hold for the top of a list, which is all a check in the background asks for. No Android class: tests/native/follow.sh
 * runs it against the table the page's tests use (tests/data/follow.json).
 */
final class KtFollowRules {
    private KtFollowRules() {}
    /** The videos of an answer that nobody here knew: `follow` has `known` (their names), `tab` (the answer is this part alone) and `tabs` (the parts wanted). */
    static List<JSONObject> fresh(JSONObject answer, JSONObject follow, JSONArray told) throws JSONException {
        Set<String> known = names(follow.optJSONArray("known")); known.addAll(names(told)); Set<String> tabs = follow.has("tabs") ? names(follow.optJSONArray("tabs")) : null; String one = follow.optString("tab");
        List<JSONObject> out = new ArrayList<>(); JSONArray all = answer.optJSONArray("entries"); if (all == null) return out; JSONArray loose = new JSONArray(); boolean nested = false;
        for (int i = 0; i < all.length(); i++) { JSONObject e = all.optJSONObject(i); if (e == null) continue; if (e.optJSONArray("entries") == null) { loose.put(e); continue; } nested = true; String tab = tabOf(e.optString("webpage_url", e.optString("original_url"))); if (tabs == null || tab.isEmpty() || tabs.contains(tab)) part(e.getJSONArray("entries"), tab, known, out); }
        if (!nested || loose.length() > 0) part(loose, one, known, out); return out;
    }
    /** One part of it, the newest first: what stands above something known, and is itself not known. (Nothing known in it: the first time it is seen, or a page that changed altogether.) */
    private static void part(JSONArray list, String tab, Set<String> known, List<JSONObject> out) throws JSONException {
        List<JSONObject> l = new ArrayList<>(); int last = -1;
        for (int i = 0; i < list.length(); i++) { JSONObject e = list.optJSONObject(i); if (e == null || waits(e.optString("live_status")) || e.optString("title").matches("(?i)\\[(private|deleted|unavailable) video\\]") || !address(e).startsWith("http")) continue; l.add(e); if (known.contains(key(e))) last = l.size() - 1; }
        for (int i = 0; i < last; i++) if (known.add(key(l.get(i)))) out.add(item(l.get(i), tab));
    }
    /** Not begun, or live now: it is a video when it is over. */
    private static boolean waits(String s) { return "is_upcoming".equals(s) || "is_live".equals(s); }
    private static String text(JSONObject e, String k) { return e.isNull(k) ? "" : e.optString(k); }
    private static String address(JSONObject e) { String u = text(e, "url"); return u.isEmpty() ? text(e, "webpage_url") : u; }
    static String key(JSONObject e) { String id = text(e, "id"); return id.isEmpty() ? address(e) : id; }
    static String tabOf(String url) { java.util.regex.Matcher m = java.util.regex.Pattern.compile("/(videos|shorts|streams|live)/?(?:[?#]|$)", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(url); return m.find() ? m.group(1).toLowerCase(java.util.Locale.ROOT).replace("streams", "live") : ""; }
    /** As the page keeps one that waits (follow.ts Waiting), with the name its notice knows it by. */
    private static JSONObject item(JSONObject e, String tab) throws JSONException {
        JSONObject o = new JSONObject().put("k", key(e)).put("url", address(e)).put("title", text(e, "title")); if (!text(e, "id").isEmpty()) o.put("id", text(e, "id")); String site = text(e, "ie_key").isEmpty() ? text(e, "extractor_key") : text(e, "ie_key"); if (!site.isEmpty()) o.put("site", site);
        if (e.optDouble("duration", 0) > 0) o.put("dur", Math.round(e.optDouble("duration"))); if (!tab.isEmpty()) o.put("tab", tab);
        if ("youtube".equalsIgnoreCase(site) && text(e, "id").matches("[\\w-]{11}")) o.put("thumb", "https://i.ytimg.com/vi/" + text(e, "id") + "/mqdefault.jpg"); else if (text(e, "thumbnail").startsWith("https:")) o.put("thumb", text(e, "thumbnail")); return o;
    }
    static Set<String> names(JSONArray a) { Set<String> s = new HashSet<>(); if (a != null) for (int i = 0; i < a.length(); i++) s.add(a.optString(i)); return s; }
    /** The follows to ask now, those asked longest ago first: `most` of them. */
    static List<JSONObject> due(JSONArray list, JSONObject asked, long now, int most) {
        List<JSONObject> l = new ArrayList<>(); for (int i = 0; i < list.length(); i++) { JSONObject x = list.optJSONObject(i); if (x != null && now - at(x, asked) >= Math.max(60, x.optInt("every", 720)) * 60_000L - 600_000L) l.add(x); }
        l.sort((a, b) -> Long.compare(at(a, asked), at(b, asked))); return l.size() > most ? new ArrayList<>(l.subList(0, most)) : l;
    }
    private static long at(JSONObject x, JSONObject asked) { return Math.max(x.optLong("asked"), asked.optLong("v:" + x.optString("id"))); }
}
