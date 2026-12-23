package app.kurokawa.tools;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONObject;

/**
 * The player's place in the phone's own media controls (the Android side of src/player/nativeSession.ts): a media
 * session — headset and Bluetooth buttons, the lock screen, the system's media panel —, a media notification while
 * playing on in the background, and a pause when the headphones come out. What is published is KtMediaPlan's; every
 * button goes back to the page as the action its own media session would get, so it takes the same path as the
 * on-screen controls (the page's rules — paused when the app is left unless background play is on — stay its own).
 * Called on the main thread.
 */
final class KtMediaSession {
    private static final String TAG = "KtMediaSession";
    interface Sink { void action(String action, double seekTime); }
    static final int NOTE = 8321; static final String CH = "kt_player";
    static final String ACT = "app.kurokawa.tools.MEDIA.";
    private static KtMediaSession self;
    static synchronized KtMediaSession get() { if (self == null) self = new KtMediaSession(); return self; }

    private final Handler ui = new Handler(Looper.getMainLooper());
    private Context ctx; private MediaSession ms; private Sink sink; private KtMediaPlan plan;
    private String title = "", text = ""; private long durationMs = -1; private boolean hasNext, hasPrevious, playing, shown, noisyOn;
    /** The page's repeat mode (off, all, one) and shuffle, shown as buttons (shuffle only with a queue); the headset's
     *  and Bluetooth buttons taken (false: ignored — the notification's and the lock screen's still work); the artwork
     *  the page named and its picture once loaded. */
    private String repeat = "off", art = ""; private boolean shuffle, queue, buttons = true, playKey = true; private android.graphics.Bitmap artBmp;
    private Notification last;
    /** (The next episode opening: the player closes and opens again. The session, the notification and the service are
     *  let go of only a moment later, and the service held a while after a pause — else the next file, starting with the
     *  app in the background, would have to start the service from there, which Android 12+ refuses.) */
    private Runnable pendingRelease, pendingStop;
    private static final long RELEASE_MS = 2000, STOP_MS = 10000;

