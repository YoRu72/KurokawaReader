package app.kurokawa.tools;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

import is.xyz.mpv.MPVLib;

/**
 * The Player add-on's engine on Android, and its only one: mpv (libmpv, as mpv-android and the players built on it use
 * it), shipped in the APK (lib/<abi>/, put there at build time — scripts/mpvpack.py --bundle); the mpv pack only
 * repairs it. Its picture is drawn on a TextureView put behind the app's web view, which
 * turns see-through while it plays, so the player's own controls, gestures and subtitles stay on top as they are.
 * mpv plays what the web view cannot: AC-3, E-AC-3, DTS, TrueHD, HEVC and 10-bit video, every Matroska feature,
 * the subtitles inside the file (ASS drawn by libass). The page drives it with commands and properties and hears
 * back what changed (event «mpv»).
 */
final class KtMpv {
    private static final String TAG = "KtMpv";
    interface Events { void on(JSONObject o); }
    private static KtMpv self;
    static synchronized KtMpv get() { if (self == null) self = new KtMpv(); return self; }

    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile boolean created = false; private android.view.TextureView view; private android.view.Surface surface; private WebView web; private android.graphics.drawable.Drawable webBg; private boolean bgSaved = false; private String pendingUrl; private Events events;
    private String voInUse = "gpu";
    /** (A box of the page — Capture's editor —) the picture drawn over the page in the box's place only, the page left
     *  opaque; else the whole screen under the see-through page (the player). */
    private boolean boxed = false;
    /** The video output was switched off when the surface went (the player closed, the app left): it must be switched
     *  back on with the next surface, a file waiting or not — else the next file plays its sound over a black picture. */
    private boolean voOff = false;
    private void voOn() { if (voOff) { voOff = false; MPVLib.setPropertyString("vo", voInUse); } }

    /** The options a file may set when it opens (src/player/mpvOptions.ts MPV_OPEN_OPTIONS: the same pairs, a test
     *  compares them): the name and the value it goes back to when a file does not send it (null: left as it is;
     *  "=base": the value set when mpv was made). */
    // open-options:begin
    static final String[][] OPEN_OPTIONS = {
        { "aid", "auto" }, { "sid", "auto" }, { "alang", "" }, { "slang", "" }, { "speed", "1" }, { "volume", null }, { "user-agent", "libmpv" }, { "http-header-fields", "" },
        { "hwdec", null }, { "deband", null }, { "vf", "" }, { "video-sync", "audio" }, { "sub-ass-override", "scale" }, { "blend-subtitles", "no" }, { "sub-ass-scale-with-window", "no" },
        { "audio-channels", null }, { "volume-max", "130" },
        { "cache", "=base" }, { "cache-secs", "1000" }, { "demuxer-readahead-secs", "1" }, { "demuxer-max-bytes", "=base" }, { "demuxer-max-back-bytes", "=base" }, { "cache-pause-initial", "=base" }, { "cache-pause-wait", "=base" },
        { "sub-fonts-dir", null }, { "sub-font", null }, { "sub-ass-style-overrides", "Encoding=-1" }, { "sub-font-provider", "auto" },
        { "sub-use-margins", "no" }, { "sub-ass-force-margins", "no" }, { "sub-pos", "100" },
        { "sub-fps", "0" },
        { "sub-scale", null }, { "sub-color", null }, { "sub-border-color", null }, { "sub-border-size", null }, { "sub-back-color", null }, { "sub-border-style", null }, { "sub-shadow-offset", null },
        { "sub-bold", null }, { "sub-italic", null }, { "secondary-sub-pos", null }, { "secondary-sub-scale", null }, { "sub-align-x", null }, { "sub-spacing", null }, { "sub-vsfilter-bidi-compat", null }, { "sub-codepage", null },
    };
    // open-options:end
    private final java.util.Map<String, String> base = new java.util.HashMap<>();
    private volatile long logSecond = 0; private volatile int logCount = 0;
    private final java.util.Map<String, String> early = new java.util.LinkedHashMap<>();

