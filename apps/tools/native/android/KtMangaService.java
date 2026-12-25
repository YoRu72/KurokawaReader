package app.kurokawa.tools;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.Process;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.lang.reflect.InvocationTargetException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * The Manga section's engine on a phone, in a process of its own (manifest.mjs: «:manga»). Its code is the «manga» pack
 * (core/kt-manga/engine-android), not the app's: loaded here from a file nobody can write to, with nothing but Android's
 * own classes under it, so that neither the engine nor an extension meets a class of the app. What goes wrong in there
 * ends this process and not the app (KtManga, on the other side, starts it again).
 *
 * It lives while the app is bound to it, which it is asked to end when nobody has needed the engine for a while (Rest). While chapters are being downloaded it is a foreground service as well, and goes
 * on when the app is left (KtMangaJobs).
 */
public class KtMangaService extends Service {
    static final int OPEN = 1, REACH = 2, END = 3, WIPE = 4, CLOSE_PAGE = 5, SEEN = 6, UNSEEN = 7, LET_GO = 8;
    static final String JOBS = "app.kurokawa.tools.MANGA_JOBS";

    /** Everything that waits is done here, one after the other. */
    private static final ExecutorService work = Executors.newSingleThreadExecutor();
    private static boolean named = false;
    private static Class<?> engine;
    /** Whether the engine runs, how many of its services live (0 or 1), and whether a site's page is open. */
    private static volatile boolean open = false, alive = false, page = false;
    /** Where the engine is reached: { port, key }. */
    private static volatile Bundle here;

    /** Before anything here touches a web view: two processes of one app may not share a web view's folder. (Android 8
     *  has no such call; there they do share it, as they always did.) */
    static synchronized void first(Context c) {
        if (named) return; named = true;
        if (Build.VERSION.SDK_INT >= 28) try { android.webkit.WebView.setDataDirectorySuffix("manga"); } catch (Throwable e) { android.util.Log.w("manga", "the web view's own folder", e); }
    }

    @Override public void onCreate() { super.onCreate(); first(this); alive = true; }

    /* ---------- the app's questions ---------- */
    private final Handler asked = new Handler(Looper.getMainLooper()) {
        @Override public void handleMessage(Message m) {
            if (m.what == CLOSE_PAGE) { KtMangaPageActivity.closeOpen(); return; }
            if (m.what == SEEN) { rest.seen(); clock.removeCallbacks(turn); return; }
            if (m.what == UNSEEN) { owner = m.replyTo; later(rest.unseen(SystemClock.uptimeMillis())); return; }
            final int what = m.what; final Messenger back = m.replyTo; final Bundle said = m.getData(); final Context app = getApplicationContext();
            work.execute(() -> {
                Bundle a = new Bundle();
                try { if (what == OPEN) a = start(app, said); else if (what == REACH) reach(app, said); else if (what == END || what == WIPE) { end(app); if (what == WIPE) wipe(app); } }
                catch (Throwable e) { a.putString("wrong", said(e)); }
                if (back != null) try { Message r = Message.obtain(null, what); r.setData(a); back.send(r); } catch (Exception ignored) { /* the app is gone */ }
            });
        }
    };
    private final Messenger door = new Messenger(asked);
    @Override public IBinder onBind(Intent i) { return door.getBinder(); }

    private static String said(Throwable e) { Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e; android.util.Log.w("manga", "engine", t); String m = t.getMessage(); return m == null || m.isEmpty() ? t.getClass().getSimpleName() : m; }

    /* ---------- the engine ---------- */
    private static Object call(String name, Class<?>[] takes, Object... with) throws Exception { return engine.getMethod(name, takes).invoke(null, with); }

