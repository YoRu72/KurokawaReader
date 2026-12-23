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
 */
public class KtBrowserActivity extends Activity {
    public static final String EXTRA_URL = "url", EXTRA_DRESS = "dress";
    private static final String HOME = "https://duckduckgo.com/", SEARCH = "https://duckduckgo.com/?q=", PRIVATE = "kt-private";
    /** Web views kept alive at once; the tabs beyond are put to sleep (their page and its history kept, opened again when shown). */
    private static final int AWAKE = 5;

    /* ---------- a tab ---------- */
    private static final int CHAIN_NONE = 0, CHAIN_APP = 1, CHAIN_LINK = 2;
    private final class Tab {
        String id = Long.toString(System.nanoTime(), 36); WebView wv; Bundle asleep; final boolean priv; Tab opener; boolean desktop;
        /** The page on screen (committed), what was asked for, the title. */
        String page = "", want = "", title = "";
        /** A window a page asked for, held until its address is known and let through. */
        boolean pending;
        /** Who started the load under way: the app itself (every redirect of it goes), or a tapped link (each hop looked at). */
        int chain = CHAIN_NONE; String hopFrom = "";
        long tapAt; volatile String over = ""; final java.util.LinkedHashSet<String> visited = new java.util.LinkedHashSet<>(); final java.util.HashSet<String> refused = new java.util.HashSet<>();
        final List<String[]> dropped = new ArrayList<>(); int ads; Ask ask;
        /** Media the page asked for (a player's video, its playlist), seen as it loads. */
        final Map<String, String> media = new LinkedHashMap<>();
        /** Its cookies: the app's, or a private tab's own (asked for on the main thread, read on the web view's). */
        volatile CookieManager jar = CookieManager.getInstance();
        Tab(boolean priv) { this.priv = priv; }
        String site() { return KtWebRules.siteOfUrl(page); }
        String name() { return !title.isEmpty() ? title : !page.isEmpty() ? page : want; }
    }
    /** What the box asks: the kind of try, where to, the window held for it (null: none). */
    private static final class Ask { final String kind, to; final Tab held; int more; Ask(String kind, String to, Tab held) { this.kind = kind; this.to = to; this.held = held; } }
    private final List<Tab> tabs = new ArrayList<>(); private Tab cur;
    /** The pages' states of the tabs left open, for as long as the app runs. */
    private static final Map<String, Bundle> KEPT = new java.util.HashMap<>();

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

    private KtBrowserUi ui; private final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
    private LinearLayout root; private FrameLayout stage; private LinearLayout askBox, suggest; private EditText bar; private ImageView reload, lead, star, menuBtn, fwd; private TextView tabCount, grabBtn, doh, findCount; private ProgressBar prog; private LinearLayout bottom, findBar; private EditText findIn; private boolean loading;

    /* ---------- DNS over HTTPS: its light on the bar, its sheet ---------- */
    private static volatile KtBrowserActivity shown;
    static void dohEvent(String json) { KtBrowserActivity a = shown; if (a != null) a.h.post(() -> { a.paintDoh(); if (a.dohSheet != null) a.fillDoh(false); }); }
    private void paintDoh() {
        if (doh == null) return; String st = KrDoh.browserOn() ? KrDoh.state : "off";
        doh.setTextColor("ok".equals(st) ? ui.good() : "failed".equals(st) ? ui.error() : "resolving".equals(st) ? ui.busy() : ui.muted());
        doh.setText("ok".equals(st) ? "DoH ✓" : "failed".equals(st) ? "DoH ✕" : "resolving".equals(st) ? "DoH …" : "DoH"); doh.setContentDescription(ui.w("dohTitle", "DNS over HTTPS"));
    }
    private Dialog dohSheet; private LinearLayout dohRows;
    /** The state with its light, the page, the app's proxy, each resolver with how it last fared (filled again while a test runs), the last events. */
    private void dohDialog() {
        dohRows = ui.col();
        LinearLayout acts = ui.pair(ui.button(ui.w(KrDoh.browserOn() ? "dohOff" : "dohOn", KrDoh.browserOn() ? "Turn off" : "Turn on"), false, v -> {
                // (The browser's own switch: apart from the app's Settings, which it neither reads nor changes.)
                String np = KrDoh.browserOn() ? "off" : "auto"; KrDoh.browserProvider = np; getSharedPreferences("kt", MODE_PRIVATE).edit().putString("dohBrowser", np).apply(); paintDoh(); if (dohSheet != null) dohSheet.dismiss(); h.postDelayed(this::again, 900); }),
            ui.button(ui.w("dohTest", "Test"), true, v -> { fillDoh(true); new Thread(() -> { try { KrDoh.browser(() -> KrDoh.probe()); } catch (Exception ignored) {} h.post(() -> { paintDoh(); fillDoh(false); }); }, "kt-doh-probe").start(); }));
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
    private final List<JSONObject> trail = new ArrayList<>();
    /** Replaying a way: the download it is for, the steps; told back as «relink». */
    private String startUrl; private int replayAt = 0; private String replayId; private JSONArray replay; private Tab replayTab;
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
        @android.webkit.JavascriptInterface public void step(String json) { try { JSONObject o = new JSONObject(json); synchronized (trail) { trail.add(o); while (trail.size() > 30) trail.remove(0); } } catch (Exception ignored) {} }
        @android.webkit.JavascriptInterface public void replayed(int i) { h.post(() -> { replayAt = Math.max(replayAt, i); say(ui.w("step", "Step {n}", "n", ui.n(i))); /* (a step that opens something on the same page — a dialog —: the next one looked for there too) */ h.postDelayed(() -> { if (replay != null && t.wv != null) t.wv.evaluateJavascript(replayJs(replay, replayAt), null); }, 1600); }); }
        @android.webkit.JavascriptInterface public void missing(int i) { h.post(() -> say(ui.w("stepMissing", "The same button was not found; go on by hand"))); }
    }
    private void say(String m) { try { Toast.makeText(this, m, Toast.LENGTH_SHORT).show(); } catch (Throwable ignored) {} }
    private String rule(String site) { return KtBrowserStore.rule(this, site); }
    private void copy(String s) { try { ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(android.content.ClipData.newPlainText("url", s)); say(ui.w("copied", "Copied")); } catch (Throwable ignored) {} }

