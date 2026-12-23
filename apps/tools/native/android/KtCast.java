package app.kurokawa.tools;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.PowerManager;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Casting to a television on a phone: kt-core's cast/ engine through KtCore (the same one the computer runs), with
 * what only Android gives — the multicast lock while televisions are looked for (without it some phones drop the
 * answers), this phone's addresses, TLS to a Chromecast (KtCastTls), and the phone kept awake with Wi-Fi at full speed
 * while the television fetches from it. Without the Rust library there is no casting: the page then shows none.
 */
final class KtCast {
    private KtCast() {}
    private static WifiManager.MulticastLock multi; private static PowerManager.WakeLock wake; private static WifiManager.WifiLock wifi;
    private static long multiUntil;
    /** Raised by every load: an older casting's end neither closes the door nor lets the phone sleep under a newer one. */
    private static final java.util.concurrent.atomic.AtomicInteger turn = new java.util.concurrent.atomic.AtomicInteger();

    static boolean available() { return KtCore.available(); }

    /** One of the engine's methods («cast.find», «cast.load», …) with its JSON; its answer's JSON. */
    static Object call(Context c, String m, JSONObject o) throws Exception {
        if (!m.startsWith("cast.") || "cast.tls".equals(m)) throw new KtCore.Failure("no such method");
        if ("cast.find".equals(m) && o.optBoolean("again")) { listen(c, o.optInt("ms", 4000)); o.put("ifs", mine()); }
        if ("cast.load".equals(m)) {
            JSONObject t = new JSONObject(); t.put("port", KtCastTls.open()); t.put("key", KtCastTls.key()); KtCore.call("cast.tls", t.toString());
            hold(c); watch(turn.incrementAndGet());
        }
        final int t0 = turn.get(); JSONObject r;
        try { r = new JSONObject(KtCore.call(m, o.toString())); } catch (KtCore.Failure e) { if ("cast.load".equals(m)) over(t0); throw e; }
        Object x = r.opt("r");
        if (!"cast.find".equals(m) && x instanceof JSONObject && !((JSONObject) x).optBoolean("open")) over(t0);
        return x;
    }
    /** The app swiped away: the television is let go too, as nothing is left here to stop it with. */
    static void away() {
        final int t = turn.get(); if (t == 0) return;
        Thread w = new Thread(() -> { try { KtCore.call("cast.stop", "{}"); } catch (Throwable ignored) {} over(t); }, "kt-cast-away"); w.setDaemon(true); w.start();
    }
    private static synchronized void over(int t) { if (turn.get() != t) return; let(); KtCastTls.close(); }
    /** The page asks once a second while it is awake; with the screen off nobody would notice the end and the phone would stay awake for hours. */
    private static void watch(int t) {
        Thread w = new Thread(() -> {
            try {
                while (turn.get() == t) {
                    Thread.sleep(20000); JSONObject s = new JSONObject(KtCore.call("cast.status", "{}")).optJSONObject("r");
                    if (s == null || !s.optBoolean("open")) { over(t); return; }
                }
            } catch (Exception e) { over(t); }
        }, "kt-cast-watch"); w.setDaemon(true); w.start();
    }

    /** The multicast lock for a search, let go when it is over (a later search keeps it longer). */
    private static synchronized void listen(Context c, int ms) {
        try {
            if (multi == null) { multi = ((WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createMulticastLock("kurokawa:cast"); multi.setReferenceCounted(false); }
            multi.acquire();
        } catch (Throwable ignored) {}
        final long until = System.currentTimeMillis() + Math.min(15000, Math.max(500, ms)) + 1500; multiUntil = Math.max(multiUntil, until);
        Thread t = new Thread(() -> { try { Thread.sleep(until - System.currentTimeMillis()); } catch (Exception ignored) {} synchronized (KtCast.class) { if (System.currentTimeMillis() >= multiUntil - 50) try { if (multi != null && multi.isHeld()) multi.release(); } catch (Throwable ignored) {} } }, "kt-cast-lock"); t.setDaemon(true); t.start();
    }
    /** This phone's own addresses on home networks (Wi-Fi, a hotspot, a cable), not a VPN's or the mobile network's. */
    private static JSONArray mine() {
        JSONArray a = new JSONArray();
        try {
            for (java.net.NetworkInterface n : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                String nm = n.getName(); if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || nm.startsWith("rmnet") || nm.startsWith("tun") || nm.startsWith("ccmni") || nm.startsWith("dummy")) continue;
                for (java.net.InetAddress x : java.util.Collections.list(n.getInetAddresses())) if (x instanceof java.net.Inet4Address && x.isSiteLocalAddress()) a.put(x.getHostAddress());
            }
        } catch (Exception ignored) {}
        return a;
    }
    private static synchronized void hold(Context c) {
        try { if (wake == null) { wake = ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kurokawa:cast"); wake.setReferenceCounted(false); } wake.acquire(5 * 3600 * 1000L); } catch (Throwable ignored) {}
        try { if (wifi == null) { @SuppressWarnings("deprecation") int mode = WifiManager.WIFI_MODE_FULL_HIGH_PERF; wifi = ((WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createWifiLock(mode, "kurokawa:cast"); wifi.setReferenceCounted(false); } wifi.acquire(); } catch (Throwable ignored) {}
    }
    private static synchronized void let() {
        try { if (wake != null && wake.isHeld()) wake.release(); } catch (Throwable ignored) {}
        try { if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Throwable ignored) {}
    }
}