    /** The repair pack's libraries (fetched when the APK's own are missing or do not load). */
    static File libDir(android.content.Context ctx) { return new File(KtPacks.dir(ctx, "mpv"), "usr/lib"); }
    /** mpv's libraries in the APK, extracted on install (useLegacyPackaging). */
    static boolean bundled(android.content.Context ctx) { File d = new File(ctx.getApplicationInfo().nativeLibraryDir); return new File(d, "libmpv.so").isFile() && new File(d, "libplayer.so").isFile(); }
    static boolean available(android.content.Context ctx) { return why(ctx) == null; }
    /** Null once mpv's libraries are loaded — the APK's own first, the repair pack's when those are missing or do not
     *  load —, else why not (told to the page, which then offers the pack again). */
    static synchronized String why(android.content.Context ctx) {
        if (MPVLib.isLoaded()) return null;
        String err;
        if (bundled(ctx)) { try { MPVLib.loadBundled(); return null; } catch (Throwable e) { err = "libmpv in the APK: " + e.getMessage(); } }
        else err = "libmpv.so is not in this APK";
        if (KtPacks.installed(ctx, "mpv") != null && libDir(ctx).isDirectory()) { try { MPVLib.load(libDir(ctx)); return null; } catch (Throwable e) { err += "; mpv pack: " + e.getMessage(); } }
        return err;
    }

