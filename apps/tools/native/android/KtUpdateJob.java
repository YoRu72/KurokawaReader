package app.kurokawa.tools;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Looking for new episodes and chapters while the app is closed: a job of the system's own, started when Android sees fit
 * (every few hours, later while the phone sleeps, on a low battery or when the app is rarely opened), again after a
 * restart, without a foreground service, a wake lock or an exact alarm. What to look after the page has written down
 * (src/notify/look.ts): names, numbers and addresses, no sign-in and nothing hidden. It asks little — fifty anime in one
 * question, a series once after its next episode was due, a manga only when it stands in its site's own list of the
 * newest — and never opens a site's page: one that wants to see the reader is left for the app. What it finds is told
 * (KtNotify) and kept until the page takes it over, so nothing is told twice.
 */
public class KtUpdateJob extends JobService {
    private static final int LOOK = 8401, LATER = 8402; private static final long BUDGET = 4 * KtLookRules.MIN;
    private static final int SOURCES = 12, WORKS = 30, SERIES = 25, PAGES = 8; private static final String ASKING = "look";
    private volatile boolean stop = false;

    /* ---------- planned ---------- */
    private static JobScheduler jobs(Context c) { return (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE); }
    static File dir(Context c) { File d = new File(c.getFilesDir(), "look"); d.mkdirs(); return d; }
    /** What to look after from now on, or null: nothing. The job is planned anew only when when and where it may run have
     *  changed: each planning begins its time from the start. */
    static synchronized void watch(Context c, JSONObject w) {
        JobScheduler s = jobs(c); if (s == null) return; if (w == null) { new File(dir(c), "watch.json").delete(); s.cancel(LOOK); return; } write(new File(dir(c), "watch.json"), w.toString());
        long every = Math.max(60, w.optInt("every", 240)) * KtLookRules.MIN; String net = w.optString("net", "any"); boolean charging = w.optBoolean("charging"), battery = w.optBoolean("battery", true); String sign = every + net + charging + battery;
        JobInfo had = s.getPendingJob(LOOK); if (had != null && sign.equals(had.getExtras().getString("sign"))) return; PersistableBundle x = new PersistableBundle(); x.putString("sign", sign);
        JobInfo.Builder b = new JobInfo.Builder(LOOK, new ComponentName(c, KtUpdateJob.class)).setPeriodic(every).setPersisted(true).setExtras(x).setRequiresCharging(charging).setRequiredNetworkType("any".equals(net) ? JobInfo.NETWORK_TYPE_ANY : JobInfo.NETWORK_TYPE_UNMETERED);
        if ("wifi".equals(net) && Build.VERSION.SDK_INT >= 28) b.setRequiredNetwork(new NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build());
        if (Build.VERSION.SDK_INT >= 26) b.setRequiresBatteryNotLow(battery && !charging);
        try { s.schedule(b.build()); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "plan", e); }
    }
    /** Once, at about this time (0: not at all): what was put off, or waits for the day's one time. Needs no network. */
    static void later(Context c, long at) {
        JobScheduler s = jobs(c); if (s == null) return; if (at <= 0) { s.cancel(LATER); return; } long in = Math.max(1000, at - System.currentTimeMillis()); JobInfo had = s.getPendingJob(LATER); if (had != null && had.getExtras().getLong("at") == at) return;
        PersistableBundle x = new PersistableBundle(); x.putLong("at", at); try { s.schedule(new JobInfo.Builder(LATER, new ComponentName(c, KtUpdateJob.class)).setMinimumLatency(in).setOverrideDeadline(in + 20 * KtLookRules.MIN).setPersisted(true).setExtras(x).build()); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "later", e); }
    }

    /* ---------- run ---------- */
    @Override public boolean onStartJob(JobParameters p) {
        final Context c = getApplicationContext(); final boolean later = p.getJobId() == LATER; if (!later) stop = false; if (KtNotify.front) return false;   // (The app is open: its own clock looks.)
        new Thread(() -> { try { if (later) KtNotify.showDue(c); else look(c); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "run", e); } finally { jobFinished(p, false); } }, "kt-look").start(); return true;
    }
    /** Android takes its time back (the network is gone, a call came): what is found is kept, the rest is for the next time. */
    @Override public boolean onStopJob(JobParameters p) { if (p.getJobId() != LATER) stop = true; KtVideo.cancelInfo(ASKING); return false; }

    static synchronized String read(File f) { try (InputStream in = new java.io.FileInputStream(f)) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); return new String(o.toByteArray(), StandardCharsets.UTF_8); } catch (IOException e) { return null; } }
    /** (Whole or not at all: written beside it, then put in its place.) */
    static synchronized void write(File f, String s) { File t = new File(f.getPath() + ".new"); try (java.io.FileOutputStream o = new java.io.FileOutputStream(t)) { o.write(s.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { android.util.Log.w("KtUpdateJob", "write", e); return; } if (!t.renameTo(f)) android.util.Log.w("KtUpdateJob", "not renamed: " + f); }
    /** What was found since the page asked last, and when the phone looked. */
    static synchronized JSONObject take(Context c) throws JSONException { File f = new File(dir(c), "found.json"); JSONArray l = KtNotify.arr(read(f)); f.delete(); return state(c).put("found", l); }
    static JSONObject state(Context c) throws JSONException { JSONObject s = KtNotify.obj(read(new File(dir(c), "state.json"))); JSONObject r = new JSONObject().put("manga", engine() != null); if (s.has("last")) r.put("last", s.optLong("last")); return r; }

    private void look(Context c) throws JSONException {
        JSONObject w = KtNotify.obj(read(new File(dir(c), "watch.json"))); if (!w.has("profile")) return; File sf = new File(dir(c), "state.json"); JSONObject s = KtNotify.obj(read(sf)); if (!w.optString("profile").equals(s.optString("profile"))) s = new JSONObject().put("profile", w.optString("profile"));
        long begun = System.currentTimeMillis(), end = begun + BUDGET; KtNotify.wire(c); JSONObject asked = part(s, "asked"), told = part(s, "told"); List<JSONObject> eps = new ArrayList<>(), chs = new ArrayList<>(), vids = new ArrayList<>(); boolean any = false;
        try { any |= anime(w.optJSONArray("anime"), told, eps, begun); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "anime", e); }
        try { any |= series(w.optJSONArray("series"), asked, told, eps, begun, end); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "series", e); }
        // (The engine started for this alone is ended with it; one that the open app uses is left.)
        boolean ran = said("door") != null; try { any |= manga(c, w.optJSONObject("manga"), s, asked, told, chs, begun, end); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "manga", e); } if (!ran && !KtNotify.front) said("leave");
        // (The followed channels last: each asks yt-dlp, which takes longest.)
        try { any |= videos(c, w.optJSONObject("videos"), asked, told, vids, begun, end); } catch (Throwable e) { android.util.Log.w("KtUpdateJob", "videos", e); }
        // (Kept before it is told: told twice is worse than behind the bell alone.)
        if (!eps.isEmpty() || !chs.isEmpty() || !vids.isEmpty()) synchronized (KtUpdateJob.class) { File f = new File(dir(c), "found.json"); JSONArray l = KtNotify.arr(read(f)); for (JSONObject x : eps) l.put(x); for (JSONObject x : chs) l.put(x); for (JSONObject x : vids) l.put(x); while (l.length() > 200) l.remove(0); write(f, l.toString()); }
        if (any) s.put("last", System.currentTimeMillis()); trim(asked); trim(told); write(sf, s.toString()); JSONObject said = KtNotify.words(c); KtNotify.news(c, "episodes", notes(eps, said)); KtNotify.news(c, "chapters", notes(chs, said)); if (!vids.isEmpty()) KtNotify.news(c, "videos", java.util.Collections.singletonList(KtLookRules.videoNote(vids, said))); if (!eps.isEmpty() || !chs.isEmpty() || !vids.isEmpty()) KtPlugin.tell("noteAct");
    }
    private static JSONObject part(JSONObject s, String k) throws JSONException { JSONObject o = s.optJSONObject(k); if (o == null) s.put(k, o = new JSONObject()); return o; }
    private static void trim(JSONObject o) { java.util.Iterator<String> i = o.keys(); List<String> ks = new ArrayList<>(); while (i.hasNext()) ks.add(i.next()); for (int j = 0; j < ks.size() - 1500; j++) o.remove(ks.get(j)); }
    /** What was found as notices, in the page's words. */
    private static List<JSONObject> notes(List<JSONObject> found, JSONObject w) throws JSONException {
        List<JSONObject> l = new ArrayList<>(); for (JSONObject f : found) {
            JSONArray items = f.getJSONArray("items"), acts = new JSONArray(); JSONObject n = new JSONObject().put("id", f.optString("id")).put("kind", f.optString("kind")).put("title", f.optString("title")).put("at", f.optLong("at")).put("count", items.length()); if (f.has("pic")) n.put("pic", f.optString("pic")); boolean ch = "chapters".equals(f.optString("kind"));
            for (String a : (ch ? "read markRead download later" : f.optString("key").startsWith("anime:") ? "play download later" : "play later").split(" ")) acts.put(new JSONObject().put("id", a).put("label", w.optString(a, a))); n.put("acts", acts);
            if (ch) { double[] ns = new double[items.length()]; JSONArray a = new JSONArray(); for (int i = 0; i < ns.length; i++) { ns[i] = items.getJSONObject(i).optDouble("n"); a.put(ns[i]); } n.put("ns", a).put("text", KtLookRules.numbers(ns, ns.length, w)); } else { String last = items.getJSONObject(items.length() - 1).optString("t"); n.put("ep", last).put("text", KtLookRules.episodes(items.length(), last, w)); } l.add(n);
        } return l;
    }
    private static JSONObject found(JSONObject x, String kind, long at, JSONArray items) throws JSONException { JSONObject f = new JSONObject().put("kind", kind).put("at", at).put("items", items); for (String k : new String[] { "id", "key", "title", "open", "pic" }) if (x.has(k)) f.put(k, x.get(k)); return f; }

    /* ---------- episodes ---------- */
    private static final String MANY = "query ($ids: [Int], $from: Int, $now: Int) { aired: Page(perPage: 50) { airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $now, sort: TIME_DESC) { mediaId episode airingAt } } }";
    private boolean anime(JSONArray l, JSONObject told, List<JSONObject> out, long now) throws Exception {
        if (l == null || l.length() == 0) return false; for (int i = 0; i < l.length() && !stop; i += 50) {
            Map<Integer, List<KtLookRules.Ep>> by = new LinkedHashMap<>(); JSONArray ids = new JSONArray(); for (int j = i; j < Math.min(l.length(), i + 50); j++) ids.put(l.getJSONObject(j).optInt("no"));
            JSONObject a = new JSONObject(ask("https://graphql.anilist.co", new JSONObject().put("query", MANY).put("variables", new JSONObject().put("ids", ids).put("from", (now - 2 * KtLookRules.DAY) / 1000).put("now", now / 1000)).toString(), null, 1 << 20)); JSONArray t = a.getJSONObject("data").getJSONObject("aired").getJSONArray("airingSchedules");
            for (int j = 0; j < t.length(); j++) { JSONObject x = t.optJSONObject(j); if (x == null) continue; int m = x.optInt("mediaId"); if (!by.containsKey(m)) by.put(m, new ArrayList<>()); by.get(m).add(new KtLookRules.Ep(1, x.optInt("episode"), x.optLong("airingAt") * 1000)); }
            for (int j = i; j < Math.min(l.length(), i + 50); j++) { JSONObject x = l.getJSONObject(j); List<KtLookRules.Ep> e = by.get(x.optInt("no")); if (e != null) news(x, e, told, out, now, false); }
        } return true;
    }
    private boolean series(JSONArray l, JSONObject asked, JSONObject told, List<JSONObject> out, long now, long end) throws Exception {
        if (l == null) return false; boolean any = false; int n = 0; for (int i = 0; i < l.length() && n < SERIES && !stop && System.currentTimeMillis() < end; i++) {
            JSONObject x = l.getJSONObject(i); String k = x.optString("id"); if (!KtLookRules.due(Math.max(asked.optLong(k), x.optLong("asked")), x.optLong("next"), now)) continue; n++;
            try {
                JSONObject m = new JSONObject(ask("https://v3-cinemeta.strem.io/meta/series/" + x.optString("no") + ".json", null, null, 6 << 20)); asked.put(k, now); any = true; JSONArray v = m.getJSONObject("meta").optJSONArray("videos"); List<KtLookRules.Ep> e = new ArrayList<>(); if (v == null) continue;
                for (int j = 0; j < v.length(); j++) { JSONObject y = v.optJSONObject(j); if (y == null || y.optInt("season") <= 0) continue; long at = date(y.optString("released", y.optString("firstAired"))); if (at > 0) e.add(new KtLookRules.Ep(y.optInt("season"), y.has("episode") ? y.optInt("episode") : y.optInt("number"), at)); } news(x, e, told, out, now, true);
            } catch (IOException | JSONException e) { /* the next one */ }
        } return any;
    }
    private static long date(String s) { try { java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.ROOT); f.setTimeZone(java.util.TimeZone.getTimeZone("UTC")); return f.parse(s).getTime(); } catch (Exception e) { return 0; } }
    private static void news(JSONObject x, List<KtLookRules.Ep> out, JSONObject told, List<JSONObject> l, long now, boolean seasons) throws JSONException {
        String id = x.optString("id"); int s = x.optInt("s", 1), e = x.optInt("e"); String[] t = told.optString(id).split(":"); if (t.length == 2) { int ts = Integer.parseInt(t[0]), te = Integer.parseInt(t[1]); if (ts > s || (ts == s && te > e)) { s = ts; e = te; } }
        List<KtLookRules.Ep> f = KtLookRules.fresh(s, e, x.optLong("since"), out, now); if (f.isEmpty()) return; KtLookRules.Ep last = f.get(f.size() - 1); told.put(id, last.s + ":" + last.e); boolean begins = last.s > x.optInt("s", 1); if (!x.optBoolean("eps", true) && !(begins && x.optBoolean("seasons", true))) return;
        JSONArray items = new JSONArray(); for (KtLookRules.Ep y : f) { JSONObject i = new JSONObject().put("k", y.key()).put("n", y.e).put("t", seasons ? "S" + y.s + "E" + y.e : "E" + y.e); if (seasons) i.put("s", y.s); items.put(i); } l.add(found(x, "episodes", now, items));
    }

    /* ---------- chapters ---------- */
    /** The engine of the manga section (KtManga), where this build has it. It runs beside the page, without a window. */
    private static java.lang.reflect.Method engine() { try { for (java.lang.reflect.Method m : Class.forName("app.kurokawa.tools.KtManga").getDeclaredMethods()) if ("open".equals(m.getName()) && m.getParameterTypes().length == 2 && m.getParameterTypes()[0] == Context.class && Bundle.class.isAssignableFrom(m.getReturnType())) { m.setAccessible(true); return m; } } catch (Throwable ignored) {} return null; }
    /** Its `door` (open or not) and `leave`: nothing to give, null where they are not there. */
    private static Object said(String name) { try { java.lang.reflect.Method m = Class.forName("app.kurokawa.tools.KtManga").getDeclaredMethod(name); m.setAccessible(true); return m.invoke(null); } catch (Throwable e) { return null; } }
    private boolean manga(Context c, JSONObject m, JSONObject s, JSONObject asked, JSONObject told, List<JSONObject> out, long now, long end) throws Exception {
        if (m == null || !may(c, m) || now - s.optLong("manga") < Math.max(1, m.optInt("every", 12)) * KtLookRules.HOUR - 10 * KtLookRules.MIN) return false; java.lang.reflect.Method open = engine(); if (open == null) return false;
        Object got = open.invoke(null, c, null); if (!(got instanceof Bundle) || ((Bundle) got).getInt("port") <= 0) return false; String base = "http://127.0.0.1:" + ((Bundle) got).getInt("port") + "/", key = ((Bundle) got).getString("key"); s.put("manga", now); post(base + "options", new JSONObject().put("adult", m.optBoolean("adult")), key);
        // (By source: its list of the newest first, one question for all its works; then only those that stand in it.)
        LinkedHashMap<String, List<JSONObject>> by = new LinkedHashMap<>(); JSONArray l = m.getJSONArray("works"); for (int i = 0; i < l.length(); i++) { JSONObject x = l.getJSONObject(i); String src = x.optString("src"); if (!by.containsKey(src)) by.put(src, new ArrayList<>()); by.get(src).add(x); }
        List<String> order = new ArrayList<>(by.keySet()); JSONObject at = part(s, "sources"); java.util.Collections.sort(order, (a, b) -> Long.compare(at.optLong(a), at.optLong(b))); int sources = 0, works = 0; boolean any = false;
        for (String src : order) {
            if (stop || System.currentTimeMillis() > end || sources >= SOURCES || works >= WORKS) break; sources++; at.put(src, now); List<JSONObject> mine = by.get(src); Set<String> there = new HashSet<>();
            try {
                JSONArray items = new JSONObject(post(base + "latest", new JSONObject().put("sourceId", src).put("page", 1), key)).optJSONArray("items"); any = true; if (items != null) for (int i = 0; i < items.length(); i++) there.add(KtLookRules.tail(items.getJSONObject(i).optString("url")));
                List<String> urls = new ArrayList<>(); List<Long> when = new ArrayList<>(); for (JSONObject x : mine) { urls.add(x.optString("url")); when.add(asked.optLong(x.optString("id"))); }
                for (int i : KtLookRules.ask(urls, when, there, now, WORKS - works)) {
                    if (stop || System.currentTimeMillis() > end) break; JSONObject x = mine.get(i); works++; String a = post(base + "chapters", new JSONObject().put("sourceId", src).put("url", x.optString("url")), key); asked.put(x.optString("id"), now); JSONArray cs = a.trim().startsWith("[") ? new JSONArray(a) : new JSONObject(a).getJSONArray("items"); List<KtLookRules.Ch> list = new ArrayList<>();
                    for (int j = 0; j < cs.length(); j++) { JSONObject y = cs.getJSONObject(j); if ("locked".equals(y.optString("access"))) continue; String lang = y.optString("lang"); if (!lang.isEmpty() && !x.optString("lang").isEmpty() && !lang.split("-")[0].equalsIgnoreCase(x.optString("lang").split("-")[0])) continue; list.add(new KtLookRules.Ch(y.optString("url"), y.optString("name"), y.optDouble("number", -1), y.optLong("at"), y.optString("scanlator"), lang)); }
                    List<KtLookRules.Ch> f = KtLookRules.newer(Math.max(x.optDouble("top", 0), told.optDouble(x.optString("id"), 0)), list, now); if (f.isEmpty()) continue; told.put(x.optString("id"), f.get(f.size() - 1).n); JSONArray it = new JSONArray();
                    for (KtLookRules.Ch y : f) it.put(new JSONObject().put("k", "n:" + KtLookRules.num(y.n, new JSONObject())).put("n", y.n).put("url", y.url).put("src", src).put("name", y.name).put("lang", y.lang.isEmpty() ? x.optString("lang") : y.lang).put("group", y.group).put("date", y.at)); out.add(found(x, "chapters", now, it)); Thread.sleep(1200);
                }
            } catch (IOException | JSONException e) { /* refused, away, or it wants to see the reader: the app's own check says so */ }
            Thread.sleep(400);
        } return any;
    }
    /* ---------- the followed channels ---------- */
    /** Their newest videos, a few channels a round, those asked longest ago first (KtFollowRules). Nothing is downloaded here:
     *  Android lets no download begin from a check in the background, so that is for the app. */
    private boolean videos(Context c, JSONObject v, JSONObject asked, JSONObject told, List<JSONObject> out, long now, long end) throws JSONException {
        if (v == null) return false; boolean any = false, wifi = may(c, new JSONObject().put("net", "wifi"));
        for (JSONObject x : KtFollowRules.due(v.getJSONArray("list"), asked, now, PAGES)) {
            if (stop || KtNotify.front || System.currentTimeMillis() > end - 40_000) break; if (x.optBoolean("wifi") && !wifi) continue; String k = "v:" + x.optString("id"); asked.put(k, now);
            try {
                JSONArray had = told.optJSONArray(k); List<JSONObject> f = KtFollowRules.fresh(new JSONObject(KtVideo.info(c, x.optString("url"), true, "", ASKING, "1:30")), x, had); any = true; if (f.isEmpty()) continue; JSONArray items = new JSONArray(), t = new JSONArray();
                for (JSONObject y : f) { items.put(y); t.put(y.optString("k")); } if (had != null) for (int i = 0; i < had.length() && t.length() < 100; i++) t.put(had.optString(i)); told.put(k, t); out.add(found(v, "videos", now, items).put("f", x.optString("id")).put("from", x.optString("title")));
            } catch (Exception e) { android.util.Log.w("KtUpdateJob", "channel: " + e.getMessage()); }
        } return any;
    }
    /** The choices of that section, where they ask for more than the job itself waited for. */
    private static boolean may(Context c, JSONObject m) {
        String net = m.optString("net", "any"); if (!"any".equals(net)) { ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE); Network n = cm == null ? null : cm.getActiveNetwork(); NetworkCapabilities k = n == null ? null : cm.getNetworkCapabilities(n); if (k == null || ("wifi".equals(net) ? !k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !k.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) : !k.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))) return false; }
        if (m.optBoolean("charging")) { BatteryManager b = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE); if (b == null || !b.isCharging()) return false; } return true;
    }

    /* ---------- asking ---------- */
    private static String post(String url, JSONObject body, String key) throws IOException { return ask(url, body.toString(), key, 8 << 20); }
    private static String ask(String url, String body, String key, int most) throws IOException {
        HttpURLConnection h = key != null ? (HttpURLConnection) new URL(url).openConnection() : KrDoh.openFollowing(new URL(url)); try {
            h.setConnectTimeout(12000); h.setReadTimeout(key != null ? 45000 : 20000); h.setRequestProperty("Accept", "application/json"); if (key != null) h.setRequestProperty("X-Key", key);
            if (body != null) { h.setRequestMethod("POST"); h.setRequestProperty("Content-Type", "application/json"); h.setDoOutput(true); byte[] b = body.getBytes(StandardCharsets.UTF_8); h.setFixedLengthStreamingMode(b.length); h.getOutputStream().write(b); }
            if (h.getResponseCode() != 200) throw new IOException("answer " + h.getResponseCode()); ByteArrayOutputStream o = new ByteArrayOutputStream(); try (InputStream in = h.getInputStream()) { byte[] buf = new byte[16384]; int n; while ((n = in.read(buf)) > 0) { o.write(buf, 0, n); if (o.size() > most) throw new IOException("too long"); } } return new String(o.toByteArray(), StandardCharsets.UTF_8);
        } finally { h.disconnect(); }
    }
}
