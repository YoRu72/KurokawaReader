package app.kurokawa.tools;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * New chapters looked for while the app is closed: a job of its own, planned for the moment the next round is due and
 * started by Android when the network, the charger and the battery are as the reader wants them; ended as soon as they are
 * not, or the app is opened, and gone on with later. The round itself is KtChapterRound; here are its questions to the
 * engine's process, what it keeps (the lines for the page in `round.jsonl`, how far it is in `chapters.json`), and the one
 * notification that shows how far it is — when it takes long, or the reader began it and left the app. It is let go by
 * Android and not by us: no service in the foreground, no lock of our own, no alarm.
 * After Mihon's LibraryUpdateJob and LibraryUpdateNotifier.kt (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright
 * © 2015 Javier Tomás, © 2024 Mihon Open Source Project, Apache License 2.0 (NOTICE.md). Changed: JobScheduler itself, a
 * job for the moment it is due in place of a period, no foreground service, a round that goes on where it was cut.
 */
final class KtChapterLook {
    private KtChapterLook() {}
    static final int JOB = 8403; static final String STOP = "app.kurokawa.tools.CHAPTERS_STOP"; private static final String NOTE = "look.running";
    /** A job's time is ten minutes; a round shows itself after so long; what is kept is written down so often; lines longer than this in all are left out, to be asked for again. */
    private static final long BUDGET = 8 * KtLookRules.MIN, SLOW = 20_000, KEEP = 10_000, MOST = 6 << 20, GAP = 800;
    /** `runs`: a round goes on; `ends`: Android wants its time back; `byHim`: he stopped it. */
    private static volatile boolean runs, ends, byHim; private static volatile Thread main; private static final Set<HttpURLConnection> asking = ConcurrentHashMap.newKeySet();