    /** mpv made once for the app's life (its native side allows one), with phone-minded options. */
    /** `opt`: the first open's options — the reader's profile («kt-profile») and Vulkan («kt-vulkan») are taken here, once
     *  (mpv is made once for the app's life: a change applies from the app's next start; KtMpvPure checks both). */
    private void ensure(Activity a, JSONObject opt) {
        if (created) return;
        String no = why(a); if (no != null) throw new IllegalStateException("mpv: " + no);
        MPVLib.create(a.getApplicationContext());
        MPVLib.setOptionString("config", "no");
        MPVLib.setOptionString("profile", KtMpvPure.profile(opt.optString("kt-profile", "fast")));
        MPVLib.setOptionString("vo", voInUse);
        MPVLib.setOptionString("gpu-context", KtMpvPure.gpuContext(opt.optBoolean("kt-vulkan", false), Build.VERSION.SDK_INT, Build.VERSION.SDK_INT >= 24 && a.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_VULKAN_HARDWARE_VERSION, 0x403000)));
        MPVLib.setOptionString("opengl-es", "yes");
        // (Direct MediaCodec output needs the «mediacodec_embed» vo; with the GPU vo it leaves the picture black on many phones while the sound plays. The copying path draws through the GPU — subtitles, filters and all.)
        MPVLib.setOptionString("hwdec", "mediacodec-copy");
        MPVLib.setOptionString("hwdec-codecs", "h264,hevc,mpeg4,mpeg2video,vp8,vp9,av1");
        MPVLib.setOptionString("ao", "audiotrack,opensles");
        MPVLib.setOptionString("audio-set-media-role", "yes");
        MPVLib.setOptionString("input-default-bindings", "no");
        MPVLib.setOptionString("flatten-editions", "yes");
        MPVLib.setOptionString("keep-open", "yes");
        MPVLib.setOptionString("save-position-on-quit", "no");
        MPVLib.setOptionString("osd-level", "0");
        // (Subtitles: libass for the file's own and those added; the page's renderer is left for the ones it draws.)
        MPVLib.setOptionString("sub-auto", "no");
        MPVLib.setOptionString("embeddedfonts", "yes");
        // (Arabic and other joined scripts shaped by HarfBuzz, whatever the build's default.)
        MPVLib.setOptionString("sub-ass-shaper", "complex");
        // (PLY2) Plain subtitles inside the picture, never in the black bars (the bottom of an upright phone's screen).
        MPVLib.setOptionString("sub-use-margins", "no"); MPVLib.setOptionString("sub-ass-force-margins", "no");
        // (A plain line sized by the picture, not the screen: with the default an upright phone — a screen four times as
        // tall as the picture — draws the text four times too big.)
        MPVLib.setOptionString("sub-scale-with-window", "no");
        // (Fonts and sizes: the system's fonts for a font a styled subtitle names that neither the fonts
        // folder nor the video has; a plain line's base size 32 of 720 — the reader's size is sub-scale — and margin 12.)
        MPVLib.setOptionString("sub-font-provider", "auto"); MPVLib.setOptionString("sub-font-size", "32"); MPVLib.setOptionString("sub-margin-y", "12");
        // (PLY2) The fonts folder (the reader's folder copied here, as REX-Player does; the app's own fonts) known before any file loads —
        // the page sends it again with each open; libass reads it when it builds its renderer.
        try { File fd = new File(a.getFilesDir(), "subfonts"); fd.mkdirs(); final android.content.Context ac = a.getApplicationContext(); new Thread(() -> seedFonts(ac, fd), "kt-fontseed").start(); MPVLib.setOptionString("sub-fonts-dir", fd.getAbsolutePath()); } catch (Throwable ignored) {}
        long megs = Build.VERSION.SDK_INT >= 27 ? 64 : 32;
        MPVLib.setOptionString("demuxer-max-bytes", String.valueOf(megs << 20)); base.put("demuxer-max-bytes", String.valueOf(megs << 20));
        MPVLib.setOptionString("demuxer-max-back-bytes", String.valueOf(megs << 20)); base.put("demuxer-max-back-bytes", String.valueOf(megs << 20));
        base.put("cache-pause-initial", "no"); base.put("cache-pause-wait", "1");
        MPVLib.setOptionString("cache", "yes"); base.put("cache", "yes");
        // (Saved frames go through shot() below: written by mpv into the app's own cache — always writable — and then
        // handed to the phone's picture store. A public folder written by path fails silently on Android 11+.)
        MPVLib.setOptionString("screenshot-template", "%F-%wH.%wM.%wS.%wT");
        MPVLib.setOptionString("network-timeout", "60");
        try { android.view.Display d = a.getWindowManager().getDefaultDisplay(); MPVLib.setOptionString("display-fps-override", String.valueOf(d.getRefreshRate())); } catch (Throwable ignored) {}
        MPVLib.init();
        MPVLib.setOptionString("force-window", "no");
        MPVLib.setOptionString("idle", "yes");
        String[][] props = {
            { "time-pos", "5" }, { "duration", "5" }, { "pause", "3" }, { "paused-for-cache", "3" }, { "speed", "5" }, { "volume", "5" }, { "mute", "3" },
            { "eof-reached", "3" }, { "demuxer-cache-time", "5" }, { "track-list", "1" }, { "video-params/w", "4" }, { "video-params/h", "4" },
            { "chapter-list", "1" }, { "hwdec-current", "1" }, { "aid", "1" }, { "sid", "1" }, { "secondary-sid", "1" }, { "seeking", "3" }, { "core-idle", "3" },
        };
        for (String[] p : props) MPVLib.observeProperty(p[0], Integer.parseInt(p[1]));
        MPVLib.addObserver(new MPVLib.EventObserver() {
            @Override public void eventProperty(String property) { tell(property, JSONObject.NULL); }
            @Override public void eventProperty(String property, long value) { tell(property, value); }
            @Override public void eventProperty(String property, boolean value) { tell(property, value); }
            @Override public void eventProperty(String property, String value) { tell(property, value); }
            @Override public void eventProperty(String property, double value) { tell(property, value); }
            @Override public void event(int id) { try { JSONObject o = new JSONObject(); o.put("event", id == MPVLib.MPV_EVENT_FILE_LOADED ? "loaded" : id == MPVLib.MPV_EVENT_END_FILE ? "end" : id == MPVLib.MPV_EVENT_PLAYBACK_RESTART ? "restart" : id == MPVLib.MPV_EVENT_SEEK ? "seek" : id == MPVLib.MPV_EVENT_START_FILE ? "start" : "e" + id); Events e = events; if (e != null) e.on(o); } catch (Exception ignored) {} }
        });
        // (Errors, and — A1 — libass's own lines up to «v» (its font choices, «fontselect»), at most 60 a second, for the
        // fonts' «Copy details».)
        MPVLib.addLogObserver((prefix, level, text) -> {
            boolean ass = level <= 50 && prefix != null && prefix.contains("ass");
            if (level > 20 && !ass) return;
            long now = android.os.SystemClock.uptimeMillis(); if (now - logSecond >= 1000) { logSecond = now; logCount = 0; } if (ass && level > 20 && ++logCount > 60) return;
            try { JSONObject o = new JSONObject(); o.put("log", prefix + ": " + text.trim()); Events e = events; if (e != null) e.on(o); } catch (Exception ignored) {}
        });
        synchronized (early) { created = true; for (java.util.Map.Entry<String, String> kv : early.entrySet()) MPVLib.setPropertyString(kv.getKey(), kv.getValue()); early.clear(); }
    }
    /** (PERF1) The two properties mpv changes at every frame — the place and the cache's end — sent to the page at most
     *  once per `everyMs` (the latest value; a skipped one sent when the time is up, so the last place is never lost):
     *  mpv observes time-pos per frame, the page drew it 5 times a second at most anyway. The page lowers the rate while
     *  its controls are hidden (timeRate). Every other property and event goes at once. */
    private volatile int everyMs = 200;
    private final java.util.HashMap<String, Object> held = new java.util.HashMap<>();
    private final java.util.HashMap<String, Long> sentAt = new java.util.HashMap<>();
    void timeRate(int ms) { everyMs = Math.max(100, Math.min(2000, ms)); }
    private void tell(String property, Object value) {
        if ("pause".equals(property) && value instanceof Boolean) { boolean pz = (Boolean) value; playing = !pz; if (!pz) { resumeOnGain = false; ui.post(this::takeFocus); } }
        Events e = events; if (e == null) return;
        if ("time-pos".equals(property) || "demuxer-cache-time".equals(property)) {
            long now = android.os.SystemClock.uptimeMillis();
            synchronized (held) {
                Long last = sentAt.get(property);
                if (last != null && now - last < everyMs) {
                    boolean waiting = held.containsKey(property); held.put(property, value);
                    if (!waiting) ui.postDelayed(() -> flush(property), Math.max(1, everyMs - (now - last)));
                    return;
                }
                sentAt.put(property, now); held.remove(property);
            }
        }
        send(e, property, value);
    }
    private void flush(String property) {
        Object v; synchronized (held) { if (!held.containsKey(property)) return; v = held.remove(property); sentAt.put(property, android.os.SystemClock.uptimeMillis()); }
        Events e = events; if (e != null) send(e, property, v);
    }
    private static void send(Events e, String property, Object value) {
        try { JSONObject o = new JSONObject(); o.put("prop", property); o.put("value", value); e.on(o); } catch (Exception ignored) {}
    }

    /** Plays `url` (a local path or this app's own stream address), its surface put behind the page. */
    void open(Activity a, WebView webView, String url, JSONObject opt, Events ev) {
        ui.post(() -> {
            // (Set here, not before the post: a close() posted just before — the last file's, then its second — ends by
            // clearing it, and would clear the new file's on the UI thread: no «loaded», no length, no pause, no end.)
            events = ev;
            try {
                ensure(a, opt);
                app = a.getApplicationContext();
                // (Per file: where it starts, the tracks and languages wanted, the decoding — each set before it loads.)
                MPVLib.setOptionString("start", opt.has("start") ? opt.optString("start") : "none");
                // (Every option the page may send (OPEN_OPTIONS): the value asked for, else the one it goes back to, so one
                // turned off does not linger from the last file; a name not in the list is not applied.)
                for (String[] kv : OPEN_OPTIONS) {
                    String v = opt.has(kv[0]) ? opt.optString(kv[0], "") : null;
                    if (v == null) v = kv[1] == null ? null : kv[1].equals("=base") ? base.get(kv[0]) : kv[1];
                    if (v != null) MPVLib.setOptionString(kv[0], v);
                }
                // (A different output asked for: taken now when a surface is there, else when the next one comes.)
                { String vo = opt.optString("vo", ""); if (!vo.isEmpty() && !vo.equals(voInUse)) { voInUse = vo; if (surface != null && !voOff) MPVLib.setPropertyString("vo", vo); else voOff = true; } }
                if (opt.optBoolean("paused", false)) MPVLib.setPropertyBoolean("pause", true); else MPVLib.setPropertyBoolean("pause", false);
                boolean box = opt.optBoolean("box", false);
                // (An activity gone — the page's renderer ended and the activity was made again —: its view's surface went with
                // that window, and it is no longer in this one; a new view for this window, the background saved from this web view.)
                if (view != null && view.getContext() != a) { ViewGroup op = (ViewGroup) view.getParent(); if (op != null) op.removeView(view); view = null; }
                if (web != webView) bgSaved = false;
                web = webView; if (!box && !bgSaved) { webBg = webView.getBackground(); bgSaved = true; }
                // (A TextureView, drawn in the window like any view — under the see-through page —: a SurfaceView's «hole»
                // stayed black under the web view on some phones, the sound playing with no picture.)
                if (view == null) {
                    view = new android.view.TextureView(a);
                    view.setSurfaceTextureListener(new android.view.TextureView.SurfaceTextureListener() {
                        @Override public void onSurfaceTextureAvailable(android.graphics.SurfaceTexture st, int w, int hh) {
                            surface = new android.view.Surface(st); MPVLib.attachSurface(surface); MPVLib.setOptionString("force-window", "yes");
                            MPVLib.setPropertyString("android-surface-size", w + "x" + hh);
                            voOn();
                            if (pendingUrl != null) { MPVLib.command(new String[] { "loadfile", pendingUrl }); pendingUrl = null; }
                        }
                        @Override public void onSurfaceTextureSizeChanged(android.graphics.SurfaceTexture st, int w, int hh) { MPVLib.setPropertyString("android-surface-size", w + "x" + hh); }
                        @Override public boolean onSurfaceTextureDestroyed(android.graphics.SurfaceTexture st) { voOff = true; MPVLib.setPropertyString("vo", "null"); MPVLib.setPropertyString("force-window", "no"); MPVLib.detachSurface(); if (surface != null) { surface.release(); surface = null; } return true; }
                        @Override public void onSurfaceTextureUpdated(android.graphics.SurfaceTexture st) {}
                    });
                }
                ViewGroup parent = (ViewGroup) webView.getParent();
                // (The other place than last time: taken out and put in again — its surface comes back with it, the file then loads.)
                if (view.getParent() != null && boxed != box) { ((ViewGroup) view.getParent()).removeView(view); }
                boxed = box;
                if (view.getParent() == null && parent != null) {
                    if (box) { view.setX(0); view.setY(0); view.setClipBounds(null); parent.addView(view, new ViewGroup.LayoutParams(1, 1)); }
                    else { view.setX(0); view.setY(0); view.setClipBounds(null); view.setClipToOutline(false); parent.addView(view, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)); }
                }
                if (!box) webView.setBackgroundColor(Color.TRANSPARENT);
                if (view.isAvailable() && surface != null) { voOn(); MPVLib.command(new String[] { "loadfile", url }); }
                else pendingUrl = url;
                listenNoisy();
                // (Focus asked here too: mpv says nothing when the last file already played — its pause was already off.)
                if (!opt.optBoolean("paused", false)) { playing = true; takeFocus(); }
                // (A box shows once the page has said where it is — box() —; never touched: the page under it takes the fingers.)
                view.setClickable(false); view.setFocusable(false);
                view.setVisibility(box ? View.INVISIBLE : View.VISIBLE);
            } catch (Throwable e) {
                Log.w(TAG, "open", e);
                try { JSONObject o = new JSONObject(); o.put("error", String.valueOf(e.getMessage() == null ? e : e.getMessage())); if (ev != null) ev.on(o); } catch (Exception ignored) {}
            }
        });
    }
    /** Playing stopped: the file let go, the surface taken away, the page opaque again. */
    void close() { ui.post(this::shut); }
    /** That page is gone with its activity: nobody could stop what it plays, and neither is held until the next video. */
    void left(WebView w) { ui.post(() -> { if (w == null || web != w) return; shut(); view = null; web = null; webBg = null; }); }
    private void shut() {
        try { if (created) { MPVLib.command(new String[] { "stop" }); } } catch (Throwable ignored) {}
        if (view != null) { ViewGroup p = (ViewGroup) view.getParent(); if (p != null) p.removeView(view); }
        if (web != null && bgSaved) { web.setBackground(webBg); bgSaved = false; }
        pendingUrl = null; events = null;
        quietNoisy(); dropFocus();
    }
    /** The application's context (receivers and audio focus outlive an activity made again). */
    private android.content.Context app;
    /** (Headphones pulled out, a Bluetooth set gone) paused, as every player does — mpv's own pause, so the page follows
     *  it as it follows the reader's. */
    private android.content.BroadcastReceiver noisy;
    private void listenNoisy() {
        if (noisy != null || app == null) return;
        android.content.BroadcastReceiver r = new android.content.BroadcastReceiver() {
            @Override public void onReceive(android.content.Context c, android.content.Intent i) {
                try { if (created && i != null && android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) MPVLib.setPropertyBoolean("pause", true); } catch (Throwable ignored) {}
            }
        };
        try {
            android.content.IntentFilter f = new android.content.IntentFilter(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(r, f, android.content.Context.RECEIVER_NOT_EXPORTED); else app.registerReceiver(r, f);
            noisy = r;
        } catch (Throwable e) { Log.w(TAG, "noisy", e); }
    }
    private void quietNoisy() { android.content.BroadcastReceiver r = noisy; noisy = null; if (r != null && app != null) try { app.unregisterReceiver(r); } catch (Throwable ignored) {} }
    /** (Audio focus) asked when playing starts, given back when the player closes: another app's sound (music, a call)
     *  pauses the video — mpv's own pause, the page following —; a short one (a call, a voice note) plays it on after. */
    private volatile boolean playing = false; private volatile boolean resumeOnGain = false; private boolean focusHeld = false; private Object focusReq;
    private final android.media.AudioManager.OnAudioFocusChangeListener focusL = (change) -> {
        try {
            if (!created) return;
            if (change == android.media.AudioManager.AUDIOFOCUS_LOSS) { resumeOnGain = false; dropFocus(); MPVLib.setPropertyBoolean("pause", true); }
            else if (change == android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) { if (playing) { MPVLib.setPropertyBoolean("pause", true); resumeOnGain = true; } }
            else if (change == android.media.AudioManager.AUDIOFOCUS_GAIN) { if (resumeOnGain) { resumeOnGain = false; MPVLib.setPropertyBoolean("pause", false); } }
        } catch (Throwable ignored) {}
    };
    private android.media.AudioManager audioManager() { return app == null ? null : (android.media.AudioManager) app.getSystemService(android.content.Context.AUDIO_SERVICE); }
    private void takeFocus() {
        if (focusHeld || events == null) return;
        try {
            android.media.AudioManager am = audioManager(); if (am == null) return;
            int r;
            if (Build.VERSION.SDK_INT >= 26) {
                if (focusReq == null) focusReq = new android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MOVIE).build())
                    .setOnAudioFocusChangeListener(focusL, ui).build();
                r = am.requestAudioFocus((android.media.AudioFocusRequest) focusReq);
            } else r = am.requestAudioFocus(focusL, android.media.AudioManager.STREAM_MUSIC, android.media.AudioManager.AUDIOFOCUS_GAIN);
            focusHeld = r == android.media.AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } catch (Throwable e) { Log.w(TAG, "focus", e); }
    }
    private void dropFocus() {
        resumeOnGain = false; if (!focusHeld) return; focusHeld = false;
        try {
            android.media.AudioManager am = audioManager(); if (am == null) return;
            if (Build.VERSION.SDK_INT >= 26) { if (focusReq != null) am.abandonAudioFocusRequest((android.media.AudioFocusRequest) focusReq); }
            else am.abandonAudioFocus(focusL);
        } catch (Throwable ignored) {}
    }
    /** (A box) where the picture goes: the box in the page's CSS pixels (`dpr` device pixels each), the part of it to
     *  show (`c*`, the rest scrolled away or under the page's own bars), its corners' radius, and whether it shows at all
     *  (a sheet or a menu over the box hides it: the picture is drawn over the page). */
    void box(final double l, final double t, final double w, final double h, final double cl, final double ct, final double cw, final double ch, final double dpr, final double radius, final boolean show) {
        ui.post(() -> {
            try {
                if (view == null || !boxed || web == null || view.getParent() == null) return;
                final int pw = Math.max(1, (int) Math.round(w * dpr)), ph = Math.max(1, (int) Math.round(h * dpr));
                ViewGroup.LayoutParams lp = view.getLayoutParams();
                if (lp != null && (lp.width != pw || lp.height != ph)) { lp.width = pw; lp.height = ph; view.setLayoutParams(lp); }
                view.setX((float) (web.getX() + l * dpr)); view.setY((float) (web.getY() + t * dpr));
                view.setClipBounds(new android.graphics.Rect((int) Math.round((cl - l) * dpr), (int) Math.round((ct - t) * dpr), (int) Math.round((cl + cw - l) * dpr), (int) Math.round((ct + ch - t) * dpr)));
                final float r = (float) (radius * dpr);
                view.setOutlineProvider(new android.view.ViewOutlineProvider() { @Override public void getOutline(View v, android.graphics.Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), r); } });
                view.setClipToOutline(r > 0);
                view.setVisibility(show && cw > 0 && ch > 0 ? View.VISIBLE : View.INVISIBLE);
            } catch (Throwable e) { Log.w(TAG, "box", e); }
        });
    }
    void command(JSONArray args) throws Exception {
        if (!created) throw new IllegalStateException("mpv not started");
        String[] a = new String[args.length()]; for (int i = 0; i < a.length; i++) a[i] = args.getString(i);
        MPVLib.command(a);
    }
    /** The frame on screen saved as a picture: mpv writes it (with the subtitles drawn on it, or the picture alone)
     *  into the cache, then it is published to Pictures/Kurokawa — by MediaStore on Android 10+, as a file before.
     *  Returns { name, uri, path? }; throws with a readable reason when anything fails (nothing is said «saved» unknown). */
    org.json.JSONObject shot(android.content.Context ctx, String name, boolean subs, String sub) throws Exception {
        if (!created) throw new IllegalStateException("mpv not started");
        // (A show's own folder under Pictures/Kurokawa — one name, no path in it; none: Pictures/Kurokawa.)
        String folder = (sub == null ? "" : sub).replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", " ").trim().replaceAll("^\\.+", "");
        if (folder.length() > 80) folder = folder.substring(0, 80).trim();
        String clean = (name == null ? "" : name).replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", " ").trim();
        if (clean.isEmpty()) clean = "frame.png";
        boolean jpg = clean.toLowerCase(java.util.Locale.ROOT).matches(".*\\.jpe?g$");
        if (!jpg && !clean.toLowerCase(java.util.Locale.ROOT).endsWith(".png")) clean = clean + ".png";
        String mime = jpg ? "image/jpeg" : "image/png";
        File dir = new File(ctx.getCacheDir(), "shots"); dir.mkdirs();
        File tmp = new File(dir, System.currentTimeMillis() + (jpg ? ".jpg" : ".png"));
        try {
            MPVLib.command(new String[] { "screenshot-to-file", tmp.getAbsolutePath(), subs ? "subtitles" : "video" });
            if (!tmp.isFile() || tmp.length() == 0) throw new java.io.IOException("mpv wrote no picture");
            org.json.JSONObject r = new org.json.JSONObject();
            if (Build.VERSION.SDK_INT >= 29) {
                android.content.ContentResolver cr = ctx.getContentResolver();
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, clean);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_PICTURES + "/Kurokawa" + (folder.isEmpty() ? "" : "/" + folder));
                cv.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                android.net.Uri u = cr.insert(android.provider.MediaStore.Images.Media.getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY), cv);
                if (u == null) throw new java.io.IOException("the picture store refused the file");
                try (java.io.InputStream in = new java.io.FileInputStream(tmp); java.io.OutputStream out = cr.openOutputStream(u)) {
                    if (out == null) throw new java.io.IOException("the picture store gave no place to write");
                    byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n);
                } catch (Exception e) { try { cr.delete(u, null, null); } catch (Throwable ignored) {} throw e; }
                cv.clear(); cv.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0); cr.update(u, cv, null, null);
                // (The name the store really gave — it adds « (1)» when one is already there.)
                String given = clean;
                try (android.database.Cursor c = cr.query(u, new String[] { android.provider.MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst() && c.getString(0) != null) given = c.getString(0); } catch (Throwable ignored) {}
                r.put("name", given); r.put("uri", u.toString()); r.put("mime", mime);
            } else {
                File pics = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), "Kurokawa"); if (!folder.isEmpty()) pics = new File(pics, folder);
                if (!pics.isDirectory() && !pics.mkdirs()) throw new java.io.IOException("cannot make " + pics.getAbsolutePath());
                File f = new File(pics, clean); String stem = clean.replaceAll("\\.[^.]+$", ""), ext = clean.substring(stem.length());
                for (int i = 1; f.exists(); i++) f = new File(pics, stem + " (" + i + ")" + ext);
                try (java.io.InputStream in = new java.io.FileInputStream(tmp); java.io.OutputStream out = new java.io.FileOutputStream(f)) { byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); }
                try { android.media.MediaScannerConnection.scanFile(ctx, new String[] { f.getAbsolutePath() }, new String[] { mime }, null); } catch (Throwable ignored) {}
                r.put("name", f.getName()); r.put("path", f.getAbsolutePath()); r.put("mime", mime);
            }
            return r;
        } finally { tmp.delete(); }
    }
    /** A property set while playing (any name: af, audio-delay, volume, sub-delay…). Before mpv is made (the page sets
     *  the sound right after asking to open, while the open still waits on the UI thread) it is kept and set once mpv
     *  is there, never dropped. */
    void set(String name, String value) {
        // (The output changed mid-file — the decoder sheet, the picture tools leaving «direct» —: kept as the one in use,
        // so the next surface brings this one back, not the one the file opened with (KtVoPick).)
        if ("vo".equals(name)) { String d = KtVoPick.decide(value, voInUse, surface != null, voOff); if (KtVoPick.SAME.equals(d)) return; voInUse = value; if (KtVoPick.LATER.equals(d)) { voOff = true; return; } }
        synchronized (early) { if (!created) { early.put(name, value); return; } } MPVLib.setPropertyString(name, value);
    }
    String getString(String name) { return created ? MPVLib.getPropertyString(name) : null; }
    /** The subtitle faces the APK carries (assets/fonts/: Fredoka, Vazirmatn, Noto Sans JP — scripts/fetch-fonts.mjs) put in
     *  mpv's fonts folder as «kt-<name>» (kept by fontsForget), each only when missing or of another size. */
    private static void seedFonts(android.content.Context c, File dir) {
        String[] names; try { names = c.getAssets().list("fonts"); } catch (Exception e) { return; }
        if (names == null) return;
        for (String n : names) {
            if (!n.matches("(?i).+\\.(ttf|otf|ttc)$")) continue;
            File to = new File(dir, "kt-" + n);
            try (android.content.res.AssetFileDescriptor fd = c.getAssets().openFd("fonts/" + n)) { if (to.length() == fd.getLength()) continue; } catch (Exception ignored) { /* a compressed asset: copied below */ }
            try (java.io.InputStream in = c.getAssets().open("fonts/" + n); java.io.OutputStream out = new java.io.FileOutputStream(to)) { byte[] b = new byte[65536]; int k; while ((k = in.read(b)) > 0) out.write(b, 0, k); } catch (Exception e) { to.delete(); }
        }
    }
}
