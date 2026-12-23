package app.kurokawa.tools;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.IOException;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * «Share over Wi-Fi» on the phone: KtShareServer with the files the app chose, kept alive by a notification that tells
 * its address and what was sent, with «Stop». It goes on when its sheet is closed, and ends by «Stop», after half an hour
 * in which nobody asked for anything, or with the app. Everything the user reads (page, notification) comes from the
 * app's page, in its language.
 */
final class KtShare {
    private static final String TAG = "KtShare";
    private static KtShare self;
    static synchronized KtShare get() { if (self == null) self = new KtShare(); return self; }

    private KtShareServer server; private boolean idle = false; private final List<String> chosen = new ArrayList<>();
    private volatile String title = "Kurokawa Tools", stopText = "Stop", channel = "Share over Wi-Fi", sentText = "{n}", gotText = "{n}";

    /**
     * The page's one call. With `paths` (and `names`): a new share of them, or, with `add`, more in the running one.
     * With `upload` alone: the running share's switch. Its address and how it stands come back.
     * The files are looked at without the lock: another app's file can take long to answer (one in the cloud is fetched
     * first), and the notification asks for the lock on the phone's main thread.
     */
    JSObject ask(Context c, JSObject o, File ownDir) throws Exception {
        JSArray paths = list(o, "paths"), names = list(o, "names");
        if (paths == null) { synchronized (this) { if (server != null) server.upload = o.optBoolean("upload", false) && server.running(); return status(); } }
        List<KtShareServer.Src> src = new ArrayList<>(); List<String> own = new ArrayList<>();
        for (int i = 0; i < paths.length(); i++) {
            String p = paths.getString(i), n = names != null && i < names.length() ? names.optString(i, "") : ""; File f = new File(p); if (n.isEmpty()) n = f.getName();
            if (p.startsWith("content://")) { KtShareServer.Src u = OfUri.of(c.getApplicationContext(), p, n); if (u != null) { src.add(u); own.add(p); } continue; }
            int before = src.size(); KtShareServer.collect(f, n.replace('/', '_'), src, 0); if (src.size() > before) own.add(p);
        }
        if (src.isEmpty()) throw new IOException("no files");
        return begin(c, o, ownDir, src, own);
    }
    private synchronized JSObject begin(Context c, JSObject o, File ownDir, List<KtShareServer.Src> src, List<String> own) throws Exception {
        // (Ended while its new files were looked at: said, as the computer does — a new share needs its page and words.)
        if (o.optBoolean("add", false)) { if (!running()) throw new IOException("ended"); server.add(src); chosen.addAll(own); return status(); }
        stop(); KtShareServer s = new KtShareServer(src, KtShareServer.IDLE_STOP_MS); Context app = c.getApplicationContext();
        if (!o.optString("page", "").isEmpty()) s.page = o.optString("page");
        JSArray u = list(o, "units"); if (u != null && u.length() == 5) { String[] x = new String[5]; for (int i = 0; i < 5; i++) x[i] = u.getString(i); s.units = x; }
        String into = o.optString("into", ""); File dir = into.startsWith("/") ? new File(into) : null; s.into = dir != null && KtEngine.writable(dir) ? dir : ownDir;
        s.kept = f -> { try { android.media.MediaScannerConnection.scanFile(app, new String[] { f.getAbsolutePath() }, null, null); } catch (Throwable ignored) {} };
        org.json.JSONObject t = o.optJSONObject("note"); if (t != null) { title = t.optString("title", title); stopText = t.optString("stop", stopText); channel = t.optString("channel", channel); sentText = t.optString("sent", sentText); gotText = t.optString("got", gotText); }
        server = s; idle = false; chosen.clear(); chosen.addAll(own); hold(app);
        Intent i = new Intent(app, Fg.class); try { if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(i); else app.startService(i); } catch (Throwable e) { Log.w(TAG, "service: " + e); }
        return status();
    }
    /** A file another app handed over by the system's Share menu, read from that app (allowed as long as this one is open). */
    private static final class OfUri extends KtShareServer.Src {
        private final android.content.ContentResolver from; private final android.net.Uri uri; private final long size, at = System.currentTimeMillis();
        private OfUri(android.content.ContentResolver r, android.net.Uri u, long size, String label) { super(label); from = r; uri = u; this.size = size; }
        /** Null when it cannot be read, or its size is not known (a download tells its length first). */
        static OfUri of(Context c, String link, String name) {
            android.net.Uri u = android.net.Uri.parse(link); android.content.ContentResolver r = c.getContentResolver();
            try (android.content.res.AssetFileDescriptor d = r.openAssetFileDescriptor(u, "r")) {
                if (d == null) return null; long n = d.getLength(); java.util.Map<String, Object> m = KtFiles.nameAndSize(c, u); if (n < 0) n = (Long) m.get("size"); if (n < 0) return null;
                String as = (name.isEmpty() ? String.valueOf(m.get("name")) : name).replace('/', '_'); return new OfUri(r, u, n, as);
            } catch (Exception e) { Log.w(TAG, "shared file: " + e); return null; }
        }
        @Override long size() { return size; }
        @Override long modified() { return at; }
        @Override java.io.InputStream open(long start) throws IOException {
            android.content.res.AssetFileDescriptor d; try { d = from.openAssetFileDescriptor(uri, "r"); } catch (SecurityException e) { throw new IOException(e); } if (d == null) throw new IOException("gone");
            java.io.InputStream in = d.createInputStream();
            try { for (long left = start; left > 0; ) { long n = in.skip(left); if (n <= 0) { if (in.read() < 0) throw new java.io.EOFException(); n = 1; } left -= n; } return in; } catch (IOException e) { in.close(); throw e; }
        }
    }
    private static JSArray list(JSObject o, String k) { org.json.JSONArray a = o.optJSONArray(k); if (a == null) return null; JSArray r = new JSArray(); for (int i = 0; i < a.length(); i++) r.put(a.opt(i)); return r; }

