package app.kurokawa.tools;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.SystemClock;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import org.json.JSONObject;

import java.io.File;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * The app's side of the manga engine, which runs in a process of its own (KtMangaService): started, asked for its door
 * (a port on this phone and the key its questions need), started again when it has ended by itself, and left alone when
 * that happens over and over. The page asks the door directly (src/manga/shellAndroid.ts); only what an Android app has
 * to do itself comes through here.
 */
final class KtManga {
    private KtManga() {}

    /** The engine and its extensions are made for Android 8 and later. */
    static boolean here() { return Build.VERSION.SDK_INT >= 26; }

    /* ---------- the bond with the other process ---------- */
    private static final Object LINE = new Object();
    private static volatile Link link;
    private static HandlerThread ear;
    private static synchronized android.os.Looper ear() { if (ear == null) { ear = new HandlerThread("manga door"); ear.start(); } return ear.getLooper(); }

    private static final class Link implements ServiceConnection, IBinder.DeathRecipient {
        final Context app; final CountDownLatch there = new CountDownLatch(1), gone = new CountDownLatch(1); volatile Messenger to; volatile Bundle door; volatile boolean ended = false; private volatile CompletableFuture<Bundle> waiting;
        Link(Context app) { this.app = app; }
        @Override public void onServiceConnected(ComponentName n, IBinder b) { try { b.linkToDeath(this, 0); to = new Messenger(b); } catch (Exception e) { lost(); } there.countDown(); }
        @Override public void onServiceDisconnected(ComponentName n) { lost(); }
        @Override public void onBindingDied(ComponentName n) { lost(); }
        @Override public void onNullBinding(ComponentName n) { lost(); }
        @Override public void binderDied() { lost(); }

        /** Its process is gone. (Not held on to: Android would start it again at once, with nothing to do.) */
        private void lost() {
            boolean fell = !ended && door != null; ended = true; to = null; door = null;
            synchronized (this) { if (gone.getCount() == 0) return; gone.countDown(); }
            there.countDown(); CompletableFuture<Bundle> w = waiting; if (w != null) w.complete(null);
            if (link == this) link = null;
            if (fell) fell(app);
            unbind(); KtMangaJobs.engineGone(app);
        }
        void unbind() { try { app.unbindService(this); } catch (RuntimeException ignored) { /* was never bound */ } }

        /** One question; null when there is no answer (the process has ended, or the time is up). */
        Bundle ask(int what, Bundle b, long ms) {
            Messenger m = to; if (m == null) return null; final CompletableFuture<Bundle> f = new CompletableFuture<>(); waiting = f;
            Message q = Message.obtain(null, what); q.setData(b == null ? new Bundle() : b); q.replyTo = new Messenger(new Handler(ear(), r -> { Bundle a = r.getData(); f.complete(a == null ? new Bundle() : a); return true; }));
            try { m.send(q); return f.get(ms, TimeUnit.MILLISECONDS); } catch (Exception e) { return null; } finally { waiting = null; }
        }
        void tell(int what, Bundle b) { Messenger m = to; if (m != null) try { Message q = Message.obtain(null, what); q.setData(b == null ? new Bundle() : b); m.send(q); } catch (Exception ignored) { /* it is gone */ } }
    }

