package app.kurokawa.tools;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The page's door to the engine (KtEngine): every call runs off the main thread and answers with the task
 * JSON the page knows; `tasksChanged` events carry the whole list as it moves. Also: a plain file download with
 * progress (`downloadFile`, for an app's APK), the installer, the device's ABIs, another app's presence.
 */
// (The phone's videos asked through Capacitor's own permission request, so mediaAccess({ask}) answers after the
// system's dialog. One alias per permission: only those the Android version has are asked, and all are in the manifest.)
@CapacitorPlugin(name = "KurokawaTools", permissions = {
    @Permission(alias = "mediaVideo", strings = { "android.permission.READ_MEDIA_VIDEO" }),
    @Permission(alias = "mediaPicked", strings = { "android.permission.READ_MEDIA_VISUAL_USER_SELECTED" }),
    @Permission(alias = "mediaStorage", strings = { "android.permission.READ_EXTERNAL_STORAGE" })
})
public class KtPlugin extends Plugin {
    /** One engine for the app's whole life, not one per screen: swiped away from the recent apps, the screen goes but the
     *  downloads' service keeps the app alive. An engine belonging to the screen was made a second time when the app was
     *  opened again: it showed the running downloads as paused, stopped the service that kept them alive, and — resumed —
     *  two engines wrote into the same file. */
    private static KtEngine engine;
    private final ExecutorService bg = Executors.newCachedThreadPool();
    private final java.util.Map<String, AtomicBoolean> downloads = new java.util.concurrent.ConcurrentHashMap<>();
    private static volatile JSONArray lastTasks = new JSONArray();

    private KtEngine engine() {
        synchronized (KtPlugin.class) {
            if (engine == null) { final android.content.Context app = getContext().getApplicationContext(); engine = new KtEngine(app, (tasks) -> tasksChanged(app, tasks)); }
            return engine;
        }
    }
    private static void tasksChanged(android.content.Context app, JSONArray tasks) {
        // (A finished or failed one, told once in its own notification.)
        try { noteFinished(app, lastTasks, tasks); } catch (Exception ignored) {}
        lastTasks = tasks;
        // (Not sent to the page while the app is in the background: every second the whole list went to a web view that
        // was not drawing, piling up on the main thread until Android found the app not responding and closed it —
        // the downloads with it. Sent once when the app comes back.)
        KtPlugin p = self;
        if (p != null) { if (p.visible) { JSObject ev = new JSObject(); try { ev.put("tasks", new JSArray(tasks.toString())); } catch (Exception ignored) {} p.notifyListeners("tasksChanged", ev); } else p.behind = true; }
        KtService.update(app, tasks); KtHome.downloads(app, tasks);
        KtService.maybeStop(app, engine);
    }
    private static void noteFinished(android.content.Context c, JSONArray before, JSONArray after) {
        java.util.Map<String, String> was = new java.util.HashMap<>();
        for (int i = 0; i < before.length(); i++) { JSONObject t = before.optJSONObject(i); if (t != null) was.put(t.optString("id"), t.optString("state")); }
        for (int i = 0; i < after.length(); i++) { JSONObject t = after.optJSONObject(i); if (t == null) continue; String st = t.optString("state"); String w = was.get(t.optString("id")); if (w == null || w.equals(st)) continue; if ("done".equals(st) || "seeding".equals(st) && !"seeding".equals(w) && "downloading".equals(w)) { if (!forStream(t)) KtService.finished(c, t.optString("name"), true, null); } else if ("failed".equals(st)) KtService.finished(c, t.optString("name"), false, t.optString("error", null)); }
    }
    /** Made by a stream, or the next episode fetched ahead while one plays (the marks the page puts in the download): not a
     *  download the user started, so its end is no notification — the app shows a small line (player/loadedPill.ts). */
    static boolean forStream(JSONObject t) { JSONObject m = t.optJSONObject("meta"); return m != null && (m.optBoolean("streamMade") || m.optBoolean("prefetched")); }
    private volatile boolean visible = true, behind = false;
    @Override protected void handleOnPause() { super.handleOnPause(); visible = KtFileService.appShown = false; }
    @Override protected void handleOnDestroy() { visible = false; if (self == this) self = null; stopTurnWatch(); try { KtMediaSession.get().release(); } catch (Throwable ignored) {} try { KtMpv.get().left(getBridge().getWebView()); } catch (Throwable ignored) {} if (KtBattery.sink == battery) { KtBattery.sink = null; try { KtBattery.reset(getContext()); } catch (Throwable ignored) {} } super.handleOnDestroy(); }
    @Override protected void handleOnResume() { super.handleOnResume(); visible = KtFileService.appShown = true; if (reading != null) reading.again(); KtMangaJobs.watch(getContext()); if (behind) { behind = false; JSObject ev = new JSObject(); try { ev.put("tasks", new JSArray(lastTasks.toString())); } catch (Exception ignored) {} notifyListeners("tasksChanged", ev); }
        // (0.21 P2: back from the «Nearby devices» dialog — the device battery page told the answer.)
        if (KtBattery.askPending) { KtBattery.askPending = false; final android.app.Activity a = getActivity(); bg.execute(() -> batteryEvent(KtBattery.state(getContext(), a))); } }
    private static volatile KtPlugin self;
    /** The engine when the app made it (for the notification's and the tile's buttons). */
    static KtEngine engineIfAny() { return engine; }
    /** The page told that something waits for it (what: it asks itself); nothing while no page runs. */
    static void tell(String event) { KtPlugin p = self; if (p == null) return; try { p.notifyListeners(event, new JSObject()); } catch (Exception ignored) {} }
    /** The id of the download that has just ended, by its name (the newest of that name in that state), or null. */
    static String taskNamed(String name, boolean ok) {
        KtEngine e = engineIfAny(); if (e == null || name == null) return null; String id = null; long at = -1; try { JSONArray l = e.list(); for (int i = 0; i < l.length(); i++) { JSONObject t = l.optJSONObject(i); if (t == null || !name.equals(t.optString("name")) || ok == "failed".equals(t.optString("state"))) continue; long x = Math.max(t.optLong("doneAt"), t.optLong("addedAt")); if (x >= at) { at = x; id = t.optString("id"); } } } catch (Throwable ignored) {} return id;
    }
    /** (The browser brought back by Android alone, the app's own page not yet made again: what it hands over waits for that.) */
    private static final java.util.List<JSONObject> EARLY = new java.util.ArrayList<>();
    /** The browser's names are asked as chosen, also when Android brought the browser back without the app's page (load). */
    static void browserAlone(android.content.Context c) { if (self != null) return; wireDoh(); dohChosen(c); }
    private static void dohChosen(android.content.Context c) { try { android.content.SharedPreferences sp = c.getSharedPreferences("kt", android.content.Context.MODE_PRIVATE); KrDoh.provider = sp.getString("doh", "off"); KrDoh.browserProvider = sp.getString("dohBrowser", "off"); KrDoh.split = sp.getString("dohSplit", "auto"); KrDoh.allowSystem = sp.getBoolean("dohSystem", false); } catch (Exception ignored) {} }
    /** From the app's browser: a link to add, or the links of a page to pick from (event «browser»). */
    static void browserEvent(JSONObject o) { KtPlugin p = self; if (p == null) { synchronized (EARLY) { if (EARLY.size() < 20) EARLY.add(o); } return; } try { p.notifyListeners("browser", JSObject.fromJSONObject(o), true); } catch (Exception ignored) {} }
    @PluginMethod public void browse(PluginCall call) {
        Intent i = new Intent(getContext(), KtBrowserActivity.class); i.putExtra(KtBrowserActivity.EXTRA_URL, call.getString("url", "")); JSObject rp = call.getObject("replay", null); if (rp != null) i.putExtra("replay", rp.toString()); JSObject words = call.getObject("words", null); if (words != null) try { i.putExtra(KtBrowserActivity.EXTRA_DRESS, new JSONObject().put("words", words).put("look", call.getObject("look", new JSObject())).toString()); } catch (Exception ignored) {} i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i); call.resolve();
    }
    /** What the app's browser keeps — the choices for sites, the ad list's switch, bookmarks, history —, read or changed (KtBrowserStore.op). */
    @PluginMethod public void browserData(PluginCall call) { try { call.resolve(JSObject.fromJSONObject(KtBrowserStore.op(getContext(), call.getData()))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }
    @Override public void load() { wireDoh(); self = this; KtMangaJobs.appHere(getContext()); applyPickerDefault(); KtBattery.sink = battery; try { KtBattery.reset(getContext()); } catch (Throwable ignored) {} dohChosen(getContext()); java.util.List<JSONObject> early; synchronized (EARLY) { early = new java.util.ArrayList<>(EARLY); EARLY.clear(); } for (JSONObject o : early) browserEvent(o);
        // (0.21 P9: no automatic DoH probe on a metered connection.)
        try { final android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE); if (cm != null) KrDoh.metered = cm::isActiveNetworkMetered; } catch (Throwable ignored) {} bg.execute(KtPlugin::applyDohProxy); bg.execute(this::engine); rustCore(); }
    /** The Rust core (stage M0–M1, KtCore): its state in the log, «Rust core: 0.1.0» or «Rust core: absent»; on a
     *  debuggable build its shadow mode on (each download rule also asked of Rust, differences counted — Java's answer
     *  used). Off the main thread; nothing changes for the user whether the library is there or not. */
    private void rustCore() {
        try { KtFileService.init(getContext()); } catch (Throwable ignored) {}
        try { KtCore.log = (line) -> android.util.Log.i("KtCore", line); KtCore.shadow = (getContext().getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0; } catch (Throwable ignored) {}
        bg.execute(() -> { try { KtCore.available(); } catch (Throwable ignored) {} });
        // (Stage M5: the file jobs' engine as chosen, their shadow on debuggable builds, their journals in private storage.)
        try { KtFileExec.choice = "rust".equals(getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).getString("fileEngine", "classic")) ? "rust" : "classic"; KtFileExec.shadow = KtCore.shadow; KtFileExec.journalDir = new File(getContext().getFilesDir(), "filejobs"); } catch (Throwable ignored) {}
    }
    /** The web views pointed at the app's own proxy (KrDohProxy) while DoH is on — every connection they make resolved
     *  through the resolver, the hello split — and set free of it when off. The app's own page (localhost) and the home
     *  network stay direct. */
    /** (Off the main thread: it binds, connects to itself and talks to the resolver.) */
    static void applyDohProxy() {
        try {
            if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.PROXY_OVERRIDE)) { KrDoh.note("proxy", null, null, -1, "unsupported"); return; }
            if (KrDoh.on()) {
                int port = KrDohProxy.start();
                androidx.webkit.ProxyConfig cfg = new androidx.webkit.ProxyConfig.Builder().addProxyRule("127.0.0.1:" + port).addBypassRule("127.0.0.1").addBypassRule("localhost").addBypassRule("10.0.0.0/8").addBypassRule("192.168.0.0/16").addBypassRule("172.16.0.0/12").bypassSimpleHostnames().build();
                androidx.webkit.ProxyController.getInstance().setProxyOverride(cfg, Runnable::run, () -> KrDoh.note("proxy", null, "127.0.0.1:" + port, -1, "web views routed"));
            } else {
                androidx.webkit.ProxyController.getInstance().clearProxyOverride(Runnable::run, () -> {});
                KrDohProxy.stop();
            }
        } catch (Throwable e) { KrDoh.note("proxy", null, null, -1, "error: " + e.getMessage()); }
    }
    /** The web views set free of the proxy (and it stopped) when they could not reach it: the requests the app makes for
     *  them (KtDohWeb) take over, as before the proxy. */
    static void dropProxy(String why) {
        KrDoh.note("proxy", null, null, -1, "dropped: " + why);
        try { androidx.webkit.ProxyController.getInstance().clearProxyOverride(Runnable::run, () -> {}); } catch (Throwable ignored) {}
        KrDohProxy.stop();
    }
    static boolean proxyUsable() { try { return androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.PROXY_OVERRIDE); } catch (Throwable e) { return false; } }

    private interface Work { void run() throws Exception; }
    private void run(PluginCall call, Work w) { bg.execute(() -> { try { w.run(); } catch (Throwable e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e instanceof Exception ? (Exception) e : new Exception(e)); } }); }
    private static JSObject obj(JSONObject o) { try { return JSObject.fromJSONObject(o); } catch (Exception e) { return new JSObject(); } }

    @PluginMethod public void pauseAll(PluginCall call) { run(call, () -> { engine().pauseAll(); call.resolve(); }); }
    @PluginMethod public void resumeAll(PluginCall call) { run(call, () -> { engine().resumeAll(); call.resolve(); }); }
    /** A finished file handed to Android's share sheet (another app, a chat, Nearby Share). */
    /** Files shared over Wi-Fi: a page another device opens; its address (null when the phone has no network). KtShare.ask. */
    @PluginMethod public void shareWifi(PluginCall call) { run(call, () -> call.resolve(KtShare.get().ask(getContext(), call.getData(), engine().defaultDir()))); }
    /** A video handed in by another app (MainActivity handMedia, KtHanded): taken by the page — at its start, before its
     *  first screen, and on each «kt:handed» event. */
    @PluginMethod public void takePlay(PluginCall call) { try { call.resolve(new JSObject(KtHanded.take())); } catch (org.json.JSONException e) { call.resolve(); } }
    /** The player closed on something another app asked to play: its position handed back (MainActivity). */
    @PluginMethod public void playerDone(PluginCall call) { android.app.Activity a = getActivity(); if (a instanceof MainActivity) ((MainActivity) a).playerDone(call.getInt("position", 0), call.getInt("duration", 0), call.getString("endBy", "user")); call.resolve(); }
    /** The other apps on this network that answer the LAN finder's probe (KtLanRules; the computer's remote.rs answers
     *  while its phone remote is on): [{ id, name, plat, ver, host, port }], this phone left out. */
    @PluginMethod public void lanFind(PluginCall call) {
        final int ms = Math.max(400, Math.min(5000, call.getInt("ms", 1500)));
        new Thread(() -> {
            JSArray out = new JSArray(); java.util.Set<String> seen = new java.util.HashSet<>();
            try (java.net.DatagramSocket so = new java.net.DatagramSocket()) {
                so.setBroadcast(true); so.setSoTimeout(150);
                java.util.List<java.net.InetAddress> to = new java.util.ArrayList<>(); to.add(java.net.InetAddress.getByName("255.255.255.255"));
                String sb = KtLanRules.subnetBroadcast(KtRemote.localIp()); if (sb != null) to.add(java.net.InetAddress.getByName(sb));
                long end = System.currentTimeMillis() + ms, nextProbe = 0; byte[] buf = new byte[2048];
                while (System.currentTimeMillis() < end) {
                    // (Asked three times over the window: a probe can be lost on Wi-Fi.)
                    if (System.currentTimeMillis() >= nextProbe) { for (java.net.InetAddress a : to) { try { so.send(new java.net.DatagramPacket(KtLanRules.PROBE, KtLanRules.PROBE.length, a, KtLanRules.DISCOVER_PORT)); } catch (java.io.IOException ignored) {} } nextProbe = System.currentTimeMillis() + ms / 3 + 1; }
                    java.net.DatagramPacket pk = new java.net.DatagramPacket(buf, buf.length);
                    try { so.receive(pk); } catch (java.net.SocketTimeoutException e) { continue; }
                    KtLanRules.Peer p = KtLanRules.parse(pk.getData(), pk.getLength()); if (p == null || !(pk.getAddress() instanceof java.net.Inet4Address) || !seen.add(p.id)) continue;
                    JSObject o = new JSObject(); o.put("id", p.id); o.put("name", p.name); o.put("plat", p.plat); o.put("ver", p.ver); o.put("host", pk.getAddress().getHostAddress()); o.put("port", p.port); out.put(o);
                }
            } catch (Exception e) { /* no network: none found */ }
            JSObject r = new JSObject(); r.put("peers", out); call.resolve(r);
        }, "kt-lan-find").start();
    }
    /** This phone as the LAN finder shows it to others: { id (kept), name, plat, ver }. */
    @PluginMethod public void lanIdentity(PluginCall call) {
        android.content.SharedPreferences sp = getContext().getSharedPreferences("kt_lan", android.content.Context.MODE_PRIVATE); String id = sp.getString("id", null);
        if (id == null || id.length() != 16) { byte[] b = new byte[8]; new java.security.SecureRandom().nextBytes(b); StringBuilder x = new StringBuilder(); for (byte v : b) x.append(String.format(java.util.Locale.ROOT, "%02x", v)); id = x.toString(); sp.edit().putString("id", id).apply(); }
        String name = null; try { name = android.provider.Settings.Global.getString(getContext().getContentResolver(), "device_name"); } catch (Exception ignored) {}
        if (name == null || name.trim().isEmpty()) name = android.os.Build.MODEL;
        String ver = ""; try { ver = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName; } catch (Exception ignored) {}
        JSObject r = new JSObject(); r.put("id", id); r.put("name", name == null ? "Android" : name.trim()); r.put("plat", "android"); r.put("ver", ver == null ? "" : ver); call.resolve(r);
    }
    @PluginMethod public void shareWifiStop(PluginCall call) { KtShare.get().stop(); call.resolve(); }
    @PluginMethod public void shareWifiStatus(PluginCall call) { call.resolve(KtShare.get().status()); }
    @PluginMethod public void shareFile(PluginCall call) {
        try {
            File f = new File(call.getString("path", "")); if (!f.isFile()) { call.reject("notFound"); return; }
            Uri u = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_SEND).setType(mimeOf(f.getName()) == null ? "*/*" : mimeOf(f.getName())).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent ch = Intent.createChooser(i, call.getString("title", f.getName())); ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(ch); call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }
    @PluginMethod public void list(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("tasks", new JSArray(engine().list().toString())); call.resolve(r); }); }
    /** Android 13+: notifications are off for an app until it asks — so the downloads' progress never showed. Asked
     *  once, when the first download is added (the system's own dialog). */
    private static volatile boolean notifyAsked = false;
    private void askNotify() {
        if (Build.VERSION.SDK_INT < 33 || notifyAsked) return; notifyAsked = true;
        try { if (getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) return; android.app.Activity a = getActivity(); if (a != null) a.runOnUiThread(() -> { try { a.requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 4712); } catch (Throwable ignored) {} }); } catch (Throwable ignored) {}
    }
    /* ---------- the screen translator (Translate on screen add-on) ---------- */
    private static boolean a11yOn(android.content.Context c) {
        if (KtScreenA11y.self != null) return true;
        try { String on = android.provider.Settings.Secure.getString(c.getContentResolver(), android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES); return on != null && on.contains(c.getPackageName() + "/") && on.contains("KtScreenA11y"); } catch (Throwable e) { return false; }
    }
    /** What the floating translator may do now: appear on top, read the screen's text, a picture of it; running or not. */
    @PluginMethod public void screenStatus(PluginCall call) {
        android.content.Context c = getContext(); JSObject r = new JSObject();
        r.put("overlay", android.provider.Settings.canDrawOverlays(c)); r.put("a11y", a11yOn(c)); r.put("a11yLive", KtScreenA11y.self != null); r.put("a11yBuild", KtScreenA11y.declared(c)); r.put("running", KtScreenService.self != null); r.put("capture", KtScreenCapture.ready());
        r.put("notify", androidx.core.app.NotificationManagerCompat.from(c).areNotificationsEnabled());
        try { android.os.PowerManager pm = (android.os.PowerManager) c.getSystemService(android.content.Context.POWER_SERVICE); r.put("battery", pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName())); } catch (Throwable e) { r.put("battery", false); }
        r.put("tile", Build.VERSION.SDK_INT >= 33); r.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(r);
    }
    /** The system's page for one permission: appear on top, accessibility, battery, notifications; or the tile added (Android 13+). */
    @PluginMethod public void screenPermission(PluginCall call) {
        android.content.Context c = getContext(); String what = call.getString("what", "overlay"); android.content.Intent i = null;
        switch (what) {
            case "overlay": i = new android.content.Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:" + c.getPackageName())); break;
            case "a11y": i = new android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS); break;
            case "battery": i = new android.content.Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS); break;
            case "app": i = new android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + c.getPackageName())); break;
            case "tile":
                if (Build.VERSION.SDK_INT >= 33) { try { android.app.StatusBarManager sb = c.getSystemService(android.app.StatusBarManager.class); sb.requestAddTileService(new android.content.ComponentName(c, KtScreenTile.class), c.getString(c.getResources().getIdentifier("kt_screen_tile", "string", c.getPackageName())), android.graphics.drawable.Icon.createWithResource(c, android.R.drawable.ic_menu_view), c.getMainExecutor(), (res) -> {}); } catch (Throwable ignored) {} }
                call.resolve(); return;
        }
        try { if (i != null) { i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(i); } } catch (Throwable e) { try { c.startActivity(new android.content.Intent(android.provider.Settings.ACTION_SETTINGS).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Throwable ignored) {} }
        call.resolve();
    }
    /** The translator's settings kept (the bubble reads them; a running one is told). */
    @PluginMethod public void screenConfig(PluginCall call) {
        JSObject cfg = call.getObject("config", new JSObject());
        getContext().getSharedPreferences(KtScreenService.PREFS, android.content.Context.MODE_PRIVATE).edit().putString("config", cfg.toString()).apply();
        if (Boolean.TRUE.equals(call.getBoolean("clearFixed", false))) getContext().getSharedPreferences(KtScreenService.PREFS, android.content.Context.MODE_PRIVATE).edit().remove("fl").remove("ft").remove("fr").remove("fb").apply();
        // (The cache is not emptied: it is keyed by the translator, the languages and the glossary — a size or a colour changed asks nothing again.)
        if (KtScreenService.self != null) try { getContext().startService(new android.content.Intent(getContext(), KtScreenService.class).setAction(KtScreenService.ACT_CONFIG)); } catch (Throwable ignored) {}
        call.resolve();
    }
    /** «Translate screen» as an app of its own (the app drawer, the phone's sidebar): shown or hidden; `pin`: also
     *  offered for the home screen (Android's own dialog). */
    @PluginMethod public void screenShortcut(PluginCall call) {
        android.content.Context c = getContext(); android.content.ComponentName cn = new android.content.ComponentName(c, KtScreenLaunch.class); PackageManager pm = c.getPackageManager();
        Boolean show = call.getBoolean("show", null);
        if (show != null) pm.setComponentEnabledSetting(cn, show ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        boolean pinned = false;
        if (Boolean.TRUE.equals(call.getBoolean("pin", false))) {
            try {
                androidx.core.content.pm.ShortcutInfoCompat sc = new androidx.core.content.pm.ShortcutInfoCompat.Builder(c, "kt-screen").setShortLabel(c.getString(c.getResources().getIdentifier("kt_screen_tile", "string", c.getPackageName())))
                    .setIcon(androidx.core.graphics.drawable.IconCompat.createWithResource(c, c.getResources().getIdentifier("ic_launcher", "mipmap", c.getPackageName())))
                    .setIntent(new Intent(c, KtScreenLaunch.class).setAction(Intent.ACTION_VIEW).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)).build();
                if (pm.getComponentEnabledSetting(cn) != PackageManager.COMPONENT_ENABLED_STATE_ENABLED) pm.setComponentEnabledSetting(cn, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
                pinned = androidx.core.content.pm.ShortcutManagerCompat.isRequestPinShortcutSupported(c) && androidx.core.content.pm.ShortcutManagerCompat.requestPinShortcut(c, sc, null);
            } catch (Throwable ignored) {}
        }
        JSObject r = new JSObject(); r.put("shown", pm.getComponentEnabledSetting(cn) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED); r.put("pinned", pinned); call.resolve(r);
    }
    @PluginMethod public void screenStart(PluginCall call) {
        if (!android.provider.Settings.canDrawOverlays(getContext())) { call.reject("overlay"); return; }
        askNotify();
        try { KtScreenService.start(getContext(), KtScreenService.ACT_START); call.resolve(); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
    }
    @PluginMethod public void screenStop(PluginCall call) { KtScreenService.stop(getContext()); call.resolve(); }
    /** A try of the translator as set: the lines given, translated (the page's «Try it»). */
    @PluginMethod public void screenTranslate(PluginCall call) {
        final JSObject cfg = call.getObject("config", null); final JSArray texts = call.getArray("texts", new JSArray());
        bg.execute(() -> {
            try {
                java.util.List<String> in = new java.util.ArrayList<>(); for (int k = 0; k < texts.length(); k++) in.add(texts.getString(k));
                java.util.Map<String, Object> m = cfg != null ? KtJson.obj(KtJson.parse(cfg.toString())) : KtScreenService.config(getContext());
                java.util.List<String> out = KtTranslate.translate(in, KtTranslate.Config.from(m));
                JSObject r = new JSObject(); r.put("texts", new JSArray(out)); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    @PluginMethod public void screenHistory(PluginCall call) {
        android.content.SharedPreferences sp = getContext().getSharedPreferences(KtScreenService.PREFS, android.content.Context.MODE_PRIVATE);
        if (Boolean.TRUE.equals(call.getBoolean("clear", false))) sp.edit().remove("history").apply();
        try { JSObject r = new JSObject(); r.put("items", new JSArray(sp.getString("history", "[]"))); call.resolve(r); } catch (Exception e) { call.reject(e.getMessage()); }
    }
    /** Whether the app may write to `dir`; whether it has «All files access» (Android 11+), or the storage
     *  permission (older); `ask`: Android's page for it (or its dialog). */
    @PluginMethod public void folderAccess(PluginCall call) {
        String dir = call.getString("dir", ""); boolean ask = Boolean.TRUE.equals(call.getBoolean("ask", false)); android.content.Context c = getContext();
        boolean all = Build.VERSION.SDK_INT >= 30 ? android.os.Environment.isExternalStorageManager() : c.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        if (ask && !all) {
            if (Build.VERSION.SDK_INT >= 30) {
                try { c.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                catch (Throwable e) { try { c.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Throwable ignored) {} }
            } else if (getActivity() != null) getActivity().requestPermissions(new String[] { android.Manifest.permission.WRITE_EXTERNAL_STORAGE }, 4713);
        }
        JSObject r = new JSObject(); r.put("all", all); r.put("writable", !dir.isEmpty() && !dir.startsWith("content:") && KtEngine.writable(new File(dir))); r.put("defaultDir", engine().defaultDir().getAbsolutePath()); call.resolve(r);
    }
    /** Whether notifications are allowed; `ask`: the system's dialog, or — once refused for good — the app's notification settings. */
    /** A font for the screen translator's lettering, kept in the app's own folder (where the floating translator
     *  opens it): its bytes in, its path out. */
    @PluginMethod public void screenFontAdd(PluginCall call) {
        bg.execute(() -> {
            try {
                String name = call.getString("name", "font.ttf").replaceAll("[\\\\/:*?\"<>|]+", "_"); byte[] b = android.util.Base64.decode(call.getString("b64", ""), android.util.Base64.DEFAULT);
                if (b.length < 1000 || b.length > 40_000_000) { call.reject("size"); return; }
                File dir = new File(getContext().getFilesDir(), "screen-fonts"); dir.mkdirs(); File f = new File(dir, System.currentTimeMillis() + "-" + name);
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(b); }
                try { android.graphics.Typeface.createFromFile(f); } catch (Throwable e) { f.delete(); call.reject("font"); return; }
                JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    @PluginMethod public void screenFontRemove(PluginCall call) { try { File f = new File(call.getString("path", "")); File dir = new File(getContext().getFilesDir(), "screen-fonts"); if (f.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) f.delete(); } catch (Throwable ignored) {} call.resolve(); }
    /** A job of the page's own (a clip being cut) in the notifications: its progress while it runs, then that it is
     *  done (or failed), a tap opening the app. */
    @PluginMethod public void progressNote(PluginCall call) {
        try {
            android.content.Context c = getContext(); KtService.channels(c);
            int nid = 0x4b5400 + (call.getString("id", "job").hashCode() & 0xffff); if (Boolean.TRUE.equals(call.getBoolean("gone", false))) { androidx.core.app.NotificationManagerCompat.from(c).cancel(nid); call.resolve(); return; } int pct = call.getInt("percent", -1); boolean done = Boolean.TRUE.equals(call.getBoolean("done", false)); boolean failed = Boolean.TRUE.equals(call.getBoolean("failed", false));
            Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
            android.app.PendingIntent pi = open == null ? null : android.app.PendingIntent.getActivity(c, nid, open, android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT);
            androidx.core.app.NotificationCompat.Builder b = new androidx.core.app.NotificationCompat.Builder(c, done ? KtService.CH_DONE : KtService.CH_RUN)
                .setSmallIcon(done ? (failed ? android.R.drawable.stat_notify_error : android.R.drawable.stat_sys_download_done) : android.R.drawable.stat_sys_download)
                .setContentTitle(call.getString("title", "")).setContentText(call.getString("text", "")).setOnlyAlertOnce(!done).setOngoing(!done).setAutoCancel(done);
            if (pi != null) b.setContentIntent(pi);
            if (!done) b.setProgress(100, Math.max(0, Math.min(100, pct)), pct < 0);
            androidx.core.app.NotificationManagerCompat nm = androidx.core.app.NotificationManagerCompat.from(c);
            if (nm.areNotificationsEnabled()) nm.notify(nid, b.build());
            call.resolve();
        } catch (SecurityException e) { call.resolve(); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /* ---------- the app's notices (KtNotify) and what looks for news while it is closed (KtUpdateJob) ---------- */
    @PluginMethod public void noteShow(PluginCall call) { KtNotify.show(getContext(), call.getData(), call::resolve); }
    @PluginMethod public void noteGone(PluginCall call) { KtNotify.gone(getContext(), call.getArray("ids", new JSArray()), call::resolve); }
    @PluginMethod public void noteLater(PluginCall call) { run(call, () -> { KtNotify.later(getContext(), call.getArray("list", new JSArray())); call.resolve(); }); }
    @PluginMethod public void noteTake(PluginCall call) { run(call, () -> call.resolve(obj(KtNotify.take(getContext())))); }
    @PluginMethod public void noteWords(PluginCall call) { run(call, () -> { KtNotify.said(getContext(), call.getData()); call.resolve(); }); }
    @PluginMethod public void noteState(PluginCall call) { run(call, () -> call.resolve(obj(KtNotify.state(getContext())))); }
    @PluginMethod public void noteSettings(PluginCall call) { KtNotify.settings(getContext(), call.getString("kind", null)); call.resolve(); }
    /** What to look after while the app is closed (`watch`), or nothing any more. */
    @PluginMethod public void lookPlan(PluginCall call) { run(call, () -> { KtUpdateJob.watch(getContext(), call.getObject("watch", null)); call.resolve(); }); }
    @PluginMethod public void lookTake(PluginCall call) { run(call, () -> call.resolve(obj(KtUpdateJob.take(getContext())))); }
    /** The works whose new chapters are looked for while the app is closed, or none; and what was heard of them, for the page. */
    @PluginMethod public void lookChapters(PluginCall call) { run(call, () -> { KtChapterLook.plan(getContext(), call.getObject("plan", null)); call.resolve(); }); }
    @PluginMethod public void lookRound(PluginCall call) { run(call, () -> call.resolve(obj(KtChapterLook.lines(getContext(), call.getData().optLong("from"), call.getData().optLong("drop"))))); }
    @PluginMethod public void lookState(PluginCall call) { run(call, () -> call.resolve(obj(KtUpdateJob.state(getContext())))); }
    @PluginMethod public void notifyAccess(PluginCall call) {
        android.content.Context c = getContext(); boolean on = androidx.core.app.NotificationManagerCompat.from(c).areNotificationsEnabled();
        if (!on && Boolean.TRUE.equals(call.getBoolean("ask", false))) {
            android.app.Activity a = getActivity();
            boolean dialog = Build.VERSION.SDK_INT >= 33 && a != null && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED && (!notifyAsked || a.shouldShowRequestPermissionRationale("android.permission.POST_NOTIFICATIONS"));
            if (dialog) { notifyAsked = true; a.runOnUiThread(() -> { try { a.requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 4712); } catch (Throwable ignored) {} }); }
            else try { android.content.Intent i = new android.content.Intent("android.settings.APP_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE", c.getPackageName()).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(i); } catch (Throwable ignored) {}
        }
        JSObject r = new JSObject(); r.put("granted", on); call.resolve(r);
    }
    /* ---------- device battery on the phone (0.21 P2, KtBattery): the paired Bluetooth devices, read only ---------- */
    private final KtBattery.Sink battery = this::batteryEvent;
    private void batteryEvent(JSONObject st) { try { notifyListeners("btBattery", JSObject.fromJSONObject(st)); } catch (Exception ignored) {} }
    /** Bluetooth here and on, «Nearby devices» allowed, the paired devices with what Android knows of their batteries. */
    @PluginMethod public void batteryPhoneState(PluginCall call) { final android.app.Activity a = getActivity(); run(call, () -> call.resolve(obj(KtBattery.state(getContext(), a)))); }
    /** «Allow» tapped: the system's dialog (Android 12+), or App info once Android will not show it again. */
    @PluginMethod public void batteryPhoneAsk(PluginCall call) { JSObject r = new JSObject(); r.put("access", KtBattery.ask(getContext(), getActivity())); call.resolve(r); }
    /** what: 'bluetooth' (the system's Bluetooth settings, where pairing is done) | 'app' (App info). */
    @PluginMethod public void batteryPhoneOpen(PluginCall call) { KtBattery.open(getContext(), call.getString("what", "bluetooth")); call.resolve(); }
    /** The notices' settings (set: notify, low, marks) and their words in the page's language (labels). */
    @PluginMethod public void batteryPhoneConfig(PluginCall call) { final JSObject set = call.getObject("set", null), labels = call.getObject("labels", null); run(call, () -> call.resolve(obj(KtBattery.configure(getContext(), set, labels)))); }
    /** The page open (on: true) or closed: the Bluetooth broadcasts heard while it is open or the notices are on. */
    @PluginMethod public void batteryPhoneWatch(PluginCall call) { KtBattery.page(getContext(), Boolean.TRUE.equals(call.getBoolean("on", false))); call.resolve(); }
    @PluginMethod public void add(PluginCall call) { askNotify(); run(call, () -> { JSObject r = new JSObject(); r.put("task", obj(engine().add(new JSONObject(call.getData().toString())))); call.resolve(r); }); }
    @PluginMethod public void pause(PluginCall call) { run(call, () -> { engine().pause(call.getString("id", "")); call.resolve(); }); }
    /** `anyway`: «Download now» on one held (Wi-Fi only on mobile data, a low battery) — started in spite of the hold. */
    @PluginMethod public void resume(PluginCall call) { run(call, () -> { engine().resume(call.getString("id", ""), Boolean.TRUE.equals(call.getBoolean("anyway", false))); call.resolve(); }); }
    @PluginMethod public void moveFinished(PluginCall call) { bg.execute(() -> { try { JSObject r = new JSObject(); r.put("moved", engine().moveFinished(call.getString("dir", ""))); r.put("dir", engine().defaultDir().getAbsolutePath()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void remove(PluginCall call) { run(call, () -> { engine().remove(call.getString("id", ""), Boolean.TRUE.equals(call.getBoolean("deleteFiles", false))); call.resolve(); }); }
    @PluginMethod public void setFiles(PluginCall call) { run(call, () -> { JSArray a = call.getArray("priorities"); int[] p = new int[a.length()]; for (int i = 0; i < a.length(); i++) p[i] = a.getInt(i); engine().setFiles(call.getString("id", ""), p); call.resolve(); }); }
    @PluginMethod public void setSequential(PluginCall call) { run(call, () -> { engine().setSequential(call.getString("id", ""), Boolean.TRUE.equals(call.getBoolean("on", true))); call.resolve(); }); }
    /** The device's network interfaces that are up (for binding torrents to a VPN's). */
    @PluginMethod public void interfaces(PluginCall call) { run(call, () -> { JSArray out = new JSArray(); java.util.Enumeration<java.net.NetworkInterface> e = java.net.NetworkInterface.getNetworkInterfaces(); while (e != null && e.hasMoreElements()) { java.net.NetworkInterface n = e.nextElement(); if (!n.isUp() || n.isLoopback()) continue; JSObject o = new JSObject(); o.put("name", n.getName()); o.put("vpn", n.getName().matches("(tun|wg|ppp|tap|ipsec).*")); out.put(o); } JSObject r = new JSObject(); r.put("interfaces", out); call.resolve(r); }); }
    /** Whether the page was loaded again because Android ended its renderer (memory, or a crash). Given once. */
    @PluginMethod public void pageRestored(PluginCall call) { JSObject r = new JSObject(); long at = MainActivity.renderGoneAt; r.put("gone", at > 0); r.put("crashed", MainActivity.renderGoneCrash); r.put("at", at); MainActivity.renderGoneAt = 0; call.resolve(r); }
    /** Whether Android had ended the app in the background and opened it again (the page goes back to where it was),
     *  and the place asked for from the app's held icon. Given once. */
    @PluginMethod public void revived(PluginCall call) { JSObject r = new JSObject(); r.put("revived", MainActivity.revived); r.put("go", MainActivity.go); MainActivity.revived = false; MainActivity.go = null; call.resolve(r); }
    /** The Files jobs still running in the engine (a page loaded anew shows them again), each with the name-taken question it waits on, if any. */
    @PluginMethod public void filesLive(PluginCall call) { KtFileService.words(getContext(), call.getString("lang", "")); JSArray out = new JSArray(); for (KtFileJobs.Job j : KtFileJobs.jobs.values()) { JSObject o = new JSObject(); o.put("id", j.id); org.json.JSONObject q = j.asking; if (q != null) { try { o.put("asking", JSObject.fromJSONObject(q)); } catch (Exception ignored) {} } out.put(o); } JSObject r = new JSObject(); r.put("jobs", out); call.resolve(r); }
    private interface FileWork { void run(KtFileJobs.Events ev); }
    /** A file job on a thread of its own, kept going while the app is left (KtFileWork, KtFileService): its events go to `to` with their speed and time left. */
    private static void fileWork(String id, String kind, Runnable stop, KtFileJobs.Events to, FileWork w) {
        KtFileWork.begin(id, kind, stop);
        new Thread(() -> { try { w.run(KtFileWork.watch(id, to)); } finally { KtFileWork.end(id, "failed", 0, 0); } }, "kt-files-job").start();
    }
    /** A Files job's event to the page that is there now — the plugin of a page loaded anew, not the one that started it. */
    private static void filesEvent(org.json.JSONObject ev) { KtPlugin p = self; if (p == null) return; try { p.notifyListeners("files", JSObject.fromJSONObject(ev), true); } catch (Exception ignored) {} }
    /** What went wrong last time (written down by the app as it happened, or from Android's record at the start). Given once. */
    @PluginMethod public void lastCrash(PluginCall call) {
        JSObject r = new JSObject(); java.io.File f = new java.io.File(new java.io.File(getContext().getFilesDir(), "kt"), "crash.txt"); String text = null;
        try { if (f.exists()) { text = new String(java.nio.file.Files.readAllBytes(f.toPath()), java.nio.charset.StandardCharsets.UTF_8).trim(); f.delete(); } } catch (Exception ignored) {}
        r.put("text", text == null || text.isEmpty() ? null : text); call.resolve(r);
    }
    @PluginMethod public void torrentDetail(PluginCall call) { run(call, () -> call.resolve(new JSObject(engine().torrentDetail(call.getString("id", "")).toString()))); }
    @PluginMethod public void recheck(PluginCall call) { run(call, () -> { engine().recheck(call.getString("id", "")); call.resolve(); }); }
    /* ---------- cookie jars ---------- */
    @PluginMethod public void cookieJars(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); String host = call.getString("host", ""); r.put("list", new JSArray((host.isEmpty() ? KtCookies.publicList(getContext()) : KtCookies.forHost(getContext(), host)).toString())); call.resolve(r); }); }
    @PluginMethod public void cookieJarSave(PluginCall call) { run(call, () -> { JSONObject j = KtCookies.save(getContext(), call.getString("id", ""), call.getString("name", ""), call.getString("domain", ""), call.getString("text", ""), "text"); JSObject r = new JSObject(); r.put("id", j.optString("id")); r.put("count", j.optInt("count")); call.resolve(r); }); }
    @PluginMethod public void cookieJarFromBrowser(PluginCall call) { run(call, () -> { JSONObject j = KtCookies.fromBrowser(getContext(), call.getString("id", ""), call.getString("name", ""), call.getString("url", "")); JSObject r = new JSObject(); r.put("id", j.optString("id")); r.put("count", j.optInt("count")); call.resolve(r); }); }
    @PluginMethod public void cookieJarDelete(PluginCall call) { run(call, () -> { KtCookies.delete(getContext(), call.getString("id", "")); call.resolve(); }); }
    @PluginMethod public void cookieJarTest(PluginCall call) { run(call, () -> { JSONObject j = KtCookies.test(getContext(), call.getString("id", ""), call.getString("url", "")); JSObject r = new JSObject(); r.put("ok", j.optBoolean("ok")); r.put("status", j.optInt("status")); call.resolve(r); }); }
    @PluginMethod public void reannounce(PluginCall call) { run(call, () -> { engine().reannounce(call.getString("id", "")); call.resolve(); }); }
    /** Trackers added to one torrent (one a line), announced at once. */
    @PluginMethod public void addTrackers(PluginCall call) { run(call, () -> { JSArray a = call.getArray("urls"); java.util.List<String> l = new java.util.ArrayList<>(); if (a != null) for (int i = 0; i < a.length(); i++) l.add(a.getString(i)); JSObject o = new JSObject(); o.put("added", engine().addTrackers(call.getString("id", ""), l)); call.resolve(o); }); }
    @PluginMethod public void setTaskLimits(PluginCall call) { run(call, () -> { engine().setTaskLimits(call.getString("id", ""), call.getInt("down", 0), call.getInt("up", 0)); call.resolve(); }); }
    @PluginMethod public void move(PluginCall call) { run(call, () -> { engine().move(call.getString("id", ""), call.getInt("how", 0)); call.resolve(); }); }
    @PluginMethod public void setUrl(PluginCall call) { run(call, () -> { JSObject hd = call.getObject("headers", null); engine().setUrl(call.getString("id", ""), call.getString("url", ""), hd == null ? null : new JSONObject(hd.toString())); call.resolve(); }); }
    @PluginMethod public void hosts(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("hosts", engine().hosts()); call.resolve(r); }); }
    @PluginMethod public void setLimits(PluginCall call) { run(call, () -> { engine().setLimits(longArg(call, "down", 0L), longArg(call, "up", 0L)); call.resolve(); }); }
    @PluginMethod public void configure(PluginCall call) { run(call, () -> { engine().configure(new JSONObject(call.getData().toString())); call.resolve(); }); }
    @PluginMethod public void torrentInfo(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("info", obj(engine().torrentInfo(new JSONObject(call.getObject("source").toString())))); call.resolve(r); }); }
    /** The player's word on a video being watched while it comes: its length, so the window ahead is sized from its byte rate. */
    @PluginMethod public void streamHint(PluginCall call) { try { engine().stream().hint(call.getString("id", ""), call.getInt("fileIndex", 0), call.getDouble("duration", 0.0), longArg(call, "size", 0L)); } catch (Throwable ignored) {} call.resolve(); }
    @PluginMethod public void streamUrl(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("url", engine().stream().url(call.getString("id", ""), call.getInt("fileIndex", 0))); call.resolve(r); }); }
    @PluginMethod public void defaultDir(PluginCall call) { JSObject r = new JSObject(); r.put("dir", engine().defaultDir().getAbsolutePath()); call.resolve(r); }

    /** Opens a finished file with the system (fileIndex -1: its folder, as far as Android lets a folder be opened). */
    @PluginMethod public void open(PluginCall call) {
        run(call, () -> {
            KtEngine.Task x = engine().task(call.getString("id", "")); if (x == null) throw new Exception("notFound");
            // (-1: the folder, shown; no file named: the main file — the largest chosen and here —, opened in its app.)
            Integer given = call.getInt("fileIndex"); int idx = given == null ? -2 : given;
            File f = engine().fileOf(x, idx == -1 ? -2 : idx);
            if (f == null || !f.exists()) { File d = new File(x.dir); f = d.exists() ? d : null; if (f == null) throw new Exception("notFound"); }
            // (A folder: the system's Files app at that folder when it will open one; else the page is told to show the
            // folder itself — never a file picker in a folder's place.)
            if (idx == -1 || f.isDirectory()) { File d = f.isDirectory() ? f : f.getParentFile(); JSObject r = new JSObject(); r.put("dir", d.getAbsolutePath()); r.put("opened", openFolder(d)); call.resolve(r); return; }
            if (!f.exists()) throw new Exception("notFound");
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW); i.setDataAndType(uri, mimeOf(f.getName())); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i); call.resolve();
        });
    }
    /** The system's Files app (DocumentsUI) at `d`, when `d` is on the shared storage; false when nothing opens it. */
    private boolean openFolder(File d) {
        try {
            String root = android.os.Environment.getExternalStorageDirectory().getAbsolutePath(); String p = d.getAbsolutePath();
            if (!p.startsWith(root)) return false;
            String rel = p.substring(root.length()).replaceFirst("^/", "");
            Uri doc = android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + rel);
            Intent i = new Intent(Intent.ACTION_VIEW); i.setDataAndType(doc, "vnd.android.document/directory"); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (i.resolveActivity(getContext().getPackageManager()) == null) return false;
            getContext().startActivity(i); return true;
        } catch (Exception e) { return false; }
    }
    /** «Open with…»: the system's chooser for a finished file, whatever app the reader picks. */
    @PluginMethod public void openChooser(PluginCall call) {
        try { File f = fileOf(call.getString("path", "")); if (!f.exists()) { call.reject("notFound"); return; } Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f); Intent i = new Intent(Intent.ACTION_VIEW); i.setDataAndType(u, call.getString("mime", mimeOf(f.getName()))); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); Intent ch = Intent.createChooser(i, call.getString("title", "")); ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(ch); call.resolve(); }
        catch (Exception e) { call.reject(e.getMessage()); }
    }
    /** A download renamed — the file on disk (an HTTP download, a torrent's single file; a torrent's folder when it holds many) and its name. */
    /** The exact yt-dlp arguments of a video download's last attempt, and the reader's own extra arguments for the next («edit and try again»). */
    @PluginMethod public void videoCommand(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); java.util.List<String> cmd = KtVideo.lastCommand.get(call.getString("id", "")); r.put("command", cmd == null ? "" : String.join(" ", cmd)); KtEngine.Task x = engine().task(call.getString("id", "")); r.put("extraArgs", x != null && x.meta != null ? x.meta.optString("extraArgs", "") : ""); call.resolve(r); }); }
    /** Keys written on (or, with null, taken off) a download's meta: its own clock, a note, anything the page keeps on it. */
    @PluginMethod public void setTaskMeta(PluginCall call) { run(call, () -> { KtEngine.Task x = engine().task(call.getString("id", "")); if (x == null) throw new Exception("noTask"); if (x.meta == null) x.meta = new JSONObject(); JSObject patch = call.getObject("patch", new JSObject()); for (java.util.Iterator<String> it = patch.keys(); it.hasNext(); ) { String k = it.next(); Object v = patch.opt(k); if (v == null || v == JSONObject.NULL) x.meta.remove(k); else x.meta.put(k, v); } engine().persistPublic(); call.resolve(); }); }
    @PluginMethod public void videoExtraArgs(PluginCall call) { run(call, () -> { KtEngine.Task x = engine().task(call.getString("id", "")); if (x == null) throw new Exception("noTask"); if (x.meta == null) x.meta = new JSONObject(); x.meta.put("extraArgs", call.getString("extraArgs", "")); engine().persistPublic(); call.resolve(); }); }
    @PluginMethod public void rename(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("name", engine().rename(call.getString("id", ""), call.getString("name", ""))); call.resolve(r); }); }
    static String mimeOf(String name) {
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : "";
        String m = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (m == null) m = KtStream.mimeOf(name);
        return m;
    }

    /* ---------- a folder of the user's choosing ---------- */
    @PluginMethod public void pickDir(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        // (Tools 0.24.3: opened on the folder chosen last, when one is given.)
        String start = call.getString("start", "");
        if (start != null && start.startsWith("content:") && Build.VERSION.SDK_INT >= 26) { try { Uri t = Uri.parse(start); i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, android.provider.DocumentsContract.buildDocumentUriUsingTree(t, android.provider.DocumentsContract.getTreeDocumentId(t))); } catch (Exception ignored) {} }
        startActivityForResult(call, i, "dirPicked");
    }
    @ActivityCallback private void dirPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData(); Uri tree = data != null ? data.getData() : null;
        if (tree == null) { call.reject("cancelled"); return; }
        // (Tools 0.24.4: the grant kept with the flags the picker really gave — asking for write when only read was
        // given throws, and the folder would be lost after a restart; the reason kept, not swallowed.)
        String grantWhy = null;
        try {
            int fl = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if (fl == 0) fl = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(tree, fl);
        } catch (Exception e) { grantWhy = e.getClass().getSimpleName() + ": " + e.getMessage(); }
        // (libtorrent and the downloader write to paths: a tree on the primary storage is turned into its path;
        // another storage keeps the URI, and the engine downloads into the app's folder — the limitation is said
        // in the docs.)
        String path = pathOfTree(tree);
        // (A folder the provider will not let the app create files in — a storage's root, Download's root or Android/data
        // on some phones — is said at once: «choose another folder», never a save that silently does nothing.)
        boolean canWrite = false; String treeName = null;
        try { DocumentFile d = DocumentFile.fromTreeUri(getContext(), tree); canWrite = d != null && d.isDirectory() && d.canWrite(); treeName = d != null ? d.getName() : null; } catch (Exception e) { if (grantWhy == null) grantWhy = e.getClass().getSimpleName() + ": " + e.getMessage(); }
        JSObject r = new JSObject(); r.put("dir", path != null ? path : tree.toString()); r.put("uri", tree.toString()); r.put("writable", path != null && KtEngine.writable(new File(path)));
        r.put("treeWritable", canWrite); if (treeName != null) r.put("name", treeName); if (grantWhy != null) r.put("grantWhy", grantWhy);
        call.resolve(r);
    }
    /** A failure of one file, said plainly (`why`: a short code the page turns into words) and technically (`tech`:
     *  the exception's class and message, `step`: where it happened) for the save log the owner can copy. */
    private static JSObject saveFail(String name, String why, String step, Exception e) {
        JSObject f = new JSObject(); f.put("name", name); f.put("why", why); f.put("step", step);
        f.put("tech", e == null ? why : e.getClass().getName() + ": " + (e.getMessage() == null ? "" : e.getMessage())); return f;
    }
    private static String whyOf(Exception e) {
        String m = String.valueOf(e.getMessage()); if (e instanceof SecurityException || m.contains("EACCES") || m.contains("Permission denied")) return "noAccess";
        if (m.contains("ENOSPC") || m.contains("No space")) return "noSpace"; if (e instanceof java.io.FileNotFoundException && m.contains("ENOENT")) return "missing";
        return m.length() > 0 && !"null".equals(m) ? m : e.getClass().getSimpleName();
    }
    /** Tools 0.24.3 — files copied into a folder chosen with the system's picker, written through its document provider
     *  (a path in Pictures/ refuses the copier's «.ktpart» names without All files access, and a memory card has no path
     *  at all). Each file: a new document of the same name (the provider adds « (1)» when it is taken); a failure is
     *  said with its reason and leaves no half file. Tools 0.24.4: each copy checked afterwards THROUGH THE TREE (the
     *  document's own size against the source's — a path listing of Pictures/ sees nothing without All files access),
     *  the source opened as a file or a content: address, and every failure's technical reason given back.
     *  Progress as «files» events of `id`; the answer: what was saved (the names the provider gave), what was not and
     *  why, and the folder's name. */
    @PluginMethod public void treeSave(PluginCall call) {
        final String uri = call.getString("uri", ""); final String id = call.getString("id", "treesave"); final java.util.List<String> paths = strings(call.getArray("paths"));
        bg.execute(() -> {
            DocumentFile root;
            try { root = DocumentFile.fromTreeUri(getContext(), Uri.parse(uri)); }
            catch (Exception e) { call.reject("noAccess", "noAccess", e); return; }
            if (root == null || !root.isDirectory() || !root.canWrite()) { JSObject d = new JSObject(); d.put("step", "open folder"); d.put("tech", "tree not writable: " + uri + (root == null ? " (null)" : " exists=" + root.exists() + " dir=" + root.isDirectory() + " write=" + root.canWrite())); call.reject("noAccess", "noAccess", null, d); return; }
            JSArray saved = new JSArray(); JSArray failed = new JSArray(); int n = 0;
            for (String p : paths) {
                String name = nameOfSource(p); DocumentFile out = null; String step = "read source";
                try {
                    long size = sourceSize(p); if (size < 0) throw new java.io.FileNotFoundException("ENOENT " + p);
                    String mime = mimeOf(name); step = "create document";
                    out = root.createFile(mime == null ? "application/octet-stream" : mime, name);
                    if (out == null) throw new java.io.IOException("createFile returned null in " + uri);
                    step = "write";
                    try (java.io.InputStream in = openSource(p); java.io.OutputStream os = getContext().getContentResolver().openOutputStream(out.getUri(), "w")) {
                        if (in == null) throw new java.io.FileNotFoundException("ENOENT " + p);
                        if (os == null) throw new java.io.IOException("openOutputStream returned null for " + out.getUri());
                        byte[] b = new byte[1 << 16]; int k; while ((k = in.read(b)) > 0) os.write(b, 0, k); os.flush();
                    }
                    step = "verify"; long got = out.length();
                    if (size > 0 && got != size) throw new java.io.IOException("short copy: " + got + " of " + size + " bytes at " + out.getUri());
                    saved.put(out.getName() != null ? out.getName() : name); out = null;
                } catch (Exception e) {
                    if (out != null) try { out.delete(); } catch (Exception ignored) {}
                    failed.put(saveFail(name, whyOf(e), step, e));
                }
                n++; JSObject ev = new JSObject(); ev.put("id", id); ev.put("status", "progress"); ev.put("files", n); ev.put("ofFiles", paths.size()); notifyListeners("files", ev, true);
            }
            JSObject r = new JSObject(); r.put("saved", saved); r.put("failed", failed); r.put("name", root.getName()); call.resolve(r);
        });
    }
    /** A source given as a path, a file: address or a content: address. */
    private java.io.InputStream openSource(String p) throws Exception {
        if (p.startsWith("content:")) return getContext().getContentResolver().openInputStream(Uri.parse(p));
        return new java.io.FileInputStream(fileOf(p));
    }
    private long sourceSize(String p) {
        if (p.startsWith("content:")) { try (android.os.ParcelFileDescriptor fd = getContext().getContentResolver().openFileDescriptor(Uri.parse(p), "r")) { return fd == null ? -1 : fd.getStatSize(); } catch (Exception e) { return -1; } }
        File f = fileOf(p); return f.isFile() ? f.length() : -1;
    }
    private String nameOfSource(String p) {
        if (p.startsWith("content:")) { DocumentFile d = DocumentFile.fromSingleUri(getContext(), Uri.parse(p)); String n = d != null ? d.getName() : null; if (n != null) return n; String s = Uri.parse(p).getLastPathSegment(); return s == null ? "file" : s.replaceAll(".*[/:]", ""); }
        return fileOf(p).getName();
    }
    /** Tools 0.24.4 — the one-tap «Save to gallery»: each file put in Pictures/`album` through the system's media store
     *  (Android 10 and later: no picker, no permission, seen at once by the gallery; written pending, then published,
     *  so a half file is never shown); before Android 10, copied into the public Pictures folder and scanned. Each copy
     *  checked (the size the store reports against the source's). The answer as treeSave's, the folder «Pictures/album». */
    @PluginMethod public void mediaSave(PluginCall call) {
        final String id = call.getString("id", "mediasave"); final java.util.List<String> paths = strings(call.getArray("paths"));
        final String album = call.getString("album", "Kurokawa").replaceAll("[\\\\/:*?\"<>|]+", "_");
        bg.execute(() -> {
            JSArray saved = new JSArray(); JSArray failed = new JSArray(); int n = 0; android.content.ContentResolver cr = getContext().getContentResolver();
            for (String p : paths) {
                String name = nameOfSource(p); String step = "read source"; Uri item = null;
                try {
                    long size = sourceSize(p); if (size < 0) throw new java.io.FileNotFoundException("ENOENT " + p);
                    String mime = mimeOf(name); if (mime == null) mime = "application/octet-stream"; boolean video = mime.startsWith("video/");
                    if (Build.VERSION.SDK_INT >= 29) {
                        step = "insert";
                        Uri table = video ? android.provider.MediaStore.Video.Media.getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY) : android.provider.MediaStore.Images.Media.getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
                        android.content.ContentValues v = new android.content.ContentValues();
                        v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                        v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_PICTURES + "/" + album); v.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                        item = cr.insert(table, v); if (item == null) throw new java.io.IOException("MediaStore insert returned null (" + mime + ")");
                        step = "write";
                        try (java.io.InputStream in = openSource(p); java.io.OutputStream os = cr.openOutputStream(item, "w")) {
                            if (in == null) throw new java.io.FileNotFoundException("ENOENT " + p); if (os == null) throw new java.io.IOException("openOutputStream returned null for " + item);
                            byte[] b = new byte[1 << 16]; int k; while ((k = in.read(b)) > 0) os.write(b, 0, k); os.flush();
                        }
                        step = "publish"; android.content.ContentValues done = new android.content.ContentValues(); done.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0); cr.update(item, done, null, null);
                        step = "verify"; String got = name; long len = -1;
                        try (android.database.Cursor c = cr.query(item, new String[] { android.provider.MediaStore.MediaColumns.DISPLAY_NAME, android.provider.MediaStore.MediaColumns.SIZE }, null, null, null)) { if (c != null && c.moveToFirst()) { got = c.getString(0); len = c.getLong(1); } }
                        if (size > 0 && len >= 0 && len != size) { try (android.os.ParcelFileDescriptor fd = cr.openFileDescriptor(item, "r")) { len = fd == null ? -1 : fd.getStatSize(); } }
                        if (size > 0 && len != size) throw new java.io.IOException("short copy: " + len + " of " + size + " bytes at " + item);
                        saved.put(got == null ? name : got); item = null;
                    } else {
                        step = "permission";
                        if (androidx.core.content.ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) throw new SecurityException("WRITE_EXTERNAL_STORAGE not granted");
                        step = "create file"; File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), album);
                        if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("mkdirs failed: " + dir);
                        String stem = name.contains(".") ? name.substring(0, name.lastIndexOf('.')) : name, ext = name.contains(".") ? name.substring(name.lastIndexOf('.')) : "";
                        File dst = new File(dir, name); for (int k = 1; dst.exists(); k++) dst = new File(dir, stem + " (" + k + ")" + ext);
                        step = "write";
                        try (java.io.InputStream in = openSource(p); java.io.OutputStream os = new java.io.FileOutputStream(dst)) { if (in == null) throw new java.io.FileNotFoundException("ENOENT " + p); byte[] b = new byte[1 << 16]; int k; while ((k = in.read(b)) > 0) os.write(b, 0, k); }
                        step = "verify"; if (size > 0 && dst.length() != size) { dst.delete(); throw new java.io.IOException("short copy: " + dst.length() + " of " + size + " bytes at " + dst); }
                        android.media.MediaScannerConnection.scanFile(getContext(), new String[] { dst.getAbsolutePath() }, new String[] { mime }, null);
                        saved.put(dst.getName());
                    }
                } catch (Exception e) {
                    if (item != null) try { cr.delete(item, null, null); } catch (Exception ignored) {}
                    failed.put(saveFail(name, whyOf(e), step, e));
                }
                n++; JSObject ev = new JSObject(); ev.put("id", id); ev.put("status", "progress"); ev.put("files", n); ev.put("ofFiles", paths.size()); notifyListeners("files", ev, true);
            }
            JSObject r = new JSObject(); r.put("saved", saved); r.put("failed", failed); r.put("name", android.os.Environment.DIRECTORY_PICTURES + "/" + album); call.resolve(r);
        });
    }
    /** Whether a folder chosen before can still be written to (its grant held, the folder there); its name. */
    @PluginMethod public void treeOk(PluginCall call) {
        final String uri = call.getString("uri", "");
        bg.execute(() -> {
            JSObject r = new JSObject(); boolean ok = false; String name = null;
            try {
                Uri u = Uri.parse(uri); boolean held = false;
                for (android.content.UriPermission g : getContext().getContentResolver().getPersistedUriPermissions()) if (g.getUri().equals(u) && g.isWritePermission()) held = true;
                if (held) { DocumentFile d = DocumentFile.fromTreeUri(getContext(), u); ok = d != null && d.isDirectory() && d.canWrite(); name = d != null ? d.getName() : null; }
            } catch (Exception ignored) { ok = false; }
            r.put("ok", ok); r.put("name", name); call.resolve(r);
        });
    }
    /** A folder chosen on a storage the app has no path for (a content: tree — a memory card, another app's
     *  storage): the files whose names match `pattern` copied, three levels deep at most, into `dest`; their paths. */
    @PluginMethod public void treeCopy(PluginCall call) {
        final String uri = call.getString("uri", ""); final File dest = fileOf(call.getString("dest", "")); final String re = call.getString("pattern", ".*");
        bg.execute(() -> {
            try {
                DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(uri)); if (root == null || !root.canRead()) throw new java.io.IOException("unreadable");
                java.util.regex.Pattern pat = java.util.regex.Pattern.compile(re, java.util.regex.Pattern.CASE_INSENSITIVE);
                JSArray out = new JSArray(); copyTreeInto(root, dest, pat, out, 0);
                JSObject r = new JSObject(); r.put("paths", out); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    private void copyTreeInto(DocumentFile dir, File dest, java.util.regex.Pattern pat, JSArray out, int depth) throws java.io.IOException {
        for (DocumentFile f : dir.listFiles()) {
            String n = f.getName(); if (n == null || n.startsWith(".")) continue; String safe = n.replaceAll("[\\\\/:]", "_");
            if (f.isDirectory()) { if (depth < 3) copyTreeInto(f, new File(dest, safe), pat, out, depth + 1); continue; }
            if (!pat.matcher(n).find()) continue;
            if (!dest.isDirectory() && !dest.mkdirs()) throw new java.io.IOException("mkdir " + dest);
            File o = new File(dest, safe);
            try (java.io.InputStream in = getContext().getContentResolver().openInputStream(f.getUri()); java.io.OutputStream os = new java.io.FileOutputStream(o)) { if (in == null) continue; byte[] b = new byte[1 << 16]; int k; while ((k = in.read(b)) > 0) os.write(b, 0, k); }
            out.put(o.getAbsolutePath());
        }
    }
    /** Tools 0.26 (PL1) — the reader's font folder on a phone: a tree chosen with the system's picker (its read grant
     *  kept across restarts and updates) whose fonts are copied, flat, straight into mpv's fonts folder (files/subfonts,
     *  as REX-Player does) — libass sees every one of them, and the page reads them there by path. `sig`: the
     *  tree's listing as last seen — when it is the same, nothing is copied ({ unchanged: true }). Only new or changed
     *  files are copied (the size and the time compared), those gone from the tree removed; at most `capMb` MB kept
     *  (the largest dropped first, said in `dropped`). Archives are counted, not read. Progress: «fontSync» events
     *  { id, done, total }; fontsSyncCancel({ id }) stops it. Rejects «noAccess» when the grant is gone. */
    private static final java.util.Set<String> fontSyncStop = java.util.concurrent.ConcurrentHashMap.newKeySet();
    @PluginMethod public void fontsSync(PluginCall call) {
        final String uri = call.getString("uri", ""); final String id = call.getString("id", "fonts"); final long cap = Math.max(16L, call.getLong("capMb", 500L)) << 20; final String sigWas = call.getString("sig", "");
        bg.execute(() -> {
            fontSyncStop.remove(id);
            try {
                Uri u = Uri.parse(uri); boolean held = false;
                for (android.content.UriPermission g : getContext().getContentResolver().getPersistedUriPermissions()) if (g.getUri().equals(u) && g.isReadPermission()) held = true;
                DocumentFile root = held ? DocumentFile.fromTreeUri(getContext(), u) : null;
                // (PLY2: the reason said — the grant not kept, or the tree not readable — never a bare «noAccess».)
                if (!held) { call.reject("noAccess: notPersisted"); return; }
                if (root == null || !root.isDirectory() || !root.canRead()) { call.reject("noAccess: unreadable"); return; }
                KtFontWalk.Result walk = KtFontWalk.walk(docNode(root), () -> fontSyncStop.contains(id));
                if (fontSyncStop.remove(id)) { call.reject("cancelled"); return; }
                if (walk.unreadable > 0 && walk.seen == 0 && walk.fonts.isEmpty()) { call.reject("unreadable: " + walk.lastError); return; }
                java.util.List<DocumentFile> docs = new java.util.ArrayList<>(); for (KtFontWalk.Node n : walk.fonts) docs.add(((DocNode) n).d);
                java.util.List<String> names = walk.names; int[] archives = { walk.archives };
                // (Over the cap: the largest left out first, until the rest fits.)
                long[] sizes = new long[docs.size()]; long total = 0; for (int i = 0; i < docs.size(); i++) { sizes[i] = docs.get(i).length(); total += sizes[i]; }
                Integer[] order = new Integer[docs.size()]; for (int i = 0; i < order.length; i++) order[i] = i;
                java.util.Arrays.sort(order, (a, b) -> Long.compare(sizes[b], sizes[a]));
                java.util.Set<Integer> skip = new java.util.HashSet<>(); long droppedBytes = 0;
                for (Integer i : order) { if (total <= cap) break; skip.add(i); total -= sizes[i]; droppedBytes += sizes[i]; }
                File dest = new File(getContext().getFilesDir(), "subfonts"); dest.mkdirs(); File older = new File(getContext().getFilesDir(), "fontlib");
                // (A1: the tree's listing — names, sizes, times — the same as last time: nothing copied, nothing read again.)
                StringBuilder sb = new StringBuilder(); for (int i = 0; i < docs.size(); i++) sb.append(names.get(i)).append('/').append(sizes[i]).append('/').append(docs.get(i).lastModified() / 1000).append('\n');
                String sig; try { java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1"); StringBuilder hx = new StringBuilder(); for (byte x : md.digest((sb.toString() + cap).getBytes("UTF-8"))) hx.append(String.format("%02x", x)); sig = hx.toString(); } catch (Exception e) { sig = ""; }
                String[] had = dest.list();
                if (!sig.isEmpty() && sig.equals(sigWas) && had != null && had.length > 0) { JSObject r = new JSObject(); r.put("unchanged", true); r.put("sig", sig); r.put("dir", dest.getAbsolutePath()); r.put("name", root.getName()); r.put("sdk", Build.VERSION.SDK_INT); call.resolve(r); return; }
                java.util.Set<String> keep = new java.util.HashSet<>(); JSArray out = new JSArray(); int copyFailed = 0;
                for (int i = 0; i < docs.size(); i++) {
                    if (fontSyncStop.remove(id)) { call.reject("cancelled"); return; }
                    if (skip.contains(i)) continue;
                    DocumentFile d = docs.get(i); String safe = names.get(i); File o = new File(dest, safe); keep.add(safe); long mt = d.lastModified();
                    // (A copy made while the library had a folder of its own — files/fontlib — moved, not copied again.)
                    File was = new File(older, safe); if (!o.isFile() && was.isFile() && was.length() == sizes[i] && was.renameTo(o) && mt > 0) o.setLastModified(mt);
                    if (!(o.isFile() && o.length() == sizes[i] && o.lastModified() / 1000 >= mt / 1000)) {
                        File part = new File(dest, safe + ".part");
                        // (PLY2: one file that cannot be read is counted and the rest copied — never the whole folder lost.)
                        try (java.io.InputStream in = getContext().getContentResolver().openInputStream(d.getUri()); java.io.OutputStream os = new java.io.FileOutputStream(part)) { if (in == null) throw new java.io.IOException("no stream"); byte[] b = new byte[1 << 16]; int k; while ((k = in.read(b)) > 0) os.write(b, 0, k); }
                        catch (Exception ce) { part.delete(); copyFailed++; walk.lastError = ce.getClass().getSimpleName() + ": " + ce.getMessage(); continue; }
                        if (!part.renameTo(o)) { part.delete(); copyFailed++; continue; } if (mt > 0) o.setLastModified(mt);
                    }
                    JSObject f = new JSObject(); f.put("path", o.getAbsolutePath()); f.put("size", o.length()); f.put("mtime", o.lastModified()); JSArray fam = new JSArray(); for (String x : KtFontWalk.families(o)) fam.put(x); f.put("families", fam); out.put(f);
                    JSObject ev = new JSObject(); ev.put("id", id); ev.put("done", i + 1); ev.put("total", docs.size()); notifyListeners("fontSync", ev);
                }
                // (The folder's fonts gone from the tree removed; the app's own «kt-» files kept; the old library folder gone.)
                File[] old = dest.listFiles(); if (old != null) for (File x : old) if (!keep.contains(x.getName()) && !x.getName().startsWith("kt-")) x.delete();
                File[] left = older.listFiles(); if (left != null) for (File x : left) x.delete(); older.delete();
                JSObject r = new JSObject(); r.put("dir", dest.getAbsolutePath()); r.put("sig", sig); r.put("files", out); r.put("dropped", skip.size()); r.put("droppedBytes", droppedBytes); r.put("archives", archives[0]); r.put("name", root.getName());
                JSObject sk = new JSObject(); for (java.util.Map.Entry<String, Integer> kv : walk.skipped.entrySet()) sk.put(kv.getKey(), kv.getValue()); r.put("skipped", sk);
                r.put("seen", walk.seen); r.put("unreadable", walk.unreadable + copyFailed); if (walk.lastError != null) r.put("lastError", walk.lastError); r.put("authority", u.getAuthority()); r.put("sdk", Build.VERSION.SDK_INT); call.resolve(r);
            } catch (Exception e) { call.reject(e.getClass().getSimpleName() + ": " + e.getMessage()); }
        });
    }
    /** (PLY2) A DocumentFile as the font walk's node (KtFontWalk: told by name, any case; errors counted, not thrown). */
    private static final class DocNode implements KtFontWalk.Node {
        final DocumentFile d; DocNode(DocumentFile d) { this.d = d; }
        public String name() { return d.getName(); } public boolean isDir() { return d.isDirectory(); }
        public Iterable<KtFontWalk.Node> children() { java.util.List<KtFontWalk.Node> l = new java.util.ArrayList<>(); for (DocumentFile k : d.listFiles()) l.add(new DocNode(k)); return l; }
    }
    private static KtFontWalk.Node docNode(DocumentFile d) { return new DocNode(d); }

    @PluginMethod public void fontsSyncCancel(PluginCall call) { fontSyncStop.add(call.getString("id", "fonts")); call.resolve(); }
    /** The font folder let go: its grant given back and the app's copy deleted (the app's own «kt-» files kept). */
    @PluginMethod public void fontsForget(PluginCall call) {
        final String uri = call.getString("uri", "");
        bg.execute(() -> {
            try { if (!uri.isEmpty()) getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) {}
            File dest = new File(getContext().getFilesDir(), "subfonts"); File[] old = dest.listFiles(); if (old != null) for (File x : old) if (!x.getName().startsWith("kt-")) x.delete();
            File lib = new File(getContext().getFilesDir(), "fontlib"); File[] all = lib.listFiles(); if (all != null) for (File x : all) x.delete(); lib.delete();
            call.resolve();
        });
    }
    /** (FONTNET-E) Fetched fonts saved into the user's own fonts folder (the tree chosen for the walk, its kept grant):
     *  fontsSave({ uri, files: [{ name, b64 }] }) → { state: "ok" | "noFolder" | "noAccess", files: [{ name, result:
     *  "saved" | "alreadyThere" | "failed", as?, reason? }] }. The rule is KtFontWalk.planKeep (same bytes, or same name and
     *  size → already there; a taken name → « (2)»; nothing written over). Bytes of a file there are read only when its
     *  size is that of a file to save. Files of one call are checked against each other too. */
    @PluginMethod public void fontsSave(PluginCall call) {
        final String uri = call.getString("uri", ""); final JSArray files = call.getArray("files", new JSArray());
        bg.execute(() -> {
            JSObject r = new JSObject();
            try {
                if (uri.isEmpty()) { r.put("state", "noFolder"); call.resolve(r); return; }
                Uri u = Uri.parse(uri); boolean canWrite = false;
                for (android.content.UriPermission g : getContext().getContentResolver().getPersistedUriPermissions()) if (g.getUri().equals(u) && g.isWritePermission()) canWrite = true;
                DocumentFile root = canWrite ? DocumentFile.fromTreeUri(getContext(), u) : null;
                if (root == null || !root.isDirectory() || !root.canWrite()) { r.put("state", "noAccess"); call.resolve(r); return; }
                KtFontWalk.Result walk = KtFontWalk.walk(docNode(root), null);
                java.util.List<DocumentFile> there = new java.util.ArrayList<>(); for (KtFontWalk.Node n : walk.fonts) there.add(((DocNode) n).d);
                java.util.Set<Long> sizes = new java.util.HashSet<>(); java.util.List<byte[]> in = new java.util.ArrayList<>();
                for (int i = 0; i < files.length(); i++) { byte[] b = android.util.Base64.decode(files.getJSONObject(i).optString("b64", ""), android.util.Base64.DEFAULT); in.add(b); sizes.add((long) b.length); }
                java.util.List<String[]> have = new java.util.ArrayList<>();
                for (DocumentFile d : there) { long len = d.length(); String sum = null; if (sizes.contains(len)) { try (java.io.InputStream s = getContext().getContentResolver().openInputStream(d.getUri())) { sum = s == null ? null : sha256Hex(s); } catch (Exception ignored) {} } have.add(new String[] { d.getName(), String.valueOf(len), sum }); }
                JSArray out = new JSArray();
                for (int i = 0; i < in.size(); i++) {
                    String name = KtFontWalk.safeName(files.getJSONObject(i).optString("name", "font.ttf")); byte[] b = in.get(i); JSObject o = new JSObject(); o.put("name", name);
                    try {
                        if (b.length == 0) throw new java.io.IOException("empty");
                        String sum = sha256Hex(new java.io.ByteArrayInputStream(b)); String plan = KtFontWalk.planKeep(name, b.length, sum, have);
                        String as = plan.substring(plan.indexOf(':') + 1); o.put("as", as);
                        if (plan.startsWith("already:")) { o.put("result", "alreadyThere"); out.put(o); continue; }
                        DocumentFile f = root.createFile("application/octet-stream", as); if (f == null) throw new java.io.IOException("createFile");
                        try (java.io.OutputStream os = getContext().getContentResolver().openOutputStream(f.getUri(), "w")) { if (os == null) throw new java.io.IOException("no stream"); os.write(b); }
                        catch (Exception we) { f.delete(); throw we; }
                        String got = f.getName() != null ? f.getName() : as; o.put("as", got); o.put("result", "saved");
                        have.add(new String[] { got, String.valueOf(b.length), sum });
                    } catch (Exception e) { o.put("result", "failed"); o.put("reason", e.getClass().getSimpleName() + ": " + e.getMessage()); }
                    out.put(o);
                }
                r.put("state", "ok"); r.put("files", out); call.resolve(r);
            } catch (Exception e) { call.reject(e.getClass().getSimpleName() + ": " + e.getMessage()); }
        });
    }
    private static String sha256Hex(java.io.InputStream s) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256"); byte[] buf = new byte[1 << 16]; int k; while ((k = s.read(buf)) > 0) md.update(buf, 0, k);
        StringBuilder sb = new StringBuilder(); for (byte x : md.digest()) sb.append(String.format("%02x", x)); return sb.toString();
    }
    /** A file of the app's own in its fonts folder (files/subfonts/kt-<name>): the default subtitle font and the
     *  reader's main font, for mpv. Its path. */
    @PluginMethod public void fontsPut(PluginCall call) {
        try { File dir = new File(getContext().getFilesDir(), "subfonts"); dir.mkdirs(); File f = new File(dir, "kt-" + call.getString("name", "font.ttf").replaceAll("[\\\\/:*?\"<>|]+", "_")); byte[] b = android.util.Base64.decode(call.getString("b64", ""), android.util.Base64.DEFAULT);
            if (!(f.isFile() && f.length() == b.length)) try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(b); }
            JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); r.put("dir", dir.getAbsolutePath()); call.resolve(r); }
        catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** A font taken out of the app (src/player/fonts.ts removeFont): its copy files/subfonts/kt-<name> removed. Only
     *  a plain name (no path separators, no «..»), only a «kt-» file directly in that folder, and never one of the
     *  fonts the app carries (seeded there by KtMpv.seedFonts from assets/fonts, or its own uthman/latin). { removed }. */
    @PluginMethod public void fontsRemove(PluginCall call) {
        try {
            String name = call.getString("name", "");
            if (name.isEmpty() || name.contains("/") || name.contains("\\") || name.contains("..") || name.indexOf('\0') >= 0) { call.reject("badName"); return; }
            String low = name.toLowerCase(java.util.Locale.ROOT); boolean carried = low.equals("uthman.ttf") || low.equals("latin.ttf");
            try { String[] seeded = getContext().getAssets().list("fonts"); if (seeded != null) for (String s : seeded) if (s.equalsIgnoreCase(name)) carried = true; } catch (Exception ignored) {}
            if (carried) { call.reject("appFont"); return; }
            File dir = new File(getContext().getFilesDir(), "subfonts"); File f = new File(dir, "kt-" + name);
            if (!dir.getCanonicalPath().equals(f.getParentFile().getCanonicalPath())) { call.reject("badName"); return; }
            JSObject r = new JSObject(); r.put("removed", f.isFile() && f.delete()); call.resolve(r);
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** The phone's installed fonts (the folders mpv's libass reads through its fontconfig: /system/fonts, /product/fonts;
     *  and /system_ext/fonts), each with its family names — so a styled subtitle's font the phone has is not asked of
     *  an online source. { fonts: [{ path, size, mtime, families }] }. */
    @PluginMethod public void systemFonts(PluginCall call) {
        bg.execute(() -> {
            JSArray out = new JSArray();
            for (String d : new String[] { "/system/fonts", "/product/fonts", "/system_ext/fonts" }) {
                File[] kids = new File(d).listFiles(); if (kids == null) continue;
                for (File f : kids) {
                    String n = f.getName().toLowerCase(java.util.Locale.ROOT); if (!f.isFile() || !(n.endsWith(".ttf") || n.endsWith(".otf") || n.endsWith(".ttc") || n.endsWith(".otc"))) continue;
                    java.util.List<String> fam = KtFontWalk.families(f); if (fam.isEmpty()) continue;
                    JSObject o = new JSObject(); o.put("path", f.getAbsolutePath()); o.put("size", f.length()); o.put("mtime", f.lastModified()); JSArray a = new JSArray(); for (String x : fam) a.put(x); o.put("families", a); out.put(o);
                }
            }
            JSObject r = new JSObject(); r.put("fonts", out); call.resolve(r);
        });
    }
    private static String pathOfTree(Uri tree) {
        try { String id = android.provider.DocumentsContract.getTreeDocumentId(tree); String[] parts = id.split(":", 2); if ("primary".equalsIgnoreCase(parts[0])) return new File(android.os.Environment.getExternalStorageDirectory(), parts.length > 1 ? parts[1] : "").getAbsolutePath(); } catch (Exception ignored) {}
        return null;
    }

    /* ---------- the device, other apps ---------- */
    /* ---- Tools 0.26.7: the player's volume and brightness are the device's (KtLevels) ---- */
    private android.content.BroadcastReceiver volWatch;
    @PluginMethod public void deviceVolume(PluginCall call) { int[] v = KtLevels.volume(getContext()); JSObject r = new JSObject(); r.put("step", v[0]); r.put("max", v[1]); call.resolve(r); }
    @PluginMethod public void setDeviceVolume(PluginCall call) { int s = KtLevels.setVolume(getContext(), call.getInt("step", 0)); JSObject r = new JSObject(); r.put("step", s); r.put("max", KtLevels.volume(getContext())[1]); call.resolve(r); }
    /** «deviceVolume» events { step, max } while watched (the player open). */
    @PluginMethod public void watchDeviceVolume(PluginCall call) {
        boolean on = call.getBoolean("on", true); KtLevels.unwatch(getContext(), volWatch); volWatch = null;
        if (on) volWatch = KtLevels.watch(getContext(), (step, max) -> { JSObject ev = new JSObject(); ev.put("step", step); ev.put("max", max); notifyListeners("deviceVolume", ev); });
        call.resolve();
    }
    @PluginMethod public void screenBrightness(PluginCall call) { JSObject r = new JSObject(); android.app.Activity a = getActivity(); r.put("window", a != null ? KtLevels.windowBrightness(a) : -1f); r.put("system", KtLevels.systemBrightness(getContext())); r.put("auto", KtLevels.autoBrightness(getContext())); call.resolve(r); }
    /** The window's brightness (0…1), or «follow the system» again with a negative value. */
    @PluginMethod public void setScreenBrightness(PluginCall call) { android.app.Activity a = getActivity(); Double v = call.getDouble("value", -1.0); if (a != null) KtLevels.setWindowBrightness(a, v == null ? -1f : v.floatValue()); call.resolve(); }

    /** The player's gestures felt: a long press, or a tick (a speed step); the system's touch-feedback setting decides. */
    @PluginMethod public void haptic(PluginCall call) {
        android.app.Activity a = getActivity(); String kind = call.getString("kind", "tick");
        if (a != null) a.runOnUiThread(() -> { android.view.View v = a.getWindow().getDecorView(); v.performHapticFeedback("long".equals(kind) ? android.view.HapticFeedbackConstants.LONG_PRESS : android.view.HapticFeedbackConstants.CLOCK_TICK); });
        call.resolve();
    }

    @PluginMethod public void deviceInfo(PluginCall call) {
        JSObject r = new JSObject(); JSArray abis = new JSArray(); for (String a : Build.SUPPORTED_ABIS) abis.put(a); r.put("abis", abis); r.put("sdk", Build.VERSION.SDK_INT); r.put("a11yBuild", KtScreenA11y.declared(getContext()));
        // (The Rust core's state for the diagnostics: its version or null, and the shadow's figures. No UI reads them yet.)
        try { r.put("rustCore", KtCore.available() ? KtCore.version() : JSObject.NULL); r.put("rustCoreStatus", KtCore.status()); r.put("rustShadow", new JSObject(KtCore.json(KtCore.shadowReport()))); } catch (Throwable ignored) {}
        // (Stage M2: the download engine — the one chosen in Settings → Advanced, the one new downloads use (Java when the
        // core is absent), and how many downloads the Rust engine handed back to Java before their first byte.)
        try { String choice = "rust".equals(getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).getString("dlEngine", "java")) ? "rust" : "java"; r.put("dlEngineChoice", choice); r.put("dlEngine", "rust".equals(choice) && KtCore.available() ? "rust" : "java"); r.put("dlEngineFallbacks", KrDownloaderRs.FALLBACKS.get()); } catch (Throwable ignored) {}
        // (Stage M3: the torrent engine — the choice for new torrents, the Rust torrent library's version or null, how many
        // torrents it handed to libtorrent, how many it holds now; the director's plans and fallbacks.)
        try { String tc = engine().torEngineChoice(); r.put("torEngineChoice", tc); r.put("torEngine", "rust".equals(tc) && KtTorrentRs.available() ? "rust" : "director".equals(tc) && KtCore.available() ? "director" : "classic"); r.put("rustTorrent", KtTorrentRs.available() ? KtTorrentCore.version() : JSObject.NULL); r.put("rustTorrentStatus", KtTorrentCore.status()); r.put("torEngineFallbacks", KtTorrentRs.FALLBACKS.get()); r.put("torEngineHeld", engine().rsTor.count()); r.put("torDirectorPlans", KtTorDirector.PLANS.get()); r.put("torDirectorFallbacks", KtTorDirector.FALLBACKS.get()); r.put("debuggable", KtCore.shadow); } catch (Throwable ignored) {}
        // (Stage M4: the screen translator's engine — chosen, in use, Rust calls handed back to Java, the patch cache — and HLS's hand-backs.)
        try { String sc = "rust".equals(getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).getString("screenEngine", "classic")) ? "rust" : "classic"; KtScreenRs.rust = "rust".equals(sc); r.put("screenEngineChoice", sc); r.put("screenEngine", "rust".equals(sc) && KtCore.available() ? "rust" : "classic"); r.put("screenEngineFallbacks", KtScreenRs.FALLBACKS.get()); r.put("screenEngineCalls", KtScreenRs.CALLS.get()); r.put("hlsRustFallbacks", KtHlsRs.FALLBACKS.get()); if (KtCore.available()) r.put("screenCache", new JSObject(KtCore.json(KtCore.r("scr.stats")))); } catch (Throwable ignored) {}
        // (Stage M5: the file jobs' engine, its fallbacks, the two planners' comparisons, the journals — KtFileExec.report.)
        try { org.json.JSONObject m5 = KtFileExec.report(); for (java.util.Iterator<String> it = m5.keys(); it.hasNext();) { String k = it.next(); r.put(k, m5.get(k)); } } catch (Throwable ignored) {}
        // (The three stages' merge, for the «Rust core status» card — ANDROID-PORT.md «M6», one prefix per area: HLS as an
        // engine of its own (it follows the download engine), and the shadow's checks per area where a stage has none of
        // its own — screen, hls, dl, tr, tor —, never over M5's own file / remote counters.)
        try { r.put("hlsEngineChoice", r.optString("dlEngineChoice", "java")); r.put("hlsEngine", "rust".equals(r.optString("dlEngine", "java")) ? "rust" : "java"); r.put("hlsEngineFallbacks", KtHlsRs.FALLBACKS.get()); r.put("hlsEngineCalls", KtHlsRs.CALLS.get()); } catch (Throwable ignored) {}
        try { for (java.util.Map.Entry<String, java.util.Map<String, Object>> e : KtCore.shadowByArea().entrySet()) { String a = e.getKey(); if (r.has(a + "Checks")) continue; r.put(a + "Checks", e.getValue().get("checks")); r.put(a + "Mismatches", e.getValue().get("mismatches")); org.json.JSONArray fa = new org.json.JSONArray(); for (Object f : (java.util.List<?>) e.getValue().get("first")) fa.put(f); r.put(a + "First", fa); } } catch (Throwable ignored) {}
        call.resolve(r);
    }
    @PluginMethod public void isInstalled(PluginCall call) {
        JSObject r = new JSObject(); try { getContext().getPackageManager().getPackageInfo(call.getString("pkg", ""), 0); r.put("installed", true); } catch (PackageManager.NameNotFoundException e) { r.put("installed", false); } call.resolve(r);
    }
    @PluginMethod public void launch(PluginCall call) {
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(call.getString("pkg", ""));
        if (i == null) { call.reject("notInstalled"); return; }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i); call.resolve();
    }
    /** A sign-in page shown in the app, resolved with the address it ends on (null when closed first). */
    @PluginMethod public void captureUrl(PluginCall call) {
        Intent i = new Intent(getContext(), KtAuthActivity.class);
        i.putExtra(KtAuthActivity.EXTRA_URL, call.getString("url", "")); i.putExtra(KtAuthActivity.EXTRA_MARKER, call.getString("marker", "")); i.putExtra(KtAuthActivity.EXTRA_TITLE, call.getString("title", ""));
        startActivityForResult(call, i, "urlCaptured");
    }
    @ActivityCallback private void urlCaptured(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject o = new JSObject(); Intent d = result.getData();
        o.put("url", result.getResultCode() == android.app.Activity.RESULT_OK && d != null ? d.getStringExtra(KtAuthActivity.RESULT_URL) : null);
        call.resolve(o);
    }
    /** A video (a link, or a file here) handed to another player through Android's chooser (VLC, MX, mpv…). */
    @PluginMethod public void openWith(PluginCall call) {
        try {
            String path = call.getString("path", null), url = call.getString("url", null), mime = call.getString("mime", "video/*");
            Intent i = new Intent(Intent.ACTION_VIEW);
            if (path != null && !path.isEmpty()) { Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", fileOf(path)); i.setDataAndType(u, mime); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); }
            else { i.setDataAndType(Uri.parse(url), mime); if (url != null && url.startsWith("content:")) i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); }
            i.putExtra("title", call.getString("title", ""));
            Intent ch = Intent.createChooser(i, call.getString("title", "")); ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(ch); call.resolve();
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** A file's checksums (Prism's «verify»): MD5, SHA-1 and SHA-256 in one read. */
    /** Whether files are there (for «Remove the ones whose files are gone»). */
    @PluginMethod public void exists(PluginCall call) { run(call, () -> { JSArray in = call.getArray("paths"); JSArray out = new JSArray(); if (in != null) for (int i = 0; i < in.length(); i++) out.put(fileOf(in.optString(i, "")).exists()); JSObject r = new JSObject(); r.put("exists", out); call.resolve(r); }); }
    @PluginMethod public void hashFile(PluginCall call) {
        final File f = fileOf(call.getString("path", "")); final String wid = "hash-" + System.nanoTime(); KtFileWork.begin(wid, "check", null);
        bg.execute(() -> { try { java.security.MessageDigest md5 = java.security.MessageDigest.getInstance("MD5"), sha1 = java.security.MessageDigest.getInstance("SHA-1"), sha256 = java.security.MessageDigest.getInstance("SHA-256"); byte[] b = new byte[1 << 16]; try (java.io.InputStream in = new java.io.FileInputStream(f)) { int n; while ((n = in.read(b)) > 0) { md5.update(b, 0, n); sha1.update(b, 0, n); sha256.update(b, 0, n); } } JSObject r = new JSObject(); r.put("md5", hex(md5.digest())); r.put("sha1", hex(sha1.digest())); r.put("sha256", hex(sha256.digest())); r.put("size", f.length()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } finally { KtFileWork.end(wid, "done", 0, 0); } });
    }
    private static String hex(byte[] d) { StringBuilder sb = new StringBuilder(); for (byte x : d) sb.append(String.format("%02x", x)); return sb.toString(); }
    /** The app's icon of the user's choosing on a home-screen shortcut that opens the app (Android lets an app change
     *  only its shortcuts' icons): the launcher asks to confirm it. */
    @PluginMethod public void pinIcon(PluginCall call) {
        try {
            String b64 = call.getString("png", ""); int comma = b64.indexOf(','); if (comma >= 0) b64 = b64.substring(comma + 1);
            byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
            android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length); if (bmp == null) { call.reject("not a picture"); return; }
            android.content.Context ctx = getContext();
            if (!androidx.core.content.pm.ShortcutManagerCompat.isRequestPinShortcutSupported(ctx)) { call.reject("unsupported"); return; }
            android.content.Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName()); if (open == null) { call.reject("no launcher"); return; }
            open.setAction(android.content.Intent.ACTION_MAIN);
            String label = call.getString("label", ctx.getApplicationInfo().loadLabel(ctx.getPackageManager()).toString());
            androidx.core.content.pm.ShortcutInfoCompat info = new androidx.core.content.pm.ShortcutInfoCompat.Builder(ctx, "kt-icon-" + System.currentTimeMillis())
                .setShortLabel(label).setIcon(androidx.core.graphics.drawable.IconCompat.createWithBitmap(bmp)).setIntent(open).build();
            JSObject r = new JSObject(); r.put("ok", androidx.core.content.pm.ShortcutManagerCompat.requestPinShortcut(ctx, info, null)); call.resolve(r);
        } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** The screen's turn for the player: landscape, portrait, or back to what the phone and the app do by themselves. */
    /*  (0.27.1) «device»: the sensor as the system allows (FULL_USER) — 0.27.0 asked nothing for «Follow the device», so the
     *  player kept the activity's own turn, and a lock of the rotate button stayed until the player closed. The app's
     *  own orientation is kept at the player's first turn and given back by «auto». `release` (the rotate button, the
     *  setting «Follow the device»): the lock lets go — the sensor followed again — once the phone is held the locked
     *  way, when the system's auto-rotate is on (locked, the button's turn stays). KtTurn holds the rules. */
    private static int appTurn = KtTurn.NONE;
    private android.view.OrientationEventListener turnWatch;
    private void stopTurnWatch() { if (turnWatch != null) { try { turnWatch.disable(); } catch (Throwable ignored) {} turnWatch = null; } }
    @PluginMethod public void orientation(PluginCall call) {
        final String to = call.getString("to", "auto"); final boolean release = Boolean.TRUE.equals(call.getBoolean("release", false));
        getActivity().runOnUiThread(() -> { try {
            final android.app.Activity a = getActivity(); stopTurnWatch();
            final boolean back = KtTurn.isApp(to);
            if (!back && appTurn == KtTurn.NONE) appTurn = a.getRequestedOrientation();
            final int o = KtTurn.code(to, appTurn); if (back) appTurn = KtTurn.NONE;
            a.setRequestedOrientation(o);
            if (release && (o == KtTurn.SENSOR_LANDSCAPE || o == KtTurn.SENSOR_PORTRAIT)) {
                final boolean side = o == KtTurn.SENSOR_LANDSCAPE; final long[] since = { 0 };
                turnWatch = new android.view.OrientationEventListener(a) { @Override public void onOrientationChanged(int deg) {
                    if (!KtTurn.held(deg, side)) { since[0] = 0; return; } long now = android.os.SystemClock.uptimeMillis(); if (since[0] == 0) { since[0] = now; return; } if (now - since[0] < 600) return;
                    stopTurnWatch(); a.runOnUiThread(() -> { try { a.setRequestedOrientation(KtTurn.FULL_SENSOR); } catch (Throwable ignored) {} });
                } };
                if (turnWatch.canDetectOrientation()) turnWatch.enable(); else turnWatch = null;
            }
            JSObject r = new JSObject(); r.put("requested", o); call.resolve(r);
        } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } });
    }
    /** The screen kept awake while a video plays (the web view has no wake lock of its own): on at play, off at pause
     *  and when the player closes — the phone's own sleep timer counts again. */
    @PluginMethod public void keepScreen(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> { try { android.view.Window w = getActivity().getWindow(); if (on) w.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else w.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); call.resolve(); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } });
    }
    /* ---------- the player's floating window (picture in picture): now, or by itself when the app is left playing ---------- */
    /** The floating window's buttons (another player's): back 10 s, play or pause, on 10 s — broadcasts MainActivity hands
     *  to the page as «ktpipaction» (toggle, back, fwd). */
    static final String PIP_ACTION = "app.kurokawa.tools.PIP_ACTION";
    @android.annotation.TargetApi(26) private static android.app.RemoteAction pipButton(android.content.Context c, int icon, String title, String act, int code) {
        android.content.Intent i = new android.content.Intent(PIP_ACTION).setPackage(c.getPackageName()).putExtra("act", act);
        android.app.PendingIntent pi = android.app.PendingIntent.getBroadcast(c, code, i, android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE);
        return new android.app.RemoteAction(android.graphics.drawable.Icon.createWithResource(c, icon), title, title, pi);
    }
    @android.annotation.TargetApi(26) private static android.app.PictureInPictureParams pipParams(android.content.Context c, int w, int h, boolean auto) {
        float r = w > 0 && h > 0 ? (float) w / h : 16f / 9f; r = Math.max(0.42f, Math.min(2.39f, r));
        android.app.PictureInPictureParams.Builder b = new android.app.PictureInPictureParams.Builder().setAspectRatio(new android.util.Rational(Math.round(r * 1000), 1000));
        if (MainActivity.pipActions && c != null) {
            java.util.ArrayList<android.app.RemoteAction> acts = new java.util.ArrayList<>();
            try {
                acts.add(pipButton(c, android.R.drawable.ic_media_rew, "-10", "back", 1));
                acts.add(pipButton(c, MainActivity.pipPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, MainActivity.pipPlaying ? "Pause" : "Play", "toggle", 2));
                acts.add(pipButton(c, android.R.drawable.ic_media_ff, "+10", "fwd", 3));
                b.setActions(acts);
            } catch (Throwable ignored) {}
        }
        // (C22: where the picture is on screen — the letterboxed video, in window pixels, from the page —: the system
        // shrinks from it into the window instead of from the whole screen.)
        int[] rr = MainActivity.pipRect; if (rr != null && rr[2] > 0 && rr[3] > 0) try { b.setSourceRectHint(new android.graphics.Rect(rr[0], rr[1], rr[0] + rr[2], rr[1] + rr[3])); } catch (Throwable ignored) {}
        if (android.os.Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(auto).setSeamlessResizeEnabled(true);
        return b.build();
    }
    /** The window's buttons and the playing state they show (`actions`, `playing`, kept for the automatic entry too). */
    private static void pipState(PluginCall call) {
        MainActivity.pipActions = Boolean.TRUE.equals(call.getBoolean("actions", MainActivity.pipActions));
        MainActivity.pipPlaying = Boolean.TRUE.equals(call.getBoolean("playing", MainActivity.pipPlaying));
        Integer rx = call.getInt("rx"), ry = call.getInt("ry"), rw = call.getInt("rw"), rh = call.getInt("rh");
        if (rx != null && ry != null && rw != null && rh != null) MainActivity.pipRect = new int[] { rx, ry, rw, rh };
    }
    /** The player up on screen (on) or not: the volume keys move its card instead of Android's panel (MainActivity). */
    @PluginMethod public void playerKeys(PluginCall call) { MainActivity.playerKeys = Boolean.TRUE.equals(call.getBoolean("on", false)); call.resolve(); }
    @PluginMethod public void pip(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT < 26) { call.reject("unsupported"); return; }
        final int w = call.getInt("w", 16), h = call.getInt("h", 9); pipState(call);
        getActivity().runOnUiThread(() -> { try { boolean ok = getActivity().enterPictureInPictureMode(pipParams(getActivity(), w, h, MainActivity.pipAuto)); JSObject r = new JSObject(); r.put("ok", ok); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } });
    }
    @PluginMethod public void pipAuto(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false)); final int w = call.getInt("w", 16), h = call.getInt("h", 9); pipState(call);
        MainActivity.pipAuto = on; MainActivity.pipW = w; MainActivity.pipH = h;
        // (Android 8–11 too: the params carry the window's buttons — play or pause redrawn while it floats.)
        if (android.os.Build.VERSION.SDK_INT >= 26) getActivity().runOnUiThread(() -> { try { getActivity().setPictureInPictureParams(pipParams(getActivity(), w, h, on)); } catch (Throwable ignored) {} });
        call.resolve();
    }
    @android.annotation.TargetApi(26) static android.app.PictureInPictureParams pipParamsFor(android.content.Context c, int w, int h) { return pipParams(c, w, h, true); }
    /** What the «Continue» widget and the icon's shortcuts show (KtHome); → how many widgets there are, and whether one can be offered. `pin`: offer it. */
    @PluginMethod public void homeState(PluginCall call) {
        String json = call.getString("json", ""); if (!json.isEmpty()) KtHome.set(getContext(), json); JSObject r = new JSObject(); r.put("widgets", KtHome.count(getContext())); r.put("canPin", KtHome.canPin(getContext()));
        if (Boolean.TRUE.equals(call.getBoolean("pin", false))) r.put("pinned", KtHome.pin(getContext())); call.resolve(r);
    }
    /** What the system says ABOUT the clipboard — never its text (no «pasted from» notice) —, for the paste bar: {text, label, at, url, other}. */
    @PluginMethod public void clipHint(PluginCall call) {
        getActivity().runOnUiThread(() -> { try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) getContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE); JSObject r = new JSObject();
            android.content.ClipDescription d = cm == null ? null : cm.getPrimaryClipDescription();
            r.put("text", d != null && d.hasMimeType("text/*")); r.put("label", d == null || d.getLabel() == null ? "" : d.getLabel().toString());
            r.put("at", d == null || android.os.Build.VERSION.SDK_INT < 26 ? 0 : d.getTimestamp()); double url = -1, other = -1;
            if (d != null && android.os.Build.VERSION.SDK_INT >= 31 && d.getClassificationStatus() == android.content.ClipDescription.CLASSIFICATION_COMPLETE) {
                url = d.getConfidenceScore(android.view.textclassifier.TextClassifier.TYPE_URL);
                for (String t : new String[] { android.view.textclassifier.TextClassifier.TYPE_EMAIL, android.view.textclassifier.TextClassifier.TYPE_PHONE, android.view.textclassifier.TextClassifier.TYPE_ADDRESS, android.view.textclassifier.TextClassifier.TYPE_DATE_TIME }) other = Math.max(other, d.getConfidenceScore(t));
            }
            r.put("url", url); r.put("other", other); call.resolve(r);
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } });
    }
    /** What is on the clipboard (read while the app is in front, as Android allows), for the clipboard monitor. */
    @PluginMethod public void clipboardText(PluginCall call) {
        getActivity().runOnUiThread(() -> { try { android.content.ClipboardManager cm = (android.content.ClipboardManager) getContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE); JSObject r = new JSObject(); String text = ""; if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) { CharSequence c = cm.getPrimaryClip().getItemAt(0).coerceToText(getContext()); if (c != null) text = c.toString(); } r.put("text", text); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } });
    }
    /** DNS over HTTPS (the reader's resolver): {provider: off | cloudflare | google | quad9 | adguard | https://…}; {test: host}. */
    /** DNS over HTTPS up close: its state, counters and last events; `probe` tries the resolver first. */
    @PluginMethod public void dohStatus(PluginCall call) {
        final boolean probe = Boolean.TRUE.equals(call.getBoolean("probe", false));
        bg.execute(() -> { try { org.json.JSONObject r = new org.json.JSONObject(); if (probe) r.put("probe", KrDoh.probe(true)); org.json.JSONObject st = KrDoh.status(); for (java.util.Iterator<String> it = st.keys(); it.hasNext(); ) { String k = it.next(); r.put(k, st.get(k)); } r.put("proxy", KrDohProxy.status()); call.resolve(JSObject.fromJSONObject(r)); } catch (Exception e) { call.reject(e.getMessage()); } });
    }
    /** What answered each name (the details pages' status line): { on, hosts: { host: { via, at } } }. */
    @PluginMethod public void dohUsed(PluginCall call) {
        try { java.util.List<String> hs = new java.util.ArrayList<>(); JSArray a = call.getArray("hosts"); if (a != null) for (int i = 0; i < Math.min(64, a.length()); i++) hs.add(a.getString(i)); call.resolve(JSObject.fromJSONObject(KrDoh.usedFor(hs))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** Each DoH event handed to the page as «doh» (the Settings page's live feed, the status chip). */
    static void wireDoh() { KrDoh.listener = (json) -> { KtPlugin p = self; if (p == null) return; try { p.notifyListeners("doh", JSObject.fromJSONObject(new org.json.JSONObject(json)), true); } catch (Exception ignored) {} KtBrowserActivity.dohEvent(json); }; }
    @PluginMethod public void setDoh(PluginCall call) {
        String p = call.getString("provider", null); String sp = call.getString("split", null);
        if (p != null) { KrDoh.provider = p; KrDoh.forget(); getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).edit().putString("doh", p).apply(); }
        if (sp != null) { KrDoh.split = sp; getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).edit().putString("dohSplit", sp).apply(); }
        // (0.21 P9: the system's DNS when every resolver failed — the reader's choice, off by default.)
        Boolean sys = call.getBoolean("allowSystem", null); if (sys != null) { KrDoh.allowSystem = sys; getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).edit().putBoolean("dohSystem", sys).apply(); }
        if (p != null) bg.execute(KtPlugin::applyDohProxy);
        if (p != null || sp != null || sys != null) KtManga.reachChanged();
        final String test = call.getString("test", null); JSObject r = new JSObject(); r.put("provider", KrDoh.provider);
        if (test == null) { call.resolve(r); return; }
        bg.execute(() -> { try { java.net.InetAddress[] ips = KrDoh.resolve(test); org.json.JSONArray a = new org.json.JSONArray(); for (java.net.InetAddress ip : ips) a.put(ip.getHostAddress()); r.put("ips", a); call.resolve(r); } catch (Exception e) { call.reject("DoH: " + e.getMessage(), e); } });
    }
    /** Screenshots and the recent-apps preview blocked (privacy). */
    @PluginMethod public void secureScreen(PluginCall call) { final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false)); getActivity().runOnUiThread(() -> { if (on) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE); else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE); call.resolve(); }); }
    @PluginMethod public void openUrl(PluginCall call) {
        try { Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(call.getString("url", ""))); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i); call.resolve(); } catch (Exception e) { call.reject(e.getMessage()); }
    }

    /* ---------- a file with its progress (an APK), and the installer ---------- */
    @PluginMethod public void downloadFile(PluginCall call) {
        final String urlStr = call.getString("url", ""); final String name = call.getString("name", "download.bin"); final String id = call.getString("id", "");
        final int connections = Math.max(1, Math.min(24, call.getInt("connections", 16)));
        final AtomicBoolean cancelled = new AtomicBoolean(false); if (!id.isEmpty()) downloads.put(id, cancelled);
        bg.execute(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "kt-files"); dir.mkdirs();
                final File done0 = new File(dir, name); File out = new File(dir, name + ".part");
                final AtomicLong got = new AtomicLong(); final KrDownloader.Result info = new KrDownloader.Result();
                Runnable report = new Runnable() { long lastT = System.currentTimeMillis(), lastGot = 0; double speed = 0; public synchronized void run() { long now = System.currentTimeMillis(); if (now - lastT < 300) return; long g = got.get(); double inst = (g - lastGot) / ((now - lastT) / 1000.0); speed = speed == 0 ? inst : speed * 0.6 + 0.4 * inst; lastT = now; lastGot = g; JSObject ev = new JSObject(); ev.put("id", id); ev.put("got", g); ev.put("total", info.total); ev.put("speed", speed); ev.put("pct", info.total > 0 ? (int) (g * 100 / info.total) : 0); ev.put("connections", info.connections); notifyListeners("downloadProgress", ev); } };
                KrDownloader.Result res = KrDownloader.fetch(new URL(urlStr), out, connections, u -> { HttpURLConnection c = KrDoh.open(u); c.setConnectTimeout(20000); c.setReadTimeout(60000); c.setInstanceFollowRedirects(false); c.setRequestProperty("User-Agent", "KurokawaTools/0.1"); return c; }, cancelled, got, info, report);
                if (cancelled.get()) { out.delete(); call.reject("cancelled"); return; }
                if (res.total > 0 && out.length() != res.total) { out.delete(); call.reject("Download failed: incomplete"); return; }
                done0.delete(); if (!out.renameTo(done0)) { out.delete(); call.reject("Download failed: cannot keep the file"); return; }
                JSObject fin = new JSObject(); fin.put("id", id); fin.put("got", got.get()); fin.put("total", got.get()); fin.put("pct", 100); notifyListeners("downloadProgress", fin);
                JSObject r = new JSObject(); r.put("path", "file://" + done0.getAbsolutePath()); r.put("size", done0.length()); call.resolve(r);
            } catch (Exception e) { call.reject("Download failed: " + e.getMessage(), e); }
            finally { if (!id.isEmpty()) downloads.remove(id); }
        });
    }
    @PluginMethod public void cancelDownload(PluginCall call) { AtomicBoolean c = downloads.get(call.getString("id", "")); if (c != null) c.set(true); call.resolve(); }
    @PluginMethod public void installApk(PluginCall call) {
        String path = call.getString("path", ""); if (path.startsWith("file://")) path = path.substring(7);
        try {
            if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                // (The system's page to allow this app to install others; the page says so and asks again after.)
                Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())); s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(s);
                call.reject("permission"); return;
            }
            File apk = new File(path); if (!apk.exists()) { call.reject("APK not found"); return; }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE); intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true); intent.putExtra(Intent.EXTRA_INSTALLER_PACKAGE_NAME, getContext().getPackageName()); intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(intent); call.resolve();
        } catch (Exception e) { call.reject("Cannot start installer: " + e.getMessage(), e); }
    }
    /** What an APK or a split bundle installs (name, icon, package, version, the version here now). */
    @PluginMethod public void apkInfo(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String pw = call.getString("password", null), sel = call.getString("select", null); bg.execute(() -> { try { call.resolve(new JSObject(KtApk.info(getContext(), f, pw, sel).toString())); } catch (Exception e) { call.reject(String.valueOf(e.getMessage()), e); } }); }
    /** Installs through a session (a bundle's splits streamed from it, no extracting): progress and the system's
     *  answer come as `apkInstall` events. */
    @PluginMethod public void apkInstall(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())); s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(s);
            call.reject("permission"); return;
        }
        final String id = call.getString("id", ""); final File f = fileOf(call.getString("path", "")); final boolean del = Boolean.TRUE.equals(call.getBoolean("deleteAfter", false));
        final String pw = call.getString("password", null), sel = call.getString("select", null); final JSArray parts = call.getArray("parts", null);
        bg.execute(() -> { try { KtApk.install(getContext(), id, f, del, pw, sel, parts, (ev) -> { try { notifyListeners("apkInstall", new JSObject(ev.toString())); } catch (Exception ignored) {} }); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage()), e); } });
    }
    /** The system's page to uninstall an app (asked of the person; nothing is removed without them). */
    @PluginMethod public void uninstallApp(PluginCall call) { try { Intent i = new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + call.getString("pkg", ""))); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }
    /** An app's page in the system's settings. */
    @PluginMethod public void appDetails(PluginCall call) { try { Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + call.getString("pkg", ""))); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }
    /** Whether an app is installed now (after the uninstall page closes), and its version. */
    @PluginMethod public void appInstalled(PluginCall call) { JSObject r = new JSObject(); try { android.content.pm.PackageInfo p = getContext().getPackageManager().getPackageInfo(call.getString("pkg", ""), 0); r.put("installed", true); r.put("version", p.versionName); } catch (Exception e) { r.put("installed", false); } call.resolve(r); }
    /** A bundle's game data put where the game reads it (see KtApk.copyObb). */
    @PluginMethod public void apkObb(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String pkg = call.getString("pkg", ""); bg.execute(() -> { try { call.resolve(new JSObject(KtApk.copyObb(getContext(), f, pkg).toString())); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void launchApp(PluginCall call) { Intent i = getContext().getPackageManager().getLaunchIntentForPackage(call.getString("pkg", "")); if (i == null) { call.reject("notLaunchable"); return; } i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i); call.resolve(); }
    @PluginMethod public void canInstall(PluginCall call) { JSObject r = new JSObject(); r.put("granted", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls()); call.resolve(r); }

    /* ---------- archives: what is inside, taking it out (in place when asked), making one ---------- */
    private final java.util.Map<String, AtomicBoolean> archiveJobs = new java.util.concurrent.ConcurrentHashMap<>();
    /** A picked document's own file, when it lives on the phone's storage and the app may read it directly. */
    private static File realFile(Uri u) {
        try {
            if ("file".equals(u.getScheme())) { File f = new File(u.getPath()); return f.canRead() ? f : null; }
            if (!"com.android.externalstorage.documents".equals(u.getAuthority()) && !"com.android.providers.downloads.documents".equals(u.getAuthority())) return null;
            String id = android.provider.DocumentsContract.getDocumentId(u); File f = null;
            if ("com.android.externalstorage.documents".equals(u.getAuthority())) { int c = id.indexOf(':'); String vol = c > 0 ? id.substring(0, c) : "primary"; String rel = c >= 0 ? id.substring(c + 1) : ""; f = "primary".equalsIgnoreCase(vol) ? new File(android.os.Environment.getExternalStorageDirectory(), rel) : new File("/storage/" + vol, rel); }
            else if ("com.android.providers.downloads.documents".equals(u.getAuthority()) && id.startsWith("raw:")) f = new File(id.substring(4));
            return f != null && f.isFile() && f.canRead() ? f : null;
        } catch (Throwable e) { return null; }
    }
    private static File fileOf(String p) { if (p.startsWith("file://")) p = Uri.parse(p).getPath(); return new File(p); }
    @PluginMethod public void archiveList(PluginCall call) { KtArchive.nameCharset = call.getString("charset", null);
        bg.execute(() -> { try { File f = fileOf(call.getString("path", "")); JSObject r = new JSObject(new org.json.JSONObject(KtArchive.list(f, call.getString("password", null)).toString()).toString()); r.put("resumable", KtArchive.hasJournal(f)); call.resolve(r); } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e); } });
    }
    @PluginMethod public void archiveExtract(PluginCall call) { KtArchive.nameCharset = call.getString("charset", null);
        final String id = call.getString("id", ""); final AtomicBoolean stop = new AtomicBoolean(false); if (!id.isEmpty()) archiveJobs.put(id, stop);
        final File f = fileOf(call.getString("path", "")); final String destS = call.getString("dest", f.getParent()); final File dest = "cache:".equals(destS) ? new File(getContext().getCacheDir(), "archive-view") : fileOf(destS);
        final String wid = id.isEmpty() ? "arc-" + System.nanoTime() : id; KtFileWork.begin(wid, "extract", () -> stop.set(true));
        final KtArchive.Options o = new KtArchive.Options(); o.inPlace = Boolean.TRUE.equals(call.getBoolean("inPlace", false)) && call.getArray("only") == null; o.deleteAfter = Boolean.TRUE.equals(call.getBoolean("deleteAfter", false)); o.replace = call.getString("replace", "replace"); o.password = call.getString("password", null);
        o.verifyFirst = Boolean.TRUE.equals(call.getBoolean("verifyFirst", false)); try { com.getcapacitor.JSArray only = call.getArray("only"); if (only != null && only.length() > 0) { o.only = new java.util.HashSet<>(); for (int i = 0; i < only.length(); i++) o.only.add(only.getString(i)); } } catch (Exception ignored) {} Double kf = call.getDouble("keepFree"); if (kf != null && kf >= 0) o.keepFree = kf.longValue();
        bg.execute(() -> {
            final long[] last = { 0 };
            try {
                int n = KtArchive.extract(f, dest, o, new KtArchive.Progress() {
                    public void on(long done, long total, String file) { long now = System.currentTimeMillis(); if (now - last[0] < 250 && done < total) return; last[0] = now; JSObject ev = new JSObject(); ev.put("id", id); ev.put("done", done); ev.put("total", total); ev.put("file", file); KtFileWork.paced(wid, ev); notifyListeners("archiveProgress", ev); }
                    public boolean stopped() { return stop.get(); }
                });
                KtFileWork.end(wid, "done", n, 0); KtFileIndex.changed(dest, f); JSObject r = new JSObject(); r.put("files", n); r.put("dest", dest.getAbsolutePath()); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e); }
            finally { KtFileWork.end(wid, stop.get() ? "cancelled" : "failed", 0, 0); if (!id.isEmpty()) archiveJobs.remove(id); }
        });
    }
    /** HatchZip's other verbs: test (read every file, write nothing), restore (give up an extraction in place),
     *  the free space of a folder, and which of an archive's files already exist where it would go. */
    private KtArchive.Progress progressFor(String id, AtomicBoolean stop) { final long[] last = { 0 }; return new KtArchive.Progress() { public void on(long done, long total, String file) { long now = System.currentTimeMillis(); if (now - last[0] < 250 && done < total) return; last[0] = now; JSObject ev = new JSObject(); ev.put("id", id); ev.put("done", done); ev.put("total", total); ev.put("file", file); KtFileWork.paced(id, ev); notifyListeners("archiveProgress", ev); } public boolean stopped() { return stop.get(); } }; }
    @PluginMethod public void archiveTest(PluginCall call) { KtArchive.nameCharset = call.getString("charset", null);
        final String id = call.getString("id", ""); final AtomicBoolean stop = new AtomicBoolean(false); if (!id.isEmpty()) archiveJobs.put(id, stop);
        final File f = fileOf(call.getString("path", ""));
        KtFileWork.begin(id, "test", () -> stop.set(true));
        bg.execute(() -> { try { call.resolve(new JSObject(KtArchive.test(f, call.getString("password", null), progressFor(id, stop)).toString())); } catch (Exception e) { call.reject(String.valueOf(e.getMessage()), e); } finally { KtFileWork.end(id, "done", 0, 0); archiveJobs.remove(id); } });
    }
    @PluginMethod public void archiveRestore(PluginCall call) { final File f = fileOf(call.getString("path", "")); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("left", KtArchive.restore(f)); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage()), e); } }); }
    @PluginMethod public void archiveFree(PluginCall call) { File d = fileOf(call.getString("dir", "")); while (d != null && !d.exists()) d = d.getParentFile(); JSObject r = new JSObject(); r.put("free", d == null ? -1 : d.getUsableSpace()); call.resolve(r); }
    @PluginMethod public void archiveExisting(PluginCall call) {
        final File dest = fileOf(call.getString("dest", "")); JSArray names = call.getArray("names", new JSArray());
        bg.execute(() -> { JSArray out = new JSArray(); try { for (int i = 0; i < names.length(); i++) { String n = names.getString(i); if (new File(dest, n).isFile()) out.put(n); } } catch (Exception ignored) {} JSObject r = new JSObject(); r.put("existing", out); call.resolve(r); });
    }
    @PluginMethod public void archiveCancel(PluginCall call) { AtomicBoolean c = archiveJobs.get(call.getString("id", "")); if (c != null) c.set(true); call.resolve(); }
    /** A folder pinned to the home screen (Android 8+): tapping it opens the Files page there. */
    @PluginMethod public void filesShortcut(PluginCall call) {
        final String path = call.getString("path", ""), name = call.getString("name", ""); if (path.isEmpty()) { call.reject("path"); return; }
        try {
            if (!androidx.core.content.pm.ShortcutManagerCompat.isRequestPinShortcutSupported(getContext())) { call.reject("unsupported"); return; }
            Intent i = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("kurokawatools://files?p=" + java.net.URLEncoder.encode(path, "UTF-8")), getContext(), MainActivity.class); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            androidx.core.content.pm.ShortcutInfoCompat sc = new androidx.core.content.pm.ShortcutInfoCompat.Builder(getContext(), "folder:" + path).setShortLabel(name.isEmpty() ? new File(path).getName() : name).setLongLabel(path).setIcon(androidx.core.graphics.drawable.IconCompat.createWithResource(getContext(), getContext().getApplicationInfo().icon)).setIntent(i).build();
            boolean ok = androidx.core.content.pm.ShortcutManagerCompat.requestPinShortcut(getContext(), sc, null);
            JSObject r = new JSObject(); r.put("ok", ok); call.resolve(r);
        } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage()); }
    }
    @PluginMethod public void archiveEntryUrl(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("url", engine().stream().archiveEntryUrl(fileOf(call.getString("path", "")).getAbsolutePath(), call.getString("password", null), call.getString("entry", ""))); call.resolve(r); }); }
    @PluginMethod public void archiveThumb(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String entry = call.getString("entry", ""), pw = call.getString("password", null); final int px = call.getInt("px", 96); bg.execute(() -> { JSObject r = new JSObject(); r.put("url", KtFiles.archiveThumb(f, pw, entry, px)); call.resolve(r); }); }
    @PluginMethod public void archiveCreate(PluginCall call) {
        final String id = call.getString("id", ""); final AtomicBoolean stop = new AtomicBoolean(false); if (!id.isEmpty()) archiveJobs.put(id, stop);
        final File out = fileOf(call.getString("out", "")); final java.util.List<File> ins = new java.util.ArrayList<>();
        try { JSArray a = call.getArray("inputs"); for (int i = 0; i < a.length(); i++) ins.add(fileOf(a.getString(i))); } catch (Exception e) { call.reject("inputs"); return; }
        final String wid = id.isEmpty() ? "arc-" + System.nanoTime() : id; KtFileWork.begin(wid, "pack", () -> stop.set(true));
        bg.execute(() -> {
            final long[] last = { 0 };
            final KtArchive.MakeOptions mo = new KtArchive.MakeOptions(); mo.format = call.getString("format", "zip"); mo.level = call.getInt("level", 6); mo.password = call.getString("password", null); mo.deleteAfter = Boolean.TRUE.equals(call.getBoolean("deleteAfter", false)); mo.comment = call.getString("comment", null); mo.splitMb = call.getInt("splitMb", 0);
            try { int n = KtArchive.create(out, ins, mo, new KtArchive.Progress() { public void on(long done, long total, String file) { long now = System.currentTimeMillis(); if (now - last[0] < 250 && done < total) return; last[0] = now; JSObject ev = new JSObject(); ev.put("id", id); ev.put("done", done); ev.put("total", total); ev.put("file", file); KtFileWork.paced(wid, ev); notifyListeners("archiveProgress", ev); } public boolean stopped() { return stop.get(); } });
                KtFileWork.end(wid, "done", n, 0); ins.add(out); KtFileIndex.changed(ins); JSObject r = new JSObject(); r.put("files", n); r.put("path", out.getAbsolutePath()); r.put("size", out.length()); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e); }
            finally { KtFileWork.end(wid, stop.get() ? "cancelled" : "failed", 0, 0); if (!id.isEmpty()) archiveJobs.remove(id); }
        });
    }
    /** A file picked by the user (an archive to open), copied into the app's files when it is a content URI. */
    @PluginMethod public void pickFile(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("*/*");
        if (Boolean.TRUE.equals(call.getBoolean("multiple", false))) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, i, "filePicked");
    }
    @ActivityCallback private void filePicked(PluginCall call, ActivityResult result) {
        if (call == null) return; Intent data = result.getData(); if (data == null) { call.reject("cancelled"); return; }
        final java.util.List<Uri> uris = new java.util.ArrayList<>();
        if (data.getClipData() != null) for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri()); else if (data.getData() != null) uris.add(data.getData());
        if (uris.isEmpty()) { call.reject("cancelled"); return; }
        bg.execute(() -> {
            try {
                JSArray paths = new JSArray();
                for (Uri u : uris) {
                    String name = "file"; try (android.database.Cursor c = getContext().getContentResolver().query(u, null, null, null, null)) { if (c != null && c.moveToFirst()) { int ix = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME); if (ix >= 0) name = c.getString(ix); } }
                    // (A file the app can read where it is — shared storage, with the access it has — is used there: an
                    // archive or an app is read in place, the HatchZip way, not copied first.)
                    File real = realFile(u); if (real != null) { paths.put(real.getAbsolutePath()); continue; }
                    // (The provider's name cleaned and never over another file; copied whole under a temporary name first,
                    // so a copy cut off half-way leaves nothing that looks like the file.)
                    File dir = new File(engine().defaultDir(), "Archives"); dir.mkdirs(); File out = KtFiles.keepBoth(new File(dir, KtNameSafe.plainName(name))); File part = new File(out.getPath() + KtNameSafe.TEMP_SUFFIX);
                    // (A file already in the app's folders is used where it is; anything else is copied in.)
                    try (java.io.InputStream in = getContext().getContentResolver().openInputStream(u); java.io.OutputStream os = new java.io.FileOutputStream(part)) { if (in == null) throw new java.io.IOException("cannot read"); byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) os.write(b, 0, n); }
                    catch (Exception e) { part.delete(); throw e; }
                    if (!part.renameTo(out)) { part.delete(); throw new java.io.IOException("rename"); }
                    paths.put(out.getAbsolutePath());
                }
                JSObject r = new JSObject(); r.put("paths", paths); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e); }
        });
    }

    /* ---------- the Files add-on: root / Shizuku and granted trees (see KtVfs) ---------- */
    @PluginMethod public void vfsRoots(PluginCall call) { bg.execute(() -> { try { JSObject r = new JSObject(); KtVfs.Shell sh = KtVfs.shell(getContext()); r.put("shell", sh == null ? null : sh.kind); r.put("trees", new JSArray(KtVfs.treeList(getContext()).toString())); r.put("shizuku", shizukuInstalled()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    private boolean shizukuInstalled() { try { getContext().getPackageManager().getPackageInfo("moe.shizuku.privileged.api", 0); return true; } catch (Exception e) { return false; } }
    @PluginMethod public void vfsShizukuAsk(PluginCall call) { JSObject r = new JSObject(); r.put("asked", KtVfs.Shell.shizukuAsk()); call.resolve(r); }
    @PluginMethod public void vfsList(PluginCall call) { final String path = call.getString("path", ""); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("entries", new JSArray(KtVfs.list(getContext(), path).toString())); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void vfsFetch(PluginCall call) { final String path = call.getString("path", ""), job = call.getString("jobId", "vf"); final java.util.concurrent.atomic.AtomicBoolean stop = new java.util.concurrent.atomic.AtomicBoolean(); KtRemote.JOBS.put(job, stop); bg.execute(() -> { try { File f = KtVfs.fetch(getContext(), path, stop); JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); r.put("size", f.length()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } finally { KtRemote.JOBS.remove(job); } }); }
    @PluginMethod public void vfsMkdir(PluginCall call) { final String dir = call.getString("path", ""), name = call.getString("name", ""); bg.execute(() -> { try { KtVfs.mkdir(getContext(), dir, name); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void vfsDelete(PluginCall call) { final java.util.List<String> paths = strings(call.getArray("paths")); bg.execute(() -> { try { for (String p : paths) KtVfs.delete(getContext(), p); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void vfsRename(PluginCall call) { final String path = call.getString("path", ""), name = call.getString("name", ""); bg.execute(() -> { try { KtVfs.rename(getContext(), path, name); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void vfsJob(PluginCall call) {
        final String id = call.getString("id", "vj" + System.currentTimeMillis()), op = call.getString("op", "down"), dest = call.getString("dest", "/"); final java.util.List<String> paths = strings(call.getArray("paths")); final boolean del = Boolean.TRUE.equals(call.getBoolean("deleteAfter", false));
        fileWork(id, op.equals("up") ? "upload" : "download", () -> KtRemote.cancel(id), KtPlugin::filesEvent, (ev) -> KtVfs.transfer(getContext(), id, op, paths, dest, del, ev::on));
        JSObject r = new JSObject(); r.put("id", id); call.resolve(r);
    }
    /** Root only: chmod / chown / a symbolic link / a mount remounted; `cmd` is one of those with its arguments checked here. */
    @PluginMethod public void vfsRootOp(PluginCall call) {
        final String what = call.getString("what", ""), path = call.getString("path", ""), arg = call.getString("arg", "");
        bg.execute(() -> {
            try {
                String cmd;
                switch (what) {
                    case "chmod": if (!arg.matches("[0-7]{3,4}")) throw new Exception("badMode"); cmd = "chmod " + arg + " " + KtVfs.q(path); break;
                    case "chown": if (!arg.matches("[A-Za-z0-9_.-]+(:[A-Za-z0-9_.-]+)?")) throw new Exception("badOwner"); cmd = "chown " + arg + " " + KtVfs.q(path); break;
                    case "link": cmd = "ln -s " + KtVfs.q(arg) + " " + KtVfs.q(path); break;
                    case "remount": cmd = "mount -o remount," + (arg.equals("ro") ? "ro" : "rw") + " " + KtVfs.q(path); break;
                    case "mounts": JSObject m = new JSObject(); m.put("mounts", new JSArray(KtVfs.mounts(getContext()).toString())); call.resolve(m); return;
                    case "stat": cmd = "stat -c '%A %U:%G %s %Y %N' " + KtVfs.q(path); break;
                    default: throw new Exception("unknown");
                }
                JSObject r = new JSObject(); r.put("out", KtVfs.rootRun(getContext(), cmd)); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** The system's picker on a folder tree (Android/data on 11+ needs it), the grant kept. */
    @PluginMethod public void vfsGrant(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        String start = call.getString("start", ""); if (!start.isEmpty() && Build.VERSION.SDK_INT >= 26) { try { i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + start)); } catch (Exception ignored) {} }
        startActivityForResult(call, i, "treeGranted");
    }
    @ActivityCallback private void treeGranted(PluginCall call, ActivityResult result) {
        if (call == null) return; Intent data = result.getData(); Uri tree = data != null ? data.getData() : null; if (tree == null) { call.reject("cancelled"); return; }
        try { getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) {}
        try { JSObject r = new JSObject(); r.put("trees", new JSArray(KtVfs.treeList(getContext()).toString())); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    @PluginMethod public void vfsForgetTree(PluginCall call) { KtVfs.forgetTree(getContext(), call.getInt("id", -1)); call.resolve(); }

    /* ---------- the Files add-on: files locked with a password (see KtVault) ---------- */
    private final java.util.Map<String, java.util.concurrent.atomic.AtomicBoolean> vaultJobs = new java.util.concurrent.ConcurrentHashMap<>();
    @PluginMethod public void vaultJob(PluginCall call) {
        final String id = call.getString("id", "vj" + System.currentTimeMillis()); final boolean lock = !Boolean.FALSE.equals(call.getBoolean("lock", true)); final String pw = call.getString("password", ""); final boolean del = !Boolean.FALSE.equals(call.getBoolean("deleteAfter", true));
        final java.util.List<File> paths = new java.util.ArrayList<>(); JSArray a = call.getArray("paths"); if (a != null) for (int i = 0; i < a.length(); i++) paths.add(fileOf(a.optString(i, "")));
        if (pw.isEmpty()) { call.reject("password"); return; }
        final java.util.concurrent.atomic.AtomicBoolean stop = new java.util.concurrent.atomic.AtomicBoolean(); vaultJobs.put(id, stop);
        fileWork(id, lock ? "lock" : "unlock", () -> stop.set(true), KtPlugin::filesEvent, (ev) -> { try { KtVault.run(id, lock, paths, pw, del, stop, ev::on); } finally { vaultJobs.remove(id); } });
        JSObject r = new JSObject(); r.put("id", id); call.resolve(r);
    }
    @PluginMethod public void vaultCancel(PluginCall call) { java.util.concurrent.atomic.AtomicBoolean b = vaultJobs.get(call.getString("id", "")); if (b != null) b.set(true); call.resolve(); }
    /** The name inside a locked file when the password opens it; «wrongPassword» otherwise. */
    @PluginMethod public void vaultPeek(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String pw = call.getString("password", ""); bg.execute(() -> { String n = KtVault.peek(f, pw); if (n == null) call.reject("wrongPassword"); else { JSObject r = new JSObject(); r.put("name", n); call.resolve(r); } }); }
    /** A locked file unlocked into the app's cache (for opening without leaving a plain copy beside it). */
    @PluginMethod public void vaultOpen(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String pw = call.getString("password", ""); bg.execute(() -> { try { File dir = new File(getContext().getCacheDir(), "vault"); dir.mkdirs(); File out = KtVault.unlock(f, pw, dir, false, null); JSObject r = new JSObject(); r.put("path", out.getAbsolutePath()); r.put("name", out.getName()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }

    /* ---------- the Files add-on: a folder shared on the Wi-Fi (web + FTP, see KtFolderShare) ---------- */
    @PluginMethod public void folderShareStart(PluginCall call) {
        run(call, () -> {
            File root = fileOf(call.getString("path", "")); boolean writable = Boolean.TRUE.equals(call.getBoolean("writable", false)), web = !Boolean.FALSE.equals(call.getBoolean("web", true)), ftp = !Boolean.FALSE.equals(call.getBoolean("ftp", true));
            String user = call.getString("user", ""), pass = call.getString("pass", ""); int webPort = call.getInt("webPort", 8080), ftpPort = call.getInt("ftpPort", 2121);
            KtFolderShare.get().start(getContext(), root, writable, web, ftp, user, pass, webPort, ftpPort);
            getContext().getSharedPreferences("kt-fshare", android.content.Context.MODE_PRIVATE).edit().putString("root", root.getAbsolutePath()).putBoolean("writable", writable).putString("user", user).putString("pass", pass).putInt("webPort", webPort).putInt("ftpPort", ftpPort).apply();
            call.resolve(JSObject.fromJSONObject(KtFolderShare.get().status()));
        });
    }
    @PluginMethod public void folderShareStop(PluginCall call) { KtFolderShare.get().stop(getContext()); call.resolve(); }
    @PluginMethod public void folderShareStatus(PluginCall call) { run(call, () -> call.resolve(JSObject.fromJSONObject(KtFolderShare.get().status()))); }

    /* ---------- the Files add-on: network storages (see KtRemote) ---------- */
    private static java.util.List<String> strings(JSArray a) { java.util.List<String> l = new java.util.ArrayList<>(); if (a != null) for (int i = 0; i < a.length(); i++) l.add(a.optString(i, "")); return l; }
    @PluginMethod public void remoteConnections(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("list", new JSArray(KtRemote.publicList(getContext()).toString())); call.resolve(r); }); }
    @PluginMethod public void remoteSave(PluginCall call) { run(call, () -> { JSONObject c = new JSONObject(call.getData().toString()); JSONObject saved = KtRemote.save(getContext(), c); JSObject r = new JSObject(); r.put("id", saved.getString("id")); call.resolve(r); }); }
    @PluginMethod public void remoteRemove(PluginCall call) { run(call, () -> { KtRemote.remove(getContext(), call.getString("id", "")); call.resolve(); }); }
    @PluginMethod public void remoteTrust(PluginCall call) { run(call, () -> { KtRemote.trust(getContext(), call.getString("id", ""), call.getString("fingerprint", "")); call.resolve(); }); }
    /** Tries a connection: resolves with the root listing, or rejects with «login», «hostkey:<fp>:<type>», «cert:<fp>:<subject>» or the failure. */
    @PluginMethod public void remoteTest(PluginCall call) { bg.execute(() -> { String id = call.getString("id", ""); try { KtRemote.drop(id); JSObject r = new JSObject(); r.put("entries", new JSArray(KtRemote.toJson(KtRemote.client(getContext(), id).list(call.getString("path", "/"))).toString())); call.resolve(r); } catch (Throwable e) { KtRemote.drop(id); call.reject(KtRemote.reason(e)); } }); }
    @PluginMethod public void remoteList(PluginCall call) { bg.execute(() -> { final String id = call.getString("id", ""), path = call.getString("path", "/"); try { JSObject r = new JSObject(); r.put("entries", new JSArray(KtRemote.toJson(KtRemote.with(getContext(), id, (c) -> c.list(path))).toString())); call.resolve(r); } catch (Throwable e) { call.reject(KtRemote.reason(e)); } }); }
    @PluginMethod public void remoteMkdir(PluginCall call) { bg.execute(() -> { final String id = call.getString("id", ""), path = call.getString("path", "/"); try { KtRemote.with(getContext(), id, (c) -> { c.mkdir(path); return null; }); call.resolve(); } catch (Throwable e) { call.reject(KtRemote.reason(e)); } }); }
    @PluginMethod public void remoteDelete(PluginCall call) { bg.execute(() -> { final String id = call.getString("id", ""); final java.util.List<String> paths = strings(call.getArray("paths")); final java.util.List<String> dirs = strings(call.getArray("dirs")); try { KtRemote.with(getContext(), id, (c) -> { for (String p : paths) c.delete(p, dirs.contains(p)); return null; }); call.resolve(); } catch (Throwable e) { call.reject(KtRemote.reason(e)); } }); }
    @PluginMethod public void remoteRename(PluginCall call) { bg.execute(() -> { final String id = call.getString("id", ""), from = call.getString("path", ""), to = call.getString("to", ""); try { KtRemote.with(getContext(), id, (c) -> { c.rename(from, to); return null; }); call.resolve(); } catch (Throwable e) { call.reject(KtRemote.reason(e)); } }); }
    /** A remote file into the app's cache; its local path (a «files» job with `jobId` reports the progress). */
    @PluginMethod public void remoteFetch(PluginCall call) { bg.execute(() -> { final String id = call.getString("id", ""), path = call.getString("path", ""), job = call.getString("jobId", "rf"); final java.util.concurrent.atomic.AtomicBoolean stop = new java.util.concurrent.atomic.AtomicBoolean(); KtRemote.JOBS.put(job, stop); try { File f = KtRemote.fetch(getContext(), id, path, stop, (ev) -> { try { notifyListeners("files", JSObject.fromJSONObject(ev), true); } catch (Exception ignored) {} }, job); JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); r.put("size", f.length()); call.resolve(r); } catch (Throwable e) { call.reject(KtRemote.reason(e)); } finally { KtRemote.JOBS.remove(job); } }); }
    /** down: remote `paths` into the local folder `dest`; up: local `paths` into the remote folder `dest`. Progress and the end on «files» with `id`. */
    @PluginMethod public void remoteJob(PluginCall call) {
        final String id = call.getString("id", "rj" + System.currentTimeMillis()), op = call.getString("op", "down"), conn = call.getString("conn", ""), dest = call.getString("dest", "/"); final java.util.List<String> paths = strings(call.getArray("paths")); final boolean del = Boolean.TRUE.equals(call.getBoolean("deleteAfter", false));
        fileWork(id, op.equals("up") ? "upload" : "download", () -> KtRemote.cancel(id), KtPlugin::filesEvent, (ev) -> KtRemote.transfer(getContext(), id, op, conn, paths, dest, del, ev::on));
        JSObject r = new JSObject(); r.put("id", id); call.resolve(r);
    }
    @PluginMethod public void remoteCancel(PluginCall call) { KtRemote.cancel(call.getString("id", "")); call.resolve(); }
    private final java.util.concurrent.atomic.AtomicBoolean scanStop = new java.util.concurrent.atomic.AtomicBoolean();
    /** OAuth for a cloud connection: the sign-in page opened in the app's own WebView, the code swapped for tokens, kept with the connection. */
    private String oauthVerifier; private String oauthConn;
    @PluginMethod public void remoteSignIn(PluginCall call) {
        final String id = call.getString("id", "");
        try { JSONObject c = KtRemote.get(getContext(), id); String[] b = KtCloud.beginAuth(c); oauthVerifier = b[1]; oauthConn = id; Intent i = new Intent(getContext(), KtAuthActivity.class); i.putExtra(KtAuthActivity.EXTRA_URL, b[0]); i.putExtra(KtAuthActivity.EXTRA_MARKER, "8976/oauth"); i.putExtra(KtAuthActivity.EXTRA_TITLE, c.optString("name", "")); startActivityForResult(call, i, "oauthDone"); }
        catch (Exception e) { call.reject(KtRemote.reason(e)); }
    }
    @ActivityCallback private void oauthDone(PluginCall call, ActivityResult result) {
        if (call == null) return; Intent data = result.getData(); String url = data == null ? null : data.getStringExtra(KtAuthActivity.RESULT_URL); if (url == null) { call.reject("cancelled"); return; }
        final String v = oauthVerifier, id = oauthConn; oauthVerifier = null;
        bg.execute(() -> { try { JSONObject c = KtRemote.get(getContext(), id); KtCloud.finishAuth(c, url, v); KtRemote.save(getContext(), c); KtRemote.drop(id); call.resolve(); } catch (Exception e) { call.reject(KtRemote.reason(e)); } });
    }
    /** Nextcloud Login Flow v2: the server's sign-in page in the WebView; polled until it hands over an app password. */
    @PluginMethod public void remoteNextcloud(PluginCall call) {
        final String id = call.getString("id", "");
        bg.execute(() -> {
            try {
                JSONObject c = KtRemote.get(getContext(), id); final JSONObject begin = KtCloud.nextcloudBegin(c.getString("host"));
                Intent i = new Intent(getContext(), KtAuthActivity.class); i.putExtra(KtAuthActivity.EXTRA_URL, begin.getString("login")); i.putExtra(KtAuthActivity.EXTRA_MARKER, "\u0000never"); i.putExtra(KtAuthActivity.EXTRA_TITLE, c.optString("name", "Nextcloud"));
                nextcloudBegin = begin; nextcloudConn = id; getActivity().runOnUiThread(() -> startActivityForResult(call, i, "nextcloudDone"));
                // (Polled in the background while the page is up: when the server answers, the activity is closed by the result.)
                new Thread(() -> { try { for (int k = 0; k < 600 && nextcloudBegin == begin; k++) { Thread.sleep(2000); JSONObject got = KtCloud.nextcloudPoll(begin); if (got != null) { JSONObject cc = KtRemote.get(getContext(), id); cc.put("host", got.getString("server")); cc.put("user", got.getString("loginName")); cc.put("pass", got.getString("appPassword")); cc.put("kind", "nextcloud"); KtRemote.save(getContext(), cc); KtRemote.drop(id); nextcloudBegin = null; getActivity().runOnUiThread(() -> { android.app.Activity a = nextcloudActivity; if (a != null) a.finish(); }); call.resolve(); return; } } } catch (Exception e) { call.reject(KtRemote.reason(e)); } }, "kt-nc-poll").start();
            } catch (Exception e) { call.reject(KtRemote.reason(e)); }
        });
    }
    private JSONObject nextcloudBegin; private String nextcloudConn; static android.app.Activity nextcloudActivity;
    @ActivityCallback private void nextcloudDone(PluginCall call, ActivityResult result) { if (nextcloudBegin != null) { nextcloudBegin = null; if (call != null) call.reject("cancelled"); } }
    @PluginMethod public void remoteScan(PluginCall call) { scanStop.set(false); new Thread(() -> { try { JSObject r = new JSObject(); r.put("hosts", new JSArray(KtRemote.scan(getContext(), scanStop).toString())); r.put("mine", KtRemote.localIp()); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } }, "kt-remote-scan").start(); }
    @PluginMethod public void remoteScanStop(PluginCall call) { scanStop.set(true); call.resolve(); }

    /* ---------- the Files add-on: folders of the device (see KtFiles) ---------- */
    @PluginMethod public void filesList(PluginCall call) { final File d = fileOf(call.getString("path", "")); final boolean counts = Boolean.TRUE.equals(call.getBoolean("counts", false)), hidden = Boolean.TRUE.equals(call.getBoolean("hidden", false)); final int skip = Math.max(0, call.getInt("skip", 0)); bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFiles.list(d, counts, hidden, skip))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesCounts(PluginCall call) { final JSArray ps = call.getArray("paths", new JSArray()); final boolean hidden = Boolean.TRUE.equals(call.getBoolean("hidden", false)); bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFiles.counts(ps, hidden))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesRoots(PluginCall call) { bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFiles.roots(getContext(), engine().defaultDir()))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    private final java.util.Map<String, java.util.concurrent.atomic.AtomicBoolean> statRuns = new java.util.concurrent.ConcurrentHashMap<>();
    @PluginMethod public void filesStat(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String id = call.getString("id", ""); final java.util.concurrent.atomic.AtomicBoolean c = new java.util.concurrent.atomic.AtomicBoolean(); if (!id.isEmpty()) { java.util.concurrent.atomic.AtomicBoolean old = statRuns.put(id, c); if (old != null) old.set(true); } final boolean shallow = Boolean.TRUE.equals(call.getBoolean("shallow", false)); bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFiles.stat(f, shallow ? null : c, shallow))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } finally { statRuns.remove(id, c); } }); }
    /* ---------- installed apps as folders ---------- */
    /* ---------- a dub from a subtitle (the phone's voice), muxed into the video ---------- */
    private final java.util.Map<String, java.util.concurrent.atomic.AtomicBoolean> dubs = new java.util.concurrent.ConcurrentHashMap<>();
    @PluginMethod public void dubMake(PluginCall call) {
        final String id = call.getString("id", "dub"); final String lang = call.getString("lang", "en"); final String videoPath = call.getString("video", ""); final String outPath = call.getString("out", ""); final org.json.JSONArray cues;
        try { cues = new org.json.JSONArray(call.getString("cues", "[]")); } catch (Exception e) { call.reject("cues"); return; }
        final java.util.concurrent.atomic.AtomicBoolean cancel = new java.util.concurrent.atomic.AtomicBoolean(false); dubs.put(id, cancel);
        bg.execute(() -> {
            try {
                File work = new File(getContext().getCacheDir(), "kt-dub/" + id); KtDub.Progress pr = (done, total, phase) -> { JSObject ev = new JSObject(); ev.put("id", id); ev.put("done", done); ev.put("total", total); ev.put("phase", phase); notifyListeners("dub", ev); };
                File wav = KtDub.speak(getContext(), cues, lang, work, pr, cancel); File out = new File(outPath);
                pr.on(cues.length(), cues.length(), "mux");
                File result = !videoPath.isEmpty() && new File(videoPath).isFile() ? KtDub.mux(getContext(), new File(videoPath), wav, lang, out) : KtDub.toM4a(getContext(), wav, out);
                wav.delete(); JSObject r = new JSObject(); r.put("path", result.getAbsolutePath()); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
            finally { dubs.remove(id); }
        });
    }
    @PluginMethod public void dubCancel(PluginCall call) { java.util.concurrent.atomic.AtomicBoolean c = dubs.get(call.getString("id", "")); if (c != null) c.set(true); call.resolve(); }
    /** The text in a picture (ML Kit, the script chosen by the language given), for the image viewer's «copy text». */
    @PluginMethod public void ocrFile(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String lang = call.getString("lang", "en"); bg.execute(() -> { try { android.graphics.Bitmap b = android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath()); if (b == null) { call.reject("undecodable"); return; } java.util.List<KtScreenA11y.Block> blocks = KtScreenOcr.read(b, null, lang); b.recycle(); StringBuilder sb = new StringBuilder(); for (KtScreenA11y.Block bl : blocks) { if (sb.length() > 0) sb.append('\n'); sb.append(bl.text); } JSObject r = new JSObject(); r.put("text", sb.toString()); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } }); }
    /** The system bars hidden while the player is up (both, the status bar only, or none), and shown again when it closes. */
    @PluginMethod public void systemBars(PluginCall call) {
        final String mode = call.getString("mode", "show");
        getActivity().runOnUiThread(() -> { try { android.view.Window w = getActivity().getWindow(); androidx.core.view.WindowCompat.setDecorFitsSystemWindows(w, "show".equals(mode)); androidx.core.view.WindowInsetsControllerCompat c = androidx.core.view.WindowCompat.getInsetsController(w, w.getDecorView()); if ("show".equals(mode)) c.show(androidx.core.view.WindowInsetsCompat.Type.systemBars()); else { c.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide("status".equals(mode) ? androidx.core.view.WindowInsetsCompat.Type.statusBars() : androidx.core.view.WindowInsetsCompat.Type.systemBars()); } reading().player(!"show".equals(mode)); } catch (Throwable e) { android.util.Log.w("KtPlugin", "bars: " + e); } call.resolve(); });
    }
    /** The window under the bars while the manga reader is open (KtReadBars); a page loaded anew never closed its reader. */
    private KtReadBars reading;
    private KtReadBars reading() {
        if (reading == null) { reading = new KtReadBars(getActivity(), getBridge().getWebView(), (r) -> notifyListeners("readBars", r)); getBridge().addWebViewListener(new com.getcapacitor.WebViewListener() { @Override public void onPageStarted(android.webkit.WebView v) { reading.end(); } }); }
        return reading;
    }
    /** {on, show}: from the reader's opening to its closing; answers with the bars' heights, told again as the event «readBars». */
    @PluginMethod public void readBars(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false)), show = !Boolean.FALSE.equals(call.getBoolean("show", true));
        getActivity().runOnUiThread(() -> { JSObject r = null; try { if (on) { reading().hold(show, false); r = reading.sizes(); } else if (reading != null) reading.end(); } catch (Throwable e) { android.util.Log.w("KtPlugin", "reading bars: " + e); } call.resolve(r == null ? new JSObject() : r); });
    }
    /** The system's bars in the page's own ground, their icons dark on a light one (else the theme's grey and black stay over every page). */
    @PluginMethod public void barColors(PluginCall call) {
        final String to = call.getString("color", "");
        getActivity().runOnUiThread(() -> { try { int c = android.graphics.Color.parseColor(to) | 0xFF000000; android.view.Window w = getActivity().getWindow(); boolean light = androidx.core.graphics.ColorUtils.calculateLuminance(c) > 0.4; if (reading != null && reading.on()) { reading.later(c, light); w.getDecorView().setBackgroundColor(c); call.resolve(); return; } w.setStatusBarColor(c); w.setNavigationBarColor(c); androidx.core.view.WindowInsetsControllerCompat k = androidx.core.view.WindowCompat.getInsetsController(w, w.getDecorView()); k.setAppearanceLightStatusBars(light); k.setAppearanceLightNavigationBars(light); w.getDecorView().setBackgroundColor(c); } catch (Throwable e) { android.util.Log.w("KtPlugin", "bar colours: " + e); } call.resolve(); });
    }
    @PluginMethod public void dedupeStats(PluginCall call) { run(call, () -> call.resolve(JSObject.fromJSONObject(KtDedupe.stats(getContext())))); }
    @PluginMethod public void appsList(PluginCall call) { final boolean system = Boolean.TRUE.equals(call.getBoolean("system", false)); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("apps", new JSArray(KtApps.list(getContext(), system).toString())); /* (JSArray.from takes a Java array only: given a JSONArray it gave null, and the list came empty) */ call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void appsIcon(PluginCall call) { final String pkg = call.getString("pkg", ""); bg.execute(() -> { JSObject r = new JSObject(); r.put("url", KtApps.icon(getContext(), pkg)); call.resolve(r); }); }
    @PluginMethod public void appsDetail(PluginCall call) { final String pkg = call.getString("pkg", ""); bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtApps.detail(getContext(), pkg))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void appsBackup(PluginCall call) { final String pkg = call.getString("pkg", ""); final File dest = fileOf(call.getString("dest", "")); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("path", KtApps.backup(getContext(), pkg, dest).getAbsolutePath()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void appsAct(PluginCall call) { final String pkg = call.getString("pkg", ""); final String what = call.getString("what", ""); try { if ("launch".equals(what)) KtApps.launch(getContext(), pkg); else if ("info".equals(what)) KtApps.info(getContext(), pkg); else if ("uninstall".equals(what)) KtApps.uninstall(getContext(), pkg); else { call.reject("what"); return; } call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }
    @PluginMethod public void filesDecode(PluginCall call) { final File f = fileOf(call.getString("path", "")); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("path", KtFiles.decode(getContext(), f).getAbsolutePath()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    /** A small picture of a file: { url } (a data: address), or with `file` { path } — a file of the cache, for the page to show by its address. */
    @PluginMethod public void filesThumb(PluginCall call) { final File f = fileOf(call.getString("path", "")); final int px = call.getInt("px", 160); final boolean file = Boolean.TRUE.equals(call.getBoolean("file", false)); bg.execute(() -> { JSObject r = new JSObject(); if (file) { File t = KtFiles.thumbPicture(getContext(), f, px); r.put("path", t == null ? null : t.getAbsolutePath()); } else r.put("url", KtFiles.thumb(getContext(), f, px)); call.resolve(r); }); }
    @PluginMethod public void filesMkdir(PluginCall call) { bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFiles.mkdir(fileOf(call.getString("path", ""))))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesRename(PluginCall call) { bg.execute(() -> { try { File f = fileOf(call.getString("path", "")); JSONObject t = KtFiles.rename(f, call.getString("name", "")); KtFileScan.told(getContext(), java.util.Collections.singletonList(f), java.util.Collections.singletonList(new File(t.optString("path")))); call.resolve(JSObject.fromJSONObject(t)); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    private final java.util.Map<String, java.util.concurrent.atomic.AtomicBoolean> searches = new java.util.concurrent.ConcurrentHashMap<>();
    /** The phone's file index (KtFileIndex): `what` = open, set { on }, or a question of the library's with its `args` (JSON text); the answer is one text the page reads itself (thousands of rows). */
    @PluginMethod public void filesIndex(PluginCall call) {
        final String what = call.getString("what", "status"), args = call.getString("args", "{}"); final boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        bg.execute(() -> { try { JSObject r = new JSObject(); if ("set".equals(what)) KtFileScan.indexSwitch(getContext(), on); r.put("text", "open".equals(what) || "set".equals(what) ? KtFileScan.indexOpen(getContext()) : KtFileIndex.ask(what, args)); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } });
    }
    /** Files and folders by name below `path` (from the index when it can say, else the folders walked: KtFileWalk). With an `id`, a new search stops the one of that id before it, as filesSearchStop does. */
    @PluginMethod public void filesSearch(PluginCall call) {
        final File d = fileOf(call.getString("path", "")); final String q = call.getString("q", ""), id = call.getString("id", ""); final boolean hidden = Boolean.TRUE.equals(call.getBoolean("hidden", false)); final int limit = Math.max(1, Math.min(5000, call.getInt("limit", 400)));
        final java.util.concurrent.atomic.AtomicBoolean stop = new java.util.concurrent.atomic.AtomicBoolean(); if (!id.isEmpty()) { java.util.concurrent.atomic.AtomicBoolean old = searches.put(id, stop); if (old != null) old.set(true); }
        bg.execute(() -> { try { JSObject r = new JSObject(); JSONArray got = KtFileIndex.search(d, q, hidden, limit); r.put("entries", new JSArray((got != null ? got : KtFileWalk.search(d, q, hidden, limit, stop)).toString())); if (stop.get()) r.put("stopped", true); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } finally { if (!id.isEmpty()) searches.remove(id, stop); } });
    }
    @PluginMethod public void filesSearchStop(PluginCall call) { java.util.concurrent.atomic.AtomicBoolean s = searches.remove(call.getString("id", "")); if (s != null) s.set(true); call.resolve(); }
    @PluginMethod public void filesHead(PluginCall call) { final File f = fileOf(call.getString("path", "")); final int max = call.getInt("max", 200000); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("text", KtFiles.head(f, max)); r.put("size", f.length()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    /** A job — copy, move or delete `paths` (into `dest`) — run in the background; its progress, its questions (a name taken) and its end come as «files» events with its id. */
    @PluginMethod public void filesJob(PluginCall call) {
        final String id = call.getString("id", String.valueOf(System.currentTimeMillis())); final String op = call.getString("op", "copy"); final String conflict = call.getString("conflict", "ask");
        final java.util.List<File> paths = new java.util.ArrayList<>(); JSArray a = call.getArray("paths"); if (a != null) for (int i = 0; i < a.length(); i++) paths.add(fileOf(a.optString(i, "")));
        final File dest = call.getString("dest", null) == null ? null : fileOf(call.getString("dest", ""));
        fileWork(id, op, () -> KtFiles.cancel(id), (ev) -> { if (!"progress".equals(ev.optString("status")) && !"conflict".equals(ev.optString("status"))) KtFileScan.after(getContext(), op, paths, ev); filesEvent(ev); }, (ev) -> KtFiles.run(id, op, paths, dest, conflict, ev::on));
        JSObject r = new JSObject(); r.put("id", id); call.resolve(r);
    }
    @PluginMethod public void filesCollection(PluginCall call) { final String kind = call.getString("kind", "recent"); final int limit = call.getInt("limit", 500); bg.execute(() -> { try { JSObject r = new JSObject(); r.put("entries", new JSArray(KtFiles.collection(getContext(), kind, limit).toString())); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesTrash(PluginCall call) { final java.util.List<File> paths = new java.util.ArrayList<>(); JSArray a = call.getArray("paths"); if (a != null) for (int i = 0; i < a.length(); i++) paths.add(fileOf(a.optString(i, ""))); bg.execute(() -> { try { JSONObject t = KtFiles.trash(getContext(), paths, null); KtFileIndex.binned(paths, KtFiles.TRASH); KtFileScan.told(getContext(), paths, new java.util.ArrayList<>()); call.resolve(JSObject.fromJSONObject(t)); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesTrashList(PluginCall call) { bg.execute(() -> { try { JSObject r = new JSObject(); r.put("items", new JSArray(KtFiles.trashList(getContext()).toString())); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesTrashRestore(PluginCall call) { final File slot = fileOf(call.getString("slot", "")); bg.execute(() -> { try { JSONObject t = KtFiles.trashRestore(slot); KtFileIndex.changed(slot); KtFileScan.told(getContext(), new java.util.ArrayList<>(), java.util.Collections.singletonList(new File(t.optString("path")))); call.resolve(JSObject.fromJSONObject(t)); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesTrashEmpty(PluginCall call) { final java.util.List<File> slots = call.getArray("slots") == null ? null : new java.util.ArrayList<>(); JSArray a = call.getArray("slots"); if (a != null) for (int i = 0; i < a.length(); i++) slots.add(fileOf(a.optString(i, ""))); final long older = call.getInt("olderThanDays", 0) * 86400000L; bg.execute(() -> { try { JSObject r = new JSObject(); r.put("n", KtFiles.trashEmpty(getContext(), slots, older)); KtFileIndex.binned(new java.util.ArrayList<>(), KtFiles.TRASH); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesMeta(PluginCall call) { final File f = fileOf(call.getString("path", "")); bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFiles.meta(getContext(), f))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesWrite(PluginCall call) { final File f = fileOf(call.getString("path", "")); final String text = call.getString("text", ""); bg.execute(() -> { try { KtFiles.write(f, text); KtFileIndex.changed(f); JSObject r = new JSObject(); r.put("size", f.length()); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    /** A picture set as the wallpaper (the system's chooser when it has one: home, lock or both). */
    @PluginMethod public void filesWallpaper(PluginCall call) {
        try { File f = fileOf(call.getString("path", "")); Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f); Intent i = android.app.WallpaperManager.getInstance(getContext()).getCropAndSetWallpaperIntent(u); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION); getContext().startActivity(i); call.resolve(); }
        catch (Exception e) { try { File f = fileOf(call.getString("path", "")); android.app.WallpaperManager.getInstance(getContext()).setStream(new java.io.FileInputStream(f)); call.resolve(); } catch (Exception e2) { call.reject(String.valueOf(e2.getMessage())); } }
    }
    /** The run under way (one at a time: a new one stops the one before it, and a Cancel stops the one it was meant for). */
    private volatile java.util.concurrent.atomic.AtomicBoolean analyzeStop = new java.util.concurrent.atomic.AtomicBoolean();
    private interface Analysis { JSONObject of(File root, java.util.concurrent.atomic.AtomicBoolean stop, KtFileJobs.Events ev) throws Exception; }
    private void analysis(PluginCall call, String kind, Analysis what) {
        final String wid = kind + "-" + System.nanoTime();
        final File root = fileOf(call.getString("path", "")); final java.util.concurrent.atomic.AtomicBoolean stop = new java.util.concurrent.atomic.AtomicBoolean(); analyzeStop.set(true); analyzeStop = stop;
        KtFileWork.begin(wid, kind, () -> stop.set(true));
        new Thread(() -> { try { call.resolve(JSObject.fromJSONObject(what.of(root, stop, (ev) -> { KtFileWork.paced(wid, ev); filesEvent(ev); }))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } finally { KtFileWork.end(wid, "done", 0, 0); } }, "kt-analyze").start();
    }
    /** What takes the room below `path` (KtFileWalk.analyze); the doubles are asked for apart: they read the files. */
    @PluginMethod public void filesAnalyze(PluginCall call) { analysis(call, "analyze", KtFileWalk::analyze); }
    @PluginMethod public void filesDuplicates(PluginCall call) { analysis(call, "duplicates", KtFileWalk::duplicates); }
    @PluginMethod public void filesAnalyzeStop(PluginCall call) { analyzeStop.set(true); call.resolve(); }
    @PluginMethod public void filesCancel(PluginCall call) { KtFiles.cancel(call.getString("id", "")); call.resolve(); }
    @PluginMethod public void filesAnswer(PluginCall call) { KtFiles.answer(call.getString("id", ""), call.getString("answer", "skip")); call.resolve(); }
    // (Stage M5: the Rust engine's journals — the list, a job cut short resumed or rolled back, a finished one undone.)
    @PluginMethod public void filesJournals(PluginCall call) { bg.execute(() -> { try { JSObject r = new JSObject(); r.put("items", new JSArray(KtFileExec.journals().toString())); call.resolve(r); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesJournalResume(PluginCall call) { final String jid = call.getString("journal", ""); final String id = call.getString("id", "resume-" + System.currentTimeMillis()); fileWork(id, "copy", () -> KtFiles.cancel(id), (ev) -> { if (!"progress".equals(ev.optString("status")) && !"conflict".equals(ev.optString("status"))) KtFileScan.after(getContext(), "copy", new java.util.ArrayList<>(), ev); filesEvent(ev); }, (ev) -> KtFileExec.resume(jid, id, ev)); JSObject r = new JSObject(); r.put("id", id); call.resolve(r); }
    @PluginMethod public void filesJournalRollback(PluginCall call) { final String jid = call.getString("journal", ""); final boolean undo = Boolean.TRUE.equals(call.getBoolean("undo", false)); bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtFileExec.rollback(jid, undo))); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); } }); }
    @PluginMethod public void filesJournalDismiss(PluginCall call) { final String jid = call.getString("journal", ""); bg.execute(() -> { JSObject r = new JSObject(); r.put("ok", KtFileExec.dismiss(jid)); call.resolve(r); }); }
    /** Whether the app may read the whole storage (All files access), and the system's page to grant it. */
    @PluginMethod public void filesAccess(PluginCall call) {
        boolean all = Build.VERSION.SDK_INT >= 30 ? android.os.Environment.isExternalStorageManager() : getContext().checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        if (!all && Boolean.TRUE.equals(call.getBoolean("ask", false))) {
            try { if (Build.VERSION.SDK_INT >= 30) { Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getContext().getPackageName())); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i); } else if (getActivity() != null) getActivity().requestPermissions(new String[] { android.Manifest.permission.READ_EXTERNAL_STORAGE, android.Manifest.permission.WRITE_EXTERNAL_STORAGE }, 4712); } catch (Exception ignored) {}
        }
        JSObject r = new JSObject(); r.put("all", all); call.resolve(r);
    }
    /* ---------- the Files page as another app's file picker (KtPickActivity carries the answer back) ---------- */
    /** What the other app asked for (JSON: action, multiple, mimes, caller), or none. */
    @PluginMethod public void pickRequest(PluginCall call) { JSObject r = new JSObject(); String q = KtPickActivity.current != null ? KtPickActivity.request : null; r.put("request", q); call.resolve(r); }
    /** The files chosen (`paths`), or none (`cancel`): handed to the other app, and this app steps back so it is in front again. */
    @PluginMethod public void pickDone(PluginCall call) {
        final java.util.List<File> files = new java.util.ArrayList<>(); JSArray a = call.getArray("paths");
        final java.util.List<String> asked = new java.util.ArrayList<>();
        if (a != null) for (int i = 0; i < a.length(); i++) { String p = a.optString(i, ""); if (!p.isEmpty()) { files.add(fileOf(p)); asked.add(p); } }
        final KtPickActivity pick = KtPickActivity.current; final android.app.Activity me = getActivity();
        if (pick == null || pick.isFinishing()) { call.reject("no request"); return; }
        final String forId = call.getString("id", ""); if (forId != null && !forId.isEmpty() && !forId.equals(pick.id)) { call.resolve(); return; }
        // (A chosen file that is no longer there — moved or deleted since the list was read —: said so, by name, nothing handed.)
        { JSArray gone = new JSArray(); for (int i = 0; i < files.size(); i++) if (!files.get(i).isFile()) gone.put(asked.get(i));
          if (gone.length() > 0) { JSObject r = new JSObject(); r.put("refused", gone); r.put("why", "gone"); call.resolve(r); return; } }
        pick.runOnUiThread(() -> {
            java.util.List<Integer> refused = null;
            try { refused = pick.answer(files.isEmpty() ? null : files); } catch (Throwable ignored) {}
            // (A chosen file no link can be given to: nothing handed back, the page says which — the asking app never
            // gets fewer files than were shown as chosen.)
            if (refused != null && !refused.isEmpty()) {
                JSArray ra = new JSArray(); for (Integer i : refused) ra.put(asked.get(i));
                JSObject r = new JSObject(); r.put("refused", ra); r.put("why", "nolink"); call.resolve(r); return;
            }
            try { if (me != null) me.moveTaskToBack(true); } catch (Throwable ignored) {}
            call.resolve();
        });
    }
    /* ---------- how Tools appears in other apps' file pickers: its own browser (the documents provider off) or storage places (on) ---------- */
    private android.content.ComponentName pickerProvider() { return new android.content.ComponentName(getContext(), KtDocumentsProvider.class); }
    /** First run after the update to 0.22.1: «its own browser» (the provider off) applied once for everyone (a new key, so
     *  it runs once more after 0.22.0's pass); a choice made after that is kept. */
    private void applyPickerDefault() {
        try {
            android.content.SharedPreferences sp = getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE);
            // (Other apps holding links or folder access on the provider: switched all the same, and the setting's sheet says,
            // once, what stopped and how to bring it back.)
            int grants = grantsOnOurs();
            int choice = KtPickLogic.firstRunChoice(sp.getBoolean("pickerDefault0221", false), grants);
            if (choice == KtPickLogic.KEEP) return;
            if (choice == KtPickLogic.OWN_BROWSER) getContext().getPackageManager().setComponentEnabledSetting(pickerProvider(), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            sp.edit().putBoolean("pickerDefault0221", true).putBoolean("pickerDefault", true).remove("pickerKept").putInt("pickerCut", KtPickLogic.switchedNote(choice, grants)).apply();
        } catch (Throwable ignored) {}
    }
    /** How many links or folder accesses other apps hold, persisted, on the provider (Android keeps the list). */
    private int grantsOnOurs() {
        int n = 0;
        try { for (android.content.UriPermission u : getContext().getContentResolver().getOutgoingPersistedUriPermissions()) if (u != null && u.getUri() != null && KtDocumentsProvider.AUTHORITY.equals(u.getUri().getAuthority())) n++; } catch (Throwable ignored) {}
        return n;
    }
    /** The provider's state: `on` given: set first (true: storage places, false: Tools' own browser). Answers `on`, the state really in force. */
    @PluginMethod public void pickerStorage(PluginCall call) {
        PackageManager pm = getContext().getPackageManager(); Boolean want = call.getBoolean("on", null);
        try {
            if (want != null) {
                pm.setComponentEnabledSetting(pickerProvider(), want ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
                getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).edit().putBoolean("pickerDefault", true).putBoolean("pickerDefault0221", true).remove("pickerKept").putInt("pickerCut", 0).apply();
            }
            JSObject r = new JSObject(); r.put("on", pm.getComponentEnabledSetting(pickerProvider()) != PackageManager.COMPONENT_ENABLED_STATE_DISABLED);
            int grants = grantsOnOurs(); r.put("others", grants); r.put("ask", KtPickLogic.askBeforeOwnBrowser(grants));
            r.put("cut", getContext().getSharedPreferences("kt", android.content.Context.MODE_PRIVATE).getInt("pickerCut", 0)); call.resolve(r);
        } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /* ---------- others' «Open with» / «Share» (KtOpenActivity holds the request and its grant; openwith.json) ---------- */
    /** What came: {id, kind, action, caller, writable, mime, items:[{uri, name, size, mime, path?, dir, readable}]}, or none. */
    @PluginMethod public void openRequest(PluginCall call) {
        final KtOpenActivity a = KtOpenActivity.current; final String q = a != null ? KtOpenActivity.request : null;
        if (q == null) { JSObject r = new JSObject(); r.put("request", null); call.resolve(r); return; }
        bg.execute(() -> {
            try {
                JSONObject o = new JSONObject(q); JSONArray items = new JSONArray(); java.util.List<Uri> us; synchronized (a.uris) { us = new java.util.ArrayList<>(a.uris); }
                for (Uri u : us) items.put(openItem(u));
                o.put("items", items); JSObject r = new JSObject(); r.put("request", o.toString()); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    private JSONObject openItem(Uri u) throws org.json.JSONException {
        JSONObject o = new JSONObject(); o.put("uri", u.toString()); File real = realPath(u);
        if (real != null) { o.put("path", real.getAbsolutePath()); o.put("name", real.getName()); o.put("dir", real.isDirectory()); o.put("size", real.isFile() ? real.length() : 0); o.put("readable", real.canRead()); return o; }
        java.util.Map<String, Object> m = KtFiles.nameAndSize(getContext(), u); String mime = m.get("mime") == null ? "" : String.valueOf(m.get("mime"));
        boolean dir = "vnd.android.document/directory".equals(mime) || "resource/folder".equals(mime) || "inode/directory".equals(mime);
        o.put("name", String.valueOf(m.get("name"))); o.put("size", (Long) m.get("size")); o.put("mime", mime); o.put("dir", dir);
        boolean readable = dir; if (!dir) { try (java.io.InputStream in = getContext().getContentResolver().openInputStream(u)) { readable = in != null; } catch (Throwable ignored) {} }
        o.put("readable", readable); return o;
    }
    /** A file or a folder behind a link, when it lives on the phone's storage and the app may read it where it is:
     *  file://, the system's storage documents (a document, a tree, a root), Downloads' «raw:» ids, the app's own
     *  documents provider. Null otherwise (the page then reads the link through its provider). */
    static File realPath(Uri u) {
        try {
            if ("file".equals(u.getScheme())) { File f = new File(u.getPath()); return f.exists() && f.canRead() ? f : null; }
            if (!"content".equals(u.getScheme()) || u.getAuthority() == null) return null;
            java.util.List<String> seg = u.getPathSegments(); String id = null;
            if (seg.size() >= 4 && "tree".equals(seg.get(0)) && "document".equals(seg.get(2))) id = seg.get(3);
            else if (seg.size() >= 2 && ("tree".equals(seg.get(0)) || "document".equals(seg.get(0)) || "root".equals(seg.get(0)))) id = seg.get(1);
            if (id == null) return null; String auth = u.getAuthority(); File f = null;
            if ("com.android.externalstorage.documents".equals(auth)) { int c = id.indexOf(':'); String vol = c > 0 ? id.substring(0, c) : id; String rel = c >= 0 ? id.substring(c + 1) : ""; f = "primary".equalsIgnoreCase(vol) ? new File(android.os.Environment.getExternalStorageDirectory(), rel) : new File("/storage/" + vol, rel); }
            else if ("com.android.providers.downloads.documents".equals(auth)) { if (id.startsWith("raw:")) f = new File(id.substring(4)); else if ("downloads".equals(id)) f = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS); }
            else if (KtDocumentsProvider.AUTHORITY.equals(auth) && id.startsWith("/")) f = new File(id);
            return f != null && f.exists() && f.canRead() ? f : null;
        } catch (Throwable e) { return null; }
    }
    private final java.util.Map<String, AtomicBoolean> openFetches = new java.util.concurrent.ConcurrentHashMap<>();
    /** A link that is not a file here, copied into the app's cache (only when the page needs a file: an archive to
     *  open, a file to share) or into a folder chosen (`dir`, «Copy to…»); progress as «openProgress» {jobId, done, total}; cancelled by openFetchCancel. */
    @PluginMethod public void openFetch(PluginCall call) {
        final Uri u = Uri.parse(call.getString("uri", "")); final String job = call.getString("jobId", "of"); final AtomicBoolean stop = new AtomicBoolean(false); openFetches.put(job, stop);
        bg.execute(() -> {
            File out = null;
            try {
                java.util.Map<String, Object> m = KtFiles.nameAndSize(getContext(), u); String name = String.valueOf(m.get("name")).replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_"); long total = (Long) m.get("size");
                // (Into a folder chosen — «Copy to…» —, under a free name there; else the app's cache, one folder a job.)
                String into = call.getString("dir", null); if (name.isEmpty()) name = "file";
                File dir = into != null && !into.isEmpty() ? fileOf(into) : new File(new File(getContext().getCacheDir(), "kt-open"), job); dir.mkdirs(); out = new File(dir, name);
                if (into != null) { int dot = name.lastIndexOf('.'); String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : ""; for (int k = 2; out.exists(); k++) out = new File(dir, stem + " (" + k + ")" + ext); }
                long done = 0, last = 0;
                try (java.io.InputStream in = getContext().getContentResolver().openInputStream(u); java.io.OutputStream os = new java.io.FileOutputStream(out)) {
                    if (in == null) throw new java.io.IOException("unreadable");
                    byte[] b = new byte[1 << 16]; int n;
                    while ((n = in.read(b)) > 0) { if (stop.get()) throw new java.io.IOException("cancelled"); os.write(b, 0, n); done += n; long now = System.currentTimeMillis(); if (now - last > 250) { last = now; JSObject ev = new JSObject(); ev.put("jobId", job); ev.put("done", done); ev.put("total", total); notifyListeners("openProgress", ev); } }
                }
                JSObject r = new JSObject(); r.put("path", out.getAbsolutePath()); r.put("size", out.length()); call.resolve(r);
            } catch (Exception e) { if (out != null) out.delete(); call.reject(String.valueOf(e.getMessage())); }
            finally { openFetches.remove(job); }
        });
    }
    @PluginMethod public void openFetchCancel(PluginCall call) { AtomicBoolean c = openFetches.get(call.getString("jobId", "")); if (c != null) c.set(true); call.resolve(); }
    /** Done with what came: the invisible activity ends; `back`: the app steps aside, so the calling app is in front. */
    @PluginMethod public void openDone(PluginCall call) {
        final KtOpenActivity a = KtOpenActivity.current; final android.app.Activity me = getActivity(); final boolean back = Boolean.TRUE.equals(call.getBoolean("back", false));
        final String forId = call.getString("id", "");
        if (a == null || (forId != null && !forId.isEmpty() && !forId.equals(a.id))) { call.resolve(); return; }
        a.runOnUiThread(() -> { try { a.finish(); } catch (Throwable ignored) {} try { if (back && me != null) me.moveTaskToBack(true); } catch (Throwable ignored) {} call.resolve(); });
    }
    /** A link's bytes (the first `max`), as base64 — the text editor tells the characters' encoding itself. */
    @PluginMethod public void uriRead(PluginCall call) {
        final String s = call.getString("uri", ""), path = call.getString("path", null); final int max = call.getInt("max", 4_000_000), offset = call.getInt("offset", 0);
        bg.execute(() -> {
            try (java.io.InputStream in = path != null ? new java.io.FileInputStream(fileOf(path)) : getContext().getContentResolver().openInputStream(Uri.parse(s))) {
                if (in == null) throw new java.io.IOException("unreadable");
                long left = offset; while (left > 0) { long k = in.skip(left); if (k <= 0) break; left -= k; }   // (a chunk of a big file: from this byte on)
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] b = new byte[1 << 16]; int n; long all = 0;
                while ((n = in.read(b)) > 0) { if (all < max) bo.write(b, 0, (int) Math.min(n, max - all)); all += n; if (all > max) break; }
                long size = path != null ? fileOf(path).length() : all + offset;
                JSObject r = new JSObject(); r.put("b64", android.util.Base64.encodeToString(bo.toByteArray(), android.util.Base64.NO_WRAP)); r.put("size", size); r.put("whole", all <= max); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** Bytes written back: to a file here (a temporary file renamed over it), or to a link the caller let us edit. */
    @PluginMethod public void uriWrite(PluginCall call) {
        final String s = call.getString("uri", ""), path = call.getString("path", null); final byte[] bytes = android.util.Base64.decode(call.getString("b64", ""), android.util.Base64.DEFAULT);
        bg.execute(() -> {
            try {
                if (path != null) KtFileJobs.write(fileOf(path), bytes);
                else writeLink(Uri.parse(s), bytes);
                JSObject r = new JSObject(); r.put("size", bytes.length); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** Another app's document written over. It has no «write beside, then rename»: what it held is read first and put back when the write fails half way. */
    private void writeLink(Uri u, byte[] bytes) throws java.io.IOException {
        byte[] was = null; android.content.ContentResolver cr = getContext().getContentResolver();
        try (java.io.InputStream in = cr.openInputStream(u)) { if (in != null) { java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0 && bo.size() <= 20 << 20) bo.write(b, 0, n); if (bo.size() <= 20 << 20) was = bo.toByteArray(); } } catch (Exception ignored) { /* (a link that can only be written) */ }
        try (java.io.OutputStream os = cr.openOutputStream(u, "wt")) { if (os == null) throw new java.io.IOException("unwritable"); os.write(bytes); os.flush(); }
        catch (java.io.IOException | RuntimeException e) { if (was != null) try (java.io.OutputStream os = cr.openOutputStream(u, "wt")) { if (os != null) os.write(was); } catch (Exception ignored) { /* (told by the first failure) */ } throw e; }
    }
    /** A link the web view can show (a picture handed in that is not a file here): through the app's stream server. */
    @PluginMethod public void contentUrl(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("url", engine().stream().contentUrl(call.getString("uri", ""))); call.resolve(r); }); }
    /** Each «Open with» entry's switch: Android's state for the components named (0 as installed, 1 on, 2 off). */
    @PluginMethod public void openWithStates(PluginCall call) {
        PackageManager pm = getContext().getPackageManager(); String pkg = getContext().getPackageName(); JSObject states = new JSObject(); JSArray names = call.getArray("names", new JSArray());
        for (int i = 0; i < names.length(); i++) { String n = names.optString(i, ""); if (!n.matches("Kt[A-Za-z]+")) continue; try { states.put(n, pm.getComponentEnabledSetting(new android.content.ComponentName(pkg, pkg + "." + n))); } catch (Throwable e) { states.put(n, -1); } }
        JSObject r = new JSObject(); r.put("states", states); call.resolve(r);
    }
    /** One switch turned: `state` «on», «off» or «default» (as installed); the app keeps running. */
    @PluginMethod public void openWithSet(PluginCall call) {
        String n = call.getString("name", ""), st = call.getString("state", "default"); if (!n.matches("Kt[A-Za-z]+")) { call.reject("name"); return; }
        int v = "on".equals(st) ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : "off".equals(st) ? PackageManager.COMPONENT_ENABLED_STATE_DISABLED : PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
        try { String pkg = getContext().getPackageName(); getContext().getPackageManager().setComponentEnabledSetting(new android.content.ComponentName(pkg, pkg + "." + n), v, PackageManager.DONT_KILL_APP); call.resolve(); }
        catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** The apps that open a file of this type (Files' own chooser, «Always open .mkv with…»): label, package,
     *  activity and a small icon, this app left out (the page lists its own viewers first). */
    @PluginMethod public void appsFor(PluginCall call) {
        final String path = call.getString("path", ""), mime = call.getString("mime", "*/*");
        bg.execute(() -> {
            try {
                Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", fileOf(path));
                Intent i = new Intent(Intent.ACTION_VIEW); i.setDataAndType(u, mime); PackageManager pm = getContext().getPackageManager(); JSArray out = new JSArray();
                for (android.content.pm.ResolveInfo ri : pm.queryIntentActivities(i, 0)) {
                    if (ri.activityInfo == null || getContext().getPackageName().equals(ri.activityInfo.packageName)) continue;
                    JSObject o = new JSObject(); o.put("pkg", ri.activityInfo.packageName); o.put("cls", ri.activityInfo.name); o.put("label", String.valueOf(ri.loadLabel(pm)));
                    try { android.graphics.drawable.Drawable d = ri.loadIcon(pm); int px = 96; android.graphics.Bitmap bm = android.graphics.Bitmap.createBitmap(px, px, android.graphics.Bitmap.Config.ARGB_8888); android.graphics.Canvas c = new android.graphics.Canvas(bm); d.setBounds(0, 0, px, px); d.draw(c); java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); bm.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, bo); o.put("icon", "data:image/png;base64," + android.util.Base64.encodeToString(bo.toByteArray(), android.util.Base64.NO_WRAP)); } catch (Throwable ignored) {}
                    out.put(o);
                }
                JSObject r = new JSObject(); r.put("apps", out); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** A file opened in one app named (the chooser's choice): «notInstalled» when that app is gone. */
    @PluginMethod public void openIn(PluginCall call) {
        try {
            File f = fileOf(call.getString("path", "")); Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW); i.setDataAndType(u, call.getString("mime", "*/*")); i.setClassName(call.getString("pkg", ""), call.getString("cls", "")); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (i.resolveActivity(getContext().getPackageManager()) == null) { call.reject("notInstalled"); return; }
            getContext().startActivity(i); call.resolve();
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /* Shared to «Save to device»: what other apps sent (kept until saved or dismissed), and the saving. */
    static final java.util.List<Uri> shared = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
    /** How many saves of the sheet are running: a share arriving meanwhile is added to the list, not instead of it. */
    static volatile int sharedSaving = 0;
    /** The same file shared twice: the same link, or (when both can be read) the same name and size. */
    private static boolean sameShared(KtPlugin p, Uri a, Uri b) {
        if (a.equals(b)) return true;
        if (p == null) return false;
        try { java.util.Map<String, Object> x = KtFiles.nameAndSize(p.getContext(), a); java.util.Map<String, Object> y = KtFiles.nameAndSize(p.getContext(), b); Object sx = x.get("size"); Object sy = y.get("size"); return sx instanceof Long && sy instanceof Long && ((Long) sx) >= 0 && ((Long) sx).equals(sy) && x.get("name") != null && String.valueOf(x.get("name")).equals(String.valueOf(y.get("name"))); } catch (Throwable t) { return false; }
    }
    /** What other apps send: a NEW share replaces the whole list (old leftovers go), a repeat of one replaces it, never adds a second. */
    static void sharedIn(java.util.List<Uri> us) {
        KtPlugin p = self;
        synchronized (shared) {
            java.util.List<Uri> keep = sharedSaving > 0 ? new java.util.ArrayList<>(shared) : new java.util.ArrayList<Uri>();
            for (Uri u : us) { for (java.util.Iterator<Uri> it = keep.iterator(); it.hasNext(); ) if (sameShared(p, it.next(), u)) it.remove(); keep.add(u); }
            shared.clear(); shared.addAll(keep);
        }
        sharedNotify(p);
    }
    private static void sharedNotify(KtPlugin p) { if (p != null) try { JSObject o = new JSObject(); o.put("kind", "shared"); o.put("n", shared.size()); p.notifyListeners("browser", o, true); } catch (Exception ignored) {} }
    @PluginMethod public void sharedPending(PluginCall call) {
        bg.execute(() -> { JSArray a = new JSArray(); synchronized (shared) { for (Uri u : shared) { java.util.Map<String, Object> m = KtFiles.nameAndSize(getContext(), u); JSObject o = new JSObject(); o.put("uri", u.toString()); o.put("name", String.valueOf(m.get("name"))); o.put("size", (Long) m.get("size")); o.put("mime", m.get("mime") == null ? "" : String.valueOf(m.get("mime"))); a.put(o); } } JSObject r = new JSObject(); r.put("items", a); call.resolve(r); });
    }
    @PluginMethod public void sharedSave(PluginCall call) {
        final File dir = fileOf(call.getString("dir", engine().defaultDir().getAbsolutePath())); final boolean clear = !Boolean.FALSE.equals(call.getBoolean("clear", true));
        /* `uris`: save only those (and take only those off the list); without it, everything pending. */
        final JSArray want = call.getArray("uris"); final java.util.Set<String> only = want == null ? null : new java.util.HashSet<String>();
        if (want != null) for (int i = 0; i < want.length(); i++) only.add(want.optString(i, ""));
        sharedSaving++; final String wid = "shared-" + System.nanoTime(); KtFileWork.begin(wid, "copy", null);
        bg.execute(() -> {
          try {
            JSArray saved = new JSArray(); JSArray failed = new JSArray(); java.util.List<Uri> us = new java.util.ArrayList<>(); synchronized (shared) { for (Uri x : shared) if (only == null || only.contains(x.toString())) us.add(x); }
            java.util.List<Uri> done = new java.util.ArrayList<>();
            for (Uri u : us) { try { java.util.Map<String, Object> m = KtFiles.nameAndSize(getContext(), u); File f = KtFiles.saveShared(getContext(), u, dir, String.valueOf(m.get("name"))); saved.put(f.getAbsolutePath()); done.add(u); try { android.media.MediaScannerConnection.scanFile(getContext(), new String[] { f.getAbsolutePath() }, null, null); } catch (Throwable ignored) {} } catch (Exception e) { failed.put(String.valueOf(e.getMessage())); } }
            if (clear) { if (only == null) shared.clear(); else synchronized (shared) { shared.removeAll(done); } }
            JSObject r = new JSObject(); r.put("saved", saved); r.put("failed", failed); r.put("dir", dir.getAbsolutePath()); call.resolve(r);
          } catch (Throwable t) { call.reject(String.valueOf(t.getMessage())); }
          finally { sharedSaving--; KtFileWork.end(wid, "done", 0, 0); }
        });
    }
    /** Some of the pending files dropped from the list (the sheet's remove button). */
    @PluginMethod public void sharedDrop(PluginCall call) {
        JSArray want = call.getArray("uris"); java.util.Set<String> gone = new java.util.HashSet<String>(); if (want != null) for (int i = 0; i < want.length(); i++) gone.add(want.optString(i, ""));
        synchronized (shared) { for (java.util.Iterator<Uri> it = shared.iterator(); it.hasNext(); ) if (gone.contains(it.next().toString())) it.remove(); }
        call.resolve();
    }
    /** Several files to the system's share sheet at once. */
    @PluginMethod public void shareFiles(PluginCall call) {
        try { JSArray a = call.getArray("paths"); java.util.ArrayList<Uri> us = new java.util.ArrayList<>(); if (a != null) for (int i = 0; i < a.length(); i++) { File f = fileOf(a.optString(i, "")); if (f.isFile()) us.add(FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f)); }
            if (us.isEmpty()) { call.reject("nothing"); return; } Intent i = new Intent(Intent.ACTION_SEND_MULTIPLE); i.setType("*/*"); i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, us); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent ch = Intent.createChooser(i, call.getString("title", "")); ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(ch); call.resolve(); }
        catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** A picture put on the clipboard as a picture (a chat pastes it), not as its address. */
    @PluginMethod public void copyImage(PluginCall call) { toClipboard(call, call.getString("title", "")); }
    /** A file on the clipboard, to be pasted where files are taken (a content address read through our provider). */
    @PluginMethod public void copyFile(PluginCall call) { toClipboard(call, null); }
    private void toClipboard(PluginCall call, String name) {
        final File f = fileOf(call.getString("path", "")); final String title = name == null ? f.getName() : name;
        if (!f.isFile()) { call.reject("notFound"); return; }
        getActivity().runOnUiThread(() -> {
            try {
                Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                if (cm == null) { call.reject("no clipboard"); return; }
                cm.setPrimaryClip(android.content.ClipData.newUri(getContext().getContentResolver(), title, u)); call.resolve();
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    @PluginMethod public void sharedClear(PluginCall call) { shared.clear(); call.resolve(); }

    /* ---------- the Files add-on: folders of the device ---------- */
    @PluginMethod public void listDir(PluginCall call) {
        bg.execute(() -> {
            try {
                File d = fileOf(call.getString("path", "")); File[] kids = d.listFiles(); JSArray out = new JSArray();
                if (kids != null) for (File k : kids) { JSObject o = new JSObject(); o.put("name", k.getName()); o.put("path", k.getAbsolutePath()); o.put("dir", k.isDirectory()); o.put("size", k.isFile() ? k.length() : 0); o.put("mtime", k.lastModified()); out.put(o); }
                JSObject r = new JSObject(); r.put("entries", out); r.put("exists", d.isDirectory()); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage()); }
        });
    }
    @PluginMethod public void deletePath(PluginCall call) {
        bg.execute(() -> { try { File f = fileOf(call.getString("path", "")); boolean ok = deleteTree(f); JSObject r = new JSObject(); r.put("ok", ok); call.resolve(r); } catch (Exception e) { call.reject(e.getMessage()); } });
    }
    private static boolean deleteTree(File f) { if (f.isDirectory()) { File[] k = f.listFiles(); if (k != null) for (File c : k) deleteTree(c); } return f.delete(); }
    @PluginMethod public void roots(PluginCall call) { JSArray a = new JSArray(); a.put(engine().defaultDir().getAbsolutePath()); for (File f : getContext().getExternalFilesDirs(null)) if (f != null) a.put(f.getAbsolutePath()); JSObject r = new JSObject(); r.put("roots", a); call.resolve(r); }

    /* ---------- the video library: the phone's videos, from Android's media index ---------- */
    private static String mediaPerm() { return Build.VERSION.SDK_INT >= 33 ? "android.permission.READ_MEDIA_VIDEO" : "android.permission.READ_EXTERNAL_STORAGE"; }
    /** Whether the app may read the phone's videos (all of them, or only those picked — Android 14's choice); asked
     *  when `ask` is set: the system's own dialog, and the call answered with its outcome once it is closed. */
    @PluginMethod public void mediaAccess(PluginCall call) {
        boolean all = getContext().checkSelfPermission(mediaPerm()) == PackageManager.PERMISSION_GRANTED;
        if (!all && Boolean.TRUE.equals(call.getBoolean("ask", false)) && getActivity() != null) {
            String[] aliases = Build.VERSION.SDK_INT >= 34 ? new String[] { "mediaVideo", "mediaPicked" } : Build.VERSION.SDK_INT >= 33 ? new String[] { "mediaVideo" } : new String[] { "mediaStorage" };
            requestPermissionForAliases(aliases, call, "mediaPermResult");
            return;
        }
        mediaAccessAnswer(call);
    }
    @PermissionCallback private void mediaPermResult(PluginCall call) { if (call != null) mediaAccessAnswer(call); }
    private void mediaAccessAnswer(PluginCall call) {
        android.content.Context c = getContext(); boolean all = c.checkSelfPermission(mediaPerm()) == PackageManager.PERMISSION_GRANTED;
        boolean some = Build.VERSION.SDK_INT >= 34 && c.checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED;
        JSObject r = new JSObject(); r.put("granted", all); r.put("partial", !all && some); call.resolve(r);
    }
    /** The phone's videos (newest first): path, name, folder, length, size, picture size, when changed. */
    @PluginMethod public void mediaVideos(PluginCall call) {
        bg.execute(() -> {
            JSArray out = new JSArray();
            String[] cols = { android.provider.MediaStore.Video.Media._ID, android.provider.MediaStore.Video.Media.DATA, android.provider.MediaStore.Video.Media.DISPLAY_NAME, android.provider.MediaStore.Video.Media.BUCKET_DISPLAY_NAME, android.provider.MediaStore.Video.Media.DURATION, android.provider.MediaStore.Video.Media.SIZE, android.provider.MediaStore.Video.Media.WIDTH, android.provider.MediaStore.Video.Media.HEIGHT, android.provider.MediaStore.Video.Media.DATE_MODIFIED, Build.VERSION.SDK_INT >= 29 ? "orientation" : android.provider.MediaStore.Video.Media.DATE_MODIFIED };
            try (android.database.Cursor cu = getContext().getContentResolver().query(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, cols, null, null, android.provider.MediaStore.Video.Media.DATE_MODIFIED + " DESC")) {
                if (cu != null) while (cu.moveToNext() && out.length() < 20000) {
                    JSObject o = new JSObject(); o.put("id", cu.getLong(0)); o.put("path", cu.getString(1)); o.put("name", cu.getString(2)); o.put("folder", cu.getString(3)); o.put("duration", cu.getLong(4)); o.put("size", cu.getLong(5)); o.put("width", cu.getInt(6)); o.put("height", cu.getInt(7)); o.put("mtime", cu.getLong(8) * 1000);
                    // (LIB-01) The folder by its full path: two folders of one name stay two. The picture's turn, for Shorts.
                    String data = cu.getString(1); int cut = data == null ? -1 : data.lastIndexOf('/'); if (cut > 0) o.put("dir", data.substring(0, cut));
                    if (Build.VERSION.SDK_INT >= 29) o.put("rot", cu.getInt(9));
                    out.put(o);
                }
                JSObject r = new JSObject(); r.put("videos", out); call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** A whole number the page sent. (Not call.getLong: the bridge's JSON reads a number that fits in an int as an
     *  Integer, which getLong's cast to Long turns into its default — every video's id came as 0, so no video had a
     *  picture.) */
    static long longArg(PluginCall call, String key, long def) {
        Object v = call.getData().opt(key);
        if (v instanceof Number) return ((Number) v).longValue();
        if (v instanceof String) { try { return Long.parseLong((String) v); } catch (NumberFormatException ignored) {} }
        return def;
    }
    /** A video's small picture as a data: URL: kept on disk (by its id, path, time and size); else Android's own
     *  thumbnail from its media index; else a frame read from the file itself (KtFiles.videoFrame). */
    @PluginMethod public void videoThumb(PluginCall call) {
        final long id = longArg(call, "id", 0L); final String path = call.getString("path", ""); final long mtime0 = longArg(call, "mtime", 0L); final long size0 = longArg(call, "size", 0L);
        // (LIB-31) A cover beside the video first when asked; the frame at the share of its length chosen (-1: as before).
        final int pos = (int) longArg(call, "pos", -1L); final boolean covers = Boolean.TRUE.equals(call.getBoolean("covers", false));
        bg.execute(() -> {
            try {
                // (Asked without a time and size — a row of Recent —: the file's own, so another file later saved under the
                // same path is not given this one's picture. With covers, the folder's time too: a poster added later shows.)
                File vf = path == null || path.isEmpty() ? null : new File(path);
                long mtime = mtime0, size = size0; if (vf != null && mtime == 0 && size == 0) { mtime = vf.lastModified(); size = vf.length(); }
                File vdir = vf == null ? null : vf.getParentFile();
                String key = "v|" + id + "|" + path + "|" + mtime + "|" + size + (pos >= 0 ? "|p" + pos : "") + (covers ? "|c" + (vdir == null ? "" : vdir.lastModified()) : "");
                String kept = KtFiles.diskThumb(getContext(), key);
                if (kept != null) { JSObject r = new JSObject(); r.put("url", kept); call.resolve(r); return; }
                android.graphics.Bitmap b = null;
                if (covers && path != null && !path.isEmpty()) b = coverBeside(new File(path), 320);
                if (b == null && pos >= 0 && path != null && !path.isEmpty()) b = frameAt(new File(path), 320, pos);
                if (b == null && id > 0) {
                    try {
                        Uri u = android.content.ContentUris.withAppendedId(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id);
                        if (Build.VERSION.SDK_INT >= 29) b = getContext().getContentResolver().loadThumbnail(u, new android.util.Size(320, 180), null);
                        else b = android.provider.MediaStore.Video.Thumbnails.getThumbnail(getContext().getContentResolver(), id, android.provider.MediaStore.Video.Thumbnails.MINI_KIND, null);
                    } catch (Throwable ignored) {}
                }
                if (b == null && path != null && !path.isEmpty()) {
                    try { b = KtFiles.videoFrame(getContext(), new File(path), 320); } catch (Throwable ignored) {}
                }
                if (b == null) { call.reject("none"); return; }
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, bo); b.recycle();
                byte[] bytes = bo.toByteArray(); KtFiles.keepThumb(getContext(), key, bytes);
                JSObject r = new JSObject(); r.put("url", "data:image/jpeg;base64," + android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }

    /** (LIB-31) The picture beside a video (KtLibPlan.coverFor), shrunk to at most `px` a side; null when there is none. */
    private static android.graphics.Bitmap coverBeside(File video, int px) {
        try {
            File dir = video.getParentFile(); String[] names = dir == null ? null : dir.list(); String c = KtLibPlan.coverFor(video.getName(), names); if (c == null) return null;
            File f = new File(dir, c); android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options(); o.inJustDecodeBounds = true; android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath(), o);
            android.graphics.BitmapFactory.Options o2 = new android.graphics.BitmapFactory.Options(); o2.inSampleSize = KtLibPlan.sampleSize(o.outWidth, o.outHeight, px);
            return android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
        } catch (Throwable e) { return null; }
    }
    /** (LIB-31) One frame at `pct` % of the video's length (KtLibPlan.frameAtUs), at most `px` a side; null when none. */
    private static android.graphics.Bitmap frameAt(File f, int px, int pct) {
        android.media.MediaMetadataRetriever r = new android.media.MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath()); long dur = 0; try { String d = r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION); if (d != null) dur = Long.parseLong(d); } catch (Throwable ignored) {}
            long us = KtLibPlan.frameAtUs(dur, pct); if (us < 0) return null;
            if (Build.VERSION.SDK_INT >= 27) { android.graphics.Bitmap b = r.getScaledFrameAtTime(us, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC, px, px); if (b != null) return b; }
            android.graphics.Bitmap full = r.getFrameAtTime(us, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC); if (full == null) return null;
            float k = Math.min(1f, px / (float) Math.max(full.getWidth(), full.getHeight())); if (k >= 1f) return full;
            android.graphics.Bitmap sm = android.graphics.Bitmap.createScaledBitmap(full, Math.max(1, Math.round(full.getWidth() * k)), Math.max(1, Math.round(full.getHeight() * k)), true); if (sm != full) full.recycle(); return sm;
        } catch (Throwable e) { return null; } finally { try { r.release(); } catch (Throwable ignored) {} }
    }
    /** (LIB-31) The kept list pictures let go of (Settings of the library: «Clear the picture cache»). */
    @PluginMethod public void videoThumbsClear(PluginCall call) {
        bg.execute(() -> { int n = 0; File[] all = new File(getContext().getCacheDir(), "kt-thumbs").listFiles(); if (all != null) for (File f : all) if (f.delete()) n++; JSObject r = new JSObject(); r.put("removed", n); call.resolve(r); });
    }
    /** (LIB-15/32) A file's tracks by Android's own reader (no ffmpeg pack needed): {container, duration s, bitrate,
     *  streams: [{type, codec, lang, width, height, fps, channels, rate, bitrate}]} — the page's Probe (views/vlib.ts). */
    @PluginMethod public void videoProbe(PluginCall call) {
        final String path = call.getString("path", "");
        bg.execute(() -> {
            android.media.MediaExtractor ex = new android.media.MediaExtractor();
            try {
                ex.setDataSource(path); JSArray st = new JSArray(); long durUs = 0;
                for (int i = 0; i < ex.getTrackCount(); i++) {
                    android.media.MediaFormat f = ex.getTrackFormat(i); String mime = f.containsKey(android.media.MediaFormat.KEY_MIME) ? f.getString(android.media.MediaFormat.KEY_MIME) : "";
                    JSObject o = new JSObject(); o.put("type", KtLibPlan.trackType(mime)); o.put("codec", KtLibPlan.codecOf(mime));
                    if (f.containsKey(android.media.MediaFormat.KEY_LANGUAGE)) { String l = f.getString(android.media.MediaFormat.KEY_LANGUAGE); if (l != null && !l.isEmpty() && !"und".equals(l)) o.put("lang", l); }
                    if (f.containsKey(android.media.MediaFormat.KEY_WIDTH)) o.put("width", f.getInteger(android.media.MediaFormat.KEY_WIDTH));
                    if (f.containsKey(android.media.MediaFormat.KEY_HEIGHT)) o.put("height", f.getInteger(android.media.MediaFormat.KEY_HEIGHT));
                    if (f.containsKey(android.media.MediaFormat.KEY_FRAME_RATE)) { try { o.put("fps", f.getInteger(android.media.MediaFormat.KEY_FRAME_RATE)); } catch (ClassCastException e) { try { o.put("fps", (double) f.getFloat(android.media.MediaFormat.KEY_FRAME_RATE)); } catch (Throwable ignored) {} } }
                    if (f.containsKey(android.media.MediaFormat.KEY_CHANNEL_COUNT)) o.put("channels", f.getInteger(android.media.MediaFormat.KEY_CHANNEL_COUNT));
                    if (f.containsKey(android.media.MediaFormat.KEY_SAMPLE_RATE)) o.put("rate", f.getInteger(android.media.MediaFormat.KEY_SAMPLE_RATE));
                    if (f.containsKey(android.media.MediaFormat.KEY_BIT_RATE)) { try { o.put("bitrate", f.getInteger(android.media.MediaFormat.KEY_BIT_RATE)); } catch (Throwable ignored) {} }
                    if (f.containsKey(android.media.MediaFormat.KEY_DURATION)) { try { durUs = Math.max(durUs, f.getLong(android.media.MediaFormat.KEY_DURATION)); } catch (Throwable ignored) {} }
                    st.put(o);
                }
                long bytes = new File(path).length(); JSObject r = new JSObject(); r.put("container", KtLibPlan.containerOf(path)); r.put("duration", durUs / 1_000_000.0); r.put("bitrate", durUs > 0 ? bytes * 8L * 1_000_000L / durUs : 0); r.put("streams", st); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } finally { try { ex.release(); } catch (Throwable ignored) {} }
        });
    }

    /* ---------- the player: local files over the stream server, files beside a video, ffmpeg for clips ---------- */
    /* ---------- another app as the player (src/player/external) ---------- */
    /** relayOpen({ url, headers, subs, name }) → { token, url, subs }; relayClose({ token }) → { closed }. */
    @PluginMethod public void relayOpen(PluginCall call) { run(call, () -> call.resolve(obj(engine().stream().relayOpen(call.getData())))); }
    @PluginMethod public void relayClose(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("closed", engine().stream().relayClose(call.getString("token", ""))); call.resolve(r); }); }
    @PluginMethod public void relayStatus(PluginCall call) { run(call, () -> call.resolve(obj(engine().stream().relayStatus(call.getString("token", ""))))); }
    /** Casting to a television (KtCast over the shared Rust engine): cast({ m, o }) → { r }; castAvailable() → { ok }. */
    @PluginMethod public void cast(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("r", KtCast.call(getContext(), call.getString("m", ""), call.getObject("o", new JSObject()))); call.resolve(r); }); }
    @PluginMethod public void castAvailable(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("ok", KtCast.available()); call.resolve(r); }); }
    /** A path another app may be given: not inside this app's own folders (its data, cache, files, external private ones). */
    private boolean shareable(File f) {
        try {
            String c = f.getCanonicalPath(); android.content.Context x = getContext();
            java.util.List<File> own = new java.util.ArrayList<>(java.util.Arrays.asList(x.getFilesDir(), x.getCacheDir(), x.getNoBackupFilesDir(), new File(x.getApplicationInfo().dataDir)));
            File[] ext = x.getExternalFilesDirs(null); if (ext != null) own.addAll(java.util.Arrays.asList(ext)); File ec = x.getExternalCacheDir(); if (ec != null) own.add(ec);
            for (File o : own) { if (o == null) continue; String op = o.getCanonicalPath(); if (c.equals(op) || c.startsWith(op + File.separator)) return false; }
            return f.isFile();
        } catch (Exception e) { return false; }
    }
    /** openPlayerApp({ data | path, mime, title, extras: [{ k, t, v }] }): ACTION_VIEW through the phone's own app list,
     *  with the union of the documented extras of the players the app knows (t: s string, i int, l long, b boolean, sa
     *  String[], ua Uri[] — Uri[] http(s) only). Answers when the chosen app closes: { code, action, extras } with only
     *  the known result keys, each type-checked (VLC's extra_position / extra_duration, MX's and Just Player's
     *  position / duration / end_by, mpv-android's position / duration). A file is shared by its FileProvider address,
     *  and only outside this app's own folders; an address only when it is http(s). */
    @PluginMethod public void openPlayerApp(PluginCall call) {
        try {
            String path = call.getString("path", null), data = call.getString("data", ""), mime = call.getString("mime", "video/*");
            Intent i = new Intent(Intent.ACTION_VIEW);
            if (path != null && !path.isEmpty()) { File f = fileOf(path); if (!shareable(f)) { call.reject("refused: path"); return; } Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f); i.setDataAndType(u, mime); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); }
            else { if (!KtStream.isHttp(data)) { call.reject("refused: target"); return; } i.setDataAndType(Uri.parse(data), mime); }
            JSArray ex = call.getArray("extras", new JSArray());
            for (int n = 0; n < ex.length() && n < 40; n++) {
                JSONObject e = ex.getJSONObject(n); String k = e.getString("k"), t = e.getString("t");
                switch (t) {
                    case "i": i.putExtra(k, e.getInt("v")); break;
                    case "l": i.putExtra(k, e.getLong("v")); break;
                    case "b": i.putExtra(k, e.getBoolean("v")); break;
                    case "sa": { JSONArray a = e.getJSONArray("v"); String[] o = new String[Math.min(a.length(), 20)]; for (int j = 0; j < o.length; j++) o[j] = a.getString(j); i.putExtra(k, o); break; }
                    case "ua": { JSONArray a = e.getJSONArray("v"); java.util.List<android.os.Parcelable> o = new java.util.ArrayList<>(); for (int j = 0; j < a.length() && j < 20; j++) { String u = a.getString(j); if (KtStream.isHttp(u)) o.add(Uri.parse(u)); } i.putExtra(k, o.toArray(new android.os.Parcelable[0])); break; }
                    default: i.putExtra(k, e.optString("v", "")); break;
                }
            }
            // (The chooser forwards the chosen app's result to this call.)
            startActivityForResult(call, Intent.createChooser(i, call.getString("title", "")), "playerAppDone");
        } catch (android.content.ActivityNotFoundException e) { call.reject("not installed"); }
        catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    @ActivityCallback private void playerAppDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject(); JSObject ex = new JSObject();
        try {
            r.put("code", result.getResultCode());
            Intent d = result.getData(); r.put("action", d == null || d.getAction() == null ? "" : d.getAction());
            android.os.Bundle b = d == null ? null : d.getExtras();
            if (b != null) {
                for (String k : new String[] { "extra_position", "extra_duration", "position", "duration" }) { try { Object v = b.get(k); if (v instanceof Integer || v instanceof Long) ex.put(k, ((Number) v).longValue()); } catch (Throwable ignored) { /* a value that would not unparcel */ } }
                try { Object v = b.get("end_by"); if (v instanceof String && ((String) v).length() < 40) ex.put("end_by", v); } catch (Throwable ignored) { /* */ }
            }
        } catch (Throwable ignored) { /* a result that cannot be read: nothing told */ }
        r.put("extras", ex); call.resolve(r);
    }
    /** A network storage's video as a local address mpv reads with seeking (KtStream /remote) — not copied first. */
    @PluginMethod public void remoteStreamUrl(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("url", engine().stream().remoteUrl(call.getString("id", ""), call.getString("path", "/"))); call.resolve(r); }); }
    /** Material You: the system's accent (drawn from the wallpaper) as #rrggbb, Android 12+; null before. */
    @PluginMethod public void systemAccent(PluginCall call) {
        JSObject r = new JSObject();
        if (android.os.Build.VERSION.SDK_INT >= 31) { try { int c = getContext().getColor(android.R.color.system_accent1_500); r.put("color", String.format(java.util.Locale.ROOT, "#%06x", c & 0xffffff)); } catch (Exception e) { r.put("color", JSObject.NULL); } }
        else r.put("color", JSObject.NULL);
        call.resolve(r);
    }
    @PluginMethod public void proxyUrl(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); JSObject hd = call.getObject("headers", new JSObject()); r.put("url", engine().stream().proxyUrl(call.getString("url", ""), hd.toString())); call.resolve(r); }); }
    /* ---------- the Player add-on's engine: mpv (KtMpv), shipped in the APK; the mpv pack repairs it ---------- */
    // («bundled»: this APK ships mpv, so it is the only player — the page never falls back to the web view's.)
    @PluginMethod public void mpvAvailable(PluginCall call) { bg.execute(() -> { JSObject r = new JSObject(); String no = KtMpv.why(getContext()); r.put("available", no == null); if (no != null) r.put("reason", no); r.put("bundled", true); call.resolve(r); }); }
    @PluginMethod public void mpvOpen(PluginCall call) {
        if (!KtMpv.available(getContext())) { call.reject("pack:mpv"); return; }
        try { KtMpv.get().open(getActivity(), getBridge().getWebView(), call.getString("url", ""), new org.json.JSONObject(call.getObject("options", new JSObject()).toString()), (o) -> { try { notifyListeners("mpv", JSObject.fromJSONObject(o)); } catch (Exception ignored) {} }); call.resolve(); }
        catch (Exception e) { call.reject(e.getMessage()); }
    }
    @PluginMethod public void mpvCommand(PluginCall call) { try { KtMpv.get().command(new org.json.JSONArray(call.getArray("args", new com.getcapacitor.JSArray()).toString())); call.resolve(); } catch (Exception e) { call.reject(e.getMessage()); } }
    @PluginMethod public void mpvSet(PluginCall call) { try { KtMpv.get().set(call.getString("name", ""), call.getString("value", "")); call.resolve(); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } }
    @PluginMethod public void mpvGet(PluginCall call) { try { JSObject r = new JSObject(); r.put("value", KtMpv.get().getString(call.getString("name", ""))); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); } }
    /** The device's decoders (Settings → Player → Decoding → «Codecs on this device»): each type a decoder takes, its
     *  name, hardware or software (KtMpvPure sorts them), and the largest picture a video decoder takes. */
    @PluginMethod public void mpvCodecs(PluginCall call) {
        bg.execute(() -> {
            try {
                JSArray out = new JSArray();
                for (android.media.MediaCodecInfo ci : new android.media.MediaCodecList(android.media.MediaCodecList.ALL_CODECS).getCodecInfos()) {
                    if (ci.isEncoder()) continue;
                    Boolean hw = null; boolean alias = false;
                    if (Build.VERSION.SDK_INT >= 29) { hw = ci.isHardwareAccelerated(); alias = ci.isAlias(); }
                    if (alias) continue;
                    for (String type : ci.getSupportedTypes()) {
                        JSObject o = new JSObject(); o.put("name", ci.getName()); o.put("mime", type); o.put("kind", KtMpvPure.kind(type)); o.put("label", KtMpvPure.label(type)); o.put("hw", KtMpvPure.hardware(ci.getName(), hw));
                        try { android.media.MediaCodecInfo.VideoCapabilities v = ci.getCapabilitiesForType(type).getVideoCapabilities(); if (v != null) { o.put("w", v.getSupportedWidths().getUpper()); o.put("h", v.getSupportedHeights().getUpper()); } } catch (Throwable ignored) {}
                        out.put(o);
                    }
                }
                JSObject r = new JSObject(); r.put("codecs", out); r.put("sdk", Build.VERSION.SDK_INT); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** A frame saved for real (KtMpv.shot), in Pictures/Kurokawa/<dir>: its name and where it went, or the reason it could not be saved. */
    @PluginMethod public void mpvShot(PluginCall call) {
        final String name = call.getString("name", "frame.png"); final boolean subs = Boolean.TRUE.equals(call.getBoolean("subs", false)); final String dir = call.getString("dir", "");
        bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtMpv.get().shot(getContext(), name, subs, dir))); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage() == null ? e : e.getMessage())); } });
    }
    /** How often mpv's place reaches the page (ms, 100..2000): lower while the player's controls are hidden (PERF1). */
    @PluginMethod public void mpvTimeRate(PluginCall call) { KtMpv.get().timeRate(call.getInt("ms", 200)); call.resolve(); }
    @PluginMethod public void mpvClose(PluginCall call) { KtMpv.get().close(); call.resolve(); }
    /** The player in the phone's media controls (KtMediaSession; src/player/nativeSession.ts): its state, or on false
     *  to take it all back; the buttons come back as event «mediaAction». Notifications asked for (Android 13) the first
     *  time a video plays with background play on. */
    @PluginMethod public void mediaSession(PluginCall call) {
        final org.json.JSONObject o; try { o = new org.json.JSONObject(call.getData().toString()); } catch (Exception e) { call.reject(e.getMessage()); return; }
        if (o.optBoolean("on") && o.optBoolean("background") && o.optBoolean("playing")) askNotify();
        final android.content.Context c = getContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> { try { KtMediaSession.get().update(c, o, (a, at) -> { try { JSObject ev = new JSObject(); ev.put("action", a); if (at >= 0) ev.put("seekTime", (Object) Double.valueOf(at)); notifyListeners("mediaAction", ev); } catch (Exception ignored) {} }); } catch (Throwable e) { android.util.Log.w("KtPlugin", "mediaSession: " + e); } });
        call.resolve();
    }
    /** (A video in a box of the page: Capture's editor) the box's place, the part of it shown, and whether it shows (KtMpv.box). */
    @PluginMethod public void mpvBox(PluginCall call) {
        KtMpv.get().box(call.getDouble("left", 0.0), call.getDouble("top", 0.0), call.getDouble("width", 0.0), call.getDouble("height", 0.0), call.getDouble("clipLeft", 0.0), call.getDouble("clipTop", 0.0), call.getDouble("clipWidth", 0.0), call.getDouble("clipHeight", 0.0), call.getDouble("dpr", 1.0), call.getDouble("radius", 0.0), Boolean.TRUE.equals(call.getBoolean("show", false)));
        call.resolve();
    }
    /** The screen's modes (id, size, rate) and the one in use: the player matches the rate to a video's (mpvOptions.ts picks). */
    @PluginMethod public void displayModes(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                android.view.Display d = getActivity().getWindowManager().getDefaultDisplay(); com.getcapacitor.JSArray list = new com.getcapacitor.JSArray();
                for (android.view.Display.Mode m : d.getSupportedModes()) { JSObject o = new JSObject(); o.put("id", m.getModeId()); o.put("w", m.getPhysicalWidth()); o.put("h", m.getPhysicalHeight()); o.put("hz", (double) m.getRefreshRate()); list.put(o); }
                JSObject r = new JSObject(); r.put("modes", list); r.put("current", d.getMode().getModeId()); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** A screen mode asked for while the player shows (0: the system's own again). */
    @PluginMethod public void setDisplayMode(PluginCall call) {
        final int id = call.getInt("id", 0);
        getActivity().runOnUiThread(() -> {
            try { android.view.Window w = getActivity().getWindow(); android.view.WindowManager.LayoutParams lp = w.getAttributes(); lp.preferredDisplayModeId = Math.max(0, id); w.setAttributes(lp); call.resolve(); }
            catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }
    /** The player's sound for tracks a web view cannot decode: ffmpeg turning them into AAC as they play (needs the ffmpeg pack). */
    @PluginMethod public void audioUrl(PluginCall call) { run(call, () -> { if (KtPacks.installed(getContext(), "ffmpeg") == null) throw new Exception("pack:ffmpeg"); JSObject r = new JSObject(); String src = call.getString("src", ""); if (src == null || src.isEmpty()) throw new Exception("src"); r.put("url", engine().stream().audioUrl(src)); call.resolve(r); }); }
    @PluginMethod public void localUrl(PluginCall call) { run(call, () -> { JSObject r = new JSObject(); r.put("url", engine().stream().fileUrl(call.getString("path", ""))); call.resolve(r); }); }
    @PluginMethod public void siblings(PluginCall call) {
        File f = fileOf(call.getString("path", "")); JSArray out = new JSArray(); File dir = f.getParentFile(); String base = f.getName().replaceAll("\\.[^.]+$", "").toLowerCase();
        File[] kids = dir != null ? dir.listFiles() : null; if (kids != null) for (File k : kids) if (k.isFile() && !k.equals(f) && k.getName().toLowerCase().startsWith(base)) out.put(k.getAbsolutePath());
        JSObject r = new JSObject(); r.put("paths", out); call.resolve(r);
    }
    /** Where clips go: Movies/KUROKAWACLIPS (where the gallery and other apps find videos), else the download folder. */
    @PluginMethod public void clipsDir(PluginCall call) {
        File d = null;
        try { File pub = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_MOVIES), "KUROKAWACLIPS"); if ((pub.isDirectory() || pub.mkdirs()) && pub.canWrite()) d = pub; } catch (Throwable ignored) {}
        if (d == null) d = engine().defaultDir();
        JSObject r = new JSObject(); r.put("dir", d.getAbsolutePath()); call.resolve(r);
    }
    /** Capture's runs kept going while the app is left (KtService.Capture): `on` with the notification's title, text and
     *  how far (0–100), or off once the queue is empty. */
    @PluginMethod public void captureKeepAlive(PluginCall call) {
        KtService.Capture.set(getContext(), Boolean.TRUE.equals(call.getBoolean("on", false)), call.getString("title", ""), call.getString("text", ""), call.getInt("pct", 0), call.getString("channel", ""));
        call.resolve();
    }
    /** Tools 0.25.1 — Capture's working storage for results not saved yet (auto-save off): the app's private files
     *  (getFilesDir, never seen by the media scanner nor other apps), with a .nomedia as well. */
    @PluginMethod public void captureWorkDir(PluginCall call) {
        try {
            File d = new File(getContext().getFilesDir(), "capture-work"); if (!d.isDirectory() && !d.mkdirs()) throw new java.io.IOException("mkdirs " + d);
            File nm = new File(d, ".nomedia"); if (!nm.exists()) nm.createNewFile();
            JSObject r = new JSObject(); r.put("dir", d.getAbsolutePath()); call.resolve(r);
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** A file just made (a clip) shown to the gallery and other apps at once. */
    @PluginMethod public void mediaScan(PluginCall call) { try { android.media.MediaScannerConnection.scanFile(getContext(), new String[] { call.getString("path", "") }, null, null); } catch (Throwable ignored) {} call.resolve(); }
    /** A small text file the user keeps (an exported list, a settings backup): put in Downloads/Kurokawa. With `b64`
     *  the file is those bytes instead (the diagnostics .zip). */
    @PluginMethod public void saveText(PluginCall call) {
        bg.execute(() -> {
            try {
                String name = call.getString("name", "kurokawa.txt").replaceAll("[\\\\/:*?\"<>|]+", "_");
                File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "Kurokawa"); dir.mkdirs();
                File f = new File(dir, name);
                String b64 = call.getString("b64", null);
                byte[] bytes = b64 != null ? android.util.Base64.decode(b64, android.util.Base64.DEFAULT) : call.getString("text", "").getBytes(java.nio.charset.StandardCharsets.UTF_8);
                try (java.io.OutputStream o = new java.io.FileOutputStream(f)) { o.write(bytes); }
                try { android.media.MediaScannerConnection.scanFile(getContext(), new String[] { f.getAbsolutePath() }, null, null); } catch (Throwable ignored) {}
                JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage()); }
        });
    }
    /** A binary file (a font for a burnt subtitle) in the clip folder, under `sub` when given; its path. */
    @PluginMethod public void writeTempBytes(PluginCall call) {
        try { File dir = new File(getContext().getCacheDir(), "clip"); String sub = call.getString("sub", ""); if (!sub.isEmpty()) dir = new File(dir, sub.replaceAll("[\\\\/]", "_")); dir.mkdirs(); File f = new File(dir, call.getString("name", "file.bin").replaceAll("[\\\\/]", "_")); try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(android.util.Base64.decode(call.getString("b64", ""), android.util.Base64.DEFAULT)); } JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); call.resolve(r); }
        catch (Exception e) { call.reject(e.getMessage()); }
    }
    @PluginMethod public void writeTemp(PluginCall call) {
        try { File dir = new File(getContext().getCacheDir(), "clip"); new File(dir, "fonts").mkdirs(); File f = new File(dir, call.getString("name", "clip.txt").replaceAll("[\\\\/]", "_")); try (java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(f), java.nio.charset.StandardCharsets.UTF_8)) { w.write(call.getString("text", "")); } JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); call.resolve(r); }
        catch (Exception e) { call.reject(e.getMessage()); }
    }
    private final java.util.Map<String, Process> ffJobs = new java.util.concurrent.ConcurrentHashMap<>();
    /** ffmpeg as a program (yt-dlp's, from the ffmpeg pack): the arguments as given, progress read from `-progress pipe:1`. */
    @PluginMethod public void ffmpeg(PluginCall call) {
        final String id = call.getString("id", ""); final java.util.List<String> args = new java.util.ArrayList<>();
        try { JSArray a = call.getArray("args"); for (int i = 0; i < a.length(); i++) args.add(a.getString(i)); } catch (Exception e) { call.reject("args"); return; }
        bg.execute(() -> {
            Process p;
            try { p = KtPacks.command(getContext(), KtPacks.ffmpegBin(getContext()), args).start(); } catch (Exception e) { call.reject(e.getMessage()); return; }
            ffJobs.put(id, p); final StringBuilder log = new StringBuilder();
            Thread err = new Thread(() -> { try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(p.getErrorStream()))) { for (String l; (l = r.readLine()) != null; ) { synchronized (log) { log.append(l).append('\n'); if (log.length() > 40000) log.delete(0, log.length() - 20000); } } } catch (Exception ignored) {} });
            err.start();
            try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(p.getInputStream()))) {
                double time = 0; long size = 0; double speed = 0; long last = 0;
                for (String l; (l = r.readLine()) != null; ) {
                    int eq = l.indexOf('='); if (eq < 0) continue; String k = l.substring(0, eq), v = l.substring(eq + 1).trim();
                    try { if (k.equals("out_time_us") || k.equals("out_time_ms")) time = Long.parseLong(v) / 1e6; else if (k.equals("total_size")) size = Long.parseLong(v); else if (k.equals("speed")) speed = Double.parseDouble(v.replace("x", "")); } catch (Exception ignored) {}
                    if (k.equals("progress")) { long now = System.currentTimeMillis(); if (now - last >= 300) { last = now; JSObject ev = new JSObject(); ev.put("id", id); ev.put("time", time); ev.put("size", size); ev.put("speed", speed); notifyListeners("ffmpegProgress", ev); } }
                }
            } catch (Exception ignored) {}
            int code; try { code = p.waitFor(); err.join(2000); } catch (InterruptedException e) { code = 255; }
            ffJobs.remove(id);
            JSObject res = new JSObject(); res.put("code", code); synchronized (log) { res.put("log", log.length() > 20000 ? log.substring(log.length() - 20000) : log.toString()); } call.resolve(res);
        });
    }
    /* ---------- yt-dlp (the video add-on): what a page offers, its version, and updating it ---------- */
    @PluginMethod public void videoInfo(PluginCall call) {
        final String url = call.getString("url", ""); final boolean playlist = Boolean.TRUE.equals(call.getBoolean("playlist", false)); final String jar = call.getString("cookieJar", ""); final String token = call.getString("token", ""), items = call.getString("items", ""); final boolean upcoming = Boolean.TRUE.equals(call.getBoolean("upcoming", false));
        bg.execute(() -> { try { JSObject r = new JSObject(); r.put("json", KtVideo.info(getContext(), url, playlist, jar, token, items, upcoming)); if (!playlist && !upcoming) r.put("infoId", KtVideo.infoId(url, false, jar)); call.resolve(r); } catch (Throwable e) { call.reject(KtVideo.lastError(e.getMessage())); } });
    }
    /** The look under the page's token stopped (the Add sheet moved on, or «Try again»). */
    @PluginMethod public void videoInfoCancel(PluginCall call) { JSObject r = new JSObject(); r.put("cancelled", KtVideo.cancelInfo(call.getString("token", ""))); call.resolve(r); }
    /** The Add sheet opened: yt-dlp's runtime made ready beforehand (the packs checked, youtubedl-android set up — no
     *  Python process is started, so nothing is held in memory), so the first link does not wait for it. */
    @PluginMethod public void videoWarm(PluginCall call) { bg.execute(() -> { JSObject r = new JSObject(); long t0 = System.currentTimeMillis(); try { KtVideo.init(getContext()); r.put("ready", true); } catch (Throwable e) { r.put("ready", false); } r.put("ms", System.currentTimeMillis() - t0); call.resolve(r); }); }
    /** yt-dlp's version, its day, nightly or not, when it was looked for, and the one «Go back» goes to (KtVideo.status). */
    @PluginMethod public void videoVersion(PluginCall call) { bg.execute(() -> { try { call.resolve(JSObject.fromJSONObject(KtVideo.status(getContext()))); } catch (Throwable e) { JSObject r = new JSObject(); r.put("version", JSObject.NULL); r.put("ready", false); call.resolve(r); } }); }
    /** The newest looked for now; `changed`: a page failed the way it does when the site has changed (a nightly may be taken). */
    @PluginMethod public void videoUpdate(PluginCall call) { bg.execute(() -> { try { String v = KtVideo.update(getContext(), Boolean.TRUE.equals(call.getBoolean("changed", false))); JSObject r = new JSObject(); r.put("version", v == null ? JSObject.NULL : v); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage() != null ? e.getMessage() : e)); } }); }
    /** The videos downloaded before: { op: 'list' | 'add' | 'remove' | 'clear', keys?, items?: [[key, at, title]] } → { items }. */
    @PluginMethod public void videoArchive(PluginCall call) { bg.execute(() -> { try {
        File f = KtEngine.archive(getContext()); String op = call.getString("op", "list"); java.util.List<KtVideoArchive.Entry> xs;
        if (op.equals("add")) { java.util.List<KtVideoArchive.Entry> more = new java.util.ArrayList<>(); JSArray a = call.getArray("items", new JSArray()); for (int i = 0; i < a.length(); i++) { JSONArray e = a.optJSONArray(i); if (e != null) more.add(new KtVideoArchive.Entry(e.optString(0), e.optLong(1, System.currentTimeMillis()), e.optString(2))); } xs = KtVideoArchive.add(f, more); }
        else if (op.equals("remove")) { java.util.List<String> keys = new java.util.ArrayList<>(); JSArray a = call.getArray("keys", new JSArray()); for (int i = 0; i < a.length(); i++) keys.add(a.optString(i)); xs = KtVideoArchive.remove(f, keys); }
        else { if (op.equals("clear")) KtVideoArchive.clear(f); xs = KtVideoArchive.all(f); }
        JSArray out = new JSArray(); for (KtVideoArchive.Entry e : xs) out.put(new JSONArray().put(e.key).put(e.at).put(e.title)); JSObject r = new JSObject(); r.put("items", out); call.resolve(r);
    } catch (Throwable e) { call.reject(String.valueOf(e.getMessage() != null ? e.getMessage() : e)); } }); }
    /** Subtitles for a finished video: { id, langs, args } → { ok }. */
    @PluginMethod public void videoSubs(PluginCall call) { bg.execute(() -> { try {
        java.util.List<String> langs = new java.util.ArrayList<>(); JSArray a = call.getArray("langs", new JSArray()); for (int i = 0; i < a.length(); i++) langs.add(a.optString(i));
        JSObject r = new JSObject(); r.put("ok", engine().videoSubs(call.getString("id", ""), langs, call.getArray("args", null))); call.resolve(r);
    } catch (Throwable e) { call.reject(String.valueOf(e.getMessage() != null ? e.getMessage() : e)); } }); }
    @PluginMethod public void videoRollback(PluginCall call) { bg.execute(() -> { try { JSObject r = new JSObject(); r.put("version", KtVideo.goBack(getContext())); call.resolve(r); } catch (Throwable e) { call.reject(String.valueOf(e.getMessage() != null ? e.getMessage() : e)); } }); }
    @PluginMethod public void ffmpegCancel(PluginCall call) { Process p = ffJobs.remove(call.getString("id", "")); if (p != null) p.destroy(); call.resolve(); }
    @PluginMethod public void ffprobe(PluginCall call) {
        bg.execute(() -> {
            try {
                java.util.List<String> a = java.util.Arrays.asList("-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", call.getString("path", ""));
                Process p = KtPacks.command(getContext(), KtPacks.ffprobeBin(getContext()), a).redirectErrorStream(false).start();
                java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); try (java.io.InputStream in = p.getInputStream()) { byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); }
                p.waitFor(); JSObject r = new JSObject(); String j = b.toString("UTF-8").trim(); r.put("json", j.isEmpty() ? "{}" : j); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage()); }
        });
    }
    /* ---------- the Manga section's engine and its downloads (KtManga, KtMangaJobs; src/manga/shellAndroid.ts) ---------- */
    /** How warm the phone is and whether it saves its battery (KtStrain; event «strain» when that changes). */
    @PluginMethod public void strain(PluginCall call) { KtStrain.watch(getContext()); call.resolve(KtStrain.now(getContext())); }
    static boolean strainNow(JSObject now) { KtPlugin p = self; if (p == null) return false; try { p.notifyListeners("strain", now); } catch (Exception ignored) {} return true; }
    @PluginMethod public void mangaStart(PluginCall call) { manga.execute(() -> KtManga.start(getContext(), call)); }
    @PluginMethod public void mangaStop(PluginCall call) { manga.execute(() -> KtManga.stop(getContext(), call)); }
    @PluginMethod public void mangaPage(PluginCall call) { if (!KtManga.here()) { call.reject("tooOld"); return; } startActivityForResult(call, KtManga.page(getContext(), call), "mangaPageDone"); }
    @ActivityCallback private void mangaPageDone(PluginCall call, ActivityResult result) { if (call != null) call.resolve(KtManga.saw(result.getData())); }
    @PluginMethod public void mangaPageClose(PluginCall call) { KtManga.closePage(); call.resolve(); }
    @PluginMethod public void mangaJobAdd(PluginCall call) { manga.execute(() -> KtMangaJobs.add(getContext(), call)); }
    @PluginMethod public void mangaJobPause(PluginCall call) { manga.execute(() -> KtMangaJobs.tell(getContext(), call, "pause")); }
    @PluginMethod public void mangaJobResume(PluginCall call) { manga.execute(() -> KtMangaJobs.tell(getContext(), call, "resume")); }
    @PluginMethod public void mangaJobRemove(PluginCall call) { manga.execute(() -> KtMangaJobs.tell(getContext(), call, "remove")); }
    @PluginMethod public void mangaJobList(PluginCall call) { manga.execute(() -> KtMangaJobs.list(getContext(), call)); }
    /** (Asked one after the other, on a thread of their own: the first may wait while the engine starts.) */
    private final java.util.concurrent.ExecutorService manga = java.util.concurrent.Executors.newSingleThreadExecutor();
    static void mangaJobs(JSONObject e) { KtPlugin p = self; if (p != null) try { p.notifyListeners("mangaJob", JSObject.fromJSONObject(e)); } catch (Exception ignored) {} }
    static boolean pageSeen() { KtPlugin p = self; return p != null && p.visible; }

    /* ---------- packs: the heavy native parts, downloaded when an add-on needs them ---------- */
    private final java.util.Map<String, java.util.concurrent.atomic.AtomicBoolean> packJobs = new java.util.concurrent.ConcurrentHashMap<>();
    @PluginMethod public void packStatus(PluginCall call) {
        bg.execute(() -> { JSObject r = new JSObject(); for (String n : new String[] { "python", "ffmpeg", "mpv", KtPacks.GIF, KtPacks.SHADERS, KtPacks.MANGA }) { JSObject o = new JSObject(); String v = KtPacks.installed(getContext(), n); o.put("version", v == null ? JSObject.NULL : v); o.put("size", v == null ? 0 : KtPacks.sizeOnDisk(getContext(), n)); if (KtPacks.SHADERS.equals(n) && v != null) o.put("dir", KtPacks.shaderDir(getContext()).getAbsolutePath()); r.put(n, o); } r.put("abi", android.os.Build.SUPPORTED_ABIS[0]); call.resolve(r); });
    }
    @PluginMethod public void packInstall(PluginCall call) {
        final String name = call.getString("name", ""); final String url = call.getString("url", ""); final String sha = call.getString("sha256", ""); final String ver = call.getString("version", "1");
        final java.util.concurrent.atomic.AtomicBoolean cancel = new java.util.concurrent.atomic.AtomicBoolean(false); packJobs.put(name, cancel);
        bg.execute(() -> {
            try { KtPacks.install(getContext(), name, url, sha, ver, (d, t) -> { JSObject ev = new JSObject(); ev.put("name", name); ev.put("done", d); ev.put("total", t); notifyListeners("packProgress", ev); }, cancel); call.resolve(); }
            catch (Throwable e) { call.reject(String.valueOf(e.getMessage())); }
            finally { packJobs.remove(name); }
        });
    }
    /* ---------- Tools 0.24: GIFs by the High-quality GIF add-on (its own pack; a separate program) ----------
       The page's plan (src/capture/gifAddon.ts, from clipPlan.ts's twin of the shell's planner): stage 1 — ffmpeg (the
       ffmpeg pack's) writes the frames as numbered PNGs into a work folder in the cache; stage 2 — the add-on's program
       encodes them (KtPacks.gifCommand). Refused before anything is written when the frames would not fit
       («space:<need>:<free>») or are too many; progress as ffmpegProgress { id, time }; gifPackCancel ends the running
       program; the work folder is removed whatever happens, and a GIF left unfinished too. */
    private final java.util.Map<String, Process> gifJobs = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.Set<String> gifCancelled = java.util.concurrent.ConcurrentHashMap.newKeySet();
    @PluginMethod public void gifPack(PluginCall call) {
        final String id = call.getString("id", ""); final String outPath = call.getString("out", "");
        final java.util.List<String> frames = new java.util.ArrayList<>(), flags = new java.util.ArrayList<>();
        try { JSArray a = call.getArray("frames"); for (int i = 0; i < a.length(); i++) frames.add(a.getString(i)); JSArray b = call.getArray("pack"); for (int i = 0; i < b.length(); i++) flags.add(b.getString(i)); } catch (Exception e) { call.reject("args"); return; }
        final long need = call.getLong("need", 0L) == null ? 0L : call.getLong("need", 0L); final long count = call.getLong("count", 0L) == null ? 0L : call.getLong("count", 0L); final long max = call.getLong("maxFrames", 0L) == null ? 0L : call.getLong("maxFrames", 0L);
        gifCancelled.remove(id);
        bg.execute(() -> {
            JSObject res = new JSObject(); File work = new File(getContext().getCacheDir(), KtGifPackPlan.workName(id)); File out = new File(outPath);
            try {
                if (KtPacks.installed(getContext(), KtPacks.GIF) == null) { res.put("code", 127); res.put("log", "pack:gif"); call.resolve(res); return; }
                KtPacks.removeTree(work); work.mkdirs();
                String why = KtGifPackPlan.refusal(count, max, need, work.getUsableSpace()); if (!why.isEmpty()) { res.put("code", 1); res.put("log", why); call.resolve(res); return; }
                // Stage 1: the frames as PNG files.
                Process p1 = KtPacks.command(getContext(), KtPacks.ffmpegBin(getContext()), KtGifPackPlan.stage1(frames, work.getAbsolutePath())).redirectErrorStream(true).start(); gifJobs.put(id, p1);
                StringBuilder log = new StringBuilder();
                try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(p1.getInputStream()))) { for (String l; (l = r.readLine()) != null; ) { if (log.length() < 40000) log.append(l).append('\n'); } }
                int c1 = p1.waitFor(); gifJobs.remove(id);
                if (gifCancelled.contains(id)) { res.put("code", 255); res.put("cancelled", true); res.put("log", "cancelled"); call.resolve(res); return; }
                java.util.List<String> names = KtGifPackPlan.frames(work.list());
                if (c1 != 0 || names.isEmpty()) { res.put("code", 1); res.put("log", names.isEmpty() ? "no frame decoded" : log.substring(Math.max(0, log.length() - 600))); call.resolve(res); return; }
                // Stage 2: the add-on's program on them, in the work folder.
                Process p2 = KtPacks.gifCommand(getContext(), flags, names, work).start(); gifJobs.put(id, p2);
                StringBuilder log2 = new StringBuilder(); long last = 0;
                try (java.io.InputStream in = p2.getInputStream()) {
                    StringBuilder line = new StringBuilder(); int ch;
                    while ((ch = in.read()) >= 0) {
                        if (ch == '\n' || ch == '\r') { if (line.length() > 0) { String l = line.toString(); if (log2.length() < 20000) log2.append(l).append('\n'); int[] pr = KtGifPackPlan.progress(l); long now = System.currentTimeMillis(); if (pr != null && now - last > 300) { last = now; JSObject ev = new JSObject(); ev.put("id", id); ev.put("time", (double) pr[0] / pr[1]); ev.put("stage", "gif"); notifyListeners("ffmpegProgress", ev); } line.setLength(0); } }
                        else if (line.length() < 4096) line.append((char) ch);
                    }
                }
                int c2 = p2.waitFor(); gifJobs.remove(id);
                if (gifCancelled.contains(id) || c2 != 0 || !out.isFile() || out.length() == 0) {
                    out.delete();
                    if (gifCancelled.contains(id)) { res.put("code", 255); res.put("cancelled", true); res.put("log", "cancelled"); }
                    else { String[] ls = log2.toString().trim().split("\n"); res.put("code", 1); res.put("log", ls.length > 0 && !ls[ls.length - 1].isEmpty() ? ls[ls.length - 1] : "the add-on failed (" + c2 + ")"); }
                    call.resolve(res); return;
                }
                res.put("code", 0); res.put("out", outPath); res.put("bytes", out.length()); res.put("frames", names.size()); res.put("encoder", "addon"); call.resolve(res);
            } catch (Throwable e) { out.delete(); res.put("code", 1); res.put("log", String.valueOf(e.getMessage())); call.resolve(res); }
            finally { gifJobs.remove(id); gifCancelled.remove(id); KtPacks.removeTree(work); }
        });
    }
    /** (0.28) A GIF by the app's own encoder — KtGifRun: ffmpeg's raw frames, from the page's plan, into the Rust core.
     *  { id, args, out, w, h, fps, quality, motion?, lossy?, fast?, loop } → { code, log, out, bytes, frames, encoder,
     *  cancelled }; ffmpegProgress { id, time } meanwhile; «no-core» (127) on an APK without the core: the page then
     *  uses ffmpeg's own palette. */
    @PluginMethod public void gifMake(PluginCall call) {
        final String id = call.getString("id", ""); final java.util.List<String> args = new java.util.ArrayList<>(); final KtGifRun.Ask a = new KtGifRun.Ask();
        try {
            JSArray l = call.getArray("args"); for (int i = 0; i < l.length(); i++) args.add(l.getString(i)); if (!KtGifRun.toPipe(args)) throw new Exception("args");
            JSObject d = call.getData(); a.out = call.getString("out", ""); a.w = d.optInt("w", 0); a.h = d.optInt("h", 0); a.fpsMilli = Math.round(d.optDouble("fps", 12) * 1000); a.quality = call.getString("quality", "balanced");
            a.motion = d.isNull("motion") ? null : (Integer) d.optInt("motion"); a.lossy = d.isNull("lossy") ? null : (Integer) d.optInt("lossy"); a.fast = d.optBoolean("fast", false); a.loop = d.optInt("loop", 0);
        } catch (Exception e) { call.reject("args"); return; }
        gifCancelled.remove(id);
        bg.execute(() -> {
            JSObject res = new JSObject(); final long[] last = { 0 }; final double fps = a.fpsMilli / 1000.0;
            try {
                KtGifRun.Result r = KtGifRun.run(KtPacks.command(getContext(), KtPacks.ffmpegBin(getContext()), args), a, () -> gifCancelled.contains(id), (p) -> gifJobs.put(id, p),
                    (n) -> { long now = System.currentTimeMillis(); if (now - last[0] >= 300) { last[0] = now; JSObject ev = new JSObject(); ev.put("id", id); ev.put("time", n / fps); notifyListeners("ffmpegProgress", ev); } });
                res.put("code", r.code); res.put("log", r.log); res.put("cancelled", r.cancelled); if (r.code == 0) { res.put("out", a.out); res.put("bytes", r.bytes); res.put("frames", r.frames); res.put("encoder", "kt-gif"); }
            } catch (Throwable e) { res.put("code", 1); res.put("log", String.valueOf(e.getMessage())); }
            finally { gifJobs.remove(id); gifCancelled.remove(id); }
            call.resolve(res);
        });
    }
    @PluginMethod public void gifPackCancel(PluginCall call) { String id = call.getString("id", ""); gifCancelled.add(id); Process p = gifJobs.remove(id); if (p != null) p.destroyForcibly(); call.resolve(); }
    @PluginMethod public void packCancel(PluginCall call) { java.util.concurrent.atomic.AtomicBoolean c = packJobs.get(call.getString("name", "")); if (c != null) c.set(true); call.resolve(); }
    @PluginMethod public void packRemove(PluginCall call) { bg.execute(() -> { KtPacks.remove(getContext(), call.getString("name", "")); call.resolve(); }); }

    /* ---------- requests for the add-ons (past the page's CORS), with the WebView's identity and cookies ---------- */
    @PluginMethod public void httpRequest(PluginCall call) {
        final String urlStr = call.getString("url", ""); final String method = call.getString("method", "GET"); final String body = call.getString("body", null);
        final JSObject headers = call.getObject("headers", new JSObject()); final boolean binary = Boolean.TRUE.equals(call.getBoolean("binary", false));
        // (The plugin proxy's limits: a 3xx handed back as it is — the page checks each hop's host before the next —, and
        // the body read only up to maxBytes, the rest never downloaded.)
        final boolean noRedirect = Boolean.TRUE.equals(call.getBoolean("noRedirect", false));
        final long maxBytes = call.getData().has("maxBytes") ? Math.max(0L, call.getData().optLong("maxBytes", 0L)) : 0L;
        // (`isolated`: third-party code's request — the WebView's cookies neither sent nor written to.)
        final boolean isolated = Boolean.TRUE.equals(call.getBoolean("isolated", false));
        bg.execute(() -> {
            try {
                // With DNS over HTTPS on, the connection goes to the address the resolver gave and redirects are
                // followed here, each by its own name — the way the system's client does: never from https down to
                // http (the 3xx handed back), credentials not carried to another host, a 303 (and a POST's 301/302)
                // gone on as GET without the body.
                URL at = new URL(urlStr); HttpURLConnection conn; int code; int hop = 0;
                String verb = method; boolean sendBody = body != null; boolean otherHost = false;
                while (true) {
                    conn = KrDoh.open(at); if (noRedirect) conn.setInstanceFollowRedirects(false); else if (!KrDoh.on()) conn.setInstanceFollowRedirects(true);
                    conn.setRequestMethod(verb); conn.setConnectTimeout(20000); conn.setReadTimeout(60000);
                    boolean hasUa = false; Iterator<String> it = headers.keys();
                    while (it.hasNext()) {
                        String k = it.next(); if (k.equalsIgnoreCase("accept-encoding")) continue;
                        if (otherHost && (k.equalsIgnoreCase("authorization") || k.equalsIgnoreCase("proxy-authorization") || k.equalsIgnoreCase("cookie"))) continue;
                        if (!sendBody && (k.equalsIgnoreCase("content-type") || k.equalsIgnoreCase("content-length"))) continue;
                        conn.setRequestProperty(k, headers.getString(k)); if (k.equalsIgnoreCase("user-agent")) hasUa = true;
                    }
                    if (!hasUa) { try { conn.setRequestProperty("User-Agent", android.webkit.WebSettings.getDefaultUserAgent(getContext())); } catch (Exception ignored) {} }
                    if (!isolated) { try { String ck = android.webkit.CookieManager.getInstance().getCookie(at.toString()); if (ck != null && !ck.isEmpty() && (otherHost || (!headers.has("cookie") && !headers.has("Cookie")))) conn.setRequestProperty("Cookie", ck); } catch (Exception ignored) {} }
                    if (sendBody) { conn.setDoOutput(true); try (java.io.OutputStream os = conn.getOutputStream()) { os.write(Boolean.TRUE.equals(call.getBoolean("bodyBase64", false)) ? android.util.Base64.decode(body, android.util.Base64.DEFAULT) : body.getBytes(java.nio.charset.StandardCharsets.UTF_8)); } }
                    code = conn.getResponseCode();
                    String loc = conn.getHeaderField("Location");
                    if (noRedirect || !KrDoh.on() || code < 300 || code >= 400 || loc == null || hop++ >= 9) break;
                    URL next = new URL(at, loc); String scheme = next.getProtocol().toLowerCase(java.util.Locale.ROOT);
                    if (!scheme.equals("https") && !(scheme.equals("http") && at.getProtocol().equalsIgnoreCase("http"))) break;
                    if (!next.getHost().equalsIgnoreCase(at.getHost())) otherHost = true;
                    if (code == 303 || ((code == 301 || code == 302) && verb.equalsIgnoreCase("POST"))) { if (!verb.equalsIgnoreCase("HEAD")) verb = "GET"; sendBody = false; }
                    at = next; conn.disconnect();
                }
                final URL finalUrl = at;
                if (!isolated) { try { java.util.List<String> set = conn.getHeaderFields().get("Set-Cookie"); if (set != null) { android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance(); String where = (KrDoh.on() ? finalUrl : conn.getURL()).toString(); for (String c : set) cm.setCookie(where, c); } } catch (Exception ignored) {} }
                java.io.InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                final long cap = maxBytes > 0 ? Math.min(maxBytes, 50_000_000L) : 50_000_000L; boolean truncated = false;
                if (in != null) { byte[] buf = new byte[1 << 16]; int n; while ((n = in.read(buf)) > 0) { long room = cap - bos.size(); if (n > room) { bos.write(buf, 0, (int) room); truncated = maxBytes > 0; break; } bos.write(buf, 0, n); } }
                if (truncated) { try { in.close(); } catch (Exception ignored) {} conn.disconnect(); }
                byte[] bytes = bos.toByteArray();
                JSObject ret = new JSObject(); ret.put("status", code); ret.put("truncated", truncated); ret.put("url", KrDoh.on() ? finalUrl.toString() : conn.getURL().toString());
                if (binary) ret.put("body", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)); else ret.put("body", new String(bytes, charsetOf(conn.getContentType(), bytes)));
                JSObject hs = new JSObject(); for (java.util.Map.Entry<String, java.util.List<String>> e : conn.getHeaderFields().entrySet()) if (e.getKey() != null && !e.getValue().isEmpty()) hs.put(e.getKey().toLowerCase(), e.getValue().get(0));
                ret.put("headers", hs); call.resolve(ret);
            } catch (javax.net.ssl.SSLException e) {
                // (Refused at the TLS handshake through the resolver's way: asked once more the plain way, kept a day.)
                String host = ""; try { host = new URL(urlStr).getHost(); } catch (Exception ignored) {}
                if (KrDoh.on() && !KrDoh.isDirect(host) && KrDoh.goDirect(host)) { httpRequest(call); return; }
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e);
            } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage(), e); }
        });
    }
    private static java.nio.charset.Charset charsetOf(String contentType, byte[] head) {
        try { if (contentType != null) { java.util.regex.Matcher m = java.util.regex.Pattern.compile("charset=\"?([\\w-]+)", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(contentType); if (m.find()) return java.nio.charset.Charset.forName(m.group(1)); } } catch (Exception ignored) {}
        try { String s = new String(head, 0, Math.min(head.length, 2048), java.nio.charset.StandardCharsets.ISO_8859_1); java.util.regex.Matcher m = java.util.regex.Pattern.compile("<meta[^>]+charset=[\"']?([\\w-]+)", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(s); if (m.find()) return java.nio.charset.Charset.forName(m.group(1)); } catch (Exception ignored) {}
        return java.nio.charset.StandardCharsets.UTF_8;
    }

    @SuppressWarnings("unused") private static Iterator<String> keys(JSONObject o) { return o.keys(); }
    @SuppressWarnings("unused") static DocumentFile tree(android.content.Context c, Uri u) { return DocumentFile.fromTreeUri(c, u); }
}
