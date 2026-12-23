package app.kurokawa.tools;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Message;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The app's browser: pages opened in web views of the app's own (their cookies are the ones the app's downloads send,
 * so a site's check passed here holds for them), in tabs, with DNS over HTTPS when it is on (see KtDohWeb). A file a
 * page starts downloading, or a magnet tapped, goes to the app's Add sheet with the page's cookies and address; «Grab»
 * collects what the page links to and the media it loaded and hands them to the app to pick from.
 *
 * What a page may do to the window is KtWebRules.decide's: a window it opens, a jump to another site, another app's
 * link are held, and a small box says where it wants to go (guard, showAsk) — the ads that open on a tap end there —;
 * the same site is never stopped. The words and colours are the app's (KtBrowserUi), what is kept KtBrowserStore's.
 *
 * Getting around: a start page of its own (KtBrowserHome), the tabs as a grid (KtBrowserTabs), bookmarks and history
 * (KtBrowserLists) — each over the page, closed by Back —; the rules for Back, the bars that slide away, the pull that
 * loads again and what fits the words typed are KtBrowserNav's.
 */
public class KtBrowserActivity extends Activity {
    public static final String EXTRA_URL = "url", EXTRA_DRESS = "dress";
    private static final String PRIVATE = "kt-private";
    /** Web views kept alive at once; the tabs beyond are put to sleep (their page and its history kept, opened again when shown). */
    private static final int AWAKE = 5;

    /* ---------- a tab ---------- */
    private static final int CHAIN_NONE = 0, CHAIN_APP = 1, CHAIN_LINK = 2;
    final class Tab {
        String id = Long.toString(System.nanoTime(), 36); WebView wv; Bundle asleep; final boolean priv; Tab opener; boolean desktop;
        /** The page on screen (committed), what was asked for, the title. */
        String page = "", want = "", title = "";
        /** A window a page asked for, held until its address is known and let through. */
        boolean pending;
        /** Its start page is the app's own (not a blank window a page opened and writes in itself). */
        boolean mine;
        /** The address not opened because of its certificate: the app's own word about it is on screen, not the site. */
        String warned = "";
        /** Its pages, for Back; when it was last on screen; the address counted in the history last. */
        final KtBrowserNav.Steps steps = new KtBrowserNav.Steps(); long at; String counted = "";
        /** Who started the load under way: the app itself (every redirect of it goes), or a tapped link (each hop looked at). */
        int chain = CHAIN_NONE; String hopFrom = "";
        long tapAt; volatile String over = ""; final java.util.LinkedHashSet<String> visited = new java.util.LinkedHashSet<>(); final java.util.HashSet<String> refused = new java.util.HashSet<>();
        final List<String[]> dropped = new ArrayList<>(); int ads; Ask ask;
        /** The way since an address was last typed (see `Trail`); a tab opened by a page goes on from its opener's. Nothing of a private tab's is kept. */
        final List<JSONObject> trail = new ArrayList<>(); String startUrl;
        Tab from(Tab o) { opener = o; if (!priv && !o.priv) { synchronized (o.trail) { trail.addAll(o.trail); } startUrl = o.startUrl; } return this; }
        /** Its first page never came: a file it was opened for, a redirect not let through. */
        boolean bare;
        /** Media the page asked for (a player's video, its playlist), seen as it loads. */
        final Map<String, String> media = new LinkedHashMap<>();
        /** Its cookies: the app's, or a private tab's own (asked for on the main thread, read on the web view's). */
        volatile CookieManager jar = CookieManager.getInstance();
        Tab(boolean priv) { this.priv = priv; }
        String site() { return KtWebRules.siteOfUrl(page); }
        String url() { return page.isEmpty() ? want : page; }
        boolean home() { return mine && KtBrowserNav.start(url()); }
        String name() { return KtBrowserNav.start(url()) && title.isEmpty() ? ui.w("newTab", "New tab") : KtBrowserNav.name(title, url()); }
        String under() { return KtBrowserNav.start(url()) ? "" : KtBrowserNav.under(title, url()); }
    }
    /** What the box asks: the kind of try, where to, the window held for it (null: none). */
    private static final class Ask { final String kind, to; final Tab held; int more; Ask(String kind, String to, Tab held) { this.kind = kind; this.to = to; this.held = held; } }
    final List<Tab> tabs = new ArrayList<>(); Tab cur;

    /** What a probe learnt of each media address: its content type and size (an HLS playlist's size estimated from its lengths and bandwidth). */
    private final Map<String, JSONObject> facts = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ExecutorService probes = java.util.concurrent.Executors.newFixedThreadPool(2);
    /** A HEAD with the page's own headers (and cookies) for the type and the size; an HLS playlist read and its size estimated. */
    private void probe(CookieManager jar, String u, Map<String, String> headers) {
        probes.execute(() -> {
            JSONObject o = new JSONObject();
            try {
                // (0.21 P9: under the browser's own DoH choice — KrDoh.browser, redirects followed through it; plain while it is off.)
                java.net.HttpURLConnection c = KrDoh.browser(() -> KrDoh.openFollowing(new java.net.URL(u))); c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setInstanceFollowRedirects(true);
                boolean hls = u.matches("(?i)^[^?#]*\\.m3u8(\\?.*)?$"); c.setRequestMethod(hls ? "GET" : "HEAD");
                if (headers != null) for (Map.Entry<String, String> e : headers.entrySet()) { String k = e.getKey(); if (k != null && !k.equalsIgnoreCase("range") && !k.equalsIgnoreCase("host") && !k.equalsIgnoreCase("content-length")) try { c.setRequestProperty(k, e.getValue()); } catch (Exception ignored) {} }
                try { String ck = jar.getCookie(u); if (ck != null && !ck.isEmpty()) c.setRequestProperty("Cookie", ck); } catch (Throwable ignored) {}
                int code = c.getResponseCode(); if (code >= 400) { o.put("status", code); facts.put(u, o); return; }
                String type = c.getHeaderField("Content-Type"); if (type != null) o.put("type", type.split(";")[0].trim());
                if (hls) {
                    String text = new String(readAll(c.getInputStream(), 1 << 20), java.nio.charset.StandardCharsets.UTF_8); long est = estimateHls(text, new java.net.URL(u), headers);
                    if (est > 0) { o.put("size", est); o.put("est", true); }
                } else { long len = c.getContentLengthLong(); if (len > 0) o.put("size", len); }
                c.disconnect();
            } catch (Exception e) { /* nothing learnt */ }
            facts.put(u, o);
        });
    }
    private static byte[] readAll(java.io.InputStream in, int max) throws java.io.IOException { java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0 && b.size() < max) b.write(buf, 0, n); in.close(); return b.toByteArray(); }
    /** The playlist's size in bytes, estimated: the best variant's bandwidth × the media playlist's summed lengths. */
    private static long estimateHls(String text, java.net.URL base, Map<String, String> headers) {
        try {
            long bw = 0; String variant = null; String pending = null;
            for (String raw : text.split("\\r?\\n")) { String l = raw.trim(); if (l.startsWith("#EXT-X-STREAM-INF:")) { pending = l; continue; } if (l.isEmpty() || l.startsWith("#")) continue; if (pending != null) { java.util.regex.Matcher m = java.util.regex.Pattern.compile("BANDWIDTH=(\\d+)").matcher(pending); long b = m.find() ? Long.parseLong(m.group(1)) : 0; if (b > bw) { bw = b; variant = l; } pending = null; } }
            String media = text;
            if (variant != null) { final java.net.URL vu = new java.net.URL(base, variant); java.net.HttpURLConnection c = KrDoh.browser(() -> KrDoh.openFollowing(vu)); c.setConnectTimeout(8000); c.setReadTimeout(8000); if (headers != null) for (Map.Entry<String, String> e : headers.entrySet()) { String k = e.getKey(); if (k != null && !k.equalsIgnoreCase("range") && !k.equalsIgnoreCase("host")) try { c.setRequestProperty(k, e.getValue()); } catch (Exception ignored) {} } media = new String(readAll(c.getInputStream(), 1 << 20), java.nio.charset.StandardCharsets.UTF_8); c.disconnect(); }
            double secs = 0; for (String raw : media.split("\\r?\\n")) { String l = raw.trim(); if (l.startsWith("#EXTINF:")) { try { secs += Double.parseDouble(l.substring(8).split(",")[0].trim()); } catch (Exception ignored) {} } }
            if (secs <= 0) return 0; if (bw <= 0) bw = 2_500_000; return (long) (secs * bw / 8);
        } catch (Exception e) { return 0; }
    }

    KtBrowserUi ui; private final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
    FrameLayout root; private FrameLayout stage; private LinearLayout askBox, top; private View suggest; private EditText bar; private ImageView reload, lead, leave, menuBtn, backBtn, fwd; private TextView tabCount, grabBtn, findCount; private ProgressBar prog; private LinearLayout bottom, findBar; private EditText findIn; private boolean loading;

    /* ---------- DNS over HTTPS: its sheet, reached from the menu and the site's ---------- */
    private static volatile KtBrowserActivity shown;
    static void dohEvent(String json) { KtBrowserActivity a = shown; if (a != null) a.h.post(() -> { if (a.dohSheet != null) a.fillDoh(false); }); }
    /** How it fares, in a word. */
    private String dohSaid() { String st = KrDoh.browserOn() ? KrDoh.state : "off"; return "ok".equals(st) ? ui.w("dohOk", "Working") : "failed".equals(st) ? ui.w("dohFailed", "Failed: {e}", "e", "").replaceAll("[\\s:：]+$", "") : "resolving".equals(st) ? ui.w("dohResolving", "Resolving…") : "off".equals(st) ? ui.w("dohIsOff", "Off") : ui.w("dohReady", "Ready, nothing asked yet"); }
    private Dialog dohSheet; private LinearLayout dohRows;
    /** The state with its light, the page, the app's proxy, each resolver with how it last fared (filled again while a test runs), the last events. */
    private void dohDialog() {
        dohRows = ui.col();
        LinearLayout acts = ui.pair(ui.button(ui.w(KrDoh.browserOn() ? "dohOff" : "dohOn", KrDoh.browserOn() ? "Turn off" : "Turn on"), false, v -> {
                // (The browser's own switch: apart from the app's Settings, which it neither reads nor changes.)
                String np = KrDoh.browserOn() ? "off" : "auto"; KrDoh.browserProvider = np; getSharedPreferences("kt", MODE_PRIVATE).edit().putString("dohBrowser", np).apply(); if (dohSheet != null) dohSheet.dismiss(); h.postDelayed(this::again, 900); }),
            ui.button(ui.w("dohTest", "Test"), true, v -> { fillDoh(true); new Thread(() -> { try { KrDoh.browser(() -> KrDoh.probe()); } catch (Exception ignored) {} h.post(() -> { fillDoh(false); }); }, "kt-doh-probe").start(); }));
        fillDoh(false); Dialog d = ui.sheet(ui.w("dohTitle", "DNS over HTTPS"), dohRows, acts); d.setOnDismissListener(x -> { dohSheet = null; dohRows = null; }); dohSheet = d; d.show();
    }
    private void dohRow(int light, String name, String detail) {
        LinearLayout r = ui.line(); r.setPadding(ui.dp(12), ui.dp(8), ui.dp(12), ui.dp(8)); View dot = new View(this); dot.setBackground(ui.shape(light, 6)); LinearLayout.LayoutParams p = KtBrowserUi.lp(ui.dp(10), ui.dp(10)); p.setMarginEnd(ui.dp(10)); r.addView(dot, p);
        r.addView(ui.text(name, 15, ui.fg(), false), KtBrowserUi.grow()); if (detail != null && !detail.isEmpty()) { TextView t = ui.addr(detail, 13, ui.muted(), false); t.setMaxLines(2); t.setMaxWidth(ui.dp(190)); r.addView(t); } dohRows.addView(r);
    }
    private void dohHead(String s) { TextView t = ui.text(s, 12, ui.muted(), true); t.setPadding(ui.dp(12), ui.dp(10), ui.dp(12), ui.dp(2)); dohRows.addView(t); }
    private void fillDoh(boolean testing) {
        if (dohRows == null) return; JSONObject st; try { st = KrDoh.browser(KrDoh::status); } catch (Exception e) { st = new JSONObject(); } dohRows.removeAllViews();
        String state = st.optString("state", "off"), prov = st.optString("provider", "off"); boolean on = KrDoh.browserOn();
        String said = testing ? ui.w("dohTesting", "Testing the resolvers…") : !on ? ui.w("dohIsOff", "Off") : state.equals("ok") ? ui.w("dohOk", "Working") + (st.optString("lastResolver").isEmpty() ? "" : " · " + st.optString("lastResolver")) + (st.optLong("lastMs", -1) >= 0 ? " · " + st.optLong("lastMs") + " ms" : "") : state.equals("failed") ? ui.w("dohFailed", "Failed: {e}", "e", st.optString("lastError")) : state.equals("resolving") ? ui.w("dohResolving", "Resolving…") : ui.w("dohReady", "Ready, nothing asked yet");
        dohRow(testing || state.equals("resolving") ? ui.busy() : state.equals("ok") ? ui.good() : state.equals("failed") ? ui.error() : ui.muted(), said, "off".equals(prov) ? "" : "auto".equals(prov) ? ui.w("dohAuto", "automatic") : prov);
        TextView hint = ui.text(ui.w("dohHint", "For this browser alone: names are asked of an encrypted resolver, so sites the network hides by name open all the same. The app's own settings and connections are not touched."), 13, ui.muted(), false); hint.setPadding(ui.dp(12), ui.dp(4), ui.dp(12), ui.dp(4)); dohRows.addView(hint);
        if (!on) return;
        String host = cur == null ? "" : KtWebRules.hostOf(cur.page);
        if (!host.isEmpty()) { boolean forced = KrDoh.isForcedBrowser(host); Boolean need; try { need = KrDoh.browser(() -> KrDoh.neededCached(host)); } catch (Exception e) { need = null; } dohRow(forced || Boolean.TRUE.equals(need) ? ui.good() : ui.muted(), host, forced ? ui.w("dohForced", "through DoH") : Boolean.TRUE.equals(need) ? ui.w("dohHidden", "through DoH: hidden by the network") : Boolean.FALSE.equals(need) ? ui.w("dohDirect", "direct") : ui.w("dohUnknown", "not checked yet")); }
        JSONObject px = KrDohProxy.status(); boolean run = px.optBoolean("running");
        dohRow(run ? ui.good() : ui.error(), ui.w("dohProxy", "App proxy"), run ? "127.0.0.1:" + px.optInt("port") + " · ↑" + KtBrowserUi.human(px.optLong("up")) + " ↓" + KtBrowserUi.human(px.optLong("down")) : ui.w("dohProxyOff", "not running"));
        dohRow(ui.muted(), ui.w("dohSplit", "Split TLS hello"), st.optString("split", "auto"));
        JSONArray rs = st.optJSONArray("resolvers"); if (rs != null && rs.length() > 0) dohHead(ui.w("dohResolvers", "Resolvers"));
        if (rs != null) for (int i = 0; i < rs.length(); i++) { JSONObject r = rs.optJSONObject(i); if (r == null) continue; boolean asked = r.optLong("ms", -1) >= 0 || r.optBoolean("ok"); dohRow(testing ? ui.busy() : !asked ? ui.muted() : r.optBoolean("ok") ? ui.good() : ui.error(), r.optString("id"), testing ? "…" : !asked ? ui.w("dohNotAsked", "not asked") : r.optBoolean("ok") ? r.optString("shape") + " · " + r.optLong("ms") + " ms" : r.optString("error")); }
        JSONArray log = st.optJSONArray("log"); if (log == null || log.length() == 0) return; dohHead(ui.w("dohRecent", "Recent"));
        for (int i = log.length() - 1, n = 0; i >= 0 && n < 8; i--, n++) { JSONObject e = log.optJSONObject(i); if (e == null) continue; String k = e.optString("kind"), msg = e.optString("msg"); long s = Math.max(0, (System.currentTimeMillis() - e.optLong("at")) / 1000);
            dohRow(k.equals("fail") ? ui.error() : k.equals("resolve") || k.equals("unblock") || k.equals("force") ? ui.good() : ui.muted(), k + (e.optString("host").isEmpty() ? "" : " · " + e.optString("host")), (s < 60 ? s + "s" : s < 3600 ? s / 60 + "m" : s / 3600 + "h") + (e.optString("ip").isEmpty() ? "" : " → " + e.optString("ip")) + (e.optLong("ms", -1) >= 0 ? " " + e.optLong("ms") + "ms" : "") + (msg.isEmpty() || msg.equals("ok") || msg.equals("start") ? "" : " " + msg)); }
    }

    /* The way to a download, kept with it: the pages and what was tapped on each (its words, its link, its kind), so
       a link that runs out (signed links: itch.io, cloud storage) can be got again by going the same way. */
    /** Replaying a way: the download it is for, the steps; told back as «relink». */
    private int replayAt = 0; private String replayId; private JSONArray replay; private Tab replayTab;
    static final String TRAIL_JS = "(function(){if(window.__ktTrail)return;window.__ktTrail=1;document.addEventListener('click',function(e){var el=e.target&&e.target.closest?e.target.closest('a,button,input[type=submit],input[type=button],[role=button],[onclick]'):null;if(!el)return;var t=(el.innerText||el.value||el.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,80);var same=[].slice.call(document.querySelectorAll(el.tagName)).filter(function(x){return (x.innerText||x.value||x.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,80)===t;});try{KtTrail.step(JSON.stringify({url:location.href,text:t,tag:el.tagName.toLowerCase(),href:el.getAttribute('href')||'',id:el.id||'',cls:(el.className&&el.className.baseVal===undefined?el.className:'').slice(0,80),n:same.indexOf(el)}));}catch(x){}},true);})();";
    /** A replay's step on this page: the element found (by its id, its link, its words and kind, its place among
     *  the same) and tapped; tried for a few seconds while the page fills in. */
    static String replayJs(JSONArray steps, int after) {
        return "(function(S,A){if(window.__ktBusy)return 'busy';if(window.__ktDone>A)A=window.__ktDone;var path=function(u){try{var x=new URL(u,location.href);return x.host+x.pathname;}catch(e){return u;}};var here=path(location.href);var norm=function(s){return (s||'').replace(/\\s+/g,' ').trim().slice(0,80);};"
            + "var host=function(u){try{return new URL(u,location.href).host;}catch(e){return '';}};var C=[],i;for(i=A+1;i<S.length;i++)if(!S[i].start&&path(S[i].url)===here)C.push(i);"
            // (A page whose address changes every visit — a download page with its own key —: the steps on the same site next. Then any later
            // step at all: the start page redirected elsewhere — example.com to www.example.com —, or a page that was not recorded — a
            // page still loading its ads when it was tapped —: its button looked for here anyway.)
            + "for(i=A+1;i<S.length;i++)if(!S[i].start&&C.indexOf(i)<0&&host(S[i].url)===location.host)C.push(i);for(i=A+1;i<S.length;i++)if(!S[i].start&&C.indexOf(i)<0)C.push(i);if(!C.length)return 'nostep';var idx=C[0],tries=0;window.__ktBusy=1;"
            + "var find1=function(st){var el=null;if(st.id)el=document.getElementById(st.id);"
            + "if(!el&&st.href&&!/^javascript:|^#$/.test(st.href)){var hp=path(st.href);el=[].slice.call(document.querySelectorAll('a[href]')).filter(function(a){return path(a.getAttribute('href'))===hp;})[0]||null;}"
            + "if(!el&&st.text){var c=[].slice.call(document.querySelectorAll(st.tag||'*')).filter(function(x){return norm(x.innerText||x.value||x.getAttribute('aria-label'))===st.text;});el=c[Math.min(st.n>0?st.n:0,c.length-1)]||null;}return el;};"
            + "var find=function(){for(var k=0;k<C.length;k++){var el=find1(S[C[k]]);if(el){idx=C[k];return el;}}return null;};"
            + "var go=function(){var el=find();if(el){el.scrollIntoView({block:'center'});setTimeout(function(){window.__ktBusy=0;window.__ktDone=idx;try{KtTrail.replayed(idx);}catch(e){}el.click();},350);return;}if(++tries<16)setTimeout(go,500);else{window.__ktBusy=0;try{KtTrail.missing(idx);}catch(e){}}};setTimeout(go,700);return 'step '+idx;})(" + steps.toString() + "," + after + ")";
    }
    /** Told by every page, before its own scripts where the web view can: a tap on a link that cannot be seen (a clear
     *  sheet laid over the page, an anchor without a word or a picture) is no choice of the user's. Which link was
     *  tapped is the web view's own word (linkUnderTap), not the page's: a page can only make itself stricter. */
    static final String GUARD_JS = "(function(){if(window.__ktGuard)return;window.__ktGuard=1;var B=window.KtTrail,O=B&&B.over,A=Reflect.apply;if(!O)return;document.addEventListener('click',function(e){if(!e.isTrusted)return;var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;var r=a.getBoundingClientRect(),n=a,o=1;for(;n&&n.nodeType===1;n=n.parentElement)o*=parseFloat(getComputedStyle(n).opacity);var words=(a.innerText||'').trim(),pic=a.querySelector('img,svg,picture,video,canvas')||getComputedStyle(a).backgroundImage!=='none';var hid=o<.15||(!words&&!pic)||(r.width*r.height>innerWidth*innerHeight*.5&&words.length<3);A(O,B,[hid?a.href:'']);},true);})();";
    public class Trail {
        private final Tab t; Trail(Tab t) { this.t = t; }
        @android.webkit.JavascriptInterface public void over(String href) { t.over = href == null ? "" : href; }
        @android.webkit.JavascriptInterface public void step(String json) { /* (a private tab's steps are no other tab's) */ if (t.priv) return; try { JSONObject o = new JSONObject(json); synchronized (t.trail) { t.trail.add(o); while (t.trail.size() > 30) t.trail.remove(0); } } catch (Exception ignored) {} }
        @android.webkit.JavascriptInterface public void replayed(int i) { h.post(() -> { replayAt = Math.max(replayAt, i); say(ui.w("step", "Step {n}", "n", ui.n(i))); /* (a step that opens something on the same page — a dialog —: the next one looked for there too) */ h.postDelayed(() -> { if (replay != null && t.wv != null) t.wv.evaluateJavascript(replayJs(replay, replayAt), null); }, 1600); }); }
        @android.webkit.JavascriptInterface public void missing(int i) { h.post(() -> say(ui.w("stepMissing", "The same button was not found; go on by hand"))); }
    }
    void say(String m) { try { Toast.makeText(this, m, Toast.LENGTH_SHORT).show(); } catch (Throwable ignored) {} }
    private String rule(String site) { return KtBrowserStore.rule(this, site); }
    void copy(String s) { try { ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(android.content.ClipData.newPlainText("url", s)); say(ui.w("copied", "Copied")); } catch (Throwable ignored) {} }

    /* ---------- the screen ---------- */
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); try { String d = getIntent().getStringExtra(EXTRA_DRESS); if (d != null) { JSONObject o = new JSONObject(d); KtBrowserStore.keepDress(this, o.optJSONObject("words"), o.optJSONObject("look")); } } catch (Exception ignored) {}
        KtPlugin.browserAlone(this); cleanPrivate(); ui = new KtBrowserUi(this, KtBrowserStore.dress(this)); adBlock = KtBrowserStore.adblock(this); bars();
        root = new FrameLayout(this) { @Override public boolean dispatchTouchEvent(MotionEvent e) { if (e.getActionMasked() == MotionEvent.ACTION_DOWN && snack != null && outside(snack, e)) noSnack(); return super.dispatchTouchEvent(e); } };
        root.setBackgroundColor(ui.bg()); root.setFitsSystemWindows(true); root.setFocusableInTouchMode(true); /* (the address is not what is focused first) */ root.setLayoutDirection(ui.rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        stage = new FrameLayout(this); root.addView(stage); pullView = ui.iconView("reload", ui.onAccent(), 20); pullView.setBackground(ui.shape(ui.accent(), 20)); pullView.setElevation(ui.dp(4)); pullView.setVisibility(View.GONE); stage.addView(pullView, new FrameLayout.LayoutParams(ui.dp(40), ui.dp(40), Gravity.TOP | Gravity.CENTER_HORIZONTAL));
        prog = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal); prog.setMax(100); prog.setProgressTintList(android.content.res.ColorStateList.valueOf(ui.accent())); prog.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.TRANSPARENT)); prog.setVisibility(View.INVISIBLE); root.addView(prog);
        top = topBar(); root.addView(top); bottom = bottomBar(); root.addView(bottom); findBar = findBar(); findBar.setVisibility(View.GONE); root.addView(findBar); low = KtBrowserStore.prefs(this).optBoolean("bottom"); pull = new KtBrowserNav.Pull(ui.dp(64));
        // (The keyboard over a page's own field: the row of buttons makes room for it.)
        root.addOnLayoutChangeListener((v, l, t, r, b2, ol, ot, or, ob) -> { if (r - l != or - ol) tallest = 0; tallest = Math.max(tallest, b2 - t); boolean k = tallest - (b2 - t) > ui.dp(140); if (k != keys) { keys = k; h.post(this::place); } });
        setContentView(root); place(); android.webkit.WebIconDatabase icons = null; try { icons = android.webkit.WebIconDatabase.getInstance(); icons.open(getCacheDir().getPath()); /* (asked for once: the web view then tells each page's icon) */ } catch (Throwable ignored) {}
        // The tabs left open before, each asleep until it is shown; then what the app asked for: a way to replay, an address, or nothing (the tab last on screen).
        JSONArray kept = KtBrowserStore.tabs(this); Map<Tab, String> from = new java.util.HashMap<>(); for (int i = 0; i < kept.length(); i++) { JSONObject o = kept.optJSONObject(i); if (o == null || o.optString("url").isEmpty()) continue; Tab t = new Tab(false); t.id = o.optString("id", t.id); t.want = t.page = o.optString("url"); t.title = o.optString("title"); t.desktop = o.optBoolean("desktop"); t.at = o.optLong("at"); t.mine = true; tabs.add(t); from.put(t, o.optString("from")); }
        for (Map.Entry<Tab, String> e : from.entrySet()) for (Tab t : tabs) if (t.id.equals(e.getValue())) e.getKey().opener = t;
        String start = getIntent().getStringExtra(EXTRA_URL); if (start == null || b != null) start = ""; /* (made again by Android: what it was opened for is a tab already) */
        try { String r = getIntent().getStringExtra("replay"); if (r != null && b == null) { JSONObject o = new JSONObject(r); replayId = o.optString("id"); replay = o.getJSONArray("trail"); if (replay.length() > 0) start = replay.getJSONObject(0).optString("url", start); say(ui.w("relinkStart", "Getting a new link the same way…")); h.postDelayed(() -> { if (replay != null) { say(ui.w("relinkNone", "No new link was found")); replayEvent(null); finish(); } }, 120000); } } catch (Exception ignored) { replay = null; }
        if (replay != null) { replayTab = new Tab(false); tabs.add(replayTab); show(replayTab); go(start); return; }
        // (-1: the start page was on screen.)
        int at = KtBrowserStore.activeTab(this); if (start.isEmpty() && at >= 0 && !tabs.isEmpty()) { show(tabs.get(Math.min(tabs.size() - 1, at))); return; }
        for (Tab t : tabs) if (!start.isEmpty() && start.equals(t.page)) { show(t); return; }
        newTab(start.isEmpty() ? null : start, false);
    }
    /** The system's bars in the page's colours, their icons dark on a light theme. */
    private void bars() { android.view.Window w = getWindow(); w.setStatusBarColor(ui.bg()); w.setNavigationBarColor(ui.bg()); w.getDecorView().setSystemUiVisibility(ui.dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (android.os.Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0)); }
    private LinearLayout topBar() {
        LinearLayout l = ui.line(); l.setBackgroundColor(ui.bg()); l.setClickable(true); l.setPadding(ui.dp(2), ui.dp(4), ui.dp(2), ui.dp(4)); l.addView(leave = ui.iconButton("close", ui.w("close", "Close the browser"), v -> finish()));
        Pill pill = new Pill(); pill.setBackground(ui.shape(ui.box(), 24)); pill.setLayoutDirection(View.LAYOUT_DIRECTION_LTR); lead = ui.iconButton("search", "", v -> { if (cur != null && !cur.home()) siteSheet(); else bar.requestFocus(); }); pill.addView(lead, KtBrowserUi.lp(ui.dp(48), ui.dp(48)));
        bar = new EditText(this) {
            // (Back while typing: the keyboard and the suggestions go together.)
            @Override public boolean onKeyPreIme(int k, KeyEvent e) { if (k == KeyEvent.KEYCODE_BACK && e.getAction() == KeyEvent.ACTION_UP && hasFocus()) { untype(); return true; } return super.onKeyPreIme(k, e); }
        };
        bar.setSingleLine(true); bar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); bar.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI); bar.setTextSize(15); bar.setBackground(null); bar.setPadding(0, 0, 0, 0); bar.setTextColor(ui.fg()); bar.setHintTextColor(ui.muted()); bar.setHint(ui.w("address", "Address or search")); bar.setSelectAllOnFocus(true); bar.setTextDirection(View.TEXT_DIRECTION_LTR);
        bar.setOnEditorActionListener((v, id, ev) -> { if (id == EditorInfo.IME_ACTION_GO || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) { go(bar.getText().toString()); return true; } return false; });
        bar.setOnFocusChangeListener((v, f) -> { slide(false); if (f && cur != null) { bar.setText(cur.home() ? "" : cur.url()); bar.selectAll(); } leave.setVisibility(f ? View.GONE : View.VISIBLE); place(); paintBar(); if (f) suggest(); else noSuggest(); });
        KtBrowserUi.typed(bar, s -> { if (bar.hasFocus()) { paintBar(); suggest(); } });
        pill.addView(bar, new LinearLayout.LayoutParams(0, ui.dp(48), 1f)); reload = ui.iconButton("reload", ui.w("reload", "Reload"), v -> { if (bar.hasFocus()) { bar.setText(""); return; } if (cur == null || cur.wv == null) return; if (loading) cur.wv.stopLoading(); else again(); }); pill.addView(reload);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ui.dp(48), 1f); p.setMarginEnd(ui.dp(4)); p.setMarginStart(ui.dp(4)); l.addView(pill, p); return l;
    }
    /** The address's pill: pushed sideways, the tab beside it (the private ones among themselves). */
    private final class Pill extends LinearLayout {
        private float x0, y0; private boolean on; private final int slop = android.view.ViewConfiguration.get(KtBrowserActivity.this).getScaledTouchSlop() * 2;
        Pill() { super(KtBrowserActivity.this); setGravity(Gravity.CENTER_VERTICAL); }
        @Override public boolean onInterceptTouchEvent(MotionEvent e) {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN) { x0 = e.getRawX(); y0 = e.getRawY(); on = false; }
            else if (e.getActionMasked() == MotionEvent.ACTION_MOVE && !on && !bar.hasFocus() && Math.abs(e.getRawX() - x0) > slop && Math.abs(e.getRawX() - x0) > 2 * Math.abs(e.getRawY() - y0)) { on = true; x0 = e.getRawX(); }
            return on;
        }
        @Override public boolean onTouchEvent(MotionEvent e) {
            if (!on) return super.onTouchEvent(e); float d = e.getRawX() - x0; Tab to = beside(d < 0 == !ui.rtl ? 1 : -1);
            if (e.getActionMasked() == MotionEvent.ACTION_MOVE) { setTranslationX(to == null ? d / 5 : d); setAlpha(to == null ? 1 : Math.max(.3f, 1 - Math.abs(d) / getWidth())); }
            else if (e.getActionMasked() == MotionEvent.ACTION_UP || e.getActionMasked() == MotionEvent.ACTION_CANCEL) { on = false; if (e.getActionMasked() == MotionEvent.ACTION_UP && to != null && Math.abs(d) > ui.dp(72)) { show(to); setTranslationX(-Math.signum(d) * ui.dp(96)); setAlpha(.3f); } animate().translationX(0).alpha(1).setDuration(180); }
            return true;
        }
    }
    /** The next tab of the same kind (step 1), or the one before (-1); null at the end. */
    private Tab beside(int step) { for (int i = tabs.indexOf(cur) + step; cur != null && i >= 0 && i < tabs.size(); i += step) if (tabs.get(i).priv == cur.priv) return tabs.get(i); return null; }
    private LinearLayout bottomBar() {
        LinearLayout l = ui.line(); l.setBackgroundColor(ui.bg()); l.setClickable(true); l.setPadding(ui.dp(4), 0, ui.dp(4), 0); l.setGravity(Gravity.CENTER);
        backBtn = ui.iconButton("back", ui.w("back", "Back"), v -> back()); backBtn.setOnLongClickListener(v -> { stepsSheet(true); return true; }); fwd = ui.iconButton("forward", ui.w("forward", "Forward"), v -> { if (cur != null) step(cur.steps.forward()); }); fwd.setOnLongClickListener(v -> { stepsSheet(false); return true; });
        FrameLayout count = new FrameLayout(this); tabCount = ui.text("1", 13, ui.fg(), true); tabCount.setGravity(Gravity.CENTER); tabCount.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); android.graphics.drawable.GradientDrawable edge = ui.shape(Color.TRANSPARENT, 7); edge.setStroke(ui.dp(2), ui.fg()); tabCount.setBackground(edge); count.addView(tabCount, new FrameLayout.LayoutParams(ui.dp(26), ui.dp(26), Gravity.CENTER));
        count.setLayoutParams(KtBrowserUi.lp(ui.dp(48), ui.dp(48))); count.setBackground(ui.press(0, 24)); count.setClickable(true); count.setFocusable(true); count.setOnClickListener(v -> tabsPanel(cur != null && cur.priv)); count.setOnLongClickListener(v -> { if (cur != null && cur.priv) privateTab(); else newTab(null, false); return true; }); KtBrowserUi.role(count);
        View[] vs = { backBtn, fwd, grabBtn = ui.button(ui.w("grab", "Grab"), false, v -> grab()), count, menuBtn = ui.iconButton("menu", ui.w("menu", "Menu"), v -> menu()) };
        for (int i = 0; i < vs.length; i++) { if (i > 0) { View gap = new View(this); l.addView(gap, new LinearLayout.LayoutParams(0, 1, 1f)); } l.addView(vs[i]); } return l;
    }

    /* ---------- where the bars stand ---------- */
    /** The address bar under the page (the user's choice); a keyboard is open over a page. */
    private boolean low, keys, away; private int tallest; private long still; private final KtBrowserNav.Bars bars = new KtBrowserNav.Bars();
    private int over() { return low ? 0 : ui.dp(56); }
    private int under() { return (low ? ui.dp(56) : 0) + (bar.hasFocus() || keys && findBar.getVisibility() != View.VISIBLE ? 0 : ui.dp(56)); }
    private static FrameLayout.LayoutParams at(int height, int gravity, int top, int bottom) { FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(KtBrowserUi.FULL, height, gravity); p.topMargin = top; p.bottomMargin = bottom; return p; }
    /** Everything in its place, the bars there or away. */
    private void place() {
        stage.animate().cancel(); top.animate().cancel(); bottom.animate().cancel(); int bar56 = ui.dp(56), u = under(), rows = u - (low ? bar56 : 0); boolean f = findBar.getVisibility() == View.VISIBLE; bottom.setVisibility(rows == 0 || f ? View.GONE : View.VISIBLE);
        stage.setTranslationY(0); stage.setLayoutParams(at(KtBrowserUi.FULL, Gravity.TOP, away ? 0 : over(), away ? 0 : u)); top.setLayoutParams(at(bar56, low ? Gravity.BOTTOM : Gravity.TOP, 0, low ? rows : 0)); bottom.setLayoutParams(at(bar56, Gravity.BOTTOM, 0, 0)); findBar.setLayoutParams(at(bar56, Gravity.BOTTOM, 0, 0)); prog.setLayoutParams(at(ui.dp(3), low ? Gravity.BOTTOM : Gravity.TOP, away ? 0 : over(), low && !away ? u : 0));
        top.setTranslationY(away ? low ? u : -bar56 : 0); bottom.setTranslationY(away ? u : 0);
    }
    /** The bars slid away, or back. The page keeps one height while they move — made again once, at the start of going or
     *  the end of coming —, and what is under the finger stays under it: the page moves up by what its own roll takes back. */
    private void slide(boolean to) {
        if (to == away) return; if (to && (bar.hasFocus() || keys || findBar.getVisibility() == View.VISIBLE || panel != null || suggest != null || cur == null || cur.ask != null || cur.home() || replay != null || touchRead())) { bars.back(); return; }
        place(); away = to; still = android.os.SystemClock.uptimeMillis() + 260; int t = over(), u = under(); if (to) stage.setLayoutParams(at(KtBrowserUi.FULL, Gravity.TOP, t, -t));
        stage.animate().translationY(to ? -t : t).setDuration(170).withEndAction(this::place); top.animate().translationY(to ? low ? u : -t : 0).setDuration(170); bottom.animate().translationY(to ? u : 0).setDuration(170); if (!to) bars.back();
    }
    /** (A screen reader goes through what is on the screen: nothing slides away from it.) */
    private boolean touchRead() { android.view.accessibility.AccessibilityManager m = (android.view.accessibility.AccessibilityManager) getSystemService(ACCESSIBILITY_SERVICE); return m != null && m.isTouchExplorationEnabled(); }

    /* ---------- pulled down to load again ---------- */
    private KtBrowserNav.Pull pull; private ImageView pullView; private float drawn;
    private void pullTo(float d) { drawn = d; pullView.setVisibility(d > 0 ? View.VISIBLE : View.GONE); pullView.setTranslationY(d - ui.dp(40)); pullView.setRotation(d * 3); pullView.setAlpha(pull.ready(d) ? 1f : .6f); if (d > 0) pullView.bringToFront(); }
    /** A finger on the page: told to the tab (a tap is what lets a page open things), to Back's list, to the pull. */
    private void touched(Tab t, MotionEvent e) {
        t.steps.touch();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: if (bar.hasFocus()) untype(); if (t == cur) pull.down(e.getRawY(), t.wv.getScrollY() <= 0 && !loading); break;
            case MotionEvent.ACTION_POINTER_DOWN: pull.cancel(); pullTo(0); break;
            case MotionEvent.ACTION_MOVE: if (t == cur) { float d = pull.move(e.getRawY(), t.wv.getScrollY() <= 0); if (d != drawn) pullTo(d); } break;
            case MotionEvent.ACTION_UP: t.tapAt = android.os.SystemClock.uptimeMillis(); if (t == cur) { boolean go = pull.up(drawn); pullTo(0); if (go) again(); } break;
            case MotionEvent.ACTION_CANCEL: pull.cancel(); pullTo(0); break;
            default: break;
        }
    }

    /* ---------- over the page: the tabs, the lists; a word at the bottom with a way back ---------- */
    interface Panel { View view(); /** One step inside it; false when it is to be closed. */ boolean back(); /** What it shows has changed. */ void again(); }
    private Panel panel;
    /** What is under a panel: not read aloud nor reached by keys while it is covered. */
    private void covered(boolean on) { for (int i = 0; i < root.getChildCount(); i++) { View v = root.getChildAt(i); if (v == snack || panel != null && v == panel.view()) continue; v.setImportantForAccessibility(on ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO); if (v instanceof android.view.ViewGroup) ((android.view.ViewGroup) v).setDescendantFocusability(on ? android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS : android.view.ViewGroup.FOCUS_BEFORE_DESCENDANTS); } }
    private void open(Panel p) { dropPanel(); if (bar.hasFocus()) untype(); slide(false); panel = p; covered(true); root.addView(p.view(), new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.FULL)); p.view().setAlpha(0); p.view().animate().alpha(1).setDuration(120); noSnack(); }
    private void dropPanel() { if (panel == null) return; View v = panel.view(); panel = null; try { ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(v.getWindowToken(), 0); } catch (Exception ignored) {} root.removeView(v); covered(false); root.requestFocus(); }
    void closePanel() {
        if (panel == null) return; dropPanel();
        // (Every tab closed in the grid: the start page.)
        if (cur == null && !isFinishing()) { if (tabs.isEmpty()) newTab(null, false); else show(tabs.get(tabs.size() - 1)); } if (home != null && home.getVisibility() == View.VISIBLE) home.fill(); paintBar();
    }
    void tabsPanel(boolean priv) { shoot(cur); open(new KtBrowserTabs(this, priv)); }
    void lists(boolean marks, String folder) { open(new KtBrowserLists(this, marks, folder)); }
    private LinearLayout snack; private final Runnable snackOff = this::noSnack;
    private static boolean outside(View v, MotionEvent e) { android.graphics.Rect r = new android.graphics.Rect(); return !v.getGlobalVisibleRect(r) || !r.contains((int) e.getRawX(), (int) e.getRawY()); }
    void noSnack() { h.removeCallbacks(snackOff); if (snack != null) { root.removeView(snack); snack = null; } }
    void snack(String said, String act, Runnable on) {
        noSnack(); LinearLayout l = ui.line(); l.setBackground(ui.shape(ui.high(), 16)); l.setElevation(ui.dp(8)); l.setPaddingRelative(ui.dp(16), 0, ui.dp(4), 0); l.setMinimumHeight(ui.dp(52)); l.setClickable(true); TextView t = ui.text(said, 14, ui.fg(), false); t.setMaxLines(2); t.setPadding(0, ui.dp(8), 0, ui.dp(8)); l.addView(t, KtBrowserUi.grow());
        if (act != null) { TextView b = ui.button(act, false, v -> { noSnack(); on.run(); }); b.setBackground(ui.press(0, 12)); b.setTextColor(ui.accent()); l.addView(b); } FrameLayout.LayoutParams p = at(KtBrowserUi.WRAP, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL, 0, (panel != null ? ui.dp(72) : away ? 0 : under()) + ui.dp(8)); p.width = Math.min(getResources().getDisplayMetrics().widthPixels - ui.dp(16), ui.dp(480)); snack = l; root.addView(l, p); l.announceForAccessibility(said); h.postDelayed(snackOff, act == null ? 2500 : 6000);
    }
    private LinearLayout findBar() {
        LinearLayout l = ui.line(); l.setBackgroundColor(ui.bg()); l.setClickable(true); l.setPadding(ui.dp(8), ui.dp(4), ui.dp(4), ui.dp(4)); findIn = new EditText(this); findIn.setSingleLine(true); findIn.setTextSize(15); findIn.setTextColor(ui.fg()); findIn.setHintTextColor(ui.muted()); findIn.setHint(ui.w("find", "Find in page")); findIn.setBackground(ui.shape(ui.box(), 24)); findIn.setPadding(ui.dp(16), 0, ui.dp(16), 0); findIn.setImeOptions(EditorInfo.IME_ACTION_SEARCH | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        findIn.addTextChangedListener(new android.text.TextWatcher() { @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {} @Override public void onTextChanged(CharSequence s, int a, int b, int c) { if (cur != null && cur.wv != null) { if (s.length() == 0) { cur.wv.clearMatches(); findCount.setText(""); } else cur.wv.findAllAsync(s.toString()); } } @Override public void afterTextChanged(android.text.Editable e) {} });
        findIn.setOnEditorActionListener((v, id, ev) -> { if (cur != null && cur.wv != null) cur.wv.findNext(true); return true; });
        l.addView(findIn, new LinearLayout.LayoutParams(0, ui.dp(48), 1f)); findCount = ui.addr("", 13, ui.muted(), false); findCount.setPadding(ui.dp(8), 0, ui.dp(4), 0); l.addView(findCount);
        l.addView(ui.iconButton("up", ui.w("prev", "Previous"), v -> { if (cur != null && cur.wv != null) cur.wv.findNext(false); })); l.addView(ui.iconButton("down", ui.w("next", "Next"), v -> { if (cur != null && cur.wv != null) cur.wv.findNext(true); })); l.addView(ui.iconButton("close", ui.w("closeFind", "Close"), v -> find(false))); return l;
    }
    private void find(boolean on) {
        if (on) slide(false); findBar.setVisibility(on ? View.VISIBLE : View.GONE); place(); if (cur == null || cur.wv == null) return; if (!on && findIn.length() == 0 && !findIn.hasFocus()) return;
        InputMethodManager im = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (on) { cur.wv.setFindListener((active, count, done) -> { if (done) findCount.setText(count == 0 ? ui.w("findNone", "Nothing found") : ui.n(active + 1) + " / " + ui.n(count)); }); findIn.setText(""); findIn.requestFocus(); im.showSoftInput(findIn, 0); } else { cur.wv.clearMatches(); im.hideSoftInputFromWindow(findIn.getWindowToken(), 0); }
    }
    /** The bar, the counts and the buttons as the tab on screen has them. */
    private void paintBar() {
        if (cur == null) return; Tab t = cur; boolean typing = bar.hasFocus(), start = t.home(); String u = t.url();
        if (!typing) { bar.setText(start ? "" : KtBrowserNav.bare(u)); bar.setSelection(0); }
        // (The site's own sheet behind it: a lock, or a word of warning; how many tries were stopped.)
        boolean plain = u.regionMatches(true, 0, "http:", 0, 5) || !t.warned.isEmpty(); KtBrowserUi.Icon li = ui.new Icon(start || typing ? "search" : t.priv ? "private" : plain ? "info" : "lock", plain && !typing && !start ? ui.error() : t.priv ? ui.accent() : ui.muted(), ui.dp(18)); li.badge = start || typing || t.dropped.isEmpty() ? "" : ui.n(Math.min(99, t.dropped.size())); lead.setImageDrawable(li); lead.setContentDescription(start || typing ? ui.w("address", "Address or search") : ui.w("siteSheet", "About this site"));
        boolean clear = typing && bar.length() > 0; reload.setVisibility(clear || !typing && !start ? View.VISIBLE : View.GONE); reload.setImageDrawable(ui.new Icon(clear || loading ? "close" : "reload", ui.fg(), ui.dp(20))); reload.setContentDescription(clear ? ui.w("clear", "Clear") : loading ? ui.w("stop", "Stop") : ui.w("reload", "Reload"));
        int kin = 0; for (Tab x : tabs) if (x.priv == t.priv) kin++; tabCount.setText(kin > 99 ? ui.n(99) + "+" : ui.n(kin)); tabCount.setTextSize(kin > 99 ? 9 : 13); ((View) tabCount.getParent()).setContentDescription(ui.w("tabsN", "Open tabs: {n}", "n", ui.n(kin)));
        backBtn.setAlpha(t.steps.back() >= 0 || t.opener != null && tabs.contains(t.opener) ? 1f : .38f); fwd.setAlpha(t.steps.forward() >= 0 ? 1f : .38f);
        int n; synchronized (t.media) { n = t.media.size(); } grabBtn.setAlpha(start ? .38f : 1f); grabBtn.setEnabled(!start); grabBtn.setText(ui.w("grab", "Grab") + (n > 0 ? " · " + ui.n(n) : "")); grabBtn.setContentDescription(ui.w("grabHint", "Grab links; media seen on this page: {n}", "n", ui.n(n)));
        boolean showHome = start; if (showHome && home == null) { home = new KtBrowserHome(this); stage.addView(home, 0, new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.FULL)); }
        if (home != null && (showHome ? home.getVisibility() != View.VISIBLE || homeOf != t : home.getVisibility() == View.VISIBLE)) { home.setVisibility(showHome ? View.VISIBLE : View.GONE); homeOf = showHome ? t : null; if (showHome) { slide(false); home.fill(); home.scrollTo(0, 0); } } if (t.wv != null) t.wv.setVisibility(showHome ? View.INVISIBLE : View.VISIBLE);
    }
    private KtBrowserHome home; private Tab homeOf;
    private void untype() { bar.clearFocus(); root.requestFocus(); try { ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(bar.getWindowToken(), 0); } catch (Exception ignored) {} }
    /** What fits the words typed, over the page: open tabs, bookmarks, pages opened before, then the search; nothing typed yet — the link in the clipboard, the pages opened most. */
    private void suggest() {
        noSuggest(); if (cur == null) return; String q = bar.getText().toString().trim(); boolean none = q.isEmpty() || !cur.home() && q.equals(cur.url()); LinearLayout l = ui.col(); l.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(12)); List<KtBrowserNav.Page> all = new ArrayList<>();
        if (none) {
            if (linkHeld()) l.addView(ui.row("paste", ui.w("pasteGo", "Paste and go"), null, null, v -> { String s = clip(); if (!s.isEmpty()) go(s); }));
            if (!cur.home() && !cur.priv) { JSONArray a = KtBrowserStore.history(this); for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); all.add(new KtBrowserNav.Page("seen", "", o.optString("url"), o.optString("title"), o.optInt("n", 1))); } java.util.Collections.sort(all, (x, y) -> y.n - x.n); java.util.HashSet<String> sites = new java.util.HashSet<>(); sites.add(KtBrowserNav.host(cur.page)); int n = 0; for (KtBrowserNav.Page p : all) if (n < 6 && sites.add(KtBrowserNav.host(p.url))) { l.addView(found(p)); n++; } }
        } else {
            for (Tab t : tabs) if (t != cur && t.priv == cur.priv && !KtBrowserNav.start(t.url())) all.add(new KtBrowserNav.Page("tab", t.id, t.url(), t.title, 0));
            JSONArray a = KtBrowserStore.bookmarks(this); for (int i = 0; i < a.length(); i++) all.add(new KtBrowserNav.Page("mark", "", a.optJSONObject(i).optString("url"), a.optJSONObject(i).optString("title"), 0)); a = KtBrowserStore.history(this); for (int i = 0; i < a.length(); i++) all.add(new KtBrowserNav.Page("seen", "", a.optJSONObject(i).optString("url"), a.optJSONObject(i).optString("title"), a.optJSONObject(i).optInt("n", 1)));
            for (KtBrowserNav.Page p : KtBrowserNav.suggest(q, all, 7)) l.addView(found(p)); String[] e = KtBrowserStore.engine(this); String to = KtWebRules.addressOf(q, e[1]); boolean search = to.startsWith(e[1]);
            if (!search && !to.startsWith("magnet")) l.addView(ui.row("globe", ui.w("openIt", "Open {url}", "url", "\u2068" + KtBrowserNav.bare(to) + "\u2069"), null, null, v -> go(q))); l.addView(ui.row("search", ui.w("searchFor", "Search for «{q}»", "q", "\u2068" + q + "\u2069"), e[0], null, v -> go(e[1] + android.net.Uri.encode(q))));
        }
        // (The field at the bottom: the list stands on it, the best fit nearest the thumb.)
        if (l.getChildCount() == 0) return; if (low) { for (int i = l.getChildCount() - 1; i >= 0; i--) { View v = l.getChildAt(i); l.removeViewAt(i); l.addView(v); } l.setGravity(Gravity.BOTTOM); }
        android.widget.ScrollView sv = new android.widget.ScrollView(this); sv.setFillViewport(low); sv.setBackgroundColor(ui.bg()); sv.setClickable(true); sv.addView(l); suggest = sv; stage.addView(sv, new FrameLayout.LayoutParams(KtBrowserUi.FULL, none && cur.home() ? KtBrowserUi.WRAP : KtBrowserUi.FULL, low ? Gravity.BOTTOM : Gravity.TOP)); if (low) sv.post(() -> sv.fullScroll(View.FOCUS_DOWN));
    }
    private View found(KtBrowserNav.Page p) {
        boolean tab = p.kind.equals("tab"); String name = KtBrowserNav.name(p.title, p.url), under = KtBrowserNav.under(p.title, p.url);
        View into = tab ? null : ui.iconButton("into", ui.w("intoField", "Put in the address field"), v -> { bar.setText(p.url); bar.setSelection(p.url.length()); });
        return ui.rowOf(ui.site(p.url, 28), name, tab ? ui.w("goToTab", "Go to that tab") + (under.isEmpty() ? "" : " · \u2066" + under + "\u2069") : (p.kind.equals("mark") ? "★ " : "") + under, into, v -> { if (!tab) { go(p.url); return; } untype(); for (Tab t : tabs) if (t.id.equals(p.id)) { Tab was = cur; show(t); if (was.home() && !was.priv) closeQuietly(was); return; } });
    }
    private void noSuggest() { if (suggest != null) { stage.removeView(suggest); suggest = null; } }
    /** Whether the clipboard holds a link — by what it says of itself; its text is read on a tap only («{app} pasted from your clipboard» is Android's word for that). */
    private boolean linkHeld() {
        try {
            android.content.ClipDescription d = ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClipDescription(); if (d == null || !d.hasMimeType("text/*")) return false;
            if (android.os.Build.VERSION.SDK_INT < 31 || d.getClassificationStatus() != android.content.ClipDescription.CLASSIFICATION_COMPLETE) return true; return d.getConfidenceScore(android.view.textclassifier.TextClassifier.TYPE_URL) > .4f;
        } catch (Throwable e) { return false; }
    }
    private String clip() { try { android.content.ClipData c = ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClip(); CharSequence s = c == null || c.getItemCount() == 0 ? null : c.getItemAt(0).coerceToText(this); return s == null ? "" : s.toString().trim(); } catch (Throwable e) { return ""; } }

    /* ---------- tabs ---------- */
    private static boolean privateHere() { return WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE); }
    /** A tab beside the one on screen: `url`, or the start page. */
    void newTab(String url, boolean priv) { Tab t = new Tab(priv); t.mine = true; int at = cur == null ? tabs.size() : tabs.indexOf(cur) + 1; tabs.add(at, t); if (url == null) t.want = t.page = KtBrowserNav.START; show(t); if (url != null) go(url); }
    void show(Tab t) {
        dropPanel(); if (bar.hasFocus()) untype(); if (cur != t) { find(false); if (cur != null) { shoot(cur); cur.at = System.currentTimeMillis(); if (cur.wv != null) { cur.wv.onPause(); cur.wv.setVisibility(View.GONE); } } }
        cur = t; t.at = System.currentTimeMillis(); wake(t);
        if (t.wv.getParent() == null) stage.addView(t.wv, 0, new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.FULL)); t.wv.setVisibility(View.VISIBLE); t.wv.onResume(); loading = t.wv.getProgress() < 100 && t.wv.getProgress() > 0; prog.setVisibility(View.INVISIBLE); pull.cancel(); pullTo(0); slide(false); drawAsk(); paintBar(); rest();
    }
    /** Its web view, its pages as they were: this run's state, the one written down, or its address. */
    private void wake(Tab t) {
        if (t.wv != null) return; t.wv = webView(t); Bundle s = t.asleep != null ? t.asleep : t.priv ? null : KtBrowserKeep.state(this, t.id); t.asleep = null; if (t.want.isEmpty()) return; t.chain = CHAIN_APP; android.webkit.WebBackForwardList l = null; try { if (s != null) l = t.wv.restoreState(s); } catch (Throwable ignored) {}
        if (l == null || l.getSize() == 0) load(t, t.want, null); else pagesOf(t);
    }
    /** (The web views of the tabs longest away are let go: their pages come back as they were when shown.) */
    private void rest() {
        List<Tab> up = new ArrayList<>(); for (Tab x : tabs) if (x.wv != null) up.add(x); java.util.Collections.sort(up, (x, y) -> Long.compare(x.at, y.at)); int n = up.size();
        for (Tab x : up) if (n > AWAKE && x != cur && x.ask == null && !x.priv && cur != null && x != cur.opener) { sleep(x); n--; }
    }
    private void sleep(Tab t) { if (t.wv == null) return; if (!t.priv && t.warned.isEmpty()) { Bundle s = new Bundle(); t.wv.saveState(s); if (!s.isEmpty()) { t.asleep = s; KtBrowserKeep.keepState(this, t.id, s); } } t.want = t.url(); drop(t); }
    /** The page as it is on screen, small, for the grid. */
    private void shoot(Tab t) {
        if (t == null || t.priv || t.wv == null || t.wv.getWidth() <= 0 || t.home() || t.wv.getParent() == null || t.wv.getVisibility() != View.VISIBLE) return;
        try { int w = Math.min(ui.dp(200), 480); float k = w / (float) t.wv.getWidth(); android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(w, Math.max(1, Math.min((int) (t.wv.getHeight() * k), w * 5 / 4)), android.graphics.Bitmap.Config.RGB_565); android.graphics.Canvas c = new android.graphics.Canvas(b); c.scale(k, k); c.translate(-t.wv.getScrollX(), -t.wv.getScrollY()); t.wv.draw(c); KtBrowserKeep.put(this, KtBrowserKeep.tab(t.id), b); } catch (Throwable ignored) {}
    }
    private void drop(Tab t) { if (t.wv == null) return; WebView w = t.wv; t.wv = null; if (w.getParent() != null) ((android.view.ViewGroup) w.getParent()).removeView(w); w.stopLoading(); w.destroy(); }
    /** A tab closed; what it held goes to the ones closed lately (not a private one, not a start page, not one whose first page never came). */
    private int take(Tab t) {
        int at = tabs.indexOf(t); if (at < 0) return -1; if (t.ask != null && t.ask.held != null) drop(t.ask.held); t.ask = null; boolean web = t.url().matches("(?i)^https?:.*");
        if (!t.priv && web && !t.bare && t != replayTab) { if (t.wv != null) sleep(t); try { KtBrowserStore.change(this, new JSONObject().put("op", "closed").put("tab", new JSONObject().put("id", t.id).put("url", t.url()).put("title", t.title).put("desktop", t.desktop))); } catch (Exception ignored) {} }
        tabs.remove(t); drop(t); if (homeOf == t) { homeOf = null; home.setVisibility(View.GONE); } if (t.priv) endPrivate(); return at;
    }
    private void closeQuietly(Tab t) { take(t); paintBar(); }
    /** Closed by its page, or by Back: its opener comes, or the tab beside it; the last one gone, the browser. */
    private void closeTab(Tab t) {
        boolean was = t == cur; int at = take(t); if (at < 0) return; if (panel != null) { if (was) cur = null; panel.again(); return; }
        if (tabs.isEmpty()) { cur = null; finish(); return; } if (was) { cur = null; show(t.opener != null && tabs.contains(t.opener) ? t.opener : tabs.get(Math.min(at, tabs.size() - 1))); } else paintBar();
    }
    /** Closed from the grid, which stays; brought back by «Undo». */
    void closeFromList(Tab t) { closeMany(java.util.Collections.singletonList(t)); }
    void closeMany(List<Tab> l) {
        List<Tab> kept = new ArrayList<>(); List<Integer> at = new ArrayList<>(); final Tab was = cur; for (Tab t : l) { if (t == cur) shoot(t); String u = t.url(); int i = take(t); if (i < 0) continue; if (t == cur) cur = null; if (!t.priv && u.startsWith("http")) { kept.add(t); at.add(i); } }
        if (cur == null && !tabs.isEmpty()) { Tab next = was != null && was.opener != null && tabs.contains(was.opener) ? was.opener : null; if (next == null) for (Tab t : tabs) if (was == null || t.priv == was.priv) next = t; cur = next == null ? tabs.get(tabs.size() - 1) : next; wakeUnder(); } if (kept.isEmpty()) return;
        snack(kept.size() == 1 ? ui.w("tabClosed", "Tab closed") : ui.w("tabsClosed", "Tabs closed: {n}", "n", ui.n(kept.size())), ui.w("undo", "Undo"), () -> {
            for (int i = kept.size() - 1; i >= 0; i--) { Tab t = kept.get(i); tabs.add(Math.min(tabs.size(), at.get(i)), t); reopened(t.id); } if (kept.contains(was)) { if (panel != null) { cur = was; wakeUnder(); } else show(was); } if (panel != null) panel.again(); else paintBar();
        });
    }
    /** The tab now in use, made ready under the grid. */
    private void wakeUnder() { Tab t = cur; Panel p = panel; panel = null; for (Tab x : tabs) if (x.wv != null && x != t) x.wv.setVisibility(View.GONE); show(t); panel = p; if (p != null) p.view().bringToFront(); if (snack != null) snack.bringToFront(); }
    private void reopened(String id) { JSONArray a = KtBrowserStore.closed(this); for (int i = 0; i < a.length(); i++) if (id.equals(a.optJSONObject(i).optString("id"))) { KtBrowserStore.change(this, KtBrowserStore.o("reopened", "i", i)); return; } }
    /** The tabs closed lately: opened again where they stood. */
    void closedSheet() {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; JSONArray a = KtBrowserStore.closed(this);
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); String u = o.optString("url"), n = o.optString("title"); l.addView(ui.rowOf(ui.site(u, 28), KtBrowserNav.name(n, u), KtBrowserNav.under(n, u), null, v -> { d[0].dismiss(); reopened(o.optString("id")); Tab t = new Tab(false); t.mine = true; t.id = o.optString("id", t.id); t.want = t.page = u; t.title = n; t.desktop = o.optBoolean("desktop"); tabs.add(t); show(t); })); }
        d[0] = ui.sheet(ui.w("closedTabs", "Closed lately"), l, ui.button(ui.w("clearList", "Clear the list"), false, v -> { d[0].dismiss(); KtBrowserStore.change(this, KtBrowserStore.o("clearClosed")); if (panel != null) panel.again(); })); d[0].show();
    }
    /** A link opened in a tab behind the page: the page stays, the way there is offered. */
    void openBehind(Tab from, String url, String ref, boolean priv) {
        if (priv && !privateHere()) { privateTab(); return; } Tab n = new Tab(priv); if (from != null) n.from(from); int at = from == null ? tabs.size() : tabs.indexOf(from) + 1; while (from != null && at < tabs.size() && tabs.get(at).opener == from) at++; tabs.add(at, n); n.wv = webView(n); n.at = System.currentTimeMillis(); load(n, url, ref); rest(); paintBar(); offer(n);
    }
    private void offer(Tab n) { snack(ui.w("openedTab", "Opened in a new tab"), ui.w("goTo", "Go to it"), () -> { if (tabs.contains(n)) show(n); }); }
    /** Android ended the app with a private tab open: what that left goes before anything can use it. Once a run, before any web view of its own. */
    private static boolean cleaned;
    private void cleanPrivate() { if (cleaned) return; cleaned = true; try { if (!privateHere()) return; androidx.webkit.ProfileStore.getInstance().deleteProfile(PRIVATE); } catch (Throwable e) { emptyPrivate(); } }
    /** The last private tab gone: its sign-ins and its store with it. */
    private void endPrivate() {
        for (Tab t : tabs) if (t.priv) return; if (!privateHere()) return; emptyPrivate();
        h.postDelayed(() -> { try { androidx.webkit.ProfileStore.getInstance().deleteProfile(PRIVATE); } catch (Throwable ignored) { /* in use until the next start; it is empty */ } }, 1500);
    }
    private static void emptyPrivate() { try { androidx.webkit.Profile p = androidx.webkit.ProfileStore.getInstance().getProfile(PRIVATE); if (p != null) { p.getCookieManager().removeAllCookies(null); p.getWebStorage().deleteAllData(); } } catch (Throwable ignored) {} }
    void privateTab() { if (!privateHere()) { say(ui.w("privateNone", "This phone's web view has no private tabs. Updating “Android System WebView” may add them.")); return; } newTab(null, true); }

    /* ---------- a page's web view ---------- */
    private WebView webView(Tab t) {
        KtBrowserPage wv = new KtBrowserPage(this); wv.moves = new KtBrowserPage.Moves() {
            @Override public void scrolled(int y, int was, int range) { if (t == cur && android.os.SystemClock.uptimeMillis() > still && bars.moved(y, was, range, ui.dp(56))) slide(bars.away); }
            @Override public void over() { if (t == cur) pull.over(); }
        };
        if (t.priv && privateHere()) try { WebViewCompat.setProfile(wv, PRIVATE); t.jar = androidx.webkit.ProfileStore.getInstance().getOrCreateProfile(PRIVATE).getCookieManager(); } catch (Throwable ignored) {}
        wv.setBackgroundColor(ui.dark ? 0xFF1B1B1B : Color.WHITE); wv.addJavascriptInterface(new Trail(t), "KtTrail");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) try { WebViewCompat.addDocumentStartJavaScript(wv, GUARD_JS, java.util.Collections.singleton("*")); } catch (Throwable ignored) {}
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setLoadWithOverviewMode(true); s.setUseWideViewPort(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);
        // (A page's windows come to onCreateWindow, asked for by a tap or not: held there, never opened by the web view itself.)
        s.setMediaPlaybackRequiresUserGesture(true); s.setSupportMultipleWindows(true); s.setJavaScriptCanOpenWindowsAutomatically(true); if (t.desktop) s.setUserAgentString(desktopUa(wv)); s.setTextZoom(textZoom());
        t.jar.setAcceptCookie(true); try { t.jar.setAcceptThirdPartyCookies(wv, true); } catch (Throwable ignored) {}
        wv.setOnTouchListener((v, e) -> { touched(t, e); return false; });
        // (A link or a picture held: opened, in a tab behind too, copied, or sent to the app as a download — a downloader's browser.)
        wv.setOnLongClickListener(v -> { WebView.HitTestResult hit = wv.getHitTestResult(); int ty = hit.getType(); String x = hit.getExtra() == null ? "" : hit.getExtra(); boolean both = ty == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE, pic = both || ty == WebView.HitTestResult.IMAGE_TYPE; String link = ty == WebView.HitTestResult.SRC_ANCHOR_TYPE ? x : both ? linkUnderTap(t) : ""; if (link.isEmpty() && (!pic || x.isEmpty())) return false; pull.cancel(); pullTo(0); linkMenu(t, link, pic ? x : ""); return true; });
        wv.setWebChromeClient(new Chrome(t)); wv.setWebViewClient(new Client(t));
        // A file the page downloads: to the app, with the page's cookies and address (the site expects them), its name and size.
        wv.setDownloadListener((url, ua, cd, mime, len) -> { Tab from = t.page.isEmpty() && t.opener != null ? t.opener : t; t.bare = t.page.isEmpty(); if (t.pending) drop(t); hand(t, url, URLUtil.guessFileName(url, cd, mime), from.page, len); });
        return wv;
    }
    /** The phone's own web view, said as a computer's: its version kept, so a site does not take it for an old one. */
    private static String desktopUa(WebView wv) { wv.getSettings().setUserAgentString(null); return wv.getSettings().getUserAgentString().replaceFirst("\\(Linux; [^)]*\\)", "(X11; Linux x86_64)").replaceFirst(" Version/[\\d.]+", "").replace(" Mobile", ""); }
    /** The address of the link the finger was on, in the web view's own words ("" for none). */
    private String linkUnderTap(Tab t) { try { Message m = Message.obtain(new android.os.Handler(android.os.Looper.getMainLooper())); t.wv.requestFocusNodeHref(m); String u = m.getData().getString("url"); return u == null ? "" : u; } catch (Throwable e) { return ""; } }
    /** The web view's own list of the tab's pages, for Back. */
    private void pagesOf(Tab t) { if (t.wv == null) return; android.webkit.WebBackForwardList l = t.wv.copyBackForwardList(); List<String> u = new ArrayList<>(); for (int i = 0; i < l.getSize(); i++) u.add(String.valueOf(l.getItemAtIndex(i).getUrl())); t.steps.now(u, l.getCurrentIndex()); }
    private boolean tapped(Tab t) { return t != null && android.os.SystemClock.uptimeMillis() - t.tapAt < 1500; }

    /** What becomes of a page's try (KtWebRules.decide), and what follows from it: the box, or one more in the count. */
    private String guard(Tab t, String kind, String to, boolean tapped, boolean link, Tab held) {
        String from = "hop".equals(kind) ? t.hopFrom : t.page;
        // (A way being replayed goes where it went before.)
        if (replay != null && t == replayTab) return "open".equals(kind) ? "tab" : "go";
        String v = KtWebRules.decide(kind, from, to, tapped, link, t.visited.contains(KtWebRules.siteOfUrl(to)), t.refused.contains(target(to)), rule(KtWebRules.siteOfUrl(to)), rule(KtWebRules.siteOfUrl(from)), adBlock);
        if (v.equals("ask")) { if (t.ask == null) { t.ask = new Ask(kind, to, held); if (t == cur) drawAsk(); return v; } t.ask.more++; if (t == cur) askCount(t.ask); v = "drop"; }
        if (v.equals("drop")) { if (t.dropped.size() < 200) t.dropped.add(new String[] { kind, to }); if (held != null) drop(held); if (t == cur) paintBar(); }
        return v;
    }
    /** What a try is told apart by: its site, or another app's name. */
    private static String target(String to) { String s = KtWebRules.siteOfUrl(to); return s.isEmpty() ? appName(to) : s; }
    /** Another app's link by its name: its package, a store page's app, else the link's kind. */
    static String appName(String u) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(?:;package=|[?&]id=)([A-Za-z0-9._]+)").matcher(u); if (m.find()) return m.group(1); int i = u.indexOf(':'); return i > 0 ? u.substring(0, i) + ":" : u;
    }
    /** The web address an app's link offers when the app is not there. */
    static String fallback(String u) { java.util.regex.Matcher m = java.util.regex.Pattern.compile("S\\.browser_fallback_url=([^;]+)").matcher(u); if (!m.find()) return ""; String f = android.net.Uri.decode(m.group(1)); return f.matches("(?i)^https?://.*") ? f : ""; }

    private TextView askMore; private Ask askDrawn; private long askAt;
    /** The count alone changed: the buttons stay as they are, so a page that keeps trying cannot take them from under the finger. */
    private void askCount(Ask a) { if (askMore == null) return; askMore.setVisibility(a.more > 0 ? View.VISIBLE : View.GONE); askMore.setText(ui.w("alsoBlocked", "Also blocked: {n}", "n", ui.n(a.more))); }
    /** The box: where the page wants to go — the site large, the whole address under it — and what to do about it. */
    private void drawAsk() {
        if (askBox != null) { stage.removeView(askBox); askBox = null; askMore = null; } if (cur == null || cur.ask == null) return; final Tab t = cur; final Ask a = t.ask; if (a != askDrawn) { askDrawn = a; askAt = android.os.SystemClock.uptimeMillis(); } boolean app = a.kind.equals("app"), open = a.kind.equals("open");
        String host = KtWebRules.hostOf(a.to), site = KtWebRules.siteOf(host), page = t.site(), back = app ? fallback(a.to) : "";
        LinearLayout l = ui.col(); l.setBackground(ui.shape(ui.box(), 24)); l.setElevation(ui.dp(10)); l.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12)); l.setClickable(true); l.setLayoutDirection(root.getLayoutDirection());
        l.addView(ui.text(app ? ui.w("askApp", "This page wants to open another app") : open ? ui.w("askOpen", "This page wants to open a new window") : ui.w("askLeave", "This page wants to take you to another site"), 14, ui.muted(), false));
        TextView big = ui.addr(app ? appName(a.to) : host.isEmpty() ? a.to : host, 20, ui.fg(), true); big.setPadding(0, ui.dp(4), 0, ui.dp(2)); big.setMaxLines(2); big.setTextIsSelectable(true); if (!site.isEmpty() && host.length() > site.length()) { android.text.SpannableString sp = new android.text.SpannableString(host); sp.setSpan(new android.text.style.ForegroundColorSpan(ui.muted()), 0, host.length() - site.length(), 0); big.setText(sp); } if (ui.rtl) big.setGravity(Gravity.END); l.addView(big, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP));
        TextView full = ui.addr(a.to, 13, ui.muted(), false); full.setTextIsSelectable(true); final int max = ui.dp(76); android.widget.ScrollView sv = new android.widget.ScrollView(this) { @Override protected void onMeasure(int w, int h) { super.onMeasure(w, View.MeasureSpec.makeMeasureSpec(max, View.MeasureSpec.AT_MOST)); } }; sv.addView(full); l.addView(sv, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP));
        askMore = ui.text("", 13, ui.accent(), true); askMore.setPadding(0, ui.dp(6), 0, 0); l.addView(askMore); askCount(a);
        View no = ui.button(ui.w("dontOpen", "Don’t open"), true, v -> answer(t, null)), copy = ui.button(ui.w("copy", "Copy"), false, v -> copy(a.to));
        List<View> open1 = new ArrayList<>(); if (!app || !back.isEmpty()) open1.add(ui.button(ui.w("openHere", "Open here"), false, v -> answer(t, "here"))); open1.add(app ? ui.button(ui.w("openApp", "Open the app"), false, v -> answer(t, "app")) : ui.button(ui.w("openTab", "Open in a new tab"), false, v -> answer(t, "tab")));
        // (On a wide screen — a phone on its side, a tablet —: all in one row, so the page keeps some height.)
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics(); boolean wide = dm.widthPixels >= ui.dp(640); LinearLayout.LayoutParams g = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); g.topMargin = ui.dp(12); LinearLayout.LayoutParams g2 = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); g2.topMargin = ui.dp(8);
        if (wide) { open1.add(copy); open1.add(no); l.addView(ui.pair(open1.toArray(new View[0])), g); } else { l.addView(ui.pair(open1.toArray(new View[0])), g); l.addView(ui.pair(copy, no), g2); } String blocked = app ? page : site;
        List<View> keep = new ArrayList<>(); if (!blocked.isEmpty()) keep.add(choice("shield", ui.w("blockSite", "Block {site}", "site", "\u2068" + blocked + "\u2069"), v -> answer(t, "block"))); if (!app && !page.isEmpty()) keep.add(choice("sites", ui.w("allowSite", "Always allow on {site}", "site", "\u2068" + page + "\u2069"), v -> answer(t, "allow")));
        LinearLayout.LayoutParams g3 = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); g3.topMargin = ui.dp(4); if (wide && !keep.isEmpty()) l.addView(ui.pair(keep.toArray(new View[0])), g3); else for (View k : keep) { l.addView(k, g3); g3 = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); }
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Math.min(dm.widthPixels - ui.dp(16), ui.dp(wide ? 720 : 460)), KtBrowserUi.WRAP, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL); p.bottomMargin = ui.dp(8); askBox = l; stage.addView(l, p); l.announceForAccessibility(big.getText());
    }
    private View choice(String icon, String label, View.OnClickListener on) { LinearLayout r = ui.row(icon, label, null, null, on); r.setMinimumHeight(ui.dp(48)); r.setPadding(ui.dp(4), 0, ui.dp(4), 0); KtBrowserUi.role(r); return r; }
    /** The box answered: null — not opened; here, tab, app; block — that site never again; allow — this page's site need not ask. */
    private void answer(Tab t, String how) {
        // (A second tap meant for the page, landing on a box that has only just come up, chooses nothing.)
        final Ask a = t.ask; if (a == null || (how != null && android.os.SystemClock.uptimeMillis() - askAt < 450)) return; t.ask = null; if (t == cur) drawAsk(); String site = KtWebRules.siteOfUrl(a.to), page = t.site(), ref = t.page;
        if ("allow".equals(how)) { KtBrowserStore.setRule(this, page, "allow"); how = a.kind.equals("open") ? "tab" : "here"; }
        if ("block".equals(how)) { String s = site.isEmpty() ? page : site; KtBrowserStore.setRule(this, s, "block"); if (!site.isEmpty()) say(ui.w("siteBlocked", "{site} will not be opened again", "site", "\u2068" + site + "\u2069")); }
        if ("tab".equals(how) && a.held != null) { promote(t, a.held); if (!a.to.startsWith("about:")) load(a.held, a.to, ref); paintBar(); return; }
        if (a.held != null) drop(a.held);
        if ("tab".equals(how)) openBehind(t, a.to, ref, t.priv);
        else if ("here".equals(how)) load(t, a.kind.equals("app") ? fallback(a.to) : a.to, ref);
        else if ("app".equals(how)) openApp(a.to);
        else { t.refused.add(target(a.to)); if (t.dropped.size() < 200) t.dropped.add(new String[] { a.kind, a.to }); if (t.page.isEmpty() && t.opener != null && tabs.contains(t.opener)) { t.bare = true; closeTab(t); return; } }
        paintBar();
    }
    /** A window held so far becomes a tab of its own, still tied to the page that opened it (a sign-in's window answers it): shown, as a link that asks for a window of its own is; Back returns to the page. */
    private void promote(Tab from, Tab held) { held.pending = false; held.opener = from; held.steps.touch(); tabs.add(tabs.indexOf(from) + 1, held); show(held); }
    private void openApp(String u) {
        try { Intent i = u.startsWith("intent:") ? Intent.parseUri(u, Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(u)); i.addCategory(Intent.CATEGORY_BROWSABLE); i.setComponent(null); i.setSelector(null); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); }
        catch (Exception e) { String f = fallback(u); if (!f.isEmpty() && cur != null) load(cur, f, null); else say(ui.w("noApp", "No app on this device opens this link")); }
    }

    private final class Chrome extends WebChromeClient {
        private final Tab t; Chrome(Tab t) { this.t = t; }
        @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message result) {
            boolean tap = gesture || tapped(t); String site = t.site(); boolean free = "allow".equals(rule(site)) || (replay != null && t == replayTab);
            // (No tap asked for it: not opened; only counted — its address is not told before a window is made for it.)
            if (!tap && !free) { if (t.dropped.size() < 200) t.dropped.add(new String[] { "open", "" }); if (t == cur) paintBar(); return false; }
            Tab held = new Tab(t.priv).from(t); held.pending = true; held.desktop = t.desktop; held.tapAt = t.tapAt; held.wv = webView(held); ((WebView.WebViewTransport) result.obj).setWebView(held.wv); result.sendToTarget();
            // (One that never says where it goes is let go.)
            h.postDelayed(() -> { if (held.pending && (t.ask == null || t.ask.held != held)) drop(held); }, 20000); return true;
        }
        @Override public void onCloseWindow(WebView v) { if (tabs.contains(t) && t.opener != null) closeTab(t); }
        @Override public void onReceivedTitle(WebView v, String s) { if (KtBrowserNav.start(v.getUrl()) && t.mine) return; t.title = s == null ? "" : s; }
        @Override public void onReceivedIcon(WebView v, android.graphics.Bitmap i) { String host = KtBrowserNav.host(t.page); if (i == null || t.priv || t.pending || host.isEmpty()) return; android.graphics.Bitmap b = i.getWidth() > 96 ? android.graphics.Bitmap.createScaledBitmap(i, 96, 96 * i.getHeight() / i.getWidth(), true) : i; KtBrowserKeep.put(KtBrowserActivity.this, KtBrowserKeep.icon(host), b); }
        @Override public void onShowCustomView(View view, CustomViewCallback cb) { if (full != null) { cb.onCustomViewHidden(); return; } full = view; fullCb = cb; ((android.view.ViewGroup) getWindow().getDecorView()).addView(full, new android.view.ViewGroup.LayoutParams(-1, -1)); getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY); setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR); }
        @Override public void onHideCustomView() { smaller(); }
        // (D5: a page's file input — «Upload», «Attach» — opens the phone's own picker; nothing chosen answers none.)
        @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<android.net.Uri[]> cb, FileChooserParams params) {
            if (upload != null) upload.onReceiveValue(null); upload = cb;
            try { Intent pick = params.createIntent(); if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); startActivityForResult(pick, UPLOAD); return true; }
            catch (Exception e) { upload = null; say(ui.w("pickFailed", "The file picker could not be opened")); return false; }
        }
        @Override public void onProgressChanged(WebView v, int p) {
            if (t == cur) { prog.setProgress(p); prog.setVisibility(p >= 100 || t.home() ? View.INVISIBLE : View.VISIBLE); boolean was = loading; loading = p < 100; if (was != loading) paintBar(); }
            // (A page that never finishes loading — ads, trackers —: recorded, and its step replayed, once it is mostly there.)
            if (p >= 40) v.evaluateJavascript(TRAIL_JS, null); if (p >= 80 && replay != null && t == replayTab) v.evaluateJavascript(replayJs(replay, replayAt), null);
        }
    }
    private View full; private WebChromeClient.CustomViewCallback fullCb;
    /** A video's full screen left. */
    private void smaller() { if (full == null) return; ((android.view.ViewGroup) getWindow().getDecorView()).removeView(full); full = null; bars(); setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); if (fullCb != null) fullCb.onCustomViewHidden(); fullCb = null; }

    private final class Client extends KtDohWeb {
        private final Tab t; Client(Tab t) { this.t = t; }
        @Override CookieManager jar() { return t.jar; }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            String u = r.getUrl().toString(); boolean web = u.matches("(?i)^https?:.*"), tap = r.hasGesture() || tapped(t);
            if (u.regionMatches(true, 0, "magnet:", 0, 7)) { hand(t, u, null, null, 0); return true; }
            if (u.matches("(?i)^(about|data|blob|javascript):.*")) return !r.isForMainFrame();
            if (!web) { Tab from = t.pending ? t.opener : t; if (t.pending) { drop(t); t.pending = false; } guard(from, "app", u, tap, false, null); return true; }
            if (!r.isForMainFrame()) return false;
            if (t.pending) return !held(u);
            if (r.isRedirect() && t.chain != CHAIN_NONE) { if (t.chain == CHAIN_APP) { String s = KtWebRules.siteOfUrl(u); if ("block".equals(rule(s)) && !s.equals(KtWebRules.siteOfUrl(t.hopFrom))) { t.dropped.add(new String[] { "hop", u }); say(ui.w("siteBlocked", "{site} will not be opened again", "site", "\u2068" + s + "\u2069")); paintBar(); return true; } t.hopFrom = u; return false; } boolean ok = guard(t, "hop", u, tap, false, null).equals("go"); if (ok) t.hopFrom = u; return !ok; }
            // (The user's own link: the one the finger was on, seen, and leading just there.)
            boolean link = tap && !u.equals(t.over) && same(u, linkUnderTap(t)); if (!guard(t, "leave", u, tap, link, null).equals("go")) return true;
            t.chain = allowed(t) ? CHAIN_APP : CHAIN_LINK; t.hopFrom = u; return false;
        }
        /** The page's site is allowed to open others: a redirect on the way is not asked about either. */
        private boolean allowed(Tab from) { return "allow".equals(rule(from.site())); }
        private boolean same(String a, String b) { return a.equals(b) || a.equals(b + "/") || b.equals(a + "/"); }
        /** A held window's first address: whether it may load there now. */
        private boolean held(String u) {
            Tab from = t.opener; if (from == null) return false; String v = guard(from, "open", u, true, false, t); if (!v.equals("tab")) return false;
            if (replay != null && from == replayTab) { drop(t); load(from, u, from.page); return false; }
            promote(from, t); t.chain = allowed(from) ? CHAIN_APP : CHAIN_LINK; t.hopFrom = u; return true;
        }
        @Override public void doUpdateVisitedHistory(WebView v, String u, boolean again) {
            if (u == null) return; if (!t.warned.isEmpty()) u = t.warned; boolean moved = !KtWebRules.hostOf(u).equals(KtWebRules.hostOf(t.page)); t.page = u; t.bare = false; t.chain = CHAIN_NONE; String s = KtWebRules.siteOfUrl(u); if (!s.isEmpty()) { t.visited.remove(s); t.visited.add(s); if (t.visited.size() > 40) t.visited.remove(t.visited.iterator().next()); } if (moved) t.refused.clear(); pagesOf(t);
            // (Gone back to: its name is known before it is told again.)
            android.webkit.WebHistoryItem it = again ? null : v.copyBackForwardList().getCurrentItem(); if (it != null && it.getTitle() != null && !it.getTitle().isEmpty()) t.title = it.getTitle();
            if (KtBrowserNav.start(u) && t.mine) t.title = ""; if (t == cur) { slide(false); paintBar(); }
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String u = r.getUrl().toString();
            // (Ads and trackers, and the pop-under scripts that come with download sites: answered with nothing.)
            if (adBlock && !r.isForMainFrame() && isAd(r.getUrl().getHost(), u)) { t.ads++; return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", java.util.Collections.emptyMap(), new java.io.ByteArrayInputStream(new byte[0])); }
            String kind = mediaKind(u, r.getRequestHeaders());
            if (kind != null) { boolean fresh; synchronized (t.media) { fresh = t.media.size() < 400 && !t.media.containsKey(u); if (fresh) t.media.put(u, kind); } if (fresh) { probe(jar(), u, r.getRequestHeaders()); h.post(() -> { if (t == cur) paintBar(); }); } }
            return super.shouldInterceptRequest(v, r);
        }
        // (A page the network's own way could not reach — reset, timed out, the handshake refused, the name unknown —
        // while DoH is on: its site forced through the resolver, with the hello split, and the page asked again, once.)
        @Override public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
            if (!r.isForMainFrame() || !KrDoh.browserOn()) return;
            int code = e.getErrorCode(); String host = r.getUrl().getHost(), u = r.getUrl().toString(); if (host == null) return;
            // (The web view could not reach the app's own proxy: it is let go of, and the page loaded the old way.)
            if (String.valueOf(e.getDescription()).contains("PROXY") && KrDohProxy.running()) { KtPlugin.dropProxy(String.valueOf(e.getDescription())); say(ui.w("dohNoProxy", "The app's proxy could not be reached; loading without it")); h.postDelayed(() -> load(t, u, null), 300); return; }
            boolean netFail = code == ERROR_CONNECT || code == ERROR_TIMEOUT || code == ERROR_FAILED_SSL_HANDSHAKE || code == ERROR_HOST_LOOKUP || code == ERROR_IO || code == ERROR_UNKNOWN;
            if (!netFail || KrDoh.isForcedBrowser(host)) return;
            KrDoh.forceBrowser(host); say(ui.w("dohRetry", "Unreachable directly; trying again through DoH")); h.postDelayed(() -> load(t, u, null), 300);
        }
        // (A certificate that is not the site's on a site the network gives as it is: a filter's page in its place.
        // The site forced through the resolver and the split hello; the page asked again.)
        @Override public void onReceivedSslError(WebView v, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
            handler.cancel(); String host = null; final String back = error.getUrl(); try { host = android.net.Uri.parse(back).getHost(); } catch (Exception ignored) {}
            if (KrDoh.browserOn() && host != null && !KrDoh.isForcedBrowser(host)) { KrDoh.forceBrowser(host); say(ui.w("dohCert", "Not the site's certificate; trying again through DoH")); h.postDelayed(() -> load(t, back, null), 300); return; }
            // (D5: said, not a blank page: the certificate is not the site's — the page is not opened.)
            String css = String.format("font:16px/1.6 sans-serif;padding:24px;color:#%06x;background:#%06x", ui.fg() & 0xFFFFFF, ui.bg() & 0xFFFFFF);
            String page = "<!doctype html><meta name=viewport content='width=device-width'><body dir='" + (ui.rtl ? "rtl" : "ltr") + "' style='" + css + "'><h2>" + android.text.Html.escapeHtml(ui.w("certTitle", "Not a trusted certificate")) + "</h2><p>" + android.text.Html.escapeHtml(ui.w("certBody", "{site} was not opened: its certificate is not the site's, so someone on the way could read or change what is sent.", "site", "\u2068" + (host == null ? "" : host) + "\u2069")) + "</p></body>";
            h.post(() -> { if (t.wv == null) return; t.warned = back; t.wv.loadDataWithBaseURL(null, page, "text/html", "utf-8", back); });
        }
        @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap icon) {
            // (A held window sent somewhere by a form tells no address beforehand: stopped here and asked about all the same.)
            if (t.pending && u != null && u.matches("(?i)^https?:.*")) { if (!held(u) && t.wv != null) t.wv.stopLoading(); return; }
            if (!u.equals(t.page)) t.counted = ""; synchronized (t.media) { t.media.clear(); } t.ads = 0; if (t.ask == null) t.dropped.clear(); if (t == cur) { loading = true; paintBar(); }
        }
        // (Taps recorded as soon as the page shows, not only once it has finished loading: a page still loading its ads
        // was tapped through unrecorded, and its replay stopped on the first page.)
        @Override public void onPageCommitVisible(WebView v, String u) {
            v.evaluateJavascript(TRAIL_JS, null); v.evaluateJavascript(GUARD_JS, null);
            // (The desktop site: a page that fits itself to the phone's width is given a computer's.)
            if (t.desktop) v.evaluateJavascript("(function(){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}m.content='width=1100';})()", null);
        }
        @Override public void onPageFinished(WebView v, String u) {
            if (!t.warned.isEmpty()) { t.title = ""; if (t == cur) { loading = false; prog.setVisibility(View.INVISIBLE); paintBar(); } return; }
            if (KtBrowserNav.start(u) && t.mine) { if (!KtBrowserNav.start(t.page)) return; t.title = ""; pagesOf(t); if (t == cur) { loading = false; prog.setVisibility(View.INVISIBLE); paintBar(); } return; }
            CookieManager.getInstance().flush(); v.evaluateJavascript(TRAIL_JS, null); if (v.getTitle() != null && !v.getTitle().isEmpty()) t.title = v.getTitle();
            // (A page may say it is done more than once: one visit, its title filled in.)
            if (!t.priv && !t.pending && replay == null && u != null && u.matches("(?i)^https?:.*")) { KtBrowserStore.change(KtBrowserActivity.this, KtBrowserStore.o("visited", "url", u, "title", t.title, "again", u.equals(t.counted))); t.counted = u; }
            if (t == cur) { loading = false; paintBar(); } if (replay != null && t == replayTab) v.evaluateJavascript(replayJs(replay, replayAt), (r) -> { if ("\"nostep\"".equals(r)) say(ui.w("stepMissing", "The same button was not found; go on by hand")); });
        }
        /** The page's process ended (out of memory, a crash): the page opened again, the app left standing. */
        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { if (!t.page.isEmpty()) t.want = t.page; drop(t); if (t == cur && !isFinishing()) { say(ui.w("crashed", "The page stopped working and was opened again")); show(t); } return true; }
    }

    /* ---------- going somewhere ---------- */
    /** What was typed, or an address the app gave, in the tab on screen. */
    void go(String text) {
        String t = text == null ? "" : text.trim(); if (t.isEmpty() || cur == null) return;
        // (One rule with the page's and the computer's: KtWebRules.)
        String u = KtWebRules.addressOf(t, KtBrowserStore.engine(this)[1]); if (u.regionMatches(true, 0, "magnet:", 0, 7)) { hand(cur, u, null, null, 0); return; }
        synchronized (cur.trail) { cur.trail.clear(); } cur.startUrl = u; if (cur.ask != null) { if (cur.ask.held != null) drop(cur.ask.held); cur.ask = null; drawAsk(); } untype();
        load(cur, u, null);
    }
    /** An address the user chose: it goes, and so do its redirects. */
    private void load(Tab t, String u, String ref) {
        if (t.wv == null || u == null || u.isEmpty()) return; t.want = u; t.warned = ""; t.chain = CHAIN_APP; t.hopFrom = u; t.steps.touch(); if (t.home() && !KtBrowserNav.start(u)) t.page = ""; if (t == cur && !bar.hasFocus() && t.page.isEmpty()) paintBar();
        if (ref != null && ref.startsWith("http")) t.wv.loadUrl(u, java.util.Collections.singletonMap("Referer", ref)); else t.wv.loadUrl(u);
    }
    private void again() { if (cur == null || cur.wv == null) return; cur.chain = CHAIN_APP; if (!cur.warned.isEmpty()) load(cur, cur.warned, null); else if (cur.page.isEmpty()) load(cur, cur.want, null); else cur.wv.reload(); }
    /** The tab's page before this one, else the page that opened the tab. */
    private void back() { if (cur == null) return; if (cur.steps.back() >= 0) step(cur.steps.back()); else if (cur.opener != null && tabs.contains(cur.opener)) closeTab(cur); }
    /** To one of the tab's pages, by its place in the web view's list. */
    private void step(int to) { if (cur == null || cur.wv == null || to < 0) return; cur.warned = ""; cur.chain = CHAIN_APP; cur.steps.touch(); cur.wv.goBackOrForward(to - cur.steps.at()); }
    /** Back or Forward held: the pages there, to jump to. */
    private void stepsSheet(boolean back) {
        if (cur == null || cur.wv == null) return; android.webkit.WebBackForwardList w = cur.wv.copyBackForwardList(); LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1];
        for (int i : cur.steps.places(back)) { android.webkit.WebHistoryItem it = i < w.getSize() ? w.getItemAtIndex(i) : null; if (it == null) continue; String u = String.valueOf(it.getUrl()), n = it.getTitle(); boolean start = KtBrowserNav.start(u); l.addView(ui.rowOf(start ? ui.iconView("tabs", ui.muted(), 22) : ui.site(u, 28), start ? ui.w("startPage", "Start page") : KtBrowserNav.name(n, u), start ? null : KtBrowserNav.under(n, u), null, v -> { d[0].dismiss(); step(i); })); }
        if (l.getChildCount() == 0) return; d[0] = ui.sheet(back ? ui.w("back", "Back") : ui.w("forward", "Forward"), l, null); d[0].show();
    }
    private void mark() {
        if (cur == null || cur.home() || cur.page.isEmpty()) return; String u = cur.page; boolean had = KtBrowserStore.marked(this, u); JSONArray was = KtBrowserStore.bookmarks(this); KtBrowserStore.mark(this, u, cur.title, !had);
        if (had) snack(ui.w("removed", "Removed"), ui.w("undo", "Undo"), () -> KtBrowserStore.back(this, "bookmarks", was)); else snack(ui.w("marked", "Bookmark added"), ui.w("edit", "Edit"), () -> editMark(KtBrowserBook.marked(KtBrowserStore.book(this), u), () -> {}));
    }

    private static final java.util.regex.Pattern FILE_EXT = java.util.regex.Pattern.compile("(?i)^https?://[^#?]*\\.(m3u8|mpd|mp4|mkv|webm|m4v|mov|mp3|m4a|flac|ogg|opus|zip|7z|rar|apk|pdf|epub)(\\?.*)?$");
    private static final java.util.regex.Pattern AUDIO_EXT = java.util.regex.Pattern.compile("(?i)^https?://[^#?]*\\.(mp3|m4a|flac|ogg|opus|aac|wav)(\\?.*)?$");
    private static final java.util.regex.Pattern MANIFEST = java.util.regex.Pattern.compile("(?i)(\\.m3u8|\\.mpd|/manifest(\\.|/|\\?|$)|[?&](mime|type|format)=(video|audio|m3u8|hls|dash)|/videoplayback\\?|/hls/[^?]*master|/playlist\\.m3u)");
    private static final java.util.regex.Pattern SEGMENT = java.util.regex.Pattern.compile("(?i)(\\.(ts|m4s|aac|vtt|webvtt|key)(\\?|$)|[/_-](seg|segment|chunk|frag|fragment|init)[-_]?\\d*\\.(m4s|mp4|m4v|m4a|ts)(\\?|$)|[?&]range=\\d)");
    /** Whether a request is a medium (and which: «video», «music», or «» for a file): a file by its extension, a
     *  player's playlist or manifest by its address, or what a <video> or <audio> element asks for — the browser
     *  asks for those in ranges («Range: bytes=…»), which images and pages never are. The pieces of a stream
     *  (segments) are left out: its playlist stands for them. */
    static String mediaKind(String u, Map<String, String> headers) {
        if (!u.startsWith("http")) return null;
        if (SEGMENT.matcher(u).find() && !MANIFEST.matcher(u).find()) return null;
        if (AUDIO_EXT.matcher(u).matches()) return "music";
        if (FILE_EXT.matcher(u).matches()) return u.matches("(?i)^[^?#]*\\.(zip|7z|rar|apk|pdf|epub)(\\?.*)?$") ? "" : "video";
        if (MANIFEST.matcher(u).find()) return "video";
        String range = null, accept = null, dest = null;
        if (headers != null) for (Map.Entry<String, String> e : headers.entrySet()) { String k = e.getKey() == null ? "" : e.getKey().toLowerCase(java.util.Locale.ROOT); if (k.equals("range")) range = e.getValue(); else if (k.equals("accept")) accept = e.getValue(); else if (k.equals("sec-fetch-dest")) dest = e.getValue(); }
        if ("video".equals(dest)) return "video"; if ("audio".equals(dest)) return "music";
        if (accept != null && accept.matches("(?i).*\\b(video|audio)/.*")) return accept.toLowerCase(java.util.Locale.ROOT).contains("video") ? "video" : "music";
        if (range != null && range.startsWith("bytes=") && !u.matches("(?i)^[^?#]*\\.(jpe?g|png|gif|webp|avif|svg|ico|css|js|json|woff2?|ttf|html?)(\\?.*)?$")) return "video";
        return null;
    }

    /** One link to the app's Add sheet (the browser closes, its tabs kept: they are there to come back to). */
    private void hand(Tab t, String url, String name, String referer, long size) {
        try {
            if (url.regionMatches(true, 0, "blob:", 0, 5) || url.regionMatches(true, 0, "data:", 0, 5)) { say(ui.w("blob", "The page makes this file itself, so its download cannot be handed to the app.")); return; }
            String ua = t.wv != null ? t.wv.getSettings().getUserAgentString() : WebSettings.getDefaultUserAgent(this);
            if (replay != null && !url.startsWith("magnet:")) { JSONObject o = new JSONObject(); o.put("url", url); if (referer != null) o.put("referer", referer); o.put("ua", ua); replayEvent(o); replay = null; finish(); return; }
            JSONObject o = new JSONObject(); o.put("kind", "download"); o.put("url", url); if (name != null) o.put("name", name); if (referer != null && !referer.isEmpty()) o.put("referer", referer); if (size > 0) o.put("size", size); o.put("ua", ua);
            // (A private tab's cookies are its own: they go with this download alone.)
            if (t.priv) { String ck = t.jar.getCookie(url); if (ck != null && !ck.isEmpty()) o.put("cookie", ck); }
            // (The steps since an address was last typed: the way from that page to this file, on any site and across
            // sites — a page, its download page, a mirror —, not the searches before it.)
            JSONArray tr = new JSONArray(); if (!t.priv) synchronized (t.trail) { for (JSONObject st : t.trail) tr.put(st); } if (tr.length() > 0) { JSONObject first = new JSONObject(); first.put("url", t.startUrl == null ? tr.getJSONObject(0).optString("url") : t.startUrl); first.put("start", true); JSONArray all = new JSONArray(); all.put(first); for (int k = 0; k < tr.length(); k++) all.put(tr.get(k)); o.put("trail", all); }
            KtPlugin.browserEvent(o); say(ui.w("sent", "Sent to the app")); finish();
        } catch (Exception ignored) {}
    }

    /** A replay's end told to the app: the new link (null: none found). */
    private void replayEvent(JSONObject got) { try { JSONObject o = got != null ? got : new JSONObject(); o.put("kind", "relink"); o.put("id", replayId == null ? "" : replayId); o.put("ok", got != null); KtPlugin.browserEvent(o); } catch (Exception ignored) {} }

    /** The page's own reading of what it offers (native/grab.js, put here by native/embed-grab.mjs). */
    static final String GRAB_JS = "(function () {\nvar o = [], s = {};\nfunction add(u, t, k) {\nif (!u || typeof u !== 'string') return;\ntry { u = new URL(u.replace(/\\\\\\//g, '/').replace(/\\\\u0026/gi, '&').replace(/&amp;/g, '&'), location.href).href; } catch (x) { return; }\nif (s[u] || !/^(https?:|magnet:)/i.test(u)) return;\ns[u] = 1; o.push({ href: u, text: (t || '').trim().slice(0, 200), kind: k || '' });\n}\nvar media = /\\.(m3u8|mpd|mp4|mkv|webm|m4v|mov)(\\?|#|$)/i, audio = /\\.(mp3|m4a|flac|ogg|opus|aac|wav)(\\?|#|$)/i;\nvar title = document.title;\ndocument.querySelectorAll('video, audio').forEach(function (v) {\nvar k = v.tagName === 'AUDIO' ? 'music' : 'video', name = v.getAttribute('title') || v.getAttribute('aria-label') || title;\nif (v.currentSrc && !/^blob:/.test(v.currentSrc)) add(v.currentSrc, name, k);\nif (v.src && !/^blob:/.test(v.src)) add(v.src, name, k);\nv.querySelectorAll('source[src]').forEach(function (x) { add(x.src, name, k); });\n});\ndocument.querySelectorAll('a[href]').forEach(function (a) { add(a.href, a.textContent || a.title || a.getAttribute('download'), media.test(a.href) ? 'video' : audio.test(a.href) ? 'music' : 'a'); });\ndocument.querySelectorAll('source[src], img[src], iframe[src], track[src], embed[src], object[data]').forEach(function (e) { add(e.currentSrc || e.src || e.data, e.alt || e.title || '', e.tagName.toLowerCase()); });\ndocument.querySelectorAll('[data-src], [data-href], [data-url], [data-file], [data-video], [data-video-src], [data-hls], [data-mp4]').forEach(function (e) {\nvar d = e.dataset, u = d.video || d.videoSrc || d.hls || d.mp4 || d.src || d.href || d.url || d.file;\nadd(u, e.textContent || e.title, d.video || d.videoSrc || d.hls || d.mp4 || media.test(u || '') ? 'video' : 'data');\n});\ndocument.querySelectorAll('meta[property^=\"og:video\"], meta[name^=\"og:video\"], meta[property=\"og:audio\"], meta[name=\"twitter:player:stream\"], meta[itemprop=\"contentUrl\"], link[rel=\"video_src\"]').forEach(function (m) {\nvar u = m.getAttribute('content') || m.getAttribute('href') || '', p = (m.getAttribute('property') || m.getAttribute('name') || '');\nif (/:(type|width|height|duration|tag|release_date)$/.test(p) || !/^(https?:)?\\/\\//i.test(u)) return;\nadd(u, title, /audio/.test(p) ? 'music' : 'video');\n});\ndocument.querySelectorAll('script[type=\"application/ld+json\"]').forEach(function (sc) {\n(sc.textContent.match(/\"(contentUrl|embedUrl)\"\\s*:\\s*\"[^\"]+\"/g) || []).forEach(function (m) { add(m.replace(/^[^:]*:\\s*\"/, '').replace(/\"$/, ''), title, 'video'); });\n});\ntry {\nvar html = document.documentElement.innerHTML;\n(html.match(/https?:(?:\\\\?\\/){2}[^\"'\\s<>()\\\\]+(?:\\\\\\/[^\"'\\s<>()\\\\]+)*?\\.(?:m3u8|mpd|mp4|webm|mkv|m4v|mov|mp3|m4a|flac)(?:\\?[^\"'\\s<>()]*)?/gi) || []).slice(0, 300).forEach(function (u) { add(u, '', audio.test(u) ? 'music' : 'video'); });\n} catch (x) {}\ntry {\nperformance.getEntriesByType('resource').forEach(function (r) {\nif (media.test(r.name) || r.initiatorType === 'video' || /\\.m3u8|\\.mpd|\\/manifest|videoplayback/i.test(r.name)) { if (!/\\.(ts|m4s)(\\?|$)/i.test(r.name)) add(r.name, '', 'video'); }\nelse if (audio.test(r.name) || r.initiatorType === 'audio') add(r.name, '', 'music');\nelse if (/\\.(zip|7z|rar|apk|pdf|epub)(\\?|$)/i.test(r.name)) add(r.name, '', 'media');\n});\n} catch (x) {}\nreturn { url: location.href, title: title, links: o.slice(0, 3000) };\n})()";
    /** What the page links to and shows (after its scripts ran), and the media it loaded: to the app to pick from. */
    private void grab() {
        final Tab t = cur; if (t == null || t.wv == null) return;
        t.wv.evaluateJavascript("JSON.stringify(" + GRAB_JS + ")", (res) -> {
            try {
                JSONObject page = new JSONObject(new JSONArray("[" + res + "]").getString(0));
                JSONArray links = page.getJSONArray("links");
                synchronized (t.media) { for (Map.Entry<String, String> e : t.media.entrySet()) { JSONObject l = new JSONObject(); l.put("href", e.getKey()); l.put("text", ""); l.put("kind", e.getValue() == null || e.getValue().isEmpty() ? "media" : e.getValue()); JSONObject f = facts.get(e.getKey()); if (f != null) { if (f.has("type")) l.put("type", f.getString("type")); if (f.has("size")) l.put("size", f.getLong("size")); if (f.optBoolean("est")) l.put("est", true); if (f.has("status")) l.put("status", f.getInt("status")); } links.put(l); } }
                JSONObject o = new JSONObject(); o.put("kind", "links"); o.put("url", page.optString("url")); o.put("title", page.optString("title")); o.put("links", links); o.put("ua", t.wv.getSettings().getUserAgentString());
                KtPlugin.browserEvent(o);
                finish();
            } catch (Exception e) { say(String.valueOf(e.getMessage())); }
        });
    }

    /* ---------- the menu, its lists ---------- */
    private boolean adBlock = true;
    /** Paths that are ads' or trackers' wherever they are served from (the hosts: KtWebRules.AD_HOSTS). */
    private static final java.util.regex.Pattern AD_PATH = java.util.regex.Pattern.compile("(?i)/(ads?|adv|advert[a-z]*|banners?|popunder|pop-?under|popup|sponsor[a-z]*|tracking|tracker|pixel|beacon)[/._-]|/(ad|ads|adsbygoogle|pagead|gpt|prebid|popunder|pop)\\.js(\\?|$)|[?&](utm_|fbclid=|gclid=)");
    static boolean isAd(String host, String url) { if (host == null) return false; if (KtWebRules.adHost(host)) return true; int q = url.indexOf("//"); String path = q >= 0 ? url.substring(url.indexOf('/', q + 2) < 0 ? url.length() : url.indexOf('/', q + 2)) : url; return AD_PATH.matcher(path).find() && !path.matches("(?i).*\\.(mp4|mkv|webm|m3u8|mpd|mp3|m4a|zip|rar|7z|apk|pdf|epub)(\\?.*)?$"); }
    private void share(String link) { Intent sh = new Intent(Intent.ACTION_SEND); sh.setType("text/plain"); sh.putExtra(Intent.EXTRA_TEXT, link); try { startActivity(Intent.createChooser(sh, null)); } catch (Exception ignored) {} }
    /** The menu of a link held, of a picture held, or of both. */
    private void linkMenu(Tab t, String link, String pic) {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; String ref = t.page;
        for (String[] k : new String[][] { { link, "" }, { pic, "pic" } }) {
            String u = k[0]; boolean image = !k[1].isEmpty(); if (u.isEmpty()) continue; TextView a = ui.addr(u, 13, ui.muted(), false); a.setMaxLines(2); a.setEllipsize(android.text.TextUtils.TruncateAt.END); a.setPadding(ui.dp(12), l.getChildCount() == 0 ? 0 : ui.dp(12), ui.dp(12), ui.dp(6)); l.addView(a); boolean web = u.matches("(?i)^https?:.*");
            if (web && !image) l.addView(ui.row("globe", ui.w("openHere", "Open here"), null, null, v -> { d[0].dismiss(); load(t, u, ref); }));
            if (web) l.addView(ui.row(image ? "image" : "tabs", image ? ui.w("picTab", "Open the picture in a new tab") : ui.w("openTab", "Open in a new tab"), null, null, v -> { d[0].dismiss(); openBehind(t, u, ref, t.priv); }));
            if (web && !image && !t.priv) l.addView(ui.row("private", ui.w("openPrivate", "Open in a private tab"), null, null, v -> { d[0].dismiss(); openBehind(t, u, null, true); }));
            l.addView(ui.row("download", image ? ui.w("picDownload", "Download the picture") : ui.w("download", "Download with the app"), null, null, v -> { d[0].dismiss(); hand(t, u, image ? URLUtil.guessFileName(u, null, null) : null, ref, 0); }));
            if (web) { l.addView(ui.row("copy", image ? ui.w("picCopy", "Copy the picture's link") : ui.w("copyLink", "Copy link"), null, null, v -> { d[0].dismiss(); copy(u); })); l.addView(ui.row("share", image ? ui.w("picShare", "Share the picture's link") : ui.w("share", "Share"), null, null, v -> { d[0].dismiss(); share(u); })); }
        }
        l.addView(ui.row("sites", ui.w("grabPage", "Grab all of this page's links"), null, null, v -> { d[0].dismiss(); grab(); })); d[0] = ui.sheet(null, l, null); d[0].show();
    }
    /** One of the menu's first four: an icon over its name. */
    private View tile(String icon, boolean on, String name, View.OnClickListener go) { LinearLayout c = ui.col(); c.setGravity(Gravity.CENTER_HORIZONTAL); c.setPadding(ui.dp(4), ui.dp(10), ui.dp(4), ui.dp(8)); c.setMinimumHeight(ui.dp(72)); c.setBackground(ui.press(ui.box(), 18)); c.addView(ui.iconView(icon, on ? ui.accent() : ui.fg(), 22), KtBrowserUi.lp(ui.dp(28), ui.dp(28))); TextView t = ui.text(name, 12, ui.fg(), false); t.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); t.setMaxLines(2); t.setPadding(0, ui.dp(4), 0, 0); c.addView(t, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP)); c.setClickable(true); c.setFocusable(true); c.setOnClickListener(go); KtBrowserUi.role(c); return c; }
    private void menu() {
        final Tab t = cur; if (t == null) return; final String u = t.url(); LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; boolean page = !t.home();
        if (page) {
            boolean kept = KtBrowserStore.marked(this, u); LinearLayout r = ui.pair(tile(kept ? "marked" : "bookmark", kept, kept ? ui.w("unbookmark", "Remove the bookmark") : ui.w("bookmarkIt", "Bookmark"), v -> { d[0].dismiss(); mark(); }), tile("share", false, ui.w("share", "Share"), v -> { d[0].dismiss(); share(u); }), tile("copy", false, ui.w("copyLink", "Copy link"), v -> { d[0].dismiss(); copy(u); }), tile("search", false, ui.w("find", "Find in page"), v -> { d[0].dismiss(); h.postDelayed(() -> find(true), 200); }));
            r.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(8)); r.setGravity(Gravity.TOP); l.addView(r);
        }
        l.addView(ui.row("plus", ui.w("newTab", "New tab"), null, null, v -> { d[0].dismiss(); newTab(null, false); })); l.addView(ui.row("private", ui.w("newPrivate", "New private tab"), null, null, v -> { d[0].dismiss(); privateTab(); }));
        l.addView(ui.row("bookmark", ui.w("bookmarks", "Bookmarks"), null, null, v -> { d[0].dismiss(); lists(true, ""); })); l.addView(ui.row("clock", ui.w("history", "History"), null, null, v -> { d[0].dismiss(); lists(false, ""); }));
        if (page) {
            l.addView(ui.row("size", ui.w("textSize", "Text size"), ui.digits(textZoom() + "%"), null, v -> { d[0].dismiss(); sizeSheet(); }));
            ui.toggleRow(l, "desktop", ui.w("desktop", "Desktop site"), null, t.desktop, on -> { d[0].dismiss(); t.desktop = on; if (t.wv != null) { t.wv.getSettings().setUserAgentString(on ? desktopUa(t.wv) : null); again(); } });
            ui.toggleRow(l, "shield", ui.w("adblock", "Block ads and trackers"), t.ads > 0 ? ui.w("blockedN", "Blocked on this page: {n}", "n", ui.n(t.ads)) : null, adBlock, on -> { d[0].dismiss(); adBlock = on; KtBrowserStore.setAdblock(this, on); again(); });
        }
        ui.toggleRow(l, "low", ui.w("barLow", "Address bar at the bottom"), null, low, on -> { d[0].dismiss(); low = on; KtBrowserStore.pref(this, "bottom", on); place(); });
        l.addView(ui.row("lock", ui.w("dohTitle", "DNS over HTTPS"), dohSaid(), null, v -> { d[0].dismiss(); dohDialog(); }));
        if (page) l.addView(ui.row("external", ui.w("external", "Open in the system's browser"), null, null, v -> { d[0].dismiss(); try { startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(u))); } catch (Exception e) { say(ui.w("noApp", "No app on this device opens this link")); } }));
        l.addView(ui.row("sites", ui.w("settings", "Browser settings"), null, null, v -> { d[0].dismiss(); try { KtPlugin.browserEvent(new JSONObject().put("kind", "sites")); } catch (Exception ignored) {} finish(); }));
        d[0] = ui.sheet(null, l, null); d[0].show();
    }
    private int textZoom() { return Math.max(50, Math.min(200, KtBrowserStore.prefs(this).optInt("zoom", 100))); }
    /** The pages' text, smaller or larger, seen at once on the page behind. */
    private void sizeSheet() {
        LinearLayout l = ui.line(); l.setGravity(Gravity.CENTER); TextView now = ui.text("", 18, ui.fg(), true); now.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); now.setMinWidth(ui.dp(96)); java.util.function.IntConsumer set = z -> { int v = Math.max(50, Math.min(200, z)); if (v != textZoom()) KtBrowserStore.pref(this, "zoom", v); now.setText(ui.digits(v + "%")); for (Tab t : tabs) if (t.wv != null) t.wv.getSettings().setTextZoom(v); }; set.accept(textZoom());
        l.addView(ui.iconButton("minus", ui.w("smaller", "Smaller"), v -> set.accept(textZoom() - 10))); l.addView(now); l.addView(ui.iconButton("plus", ui.w("larger", "Larger"), v -> set.accept(textZoom() + 10))); Dialog d = ui.sheet(ui.w("textSize", "Text size"), l, ui.button(ui.w("usual", "Usual size"), false, v -> set.accept(100))); if (d.getWindow() != null) d.getWindow().setDimAmount(.1f); d.show();
    }
    /** What stands behind the address: who the page comes from and how, what it may do, what it keeps here. */
    private void siteSheet() {
        final Tab t = cur; if (t == null || t.wv == null) return; final String u = t.url(), site = t.site(), host = KtWebRules.hostOf(u); LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; boolean bad = !t.warned.isEmpty(), safe = !bad && u.regionMatches(true, 0, "https:", 0, 6);
        String by = ""; try { android.net.http.SslCertificate c = t.wv.getCertificate(); if (c != null && c.getIssuedBy() != null) by = c.getIssuedBy().getOName() == null || c.getIssuedBy().getOName().isEmpty() ? c.getIssuedBy().getCName() : c.getIssuedBy().getOName(); } catch (Throwable ignored) {}
        l.addView(ui.row(safe ? "lock" : "info", safe ? ui.w("safe", "Encrypted connection") : bad ? ui.w("certTitle", "Not a trusted certificate") : ui.w("unsafe", "Connection not encrypted"), bad ? null : safe ? by == null || by.isEmpty() ? null : ui.w("certBy", "Certificate from {name}", "name", "\u2068" + by + "\u2069") : ui.w("unsafeHint", "What you send to this site can be read on the way"), null, null));
        l.addView(ui.row("shield", ui.w("dohTitle", "DNS over HTTPS"), dohSaid(), null, v -> { d[0].dismiss(); dohDialog(); }));
        int stopped = t.dropped.size() + t.ads; if (stopped > 0) l.addView(ui.row("shield", ui.w("blockedN", "Blocked on this page: {n}", "n", ui.n(stopped)), t.dropped.isEmpty() ? null : ui.w("blockedTries", "Windows and jumps to other sites: {n}", "n", ui.n(t.dropped.size())), null, t.dropped.isEmpty() ? null : v -> { d[0].dismiss(); droppedSheet(t); }));
        l.addView(ui.row("camera", ui.w("devices", "Camera, microphone, location"), ui.w("devicesOff", "No site gets them in this browser"), null, null));
        if (!site.isEmpty()) {
            TextView s = ui.text(ui.w("thisSite", "When {site} opens another site or app", "site", "\u2068" + site + "\u2069"), 13, ui.muted(), false); s.setPadding(ui.dp(12), ui.dp(10), ui.dp(12), ui.dp(6)); l.addView(s); LinearLayout pr = ui.pair(); String[][] ks = { { "ask", ui.w("ruleAsk", "Ask") }, { "allow", ui.w("ruleAllow", "Allow") }, { "block", ui.w("ruleBlock", "Block") } }; pr.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(6)); l.addView(pr); Runnable[] draw = new Runnable[1];
            draw[0] = () -> { pr.removeAllViews(); List<View> bs = new ArrayList<>(); String now = rule(site); for (String[] k : ks) bs.add(ui.button(k[1], k[0].equals(now), v -> { KtBrowserStore.setRule(this, site, k[0]); draw[0].run(); })); LinearLayout in = ui.pair(bs.toArray(new View[0])); pr.addView(in, KtBrowserUi.grow()); }; draw[0].run();
        }
        String ck = t.jar.getCookie(u); int n = ck == null || ck.trim().isEmpty() ? 0 : ck.split(";").length;
        l.addView(ui.row("cookie", ui.w("cookiesN", "This site's cookies: {n}", "n", ui.n(n)), null, null, null)); if (n > 0) { TextView b = ui.button(ui.w("cookies", "Clear this site's cookies"), false, v -> { d[0].dismiss(); clearCookies(t, u, host, site); }); LinearLayout.LayoutParams p = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); p.setMargins(ui.dp(8), 0, ui.dp(8), ui.dp(4)); l.addView(b, p); }
        d[0] = ui.sheet("\u2066" + host + "\u2069", l, null); d[0].show();
    }
    private void clearCookies(Tab t, String u, String host, String site) { CookieManager cm = t.jar; String ck = cm.getCookie(u); if (ck != null) for (String part : ck.split(";")) { String name = part.trim().split("=")[0]; cm.setCookie(u, name + "=; Max-Age=0; path=/"); cm.setCookie(u, name + "=; Max-Age=0; path=/; domain=" + host); cm.setCookie(u, name + "=; Max-Age=0; path=/; domain=" + site); } cm.flush(); say(ui.w("cleared", "Cleared")); again(); }

    /* ---------- a bookmark, a folder: their menus ---------- */
    void markMenu(JSONObject m, Runnable done) {
        String u = m.optString("url"); LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; l.addView(ui.row("tabs", ui.w("openTab", "Open in a new tab"), null, null, v -> { d[0].dismiss(); openBehind(null, u, null, false); })); l.addView(ui.row("edit", ui.w("edit", "Edit"), null, null, v -> { d[0].dismiss(); editMark(m, done); }));
        l.addView(ui.row("copy", ui.w("copyLink", "Copy link"), null, null, v -> { d[0].dismiss(); copy(u); })); l.addView(ui.row("trash", ui.w("remove", "Remove"), null, null, v -> { d[0].dismiss(); JSONArray was = KtBrowserStore.bookmarks(this); KtBrowserStore.mark(this, u, null, false); done.run(); snack(ui.w("removed", "Removed"), ui.w("undo", "Undo"), () -> { KtBrowserStore.back(this, "bookmarks", was); done.run(); }); }));
        d[0] = ui.sheet(KtBrowserNav.name(m.optString("title"), u), l, null); d[0].show();
    }
    /** Its name, its address, its folder. */
    private void editMark(JSONObject m, Runnable done) {
        if (m == null) return; String u = m.optString("url"); LinearLayout l = ui.col(); l.setPadding(ui.dp(8), 0, ui.dp(8), 0); EditText name = ui.field(ui.w("name", "Name"), false), addr = ui.field(ui.w("address", "Address or search"), true); name.setText(KtBrowserNav.name(m.optString("title"), u)); addr.setText(u); l.addView(name); LinearLayout.LayoutParams p = KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP); p.topMargin = ui.dp(8); l.addView(addr, p);
        final String[] in = { m.optString("folder") }; LinearLayout where = ui.col(); l.addView(where); final Dialog[] d = new Dialog[1]; Runnable[] draw = new Runnable[1];
        draw[0] = () -> { where.removeAllViews(); TextView t = ui.text(ui.w("folder", "Folder"), 13, ui.muted(), true); t.setPadding(ui.dp(4), ui.dp(12), ui.dp(4), ui.dp(4)); where.addView(t); JSONArray f = KtBrowserBook.list(KtBrowserStore.book(this), "folders"); List<String> all = new ArrayList<>(); all.add(""); for (int i = 0; i < f.length(); i++) all.add(f.optString(i)); if (!all.contains(in[0])) all.add(in[0]);
            for (String x : all) { View tick = ui.iconView(x.equals(in[0]) ? "done" : "none", ui.accent(), 22); LinearLayout r = ui.row(x.isEmpty() ? "bookmark" : "folder", x.isEmpty() ? ui.w("noFolder", "No folder") : x, null, tick, v -> { in[0] = x; draw[0].run(); }); r.setMinimumHeight(ui.dp(48)); r.setSelected(x.equals(in[0])); where.addView(r); }
            LinearLayout r = ui.row("plus", ui.w("newFolder", "New folder"), null, null, v -> folderName("", n -> { in[0] = n; draw[0].run(); })); r.setMinimumHeight(ui.dp(48)); where.addView(r); }; draw[0].run();
        d[0] = ui.sheet(ui.w("editMark", "Edit the bookmark"), l, ui.button(ui.w("save", "Save"), true, v -> { d[0].dismiss(); String to = KtWebRules.addressOf(addr.getText().toString(), ""); KtBrowserStore.change(this, KtBrowserStore.o("editMark", "url", u, "to", to.startsWith("http") ? to : u, "title", name.getText().toString(), "folder", in[0])); done.run(); })); typable(d[0]); d[0].show();
    }
    void folderMenu(String f, Runnable done) {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; l.addView(ui.row("edit", ui.w("rename", "Rename"), null, null, v -> { d[0].dismiss(); folderName(f, n -> { KtBrowserStore.change(this, KtBrowserStore.o("renameFolder", "folder", f, "name", n)); done.run(); }); }));
        l.addView(ui.row("trash", ui.w("dropFolder", "Remove the folder"), ui.w("dropFolderHint", "Its bookmarks stay, outside any folder"), null, v -> { d[0].dismiss(); JSONArray was = KtBrowserStore.bookmarks(this), fs = KtBrowserBook.list(KtBrowserStore.book(this), "folders"); try { was = new JSONArray(was.toString()); } catch (Exception ignored) {} final JSONArray w = was; KtBrowserStore.change(this, KtBrowserStore.o("dropFolder", "folder", f)); done.run(); snack(ui.w("removed", "Removed"), ui.w("undo", "Undo"), () -> { KtBrowserStore.back(this, "folders", fs); KtBrowserStore.back(this, "bookmarks", w); done.run(); }); }));
        d[0] = ui.sheet(f, l, null); d[0].show();
    }
    void folderName(String was, java.util.function.Consumer<String> on) { EditText e = ui.field(ui.w("name", "Name"), false); e.setText(was); LinearLayout l = ui.col(); l.setPadding(ui.dp(8), 0, ui.dp(8), 0); l.addView(e); final Dialog[] d = new Dialog[1]; Runnable ok = () -> { String n = e.getText().toString().trim(); if (n.isEmpty()) return; d[0].dismiss(); on.accept(n); }; e.setOnEditorActionListener((v, id, ev) -> { ok.run(); return true; }); d[0] = ui.sheet(was.isEmpty() ? ui.w("newFolder", "New folder") : ui.w("rename", "Rename"), l, ui.button(ui.w("save", "Save"), true, v -> ok.run())); typable(d[0]); d[0].show(); e.requestFocus(); e.selectAll(); }
    /** (A sheet with a field stands over the keyboard, which comes with it.) */
    private static void typable(Dialog d) { if (d.getWindow() != null) d.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE); }
    /** What this page tried and was not let do: each can be opened after all. */
    private void droppedSheet(Tab t) {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; for (int i = t.dropped.size() - 1; i >= 0 && l.getChildCount() < 60; i--) { String to = t.dropped.get(i)[1]; String host = KtWebRules.hostOf(to); boolean web = !host.isEmpty(); l.addView(ui.row("shield", to.isEmpty() ? ui.w("askOpen", "This page wants to open a new window") : web ? host : appName(to), to, web ? ui.iconButton("tabs", ui.w("openTab", "Open in a new tab"), v -> { d[0].dismiss(); openBehind(t, to, t.page, t.priv); }) : null, null)); }
        d[0] = ui.sheet(ui.w("blockedN", "Blocked on this page: {n}", "n", ui.n(t.dropped.size())), l, null); d[0].show();
    }

    private static final int UPLOAD = 4811; private android.webkit.ValueCallback<android.net.Uri[]> upload;
    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req != UPLOAD) { super.onActivityResult(req, res, data); return; }
        android.webkit.ValueCallback<android.net.Uri[]> cb = upload; upload = null; if (cb == null) return;
        android.net.Uri[] got = res == RESULT_OK && data != null && data.getClipData() != null ? clipUris(res, data) : WebChromeClient.FileChooserParams.parseResult(res, data);
        cb.onReceiveValue(got);
    }
    /** Several files chosen (ClipData): their links, for a page's «multiple» input. */
    private static android.net.Uri[] clipUris(int res, Intent data) {
        if (res != RESULT_OK || data == null || data.getClipData() == null) return null;
        android.content.ClipData c = data.getClipData(); android.net.Uri[] us = new android.net.Uri[c.getItemCount()]; for (int i = 0; i < us.length; i++) us[i] = c.getItemAt(i).getUri(); return us;
    }
    @Override public void onConfigurationChanged(android.content.res.Configuration c) { super.onConfigurationChanged(c); drawAsk(); if (panel instanceof KtBrowserTabs) tabsPanel(((KtBrowserTabs) panel).priv); if (home != null && home.getVisibility() == View.VISIBLE) home.fill(); }
    @Override protected void onResume() { super.onResume(); shown = this; }
    @Override protected void onPause() { super.onPause(); if (shown == this) shown = null; }
    /** One step back (KtBrowserNav.back: the app's one order). */
    @Override public void onBackPressed() {
        switch (KtBrowserNav.back(full != null, panel != null, bar.hasFocus(), cur != null && cur.ask != null, findBar.getVisibility() == View.VISIBLE, cur != null && cur.steps.back() >= 0, cur != null && cur.opener != null && tabs.contains(cur.opener))) {
            case "video": smaller(); break; case "panel": if (!panel.back()) closePanel(); break; case "typing": untype(); break; case "ask": answer(cur, null); break; case "find": find(false); break; case "page": case "opener": back(); break; default: super.onBackPressed();
        }
    }
    /** The tabs kept for the next time: their addresses, their pages' states, how the last one looks. A private tab, a start page or a replay's is not. */
    private void keepTabs() {
        if (replay != null && tabs.size() <= 1) return; JSONArray a = new JSONArray(), gone = KtBrowserStore.closed(this); int at = 0; java.util.Set<String> ids = new java.util.HashSet<>(); for (int i = 0; i < gone.length(); i++) ids.add(gone.optJSONObject(i).optString("id")); if (cur != null) { cur.at = System.currentTimeMillis(); shoot(cur); if (cur.home() && !cur.priv) at = -1; }
        for (Tab t : tabs) { String u = t.url(); if (t == cur && at >= 0) at = Math.max(0, a.length() - (t.bare ? 1 : 0)); /* (A tab opened for a file is not kept: shown again, it would only send the file again and close the browser.) */ if (t.bare || t.priv || t == replayTab || !u.matches("(?i)^https?:.*")) continue; ids.add(t.id); try { a.put(new JSONObject().put("id", t.id).put("url", u).put("title", t.title).put("desktop", t.desktop).put("at", t.at).put("from", t.opener == null || !tabs.contains(t.opener) ? "" : t.opener.id)); } catch (Exception ignored) {} if (t.wv != null && t.warned.isEmpty()) { Bundle s = new Bundle(); t.wv.saveState(s); KtBrowserKeep.keepState(this, t.id, s); } }
        KtBrowserStore.keepTabs(this, a, at); KtBrowserKeep.sweep(this, ids);
    }
    /** (Kept at once, not when Android gets to stopping it: the browser opened again right away finds them, and the one left writes nothing over it later.) */
    private boolean left;
    @Override public void finish() { if (!left) { keepTabs(); left = true; } super.finish(); }
    @Override protected void onStop() { super.onStop(); if (!left) keepTabs(); }
    @Override protected void onDestroy() { probes.shutdownNow(); h.removeCallbacksAndMessages(null); boolean priv = false; for (Tab t : new ArrayList<>(tabs)) { priv |= t.priv; if (t.ask != null && t.ask.held != null) drop(t.ask.held); drop(t); } tabs.clear(); if (priv) endPrivate(); super.onDestroy(); }
}
