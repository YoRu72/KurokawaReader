package app.kurokawa.tools;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsCompat.Type;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;

/**
 * The window while pages are read. Fitted between the system's bars, as it is for the app's other pages, it changes its
 * size each time they come or go: the page jumps by the status bar's height and is laid out anew. So from the reader's
 * opening to its closing it lies under them, and showing or hiding them changes nothing else. How high they are, shown or
 * hidden alike, is told to the page (shared/comic-ts/readBars.ts), again when it changes: turned, folded, split, a
 * keyboard. Everything here runs on the UI thread. The Reader's shell takes this file too (its overlay.mjs).
 */
final class KtReadBars {
    /** Told of the bars' heights. */
    interface Ear { void bars(JSObject sizes); }
    /** Bars that stand there this long after they were hidden were brought back by the system (some makers' skins, a split screen). */
    private static final int BACK_MS = 500;
    private final Activity host; private final View web; private final Ear ear;
    private boolean on, shows = true, ink, over, listens; private long hidAt; private int keyboard; private String last = "";
    /** Android 8 to 10: which bars are hidden, in the system's own word (View.SYSTEM_UI_FLAG_*). The insets cannot say it
     *  there: under a window laid out stable, as this one is, they keep the bars' full height, shown or hidden. */
    private static final int BOTH = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION; private int gone;
    /** What the window was like before. */
    private int statusWas, navWas, cutoutWas; private boolean statusInk, navInk, statusVeil, navVeil;

    KtReadBars(Activity host, View web, Ear ear) { this.host = host; this.web = web; this.ear = ear; }

    boolean on() { return on; }

    /** The window under the bars from now on; `show`: they are seen; `ink`: their icons dark, for a light page. */
    void hold(boolean show, boolean ink) {
        boolean first = !on; if (first) { keep(); on = true; listen(); }
        shows = show; this.ink = ink; if (over) return;
        if (first) under(); bars();
        // (Android 5 cannot say how high the bars are: there the window still goes by them.)
        if (Build.VERSION.SDK_INT < 23) WindowCompat.setDecorFitsSystemWindows(host.getWindow(), show);
    }

    /** The window as it was. */
    void end() {
        if (!on) return; on = false; shows = true; pad(0);
        Window w = host.getWindow(); WindowInsetsControllerCompat c = control(w);
        cutout(w, cutoutWas); w.setStatusBarColor(statusWas); w.setNavigationBarColor(navWas); veils(w, statusVeil, navVeil);
        c.setAppearanceLightStatusBars(statusInk); c.setAppearanceLightNavigationBars(navInk);
        // (The player, opened from here, has the window by now: what it asked for stays.)
        if (!over) { WindowCompat.setDecorFitsSystemWindows(w, true); c.show(Type.systemBars()); }
        web.postDelayed(this::look, BACK_MS);
    }

    /** The player takes the window, or gives it back: then it is the reader's again, if that is still open. */
    void player(boolean up) { over = up; if (!on) return; if (!up) again(); look(); }

    /** Asked for once more (the app came to the front: some systems show the bars then). */
    void again() { if (!on || over) return; under(); bars(); }

    /** The app's own colours, chosen while the window is under the bars: for when it no longer is. */
    void later(int colour, boolean light) { statusWas = navWas = colour; statusInk = navInk = light; }

    private static WindowInsetsControllerCompat control(Window w) { return WindowCompat.getInsetsController(w, w.getDecorView()); }

    private void keep() {
        Window w = host.getWindow(); WindowInsetsControllerCompat c = control(w);
        statusWas = w.getStatusBarColor(); navWas = w.getNavigationBarColor(); statusInk = c.isAppearanceLightStatusBars(); navInk = c.isAppearanceLightNavigationBars();
        if (Build.VERSION.SDK_INT >= 28) cutoutWas = w.getAttributes().layoutInDisplayCutoutMode;
        if (Build.VERSION.SDK_INT >= 29) { statusVeil = w.isStatusBarContrastEnforced(); navVeil = w.isNavigationBarContrastEnforced(); }
    }

    private void under() {
        Window w = host.getWindow(); WindowCompat.setDecorFitsSystemWindows(w, false);
        // (Into the camera's cutout too: left to the default, the window is moved down out of it whenever the bars hide.)
        if (Build.VERSION.SDK_INT >= 28) cutout(w, WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES);
        w.setStatusBarColor(Color.TRANSPARENT); w.setNavigationBarColor(Color.TRANSPARENT); veils(w, false, false);
    }

