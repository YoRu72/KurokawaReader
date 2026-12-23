package app.kurokawa.tools;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import androidx.core.app.NotificationCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Chapters downloaded for the Manga section (src/manga/jobsNative.ts, the same names on a computer: mangajobs.rs). The
 * queue itself is the engine's (core/kt-manga, jobs/Jobs.kt): on the phone's disk, page by page, packed as CBZ. Here is
 * what an Android app adds: the page's calls handed on, the engine started again when there is something left to do, its
 * service kept in front while there is, and the notification.
 */
final class KtMangaJobs {
    private KtMangaJobs() {}

    /* ========== in the app's process ========== */
    private static File dir(Context c) { return new File(KtManga.home(c), "manga/jobs"); }
    /** Something would go on by itself: Jobs.kt keeps this file for as long as that is so. */
    static boolean unfinished(Context c) { return new File(dir(c), "unfinished").isFile(); }

    static JSONObject ask(Bundle door, String path, String body, int ms) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL("http://127.0.0.1:" + door.getInt("port") + path).openConnection(java.net.Proxy.NO_PROXY);
        try {
            h.setConnectTimeout(5000); h.setReadTimeout(ms); h.setRequestMethod("POST"); h.setDoOutput(true); h.setUseCaches(false); h.setRequestProperty("X-Key", door.getString("key")); h.setRequestProperty("Content-Type", "application/json");
            byte[] b = body.getBytes(StandardCharsets.UTF_8); h.setFixedLengthStreamingMode(b.length); try (OutputStream o = h.getOutputStream()) { o.write(b); }
            int code = h.getResponseCode(); InputStream in = code < 400 ? h.getInputStream() : h.getErrorStream(); String said = in == null ? "" : text(in);
            if (code >= 400) { JSONObject e = null; try { e = new JSONObject(said).optJSONObject("error"); } catch (Exception ignored) {} throw new java.io.IOException(e == null ? "HTTP " + code : e.optString("message", "HTTP " + code)); }
            return said.isEmpty() ? new JSONObject() : new JSONObject(said);
        } finally { h.disconnect(); }
    }
    private static String text(InputStream in) throws java.io.IOException { try (InputStream s = in) { java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] p = new byte[16384]; int n; while ((n = s.read(p)) > 0) b.write(p, 0, n); return b.toString("UTF-8"); } }

    /** mangaJobAdd { jobs?, order?, options? }: in parts, as the engine takes no question of any length. */
    static void add(Context c, PluginCall call) {
        try {
            Bundle at = KtManga.open(c, null); JSONObject q = call.getData(); JSONArray jobs = q.optJSONArray("jobs"); JSONObject options = q.optJSONObject("options"); int n = jobs == null ? 0 : jobs.length();
            // (No folder said: the app's own for downloads, which only this side knows.)
            if (options != null && options.optString("root").isEmpty()) { options = new JSONObject(options.toString()); options.put("root", KtEngine.defaultDirOf(c).getPath()); }
            for (int i = 0; i == 0 || i < n; i += 100) {
                JSONObject part = new JSONObject(); JSONArray some = new JSONArray(); for (int k = i; k < Math.min(n, i + 100); k++) some.put(jobs.get(k)); part.put("jobs", some);
                if (i == 0 && options != null) part.put("options", options); if (i + 100 >= n && q.optJSONArray("order") != null) part.put("order", q.getJSONArray("order"));
                ask(at, "/jobs/add", part.toString(), 60_000);
            }
            front(c); watch(c); call.resolve();
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** mangaJobPause, mangaJobResume, mangaJobRemove { ids }. */
    static void tell(Context c, PluginCall call, String what) {
        try {
            JSONArray ids = call.getData().optJSONArray("ids"); if (ids == null || ids.length() == 0) { call.resolve(); return; }
            // (Without the engine's pack only the files are here: what is to go can still go.)
            if (KtPacks.installed(c, KtPacks.MANGA) == null || !KtManga.here()) { if (what.equals("remove")) removeByHand(c, ids); else if (what.equals("resume")) throw new IllegalStateException("noPack"); call.resolve(); return; }
            ask(KtManga.open(c, null), "/jobs/" + what, new JSONObject().put("ids", ids).toString(), 60_000);
            if (what.equals("resume")) front(c); watch(c); call.resolve();
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    /** mangaJobList: from the engine when it runs or has something to do, else from the files; nothing is started to look. */
    static void list(Context c, PluginCall call) {
        try {
            Bundle at = KtManga.door(); if (at == null && unfinished(c)) try { at = KtManga.open(c, null); } catch (Exception e) { at = null; }
            JSONObject r = null; if (at != null) try { r = ask(at, "/jobs/list", "{}", 60_000); } catch (java.io.IOException e) { r = null; }
            if (r == null) r = new JSONObject().put("jobs", files(c)); watch(c); call.resolve(JSObject.fromJSONObject(r));
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    private static JSONObject file(File f) { try { return new JSONObject(text(new java.io.FileInputStream(f))); } catch (Exception e) { return null; } }
    private static JSONArray files(Context c) throws Exception {
        java.util.LinkedHashMap<String, JSONObject> all = new java.util.LinkedHashMap<>(); File d = dir(c); JSONArray order = new JSONArray(); try { order = new JSONArray(text(new java.io.FileInputStream(new File(d, "order.json")))); } catch (Exception ignored) {}
        for (int i = 0; i < order.length(); i++) all.put(order.optString(i), null);
        File[] fs = d.listFiles(); if (fs != null) for (File f : fs) if (f.getName().matches("[0-9a-f]{20}\\.json")) { JSONObject j = file(f); if (j != null) { if (j.optString("stage").equals("downloading")) j.put("stage", "waiting"); all.put(f.getName().substring(0, 20), j); } }
        JSONArray out = new JSONArray(); for (JSONObject j : all.values()) if (j != null) out.put(j); return out;
    }
    private static void removeByHand(Context c, JSONArray ids) {
        java.util.Set<String> gone = new java.util.HashSet<>(); for (int i = 0; i < ids.length(); i++) gone.add(ids.optString(i)); File[] fs = dir(c).listFiles(); if (fs == null) return;
        for (File f : fs) { if (!f.getName().matches("[0-9a-f]{20}\\.json")) continue; JSONObject j = file(f); if (j == null || !gone.contains(j.optString("id"))) continue;
            String at = j.optString("file"); if (at.endsWith(".cbz")) { File b = new File(at); /* (Not another file put under that name since.) */ if (b.length() == j.optLong("bytes", -1) && b.delete() && b.getParentFile() != null) { String[] left = b.getParentFile().list(); if (left != null && left.length == 0) b.getParentFile().delete(); } }
            KtPacks.removeTree(new File(dir(c), "pages/" + f.getName().substring(0, 20))); f.delete(); }
        KtPlugin.mangaJobs(new JSONObject(java.util.Collections.singletonMap("gone", ids)));
    }

    /** Its service in front, for as long as there is something to download. (Android may refuse it while the app is not seen: then it goes on for as long as the app lives.) */
    private static void front(Context c) { if (unfinished(c)) try { androidx.core.content.ContextCompat.startForegroundService(c, new Intent(c, KtMangaService.class).setAction(KtMangaService.JOBS)); } catch (RuntimeException e) { android.util.Log.w("manga", "downloads without a service in front", e); } }

    /** The engine has just been started: it takes up what it had, as soon as somebody asks for it. */
    static void engineHere(Context c) { if (unfinished(c)) worker.execute(() -> { Bundle at = KtManga.door(); if (at != null) try { ask(at, "/jobs/watch", "{\"since\":-1}", 30_000); front(c); watch(c); } catch (Exception ignored) { /* the next question tells */ } }); }
    /** It has ended by itself in the middle of something: started again a little later, unless that happens over and over (KtManga.open). */
    static void engineGone(Context c) { if (unfinished(c)) later(c, 20_000); }
    /** The app was opened: what was left goes on, once the app itself is ready. */
    static void appHere(Context c) { if (KtManga.here() && unfinished(c)) later(c, 10_000); }
    private static final java.util.concurrent.ScheduledExecutorService worker = java.util.concurrent.Executors.newScheduledThreadPool(1, r -> { Thread t = new Thread(r, "manga jobs"); t.setDaemon(true); return t; });
    private static void later(Context c, long ms) { final Context app = c.getApplicationContext(); worker.schedule(() -> { if (unfinished(app) && KtManga.door() == null) try { KtManga.open(app, null); } catch (Exception e) { android.util.Log.w("manga", "downloads not taken up: " + e.getMessage()); } }, ms, java.util.concurrent.TimeUnit.MILLISECONDS); }

    /** What changes, told to the page while it is seen (event «mangaJob»): asked for with a long answer, at most four times a second. */
    private static volatile Thread watcher; private static volatile long since = -1; private static volatile String of = "";
    static synchronized void watch(Context c) {
        final Bundle at = KtManga.door(); if (at == null || !KtPlugin.pageSeen() || watcher != null) return;
        // (Another engine counts anew, and what it did before we listened is told as well.)
        if (!of.equals(at.getString("key"))) { of = at.getString("key"); since = 0; }
        Thread t = new Thread(() -> { try {
            while (KtPlugin.pageSeen()) { Bundle now = KtManga.door(); if (now == null || !of.equals(now.getString("key"))) break; JSONObject r = ask(now, "/jobs/watch", "{\"since\":" + since + "}", 60_000); since = r.optLong("seq", since); if (r.optJSONArray("jobs") != null && r.optJSONArray("jobs").length() > 0 || r.has("gone")) { r.remove("seq"); KtPlugin.mangaJobs(r); } }
        } catch (Exception ignored) { /* the engine is gone: whoever starts it again listens again */ } finally { watcher = null; } }, "manga jobs watched"); t.setDaemon(true); watcher = t; t.start();
    }

    /* ========== in the engine's process: the notification ========== */
    private static final String[] LANGS = { "en", "ar", "ja", "ko", "zh" };
    private static final String[][] WORDS = {
        { "Downloading chapters", "جارٍ تنزيل الفصول", "チャプターをダウンロード中", "챕터 다운로드 중", "正在下载章节" },
        { "Remaining: %d", "المتبقي: %d", "残り: %d", "남음: %d", "剩余：%d" },
        { "Waiting for Wi-Fi", "بانتظار شبكة Wi-Fi", "Wi-Fi接続を待っています", "Wi-Fi 연결 대기 중", "等待 Wi-Fi 连接" },
        { "Waiting for a connection", "بانتظار الاتصال", "接続を待っています", "연결 대기 중", "等待网络连接" },
        { "The site asked for a pause", "طلب الموقع التوقف مؤقتًا", "サイトから一時停止を求められています", "사이트에서 잠시 멈춤을 요청했습니다", "网站要求暂停片刻" },
        { "Not enough free space", "لا توجد مساحة كافية", "空き容量が足りません", "저장 공간이 부족합니다", "存储空间不足" },
        { "Chapters downloaded: %d", "الفصول المنزّلة: %d", "ダウンロードしたチャプター: %d", "다운로드한 챕터: %d", "已下载章节：%d" },
        { "Chapters that failed: %d", "الفصول التي تعذّر تنزيلها: %d", "失敗したチャプター: %d", "실패한 챕터: %d", "下载失败的章节：%d" },
    };
    private static String word(Context c, int i, Object... with) { @SuppressWarnings("deprecation") String l = c.getResources().getConfiguration().locale.getLanguage(); int k = 0; for (int n = 0; n < LANGS.length; n++) if (LANGS[n].equals(l)) k = n; return String.format(java.util.Locale.ROOT, WORDS[i][k], with); }

    /** `b`: the queue's word (engine-android, Phone.kt), or null when it has not said one yet. */
    static Notification note(Context c, Bundle b) {
        String title = b == null ? null : b.getString("title"), waits = b == null ? null : b.getString("waits"); String line = "";
        if (b != null && b.getInt("active") > 0) { line = word(c, 1, b.getInt("active")); long v = b.getLong("speed"); if (v > 0) line += "  ·  \u2068" + android.text.format.Formatter.formatShortFileSize(c, v) + "/s\u2069"; }
        String head = "wifi".equals(waits) ? word(c, 2) : "net".equals(waits) ? word(c, 3) : "limit".equals(waits) ? word(c, 4) : "space".equals(waits) ? word(c, 5) : title != null && !title.isEmpty() ? title : word(c, 0);
        return new NotificationCompat.Builder(c, KtService.CH_RUN).setSmallIcon(waits != null ? android.R.drawable.stat_sys_download_done : android.R.drawable.stat_sys_download).setContentTitle(head).setContentText(line).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setProgress(0, 0, waits == null).setContentIntent(KtService.openApp(c)).build();
    }
    private static String shown = "";
    static void tell(Context c, Bundle b) {
        // (The same words again are not shown again: the phone counts how often an app does that.)
        String s = b.getInt("active") + "|" + b.getString("waits") + "|" + b.getString("title") + "|" + b.getLong("speed") / 100_000; if (s.equals(shown)) return; shown = s;
        try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(KtMangaService.NOTE, note(c, b)); } catch (RuntimeException ignored) {}
    }
    /** Since when the queue has been going, to tell the sites that ask for the reader now from those that did before. */
    private static volatile long begun = 0;
    static void goes() { if (begun == 0) begun = System.currentTimeMillis(); }
    /** Nothing goes on any more: how it went, once. Said by the app's own process, as everything else is (KtNotify): there
     *  is known whether the app is in front, and what of all this the reader wants to hear. */
    static void ended(Context c, Bundle b) {
        shown = ""; int ready = b.getInt("ready"), failed = b.getInt("failed"); final long from = begun; begun = 0; if (ready + failed == 0) return; int site = 0;
        // (One that waits for its site counts as failed there.)
        if (failed > 0) { File[] fs = dir(c).listFiles(); if (fs != null) for (File f : fs) if (f.getName().matches("[0-9a-f]{20}\\.json") && f.lastModified() >= from - 2000) { JSONObject j = file(f); if (j != null && "needs-page".equals(j.optString("error")) && !"user".equals(j.optString("pause"))) site++; } }
        site = Math.min(site, failed); c.sendBroadcast(new Intent(c, KtNotify.Press.class).setAction(KtNotify.CHAPTERS).putExtra("ready", ready).putExtra("failed", failed - site).putExtra("site", site));
    }
    /** «Chapters downloaded: 5», in the phone's language, for as long as the page has not said it in its own. */
    static String said(Context c, boolean ok, int n) { return word(c, ok ? 6 : 7, n); }
}
