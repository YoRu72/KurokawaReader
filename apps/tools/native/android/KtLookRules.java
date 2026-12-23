package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.TimeZone;
import java.util.TreeSet;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the phone decides by itself about news while no page of the app runs: where a notice goes (the page's table,
 * src/notify/rules.ts), what is new, whom to ask, and the words of a notice (src/notify/words.ts; the words themselves are
 * the page's, sent once). No Android in here: tests/native/look.sh runs it against the same tables as the page
 * (tests/data/notify).
 */
final class KtLookRules {
    private KtLookRules() {}
    static final int MOST = 5, LINES = 6;
    static final long MIN = 60000L, HOUR = 60 * MIN, DAY = 24 * HOUR;
    /** An episode is told for so long after it was on; a chapter with a date, so long after that. */
    static final long FRESH = 36 * HOUR, RECENT = 14 * DAY;
    /** One work is asked for its chapters once in so long, however often it stands in its site's list. */
    static final long REST = 6 * HOUR;

    /* ---------- where a notice goes ---------- */
    static boolean daily(String kind) { return "chapters".equals(kind) || "episodes".equals(kind); }
    static String where(String kind, boolean front, boolean busy, boolean looking, boolean access, boolean dailyNow, boolean off, boolean digest) {
        if ("test".equals(kind)) return access ? "system" : "page";
        if (front && looking) return "seen";
        if (off) return "bell";
        if (digest && !dailyNow && daily(kind)) return "wait";
        if (front) return busy ? "hold" : "page";
        return access ? "system" : "bell";
    }
    /** Minutes from midnight; the hours may go over it, and two times alike are the whole day. */
    static boolean quiet(boolean on, int from, int to, int m) { return on && (from == to || (from < to ? m >= from && m < to : m >= from || m < to)); }
    static int minuteOf(long now, TimeZone z) { Calendar c = Calendar.getInstance(z); c.setTimeInMillis(now); return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE); }
    /** The next time the clock shows `at`, after `now`. */
    static long nextAt(int at, long now, TimeZone z) {
        Calendar c = Calendar.getInstance(z); c.setTimeInMillis(now); c.set(Calendar.HOUR_OF_DAY, at / 60); c.set(Calendar.MINUTE, at % 60); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0);
        if (c.getTimeInMillis() <= now) c.add(Calendar.DAY_OF_MONTH, 1); return c.getTimeInMillis();
    }

    /* ---------- what is new ---------- */
    /** Asked again after its next episode was due (and five minutes), and else once a day. */
    static boolean due(long asked, long next, long now) { return asked <= 0 || asked > now || now - asked >= DAY - 10 * MIN || (next > 0 && next + 5 * MIN <= now && asked < next + 5 * MIN); }
    /** One episode; an anime's season is 1. */
    static final class Ep { final int s, e; final long at; Ep(int s, int e, long at) { this.s = s; this.e = e; this.at = at; } String key() { return s + ":" + e; } }
    /** Newer than the newest that is known, out by now and not for long, and not from before it was asked for. */
    static List<Ep> fresh(int s, int e, long since, List<Ep> out, long now) {
        List<Ep> l = new ArrayList<>(); for (Ep x : out) if ((x.s > s || (x.s == s && x.e > e)) && x.at > 0 && x.at <= now && now - x.at <= FRESH && x.at > since) l.add(x);
        java.util.Collections.sort(l, (a, b) -> a.s != b.s ? Integer.compare(a.s, b.s) : Integer.compare(a.e, b.e)); return l;
    }
    /** A chapter as a source gives it: `n` its number (none: below 0), `at` its date (none: 0). */
    static final class Ch { final String url, name, group, lang; final double n; final long at; Ch(String url, String name, double n, long at, String group, String lang) { this.url = url; this.name = name; this.n = n; this.at = at; this.group = group; this.lang = lang; } }
    /** Those above the highest number known, each number once. One without a number is left to the app's own check. */
    static List<Ch> newer(double top, List<Ch> list, long now) {
        java.util.TreeMap<Double, Ch> m = new java.util.TreeMap<>(); for (Ch c : list) if (c.n > top && c.n < 100000 && (c.at <= 0 || now - c.at <= RECENT) && !m.containsKey(c.n)) m.put(c.n, c);
        // (Far more than a gap of a few weeks makes: another count of the same chapters, not news.)
        List<Ch> l = new ArrayList<>(m.values()); return l.size() > 30 ? new ArrayList<>() : l;
    }
    /** Which works to ask for, of those that stand in their site's list of the newest: the ones asked longest ago first. */
    static List<Integer> ask(List<String> urls, List<Long> asked, java.util.Set<String> inList, long now, int most) {
        List<Integer> l = new ArrayList<>(); for (int i = 0; i < urls.size(); i++) if (inList.contains(tail(urls.get(i))) && now - asked.get(i) >= REST) l.add(i);
        java.util.Collections.sort(l, (a, b) -> Long.compare(asked.get(a), asked.get(b))); return l.size() > most ? new ArrayList<>(l.subList(0, most)) : l;
    }
    /** An address without its site and the slash at its end: a source writes it now with, now without. */
    static String tail(String u) { String x = u.replaceFirst("^https?://[^/]+", ""); return x.length() > 1 && x.endsWith("/") ? x.substring(0, x.length() - 1) : x; }

    /* ---------- the words ---------- */
    static String fill(String text, String... kv) { String x = text; for (int i = 0; i + 1 < kv.length; i += 2) x = x.replace("{" + kv[i] + "}", kv[i + 1]); return x; }
    static String iso(String s) { return "\u2068" + s + "\u2069"; }
    /** A number in the digits the app is read in. */
    static String num(double n, JSONObject w) {
        String s = n == Math.rint(n) ? String.valueOf((long) n) : java.math.BigDecimal.valueOf(n).stripTrailingZeros().toPlainString(), d = w.optString("digits", "0123456789"); if (d.length() != 10 || d.charAt(0) == '0') return s;
        StringBuilder b = new StringBuilder(); for (char c : s.toCharArray()) b.append(c >= '0' && c <= '9' ? d.charAt(c - '0') : c); return b.toString();
    }
    /** «Chapter 12», «Chapters 12–14», «Chapters 8, 10, 12–13»; too many, or not all with a number: how many. */
    static String numbers(double[] ns, int count, JSONObject w) {
        String many = count == 1 ? w.optString("new1") : fill(w.optString("newN"), "n", num(count, w)); if (ns.length == 0 || count > ns.length) return many;
        TreeSet<Double> set = new TreeSet<>(); for (double n : ns) set.add(n); List<double[]> runs = new ArrayList<>();
        for (double n : set) { double[] l = runs.isEmpty() ? null : runs.get(runs.size() - 1); if (l != null && n == Math.rint(n) && l[1] == Math.rint(l[1]) && n == l[1] + 1) l[1] = n; else runs.add(new double[] { n, n }); }
        if (runs.size() == 1 && runs.get(0)[0] == runs.get(0)[1]) return fill(w.optString("chapter"), "n", num(runs.get(0)[0], w)); if (runs.size() > 4) return many;
        StringBuilder b = new StringBuilder(); for (double[] r : runs) { if (b.length() > 0) b.append(w.optString("comma", ", ")); b.append(iso(r[0] == r[1] ? num(r[0], w) : num(r[0], w) + "–" + num(r[1], w))); }
        return fill(w.optString("chapters"), "n", b.toString());
    }
    static String episodes(int count, String last, JSONObject w) { return count == 1 ? fill(w.optString("episode"), "ep", last) : fill(w.optString("episodes"), "n", num(count, w), "ep", last); }

    /** «Channel · the video», or how many there are and of which channels. */
    static String videos(int count, String title, List<String> chs, JSONObject w) {
        StringBuilder c = new StringBuilder(); for (int i = 0; i < Math.min(3, chs.size()); i++) { if (i > 0) c.append(w.optString("comma", ", ")); c.append(iso(chs.get(i))); } if (chs.size() > 3) c.append("…");
        if (count == 1 && !title.isEmpty()) return (chs.isEmpty() ? "" : iso(chs.get(0)) + " · ") + iso(title); return fill(w.optString("videos", "{n}"), "n", num(count, w)) + (c.length() > 0 ? " · " + c : "");
    }
    /** The one notice of all that was found on the followed channels. */
    static JSONObject videoNote(List<JSONObject> found, JSONObject w) throws org.json.JSONException {
        JSONObject f = found.get(found.size() - 1); int n = 0; String title = "", pic = ""; List<String> chs = new ArrayList<>();
        for (JSONObject x : found) { JSONArray items = x.getJSONArray("items"); n += items.length(); if (title.isEmpty()) title = items.getJSONObject(0).optString("title"); for (int i = 0; i < items.length() && pic.isEmpty(); i++) pic = items.getJSONObject(i).optString("thumb"); if (!x.optString("from").isEmpty() && !chs.contains(x.optString("from"))) chs.add(x.optString("from")); }
        JSONObject o = new JSONObject().put("id", f.optString("id")).put("kind", "videos").put("title", f.optString("title")).put("at", f.optLong("at")).put("count", n).put("chs", new JSONArray(chs)).put("text", videos(n, title, chs, w)).put("acts", new JSONArray().put(act("download", w)).put(act("later", w))); if (!pic.isEmpty()) o.put("pic", pic); return o;
    }

    /* ---------- a kind's notices, as the page would give them ---------- */
    private static JSONObject act(String id, JSONObject w) throws org.json.JSONException { return new JSONObject().put("id", id).put("label", w.optString(id, id)); }
    static String hidden(String kind, int count, String name, JSONObject w) { return daily(kind) ? fill(w.optString("hidden"), "n", num(count, w)) : name; }
    /** A notice as it stands, and what came to it since. `ns`, `count`: the chapters it holds. */
    static JSONObject join(JSONObject old, JSONObject news, JSONObject w) throws org.json.JSONException {
        if (old == null) return news; JSONArray a = old.optJSONArray("ns"), b = news.optJSONArray("ns"); TreeSet<Double> all = new TreeSet<>(); int had = Math.max(old.optInt("count", 1), 1), add = Math.max(news.optInt("count", 1), 1);
        if (a != null) for (int i = 0; i < a.length(); i++) all.add(a.optDouble(i)); int before = all.size(); if (b != null) for (int i = 0; i < b.length(); i++) all.add(b.optDouble(i));
        JSONObject x = new JSONObject(news.toString()); int count = a != null && b != null ? had + all.size() - before : had + add; x.put("count", count);
        if (a != null && b != null) { double[] ns = new double[all.size()]; int i = 0; for (double n : all) ns[i++] = n; x.put("ns", new JSONArray(all)); x.put("text", numbers(ns, count, w)); } else if (news.has("ep")) x.put("text", episodes(count, news.optString("ep"), w)); else if (news.has("chs")) { List<String> c = new ArrayList<>(); for (JSONArray l : new JSONArray[] { news.optJSONArray("chs"), old.optJSONArray("chs") }) if (l != null) for (int i = 0; i < l.length(); i++) if (!c.contains(l.optString(i))) c.add(l.optString(i)); x.put("chs", new JSONArray(c)).put("text", videos(count, "", c, w)); } else if (b != null) x.put("text", numbers(new double[0], count, w));
        return x;
    }
    /** All that stands of a kind: the newest five on their own and the one that holds them together. With names hidden, or
     *  once a day, only that one. */
    static JSONObject batch(String kind, List<JSONObject> of, JSONObject w, String name, boolean ring, boolean silent, boolean hide, boolean lock, boolean once, long now) throws org.json.JSONException {
        JSONArray notes = new JSONArray(), lines = new JSONArray(); int count = 0; JSONObject b = new JSONObject().put("kind", kind).put("ring", ring).put("silent", silent).put("lock", lock);
        for (int i = 0; i < of.size(); i++) {
            JSONObject n = new JSONObject(of.get(i).toString()); int c = Math.max(1, n.optInt("count", 1)); count += c; if (!hide && i < LINES) lines.put(iso(n.optString("title")) + " · " + n.optString("text"));
            String pub = hidden(kind, c, name, w); n.put("pub", pub); if (hide) { n.put("title", name).put("text", pub); n.remove("pic"); } if (i < MOST && (of.size() == 1 || !(hide || once))) notes.put(n);
        }
        b.put("notes", notes); if (of.size() < 2) return b.put("sum", JSONObject.NULL); if (!hide && of.size() > LINES) lines.put(fill(w.optString("more"), "n", num(of.size() - LINES, w)));
        String pub = hidden(kind, count, name, w), text = fill(w.optString("chapters".equals(kind) ? "sum" : "episodes".equals(kind) ? "sumEp" : "done".equals(kind) ? "doneN" : "failN"), "c", num(count, w), "m", num(of.size(), w), "n", num(of.size(), w));
        JSONArray acts = new JSONArray().put(act("open", w)); if (daily(kind)) acts.put(act("later", w));
        return b.put("sum", new JSONObject().put("id", kind + ".sum").put("kind", kind).put("title", name).put("text", hide ? pub : text).put("lines", lines).put("count", count).put("works", of.size()).put("pub", pub).put("acts", acts).put("at", now));
    }
    /** Two that wait for the same time of the day — the page's, and what was found since — as one. */
    static JSONObject both(JSONObject a, JSONObject b, JSONObject w, String name) throws org.json.JSONException {
        String kind = a.optString("kind"); JSONObject x = sumOf(a, w, name), y = sumOf(b, w, name); int c = x.optInt("count") + y.optInt("count"), m = x.optInt("works", 1) + y.optInt("works", 1); JSONArray lines = new JSONArray(); int left = 0;
        for (JSONObject s : new JSONObject[] { x, y }) { JSONArray l = s.optJSONArray("lines"); int own = l == null ? 0 : Math.min(l.length(), s.optInt("works", 1)); for (int i = 0; i < own && l != null; i++) { if (i >= LINES || lines.length() >= LINES) break; lines.put(l.optString(i)); } }
        left = m - lines.length(); boolean hide = lines.length() == 0; if (!hide && left > 0) lines.put(fill(w.optString("more"), "n", num(left, w))); String pub = hidden(kind, c, name, w);
        JSONObject s = new JSONObject(y.toString()).put("lines", lines).put("count", c).put("works", m).put("pub", pub).put("text", hide ? pub : fill(w.optString("chapters".equals(kind) ? "sum" : "sumEp"), "c", num(c, w), "m", num(m, w)));
        return new JSONObject(b.toString()).put("notes", new JSONArray()).put("sum", s).put("ring", true);
    }
    private static JSONObject sumOf(JSONObject batch, JSONObject w, String name) throws org.json.JSONException {
        JSONObject s = batch.optJSONObject("sum"); if (s != null) return s; JSONArray in = batch.optJSONArray("notes"); if (in == null || in.length() == 0) return new JSONObject().put("count", 0).put("works", 0).put("lines", new JSONArray()); JSONObject n = in.getJSONObject(0); boolean hide = n.optString("text").equals(n.optString("pub"));
        List<JSONObject> two = new ArrayList<>(); two.add(n); two.add(n); JSONObject one = batch(batch.optString("kind"), two, w, name, true, false, hide, false, true, n.optLong("at")).getJSONObject("sum"); JSONArray l = one.optJSONArray("lines"); JSONArray first = new JSONArray(); if (l != null && l.length() > 0) first.put(l.optString(0));
        return one.put("lines", first).put("count", Math.max(1, n.optInt("count", 1))).put("works", 1);
    }
}
