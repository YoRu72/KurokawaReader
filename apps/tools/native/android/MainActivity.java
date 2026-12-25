package app.kurokawa.tools;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** The player is playing and the floating window is wanted when the app is left (set by the page). */
    /** When Android last ended the page's renderer (0: not since the app started) and whether it crashed: the page loaded
     *  again asks once (KtPlugin.pageRestored) and brings the reader back where he was. */
    static volatile long renderGoneAt = 0; static volatile boolean renderGoneCrash = false;
    static volatile boolean pipAuto = false; static volatile int pipW = 16, pipH = 9;
    /** The floating window shows its buttons (back, play or pause, on) and whether the video plays now. */
    static volatile boolean pipActions = false, pipPlaying = false;
    /** Where the picture is in the window (x, y, w, h px; null unknown): the floating window's source-rect hint. */
    static volatile int[] pipRect = null;
    private android.content.BroadcastReceiver pipReceiver;
    /** The player is up on screen (set by the page, KtPlugin.playerKeys): the volume keys move its own volume card, not
     *  Android's panel (REX Player's way). Not while the picture floats. */
    static volatile boolean playerKeys = false;
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent e) {
        Integer d = KtPlayerIn.volumeKey(e.getKeyCode(), e.getAction(), playerKeys && !(android.os.Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode()));
        if (d == null) return super.dispatchKeyEvent(e);
        if (d != 0) try { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('ktvolkey',{detail:" + d + "}))", null); } catch (Throwable ignored) {}
        return true;
    }
    // (Android 12 and later enter by themselves from the params; before that, leaving the app is the cue.)
    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (pipAuto && android.os.Build.VERSION.SDK_INT >= 26 && android.os.Build.VERSION.SDK_INT < 31) { try { enterPictureInPictureMode(KtPlugin.pipParamsFor(this, pipW, pipH)); } catch (Throwable ignored) {} }
    }
    // (The app left — another app in front, the screen off, the floating window closed —: told to the page, which pauses
    // the video unless playing on in the background was chosen. A floating window that still shows is not «left».)
    @Override public void onStop() {
        super.onStop();
        try { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('ktleft'))", null); } catch (Throwable ignored) {}
    }
    @Override public void onPictureInPictureModeChanged(boolean on, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(on, cfg);
        // (The window's buttons heard only while it floats; each told to the page as «ktpipaction».)
        try {
            if (on && pipReceiver == null) {
                pipReceiver = new android.content.BroadcastReceiver() { @Override public void onReceive(android.content.Context c, Intent i) {
                    String act = i.getStringExtra("act"); if (act == null || !act.matches("toggle|back|fwd")) return;
                    try { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('ktpipaction',{detail:'" + act + "'}))", null); } catch (Throwable ignored) {}
                } };
                android.content.IntentFilter f = new android.content.IntentFilter(KtPlugin.PIP_ACTION);
                if (android.os.Build.VERSION.SDK_INT >= 33) registerReceiver(pipReceiver, f, 4 /* Context.RECEIVER_NOT_EXPORTED */); else registerReceiver(pipReceiver, f);
            } else if (!on && pipReceiver != null) { unregisterReceiver(pipReceiver); pipReceiver = null; }
        } catch (Throwable ignored) {}
        try { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('ktpip',{detail:" + on + "}))", null); } catch (Throwable ignored) {}
    }
    /** Whether this start is Android opening again what it had ended (KtPlugin.revived; told once). */
    static volatile boolean revived;
    /** A place asked for from the app's held icon, until the page takes it. */
    static volatile String go;
    @Override public void onCreate(Bundle savedInstanceState) {
        catchCrashes(getApplicationContext());
        noteLastExit(getApplicationContext());
        registerPlugin(KtPlugin.class);
        // (Android ended the app in the background and opens it again as it was: the page asks, and goes back to where it was.)
        // (Not after the page's own crash: src/ui/restore.ts decides then, so that a page that crashes is not opened over and over.)
        revived = savedInstanceState != null && !(renderGoneAt > 0 && renderGoneCrash);
        super.onCreate(savedInstanceState);
        if (android.os.Build.VERSION.SDK_INT >= 34) try { backs = new KtBack(this, getBridge().getWebView()); } catch (Throwable ignored) {}
        // The page's renderer ending (a crash or Android reclaiming its memory) would take the whole app with it:
        // written down, and the page loaded again instead.
        try {
            getBridge().setWebViewClient(new com.getcapacitor.BridgeWebViewClient(getBridge()) {
                @Override public boolean onRenderProcessGone(android.webkit.WebView view, android.webkit.RenderProcessGoneDetail detail) {
                    note(getApplicationContext(), "the page's renderer ended (" + (detail != null && detail.didCrash() ? "crashed" : "stopped by Android to free memory") + ")");
                    renderGoneCrash = detail != null && detail.didCrash(); renderGoneAt = System.currentTimeMillis();
                    // (mpv stopped and its view let go: no page is left to stop it — its sound played on unseen.)
                    try { KtMpv.get().close(); } catch (Throwable ignored) {}
                    try { recreate(); } catch (Throwable ignored) {}
                    return true;
                }
            });
        } catch (Throwable ignored) {}
        // (Only a fresh launch hands its intent over. Made again — after the renderer ended, or with saved state after
        // Android ended the process — or opened from Recents, the activity gets back the intent that first started it,
        // already handled then: a magnet's sheet, shared files or a video would otherwise come back each time.)
        if (savedInstanceState == null && (getIntent() == null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0)) handOver(getIntent());
    }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); handOver(intent); }
    // (Whether the app's window is in front: an install's confirm screen can only be opened then — KtApk.front.)
    @Override public void onResume() { super.onResume(); KtApk.front(this, true); KtNotify.front = true; KtChapterLook.front(); if (backs != null) ((KtBack) backs).front(); }
    /** The Back gesture followed (KtBack; Android 14 and later, held as a plain object so that older ones never look the class up). */
    private Object backs;
    @Override public void onPause() { KtApk.front(this, false); KtNotify.front = false; super.onPause(); }

    /** A magnet or a .torrent opened with the app, or a link shared to it: handed to the page as #/open?u=… */
    private void handOver(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction(); String u = null;
        if ("android.intent.action.INSTALL_PACKAGE".equals(action) && intent.getData() != null) { handApp(intent.getData()); return; }
        if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
            Uri d = intent.getData();
            // (One of the app's own notices, or a button of it: the page takes it — KtNotify.)
            if (KtNotify.pressed(this, d, null)) return;
            // (An app to install, opened with «Kurokawa Installer» from a file manager or a browser: copied here and
            // shown in the app's installer — what it is, its parts, then installed.)
            if (isAppFile(intent, d)) { handApp(d); return; }
            // (From the floating translator's menu or its tile: its page in the app.)
            // (A folder pinned to the home screen: the Files page at it. The query is passed on still encoded: the page
            // reads it with URLSearchParams, so a decoded «&» or «+» in a folder's name would cut or change the path.)
            if ("kurokawatools".equals(d.getScheme()) && "files".equals(d.getHost())) { final String q = d.getEncodedQuery() == null ? "" : d.getEncodedQuery(); if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash=" + org.json.JSONObject.quote("#/files?" + q), null), 400); return; }
            // (The app's icon held — res/xml/shortcuts.xml —: add a download, continue watching, search, the files. Kept until the
            // page takes it: a page still starting asks for it — KtPlugin.revived —, one already open is told.)
            // (A title's own — go/play/… of the widget and the icon's newest — goes on below, to the page: src/home/go.ts.)
            if ("kurokawatools".equals(d.getScheme()) && "go".equals(d.getHost()) && String.valueOf(d.getPath()).matches("/(add|continue|find|files)")) {
                final String p = d.getPath(); go = p;
                if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> { if (go != null) getBridge().getWebView().evaluateJavascript("window.__KT_GO__&&window.__KT_GO__('" + p + "')", (r) -> { if ("true".equals(r)) go = null; }); }, 300);
                return;
            }
            // (Another app asked for a file and chose this app — KtPickActivity —: the Files page as a picker.)
            if ("kurokawatools".equals(d.getScheme()) && "pick".equals(d.getHost())) { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/pick?t=" + System.currentTimeMillis() + "'", null), 400); return; }
            // (A file, files or a folder handed in by another app through one of the «Open with» entries — KtOpenActivity —:
            // the page's own place for them, #/open?kind=…&id=…)
            if ("kurokawatools".equals(d.getScheme()) && "open".equals(d.getHost())) { final String q = d.getEncodedQuery() == null ? "" : d.getEncodedQuery(); if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash=" + org.json.JSONObject.quote("#/open?" + q + "&t=" + System.currentTimeMillis()), null), 400); return; }
            if ("kurokawatools".equals(d.getScheme()) && "screen".equals(d.getHost())) { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/screen'", null), 400); return; }
            // (A video or a sound file opened with «Kurokawa Player»: straight into the player, with what the caller
            // says — where to start, the title, subtitles, headers (MX Player's extras) —, the position handed back.)
            // (Announced at once — the page's own opening screen of the player, nothing else first —, kept until the page
            // takes it: KtHanded.)
            if (isMedia(intent, d)) { KtHanded.soon(intent.hasExtra("title") ? intent.getStringExtra("title") : nameOf(d)); tellHanded(); handMedia(intent, d); return; }
            // (A link that adds a manifest add-on, or a repository of extensions: handed to the page, which asks before
            // installing anything.)
            if ("magnet".equals(d.getScheme()) || "http".equals(d.getScheme()) || "https".equals(d.getScheme()) || ("kurokawatools".equals(d.getScheme()) && ("addon".equals(d.getHost()) || "title".equals(d.getHost()) || "repo".equals(d.getHost()) || "go".equals(d.getHost()))) || (d.isHierarchical() && "add-repo".equals(d.getHost()))) u = d.toString();
            else if ("content".equals(d.getScheme()) || "file".equals(d.getScheme())) {
                u = readTorrent(d);
                // (Not a torrent after all — a file manager calls many files «octet-stream», a subtitle among them —:
                // kept for the Files page to save, as a shared file is, never read as a torrent.)
                if (u == null) { java.util.List<Uri> one = new java.util.ArrayList<>(); one.add(d); KtPlugin.sharedIn(one); if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/files?save=1'", null), 400); return; }
            }
        } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            // (Files shared to «Save to device» — the alias .KtSave — or anything shared that is not a torrent: kept for
            // the Files page to save where the reader chooses.)
            boolean toSave = intent.getComponent() != null && intent.getComponent().getClassName().endsWith("KtSave");
            java.util.List<Uri> us = new java.util.ArrayList<>();
            if (Intent.ACTION_SEND_MULTIPLE.equals(action)) { java.util.ArrayList<Uri> l = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) us.addAll(l); }
            else { Uri s = intent.getParcelableExtra(Intent.EXTRA_STREAM); if (s != null) us.add(s); }
            // (To «Share over Wi-Fi» — the alias .KtSend: the Files page opens its sheet with them.)
            if (intent.getComponent() != null && intent.getComponent().getClassName().endsWith("KtSend")) { KtPlugin.sharedIn(us); if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/files?save=wifi&t=" + System.currentTimeMillis() + "'", null), 400); return; }
            if (toSave || us.size() > 1 || (us.size() == 1 && !isTorrentLike(intent, us.get(0)))) {
                if (us.isEmpty()) { String text = intent.getStringExtra(Intent.EXTRA_TEXT); if (text != null) u = text.trim(); }
                else { KtPlugin.sharedIn(us); if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/files?save=1'", null), 400); return; }
            } else if (!us.isEmpty()) { u = readTorrent(us.get(0)); if (u == null) { KtPlugin.sharedIn(us); if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/files?save=1'", null), 400); return; } }
            else { String text = intent.getStringExtra(Intent.EXTRA_TEXT); if (text != null) u = text.trim(); }
        }
        if (u == null) return;
        // (A link shared to «Open in the browser», the alias .KtBrowserShare: main.ts ask() opens it there, with the browser's words and colours.)
        if (intent.getComponent() != null && intent.getComponent().getClassName().endsWith("KtBrowserShare")) u = "browse:" + u;
        final String link = u;
        if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/open?u='+encodeURIComponent(" + org.json.JSONObject.quote(link) + ")", null), 400);
    }
    private boolean isTorrentLike(Intent intent, Uri d) {
        String type = intent.getType(); if (type != null && type.contains("bittorrent")) return true;
        try { String t = getContentResolver().getType(d); if (t != null && t.contains("bittorrent")) return true; } catch (Throwable ignored) {}
        return nameOf(d).toLowerCase(java.util.Locale.ROOT).endsWith(".torrent");
    }
    private boolean isMedia(Intent intent, Uri d) {
        String type = intent.getType(); if (type == null) try { type = getContentResolver().getType(d); } catch (Throwable ignored) {}
        // (Android names every «.ts» «video/mp2t», TypeScript sources too: those are read first, whoever was chosen.)
        boolean local = "content".equals(d.getScheme()) || "file".equals(d.getScheme());
        if (local && ("video/mp2t".equals(type) || nameOf(d).toLowerCase(java.util.Locale.ROOT).endsWith(".ts"))) return isMpegTs(d);
        if (intent.getComponent() != null && intent.getComponent().getClassName().endsWith("KtPlayer")) return true;
        if (type != null && (type.startsWith("video/") || type.startsWith("audio/") || type.contains("mpegurl"))) return true;
        String n = nameOf(d).toLowerCase(java.util.Locale.ROOT); if ("magnet".equals(d.getScheme())) return false;
        return n.matches(".*\\.(mkv|mp4|m4v|webm|avi|mov|m2ts|mts|flv|wmv|3gp|mp3|m4a|flac|ogg|opus|wav|aac|m3u8)$");
    }
    /** MPEG-TS: the sync byte 0x47 at the start of each 188-byte packet (or each 192-byte one, M2TS), twice at least —
     *  the same test as src/views/openWithLogic.ts sniffTs. */
    static boolean looksMpegTs(byte[] b, int n) {
        if (n >= 189 && b[0] == 0x47 && b[188] == 0x47 && (n < 377 || b[376] == 0x47)) return true;
        return n >= 197 && b[4] == 0x47 && b[196] == 0x47 && (n < 389 || b[388] == 0x47);
    }
    private boolean isMpegTs(Uri d) {
        try (java.io.InputStream in = getContentResolver().openInputStream(d)) {
            if (in == null) return false; byte[] b = new byte[400]; int got = 0, r; while (got < b.length && (r = in.read(b, got, b.length - got)) > 0) got += r;
            return looksMpegTs(b, got);
        } catch (Throwable e) { return false; }
    }
    /** Launched to play something: the activity ends when the player closes, its position handed to the caller. */
    static volatile boolean playingForCaller = false;
    private void handMedia(Intent intent, Uri d) { handMedia(intent, d, 0); }
    private void handMedia(Intent intent, Uri d, int tries) {
        // (The engine and the page come up a moment after a cold start: waited for, a little at a time.)
        if ((KtPlugin.engineIfAny() == null || getBridge() == null || getBridge().getWebView() == null) && tries < 20) { new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> handMedia(intent, d, tries + 1), 300); return; }
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            String url = d.toString();
            if ("content".equals(d.getScheme())) url = KtPlugin.engineIfAny() != null ? KtPlugin.engineIfAny().stream().contentUrl(d.toString()) : url;
            else if ("file".equals(d.getScheme())) { o.put("path", d.getPath()); url = KtPlugin.engineIfAny() != null ? KtPlugin.engineIfAny().stream().fileUrl(d.getPath()) : url; }
            o.put("url", url); o.put("name", intent.hasExtra("title") ? intent.getStringExtra("title") : nameOf(d));
            if (intent.hasExtra("position")) o.put("position", intent.getIntExtra("position", 0) / 1000.0);
            if (intent.hasExtra("return_result")) playingForCaller = true; if (getCallingActivity() != null) playingForCaller = true;
            String[] hs = intent.getStringArrayExtra("headers"); if (hs != null && hs.length >= 2) { org.json.JSONObject h = new org.json.JSONObject(); for (int i = 0; i + 1 < hs.length; i += 2) h.put(hs[i], hs[i + 1]); o.put("headers", h); }
            // (LIB-12: a whole folder or episode list handed in — MX Player's «video_list» and «video_list.name», as Uris
            // or strings —: the player's queue, starting at the one asked for.)
            KtPlayerIn.Queue q = KtPlayerIn.queue(videoList(intent), names(intent, "video_list.name"), d.toString());
            if (q != null) { org.json.JSONArray a = new org.json.JSONArray(); for (int i = 0; i < q.urls.length; i++) { Uri u = Uri.parse(q.urls[i]); org.json.JSONObject it = new org.json.JSONObject(); String uu = q.urls[i];
                    if ("content".equals(u.getScheme()) && KtPlugin.engineIfAny() != null) uu = KtPlugin.engineIfAny().stream().contentUrl(q.urls[i]); else if ("file".equals(u.getScheme()) && KtPlugin.engineIfAny() != null) { it.put("path", u.getPath()); uu = KtPlugin.engineIfAny().stream().fileUrl(u.getPath()); }
                    it.put("url", i == q.at ? url : uu); it.put("name", i == q.at ? o.optString("name", "") : q.names[i]); a.put(it); }
                // (The one asked for not among them: it plays first, the list after it — none of the list's lost.)
                if (q.at < 0) { org.json.JSONArray b = new org.json.JSONArray(); org.json.JSONObject cur = new org.json.JSONObject(); cur.put("url", url); cur.put("name", o.optString("name", "")); if (o.has("path")) cur.put("path", o.optString("path")); b.put(cur); for (int i = 0; i < a.length(); i++) b.put(a.get(i)); a = b; }
                o.put("playlist", a); }
            android.os.Parcelable[] subs = intent.getParcelableArrayExtra("subs"); if (subs != null) { org.json.JSONArray a = new org.json.JSONArray(); for (android.os.Parcelable p : subs) if (p instanceof Uri) { Uri su = (Uri) p; a.put("content".equals(su.getScheme()) && KtPlugin.engineIfAny() != null ? KtPlugin.engineIfAny().stream().contentUrl(su.toString()) : su.toString()); } o.put("subs", a); }
            KtHanded.ready(o.toString()); tellHanded();
        } catch (Exception e) { android.util.Log.w("KtMain", "media", e); KtHanded.gone(); tellHanded(); }
    }
    /** «video_list» as addresses: a list or an array of Uris, or of strings. */
    @SuppressWarnings("deprecation") private static String[] videoList(Intent i) {
        java.util.List<String> out = new java.util.ArrayList<>();
        try { java.util.ArrayList<android.os.Parcelable> l = i.getParcelableArrayListExtra("video_list"); if (l != null) for (android.os.Parcelable p : l) if (p instanceof Uri) out.add(p.toString()); } catch (Throwable ignored) {}
        if (out.isEmpty()) try { android.os.Parcelable[] l = i.getParcelableArrayExtra("video_list"); if (l != null) for (android.os.Parcelable p : l) if (p instanceof Uri) out.add(p.toString()); } catch (Throwable ignored) {}
        if (out.isEmpty()) { String[] s = names(i, "video_list"); if (s != null) return s; }
        return out.isEmpty() ? null : out.toArray(new String[0]);
    }
    /** A string list extra, whichever way it was put (strings or char sequences, an array or a list). */
    private static String[] names(Intent i, String key) {
        try { String[] a = i.getStringArrayExtra(key); if (a != null) return a; } catch (Throwable ignored) {}
        try { java.util.ArrayList<String> l = i.getStringArrayListExtra(key); if (l != null) return l.toArray(new String[0]); } catch (Throwable ignored) {}
        try { CharSequence[] c = i.getCharSequenceArrayExtra(key); if (c != null) { String[] r = new String[c.length]; for (int k = 0; k < c.length; k++) r[k] = c[k] == null ? null : c[k].toString(); return r; } } catch (Throwable ignored) {}
        return null;
    }
    /** The page told to take what KtHanded holds (a page not listening yet takes it at its start instead). */
    private void tellHanded() { try { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('kt:handed'))", null); } catch (Throwable ignored) {} }
    /** The player closed: the position and the length to whoever asked (MX Player's result), the activity ended. */
    void playerDone(long positionMs, long durationMs, String endBy) {
        if (!playingForCaller) return; playingForCaller = false;
        Intent r = new Intent("app.kurokawa.tools.player.result"); r.putExtra("position", (int) positionMs); r.putExtra("duration", (int) durationMs); r.putExtra("end_by", endBy);
        setResult(RESULT_OK, r); runOnUiThread(this::finish);
    }
    private boolean isAppFile(Intent intent, Uri d) {
        // (Only a real file can be an app to install: the app's own links — kurokawatools://pick, files, open,
        // screen — have no name, and a nameless link must never be read as «app.apk».)
        String sc = d.getScheme(); if (!"content".equals(sc) && !"file".equals(sc)) return false;
        String type = intent.getType(); if (type == null) try { type = getContentResolver().getType(d); } catch (Throwable ignored) {}
        if ("application/vnd.android.package-archive".equals(type)) return true;
        if (intent.getComponent() != null && intent.getComponent().getClassName().endsWith("KtInstaller")) return true;
        String n = nameOf(d).toLowerCase(java.util.Locale.ROOT); return n.endsWith(".apk") || n.endsWith(".apks") || n.endsWith(".xapk") || n.endsWith(".apkm");
    }
    private String nameOf(Uri d) {
        String n = null;
        try (android.database.Cursor c = getContentResolver().query(d, new String[] { android.provider.OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst()) n = c.getString(0); } catch (Throwable ignored) {}
        if (n == null) n = d.getLastPathSegment(); if (n == null) n = "app.apk"; return n.replaceAll(".*/", "");
    }
    /** The app file (a file path as it is; anything else copied to the app's cache) handed to the page's installer. */
    private void handApp(Uri d) {
        new Thread(() -> {
            String path = null;
            try {
                if ("file".equals(d.getScheme())) path = d.getPath();
                else {
                    String n = nameOf(d); if (!n.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(apk|apks|xapk|apkm)$")) n = n + ".apk";
                    java.io.File dir = new java.io.File(getCacheDir(), "kt-install"); dir.mkdirs(); java.io.File[] old = dir.listFiles(); if (old != null) for (java.io.File f : old) if (System.currentTimeMillis() - f.lastModified() > 86400000L) f.delete();
                    java.io.File out = new java.io.File(dir, n);
                    try (java.io.InputStream in = getContentResolver().openInputStream(d); java.io.OutputStream os = new java.io.FileOutputStream(out)) { byte[] b = new byte[1 << 20]; int r; while ((r = in.read(b)) > 0) os.write(b, 0, r); }
                    path = out.getAbsolutePath();
                }
            } catch (Throwable e) { note(this, "install hand-over: " + e); }
            final String p = path; if (p == null) return;
            runOnUiThread(() -> { if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().postDelayed(() -> getBridge().getWebView().evaluateJavascript("location.hash='#/install?p='+encodeURIComponent(" + org.json.JSONObject.quote(p) + ")", null), 400); });
        }, "kt-install-handover").start();
    }
    /** A line added to the crash file the page shows next time. */
    static void note(android.content.Context c, String what) {
        try { java.io.File f = new java.io.File(new java.io.File(c.getFilesDir(), "kt"), "crash.txt"); f.getParentFile().mkdirs();
            String head = "time: " + new java.util.Date() + "\nandroid: " + android.os.Build.VERSION.RELEASE + " (" + android.os.Build.VERSION.SDK_INT + ") " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + "\n";
            try (java.io.FileOutputStream o = new java.io.FileOutputStream(f, true)) { o.write((head + what + "\n\n").getBytes(java.nio.charset.StandardCharsets.UTF_8)); } } catch (Throwable ignored) {}
    }
    /** What Android recorded of the app's last end, when it was not the user's doing (a crash in native code —
     *  the torrent engine's —, not answering, memory), written down at once: the page may not live long enough
     *  to ask for it if the same thing happens again. */
    static void noteLastExit(android.content.Context c) {
        if (android.os.Build.VERSION.SDK_INT < 30) return;
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) c.getSystemService(android.content.Context.ACTIVITY_SERVICE);
            java.util.List<android.app.ApplicationExitInfo> l = am.getHistoricalProcessExitReasons(c.getPackageName(), 0, 5);
            android.content.SharedPreferences sp = c.getSharedPreferences("kt", android.content.Context.MODE_PRIVATE); long seen = sp.getLong("exitSeen", 0); long newest = seen; long prevStart = sp.getLong("startAt", 0), newestBad = 0; boolean quick = false;
            String[] names = { "unknown", "exit self", "signaled", "low memory", "crash", "native crash", "not responding (ANR)", "initialization failure", "permission change", "excessive resource use", "user requested", "user stopped", "dependency died", "other", "freezer", "package state change", "package updated" };
            StringBuilder sb = new StringBuilder();
            for (android.app.ApplicationExitInfo x : l) {
                int why = x.getReason(); long at = x.getTimestamp(); if (at <= seen) continue; newest = Math.max(newest, at);
                boolean bad = why == android.app.ApplicationExitInfo.REASON_CRASH || why == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE || why == android.app.ApplicationExitInfo.REASON_ANR || why == android.app.ApplicationExitInfo.REASON_LOW_MEMORY || why == android.app.ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE || why == android.app.ApplicationExitInfo.REASON_INITIALIZATION_FAILURE || why == android.app.ApplicationExitInfo.REASON_SIGNALED;
                // (Signals: only a crash's — a bad memory read, an abort, a bus or arithmetic fault, an illegal
                // instruction. SIGINT, SIGTERM, SIGKILL and SIGHUP are sent from outside: Android or the phone's power
                // manager closing the app, an update replacing it, the app swiped away. Not crashes: not told, not counted.)
                if (why == android.app.ApplicationExitInfo.REASON_SIGNALED) { int sig = x.getStatus(); if (sig != 4 && sig != 5 && sig != 6 && sig != 7 && sig != 8 && sig != 11 && sig != 31) bad = false; }
                if (!bad) continue;
                // (Low memory and heavy use are Android's choice, not the app ending by itself: told, not counted.)
                boolean counts = why != android.app.ApplicationExitInfo.REASON_LOW_MEMORY && why != android.app.ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE;
                sb.append("android says: ").append(why < names.length ? names[why] : String.valueOf(why)).append(" at ").append(new java.util.Date(at)).append(x.getDescription() != null ? " — " + x.getDescription() : "").append(" (process ").append(x.getProcessName()).append(", status ").append(x.getStatus()).append(")\n");
                // (A native crash: Android's record of it read properly — the thread that crashed with its frames, the
                // other threads by name, the last log lines; an ANR's trace is text, its first lines kept.)
                if (why == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE || why == android.app.ApplicationExitInfo.REASON_ANR) {
                    try (java.io.InputStream in = x.getTraceInputStream()) {
                        if (in != null) {
                            byte[] b = KtTombstone.all(in, 4_000_000); String r = why == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE ? KtTombstone.read(b, b.length) : null;
                            if (r != null) sb.append(r).append('\n');
                            else { String text = new String(b, 0, Math.min(b.length, 12000), java.nio.charset.StandardCharsets.UTF_8); String[] ls = text.split("\n"); for (int k = 0; k < Math.min(120, ls.length); k++) sb.append("  ").append(ls[k].replaceAll("[\\p{Cntrl}&&[^\\t]]", "")).append('\n'); }
                        }
                    } catch (Throwable ignored) {}
                }
                // (The app ending this way within a minute and a half of starting: counted; twice in a row, the next
                // start keeps the torrents paused, so the app can be opened and the cause told apart.)
                if (counts && at - prevStart < 90_000 && prevStart > 0 && at >= newestBad) { newestBad = at; quick = true; }
            }
            int count = quick ? sp.getInt("quickCrashes", 0) + 1 : (newest != seen ? 0 : sp.getInt("quickCrashes", 0));
            android.content.SharedPreferences.Editor ed = sp.edit().putInt("quickCrashes", count >= 2 ? 0 : count).putLong("startAt", System.currentTimeMillis());
            if (count >= 2) { ed.putBoolean("safeStart", true); sb.append("\nThe app closed shortly after starting twice in a row: this time the torrents are kept paused. Resume them one by one from Downloads — if the app closes again right after one is resumed, that torrent's download is what ends it.\n"); }
            ed.apply();
            if (newest != seen) sp.edit().putLong("exitSeen", newest).apply();
            if (sb.length() > 0) note(c, sb.toString().trim());
        } catch (Throwable ignored) {}
    }
    private static boolean catching = false;
    /** A crash written down (when, which thread, the stack) before the app goes, for the page to show next time. */
    static void catchCrashes(android.content.Context c) {
        if (catching) return; catching = true;
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        final java.io.File f = new java.io.File(new java.io.File(c.getFilesDir(), "kt"), "crash.txt");
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try { f.getParentFile().mkdirs(); java.io.StringWriter sw = new java.io.StringWriter(); e.printStackTrace(new java.io.PrintWriter(sw));
                String head = "time: " + new java.util.Date() + "\nthread: " + t.getName() + "\nandroid: " + android.os.Build.VERSION.RELEASE + " (" + android.os.Build.VERSION.SDK_INT + ") " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + "\n\n";
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write((head + sw).getBytes(java.nio.charset.StandardCharsets.UTF_8)); } } catch (Throwable ignored) {}
            if (prev != null) prev.uncaughtException(t, e);
        });
    }
    /** A .torrent file as a data: URL the page turns into a task. */
    private String readTorrent(Uri uri) {
        try (java.io.InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; long total = 0;
            while ((n = in.read(b)) > 0) { bo.write(b, 0, n); total += n; if (total > 20_000_000) return null; }
            byte[] all = bo.toByteArray();
            // (A torrent is a bencoded dictionary holding «info»: anything else is not read as one.)
            String head = new String(all, 0, Math.min(all.length, 1 << 20), java.nio.charset.StandardCharsets.ISO_8859_1);
            if (all.length < 20 || all[0] != 'd' || !head.matches("(?s)^d\\d+:.*\\d+:info.*")) return null;
            return "data:application/x-bittorrent;base64," + android.util.Base64.encodeToString(all, android.util.Base64.NO_WRAP);
        } catch (Exception e) { return null; }
    }
}