    private static void code(Context app) throws Exception {
        if (engine == null) {
            File dir = KtPacks.dir(app, KtPacks.MANGA), jar = new File(dir, "engine.jar"); if (!jar.isFile()) throw new IllegalStateException("noPack");
            // (Android 14 loads no code from a file that can still be written to.)
            if (jar.canWrite()) jar.setReadOnly();
            String[] abis = Process.is64Bit() ? Build.SUPPORTED_64_BIT_ABIS : Build.SUPPORTED_32_BIT_ABIS; File libs = new File(dir, "lib/" + (abis.length > 0 ? abis[0] : "none"));
            // (Not DexClassLoader: on Android 8 that one falls over without a folder for the compiled code, which later ones ignore.)
            ClassLoader l = new dalvik.system.PathClassLoader(jar.getAbsolutePath(), libs.getAbsolutePath(), Context.class.getClassLoader());
            engine = Class.forName("app.kurokawa.manga.phone.Phone", true, l);
            call("guard", new Class<?>[] { Thread.class }, Looper.getMainLooper().getThread());
        }
    }
    private static Bundle start(Context app, Bundle said) throws Exception {
        code(app); said.putInt("proxy", way(said));
        Bundle at = (Bundle) call("open", new Class<?>[] { Context.class, Bundle.class, Consumer.class }, app, said, (Consumer<Bundle>) b -> jobs(app, b)); open = true; here = at; return at;
    }

    /** DNS over HTTPS as the reader has chosen it: for the engine and for the sites' pages, by the app's own small proxy,
     *  which this process has one of. Told by the app each time, as it alone knows the newest choice. */
    private static int way(Bundle b) {
        KrDoh.provider = b.getString("doh", "off"); KrDoh.split = b.getString("dohSplit", "auto"); KrDoh.allowSystem = b.getBoolean("dohSystem", false);
        KtPlugin.applyDohProxy();
        if (!KrDoh.on()) return 0;
        // (No proxy, and the reader did not allow the phone's own DNS instead: nothing is reached, rather than by the way they left.)
        try { return KrDohProxy.start(); } catch (Exception e) { return KrDoh.allowSystem ? 0 : 1; }
    }
    private static void reach(Context app, Bundle b) throws Exception { KrDoh.forget(); int port = way(b); if (open) call("reach", new Class<?>[] { int.class }, port); }