    private void bars() {
        WindowInsetsControllerCompat c = control(host.getWindow()); c.setAppearanceLightStatusBars(ink); c.setAppearanceLightNavigationBars(ink);
        if (shows) { c.show(Type.systemBars()); return; }
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(Type.systemBars());
        hidAt = SystemClock.uptimeMillis(); web.postDelayed(this::look, BACK_MS + 50);
    }

    private static void cutout(Window w, int mode) {
        if (Build.VERSION.SDK_INT < 28) return; WindowManager.LayoutParams lp = w.getAttributes();
        if (lp.layoutInDisplayCutoutMode == mode) return; lp.layoutInDisplayCutoutMode = mode; w.setAttributes(lp);
    }

    private static void veils(Window w, boolean status, boolean nav) {
        if (Build.VERSION.SDK_INT >= 29) { w.setStatusBarContrastEnforced(status); w.setNavigationBarContrastEnforced(nav); }
    }

    private void listen() {
        if (listens) return; listens = true; web.getViewTreeObserver().addOnGlobalLayoutListener(this::look);
        // (Told at each change of what stands on the screen, not of what the app asks; until the first, what the window asks
        // for. A swipe that brings the bars for a moment is no change.)
        if (Build.VERSION.SDK_INT < 30) { gone = web.getWindowSystemUiVisibility(); web.setOnSystemUiVisibilityChangeListener((now) -> { gone = now; look(); }); }
        if (!(web.getParent() instanceof View)) return;
        // (A window under the bars is not made smaller for the keyboard: its place is kept free here, and the web view,
        // which no longer reaches under it, is not told of it.)
        ViewCompat.setOnApplyWindowInsetsListener((View) web.getParent(), (v, in) -> {
            pad(on ? in.getInsets(Type.ime()).bottom : 0); if (on) v.post(this::look);
            return keyboard == 0 ? in : new WindowInsetsCompat.Builder(in).setInsets(Type.ime(), Insets.NONE).build();
        });
    }

    private void pad(int bottom) { if (bottom == keyboard) return; keyboard = bottom; if (web.getParent() instanceof View) ((View) web.getParent()).setPadding(0, 0, 0, bottom); }

    private void look() {
        JSObject r = on ? sizes() : new JSObject(); if (r == null || (!on && last.isEmpty())) return;
        String now = r.toString(); if (now.equals(last)) return; last = on ? now : ""; ear.bars(r);
    }

    /** In CSS px: the room each side needs for the bars and the camera, whether the bars show or not; `cut`: the camera's
     *  alone; w, h: the whole window, `key` of it under a keyboard; `under`: the page fills it now; `over`: the player has
     *  it; `back`: bars that should be hidden are there. */
    JSObject sizes() {
        View root = host.getWindow().getDecorView(); WindowInsetsCompat in = ViewCompat.getRootWindowInsets(root);
        float d = web.getResources().getDisplayMetrics().density; if (in == null || root.getWidth() == 0 || d <= 0) return null;
        Insets cut = in.getInsetsIgnoringVisibility(Type.displayCutout()), all = Insets.max(in.getInsetsIgnoringVisibility(Type.systemBars()), cut);
        boolean seen = Build.VERSION.SDK_INT < 30 ? (gone & BOTH) != BOTH : !Insets.NONE.equals(in.getInsets(Type.systemBars()));
        int[] at = new int[2]; web.getLocationInWindow(at); JSObject r = sides(all, d);
        r.put("cut", sides(cut, d)); r.put("w", px(root.getWidth(), d)); r.put("h", px(root.getHeight(), d)); r.put("key", px(keyboard, d)); r.put("over", over);
        r.put("under", !over && at[0] <= 0 && at[1] <= 0 && web.getWidth() >= root.getWidth());
        r.put("back", !shows && SystemClock.uptimeMillis() - hidAt >= BACK_MS && seen); return r;
    }

    private JSObject sides(Insets i, float d) {
        JSObject r = new JSObject(); r.put("top", px(i.top, d)); r.put("bottom", keyboard > 0 ? 0 : px(i.bottom, d)); r.put("left", px(i.left, d)); r.put("right", px(i.right, d)); return r;
    }

    private static double px(int n, float d) { return Math.round(n / d * 10) / 10.0; }
}