    /**
     * The engine's door, the engine started when it does not run. `start`: ua, version, code, adult («on», «off» or not
     * said); null: as it was started last. Off the main thread. Throws with the reason's name as the message: «tooOld»,
     * «noPack», «tooOften», or what the engine said.
     */
    static Bundle open(Context c, Bundle start) throws Exception {
        final Context app = c.getApplicationContext(); if (!here()) throw new IllegalStateException("tooOld");
        synchronized (LINE) {
            Link l = link; Bundle at = l == null ? null : l.door; if (at != null) { if (start != null) keep(app, start); return at; }
            if (KtPacks.installed(app, KtPacks.MANGA) == null) throw new IllegalStateException("noPack");
            if (start != null) keep(app, start); else start = kept(app); if (start == null) throw new IllegalStateException("not started yet");
            for (int turn = 0; ; turn++) {
                if (falls(app) >= 3) throw new IllegalStateException("tooOften");
                l = new Link(app); Bundle said = null;
                try {
                    if (app.bindService(new Intent(app, KtMangaService.class), l, Context.BIND_AUTO_CREATE) && l.there.await(30, TimeUnit.SECONDS)) { Bundle b = new Bundle(start); way(b); b.putBoolean("fell", unsaid(app)); said = l.ask(KtMangaService.OPEN, b, 90_000); }
                } catch (SecurityException e) { said = null; }
                if (said != null && said.getInt("port") > 0) { l.door = said; link = l; if (l.to != null) { look(app); KtMangaJobs.engineHere(app); return said; } l.door = null; link = null; }
                l.ended = true; l.unbind(); String wrong = said == null ? null : said.getString("wrong"); if (wrong != null) throw new IllegalStateException(wrong);
                if (turn > 0) throw new IllegalStateException("the engine did not answer");
            }
        }
    }
    /** The door while it runs, else null: nothing is started for the question. */
    static Bundle door() { Link l = link; return l == null ? null : l.door; }

    /** How the reader's DNS choice has it, told each time: the other process does not see this one's changes. */
    private static void way(Bundle b) { b.putString("doh", KrDoh.provider); b.putString("dohSplit", KrDoh.split); b.putBoolean("dohSystem", KrDoh.allowSystem); }
    static void reachChanged() { Link l = link; if (l != null) { Bundle b = new Bundle(); way(b); l.tell(KtMangaService.REACH, b); } }

    /* ---------- whether the app is seen, for the engine that is let go when it is not (KtMangaService.Rest) ---------- */
    /** The screens of the app that are in sight; `before`: one that was already there when we began to look. */
    private static final java.util.Set<Activity> screens = java.util.Collections.newSetFromMap(new java.util.WeakHashMap<>()); private static boolean before = false, looking = false;
    private static synchronized boolean seen() { return before || !screens.isEmpty(); }
    private static synchronized void look(Context app) {
        if (!looking && app instanceof Application) {
            looking = true; ActivityManager.RunningAppProcessInfo i = new ActivityManager.RunningAppProcessInfo(); ActivityManager.getMyMemoryState(i); before = KtPlugin.pageSeen() || i.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
            ((Application) app).registerActivityLifecycleCallbacks(new Application.ActivityLifecycleCallbacks() {
                @Override public void onActivityStarted(Activity a) { see(() -> screens.add(a)); }
                @Override public void onActivityStopped(Activity a) { see(() -> { if (!screens.remove(a)) before = false; }); }
                @Override public void onActivityCreated(Activity a, Bundle b) {} @Override public void onActivityResumed(Activity a) {} @Override public void onActivityPaused(Activity a) {} @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {} @Override public void onActivityDestroyed(Activity a) {}
            });
        }
        tellSeen();
    }
    private static synchronized void see(Runnable what) { boolean was = seen(); what.run(); if (was != seen()) tellSeen(); }
    private static void tellSeen() {
        final Link l = link; Messenger m = l == null ? null : l.to; if (m == null) return; Message q = Message.obtain(null, seen() ? KtMangaService.SEEN : KtMangaService.UNSEEN);
        q.replyTo = new Messenger(new Handler(ear(), r -> { if (r.what == KtMangaService.LET_GO) { final long at = r.getData().getLong("at"); new Thread(() -> letGo(l, at), "manga rest").start(); } return true; })); try { m.send(q); } catch (Exception ignored) { /* it is gone */ }
    }
    /** It has had nothing to do for a while. (An old word is from before this process was stopped by the phone: somebody may be back.)
     *  Never on the thread of the door: whoever holds LINE (open, end) waits for an answer that only that thread can bring. */
    private static void letGo(Link l, long at) { synchronized (LINE) { if (link == l && !seen() && !KtChapterLook.busy() && Math.abs(SystemClock.elapsedRealtime() - at) < 3000) leave(l.app); } }