    /* ---------- the screen ---------- */
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); try { String d = getIntent().getStringExtra(EXTRA_DRESS); if (d != null) { JSONObject o = new JSONObject(d); KtBrowserStore.keepDress(this, o.optJSONObject("words"), o.optJSONObject("look")); } } catch (Exception ignored) {}
        ui = new KtBrowserUi(this, KtBrowserStore.dress(this)); adBlock = KtBrowserStore.adblock(this); bars();
        root = ui.col(); root.setBackgroundColor(ui.bg()); root.setFitsSystemWindows(true); root.setFocusableInTouchMode(true); /* (the address is not what is focused first) */ root.setLayoutDirection(ui.rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        root.addView(topBar(), KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP));
        prog = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal); prog.setMax(100); prog.setProgressTintList(android.content.res.ColorStateList.valueOf(ui.accent())); prog.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.TRANSPARENT)); prog.setVisibility(View.INVISIBLE); root.addView(prog, KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(3)));
        stage = new FrameLayout(this); root.addView(stage, new LinearLayout.LayoutParams(KtBrowserUi.FULL, 0, 1f));
        bottom = bottomBar(); root.addView(bottom, KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(56))); findBar = findBar(); findBar.setVisibility(View.GONE); root.addView(findBar, KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(56)));
        setContentView(root); paintDoh();
        // The tabs left open before, each asleep until it is shown; then what the app asked for: a way to replay, an address, or nothing (the tab last on screen).
        JSONArray kept = KtBrowserStore.tabs(this); for (int i = 0; i < kept.length(); i++) { JSONObject o = kept.optJSONObject(i); if (o == null || o.optString("url").isEmpty()) continue; Tab t = new Tab(false); t.id = o.optString("id", t.id); t.want = t.page = o.optString("url"); t.title = o.optString("title"); t.desktop = o.optBoolean("desktop"); t.asleep = KEPT.remove(t.id); tabs.add(t); }
        String start = getIntent().getStringExtra(EXTRA_URL); if (start == null) start = "";
        try { String r = getIntent().getStringExtra("replay"); if (r != null) { JSONObject o = new JSONObject(r); replayId = o.optString("id"); replay = o.getJSONArray("trail"); if (replay.length() > 0) start = replay.getJSONObject(0).optString("url", start); say(ui.w("relinkStart", "Getting a new link the same way…")); h.postDelayed(() -> { if (replay != null) { say(ui.w("relinkNone", "No new link was found")); replayEvent(null); finish(); } }, 120000); } } catch (Exception ignored) { replay = null; }
        if (replay != null) { replayTab = new Tab(false); tabs.add(replayTab); show(replayTab); go(start); return; }
        if (start.isEmpty() && !tabs.isEmpty()) { show(tabs.get(Math.max(0, Math.min(tabs.size() - 1, KtBrowserStore.activeTab(this))))); return; }
        for (Tab t : tabs) if (!start.isEmpty() && start.equals(t.page)) { show(t); return; }
        newTab(start.isEmpty() ? HOME : start, false);
    }
    /** The system's bars in the page's colours, their icons dark on a light theme. */
    private void bars() { android.view.Window w = getWindow(); w.setStatusBarColor(ui.bg()); w.setNavigationBarColor(ui.bg()); w.getDecorView().setSystemUiVisibility(ui.dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (android.os.Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0)); }
    private LinearLayout topBar() {
        LinearLayout top = ui.line(); top.setPadding(ui.dp(2), ui.dp(4), ui.dp(4), ui.dp(4)); top.addView(ui.iconButton("close", ui.w("close", "Close the browser"), v -> finish()));
        LinearLayout pill = ui.line(); pill.setBackground(ui.shape(ui.box(), 24)); pill.setLayoutDirection(View.LAYOUT_DIRECTION_LTR); lead = ui.iconView("globe", ui.muted(), 18); pill.addView(lead, KtBrowserUi.lp(ui.dp(38), ui.dp(48)));
        bar = new EditText(this); bar.setSingleLine(true); bar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); bar.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI); bar.setTextSize(15); bar.setBackground(null); bar.setPadding(0, 0, 0, 0); bar.setTextColor(ui.fg()); bar.setHintTextColor(ui.muted()); bar.setHint(ui.w("address", "Address or search")); bar.setSelectAllOnFocus(true); bar.setTextDirection(View.TEXT_DIRECTION_LTR);
        bar.setOnEditorActionListener((v, id, ev) -> { if (id == EditorInfo.IME_ACTION_GO || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) { go(bar.getText().toString()); return true; } return false; });
        bar.setOnFocusChangeListener((v, f) -> { if (f) { if (cur != null) bar.setText(cur.page.isEmpty() ? cur.want : cur.page); bar.selectAll(); suggest(""); } else { paintBar(); noSuggest(); } });
        bar.addTextChangedListener(new android.text.TextWatcher() { @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {} @Override public void onTextChanged(CharSequence s, int a, int b, int c) { if (bar.hasFocus()) suggest(s.toString()); } @Override public void afterTextChanged(android.text.Editable e) {} });
        pill.addView(bar, new LinearLayout.LayoutParams(0, ui.dp(48), 1f)); reload = ui.iconButton("reload", ui.w("reload", "Reload"), v -> { if (cur == null || cur.wv == null) return; if (loading) cur.wv.stopLoading(); else again(); }); pill.addView(reload);
        top.addView(pill, new LinearLayout.LayoutParams(0, ui.dp(48), 1f));
        FrameLayout count = new FrameLayout(this); tabCount = ui.text("1", 13, ui.fg(), true); tabCount.setGravity(Gravity.CENTER); tabCount.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); android.graphics.drawable.GradientDrawable edge = ui.shape(Color.TRANSPARENT, 7); edge.setStroke(ui.dp(2), ui.fg()); tabCount.setBackground(edge); FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(ui.dp(26), ui.dp(26), Gravity.CENTER); count.addView(tabCount, cp);
        count.setBackground(ui.press(0, 24)); count.setClickable(true); count.setFocusable(true); count.setOnClickListener(v -> tabsSheet()); KtBrowserUi.role(count); top.addView(count, KtBrowserUi.lp(ui.dp(48), ui.dp(48))); return top;
    }
    private LinearLayout bottomBar() {
        LinearLayout l = ui.line(); l.setPadding(ui.dp(4), 0, ui.dp(4), 0); l.setGravity(Gravity.CENTER);
        View[] vs = { ui.iconButton("back", ui.w("back", "Back"), v -> back()), fwd = ui.iconButton("forward", ui.w("forward", "Forward"), v -> { if (cur != null && cur.wv != null && cur.wv.canGoForward()) { cur.chain = CHAIN_APP; cur.wv.goForward(); } }),
            grabBtn = ui.button(ui.w("grab", "Grab"), false, v -> grab()), doh = ui.button("DoH", false, v -> dohDialog()), star = ui.iconButton("bookmark", ui.w("bookmark", "Add a bookmark"), v -> mark()), menuBtn = ui.iconButton("menu", ui.w("menu", "Menu"), v -> menu()) };
        doh.setBackground(ui.press(0, 24)); doh.setTextSize(12); doh.setPadding(ui.dp(4), 0, ui.dp(4), 0); doh.setMinWidth(ui.dp(48));
        for (int i = 0; i < vs.length; i++) { if (i > 0) { View gap = new View(this); l.addView(gap, new LinearLayout.LayoutParams(0, 1, 1f)); } l.addView(vs[i]); } return l;
    }
    private LinearLayout findBar() {
        LinearLayout l = ui.line(); l.setPadding(ui.dp(8), ui.dp(4), ui.dp(4), ui.dp(4)); findIn = new EditText(this); findIn.setSingleLine(true); findIn.setTextSize(15); findIn.setTextColor(ui.fg()); findIn.setHintTextColor(ui.muted()); findIn.setHint(ui.w("find", "Find in page")); findIn.setBackground(ui.shape(ui.box(), 24)); findIn.setPadding(ui.dp(16), 0, ui.dp(16), 0); findIn.setImeOptions(EditorInfo.IME_ACTION_SEARCH | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        findIn.addTextChangedListener(new android.text.TextWatcher() { @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {} @Override public void onTextChanged(CharSequence s, int a, int b, int c) { if (cur != null && cur.wv != null) { if (s.length() == 0) { cur.wv.clearMatches(); findCount.setText(""); } else cur.wv.findAllAsync(s.toString()); } } @Override public void afterTextChanged(android.text.Editable e) {} });
        findIn.setOnEditorActionListener((v, id, ev) -> { if (cur != null && cur.wv != null) cur.wv.findNext(true); return true; });
        l.addView(findIn, new LinearLayout.LayoutParams(0, ui.dp(48), 1f)); findCount = ui.addr("", 13, ui.muted(), false); findCount.setPadding(ui.dp(8), 0, ui.dp(4), 0); l.addView(findCount);
        l.addView(ui.iconButton("up", ui.w("prev", "Previous"), v -> { if (cur != null && cur.wv != null) cur.wv.findNext(false); })); l.addView(ui.iconButton("down", ui.w("next", "Next"), v -> { if (cur != null && cur.wv != null) cur.wv.findNext(true); })); l.addView(ui.iconButton("close", ui.w("dontOpen", "Close"), v -> find(false))); return l;
    }
    private void find(boolean on) {
        findBar.setVisibility(on ? View.VISIBLE : View.GONE); bottom.setVisibility(on ? View.GONE : View.VISIBLE); if (cur == null || cur.wv == null) return;
        InputMethodManager im = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (on) { cur.wv.setFindListener((active, count, done) -> { if (done) findCount.setText(count == 0 ? ui.w("findNone", "Nothing found") : ui.n(active + 1) + " / " + ui.n(count)); }); findIn.setText(""); findIn.requestFocus(); im.showSoftInput(findIn, 0); } else { cur.wv.clearMatches(); im.hideSoftInputFromWindow(findIn.getWindowToken(), 0); }
    }
    /** The bar, the counts and the buttons as the tab on screen has them. */
    private void paintBar() {
        if (cur == null) return; Tab t = cur; String u = t.page.isEmpty() ? t.want : t.page;
        if (!bar.hasFocus()) { bar.setText(u.replaceFirst("(?i)^https://", "")); bar.setSelection(0); }
        lead.setImageDrawable(ui.new Icon(t.priv ? "private" : "globe", t.priv ? ui.accent() : ui.muted(), ui.dp(18))); lead.setContentDescription(t.priv ? ui.w("private", "Private tab") : null);
        reload.setImageDrawable(ui.new Icon(loading ? "close" : "reload", ui.fg(), ui.dp(20))); reload.setContentDescription(loading ? ui.w("stop", "Stop") : ui.w("reload", "Reload"));
        tabCount.setText(ui.n(tabs.size())); ((View) tabCount.getParent()).setContentDescription(ui.w("tabsN", "Open tabs: {n}", "n", ui.n(tabs.size())));
        boolean kept = KtBrowserStore.marked(this, u); star.setImageDrawable(ui.new Icon(kept ? "marked" : "bookmark", kept ? ui.accent() : ui.fg(), ui.dp(22))); star.setContentDescription(kept ? ui.w("unbookmark", "Remove the bookmark") : ui.w("bookmark", "Add a bookmark"));
        fwd.setAlpha(t.wv != null && t.wv.canGoForward() ? 1f : .38f); int n; synchronized (t.media) { n = t.media.size(); } grabBtn.setText(ui.w("grab", "Grab") + (n > 0 ? " · " + ui.n(n) : "")); grabBtn.setContentDescription(ui.w("grabHint", "Grab links; media seen on this page: {n}", "n", ui.n(n)));
        KtBrowserUi.Icon m = ui.new Icon("menu", ui.fg(), ui.dp(22)); m.badge = t.dropped.isEmpty() ? "" : ui.n(Math.min(99, t.dropped.size())); menuBtn.setImageDrawable(m);
    }
    /** Pages opened before or bookmarked that fit what is typed, under the bar. */
    private void suggest(String q) {
        noSuggest(); String k = q.trim().toLowerCase(java.util.Locale.ROOT); if (cur == null || k.isEmpty() || q.equals(cur.page)) return; LinearLayout l = ui.col(); java.util.HashSet<String> seen = new java.util.HashSet<>();
        for (JSONArray a : new JSONArray[] { KtBrowserStore.bookmarks(this), KtBrowserStore.history(this) }) for (int i = 0; i < a.length() && l.getChildCount() < 6; i++) { JSONObject o = a.optJSONObject(i); if (o == null) continue; String u = o.optString("url"), t = o.optString("title"); if (!(u + " " + t).toLowerCase(java.util.Locale.ROOT).contains(k) || !seen.add(u)) continue; l.addView(ui.row(seen.size() > 0 && a.length() > 0 && KtBrowserStore.marked(this, u) ? "bookmark" : "clock", t, u, null, v -> go(u))); }
        if (l.getChildCount() == 0) return; l.setBackground(ui.shape(ui.bg(), 18)); l.setElevation(ui.dp(6)); l.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4)); FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.WRAP, Gravity.TOP); p.setMargins(ui.dp(8), ui.dp(4), ui.dp(8), 0); suggest = l; stage.addView(l, p);
    }
    private void noSuggest() { if (suggest != null) { stage.removeView(suggest); suggest = null; } }

    /* ---------- tabs ---------- */
    private static boolean privateHere() { return WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE); }
    private void newTab(String url, boolean priv) { Tab t = new Tab(priv); int at = cur == null ? tabs.size() : tabs.indexOf(cur) + 1; tabs.add(at, t); show(t); if (url != null) go(url); }
    private void show(Tab t) {
        if (cur != t) { find(false); if (cur != null && cur.wv != null) { cur.wv.onPause(); cur.wv.setVisibility(View.GONE); } }
        cur = t; if (t.wv == null) { t.wv = webView(t); if (t.asleep != null) { t.chain = CHAIN_APP; if (t.wv.restoreState(t.asleep) == null) load(t, t.want, null); t.asleep = null; } else if (!t.want.isEmpty()) load(t, t.want, null); }
        if (t.wv.getParent() == null) stage.addView(t.wv, 0, new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.FULL)); t.wv.setVisibility(View.VISIBLE); t.wv.onResume(); loading = false; prog.setVisibility(View.INVISIBLE); drawAsk(); paintBar(); paintDoh();
        // (The web views of the tabs longest away are let go: their pages come back as they were when shown.)
        int up = 0; for (Tab x : tabs) if (x.wv != null) up++; for (Tab x : new ArrayList<>(tabs)) if (up > AWAKE && x != t && x.wv != null && x.ask == null && !x.priv && x != t.opener) { x.asleep = new Bundle(); x.wv.saveState(x.asleep); x.want = x.page; drop(x); up--; }
    }
    private void drop(Tab t) { if (t.wv == null) return; WebView w = t.wv; t.wv = null; if (w.getParent() != null) ((android.view.ViewGroup) w.getParent()).removeView(w); w.stopLoading(); w.destroy(); }
    private void closeTab(Tab t) {
        int at = tabs.indexOf(t); if (at < 0) return; if (t.ask != null && t.ask.held != null) drop(t.ask.held); tabs.remove(t); boolean was = t == cur; drop(t); if (t.priv) endPrivate();
        if (tabs.isEmpty()) { cur = null; finish(); return; } if (was) { cur = null; show(t.opener != null && tabs.contains(t.opener) ? t.opener : tabs.get(Math.min(at, tabs.size() - 1))); } else paintBar();
    }
    /** The last private tab gone: its sign-ins and its store with it. */
    private void endPrivate() {
        for (Tab t : tabs) if (t.priv) return; if (!privateHere()) return;
        try { androidx.webkit.Profile p = androidx.webkit.ProfileStore.getInstance().getProfile(PRIVATE); if (p != null) { p.getCookieManager().removeAllCookies(null); p.getWebStorage().deleteAllData(); } } catch (Throwable ignored) {}
        h.postDelayed(() -> { try { androidx.webkit.ProfileStore.getInstance().deleteProfile(PRIVATE); } catch (Throwable ignored) { /* in use until the next start; it is empty */ } }, 1500);
    }
    private void tabsSheet() {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1];
        for (Tab t : tabs) { LinearLayout r = ui.row(t.priv ? "private" : "globe", t.name(), KtWebRules.hostOf(t.page.isEmpty() ? t.want : t.page), ui.iconButton("close", ui.w("closeTab", "Close tab"), v -> { d[0].dismiss(); boolean last = tabs.size() == 1; closeTab(t); if (!last) tabsSheet(); }), v -> { d[0].dismiss(); show(t); }); if (t == cur) r.setBackground(ui.press(ui.box(), 14)); l.addView(r); }
        View priv = ui.button(ui.w("newPrivate", "New private tab"), false, v -> { d[0].dismiss(); privateTab(); });
        d[0] = ui.sheet(ui.w("tabs", "Tabs"), l, ui.pair(priv, ui.button(ui.w("newTab", "New tab"), true, v -> { d[0].dismiss(); newTab(HOME, false); }))); d[0].show();
    }
    private void privateTab() { if (!privateHere()) { say(ui.w("privateNone", "This phone's web view has no private tabs. Updating “Android System WebView” may add them.")); return; } newTab(HOME, true); say(ui.w("privateHint", "Keeps no history; its sign-ins are forgotten when it is closed.")); }

    /* ---------- a page's web view ---------- */
    private WebView webView(Tab t) {
        WebView wv = new WebView(this); if (t.priv && privateHere()) try { WebViewCompat.setProfile(wv, PRIVATE); t.jar = androidx.webkit.ProfileStore.getInstance().getOrCreateProfile(PRIVATE).getCookieManager(); } catch (Throwable ignored) {}
        wv.setBackgroundColor(ui.dark ? 0xFF1B1B1B : Color.WHITE); wv.addJavascriptInterface(new Trail(t), "KtTrail");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) try { WebViewCompat.addDocumentStartJavaScript(wv, GUARD_JS, java.util.Collections.singleton("*")); } catch (Throwable ignored) {}
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setLoadWithOverviewMode(true); s.setUseWideViewPort(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);
        // (A page's windows come to onCreateWindow, asked for by a tap or not: held there, never opened by the web view itself.)
        s.setMediaPlaybackRequiresUserGesture(true); s.setSupportMultipleWindows(true); s.setJavaScriptCanOpenWindowsAutomatically(true); if (t.desktop) s.setUserAgentString(desktopUa(wv));
        t.jar.setAcceptCookie(true); try { t.jar.setAcceptThirdPartyCookies(wv, true); } catch (Throwable ignored) {}
        wv.setOnTouchListener((v, e) -> { if (e.getActionMasked() == MotionEvent.ACTION_UP) t.tapAt = android.os.SystemClock.uptimeMillis(); else if (e.getActionMasked() == MotionEvent.ACTION_DOWN && bar.hasFocus()) bar.clearFocus(); return false; });
        // (A link held: opened, in a new tab too, copied, or sent to the app as a download — a downloader's browser.)
        wv.setOnLongClickListener(v -> { WebView.HitTestResult hit = wv.getHitTestResult(); int ty = hit.getType(); String link = ty == WebView.HitTestResult.SRC_ANCHOR_TYPE ? hit.getExtra() : ty == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE ? linkUnderTap(t) : ty == WebView.HitTestResult.IMAGE_TYPE ? hit.getExtra() : null; if (link == null || link.isEmpty()) return false; linkMenu(t, link, ty == WebView.HitTestResult.IMAGE_TYPE); return true; });
        wv.setWebChromeClient(new Chrome(t)); wv.setWebViewClient(new Client(t));
        // A file the page downloads: to the app, with the page's cookies and address (the site expects them), its name and size.
        wv.setDownloadListener((url, ua, cd, mime, len) -> { Tab from = t.page.isEmpty() && t.opener != null ? t.opener : t; if (t.pending) drop(t); hand(t, url, URLUtil.guessFileName(url, cd, mime), from.page, len); });
        return wv;
    }
    /** The phone's own web view, said as a computer's: its version kept, so a site does not take it for an old one. */
    private static String desktopUa(WebView wv) { wv.getSettings().setUserAgentString(null); return wv.getSettings().getUserAgentString().replaceFirst("\\(Linux; [^)]*\\)", "(X11; Linux x86_64)").replaceFirst(" Version/[\\d.]+", "").replace(" Mobile", ""); }
    /** The address of the link the finger was on, in the web view's own words ("" for none). */
    private String linkUnderTap(Tab t) { try { Message m = Message.obtain(new android.os.Handler(android.os.Looper.getMainLooper())); t.wv.requestFocusNodeHref(m); String u = m.getData().getString("url"); return u == null ? "" : u; } catch (Throwable e) { return ""; } }
    private boolean tapped(Tab t) { return t != null && android.os.SystemClock.uptimeMillis() - t.tapAt < 1500; }

    /** What becomes of a page's try (KtWebRules.decide), and what follows from it: the box, or one more in the count. */
    private String guard(Tab t, String kind, String to, boolean tapped, boolean link, Tab held) {
        String from = "hop".equals(kind) ? t.hopFrom : t.page;
        // (A way being replayed goes where it went before.)
        if (replay != null && t == replayTab) return "open".equals(kind) ? "tab" : "go";
        String v = KtWebRules.decide(kind, from, to, tapped, link, t.visited.contains(KtWebRules.siteOfUrl(to)), t.refused.contains(target(to)), rule(KtWebRules.siteOfUrl(to)), rule(KtWebRules.siteOfUrl(from)), adBlock);
        if (v.equals("ask")) { if (t.ask == null) { t.ask = new Ask(kind, to, held); if (t == cur) drawAsk(); return v; } t.ask.more++; if (t == cur) drawAsk(); v = "drop"; }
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

    /** The box: where the page wants to go — the site large, the whole address under it — and what to do about it. */
    private void drawAsk() {
        if (askBox != null) { stage.removeView(askBox); askBox = null; } if (cur == null || cur.ask == null) return; final Tab t = cur; final Ask a = t.ask; boolean app = a.kind.equals("app"), open = a.kind.equals("open");
        String host = KtWebRules.hostOf(a.to), site = KtWebRules.siteOf(host), page = t.site(), back = app ? fallback(a.to) : "";
        LinearLayout l = ui.col(); l.setBackground(ui.shape(ui.box(), 24)); l.setElevation(ui.dp(10)); l.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12)); l.setClickable(true); l.setLayoutDirection(root.getLayoutDirection());
        l.addView(ui.text(app ? ui.w("askApp", "This page wants to open another app") : open ? ui.w("askOpen", "This page wants to open a new window") : ui.w("askLeave", "This page wants to take you to another site"), 14, ui.muted(), false));
        TextView big = ui.addr(app ? appName(a.to) : host.isEmpty() ? a.to : host, 20, ui.fg(), true); big.setPadding(0, ui.dp(4), 0, ui.dp(2)); big.setMaxLines(2); big.setTextIsSelectable(true); if (!site.isEmpty() && host.length() > site.length()) { android.text.SpannableString sp = new android.text.SpannableString(host); sp.setSpan(new android.text.style.ForegroundColorSpan(ui.muted()), 0, host.length() - site.length(), 0); big.setText(sp); } if (ui.rtl) big.setGravity(Gravity.END); l.addView(big, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP));
        TextView full = ui.addr(a.to, 13, ui.muted(), false); full.setTextIsSelectable(true); final int max = ui.dp(76); android.widget.ScrollView sv = new android.widget.ScrollView(this) { @Override protected void onMeasure(int w, int h) { super.onMeasure(w, View.MeasureSpec.makeMeasureSpec(max, View.MeasureSpec.AT_MOST)); } }; sv.addView(full); l.addView(sv, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP));
        if (a.more > 0) { TextView m = ui.text(ui.w("alsoBlocked", "Also blocked: {n}", "n", ui.n(a.more)), 13, ui.accent(), true); m.setPadding(0, ui.dp(6), 0, 0); l.addView(m); }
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
        final Ask a = t.ask; if (a == null) return; t.ask = null; if (t == cur) drawAsk(); String site = KtWebRules.siteOfUrl(a.to), page = t.site(), ref = t.page;
        if ("allow".equals(how)) { KtBrowserStore.setRule(this, page, "allow"); how = a.kind.equals("open") ? "tab" : "here"; }
        if ("block".equals(how)) { String s = site.isEmpty() ? page : site; KtBrowserStore.setRule(this, s, "block"); if (!site.isEmpty()) say(ui.w("siteBlocked", "{site} will not be opened again", "site", "\u2068" + site + "\u2069")); }
        if ("tab".equals(how) && a.held != null) { promote(t, a.held); if (!a.to.startsWith("about:")) load(a.held, a.to, ref); return; }
        if (a.held != null) drop(a.held);
        if ("tab".equals(how)) { Tab n = new Tab(t.priv); n.opener = t; tabs.add(tabs.indexOf(t) + 1, n); show(n); load(n, a.to, ref); }
        else if ("here".equals(how)) load(t, a.kind.equals("app") ? fallback(a.to) : a.to, ref);
        else if ("app".equals(how)) openApp(a.to);
        else { t.refused.add(target(a.to)); if (t.dropped.size() < 200) t.dropped.add(new String[] { a.kind, a.to }); }
        paintBar();
    }
    /** A window held so far becomes a tab of its own, still tied to the page that opened it (a sign-in's window answers it). */
    private void promote(Tab from, Tab held) { held.pending = false; held.opener = from; tabs.add(tabs.indexOf(from) + 1, held); show(held); }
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
            Tab held = new Tab(t.priv); held.pending = true; held.opener = t; held.desktop = t.desktop; held.tapAt = t.tapAt; held.wv = webView(held); ((WebView.WebViewTransport) result.obj).setWebView(held.wv); result.sendToTarget();
            // (One that never says where it goes is let go.)
            h.postDelayed(() -> { if (held.pending && (t.ask == null || t.ask.held != held)) drop(held); }, 20000); return true;
        }
        @Override public void onCloseWindow(WebView v) { if (tabs.contains(t) && t.opener != null) closeTab(t); }
        @Override public void onReceivedTitle(WebView v, String s) { t.title = s == null ? "" : s; }
        @Override public void onShowCustomView(View view, CustomViewCallback cb) { if (full != null) { cb.onCustomViewHidden(); return; } full = view; fullCb = cb; ((android.view.ViewGroup) getWindow().getDecorView()).addView(full, new android.view.ViewGroup.LayoutParams(-1, -1)); getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY); setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR); }
        @Override public void onHideCustomView() { smaller(); }
        // (D5: a page's file input — «Upload», «Attach» — opens the phone's own picker; nothing chosen answers none.)
        @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<android.net.Uri[]> cb, FileChooserParams params) {
            if (upload != null) upload.onReceiveValue(null); upload = cb;
            try { Intent pick = params.createIntent(); if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); startActivityForResult(pick, UPLOAD); return true; }
            catch (Exception e) { upload = null; say(ui.w("pickFailed", "The file picker could not be opened")); return false; }
        }
        @Override public void onProgressChanged(WebView v, int p) {
            if (t == cur) { prog.setProgress(p); prog.setVisibility(p >= 100 ? View.INVISIBLE : View.VISIBLE); boolean was = loading; loading = p < 100; if (was != loading) paintBar(); }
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
            if (r.isRedirect() && t.chain != CHAIN_NONE) { if (t.chain == CHAIN_APP) return false; boolean ok = guard(t, "hop", u, tap, false, null).equals("go"); if (ok) t.hopFrom = u; return !ok; }
            // (The user's own link: the one the finger was on, seen, and leading just there.)
            boolean link = tap && !u.equals(t.over) && same(u, linkUnderTap(t)); if (!guard(t, "leave", u, tap, link, null).equals("go")) return true;
            t.chain = CHAIN_LINK; t.hopFrom = u; return false;
        }
        private boolean same(String a, String b) { return a.equals(b) || a.equals(b + "/") || b.equals(a + "/"); }
        /** A held window's first address: whether it may load there now. */
        private boolean held(String u) {
            Tab from = t.opener; if (from == null) return false; String v = guard(from, "open", u, true, false, t); if (!v.equals("tab")) return false;
            if (replay != null && from == replayTab) { drop(t); load(from, u, from.page); return false; }
            promote(from, t); t.chain = CHAIN_LINK; t.hopFrom = u; return true;
        }
        @Override public void doUpdateVisitedHistory(WebView v, String u, boolean again) {
            if (u == null) return; boolean moved = !KtWebRules.hostOf(u).equals(KtWebRules.hostOf(t.page)); t.page = u; t.chain = CHAIN_NONE; String s = KtWebRules.siteOfUrl(u); if (!s.isEmpty()) { t.visited.remove(s); t.visited.add(s); if (t.visited.size() > 40) t.visited.remove(t.visited.iterator().next()); } if (moved) t.refused.clear(); if (t == cur) paintBar();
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
            KrDoh.forceBrowser(host); paintDoh(); say(ui.w("dohRetry", "Unreachable directly; trying again through DoH")); h.postDelayed(() -> load(t, u, null), 300);
        }
        // (A certificate that is not the site's on a site the network gives as it is: a filter's page in its place.
        // The site forced through the resolver and the split hello; the page asked again.)
        @Override public void onReceivedSslError(WebView v, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
            handler.cancel(); String host = null; final String back = error.getUrl(); try { host = android.net.Uri.parse(back).getHost(); } catch (Exception ignored) {}
            if (KrDoh.browserOn() && host != null && !KrDoh.isForcedBrowser(host)) { KrDoh.forceBrowser(host); paintDoh(); say(ui.w("dohCert", "Not the site's certificate; trying again through DoH")); h.postDelayed(() -> load(t, back, null), 300); return; }
            // (D5: said, not a blank page: the certificate is not the site's — the page is not opened.)
            String css = String.format("font:16px/1.6 sans-serif;padding:24px;color:#%06x;background:#%06x", ui.fg() & 0xFFFFFF, ui.bg() & 0xFFFFFF);
            String page = "<!doctype html><meta name=viewport content='width=device-width'><body dir='" + (ui.rtl ? "rtl" : "ltr") + "' style='" + css + "'><h2>" + android.text.Html.escapeHtml(ui.w("certTitle", "Not a trusted certificate")) + "</h2><p>" + android.text.Html.escapeHtml(ui.w("certBody", "{site} was not opened: its certificate is not the site's, so someone on the way could read or change what is sent.", "site", "\u2068" + (host == null ? "" : host) + "\u2069")) + "</p></body>";
            h.post(() -> { if (t.wv != null) t.wv.loadDataWithBaseURL(null, page, "text/html", "utf-8", null); });
        }
        @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap icon) {
            // (A held window sent somewhere by a form tells no address beforehand: stopped here and asked about all the same.)
            if (t.pending && u != null && u.matches("(?i)^https?:.*")) { if (!held(u) && t.wv != null) t.wv.stopLoading(); return; }
            synchronized (t.media) { t.media.clear(); } t.ads = 0; if (t.ask == null) t.dropped.clear(); if (t == cur) { loading = true; paintBar(); paintDoh(); }
        }
        // (Taps recorded as soon as the page shows, not only once it has finished loading: a page still loading its ads
        // was tapped through unrecorded, and its replay stopped on the first page.)
        @Override public void onPageCommitVisible(WebView v, String u) {
            v.evaluateJavascript(TRAIL_JS, null); v.evaluateJavascript(GUARD_JS, null);
            // (The desktop site: a page that fits itself to the phone's width is given a computer's.)
            if (t.desktop) v.evaluateJavascript("(function(){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}m.content='width=1100';})()", null);
        }
        @Override public void onPageFinished(WebView v, String u) {
            CookieManager.getInstance().flush(); v.evaluateJavascript(TRAIL_JS, null); if (v.getTitle() != null) t.title = v.getTitle(); if (!t.priv && !t.pending && replay == null && u != null && u.matches("(?i)^https?:.*")) KtBrowserStore.visited(KtBrowserActivity.this, u, t.title);
            if (t == cur) { loading = false; paintBar(); } if (replay != null && t == replayTab) v.evaluateJavascript(replayJs(replay, replayAt), (r) -> { if ("\"nostep\"".equals(r)) say(ui.w("stepMissing", "The same button was not found; go on by hand")); });
        }
        /** The page's process ended (out of memory, a crash): the page opened again, the app left standing. */
        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { t.want = t.page; drop(t); if (t == cur && !isFinishing()) { say(ui.w("crashed", "The page stopped working and was opened again")); show(t); } return true; }
    }

    /* ---------- going somewhere ---------- */
    /** What was typed, or an address the app gave, in the tab on screen. */
    private void go(String text) {
        String t = text == null ? "" : text.trim(); if (t.isEmpty() || cur == null) return;
        // (One rule with the page's and the computer's: KtWebRules.)
        String u = KtWebRules.addressOf(t, SEARCH); if (u.regionMatches(true, 0, "magnet:", 0, 7)) { hand(cur, u, null, null, 0); return; }
        synchronized (trail) { trail.clear(); } startUrl = u; if (cur.ask != null) answer(cur, null); bar.clearFocus(); try { ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(bar.getWindowToken(), 0); } catch (Exception ignored) {}
        load(cur, u, null);
    }
    /** An address the user chose: it goes, and so do its redirects. */
    private void load(Tab t, String u, String ref) {
        if (t.wv == null || u == null || u.isEmpty()) return; t.want = u; t.chain = CHAIN_APP; t.hopFrom = u; if (t == cur && !bar.hasFocus() && t.page.isEmpty()) paintBar();
        if (ref != null && ref.startsWith("http")) t.wv.loadUrl(u, java.util.Collections.singletonMap("Referer", ref)); else t.wv.loadUrl(u);
    }
    private void again() { if (cur == null || cur.wv == null) return; cur.chain = CHAIN_APP; if (cur.page.isEmpty()) load(cur, cur.want, null); else cur.wv.reload(); }
    private void back() { if (cur == null) return; if (cur.wv != null && cur.wv.canGoBack()) { cur.chain = CHAIN_APP; cur.wv.goBack(); } else if (cur.opener != null && tabs.contains(cur.opener)) closeTab(cur); }
    private void mark() { if (cur == null || cur.page.isEmpty()) return; KtBrowserStore.mark(this, cur.page, cur.title, !KtBrowserStore.marked(this, cur.page)); paintBar(); }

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
            JSONArray tr = new JSONArray(); if (!t.priv) synchronized (trail) { for (JSONObject st : trail) tr.put(st); } if (tr.length() > 0) { JSONObject first = new JSONObject(); first.put("url", startUrl == null ? tr.getJSONObject(0).optString("url") : startUrl); first.put("start", true); JSONArray all = new JSONArray(); all.put(first); for (int k = 0; k < tr.length(); k++) all.put(tr.get(k)); o.put("trail", all); }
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
    /** A held link's menu: open it here or in a new tab, copy it, share it, or send it to the app to download. */
    private void linkMenu(Tab t, String link, boolean image) {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; TextView u = ui.addr(link, 13, ui.muted(), false); u.setMaxLines(4); u.setEllipsize(android.text.TextUtils.TruncateAt.END); u.setPadding(ui.dp(12), 0, ui.dp(12), ui.dp(6)); l.addView(u); String ref = t.page;
        l.addView(ui.row("globe", ui.w("openHere", "Open here"), null, null, v -> { d[0].dismiss(); load(t, link, ref); }));
        l.addView(ui.row("tabs", ui.w("openTab", "Open in a new tab"), null, null, v -> { d[0].dismiss(); Tab n = new Tab(t.priv); n.opener = t; tabs.add(tabs.indexOf(t) + 1, n); show(n); load(n, link, ref); }));
        l.addView(ui.row("download", ui.w("download", "Download with the app"), null, null, v -> { d[0].dismiss(); hand(t, link, image ? URLUtil.guessFileName(link, null, null) : null, ref, 0); }));
        l.addView(ui.row("copy", ui.w("copyLink", "Copy link"), null, null, v -> { d[0].dismiss(); copy(link); })); l.addView(ui.row("share", ui.w("share", "Share"), null, null, v -> { d[0].dismiss(); share(link); }));
        d[0] = ui.sheet(null, l, null); d[0].show();
    }
    private void menu() {
        final Tab t = cur; if (t == null) return; final String u = t.page.isEmpty() ? t.want : t.page, site = t.site(); LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1];
        l.addView(ui.row("plus", ui.w("newTab", "New tab"), null, null, v -> { d[0].dismiss(); newTab(HOME, false); })); l.addView(ui.row("private", ui.w("newPrivate", "New private tab"), null, null, v -> { d[0].dismiss(); privateTab(); }));
        l.addView(ui.row("bookmark", ui.w("bookmarks", "Bookmarks"), null, null, v -> { d[0].dismiss(); pages(true); })); l.addView(ui.row("clock", ui.w("history", "History"), null, null, v -> { d[0].dismiss(); pages(false); }));
        l.addView(ui.row("search", ui.w("find", "Find in page"), null, null, v -> { d[0].dismiss(); h.postDelayed(() -> find(true), 200); }));
        android.widget.Switch desk = ui.toggle(t.desktop); l.addView(ui.row("desktop", ui.w("desktop", "Desktop site"), null, desk, v -> { d[0].dismiss(); t.desktop = !t.desktop; if (t.wv != null) { t.wv.getSettings().setUserAgentString(t.desktop ? desktopUa(t.wv) : null); again(); } }));
        android.widget.Switch ads = ui.toggle(adBlock); l.addView(ui.row("shield", ui.w("adblock", "Block ads and trackers"), t.ads > 0 ? ui.w("blockedN", "Blocked on this page: {n}", "n", ui.n(t.ads)) : null, ads, v -> { d[0].dismiss(); adBlock = !adBlock; KtBrowserStore.setAdblock(this, adBlock); again(); }));
        if (!site.isEmpty()) {
            TextView s = ui.text(ui.w("thisSite", "When {site} opens another site or app", "site", "\u2068" + site + "\u2069"), 13, ui.muted(), false); s.setPadding(ui.dp(12), ui.dp(10), ui.dp(12), ui.dp(6)); l.addView(s); String now = rule(site); List<View> bs = new ArrayList<>();
            for (String[] k : new String[][] { { "ask", ui.w("ruleAsk", "Ask") }, { "allow", ui.w("ruleAllow", "Allow") }, { "block", ui.w("ruleBlock", "Block") } }) bs.add(ui.button(k[1], k[0].equals(now), v -> { KtBrowserStore.setRule(this, site, k[0]); d[0].dismiss(); }));
            LinearLayout pr = ui.pair(bs.toArray(new View[0])); pr.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(6)); l.addView(pr);
        }
        if (!t.dropped.isEmpty()) l.addView(ui.row("shield", ui.w("blockedN", "Blocked on this page: {n}", "n", ui.n(t.dropped.size())), null, null, v -> { d[0].dismiss(); droppedSheet(t); }));
        l.addView(ui.row("sites", ui.w("sites", "Choices for sites"), null, null, v -> { d[0].dismiss(); try { KtPlugin.browserEvent(new JSONObject().put("kind", "sites")); } catch (Exception ignored) {} finish(); }));
        l.addView(ui.row("copy", ui.w("copyLink", "Copy link"), null, null, v -> { d[0].dismiss(); copy(u); })); l.addView(ui.row("share", ui.w("share", "Share"), null, null, v -> { d[0].dismiss(); share(u); }));
        l.addView(ui.row("external", ui.w("external", "Open in the system's browser"), null, null, v -> { d[0].dismiss(); try { startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(u))); } catch (Exception e) { say(ui.w("noApp", "No app on this device opens this link")); } }));
        l.addView(ui.row("trash", ui.w("cookies", "Clear this site's cookies"), null, null, v -> { d[0].dismiss(); String host = KtWebRules.hostOf(u); CookieManager cm = t.jar; String ck = cm.getCookie(u); if (ck != null) for (String part : ck.split(";")) { String name = part.trim().split("=")[0]; cm.setCookie(u, name + "=; Max-Age=0; path=/"); cm.setCookie(u, name + "=; Max-Age=0; path=/; domain=" + host); cm.setCookie(u, name + "=; Max-Age=0; path=/; domain=" + site); } cm.flush(); say(ui.w("cleared", "Cleared")); again(); }));
        d[0] = ui.sheet(null, l, null); d[0].show();
    }
    /** What this page tried and was not let do: each can be opened after all. */
    private void droppedSheet(Tab t) {
        LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1]; for (int i = t.dropped.size() - 1; i >= 0 && l.getChildCount() < 60; i--) { String to = t.dropped.get(i)[1]; String host = KtWebRules.hostOf(to); boolean web = !host.isEmpty(); l.addView(ui.row("shield", to.isEmpty() ? ui.w("askOpen", "This page wants to open a new window") : web ? host : appName(to), to, web ? ui.iconButton("tabs", ui.w("openTab", "Open in a new tab"), v -> { d[0].dismiss(); Tab n = new Tab(t.priv); n.opener = t; tabs.add(tabs.indexOf(t) + 1, n); show(n); load(n, to, t.page); }) : null, null)); }
        d[0] = ui.sheet(ui.w("blockedN", "Blocked on this page: {n}", "n", ui.n(t.dropped.size())), l, null); d[0].show();
    }
    /** Bookmarks, or the history: each opened by a tap, removed by its button. */
    private void pages(boolean marks) {
        JSONArray a = marks ? KtBrowserStore.bookmarks(this) : KtBrowserStore.history(this); LinearLayout l = ui.col(); final Dialog[] d = new Dialog[1];
        for (int i = 0; i < a.length() && i < 200; i++) { JSONObject o = a.optJSONObject(i); if (o == null) continue; String u = o.optString("url"); final View[] me = new View[1]; me[0] = ui.row(marks ? "bookmark" : "clock", o.optString("title", u), KtWebRules.hostOf(u), ui.iconButton("trash", ui.w("remove", "Remove"), v -> { if (marks) KtBrowserStore.mark(this, u, null, false); else KtBrowserStore.forget(this, u); l.removeView(me[0]); paintBar(); }), v -> { d[0].dismiss(); go(u); }); l.addView(me[0]); }
        if (a.length() == 0) { TextView n = ui.text(marks ? ui.w("noBookmarks", "No bookmarks yet.") : ui.w("noHistory", "No pages opened yet."), 15, ui.muted(), false); n.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12)); l.addView(n); }
        View foot = marks || a.length() == 0 ? null : ui.button(ui.w("clearHistory", "Clear history"), false, v -> { KtBrowserStore.clearHistory(this); d[0].dismiss(); }); d[0] = ui.sheet(marks ? ui.w("bookmarks", "Bookmarks") : ui.w("history", "History"), l, foot); d[0].show();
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
    @Override public void onConfigurationChanged(android.content.res.Configuration c) { super.onConfigurationChanged(c); drawAsk(); }
    @Override protected void onResume() { super.onResume(); shown = this; paintDoh(); }
    @Override protected void onPause() { super.onPause(); if (shown == this) shown = null; }
    @Override public void onBackPressed() { if (full != null) { smaller(); return; } if (cur != null && cur.ask != null) { answer(cur, null); return; } if (findBar.getVisibility() == View.VISIBLE) { find(false); return; } if (cur != null && ((cur.wv != null && cur.wv.canGoBack()) || (cur.opener != null && tabs.contains(cur.opener)))) back(); else super.onBackPressed(); }
    /** The tabs kept for the next time: their addresses for good, their pages' own history while the app runs. A private tab, or a replay's, is not. */
    private void keepTabs() {
        if (replay != null && tabs.size() <= 1) return; JSONArray a = new JSONArray(); int at = 0; KEPT.clear();
        for (Tab t : tabs) { String u = t.page.isEmpty() ? t.want : t.page; if (t.priv || t == replayTab || !u.matches("(?i)^https?:.*")) continue; if (t == cur) at = a.length(); try { a.put(new JSONObject().put("id", t.id).put("url", u).put("title", t.title).put("desktop", t.desktop)); } catch (Exception ignored) {} Bundle s = t.asleep; if (t.wv != null) { s = new Bundle(); t.wv.saveState(s); } if (s != null) KEPT.put(t.id, s); }
        KtBrowserStore.keepTabs(this, a, at);
    }
    @Override protected void onStop() { super.onStop(); keepTabs(); }
    @Override protected void onDestroy() { probes.shutdownNow(); h.removeCallbacksAndMessages(null); boolean priv = false; for (Tab t : new ArrayList<>(tabs)) { priv |= t.priv; if (t.ask != null && t.ask.held != null) drop(t.ask.held); drop(t); } tabs.clear(); if (priv) endPrivate(); super.onDestroy(); }
}
