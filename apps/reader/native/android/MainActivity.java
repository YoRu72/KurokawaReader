package app.kurokawa.reader;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ActionMode;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KurokawaPlugin.class);
        // (The activity made again — after its renderer was gone, say —: what its intent brought was opened before.)
        receive(getIntent(), savedInstanceState != null);
        super.onCreate(savedInstanceState);
        // The page's renderer ended under the app (the system took its memory back, or it crashed): unhandled, Android
        // ends the whole app with it. The activity is made again instead — the app starts afresh and opens again the
        // book that was open, at its saved place (src/resume.ts). Android's contract for a listener that answers true:
        // that WebView is never used again — taken out of the window and destroyed first. What happened (crashed or
        // killed, the renderer's priority then) is kept for the page's own record (src/diag.ts, takeCrashInfo).
        if (getBridge() != null) getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                boolean crashed = false; int prio = -1;
                if (Build.VERSION.SDK_INT >= 26 && detail != null) {
                    try { crashed = detail.didCrash(); prio = detail.rendererPriorityAtExit(); } catch (Throwable ignored) {}
                }
                int recent = noteGone(getApplicationContext(), crashed, prio, resumed);
                if (webView != null) {
                    try { ViewGroup p = (ViewGroup) webView.getParent(); if (p != null) p.removeView(webView); } catch (Throwable ignored) {}
                    try { webView.destroy(); } catch (Throwable ignored) {}
                }
                // (Gone again and again within a few minutes: the app is closed rather than started afresh in a loop.)
                if (recent >= GONE_LIMIT) { if (!isFinishing()) finish(); return true; }
                // (In the background: made again when it comes back — not loaded again behind other apps, where the
                // system that took the memory would take it again.)
                if (resumed) remake(); else remakeOnResume = true;
                return true;
            }
        });
    }

    /* ---------- the renderer gone, memory short: kept for the page's record ---------- */
    static final String CRASH_PREFS = "kr_crash";
    private static final int GONE_LIMIT = 3;              // this many ends of the renderer…
    private static final long GONE_WINDOW_MS = 3 * 60_000L; // …within this long: the app is closed instead
    private boolean resumed = false;
    private boolean remakeOnResume = false;

    private void remake() {
        remakeOnResume = false;
        if (isFinishing() || (Build.VERSION.SDK_INT >= 17 && isDestroyed())) return;
        try { recreate(); } catch (Throwable t) { try { finish(); } catch (Throwable ignored) {} }
    }

    /** The renderer's end kept (its time, whether it crashed, its priority then, the app on screen or not), the last
     *  few only. Returns how many ends in this process fall within GONE_WINDOW_MS, this one counted. */
    /** The renderer's ends in this process (it outlives the activity made again): the loop guard's count — the record
     *  in the preferences is handed to the page and let go at each start, so it cannot count them. */
    private static final java.util.ArrayDeque<Long> GONE_TIMES = new java.util.ArrayDeque<>();

    static synchronized int noteGone(Context ctx, boolean crashed, int prio, boolean fg) {
        long now = System.currentTimeMillis();
        GONE_TIMES.addLast(now);
        while (!GONE_TIMES.isEmpty() && now - GONE_TIMES.peekFirst() > GONE_WINDOW_MS) GONE_TIMES.pollFirst();
        int recent = GONE_TIMES.size();
        try {
            SharedPreferences sp = ctx.getSharedPreferences(CRASH_PREFS, Context.MODE_PRIVATE);
            org.json.JSONArray was = new org.json.JSONArray(sp.getString("gone", "[]"));
            org.json.JSONArray all = new org.json.JSONArray();
            for (int i = Math.max(0, was.length() - 9); i < was.length(); i++) {
                org.json.JSONObject o = was.optJSONObject(i); if (o == null) continue;
                all.put(o);
            }
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("at", now); o.put("crashed", crashed); o.put("prio", prio); o.put("fg", fg);
            long trimAt = sp.getLong("trimAt", 0);
            if (trimAt > 0 && now - trimAt <= 120_000L) { o.put("trim", sp.getInt("trim", 0)); o.put("trimAgo", now - trimAt); }
            all.put(o);
            // (commit: the process may be ended a moment from now.)
            sp.edit().putString("gone", all.toString()).commit();
        } catch (Throwable ignored) {}
        return recent;
    }

    /** The system asks the app to give memory back: the level kept (with its time) for the record, and told to the page
     *  (`kr:trim`). Android 14 and later send only UI_HIDDEN (20, not kept) and BACKGROUND (40). */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level == TRIM_MEMORY_UI_HIDDEN) return;
        try {
            SharedPreferences sp = getSharedPreferences(CRASH_PREFS, Context.MODE_PRIVATE);
            sp.edit().putInt("trim", level).putLong("trimAt", System.currentTimeMillis()).apply();
        } catch (Throwable ignored) {}
        if (getBridge() != null && getBridge().getWebView() != null && getBridge().getWebView().getParent() != null) {
            try { getBridge().getWebView().evaluateJavascript("document.dispatchEvent(new CustomEvent('kr:trim',{detail:" + level + "}))", null); } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        // (Capacitor calls this at the start too, with the intent onCreate has taken.)
        if (intent != received) receive(intent, false);
        super.onNewIntent(intent);
        kick();
    }

    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
        if (remakeOnResume) { remake(); return; }
        KrInstaller.front(this, true);
        kick();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) kick();
    }

    /**
     * When the app is opened from another app (open with / share), the WebView can keep showing a stale
     * frame until the screen is touched. Invalidate it a few times while it settles so new content paints.
     */
    void kick() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final android.webkit.WebView w = getBridge().getWebView();
        // (A WebView whose renderer is gone is out of the window, destroyed: not touched again.)
        if (w.getParent() == null) return;
        for (long d : new long[]{ 0, 120, 400, 1000, 2000 }) {
            w.postDelayed(() -> { w.invalidate(); w.requestLayout(); getWindow().getDecorView().invalidate(); }, d);
        }
    }

    /* ---------- what other apps hand over: files, a link, words ---------- */
    private Intent received = null;

    /** What the activity is started or brought forward with, made ready for the page before Capacitor sees it: files
     *  («Open with», «Share») are kept until the page asks for them (KurokawaPlugin.takeOpened); a link or words
     *  («Share», or words selected in another app) become an address of the app's own, as Capacitor hands on addresses
     *  alone. One opened before — `again`, or the app brought back with it from the recent apps — loses its address: the
     *  page is not told of it a second time. */
    private void receive(Intent intent, boolean again) {
        received = intent;
        if (intent == null) return;
        if (again || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            if (Intent.ACTION_VIEW.equals(intent.getAction())) intent.setData(null);
            return;
        }
        try {
            // (Asked first: setData below takes the type away.)
            String type = intent.getType();
            List<Uri> files = new ArrayList<>();
            if (Intent.ACTION_VIEW.equals(intent.getAction())) addFile(files, intent.getData()); else asView(intent, files);
            if (!files.isEmpty()) KurokawaPlugin.keepOpened(files, type);
        } catch (RuntimeException ignored) { /* extras of the sender's that cannot be read: the app opens as usual */ }
    }

    /** SEND, SEND_MULTIPLE and PROCESS_TEXT made a VIEW, as «Open with» sends: of the first file — all of them
     *  put in `files` —, or of kurokawareader://open?shared=… for a link or words (src/sources/linkopen.ts). */
    private static void asView(Intent intent, List<Uri> files) {
        String action = intent.getAction();
        boolean selected = Intent.ACTION_PROCESS_TEXT.equals(action);
        if (!selected && !Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        CharSequence text = intent.getCharSequenceExtra(selected ? Intent.EXTRA_PROCESS_TEXT : Intent.EXTRA_TEXT);
        String words = text == null ? "" : text.toString().trim();
        if (!selected) {
            // (One address, or a list of them, whichever of the two actions was used.)
            Bundle extras = intent.getExtras();
            Object stream = extras == null ? null : extras.get(Intent.EXTRA_STREAM);
            if (stream instanceof Uri) addFile(files, (Uri) stream);
            else if (stream instanceof List) for (Object o : (List<?>) stream) if (o instanceof Uri) addFile(files, (Uri) o);
            // (Files on the intent's clip alone. With a text or a link shared, what is there is a small picture for the
            // share sheet — a browser's, of the page —, not what is shared.)
            ClipData clip = intent.getClipData();
            boolean plain = !words.isEmpty() && String.valueOf(intent.getType()).startsWith("text/");
            if (files.isEmpty() && clip != null && !plain) for (int i = 0; i < clip.getItemCount(); i++) addFile(files, clip.getItemAt(i).getUri());
        }
        if (!files.isEmpty()) {
            intent.setAction(Intent.ACTION_VIEW);
            intent.setData(files.get(0));
        } else if (!words.isEmpty()) {
            if (words.length() > 2000) words = words.substring(0, 2000);
            CharSequence subject = selected ? null : intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
            intent.setAction(Intent.ACTION_VIEW);
            intent.setData(Uri.parse("kurokawareader://open?shared=" + Uri.encode(words) + (subject != null ? "&subject=" + Uri.encode(subject.toString().trim()) : "")));
        }
    }

    private static void addFile(List<Uri> files, Uri uri) {
        String scheme = uri == null ? null : uri.getScheme();
        if (("content".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme)) && !files.contains(uri)) files.add(uri);
    }

    /**
     * The volume keys turn pages while the web side asks for it (src/readkeys.ts: a book open, the setting on, nothing
     * open over the book, nothing being read aloud) — and nothing else on the device is playing sound. Taken here,
     * before the WebView and the system see them, so the volume panel does not show; the key's release is taken with
     * its press. Each press goes to the page as the document event `kr:volume` ('up' | 'down'). Held down, the key
     * turns again at most every VOLUME_REPEAT_MS (the system repeats it every ~50 ms). Anything else, and every other
     * key, goes on as usual.
     */
    private static final long VOLUME_REPEAT_MS = 450;
    private int volumeTaken = 0;      // the key code whose press was taken (its release is taken too), or 0
    private long volumeSentAt = 0;

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event != null) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (volumeKey(code, event)) return true;
            }
            if (code == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled()) noteBack();
        }
        return super.dispatchKeyEvent(event);
    }

    private boolean volumeKey(int code, KeyEvent event) {
        int action = event.getAction();
        if (action == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() == 0) {
                volumeTaken = 0;
                if (!KurokawaPlugin.volumeKeys || soundPlaying()) return false;
                volumeTaken = code;
                volumeSentAt = event.getEventTime();
                sendVolume(code);
                return true;
            }
            if (volumeTaken != code) return false;
            if (KurokawaPlugin.volumeKeys && event.getEventTime() - volumeSentAt >= VOLUME_REPEAT_MS) {
                volumeSentAt = event.getEventTime();
                sendVolume(code);
            }
            return true;
        }
        if (action == KeyEvent.ACTION_UP) {
            if (volumeTaken != code) return false;
            volumeTaken = 0;
            return true;
        }
        return volumeTaken == code;
    }

    private void sendVolume(int code) {
        if (getBridge() == null || getBridge().getWebView() == null || getBridge().getWebView().getParent() == null) return;
        String dir = code == KeyEvent.KEYCODE_VOLUME_UP ? "up" : "down";
        getBridge().getWebView().evaluateJavascript("document.dispatchEvent(new CustomEvent('kr:volume',{detail:'" + dir + "'}))", null);
    }

    /** Sound playing on the device (this app's voice or player, or another app's music): the keys are its volume. */
    private boolean soundPlaying() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            return am != null && am.isMusicActive();
        } catch (Exception e) {
            return false;
        }
    }

    /*
     * Back's watchdog. The page decides what Back does (Capacitor's App plugin hands it the press — src/native.ts) and
     * says at once that it heard it (KurokawaPlugin.backAck). A page that does not answer two Backs in a row, the first
     * BACK_ANSWER_MS ago or more — stuck, or its script not running —, is not left to keep the reader: the app's start
     * page is loaded again on the library (`kr-rescued`: the book is not opened again there, and the Performance
     * record notes the rescue). Only once the page has shown it answers Back at all (its first answer, at its start).
     */
    private static final long BACK_ANSWER_MS = 4000;
    private int unanswered = 0;
    private long firstUnanswered = 0;

    private void noteBack() {
        final long now = android.os.SystemClock.uptimeMillis();
        if (KurokawaPlugin.backAckAt == 0) return;
        if (KurokawaPlugin.backAckAt >= firstUnanswered) unanswered = 0;
        if (unanswered == 0) firstUnanswered = now;
        unanswered++;
        final android.webkit.WebView w = getBridge() != null ? getBridge().getWebView() : null;
        if (w == null) return;
        w.postDelayed(this::checkBack, BACK_ANSWER_MS);
    }

    private void checkBack() {
        if (unanswered == 0) return;
        if (KurokawaPlugin.backAckAt >= firstUnanswered) { unanswered = 0; return; }
        long now = android.os.SystemClock.uptimeMillis();
        if (unanswered < 2 || now - firstUnanswered < BACK_ANSWER_MS) return;
        unanswered = 0;
        if (isFinishing() || getBridge() == null) return;
        final android.webkit.WebView w = getBridge().getWebView();
        if (w == null || w.getParent() == null) return;
        try {
            getSharedPreferences(CRASH_PREFS, Context.MODE_PRIVATE).edit().putLong("rescueAt", System.currentTimeMillis()).apply();
            String u = w.getUrl();
            if (u == null) return;
            int i = u.indexOf('#'); if (i >= 0) u = u.substring(0, i);
            i = u.indexOf('?'); if (i >= 0) u = u.substring(0, i);
            w.loadUrl(u + "?kr-rescued=1#/");
        } catch (Throwable ignored) {}
    }

    /** In the background the keys are the system's again; the web side asks anew when the app comes back. */
    @Override
    public void onPause() {
        resumed = false;
        KrInstaller.front(this, false);
        KurokawaPlugin.volumeKeys = false;
        volumeTaken = 0;
        super.onPause();
    }

    /** The reader draws its own selection toolbar; keep the WebView's floating menu out of the way. */
    @Override
    public void onActionModeStarted(ActionMode mode) {
        mode.getMenu().clear();
        super.onActionModeStarted(mode);
    }
}