    /** Nobody asks any more: it ends, unless chapters are being downloaded. */
    static void leave(Context c) { if (KtMangaJobs.unfinished(c.getApplicationContext())) return; synchronized (LINE) { Link l = link; link = null; if (l != null) { l.ended = true; l.door = null; l.unbind(); } } }

    /** Ended whatever it does, its process with it: before its pack is changed. `wipe`: with all it has kept, but for the chapters. Waits for it. */
    static void end(Context c, boolean wipe) throws Exception {
        final Context app = c.getApplicationContext(); if (!here()) return;
        synchronized (LINE) {
            Link l = link; link = null; boolean pack = KtPacks.installed(app, KtPacks.MANGA) != null;
            // (It may run for its downloads only, or nothing may run and there is something to wipe.)
            if (l == null && (wipe ? pack : KtMangaJobs.unfinished(app))) { l = new Link(app); try { if (!app.bindService(new Intent(app, KtMangaService.class), l, wipe ? Context.BIND_AUTO_CREATE : 0) || !l.there.await(wipe ? 30 : 2, TimeUnit.SECONDS)) { l.unbind(); l = null; } } catch (SecurityException e) { l = null; } }
            String wrong = null;
            if (l != null) { l.ended = true; l.door = null; Bundle said = l.ask(wipe ? KtMangaService.WIPE : KtMangaService.END, null, 20_000); wrong = said == null ? null : said.getString("wrong"); l.unbind(); app.stopService(new Intent(app, KtMangaService.class)); l.gone.await(5, TimeUnit.SECONDS); }
            else if (wipe) wipeByHand(app);
            if (wrong != null) throw new IllegalStateException(wrong);
        }
    }
    /** (Its code is not here any more, only what it kept.) */
    private static void wipeByHand(Context app) { File[] all = new File(home(app), "manga").listFiles(); if (all != null) for (File f : all) if (!f.getName().equals("jobs")) KtPacks.removeTree(f); KtPacks.removeTree(new File(home(app), "extensions-own")); KtPacks.removeTree(new File(app.getCacheDir(), "manga-engine")); }
    /** Where it keeps its things: PhoneHost.dataDir. */
    static File home(Context c) { return new File(c.getNoBackupFilesDir(), "manga-engine"); }