    /** A site's page is about to be shown: by the same way (when the process was only just made for it). Then `go`. */
    static void before(Context c, Bundle b, Runnable go) { page = true; work.execute(() -> { try { if (!open) way(b); } finally { new Handler(Looper.getMainLooper()).post(go); } }); }
    /** The reader was on this site's page, and its cookies are here already: it is asked once more. */
    static void passed(String url) { work.execute(() -> { if (open) try { call("passed", new Class<?>[] { String.class }, url); } catch (Throwable e) { said(e); } }); }
    /** Whether the site answers now what it refused before: one request of the engine's, which is told by its own door as the
     *  page is. Answered on the main thread, and within `ms`. */
    static void again(String url, int ms, Consumer<Boolean> then) {
        final Bundle at = here; final Handler main = new Handler(Looper.getMainLooper()); final boolean[] told = { false };
        Consumer<Boolean> tell = o -> main.post(() -> { if (!told[0]) { told[0] = true; then.accept(o); } }); main.postDelayed(() -> { if (!told[0]) { told[0] = true; then.accept(false); } }, ms);
        if (!open || at == null) { tell.accept(false); return; }
        new Thread(() -> {
            boolean yes = false; java.net.HttpURLConnection c = null;
            try {
                android.webkit.CookieManager.getInstance().flush();
                c = (java.net.HttpURLConnection) new java.net.URL("http://127.0.0.1:" + at.getInt("port") + "/again").openConnection(java.net.Proxy.NO_PROXY); c.setConnectTimeout(2000); c.setReadTimeout(ms); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("X-Key", at.getString("key"));
                c.getOutputStream().write(new JSONObject().put("url", url).put("cookies", new JSONArray()).toString().getBytes("UTF-8"));
                if (c.getResponseCode() == 200) { java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] b = new byte[512]; int n; try (java.io.InputStream i = c.getInputStream()) { while ((n = i.read(b)) > 0 && o.size() < 4096) o.write(b, 0, n); } yes = new JSONObject(o.toString("UTF-8")).optBoolean("open"); }
            } catch (Exception e) { said(e); } finally { if (c != null) c.disconnect(); }
            tell.accept(yes);
        }, "manga again").start();
    }
    static void pageGone() { page = false; over(); leave(); }

    private static void wipe(Context app) throws Exception { code(app); call("wipe", new Class<?>[] { Context.class }, app); }
    private static void end(Context app) { KtMangaService s = up; if (s != null) stand(s); if (open) { open = false; try { call("close", new Class<?>[0]); } catch (Throwable e) { said(e); } } }

    /** Memory is short: what is not in use is put away, and the engine itself when nobody needs it.
     *  Since Android 14 only two of these are sent. «In the background» is this process waiting for its end behind the app.
     *  «Out of sight» says here only that a site's page was closed, whose reader goes on reading: nothing is put away for it.
     *  Those about a phone that runs short while the app is seen came until Android 13, and speak of this process's own limit
     *  in a later one. */
    @Override public void onTrimMemory(int level) {
        if (!open || level < TRIM_MEMORY_RUNNING_LOW || level == TRIM_MEMORY_UI_HIDDEN) return;
        work.execute(() -> { try { if (open && !(level >= TRIM_MEMORY_BACKGROUND && look(true))) call("rest", new Class<?>[0]); } catch (Throwable e) { said(e); } });
    }

    /* ---------- let go when nobody needs it ---------- */
    /** When: the app has been out of sight for a minute, and nobody has asked the engine anything for half of one. Times are
     *  ms of one clock. (Nothing of Android in here: tests/native/mangarest.sh.) */
    static final class Rest {
        static final long OUT = 60_000, QUIET = 30_000, LATE = 5_000, BACK = 3_000;
        /** Since when the app is not seen, and when is looked again; -1: it is seen, nothing is planned. */
        private long since = -1, due = -1;
        synchronized void seen() { since = due = -1; }
        /** How long to wait before looking. */
        synchronized long unseen(long now) { if (since < 0) since = now; return plan(now, Math.max(1, since + OUT - now)); }
        /** 0: it can go now. Else how long to wait before looking again; -1: until something changes, which is told.
         *  `quiet`: for how long nothing was asked. `needed`: chapters come, or a site's page is open. `short_`: the phone wants its memory. */
        synchronized long look(long now, long quiet, boolean needed, boolean short_) {
            long planned = due; due = -1; if (since < 0 || needed) return -1;
            // (Much later than planned: the phone had stopped this process, and it may only go on because its reader is back, who says so in a moment.)
            if (planned >= 0 && now - planned > LATE) return plan(now, BACK);
            long left = Math.max(short_ ? 0 : since + OUT - now, QUIET - quiet); return left > 0 ? plan(now, left) : 0;
        }
        private long plan(long now, long ms) { due = now + ms; return ms; }
    }
    private static final Rest rest = new Rest();
    private static final Handler clock = new Handler(Looper.getMainLooper());
    private static final Runnable turn = () -> work.execute(() -> look(false));
    /** The app's side, which holds on to this service. */
    private static volatile Messenger owner;

    private static void later(long ms) { clock.removeCallbacks(turn); if (ms >= 0) clock.postDelayed(turn, ms); }
    /** Something that kept it here is over. */
    private static void over() { clock.post(() -> later(1000)); }
    /** On the thread for work. Whether it was asked to be let go; else the clock is set. */
    private static boolean look(boolean short_) {
        if (!open) return false; final Bundle b = last; long quiet;
        // (An engine from before it could tell: it stays, as it did.)
        try { quiet = (Long) call("quiet", new Class<?>[0]); } catch (Throwable e) { return false; }
        long ms = rest.look(SystemClock.uptimeMillis(), quiet, page || b != null && b.getInt("active") > 0, short_);
        if (ms != 0) { later(ms); return false; }
        Messenger m = owner; if (m == null) return false; Bundle at = new Bundle(); at.putLong("at", SystemClock.elapsedRealtime());
        try { Message q = Message.obtain(null, LET_GO); q.setData(at); m.send(q); } catch (Exception e) { return false; /* it is gone, and this process with it */ }
        // (It stays when the app is back, or still has something for it: looked at once more then.)
        later(Rest.OUT); return true;
    }

    @Override public void onDestroy() { alive = false; let(); final Context app = getApplicationContext(); work.execute(() -> { end(app); leave(); }); super.onDestroy(); }
    /** Nobody needs this process: it goes, and with it whatever an extension left running. */
    private static void leave() { if (!alive && !page) Process.killProcess(Process.myPid()); }

    /* ---------- chapters being downloaded ---------- */
    static final int NOTE = 8331;
    private static volatile KtMangaService up; private static volatile boolean ahead = false;

    @Override public int onStartCommand(Intent i, int flags, int id) {
        // (In front first, always: a service started for it that stops before crashes the app.)
        try {
            KtService.channels(this); Notification n = KtMangaJobs.note(this, last);
            if (Build.VERSION.SDK_INT >= 34) { try { startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); } catch (RuntimeException e) { startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); } }
            else startForeground(NOTE, n);
        } catch (RuntimeException e) { stopSelf(); return START_NOT_STICKY; }
        up = this;
        Bundle b = last;
        // (All of it only waits, for Wi-Fi or for room: the phone may sleep.)
        if (b != null && b.getInt("active") == 0) stand(this); else if (b != null && b.getBoolean("idle")) let(); else hold(this);
        return START_NOT_STICKY;
    }
    public void onTimeout(int id, int type) { stand(this); }
    public void onTimeout(int id) { stand(this); }

    /** The queue's own word, at most once a second: `active` chapters under way or about to be. */
    private static volatile Bundle last; private static long tried = -30_000;
    private static void jobs(Context app, Bundle b) {
        last = b; KtMangaService s = up;
        if (b.getInt("active") > 0) {
            KtMangaJobs.goes();
            // (Something goes on again that the app's side did not start: a site let its reader through, a pause is over.)
            if (s == null && SystemClock.elapsedRealtime() - tried > 30_000) { tried = SystemClock.elapsedRealtime(); try { androidx.core.content.ContextCompat.startForegroundService(app, new Intent(app, KtMangaService.class).setAction(JOBS)); } catch (RuntimeException e) { /* not while the app is not seen: it goes on for as long as the app lives */ } }
            if (s != null) { if (b.getBoolean("idle")) let(); else hold(s); KtMangaJobs.tell(s, b); }
        } else { if (s != null) stand(s); KtMangaJobs.ended(app, b); over(); }
    }
    private static void stand(KtMangaService s) { up = null; let(); try { s.stopForeground(STOP_FOREGROUND_REMOVE); } catch (Exception ignored) {} s.stopSelf(); }

    // (The phone kept awake enough while chapters come; let go as soon as nothing moves.)
    private static android.os.PowerManager.WakeLock wake; private static android.net.wifi.WifiManager.WifiLock wifi;
    private static synchronized void hold(Context c) {
        try { if (wake == null) { wake = ((android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE)).newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "kurokawa:manga"); wake.setReferenceCounted(false); } if (!wake.isHeld()) wake.acquire(6 * 3600 * 1000L); } catch (Throwable ignored) {}
        try { if (wifi == null) { @SuppressWarnings("deprecation") int mode = android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF; wifi = ((android.net.wifi.WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createWifiLock(mode, "kurokawa:manga"); wifi.setReferenceCounted(false); } if (!wifi.isHeld()) wifi.acquire(); } catch (Throwable ignored) {}
    }
    private static synchronized void let() {
        try { if (wake != null && wake.isHeld()) wake.release(); } catch (Throwable ignored) {}
        try { if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Throwable ignored) {}
    }
}