    private final BroadcastReceiver noisy = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction()) && playing) fire("pause", -1); } };

    void fire(String action, double seekTime) { String a = KtMediaPlan.action(action); Sink s = sink; if (a != null && s != null) try { s.action(a, seekTime); } catch (Throwable e) { Log.w(TAG, "action: " + e); } }

    /** The page's state: on (false: all taken back), title, text, playing, buffering, visible, background, next,
     *  previous, position, duration, speed (seconds). */
    void update(Context c, JSONObject o, Sink s) {
        if (!o.optBoolean("on")) { if (pendingRelease == null) { pendingRelease = this::release; ui.postDelayed(pendingRelease, RELEASE_MS); } return; }
        if (pendingRelease != null) { ui.removeCallbacks(pendingRelease); pendingRelease = null; }
        ctx = c.getApplicationContext(); sink = s;
        playing = o.optBoolean("playing"); hasNext = o.optBoolean("next"); hasPrevious = o.optBoolean("previous");
        plan = KtMediaPlan.of(true, playing, o.optBoolean("buffering"), o.optBoolean("visible", true), o.optBoolean("background"), hasNext, hasPrevious, shown);
        if (ms == null) {
            // (A paused notification left by a process that died without release — Android killed it, or it was swiped
            // away with the service already stopped —: its buttons reach nothing, so it goes.)
            if (!shown) try { NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE); if (nm != null) nm.cancel(NOTE); } catch (Throwable ignored) {}
            ms = new MediaSession(ctx, "KurokawaPlayer");
            ms.setCallback(new MediaSession.Callback() {
                @Override public void onPlay() { fire("play", -1); }
                @Override public void onPause() { fire("pause", -1); }
                @Override public void onStop() { fire("stop", -1); }
                @Override public void onSkipToNext() { fire("nexttrack", -1); }
                @Override public void onSkipToPrevious() { fire("previoustrack", -1); }
                @Override public void onFastForward() { fire("seekforward", -1); }
                @Override public void onRewind() { fire("seekbackward", -1); }
                @Override public void onSeekTo(long pos) { fire("seekto", pos / 1000.0); }
                @Override public void onCustomAction(String action, android.os.Bundle extras) { if ("repeat".equals(action) || "shuffle".equals(action)) fire(action, -1); }
                // (Player › «Headset and Bluetooth buttons» off: their presses taken and dropped — a car or a faulty earbud
                // no longer pauses or skips; the lock screen's and the notification's buttons do not come this way.)
                @Override public boolean onMediaButtonEvent(Intent i) {
                    android.view.KeyEvent k = null; try { k = i.getParcelableExtra(Intent.EXTRA_KEY_EVENT); } catch (Throwable ignored) {}
                    return KtMediaPlan.dropKey(k == null ? -1 : k.getKeyCode(), buttons, playKey) || super.onMediaButtonEvent(i); }
            }, ui);
            try { ms.setSessionActivity(KtService.openApp(ctx)); } catch (Throwable ignored) {}
        }
        repeat = o.optString("repeat", "off"); shuffle = o.optBoolean("shuffle"); queue = o.optBoolean("queue"); buttons = o.optBoolean("buttons", true); playKey = o.optBoolean("playKey", true);
        String newArt = o.optString("art", ""); if (!newArt.equals(art)) { art = newArt; artBmp = null; loadArt(newArt); durationMs = -2; /* (the metadata made again, without the old picture) */ }
        String t = o.optString("title", ""), x = o.optString("text", ""); double d = o.optDouble("duration", -1); long dm = d > 0 && !Double.isInfinite(d) ? Math.round(d * 1000) : -1;
        if (!t.equals(title) || !x.equals(text) || dm != durationMs) { title = t; text = x; durationMs = dm; meta(); }
        double pos = Math.max(0, o.optDouble("position", 0)); float speed = (float) o.optDouble("speed", 1);
        PlaybackState.Builder st = new PlaybackState.Builder().setActions(plan.actions).setState(plan.state, Math.round(pos * 1000), plan.state == KtMediaPlan.S_PLAYING ? speed : 0f, SystemClock.elapsedRealtime());
        // (Repeat and shuffle as the session's own buttons — the lock screen, a watch, a car show them —; the page cycles them.)
        if (plan.active) { String[] w = KtMediaPlan.words(lang(ctx));
            st.addCustomAction(new PlaybackState.CustomAction.Builder("repeat", w[5], icon(KtMediaPlan.repeatIcon(repeat), android.R.drawable.ic_menu_rotate)).build());
            if (queue) st.addCustomAction(new PlaybackState.CustomAction.Builder("shuffle", w[6], icon(KtMediaPlan.shuffleIcon(shuffle), android.R.drawable.ic_menu_sort_by_size)).build()); }
        ms.setPlaybackState(st.build());
        ms.setActive(plan.active);
        noisy(plan.active && playing);
        note();
    }

    /** The title, the text, the length and the artwork (the lock screen's and the system's media panel's picture). */
    private void meta() {
        if (ms == null) return;
        MediaMetadata.Builder m = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, text).putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, text);
        if (durationMs > 0) m.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
        if (artBmp != null) m.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artBmp).putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, artBmp);
        try { ms.setMetadata(m.build()); } catch (Throwable e) { Log.w(TAG, "metadata: " + e); }
    }
    /** The app's own drawable by name (res/drawable, copied by overlay.mjs), the system's `fallback` when missing. */
    private int icon(String name, int fallback) { try { int id = ctx.getResources().getIdentifier(name, "drawable", ctx.getPackageName()); return id != 0 ? id : fallback; } catch (Throwable e) { return fallback; } }
    /** The artwork read off the main thread — a cover's address, a frame the page drew (data:), a file — at about 512 px;
     *  shown once it comes, if the page still names it. */
    private void loadArt(final String a) {
        final int kind = KtMediaPlan.artKind(a); if (kind == KtMediaPlan.ART_NONE) return;
        new Thread(() -> {
            byte[] b = null;
            try {
                if (kind == KtMediaPlan.ART_DATA) b = android.util.Base64.decode(a.substring(a.indexOf(";base64,") + 8), android.util.Base64.DEFAULT);
                else if (kind == KtMediaPlan.ART_FILE) { try (java.io.InputStream in = new java.io.FileInputStream(a)) { b = readAll(in); } }
                else { java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(a).openConnection(); c.setConnectTimeout(8000); c.setReadTimeout(8000);
                    try (java.io.InputStream in = c.getInputStream()) { b = readAll(in); } finally { c.disconnect(); } }
            } catch (Throwable e) { Log.w(TAG, "art: " + e); }
            if (b == null || b.length == 0) return; final byte[] bytes = b;
            android.graphics.BitmapFactory.Options op = new android.graphics.BitmapFactory.Options(); op.inJustDecodeBounds = true; android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, op);
            android.graphics.BitmapFactory.Options o2 = new android.graphics.BitmapFactory.Options(); o2.inSampleSize = KtMediaPlan.artSample(op.outWidth, op.outHeight, 512);
            final android.graphics.Bitmap bmp; try { bmp = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o2); } catch (Throwable e) { return; }
            if (bmp != null) ui.post(() -> { if (!a.equals(art) || ms == null) return; artBmp = bmp; meta(); note(); });
        }, "kt-media-art").start();
    }

    /** At most 8 MB read (a picture, not whatever an address sends). */
    private static byte[] readAll(java.io.InputStream in) throws java.io.IOException { java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[16384]; int r, all = 0; while ((r = in.read(buf)) > 0 && (all += r) < 8 << 20) out.write(buf, 0, r); return out.toByteArray(); }

    /** The headphones out (or a Bluetooth headset gone): paused, as the page's own pause. */
    private void noisy(boolean on) {
        if (on == noisyOn || ctx == null) return; noisyOn = on;
        try {
            if (on) { IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY); if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(noisy, f, Context.RECEIVER_NOT_EXPORTED); else ctx.registerReceiver(noisy, f); }
            else ctx.unregisterReceiver(noisy);
        } catch (Throwable e) { Log.w(TAG, "noisy: " + e); }
    }

    private PendingIntent button(String action) { return PendingIntent.getBroadcast(ctx, (ACT + action).hashCode(), new Intent(ctx, Buttons.class).setAction(ACT + action), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private static String lang(Context c) { @SuppressWarnings("deprecation") String l = c.getResources().getConfiguration().locale.getLanguage(); return l; }
    private static void channel(Context c, String name) {
        if (Build.VERSION.SDK_INT < 26) return; NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.getNotificationChannel(CH) == null) { NotificationChannel ch = new NotificationChannel(CH, name, NotificationManager.IMPORTANCE_LOW); ch.setShowBadge(false); nm.createNotificationChannel(ch); }
    }

    private void note() {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        // (Playing again, or no notification at all: the held service's stop is not wanted any more.)
        if (pendingStop != null && (plan == null || plan.foreground || !plan.notify)) { ui.removeCallbacks(pendingStop); pendingStop = null; }
        // (The service stopped too when the notification was swiped away before its held stop came: shown is false then.)
        if (plan == null || !plan.notify) { if (shown || Svc.running != null) { shown = false; last = null; Svc.stop(true); try { if (nm != null) nm.cancel(NOTE); } catch (Throwable ignored) {} } return; }
        String[] w = KtMediaPlan.words(lang(ctx));
        channel(ctx, w[0]);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CH) : new Notification.Builder(ctx);
        if (artBmp != null) b.setLargeIcon(artBmp);
        b.setSmallIcon(playing ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause).setContentTitle(title).setContentText(text).setContentIntent(KtService.openApp(ctx))
            .setDeleteIntent(button("dismiss")).setVisibility(Notification.VISIBILITY_PUBLIC).setShowWhen(false).setOngoing(plan.foreground).setOnlyAlertOnce(true);
        int n = 0; int[] compact = new int[3];
        if (hasPrevious) { b.addAction(android.R.drawable.ic_media_previous, w[4], button("previoustrack")); compact[n] = n; n++; }
        b.addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? w[2] : w[1], button(playing ? "pause" : "play")); compact[n] = n; n++;
        if (hasNext) { b.addAction(android.R.drawable.ic_media_next, w[3], button("nexttrack")); compact[n] = n; n++; }
        // (Repeat, and shuffle with a queue, after them: shown when the notification is opened, not in its short form.)
        b.addAction(icon(KtMediaPlan.repeatIcon(repeat), android.R.drawable.ic_menu_rotate), w[5], button("repeat"));
        if (queue) b.addAction(icon(KtMediaPlan.shuffleIcon(shuffle), android.R.drawable.ic_menu_sort_by_size), w[6], button("shuffle"));
        b.setStyle(new Notification.MediaStyle().setMediaSession(ms.getSessionToken()).setShowActionsInCompactView(java.util.Arrays.copyOf(compact, n)));
        last = b.build(); shown = true;
        if (plan.foreground) { if (!Svc.foreground(last)) { try { Intent i = new Intent(ctx, Svc.class); if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i); } catch (Throwable e) { Log.w(TAG, "service: " + e); } } }
        else if (pendingStop == null && Svc.running != null) { pendingStop = () -> { pendingStop = null; if (plan == null || !plan.foreground) Svc.stop(false); }; ui.postDelayed(pendingStop, STOP_MS); }
        try { if (nm != null) nm.notify(NOTE, last); } catch (Throwable e) { Log.w(TAG, "notify: " + e); }
    }

    /** The player closed (or the app gone): the session, the notification, the service and the receiver taken back. */
    void release() {
        if (pendingRelease != null) { ui.removeCallbacks(pendingRelease); pendingRelease = null; } if (pendingStop != null) { ui.removeCallbacks(pendingStop); pendingStop = null; }
        noisy(false); sink = null; plan = null; title = ""; text = ""; durationMs = -1; playing = false; art = ""; artBmp = null; repeat = "off"; shuffle = false; queue = false; buttons = true; playKey = true;
        if (ms != null) { try { ms.setActive(false); ms.release(); } catch (Throwable ignored) {} ms = null; }
        if (shown || last != null) { shown = false; last = null; Svc.stop(true); try { NotificationManager nm = ctx == null ? null : (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE); if (nm != null) nm.cancel(NOTE); } catch (Throwable ignored) {} }
    }

    /** The notification's buttons (play, pause, next, previous, repeat, shuffle) and its swipe away. */
    public static class Buttons extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            String a = i.getAction(); if (a == null || !a.startsWith(ACT)) return; final String b = a.substring(ACT.length());
            KtMediaSession s = get(); final Context app = c.getApplicationContext();
            // (No player to take it — a notification left by a process that is gone —: the notification goes.)
            s.ui.post(() -> { if ("dismiss".equals(b)) s.shown = false; else if (s.sink == null) { try { NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE); if (nm != null) nm.cancel(NOTE); } catch (Throwable ignored) {} } else s.fire(b, -1); });
        }
    }

    /** Keeps the app running while a video plays on in the background (type mediaPlayback), with the notification. */
    public static class Svc extends Service {
        private static Svc running;
        @Override public IBinder onBind(Intent i) { return null; }
        @Override public int onStartCommand(Intent i, int flags, int id) {
            running = this; KtMediaSession m = get(); Notification n = m.last;
            // (Started with startForegroundService: it must go to the foreground even when the player stopped or paused
            // meanwhile — else Android closes the app —, and then let go at once.)
            if (n == null) { channel(this, KtMediaPlan.words(lang(this))[0]); n = (Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this)).setSmallIcon(android.R.drawable.ic_media_pause).build(); }
            boolean up = up(n);
            if (!up || m.last == null || m.plan == null || !m.plan.foreground) stop(m.last == null);
            return START_NOT_STICKY;
        }
        private boolean up(Notification n) {
            try { if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK); else startForeground(NOTE, n); return true; }
            catch (Throwable e) { Log.w(TAG, "startForeground: " + e); return false; }
        }
        /** Held in the foreground with this notification, when the service runs already. */
        static boolean foreground(Notification n) { Svc s = running; return s != null && s.up(n); }
        /** Let go of the foreground (the notification kept unless remove) and stopped. */
        @SuppressWarnings("deprecation") static void stop(boolean remove) {
            Svc s = running; if (s == null) return; running = null;
            try { if (Build.VERSION.SDK_INT >= 24) s.stopForeground(remove ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH); else s.stopForeground(remove); } catch (Throwable ignored) {}
            s.stopSelf();
        }
        // (The app swiped away from the recent apps: nothing left to control.)
        @Override public void onTaskRemoved(Intent i) { new Handler(Looper.getMainLooper()).post(() -> get().release()); KtCast.away(); super.onTaskRemoved(i); }
        @Override public void onDestroy() { if (running == this) running = null; super.onDestroy(); }
    }
}