    synchronized void stop() { if (server != null) { server.stop(); if (server.endedIdle()) idle = true; } server = null; chosen.clear(); let(); }
    synchronized boolean running() { if (server != null && !server.running()) stop(); return server != null; }
    synchronized String url() { String ip = lanIp(); return ip == null || !running() ? null : "http://" + ip + ":" + server.port() + "/" + server.key + "/"; }
    synchronized JSObject status() {
        JSObject r = new JSObject(); boolean on = running(); KtShareServer s = server; r.put("running", on); r.put("url", url()); r.put("idle", idle);
        r.put("sent", on ? s.sentBytes() : 0); r.put("hits", on ? s.guestCount() : 0); r.put("files", on ? s.count() : 0); r.put("bytes", on ? s.total() : 0); r.put("received", on ? s.receivedBytes() : 0); r.put("got", on ? s.gotFiles() : 0);
        r.put("upload", on && s.upload); r.put("into", on && s.into != null ? s.into.getAbsolutePath() : ""); JSArray c = new JSArray(); for (String p : chosen) c.put(p); r.put("chosen", c); return r;
    }
    /** What the notification tells: the address, and under it what went out and came in. */
    private synchronized String[] told() {
        String u = url(); StringBuilder b = new StringBuilder(u == null ? "" : u);
        if (running()) { b.append('\n').append(sentText.replace("{n}", KtShareServer.sizeText(server.sentBytes(), server.units))); if (server.gotFiles() > 0) b.append("  ·  ").append(gotText.replace("{n}", String.valueOf(server.gotFiles()))); }
        return new String[] { title, b.toString() };
    }

    /** The phone's address on its Wi-Fi (a site-local IPv4; the hotspot's 192.168.43.1 and the like included). */
    static String lanIp() {
        try {
            String fallback = null;
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue; String nm = ni.getName();
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof java.net.Inet4Address) || a.isLoopbackAddress()) continue;
                    if (nm.startsWith("wlan") || nm.startsWith("ap") || nm.startsWith("swlan") || nm.startsWith("eth")) return a.getHostAddress();
                    if (a.isSiteLocalAddress() && fallback == null) fallback = a.getHostAddress();
                }
            }
            return fallback;
        } catch (Exception e) { return null; }
    }

    // (The phone and its Wi-Fi kept awake while a share runs, as KtService does for downloads: with the screen off, some
    // phones let the network sleep under a file on its way.)
    private android.os.PowerManager.WakeLock wake; private android.net.wifi.WifiManager.WifiLock wifi;
    private void hold(Context c) {
        try { if (wake == null) { wake = ((android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE)).newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "kurokawa:share"); wake.setReferenceCounted(false); } wake.acquire(6 * 3600 * 1000L); } catch (Throwable ignored) {}
        try { if (wifi == null) { @SuppressWarnings("deprecation") int mode = android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF; wifi = ((android.net.wifi.WifiManager) c.getSystemService(Context.WIFI_SERVICE)).createWifiLock(mode, "kurokawa:share"); wifi.setReferenceCounted(false); } wifi.acquire(); } catch (Throwable ignored) {}
    }
    private void let() { try { if (wake != null && wake.isHeld()) wake.release(); } catch (Throwable ignored) {} try { if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Throwable ignored) {} }

    /** The notification that keeps the share alive: it follows the share, and goes when the share ends. */
    public static class Fg extends Service {
        static final int NOTE = 8312; static final String CH = "kt_share_wifi", ACT_STOP = "app.kurokawa.tools.WIFI_SHARE_STOP";
        private final Handler ui = new Handler(Looper.getMainLooper()); private String last = "";
        private final Runnable tick = new Runnable() { @Override public void run() { ui.removeCallbacks(this); if (!get().running()) { end(); return; } show(false); ui.postDelayed(this, 2000); } };
        @Override public IBinder onBind(Intent i) { return null; }
        @Override public int onStartCommand(Intent i, int flags, int id) {
            if (i != null && ACT_STOP.equals(i.getAction())) { get().stop(); end(); return START_NOT_STICKY; }
            show(true); tick.run(); return START_NOT_STICKY;
        }
        private void show(boolean first) {
            String[] t = get().told(); String now = t[0] + t[1]; if (!first && now.equals(last)) return; last = now;
            android.app.NotificationManager nm = getSystemService(android.app.NotificationManager.class);
            if (Build.VERSION.SDK_INT >= 26 && nm != null) nm.createNotificationChannel(new android.app.NotificationChannel(CH, get().channel, android.app.NotificationManager.IMPORTANCE_LOW));
            PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, Fg.class).setAction(ACT_STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n = new NotificationCompat.Builder(this, CH).setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle(t[0]).setContentText(t[1].replace("\n", "  ·  ")).setStyle(new NotificationCompat.BigTextStyle().bigText(t[1])).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setContentIntent(KtService.openApp(this)).addAction(0, get().stopText, stop).build();
            if (!first) { if (nm != null) try { nm.notify(NOTE, n); } catch (SecurityException ignored) {} return; }
            try { if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(NOTE, n); } catch (Throwable e) { Log.w(TAG, "startForeground: " + e); }
        }
        private void end() { ui.removeCallbacks(tick); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
        /** The app swiped away: the share goes with it. */
        @Override public void onTaskRemoved(Intent i) { get().stop(); end(); }
        @Override public void onDestroy() { ui.removeCallbacks(tick); super.onDestroy(); }
    }
}
