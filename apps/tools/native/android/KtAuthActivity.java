package app.kurokawa.tools;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** A site's own page in a WebView of its own: to sign in (it finishes with the first address carrying the marker, such as
 *  the token AniList puts in its pin page's address), or to pass the site's check, which ends when the user closes it.
 *  Only the address is read; the page's content is never touched, nothing is typed, pressed or timed in it, and it is told
 *  nothing but what every WebView says. What such pages need is allowed: storage, the cookies of the frame a check comes
 *  in, a keyboard that leaves the page in sight, and two fingers to make small pictures larger. Back leaves it. */
public class KtAuthActivity extends Activity {
    public static final String EXTRA_URL = "url", EXTRA_MARKER = "marker", EXTRA_TITLE = "title", RESULT_URL = "result";
    private boolean done = false; private WebView wv; private TextView host;

    @Override protected void onDestroy() {
        if (KtPlugin.nextcloudActivity == this) KtPlugin.nextcloudActivity = null;
        if (wv != null) { LinearLayout in = (LinearLayout) wv.getParent(); if (in != null) in.removeView(wv); wv.destroy(); wv = null; }
        super.onDestroy();
    }
    /** (What the page has kept is there for the app's own requests, also when the phone ends the app right after.) */
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); KtPlugin.nextcloudActivity = this;
        String url = getIntent().getStringExtra(EXTRA_URL), marker = getIntent().getStringExtra(EXTRA_MARKER), title = getIntent().getStringExtra(EXTRA_TITLE);
        if (title != null) setTitle(title);
        wv = new WebView(this); WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true); s.setSupportZoom(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);
        CookieManager jar = CookieManager.getInstance(); jar.setAcceptCookie(true); jar.setAcceptThirdPartyCookies(wv, true);
        final ProgressBar prog = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        wv.setWebChromeClient(new WebChromeClient() { @Override public void onProgressChanged(WebView v, int p) { prog.setProgress(p); prog.setVisibility(p < 100 ? View.VISIBLE : View.INVISIBLE); } });
        wv.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return check(r.getUrl().toString()) || !page(r.getUrl()); }
            @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap icon) { check(u); at(u); }
            @Override public void doUpdateVisitedHistory(WebView v, String u, boolean reload) { check(u); at(u); }
            // (The phone took the page's memory back: the window goes, not the app.)
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { finish(); return true; }
            private boolean check(String u) {
                if (done || marker == null || u == null || !u.contains(marker)) return false;
                done = true;
                Intent out = new Intent(); out.putExtra(RESULT_URL, u); setResult(RESULT_OK, out); finish();
                return true;
            }
        });
        setContentView(screen(title, prog)); at(url);
        if (url != null) wv.loadUrl(url);
    }
    /** An address a page can have; another app's (`intent:`, `market:`) would only leave an error in the page's place. */
    private static boolean page(Uri u) { String s = u.getScheme(); return s == null || s.matches("(?i)https?|about|data|blob|javascript"); }
    /** Whose page it is, as it goes from one to the next. */
    private void at(String u) { if (host == null || u == null) return; String h = Uri.parse(u).getHost(); if (h != null) host.setText(h.replaceFirst("^www\\.", "")); }

    private View screen(String title, ProgressBar prog) {
        KtBrowserUi ui = new KtBrowserUi(this, KtBrowserStore.dress(this)); boolean rtl = ui.rtl || getResources().getConfiguration().getLayoutDirection() == View.LAYOUT_DIRECTION_RTL;
        android.view.Window w = getWindow(); w.setStatusBarColor(ui.bg()); w.setNavigationBarColor(ui.bg());
        w.getDecorView().setSystemUiVisibility(ui.dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
        LinearLayout root = ui.col(); root.setBackgroundColor(ui.bg()); root.setFitsSystemWindows(true); root.setLayoutDirection(rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        LinearLayout top = ui.line(); top.setPadding(ui.dp(4), ui.dp(4), ui.dp(12), ui.dp(4)); top.setMinimumHeight(ui.dp(56));
        top.addView(ui.iconButton("close", getString(android.R.string.cancel), v -> finish()));
        LinearLayout names = ui.col(); names.setPaddingRelative(ui.dp(8), 0, 0, 0); host = ui.addr("", title == null || title.isEmpty() ? 16 : 13, ui.muted(), false); host.setSingleLine(true); host.setEllipsize(android.text.TextUtils.TruncateAt.START);
        if (title != null && !title.isEmpty()) { TextView t = ui.text(title, 16, ui.fg(), true); t.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG); t.setSingleLine(true); t.setEllipsize(android.text.TextUtils.TruncateAt.END); names.addView(t); }
        names.addView(host); top.addView(names, KtBrowserUi.grow()); root.addView(top, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP));
        prog.setMax(100); prog.setProgressTintList(android.content.res.ColorStateList.valueOf(ui.accent())); prog.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.TRANSPARENT)); prog.setVisibility(View.INVISIBLE);
        root.addView(prog, KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(3))); root.addView(wv, new LinearLayout.LayoutParams(KtBrowserUi.FULL, 0, 1f));
        wv.requestFocus(); return root;
    }
}
