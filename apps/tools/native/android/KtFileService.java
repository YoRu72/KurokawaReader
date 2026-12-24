package app.kurokawa.tools;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/**
 * File jobs kept going while the app is left: a foreground service from shortly after the first job starts until a few
 * seconds after the last one ends (the queue's next job starts in between: Android refuses a start from the background).
 * One notification with how far, how fast and how long is left, and Cancel; the CPU — and Wi-Fi, for a network storage —
 * kept awake meanwhile. What the jobs are and what is said of them is KtFileWork's; this only shows it. Apart from the
 * downloads' own service (KtService): either can end without the other.
 */
public class KtFileService extends Service {
    static final String CH = "kt_files", CH_DONE = "kt_files_done", ACT_CANCEL = "app.kurokawa.tools.FILES_CANCEL";
    static final int NOTE = 8331, NOTE_DONE = 8332;
    /** A job shorter than this never shows a notification; how long the service outlives the last job; between two updates; before a refused start is tried again. */
    private static final long START_MS = 600, LINGER_MS = 5000, UPDATE_MS = 1000, AGAIN_MS = 15000;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Context app; private static volatile String lang = null;
    /** Whether the page is on the screen: a job that ended there needs no notification. */
    static volatile boolean appShown = true;
    // (All on the main thread.)
    private static boolean on = false, foreground = false, starting = false, updating = false; private static long refusedAt = 0;

    /** Told once, when the plugin loads. */
    static void init(Context c) {
        app = c.getApplicationContext(); if (lang == null) lang = app.getSharedPreferences("kt", MODE_PRIVATE).getString("filesLang", null);
        KtFileWork.shown = (end) -> { if (end != null) MAIN.post(() -> ended(end)); if (!pending) { pending = true; MAIN.post(KtFileService::sync); } };
    }
    private static volatile boolean pending = false;
    /** The app's language, for the notification's words (the phone's own can be another). */
    static void words(Context c, String l) { if (l == null || l.isEmpty() || l.equals(lang)) return; lang = l; c.getSharedPreferences("kt", MODE_PRIVATE).edit().putString("filesLang", l).apply(); }
    private static String lang() { if (lang != null) return lang; @SuppressWarnings("deprecation") String l = app.getResources().getConfiguration().locale.getLanguage(); return l; }

