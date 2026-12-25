package app.kurokawa.tools;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Everything the app puts among the phone's notifications, but for the running downloads (KtService) and the player: a
 * channel for each kind, one notice for each work with its cover, its chapters and its buttons, one that holds a kind's
 * together. What stands in them the page says (src/notify); with the app closed KtUpdateJob does, in the page's words.
 * What is pressed is kept until the page takes it: the page alone knows what a button does, so a link from outside names
 * at most a notice that stands there, and needs the secret the app made for its own.
 */
final class KtNotify {
    private KtNotify() {}
    /** The app's window is in front: it tells by itself. */
    static volatile boolean front = false;
    private static final String PREFS = "kt_notify", ID = "^[a-z]+\\.[A-Za-z0-9._:-]{1,120}$";
    private static final ScheduledExecutorService io = Executors.newSingleThreadScheduledExecutor((r) -> { Thread t = new Thread(r, "kt-notify"); t.setDaemon(true); return t; });
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static JSONObject obj(String s) { try { return new JSONObject(s == null ? "{}" : s); } catch (JSONException e) { return new JSONObject(); } }
    static JSONArray arr(String s) { try { return new JSONArray(s == null ? "[]" : s); } catch (JSONException e) { return new JSONArray(); } }

    /* ---------- the page's words and choices ---------- */
    static JSONObject said(Context c) { return obj(prefs(c).getString("words", null)); }
    static JSONObject words(Context c) {
        JSONObject w = said(c).optJSONObject("words"); if (w != null && w.has("doneOne")) return w; boolean ar = KtService.ar(c);
        // (Nothing was said yet: the app was never opened since it learned this.)
        try { return new JSONObject().put("doneOne", ar ? "اكتمل التنزيل" : "Download finished").put("doneN", ar ? "التنزيلات المكتملة: {n}" : "Downloads finished: {n}").put("failOne", ar ? "تعذر التنزيل" : "Download failed").put("failN", ar ? "التنزيلات الفاشلة: {n}" : "Downloads failed: {n}").put("open", ar ? "فتح" : "Open").put("folder", ar ? "فتح المجلد" : "Open folder").put("again", ar ? "إعادة المحاولة" : "Retry").put("more", ar ? "و{n} غيرها" : "and {n} more"); } catch (JSONException e) { return new JSONObject(); }
    }
    static void said(Context c, JSONObject s) { prefs(c).edit().putString("words", s.toString()).apply(); channels(c); }
    static boolean off(Context c, String kind) { JSONArray a = said(c).optJSONArray("off"); if (a != null) for (int i = 0; i < a.length(); i++) if (kind.equals(a.optString(i))) return true; return false; }
    static boolean quietNow(Context c) { JSONObject q = said(c).optJSONObject("quiet"); return q != null && KtLookRules.quiet(q.optBoolean("on"), q.optInt("from"), q.optInt("to"), KtLookRules.minuteOf(System.currentTimeMillis(), TimeZone.getDefault())); }
    /** The day's one time, or -1. */
    static int digest(Context c) { JSONObject d = said(c).optJSONObject("digest"); return d != null && d.optBoolean("on") ? d.optInt("at") : -1; }

