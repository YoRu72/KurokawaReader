package app.kurokawa.tools;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * A manga site's own page, shown when the site wants to see its reader, or when the reader wants to sign in there. The app
 * shows it and does nothing to it: no script is put into it, nothing on it is clicked, solved, hidden or timed. Around it
 * stands what the app has to say (src/manga/pageBar.ts' words): whose page it is, one line, and the ways out.
 *
 * It runs in the engine's process (KtMangaService), so the cookies the site gives are the engine's at once. The page calls
 * itself what the engine called itself: a pass is good for that name only.
 */
public class KtMangaPageActivity extends Activity {
    static final String ASK = "ask", WAY = "way", SAID = "said";
    private static KtMangaPageActivity open;
    private WebView wv; private KtBrowserUi ui; private KtMangaPass pass; private ProgressBar bar; private TextView site; private String url = "", chose = ""; private boolean done = false, closing = false, waits = false;

    /** Taken away by the page behind it. */
    static void closeOpen() { KtMangaPageActivity a = open; if (a != null) a.runOnUiThread(a::close); }
    static boolean isOpen() { return open != null; }

    @Override protected void onCreate(Bundle b) {
        KtMangaService.first(this);
        super.onCreate(b);
        JSONObject ask; try { ask = new JSONObject(String.valueOf(getIntent().getStringExtra(ASK))); } catch (Exception e) { ask = new JSONObject(); }
        url = ask.optString("url"); waits = ask.optBoolean("waits"); String scheme = String.valueOf(android.net.Uri.parse(url).getScheme());
        JSONObject dress = ask.optJSONObject("dress"), words = ask.optJSONObject("words"); if (words == null) words = new JSONObject();
        ui = new KtBrowserUi(this, dress == null ? new JSONObject() : dress);
        if (!scheme.equals("https") && !scheme.equals("http") || KtMangaPass.hostOf(url).isEmpty()) { leave(false); return; }
        KtMangaPageActivity before = open; open = this; if (before != null && before != this) before.leave(false);
        try { wv = new WebView(this); } catch (Throwable e) { leave(false); return; }
        org.json.JSONArray names = ask.optJSONArray("passes"); String[] passes = { "cf_clearance" }; if (names != null) { passes = new String[names.length()]; for (int i = 0; i < passes.length; i++) passes[i] = names.optString(i); }
        pass = new KtMangaPass(url, waits, ask.optBoolean("sure", true), passes, cookies());
        setContentView(face(words)); bars(); settings(ask.optString("ua"));
        // (By the way the reader has chosen for DNS, which is set first when this process was only just made.)
        Bundle way = getIntent().getBundleExtra(WAY); KtMangaService.before(this, way == null ? new Bundle() : way, () -> { if (!done && wv != null) wv.loadUrl(url); });
    }

    private String cookies() { try { return CookieManager.getInstance().getCookie(url); } catch (Throwable e) { return null; } }

    private void settings(String ua) {
        WebSettings s = wv.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setSupportMultipleWindows(false); s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);
        if (!ua.isEmpty()) s.setUserAgentString(ua);
        // (A check may stand in a frame of another address, which has to remember that it was passed.)
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
        wv.setBackgroundColor(ui.bg());
        wv.setWebViewClient(new WebViewClient() {
            /** The site's links stay here; another app is opened by none of them. */
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { String p = String.valueOf(r.getUrl().getScheme()); return !p.equals("https") && !p.equals("http"); }
            @Override public void onPageStarted(WebView v, String u, Bitmap icon) { pass.begins(u); site.setText(KtMangaPass.hostOf(u)); bar.setVisibility(View.VISIBLE); }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse a) { if (r.isForMainFrame()) pass.refused(a.getStatusCode()); }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) pass.failed(); }
            @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { pass.failed(); h.cancel(); }
            @Override public void onPageFinished(WebView v, String u) { bar.setVisibility(View.INVISIBLE); int through = pass.loaded(cookies()); if (through == KtMangaPass.YES) leave(true); else if (through == KtMangaPass.ASK) KtMangaService.again(url, 15_000, open -> { if (open) leave(true); }); }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { leave(false); return true; }
        });
        wv.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int n) { bar.setProgress(n); }
            @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }
            @Override public void onGeolocationPermissionsShowPrompt(String o, GeolocationPermissions.Callback c) { c.invoke(o, false, false); }
        });
    }

    private View face(JSONObject w) {
        LinearLayout all = ui.col(); all.setBackgroundColor(ui.bg()); all.setLayoutDirection(ui.rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR); all.setFitsSystemWindows(true);
        LinearLayout head = ui.line(); head.setPadding(ui.dp(16), ui.dp(8), ui.dp(16), 0); head.setMinimumHeight(ui.dp(40));
        head.addView(ui.iconView("globe", ui.muted(), 20), KtBrowserUi.lp(ui.dp(24), ui.dp(24)));
        site = ui.addr(KtMangaPass.hostOf(url), 16, ui.fg(), true); site.setSingleLine(true); site.setEllipsize(android.text.TextUtils.TruncateAt.START); site.setPadding(ui.dp(10), 0, ui.dp(10), 0); head.addView(site, KtBrowserUi.grow());
        String step = w.optString("step"); if (!step.isEmpty()) head.addView(ui.text(step, 13, ui.muted(), false)); all.addView(head);
        for (String k : new String[] { "line", "note" }) { String t = w.optString(k); if (t.isEmpty()) continue; TextView v = ui.text(t, "line".equals(k) ? 15 : 13, "line".equals(k) ? ui.fg() : ui.muted(), false); v.setPadding(ui.dp(16), ui.dp(4), ui.dp(16), ui.dp(2)); all.addView(v); }
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal); bar.setProgressTintList(android.content.res.ColorStateList.valueOf(ui.accent())); LinearLayout.LayoutParams bp = KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(3)); bp.topMargin = ui.dp(6); all.addView(bar, bp);
        LinearLayout.LayoutParams wp = KtBrowserUi.lp(KtBrowserUi.FULL, 0); wp.weight = 1; all.addView(wv, wp);
        LinearLayout feet = ui.col(); feet.setPadding(ui.dp(12), ui.dp(8), ui.dp(12), ui.dp(8)); boolean several = !step.isEmpty() || !w.optString("skip").isEmpty();
        // (The way to the same chapter elsewhere has a line of its own: its words are long in some languages.)
        if (!w.optString("other").isEmpty()) { LinearLayout.LayoutParams p = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); p.bottomMargin = ui.dp(8); feet.addView(ui.button(w.optString("other"), false, v -> { chose = "other"; closeOpen(); }), p); }
        java.util.List<View> last = new java.util.ArrayList<>();
        if (!w.optString("skip").isEmpty()) last.add(ui.button(w.optString("skip"), false, v -> { chose = "skip"; closeOpen(); }));
        last.add(ui.button(w.optString("close", "Close"), false, v -> { if (several) chose = "stop"; closeOpen(); }));
        feet.addView(ui.pair(last.toArray(new View[0]))); all.addView(feet); this.several = several; return all;
    }
    private boolean several = false;

    private void bars() { android.view.Window w = getWindow(); w.setStatusBarColor(ui.bg()); w.setNavigationBarColor(ui.bg()); w.getDecorView().setSystemUiVisibility(ui.dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (android.os.Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0)); }

    /** Back goes back in the site's pages first, then out. */
    @Override public boolean onKeyDown(int k, KeyEvent e) {
        if (k != KeyEvent.KEYCODE_BACK) return super.onKeyDown(k, e);
        if (wv != null && wv.canGoBack()) wv.goBack(); else { if (several) chose = "stop"; closeOpen(); } return true;
    }

    /** The reader closes it. Where only the site can tell whether they are through, it is asked first, for a moment. */
    private void close() {
        if (done || closing) return; int through = pass == null ? KtMangaPass.NO : pass.passed(cookies());
        if (through != KtMangaPass.ASK) { leave(through == KtMangaPass.YES); return; }
        closing = true; bar.setIndeterminate(true); bar.setVisibility(View.VISIBLE); KtMangaService.again(url, 4_000, this::leave);
    }

    private void leave(boolean passed) {
        if (done) return; done = true;
        try {
            CookieManager.getInstance().flush();
            // (A check that was not passed changes nothing. A page the reader opened may have signed them in.)
            if (pass != null && (passed || !waits)) KtMangaService.passed(url);
        } catch (Throwable ignored) {}
        JSONObject o = new JSONObject(); try { o.put("passed", passed); if ("other".equals(chose)) o.put("other", true); else if (!chose.isEmpty()) o.put("chose", chose); } catch (Exception ignored) {}
        setResult(RESULT_OK, new Intent().putExtra(SAID, o.toString())); finish();
    }
    @Override protected void onDestroy() { if (open == this) open = null; if (wv != null) { try { wv.stopLoading(); ((android.view.ViewGroup) wv.getParent()).removeView(wv); wv.destroy(); } catch (Throwable ignored) {} wv = null; } super.onDestroy(); KtMangaService.pageGone(); }
}