    private static final Runnable START = () -> { starting = false; if (KtFileWork.any() && !on) start(); };
    private static final Runnable STOP = () -> { if (!KtFileWork.any()) stop(); };
    private static final Runnable UPDATE = () -> { updating = false; if (on && foreground && KtFileWork.any()) show(); };
    private static void sync() {
        pending = false;
        if (KtFileWork.any()) {
            MAIN.removeCallbacks(STOP);
            if (on) { if (!updating) { updating = true; MAIN.postDelayed(UPDATE, UPDATE_MS); } }
            else if (!starting && (refusedAt == 0 || System.currentTimeMillis() - refusedAt > AGAIN_MS)) { starting = true; MAIN.postDelayed(START, START_MS); }
        } else { MAIN.removeCallbacks(START); starting = false; refusedAt = 0; if (on) { MAIN.removeCallbacks(STOP); MAIN.postDelayed(STOP, LINGER_MS); } }
    }
    private static void start() {
        try { Intent i = new Intent(app, KtFileService.class); if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(i); else app.startService(i); on = true; refusedAt = 0; }
        catch (Exception e) { refusedAt = System.currentTimeMillis(); /* (from the background it is not allowed: the job runs on as long as the app lives) */ }
    }
    private static void stop() {
        if (!on) return;
        // (Not in the foreground yet: onStartCommand ends it, after startForeground — ending it before crashes the app.)
        if (!foreground) return;
        on = foreground = false; let(); try { app.stopService(new Intent(app, KtFileService.class)); } catch (Exception ignored) {} gone();
    }
    private static void gone() { try { NotificationManagerCompat.from(app).cancel(NOTE); } catch (Exception ignored) {} }
    private static void show() { try { NotificationManagerCompat.from(app).notify(NOTE, note()); } catch (SecurityException ignored) {} }

    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (app == null) init(this);
        try {
            Notification n = note();
            if (Build.VERSION.SDK_INT >= 34) { try { startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); } catch (RuntimeException e) { startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); } }
            else startForeground(NOTE, n);
            on = foreground = true;
        } catch (RuntimeException e) { on = foreground = false; refusedAt = System.currentTimeMillis(); stopSelf(); return START_NOT_STICKY; }
        hold(); if (!KtFileWork.any()) { MAIN.removeCallbacks(STOP); MAIN.postDelayed(STOP, LINGER_MS); }
        return START_NOT_STICKY;
    }
    /** Android's time limit for this kind of service: ended at once (not ending it crashes the app); the jobs go on while the app lives. */
    public void onTimeout(int startId, int fgsType) { refusedAt = System.currentTimeMillis(); stop(); }
    public void onTimeout(int startId) { onTimeout(startId, 0); }
    @Override public void onDestroy() { let(); on = foreground = false; super.onDestroy(); }

    private static PowerManager.WakeLock cpu; private static WifiManager.WifiLock wifi;
    private static void hold() {
        try { if (cpu == null) { cpu = ((PowerManager) app.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kurokawa:files"); cpu.setReferenceCounted(false); } if (!cpu.isHeld()) cpu.acquire(6 * 3600 * 1000L); } catch (Throwable ignored) {}
        boolean net = false; for (KtFileWork.Live l : KtFileWork.live()) net |= l.kind.equals("download") || l.kind.equals("upload");
        if (net) try { if (wifi == null) { @SuppressWarnings("deprecation") int mode = WifiManager.WIFI_MODE_FULL_HIGH_PERF; wifi = ((WifiManager) app.getSystemService(Context.WIFI_SERVICE)).createWifiLock(mode, "kurokawa:files"); wifi.setReferenceCounted(false); } if (!wifi.isHeld()) wifi.acquire(); } catch (Throwable ignored) {}
    }
    private static void let() { try { if (cpu != null && cpu.isHeld()) cpu.release(); } catch (Throwable ignored) {} try { if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Throwable ignored) {} }

    private static void channels() {
        if (Build.VERSION.SDK_INT < 26) return; NotificationManager nm = app.getSystemService(NotificationManager.class); if (nm == null) return;
        // (Made again with the same id: only its name changes, with the language.)
        NotificationChannel run = new NotificationChannel(CH, KtFileWork.channel(lang(), false), NotificationManager.IMPORTANCE_LOW); run.setShowBadge(false); nm.createNotificationChannel(run);
        nm.createNotificationChannel(new NotificationChannel(CH_DONE, KtFileWork.channel(lang(), true), NotificationManager.IMPORTANCE_DEFAULT));
    }
    /** Opens the app on Files, where the jobs and the question one waits on are. */
    private static PendingIntent open() {
        Intent i = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("kurokawatools://files"), app, MainActivity.class); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(app, NOTE, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private static Notification note() {
        channels(); KtFileWork.Note n = KtFileWork.note(lang());
        NotificationCompat.Builder b = new NotificationCompat.Builder(app, CH).setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle(n == null ? KtFileWork.channel(lang(), false) : n.title).setContentText(n == null ? "" : n.text)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setShowWhen(false).setContentIntent(open()).setCategory(NotificationCompat.CATEGORY_PROGRESS);
        if (n != null) {
            if (!n.asking) b.setProgress(100, Math.max(0, n.pct), n.pct < 0);
            if (n.cancel != null) b.addAction(0, n.cancel, PendingIntent.getBroadcast(app, NOTE, new Intent(app, Actions.class).setAction(ACT_CANCEL), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        return b.build();
    }
    /** A long job that ended while the app was away says so. */
    private static void ended(KtFileWork.Ended e) {
        if (appShown) return; String[] t = KtFileWork.finished(e, lang()); if (t == null) return; channels();
        Notification n = new NotificationCompat.Builder(app, CH_DONE).setSmallIcon(e.status.equals("done") && e.failed == 0 ? android.R.drawable.stat_sys_download_done : android.R.drawable.stat_notify_error).setContentTitle(t[0]).setContentText(t[1]).setAutoCancel(true).setContentIntent(open()).build();
        try { NotificationManagerCompat.from(app).notify(NOTE_DONE, n); } catch (SecurityException ignored) {}
    }
    /** The notification's Cancel. */
    public static class Actions extends BroadcastReceiver { @Override public void onReceive(Context c, Intent i) { if (ACT_CANCEL.equals(i.getAction())) KtFileWork.stopAll(); } }
}