    /* ---------- channels ---------- */
    private static final String[][] CH = { /* kind, channel, group, name before the page said one: English, Arabic */
        { "chapters", "kt_new_chapters", "library", "New chapters", "الفصول الجديدة" }, { "episodes", "kt_new_episodes", "library", "New episodes", "الحلقات الجديدة" },
        { "videos", "kt_new_videos", "library", "New videos", "المقاطع الجديدة" },
        { "running", KtService.CH_RUN, "downloads", "Downloads in progress", "التنزيلات الجارية" }, { "done", KtService.CH_DONE, "downloads", "Finished downloads", "التنزيلات المكتملة" }, { "failed", "kt_failed", "downloads", "Failed downloads", "التنزيلات الفاشلة" }, { "site", "kt_sites", "downloads", "Sites waiting for you", "مواقع في انتظارك" },
        { "lists", "kt_lists", "app", "Lists and tracking", "القوائم والتتبع" }, { "app", "kt_app", "app", "App updates", "تحديثات التطبيق" } };
    static String channel(String kind) { for (String[] x : CH) if (x[0].equals(kind)) return x[1]; return "kt_app"; }
    private static String nameOf(Context c, String[] x) { JSONObject n = said(c).optJSONObject("names"); String s = n == null ? "" : n.optString(x[0]); return !s.isEmpty() ? s : KtService.ar(c) ? x[4] : x[3]; }
    static String name(Context c, String kind) { for (String[] x : CH) if (x[0].equals(kind)) return nameOf(c, x); return ""; }
    /** All of them, so that each can be set in the phone's settings before its first notice. (Made again it only takes the
     *  new name: what the person set in the phone stays.) */
    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return; NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); if (nm == null) return;
        try {
            JSONObject g = said(c).optJSONObject("groups"); boolean ar = KtService.ar(c); String[][] groups = { { "library", "Library", "المكتبة" }, { "downloads", "Downloads", "التنزيلات" }, { "app", "App", "التطبيق" } };
            for (String[] x : groups) { String s = g == null ? "" : g.optString(x[0]); nm.createNotificationChannelGroup(new NotificationChannelGroup("kt_g_" + x[0], !s.isEmpty() ? s : ar ? x[2] : x[1])); }
            for (String[] x : CH) {
                boolean low = "running".equals(x[0]) || "lists".equals(x[0]); NotificationChannel h = new NotificationChannel(x[1], nameOf(c, x), low ? NotificationManager.IMPORTANCE_LOW : NotificationManager.IMPORTANCE_DEFAULT);
                h.setGroup("kt_g_" + x[2]); h.setShowBadge(!"running".equals(x[0])); if (low) { h.setSound(null, null); h.enableVibration(false); } nm.createNotificationChannel(h);
            }
        } catch (Throwable ignored) {}
    }
    /** Allowed at all, and the kinds switched off in the phone's own settings. */
    static JSONObject state(Context c) throws JSONException {
        channels(c); JSONArray no = new JSONArray(); NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) for (String[] x : CH) { NotificationChannel h = nm.getNotificationChannel(x[1]); if (h == null) continue; NotificationChannelGroup g = Build.VERSION.SDK_INT >= 28 && h.getGroup() != null ? nm.getNotificationChannelGroup(h.getGroup()) : null; if (h.getImportance() == NotificationManager.IMPORTANCE_NONE || (g != null && Build.VERSION.SDK_INT >= 28 && g.isBlocked())) no.put(x[0]); }
        return new JSONObject().put("granted", NotificationManagerCompat.from(c).areNotificationsEnabled()).put("blocked", no);
    }
    static void settings(Context c, String kind) {
        Intent i = kind != null && Build.VERSION.SDK_INT >= 26 ? new Intent("android.settings.CHANNEL_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.CHANNEL_ID", channel(kind)) : new Intent("android.settings.APP_NOTIFICATION_SETTINGS");
        i.putExtra("android.provider.extra.APP_PACKAGE", c.getPackageName()).putExtra("app_package", c.getPackageName()).putExtra("app_uid", c.getApplicationInfo().uid).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { c.startActivity(i); } catch (Throwable e) { try { c.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.fromParts("package", c.getPackageName(), null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Throwable ignored) {} }
    }

    /* ---------- shown, and taken away ---------- */
    static void show(Context c, JSONObject batch, Runnable then) { final Context a = c.getApplicationContext(); io.execute(() -> { try { put(a, batch); } catch (Throwable e) { android.util.Log.w("KtNotify", "show", e); } if (then != null) then.run(); }); }
    static void gone(Context c, JSONArray ids, Runnable then) { final Context a = c.getApplicationContext(); io.execute(() -> { try { drop(a, ids); } catch (Throwable e) { android.util.Log.w("KtNotify", "gone", e); } if (then != null) then.run(); }); }
    /** Notices of ours that stand there now: their ids. (Empty before Android tells.) */
    private static Set<String> standing(Context c) { Set<String> s = new HashSet<>(); try { NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); for (StatusBarNotification x : nm.getActiveNotifications()) if (x.getTag() != null && x.getTag().matches(ID)) s.add(x.getTag()); } catch (Throwable ignored) {} return s; }
    private static final int NOTE = 8500;
    private static void drop(Context c, JSONArray ids) throws JSONException {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c); JSONObject st = obj(prefs(c).getString("stand", null)); Set<String> now = standing(c);
        for (int i = 0; i < ids.length(); i++) { String id = ids.optString(i); if (id.endsWith("*")) { String p = id.substring(0, id.length() - 1); for (String x : now) if (x.startsWith(p)) { nm.cancel(x, NOTE); st.remove(x); } } else if (id.matches(ID)) { nm.cancel(id, NOTE); st.remove(id); } }
        prefs(c).edit().putString("stand", st.toString()).apply();
    }
    /** All of one kind as it stands from now on. What of it was there and is not in it any more goes. */
    private static void put(Context c, JSONObject b) throws JSONException {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c); if (!nm.areNotificationsEnabled()) return; channels(c);
        String kind = b.optString("kind"); JSONArray notes = b.optJSONArray("notes"); if (notes == null) notes = new JSONArray(); JSONObject sum = b.optJSONObject("sum"); boolean lock = b.optBoolean("lock");
        JSONObject st = obj(prefs(c).getString("stand", null)); Set<String> now = standing(c), keep = new HashSet<>(); boolean ring = b.optBoolean("ring");
        for (int i = 0; i < notes.length(); i++) keep.add(notes.getJSONObject(i).optString("id")); if (sum != null) keep.add(sum.optString("id"));
        for (String id : now) if (id.startsWith(kind + ".") && !keep.contains(id)) { nm.cancel(id, NOTE); st.remove(id); }
        // (The very same thing shown a moment ago, by the phone while the page was asleep: it does not ring twice.)
        if (ring) { boolean same = notes.length() > 0; for (int i = 0; i < notes.length(); i++) { JSONObject n = notes.getJSONObject(i), was = st.optJSONObject(n.optString("id")); if (was == null || !now.contains(n.optString("id")) || !was.optString("text").equals(n.optString("text")) || System.currentTimeMillis() - was.optLong("put") > 30 * 60000L) same = false; } if (same) ring = false; }
        // (Names kept off a locked screen: the works' own notices are not on it at all, one with a number stands for them.)
        boolean group = sum != null || (lock && notes.length() > 0 && KtLookRules.daily(kind)); Map<String, Bitmap> pics = covers(notes); boolean silent = b.optBoolean("silent");
        for (int i = 0; i < notes.length(); i++) {
            JSONObject n = notes.getJSONObject(i); String id = n.optString("id"); if (!id.matches(ID)) continue;
            nm.notify(id, NOTE, one(c, kind, n, pics.get(id), group, ring && !group, silent, lock).build()); st.put(id, new JSONObject(n.toString()).put("put", System.currentTimeMillis()));
        }
        if (group) { JSONObject s = sum != null ? sum : new JSONObject().put("id", kind + ".sum").put("title", name(c, kind)).put("text", notes.getJSONObject(0).optString("pub")).put("pub", notes.getJSONObject(0).optString("pub")).put("at", notes.getJSONObject(0).optLong("at")); nm.notify(s.optString("id"), NOTE, sum(c, kind, s, notes.length(), ring, silent, lock).build()); if (sum != null) st.put(sum.optString("id"), new JSONObject(sum.toString()).put("alone", notes.length() == 0)); }
        prefs(c).edit().putString("stand", st.toString()).apply();
    }
    private static int icon(Context c, String kind) {
        if ("done".equals(kind)) return android.R.drawable.stat_sys_download_done; if ("failed".equals(kind) || "site".equals(kind)) return android.R.drawable.stat_notify_error;
        // (Written by overlay.mjs: an open book in one colour.)
        int r = c.getResources().getIdentifier("kt_note", "drawable", c.getPackageName()); return r != 0 ? r : android.R.drawable.stat_notify_more;
    }
    private static NotificationCompat.Builder base(Context c, String kind, JSONObject n, boolean ring, boolean silent) {
        NotificationCompat.Builder x = new NotificationCompat.Builder(c, channel(kind)).setSmallIcon(icon(c, kind)).setContentTitle(n.optString("title")).setContentText(n.optString("text")).setAutoCancel(true).setOnlyAlertOnce(!ring).setShowWhen(true).setWhen(n.optLong("at", System.currentTimeMillis()))
            .setPriority("lists".equals(kind) ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_DEFAULT).setCategory(KtLookRules.daily(kind) ? NotificationCompat.CATEGORY_RECOMMENDATION : NotificationCompat.CATEGORY_STATUS).setContentIntent(press(c, n.optString("id"), "open")).setDeleteIntent(sent(c, n.optString("id"), "away"));
        if (silent || !ring) x.setSilent(true); return x;
    }
    private static NotificationCompat.Builder one(Context c, String kind, JSONObject n, Bitmap pic, boolean group, boolean ring, boolean silent, boolean lock) {
        NotificationCompat.Builder x = base(c, kind, n, ring, silent); x.setStyle(new NotificationCompat.BigTextStyle().bigText(n.optString("text"))); if (pic != null) x.setLargeIcon(pic); if (group) x.setGroup("kt." + kind).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_SUMMARY);
        if (lock) x.setVisibility(NotificationCompat.VISIBILITY_SECRET); JSONArray acts = n.optJSONArray("acts"); buttons(c, x, n.optString("id"), acts, kind); return x;
    }
    private static NotificationCompat.Builder sum(Context c, String kind, JSONObject s, int notes, boolean ring, boolean silent, boolean lock) {
        NotificationCompat.Builder x = base(c, kind, s, ring, silent).setGroup("kt." + kind).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_SUMMARY).setGroupSummary(notes > 0); JSONArray lines = s.optJSONArray("lines");
        if (lock) x.setContentText(s.optString("pub")).setVisibility(NotificationCompat.VISIBILITY_PUBLIC); else if (lines != null && lines.length() > 0) { NotificationCompat.InboxStyle st = new NotificationCompat.InboxStyle(); for (int i = 0; i < lines.length(); i++) st.addLine(lines.optString(i)); x.setStyle(st); }
        if (s.optInt("count") > 1) x.setNumber(s.optInt("count")); buttons(c, x, s.optString("id"), s.optJSONArray("acts"), kind); return x;
    }
    /** Three buttons is what the phone shows; a fourth goes where it has a place of its own for one (Android 10 and later). */
    private static void buttons(Context c, NotificationCompat.Builder x, String id, JSONArray acts, String kind) {
        if (acts == null) return; int shown = 0; for (int i = 0; i < acts.length() && i < 4; i++) {
            JSONObject a = acts.optJSONObject(i); if (a == null) continue; String act = a.optString("id"), label = a.optString("label"); PendingIntent p = "markRead".equals(act) || "later".equals(act) ? sent(c, id, act) : press(c, id, act);
            if (shown < 3) { x.addAction(new NotificationCompat.Action.Builder(0, label, p).setSemanticAction("markRead".equals(act) ? NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ : NotificationCompat.Action.SEMANTIC_ACTION_NONE).build()); shown++; }
            else if (Build.VERSION.SDK_INT >= 29) x.addAction(new NotificationCompat.Action.Builder(icon(c, kind), label, p).setContextual(true).build());
        }
    }

    /* ---------- covers ---------- */
    private static final Map<String, Bitmap> had = new LinkedHashMap<String, Bitmap>(16, 0.75f, true) { @Override protected boolean removeEldestEntry(Map.Entry<String, Bitmap> e) { return size() > 12; } };
    /** Side by side, four seconds for all of them; a notice does not wait longer for its picture. */
    private static Map<String, Bitmap> covers(JSONArray notes) {
        Map<String, Bitmap> out = new java.util.HashMap<>(); List<Future<?>> l = new ArrayList<>(); ExecutorService x = Executors.newFixedThreadPool(3); final Map<String, Bitmap> got = new java.util.concurrent.ConcurrentHashMap<>();
        for (int i = 0; i < notes.length(); i++) { JSONObject n = notes.optJSONObject(i); if (n == null) continue; final String id = n.optString("id"), u = n.optString("pic"); if (!u.startsWith("https://")) continue; Bitmap b; synchronized (had) { b = had.get(u); } if (b != null) { got.put(id, b); continue; } l.add(x.submit(() -> { Bitmap p = cover(u); if (p != null) { synchronized (had) { had.put(u, p); } got.put(id, p); } })); }
        long end = System.currentTimeMillis() + 4000; for (Future<?> f : l) try { f.get(Math.max(1, end - System.currentTimeMillis()), TimeUnit.MILLISECONDS); } catch (Throwable ignored) {} x.shutdownNow(); out.putAll(got); return out;
    }
    private static Bitmap cover(String u) {
        HttpURLConnection h = null; try {
            h = KrDoh.openFollowing(new URL(u)); h.setConnectTimeout(3000); h.setReadTimeout(3000); h.setRequestProperty("Accept", "image/*"); if (h.getResponseCode() != 200) return null; ByteArrayOutputStream o = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) { byte[] buf = new byte[16384]; int n; while ((n = in.read(buf)) > 0) { o.write(buf, 0, n); if (o.size() > 6 << 20) return null; } } byte[] d = o.toByteArray();
            BitmapFactory.Options q = new BitmapFactory.Options(); q.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(d, 0, d.length, q); if (q.outWidth <= 0) return null; int s = 1; while (Math.min(q.outWidth, q.outHeight) / (s * 2) >= 256) s *= 2;
            q = new BitmapFactory.Options(); q.inSampleSize = s; Bitmap b = BitmapFactory.decodeByteArray(d, 0, d.length, q); if (b == null) return null; int side = Math.min(b.getWidth(), b.getHeight()); return Bitmap.createBitmap(b, (b.getWidth() - side) / 2, (b.getHeight() - side) / 5, side, side);
        } catch (Throwable e) { return null; } finally { if (h != null) h.disconnect(); }
    }
    private static volatile boolean wired = false;
    /** The names of sites are looked up the way the person chose in the app; without its page that is read here. */
    static void wire(Context c) {
        if (c == null || wired || KtPlugin.engineIfAny() != null) return; wired = true;
        try { SharedPreferences sp = c.getSharedPreferences("kt", Context.MODE_PRIVATE); KrDoh.provider = sp.getString("doh", "off"); KrDoh.browserProvider = sp.getString("dohBrowser", "off"); KrDoh.split = sp.getString("dohSplit", "auto"); KrDoh.allowSystem = sp.getBoolean("dohSystem", false); final android.net.ConnectivityManager cm = (android.net.ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE); if (cm != null) KrDoh.metered = cm::isActiveNetworkMetered; } catch (Throwable ignored) {}
    }

    /* ---------- what is pressed ---------- */
    private static String key(Context c) { SharedPreferences p = prefs(c); String k = p.getString("k", null); if (k == null) { byte[] b = new byte[16]; new java.security.SecureRandom().nextBytes(b); StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format(java.util.Locale.ROOT, "%02x", x)); k = s.toString(); p.edit().putString("k", k).commit(); } return k; }
    private static Uri link(Context c, String id, String act) { return Uri.parse("kurokawatools://note/" + id + "/" + act + "?k=" + key(c)); }
    /** Opens the app at it. */
    private static PendingIntent press(Context c, String id, String act) { return PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, link(c, id, act), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    /** Done where the person is, without opening the app. */
    private static PendingIntent sent(Context c, String id, String act) { return PendingIntent.getBroadcast(c, 0, new Intent(Intent.ACTION_VIEW, link(c, id, act), c, Press.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    public static class Press extends BroadcastReceiver { @Override public void onReceive(Context c, Intent i) { if (i == null) return; if (KtChapterLook.STOP.equals(i.getAction())) { KtChapterLook.cancel(); return; } if (CHAPTERS.equals(i.getAction())) { final PendingResult w = goAsync(); chapters(c.getApplicationContext(), i.getIntExtra("ready", 0), i.getIntExtra("failed", 0), i.getIntExtra("site", 0)); /* (Downloads wait four seconds for each other.) */ io.schedule(w::finish, 6, TimeUnit.SECONDS); return; } final PendingResult r = goAsync(); if (!pressed(c.getApplicationContext(), i.getData(), r::finish)) r.finish(); } }
    /** One of our own links, by its secret: kept for the page, and the notice goes. Answers whether it was one. */
    static boolean pressed(Context c, Uri u, Runnable then) {
        if (u == null || !"kurokawatools".equals(u.getScheme()) || !"note".equals(u.getHost())) return false; List<String> p = u.getPathSegments(); String id = p.size() == 2 ? p.get(0) : "", act = p.size() == 2 ? p.get(1) : "";
        if (!id.matches(ID) || !act.matches("^[a-zA-Z]{2,12}$") || !key(c).equals(u.getQueryParameter("k"))) { if (then != null) then.run(); return true; }
        final long at = System.currentTimeMillis(); final Context a = c.getApplicationContext();
        io.execute(() -> { try {
            JSONObject st = obj(prefs(a).getString("stand", null)), was = st.optJSONObject(id);
            synchronized (KtNotify.class) { JSONArray l = arr(prefs(a).getString("acts", null)); l.put(new JSONObject().put("id", id).put("act", act).put("at", at)); while (l.length() > 60) l.remove(0); prefs(a).edit().putString("acts", l.toString()).commit(); }
            // («Later» holds with the app closed too; an open page sets its own time over it.)
            if ("later".equals(act) && was != null) again(a, id, was, at + 3 * KtLookRules.HOUR);
            if (!"away".equals(act)) drop(a, new JSONArray().put(id.endsWith(".sum") ? id.substring(0, id.length() - 3) + "*" : id)); else { st.remove(id); prefs(a).edit().putString("stand", st.toString()).apply(); }
            KtPlugin.tell("noteAct");
        } catch (Throwable e) { android.util.Log.w("KtNotify", "press", e); } finally { if (then != null) then.run(); } }); return true;
    }
    /** What was pressed, swiped away, and shown at its time without the page, since the last time this was asked. */
    static synchronized JSONObject take(Context c) throws JSONException {
        JSONArray acts = arr(prefs(c).getString("acts", null)), taps = new JSONArray(), away = new JSONArray(); for (int i = 0; i < acts.length(); i++) { JSONObject a = acts.optJSONObject(i); if (a == null) continue; if ("away".equals(a.optString("act"))) away.put(a.optString("id")); else taps.put(a); }
        JSONObject r = new JSONObject().put("taps", taps).put("away", away).put("shown", arr(prefs(c).getString("shown", null))); prefs(c).edit().remove("acts").remove("shown").commit(); return r;
    }

    /* ---------- at a time to come ---------- */
    private static void again(Context c, String id, JSONObject n, long at) throws JSONException { String kind = id.substring(0, id.indexOf('.')); boolean sum = n.has("works"); JSONObject b = new JSONObject().put("kind", kind).put("ring", true).put("silent", false).put("lock", said(c).optBoolean("lock")).put("notes", sum ? new JSONArray() : new JSONArray().put(n)).put("sum", sum ? n : JSONObject.NULL); JSONArray l = arr(prefs(c).getString("later", null)); l.put(new JSONObject().put("at", at).put("batch", b)); later(c, l); }
    /** All that is to be shown later, each time anew. */
    static synchronized void later(Context c, JSONArray list) { prefs(c).edit().putString("later", list.toString()).commit(); KtUpdateJob.later(c, first(list)); }
    private static long first(JSONArray l) { long at = 0; for (int i = 0; i < l.length(); i++) { long x = l.optJSONObject(i) == null ? 0 : l.optJSONObject(i).optLong("at"); if (x > 0 && (at == 0 || x < at)) at = x; } return at; }
    /** Shows what is due; at the day's one time what the page and what the phone found, a kind as one. (With the app in
     *  front its page does it.) */
    static void showDue(Context c) throws JSONException {
        long now = System.currentTimeMillis(); if (front) return; JSONArray left = new JSONArray(); Map<String, JSONObject> day = new LinkedHashMap<>(); Map<String, List<JSONObject>> works = new LinkedHashMap<>(); List<JSONObject> sums = new ArrayList<>(); JSONObject w = words(c);
        synchronized (KtNotify.class) {
            JSONArray l = arr(prefs(c).getString("later", null)), ids = arr(prefs(c).getString("shown", null));
            for (int i = 0; i < l.length(); i++) {
                JSONObject x = l.optJSONObject(i), b = x == null ? null : x.optJSONObject("batch"); if (b == null) continue; if (x.optLong("at") > now + 60000) { left.put(x); continue; } String k = b.optString("kind"); if (off(c, k)) continue;
                JSONArray n = b.optJSONArray("notes"), own = x.optJSONArray("ids"); if (own != null) for (int j = 0; j < own.length(); j++) ids.put(own.optString(j)); if (n != null) for (int j = 0; j < n.length(); j++) ids.put(n.getJSONObject(j).optString("id"));
                if (x.optBoolean("day")) day.put(k, day.containsKey(k) ? KtLookRules.both(day.get(k), b, w, name(c, k)) : b); else if (n != null && n.length() > 0) { if (!works.containsKey(k)) works.put(k, new ArrayList<>()); for (int j = 0; j < n.length(); j++) works.get(k).add(n.getJSONObject(j)); } else sums.add(b);
            }
            prefs(c).edit().putString("later", left.toString()).putString("shown", ids.toString()).commit();
        }
        boolean silent = quietNow(c); for (JSONObject b : day.values()) put(c, b.put("silent", silent)); for (JSONObject b : sums) put(c, b.put("silent", silent)); for (Map.Entry<String, List<JSONObject>> e : works.entrySet()) bring(c, e.getKey(), e.getValue()); KtUpdateJob.later(c, first(left));
    }

    /* ---------- what the phone finds or knows by itself ---------- */
    /** News of works, found with the app closed. `list`: notices with their id, title, words, picture and buttons. */
    static void news(Context c, String kind, List<JSONObject> list) throws JSONException {
        if (list.isEmpty()) return; JSONObject s = said(c), w = words(c); String where = KtLookRules.where(kind, front, false, false, NotificationManagerCompat.from(c).areNotificationsEnabled(), false, off(c, kind), digest(c) >= 0); boolean hide = s.optBoolean("hide"), lock = s.optBoolean("lock"); long now = System.currentTimeMillis();
        if ("wait".equals(where)) { JSONArray ids = new JSONArray(); for (JSONObject n : list) ids.put(n.optString("id")); JSONObject b = KtLookRules.batch(kind, list, w, name(c, kind), true, false, hide, lock, true, now); synchronized (KtNotify.class) { JSONArray l = arr(prefs(c).getString("later", null)); l.put(new JSONObject().put("at", KtLookRules.nextAt(digest(c), now, TimeZone.getDefault())).put("day", true).put("ids", ids).put("batch", b)); later(c, l); } return; }
        if ("system".equals(where)) bring(c, kind, list);
    }
    /** These, beside what stands there of their kind already. */
    private static void bring(Context c, String kind, List<JSONObject> list) throws JSONException {
        JSONObject s = said(c), w = words(c); boolean hide = s.optBoolean("hide"), lock = s.optBoolean("lock"); long now = System.currentTimeMillis(); JSONObject st = obj(prefs(c).getString("stand", null)); Set<String> there = standing(c); LinkedHashMap<String, JSONObject> all = new LinkedHashMap<>();
        JSONObject one = there.contains(kind + ".sum") ? st.optJSONObject(kind + ".sum") : null;
        if (one != null && one.optBoolean("alone")) { put(c, KtLookRules.both(new JSONObject().put("kind", kind).put("sum", one), KtLookRules.batch(kind, list, w, name(c, kind), true, quietNow(c), hide, lock, true, now), w, name(c, kind))); return; }
        for (JSONObject n : list) { JSONObject old = there.contains(n.optString("id")) ? st.optJSONObject(n.optString("id")) : null; all.put(n.optString("id"), KtLookRules.join(old, n, w)); }
        for (String id : there) if (id.startsWith(kind + ".") && !id.endsWith(".sum") && !all.containsKey(id) && st.optJSONObject(id) != null) all.put(id, st.optJSONObject(id));
        put(c, KtLookRules.batch(kind, new ArrayList<>(all.values()), w, name(c, kind), true, quietNow(c), hide, lock, false, now));
    }
    private static final List<String[]> ended = new ArrayList<>(); private static Future<?> soon;
    /** A download of the person's ended while the app is not in front (in front its page says it). A few that end together
     *  are one sound and one group. (`KtService.finished` calls this; stream-made and prefetched ones never come here.) */
    static void download(Context c, String id, String name, boolean ok, String why) {
        if (front || off(c, ok ? "done" : "failed")) return; final Context a = c.getApplicationContext();
        synchronized (ended) { ended.add(new String[] { id == null ? "x" + Math.abs(name.hashCode()) : id, name, ok ? "1" : "", why == null ? "" : why }); if (soon != null) soon.cancel(false); soon = io.schedule(() -> { try { downloads(a); } catch (Throwable e) { android.util.Log.w("KtNotify", "downloads", e); } }, ended.size() > 20 ? 0 : 4, TimeUnit.SECONDS); }
    }
    /** The queue of chapters stands still (KtMangaJobs, in the engine's process): what came, what failed, and how many of
     *  them wait for a site that wants to see the reader first. Its page is never opened from here. */
    static final String CHAPTERS = "app.kurokawa.tools.CHAPTERS_ENDED";
    static void chapters(Context c, int ready, int failed, int site) {
        if (front) return; JSONObject w = words(c); if (ready > 0) download(c, "manga-done", many(c, w, true, ready), true, null); if (failed > 0) download(c, "manga-failed", many(c, w, false, failed), false, null);
        if (site > 0) io.execute(() -> { try {
            if (!"system".equals(KtLookRules.where("site", front, false, false, NotificationManagerCompat.from(c).areNotificationsEnabled(), false, off(c, "site"), false))) return; String name = name(c, "site"), text = w.optString("site");
            JSONObject n = new JSONObject().put("id", "site.manga").put("kind", "site").put("title", name).put("text", !text.isEmpty() ? text : KtService.ar(c) ? "يطلب الموقع اجتياز التحقق أولًا." : "The site wants you to pass its check first.").put("pub", name).put("at", System.currentTimeMillis());
            put(c, new JSONObject().put("kind", "site").put("notes", new JSONArray().put(n)).put("ring", true).put("silent", quietNow(c)).put("lock", said(c).optBoolean("lock")));
        } catch (Throwable e) { android.util.Log.w("KtNotify", "site", e); } });
    }
    private static String many(Context c, JSONObject w, boolean ok, int n) { String s = w.optString(ok ? "chaptersDone" : "chaptersFailed"); return s.isEmpty() ? KtMangaJobs.said(c, ok, n) : KtLookRules.fill(s, "n", KtLookRules.num(n, w)); }
    private static void downloads(Context c) throws JSONException {
        List<String[]> l; synchronized (ended) { l = new ArrayList<>(ended); ended.clear(); } if (l.isEmpty()) return; NotificationManagerCompat nm = NotificationManagerCompat.from(c); if (!nm.areNotificationsEnabled()) return; channels(c);
        JSONObject w = words(c), st = obj(prefs(c).getString("stand", null)); boolean hide = said(c).optBoolean("hide"), lock = said(c).optBoolean("lock"), silent = quietNow(c); Set<String> there = standing(c); long now = System.currentTimeMillis();
        for (String kind : new String[] { "done", "failed" }) {
            boolean ok = "done".equals(kind); LinkedHashMap<String, JSONObject> all = new LinkedHashMap<>(); int fresh = 0;
            for (String[] x : l) if (ok != x[2].isEmpty()) { fresh++; String id = "task." + x[0].replaceAll("[^A-Za-z0-9._:-]", "-"); if (id.length() > 120) id = id.substring(0, 120); JSONObject act = new JSONObject().put("id", ok ? "folder" : "again").put("label", w.optString(ok ? "folder" : "again")); all.put(id, new JSONObject().put("id", id).put("kind", kind).put("title", w.optString(ok ? "doneOne" : "failOne")).put("text", hide ? "" : KtLookRules.iso(x[1]) + (x[3].isEmpty() ? "" : " · " + x[3])).put("at", now).put("acts", "manga-done".equals(x[0]) ? new JSONArray() : new JSONArray().put(act))); }
            if (fresh == 0) continue; int news = all.size(); for (String id : there) if (id.startsWith("task.") && !all.containsKey(id) && st.optJSONObject(id) != null && kind.equals(st.optJSONObject(id).optString("kind"))) all.put(id, st.optJSONObject(id));
            boolean many = all.size() > 1; int i = 0; for (Map.Entry<String, JSONObject> e : all.entrySet()) { boolean isNew = i++ < news; st.put(e.getKey(), e.getValue()); if (hide && many) nm.cancel(e.getKey(), NOTE); else nm.notify(e.getKey(), NOTE, one(c, kind, e.getValue(), null, many, isNew && !many, silent, lock).build()); }
            if (many) { JSONArray lines = new JSONArray(); int k = 0; if (!hide) for (JSONObject n : all.values()) if (k++ < KtLookRules.LINES) lines.put(n.optString("text")); if (!hide && all.size() > KtLookRules.LINES) lines.put(KtLookRules.fill(w.optString("more"), "n", KtLookRules.num(all.size() - KtLookRules.LINES, w))); String t = KtLookRules.fill(w.optString(ok ? "doneN" : "failN"), "n", KtLookRules.num(all.size(), w)); nm.notify("task.sum-" + kind, NOTE, sum(c, kind, new JSONObject().put("id", "task.sum-" + kind).put("title", t).put("text", lines.length() > 0 ? lines.optString(0) : "").put("pub", t).put("lines", lines).put("at", now), hide ? 0 : all.size(), true, silent, lock).build()); }
        }
        prefs(c).edit().putString("stand", st.toString()).apply();
    }
}