    /* ---------- how it was started last: for its downloads, which go on without the page ---------- */
    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("ktManga", Context.MODE_PRIVATE); }
    private static void keep(Context c, Bundle b) { prefs(c).edit().putString("ua", b.getString("ua", "")).putString("version", b.getString("version", "0")).putInt("code", b.getInt("code")).putString("adult", b.getString("adult")).apply(); }
    private static Bundle kept(Context c) { SharedPreferences p = prefs(c); if (!p.contains("ua")) return null; Bundle b = new Bundle(); b.putString("ua", p.getString("ua", "")); b.putString("version", p.getString("version", "0")); b.putInt("code", p.getInt("code", 0)); b.putString("adult", p.getString("adult", null)); return b; }

    /* ---------- how often it has ended by itself ---------- */
    private static final long SPAN = 10 * 60_000;

    /** When it did, the newest first. Android 11 and later keep the reason; before it, every loss we did not ask for counts. */
    private static java.util.List<Long> ends(Context c) {
        java.util.List<Long> out = new java.util.ArrayList<>();
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                for (ApplicationExitInfo i : ((ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE)).getHistoricalProcessExitReasons(null, 0, 24)) {
                    if (!i.getProcessName().endsWith(":manga")) continue; int r = i.getReason();
                    // (9: ended by the phone or by itself when nobody needed it.)
                    if (r == ApplicationExitInfo.REASON_CRASH || r == ApplicationExitInfo.REASON_CRASH_NATIVE || r == ApplicationExitInfo.REASON_ANR || r == ApplicationExitInfo.REASON_INITIALIZATION_FAILURE || r == ApplicationExitInfo.REASON_SIGNALED && i.getStatus() != 9) out.add(i.getTimestamp());
                }
                return out;
            } catch (RuntimeException ignored) { /* the list below */ }
        }
        for (String s : prefs(c).getString("falls", "").split(",")) if (!s.isEmpty()) try { out.add(Long.parseLong(s)); } catch (NumberFormatException ignored) {}
        return out;
    }
    private static void fell(Context c) { String had = prefs(c).getString("falls", ""); String[] all = (System.currentTimeMillis() + "," + had).split(","); StringBuilder b = new StringBuilder(); for (int i = 0; i < Math.min(5, all.length); i++) b.append(i > 0 ? "," : "").append(all[i]); prefs(c).edit().putString("falls", b.toString()).apply(); }
    private static int falls(Context c) { long now = System.currentTimeMillis(), from = Math.max(now - SPAN, prefs(c).getLong("forgiven", 0)); int n = 0; for (long t : ends(c)) if (t > from && t <= now) n++; return n; }
    /** Whether its last end was one of these and the engine has not been told yet: it looks who was at work then. */
    private static boolean unsaid(Context c) { long last = 0; for (long t : ends(c)) last = Math.max(last, t); if (last <= prefs(c).getLong("said", 0)) return false; prefs(c).edit().putLong("said", last).apply(); return true; }
    /** The reader wants it tried again all the same. */
    static void forgive(Context c) { prefs(c).edit().putLong("forgiven", System.currentTimeMillis()).apply(); }

    /* ---------- the page's calls (KtPlugin) ---------- */
    /** mangaStart { ua, version, code, adult?, again?, told? } → { port, key }. `told`: nothing is started, the switch for adults is only said, to the engine that runs and for the next one. */
    static void start(Context c, PluginCall call) {
        Bundle b = new Bundle(); b.putString("ua", call.getString("ua", "")); b.putString("version", call.getString("version", "0")); b.putInt("code", call.getInt("code", 0)); Boolean adult = call.getBoolean("adult", null); if (adult != null) b.putString("adult", adult ? "on" : "off");
        if (Boolean.TRUE.equals(call.getBoolean("told", false))) { try { if (kept(c) != null) keep(c, b); Bundle at = door(); if (at != null && adult != null) KtMangaJobs.ask(at, "/options", new JSONObject().put("adult", adult.booleanValue()).toString(), 20_000); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } return; }
        try { if (Boolean.TRUE.equals(call.getBoolean("again", false))) forgive(c); Bundle at = open(c, b); JSObject r = new JSObject(); r.put("port", at.getInt("port")); r.put("key", at.getString("key")); call.resolve(r); }
        catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** mangaStop { wipe? }. */
    static void stop(Context c, PluginCall call) { try { if (Boolean.TRUE.equals(call.getBoolean("wipe", false))) end(c, true); else leave(c); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }

    /** mangaPage { url, ua, waits, sure?, passes?, words, dress } → KtMangaPageActivity, whose answer is { passed, other?, chose? }. */
    static Intent page(Context c, PluginCall call) {
        JSONObject ask = new JSONObject(); Bundle b = new Bundle(); way(b);
        try { ask.put("url", call.getString("url", "")); ask.put("ua", call.getString("ua", "")); ask.put("waits", Boolean.TRUE.equals(call.getBoolean("waits", false))); ask.put("sure", !Boolean.FALSE.equals(call.getBoolean("sure", true))); if (call.getArray("passes") != null) ask.put("passes", call.getArray("passes")); ask.put("words", call.getObject("words", new JSObject())); ask.put("dress", call.getObject("dress", new JSObject())); } catch (org.json.JSONException ignored) {}
        return new Intent(c, KtMangaPageActivity.class).putExtra(KtMangaPageActivity.ASK, ask.toString()).putExtra(KtMangaPageActivity.WAY, b);
    }
    static JSObject saw(Intent d) { try { String s = d == null ? null : d.getStringExtra(KtMangaPageActivity.SAID); if (s != null) return JSObject.fromJSONObject(new JSONObject(s)); } catch (Exception ignored) {} JSObject o = new JSObject(); o.put("passed", false); return o; }
    static void closePage() { Link l = link; if (l != null) l.tell(KtMangaService.CLOSE_PAGE, null); }
}