    /* ---------- planned ---------- */
    private static File file(Context c, String name) { return new File(KtUpdateJob.dir(c), name); }
    private static JSONObject kept(Context c, String name) { return KtNotify.obj(KtUpdateJob.read(file(c, name))); }
    private static JSONObject stateFor(Context c, String profile) throws JSONException { JSONObject s = kept(c, "chapters.json"); return s.optString("profile").equals(profile) ? s : new JSONObject().put("profile", profile); }
    /** What to look after from now on, or null: nothing. */
    static void plan(Context c, JSONObject p) throws JSONException { if (p == null) { file(c, "plan.json").delete(); if (!runs) file(c, "round.jsonl").delete(); } else KtUpdateJob.write(file(c, "plan.json"), p.toString()); if (!runs) next(c, 0); }
    /** Planned for when it is due, `least` milliseconds from now; not anew where nothing about it has changed. */
    private static void next(Context c, long least) throws JSONException {
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE); if (s == null) return; JSONObject p = kept(c, "plan.json"); long now = System.currentTimeMillis(), at = p.has("works") ? KtChapterRound.next(p, stateFor(c, p.optString("profile")), now) : 0; if (at <= 0) { s.cancel(JOB); return; }
        boolean hand = hand(p); String net = hand ? "any" : p.optString("net", "any"); boolean charging = !hand && p.optBoolean("charging"), battery = !hand && p.optBoolean("battery", true); long in = Math.max(at - now, Math.max(1000, least)); String sign = (now + in) / (5 * KtLookRules.MIN) + net + charging + battery; JobInfo had = s.getPendingJob(JOB); if (had != null && sign.equals(had.getExtras().getString("sign"))) return;
        PersistableBundle x = new PersistableBundle(); x.putString("sign", sign); JobInfo.Builder b = new JobInfo.Builder(JOB, new ComponentName(c, KtUpdateJob.class)).setMinimumLatency(in).setPersisted(true).setExtras(x).setBackoffCriteria(10 * KtLookRules.MIN, JobInfo.BACKOFF_POLICY_LINEAR); KtUpdateJob.needs(b, net, charging, battery);
        try { s.schedule(b.build()); } catch (Throwable e) { android.util.Log.w("KtChapterLook", "plan", e); }
    }
    /** He began it himself, and it is still to be ended. */
    private static boolean hand(JSONObject p) { JSONObject go = p.optJSONObject("go"); return go != null && "user".equals(go.optString("by")); }
    /** When the phone looked last, and will again; whether it does now. */
    static JSONObject state(Context c) throws JSONException { JSONObject p = kept(c, "plan.json"), s = kept(c, "chapters.json"), t = s.optJSONObject("turn"), r = new JSONObject().put("runs", runs); if (t != null) r.put("last", t.optLong("ended", t.optLong("began"))); if (p.has("works") && p.optInt("every") > 0) r.put("next", KtChapterRound.next(p, stateFor(c, p.optString("profile")), System.currentTimeMillis())); return r; }

    /* ---------- run ---------- */
    static void start(JobService job, JobParameters p) {
        final Context c = job.getApplicationContext(); ends = byHim = false; new Thread(() -> {
            boolean again = false; try { android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND); again = !look(c); } catch (Throwable e) { android.util.Log.w("KtChapterLook", "run", e); }
            // (Android ended it itself: it starts it again by itself, too.)
            if (ends) return; job.jobFinished(p, again && !KtNotify.front); if (!again || KtNotify.front) try { next(c, KtNotify.front ? 30 * KtLookRules.MIN : 0); } catch (Throwable e) { android.util.Log.w("KtChapterLook", "next", e); }
        }, "kt-chapters").start();
    }
    static void end() { if (runs) { ends = true; halt(); } }
    /** He pressed «Stop» on the notification: over, and not gone on with. */
    static void cancel() { if (runs) { byHim = true; halt(); } }
    /** The app is opened: its own clock looks from here on. */
    static void front() { if (runs) halt(); }
    /** A round goes on: the part that asks is not let go in its middle, though nobody sees the app (KtManga.letGo). */
    static boolean busy() { return runs; }
    /** (The answers under way are not waited for.) */
    private static void halt() { new Thread(() -> { for (HttpURLConnection h : asking) try { h.disconnect(); } catch (RuntimeException ignored) { /* it was over */ } }, "kt-halt").start(); }

    /** True: nothing is left to do for now. */
    private static boolean look(Context c) throws Exception {
        synchronized (KtChapterLook.class) { if (runs) return true; runs = true; } boolean mine = false; Round r = null; try {
            JSONObject p = kept(c, "plan.json"); if (KtNotify.front || !p.has("works")) return true; JSONObject s = stateFor(c, p.optString("profile")); if (KtChapterRound.turn(p, s, System.currentTimeMillis()) == null) return true; if (!hand(p) && !KtUpdateJob.may(c, p)) return false;
            // (Told before this version: by the one state all of it had.)
            JSONObject told = s.optJSONObject("told"); if (told == null) { told = new JSONObject(); JSONObject old = kept(c, "state.json").optJSONObject("told"); if (old != null) for (java.util.Iterator<String> i = old.keys(); i.hasNext(); ) { String k = i.next(); if (k.startsWith("chapters.")) told.put(k, old.optDouble(k, 0)); } s.put("told", told); } KtUpdateJob.trim(told);
            KtNotify.wire(c); mine = KtManga.door() == null; Bundle at = KtManga.open(c, null); r = new Round(c, p, s, "http://127.0.0.1:" + at.getInt("port") + "/", at.getString("key")); r.ask("options", new JSONObject().put("adult", p.optBoolean("adult")));
            List<JSONObject> found = new ArrayList<>(); boolean whole = KtChapterRound.run(p, s, told, found, r, GAP); if (byHim) { JSONObject t = s.getJSONObject("turn"); if (!t.has("ended")) { t.put("ended", r.now()); r.put(new JSONObject().put("t", "stop").put("at", r.now())); } whole = true; }
            r.write(); KtUpdateJob.tell(c, new ArrayList<>(), found, new ArrayList<>()); return whole;
        } finally { if (r != null) r.close(); runs = false; if (mine && !KtNotify.front) KtManga.leave(c); KtPlugin.tell("lookDone"); }
    }

    /* ---------- the lines for the page ---------- */
    /** From this byte on, whole lines only; `drop`: so many of them are taken over, and go. While a round goes on it says so, and nothing else. */
    static JSONObject lines(Context c, long from, long drop) throws JSONException, IOException {
        JSONObject r = new JSONObject(); if (runs) return r.put("runs", true); synchronized (KtChapterLook.class) {
            File f = file(c, "round.jsonl"); long size = f.length(); if (drop > 0) { if (drop >= size) f.delete(); else KtUpdateJob.write(f, new String(piece(f, drop, (int) (size - drop)), StandardCharsets.UTF_8)); return r; } if (from >= size) return r.put("size", size).put("next", size).put("text", "");
            int most = 256 << 10; byte[] b = piece(f, from, (int) Math.min(most, size - from)); int n = b.length; if (from + n < size) { while (n > 0 && b[n - 1] != '\n') n--; if (n == 0) { /* one line longer than a piece */ b = piece(f, from, (int) (size - from)); while (n < b.length && b[n++] != '\n') { /* its end */ } } }
            return r.put("size", size).put("next", from + n).put("text", new String(b, 0, n, StandardCharsets.UTF_8));
        }
    }
    private static byte[] piece(File f, long from, int n) throws IOException { try (RandomAccessFile a = new RandomAccessFile(f, "r")) { a.seek(from); byte[] b = new byte[n]; a.readFully(b); return b; } }

    /* ---------- a round's world ---------- */
    private static final class Round implements KtChapterRound.Door {
        private final Context c; private final JSONObject state; private final String base, key, profile; private final long begun = System.currentTimeMillis(); private long kept = begun; private final StringBuilder out = new StringBuilder(); private long size; private final boolean hand; private String shown = "";
        Round(Context c, JSONObject plan, JSONObject state, String base, String key) { this.c = c; this.state = state; this.base = base; this.key = key; profile = plan.optString("profile"); hand = hand(plan); size = file(c, "round.jsonl").length(); }
        @Override public long now() { return System.currentTimeMillis(); }
        @Override public boolean stopped() { return ends || byHim || KtNotify.front || now() - begun > BUDGET; }
        @Override public void rest(long ms) throws InterruptedException { for (long end = now() + ms; now() < end && !stopped(); ) Thread.sleep(Math.min(250, Math.max(1, end - now()))); }
        @Override public synchronized void put(JSONObject l) {
            try { if ("begin".equals(l.optString("t"))) l.put("p", profile); String s = l.toString(); if (size + s.length() > MOST && l.has("items")) { l.remove("items"); s = l.toString(); } size += s.length(); out.append(s).append('\n'); } catch (JSONException ignored) { /* not a line */ }
        }
        @Override public void keep() { if (now() - kept > KEEP) write(); }
        /** (The lines first: what is said to be asked must be there.) */
        void write() { kept = now(); String s; synchronized (this) { s = out.toString(); out.setLength(0); } if (!s.isEmpty()) synchronized (KtChapterLook.class) { try (java.io.FileOutputStream o = new java.io.FileOutputStream(file(c, "round.jsonl"), true)) { o.write(s.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { android.util.Log.w("KtChapterLook", "lines", e); return; } } KtUpdateJob.write(file(c, "chapters.json"), state.toString()); }

        @Override public JSONObject ask(String path, JSONObject body) throws IOException, JSONException {
            HttpURLConnection h = (HttpURLConnection) new URL(base + path).openConnection(); try {
                asking.add(h); if (stopped()) throw new IOException("stopped"); h.setConnectTimeout(12000); h.setReadTimeout(60000); h.setRequestProperty("X-Key", key); h.setRequestProperty("Content-Type", "application/json"); h.setRequestMethod("POST"); h.setDoOutput(true); byte[] b = body.toString().getBytes(StandardCharsets.UTF_8); h.setFixedLengthStreamingMode(b.length); h.getOutputStream().write(b);
                int code; try { code = h.getResponseCode(); } catch (SocketTimeoutException e) { throw new KtChapterRound.Refused("timeout", "", null, 0); } String s = read(code == 200 ? h.getInputStream() : h.getErrorStream(), 12 << 20); if (code == 200) return s.trim().startsWith("[") ? new JSONObject().put("items", new JSONArray(s)) : new JSONObject(s);
                JSONObject e; try { e = new JSONObject(s).getJSONObject("error"); } catch (JSONException x) { throw new IOException("answer " + code); } JSONObject d = e.optJSONObject("detail"); String kind = e.optString("kind", "crashed"); if ("network".equals(kind) && !online()) throw new IOException("offline"); throw new KtChapterRound.Refused(kind, e.optString("message"), d == null || d.optString("url").isEmpty() ? null : d.optString("url"), d == null ? 0 : d.optLong("retryAfter") * 1000);
            } finally { asking.remove(h); h.disconnect(); }
        }
        @Override public JSONObject web(String url) throws IOException, JSONException { HttpURLConnection h = KrDoh.openFollowing(new URL(url)); try { asking.add(h); h.setConnectTimeout(12000); h.setReadTimeout(20000); h.setRequestProperty("Accept", "application/json"); if (h.getResponseCode() != 200) throw new IOException("answer " + h.getResponseCode()); return new JSONObject(read(h.getInputStream(), 4 << 20)); } finally { asking.remove(h); h.disconnect(); } }
        private static String read(InputStream in, int most) throws IOException { if (in == null) return ""; ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > most) throw new KtChapterRound.Refused("source-error", "too long", null, 0); } return new String(o.toByteArray(), StandardCharsets.UTF_8); }
        private boolean online() { ConnectivityManager m = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE); return m != null && m.getActiveNetwork() != null; }

        /* ---- the one notification: a percentage and «Stop», no names; the same one again is not shown again */
        @Override public synchronized void step(int done, int total) {
            if (!hand && now() - begun < SLOW || stopped()) return; int part = total > 0 ? Math.min(100, done * 100 / total) : -1; String s = String.valueOf(part); if (s.equals(shown)) return; shown = s;
            JSONObject w = KtNotify.words(c); boolean ar = KtService.ar(c); String digits = part < 0 ? "" : w.optString("percent", "{n}%").replace("{n}", KtLookRules.num(part, w)); PendingIntent stop = PendingIntent.getBroadcast(c, 0, new Intent(STOP).setClass(c, KtNotify.Press.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, KtService.CH_RUN).setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle(w.optString("looking", ar ? "جارٍ البحث عن فصول جديدة" : "Looking for new chapters")).setContentText(digits).setProgress(100, Math.max(0, part), part < 0).setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setShowWhen(false).setCategory(Notification.CATEGORY_PROGRESS).setContentIntent(KtService.openApp(c)).addAction(0, w.optString("stop", ar ? "إيقاف" : "Stop"), stop);
            try { KtNotify.channels(c); ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(NOTE, 1, b.build()); } catch (RuntimeException ignored) { /* not allowed: it goes on unseen */ }
        }
        void close() { try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(NOTE, 1); } catch (RuntimeException ignored) { /* none */ } }
    }
}
