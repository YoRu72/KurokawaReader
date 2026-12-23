package app.kurokawa.tools;

import android.app.Activity;
import android.webkit.WebView;
import android.window.BackEvent;
import android.window.OnBackAnimationCallback;
import android.window.OnBackInvokedDispatcher;

/**
 * Android's predictive Back (14 and later; MainActivity alone has opted in, native/android/manifest.mjs): the gesture as
 * the finger draws it, told to the page as «ktback» — what Back is about to put away follows the finger
 * (src/ui/backPeek.ts) — and, let go, the same press as the Back key's (the App plugin's event, src/ui/backnav.ts).
 * A class of its own: older Androids, which lack these types, never load it.
 */
@android.annotation.TargetApi(34)
final class KtBack implements OnBackAnimationCallback {
    private final Activity host; private final WebView web; private int told = -1;
    KtBack(Activity host, WebView web) { this.host = host; this.web = web; }
    /** Registered anew each time the app comes to the front: androidx puts its own callback back on every start, and of
     *  two alike the last one is asked. (The keyboard's, put on when it opens, still comes before this one.) */
    void front() {
        try { OnBackInvokedDispatcher d = host.getOnBackInvokedDispatcher(); d.unregisterOnBackInvokedCallback(this); d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this); } catch (Throwable ignored) {}
    }
    private void tell(String what, int pct, boolean right) {
        try { web.evaluateJavascript("window.dispatchEvent(new CustomEvent('ktback',{detail:{on:'" + what + "',p:" + pct / 100f + ",right:" + right + "}}))", null); } catch (Throwable ignored) {}
    }
    @Override public void onBackStarted(BackEvent e) { told = 0; tell("start", 0, e.getSwipeEdge() == BackEvent.EDGE_RIGHT); }
    @Override public void onBackProgressed(BackEvent e) {
        int pct = Math.round(e.getProgress() * 100); if (pct == told) return; told = pct;
        tell("move", pct, e.getSwipeEdge() == BackEvent.EDGE_RIGHT);
    }
    @Override public void onBackCancelled() { tell("cancel", 0, false); }
    @SuppressWarnings("deprecation") @Override public void onBackInvoked() { tell("done", 0, false); host.onBackPressed(); }
}
