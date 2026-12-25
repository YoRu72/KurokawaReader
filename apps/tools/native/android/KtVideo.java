package app.kurokawa.tools;

import android.content.Context;
import android.util.Log;

import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** yt-dlp on the phone (youtubedl-android: Python and yt-dlp inside the app, ffmpeg beside): what a page offers,
 *  and a download run with its progress read from yt-dlp's own lines. */
final class KtVideo {
    private static final String TAG = "KtVideo";
    private static volatile boolean inited = false;
    static final Pattern LINE = Pattern.compile("\\[download\\]\\s+([\\d.]+)% of\\s+~?\\s*([\\d.]+)(K|M|G)iB(?: at\\s+([\\d.]+)(K|M|G)iB/s)?");
    static final Pattern DEST = Pattern.compile("\\[(?:download|Merger|ExtractAudio)\\] (?:Destination: |Merging formats into \")(.+?)\"?$");

    static synchronized void init(Context ctx) throws Exception {
        if (inited) return;
        // (Python and ffmpeg are packs downloaded with the Video add-on; without Python nothing runs.)
        if (KtPacks.installed(ctx, "python") == null) throw new IllegalStateException("pack:python");
        YoutubeDL.getInstance().init(ctx);
        ensureYtdlp(ctx);
        if (KtPacks.installed(ctx, "ffmpeg") != null) { try { com.yausername.ffmpeg.FFmpeg.getInstance().init(ctx); } catch (Throwable e) { Log.w(TAG, "ffmpeg module: " + e); } }
        inited = true;
    }
    /** After a pack comes or goes: initialised again on next use. */
    static synchronized void reset() { inited = false; }

    /* ---------- the yt-dlp file: here, recent enough, and never swapped under a run (KtYtdlp) ---------- */
    static KtYtdlp.Open net = u -> KrDoh.open(u);
    private static File home(Context ctx) { return new File(ctx.getNoBackupFilesDir(), "youtubedl-android"); }
    private static File bin(Context ctx) { return new File(home(ctx), "yt-dlp/yt-dlp"); }
    /** One fetched while a run was under way: put in place before the next run that finds none. */
    private static File next(Context ctx) { return new File(home(ctx), "yt-dlp.next"); }
    private static File stamp(Context ctx) { return new File(home(ctx), "yt-dlp.checked"); }
    /** Held (read) by every run: Python opens the file again and again as it imports, so it may not change meanwhile. */
    private static final java.util.concurrent.locks.ReentrantReadWriteLock use = new java.util.concurrent.locks.ReentrantReadWriteLock();
    /** The versions here and which of them runs (KtYtdlpKeep): the one in use at bin(), the others beside it by their names. */
    private static File keepDir(Context ctx) { return new File(home(ctx), "yt-dlp.keep"); }
    private static File keepFile(Context ctx) { return new File(home(ctx), "yt-dlp.state"); }
    private static KtYtdlpKeep keep; private static String keepOf = "";
    private static final Object KEEP = new Object();
    /** «auto», «stable» or «nightly» (Settings → Video, kept by the engine's configure). */
    static volatile String channel = "auto";
    private static KtYtdlpKeep keep(Context ctx) { synchronized (KEEP) {
        String at = keepFile(ctx).getPath(); if (keep == null || !keepOf.equals(at)) { keep = KtYtdlpKeep.read(keepFile(ctx)); keepOf = at; }
        // (The first time: the one here did its work until today.)
        if (keep.current.isEmpty()) { String have = KtYtdlp.versionOf(bin(ctx)); if (have != null && !keep.bad.contains(have)) { keep.current = have; if (keep.good.isEmpty()) keep.good = have; } }
        return keep; } }
    private static List<String> here(Context ctx) { List<String> l = new ArrayList<>(); String[] ns = keepDir(ctx).list(); if (ns != null) for (String n : ns) if (KtYtdlpKeep.isVersion(n)) l.add(n); String h = KtYtdlp.versionOf(bin(ctx)); if (h != null && !l.contains(h)) l.add(h); return l; }
    /** yt-dlp in place: the APK carries only a placeholder of it (see overlay.mjs), which youtubedl-android unpacks the
     *  first time; the real one is the Python pack's when that is newer than the one here (an app updated from an older
     *  version kept one that no longer runs), else — none, or one too old for youtubedl-android's own flags — the newest. */
    private static void ensureYtdlp(Context ctx) throws Exception {
        File y = bin(ctx); String have = KtYtdlp.versionOf(y); File fromPack = new File(KtPacks.dir(ctx, "python"), "yt-dlp"); String pack = KtYtdlp.versionOf(fromPack); KtYtdlpKeep k = keep(ctx);
        // (None in place — the app ended while one was being put there —: the one in use, or the last good one, from beside it.)
        if (have == null) for (String v : new String[] { k.current, k.good }) { File f = new File(keepDir(ctx), v); if (!v.isEmpty() && KtYtdlp.versionOf(f) != null) { KtYtdlp.copy(f, y); have = KtYtdlp.versionOf(y); break; } }
        if (pack != null && !k.bad.contains(pack)) {
            if (have == null) { KtYtdlp.copy(fromPack, y); synchronized (KEEP) { k.placed(pack); k.write(keepFile(ctx)); } }
            else if (KtYtdlp.older(have, pack) && !next(ctx).isFile()) KtYtdlp.copy(fromPack, next(ctx));   // (tried first, the one here kept)
        }
        swapIn(ctx); have = KtYtdlp.versionOf(y);
        if (have != null && !KtYtdlp.older(have, KtYtdlp.OLDEST)) return;
        fetch(ctx, false); if (KtYtdlp.versionOf(y) == null) throw new IllegalStateException("pack:python");
    }
    /** The yt-dlp file brought to what the state says, when no run holds it: one fetched meanwhile — started once first, and
     *  taken away again when it does not —, or the one gone back to. */
    private static void swapIn(Context ctx) {
        KtYtdlpKeep k = keep(ctx); File n = next(ctx), aside = new File(keepDir(ctx), k.current); boolean fresh = n.isFile();
        if (!fresh && (k.current.isEmpty() || k.current.equals(KtYtdlp.versionOf(bin(ctx))) || !aside.isFile())) return;
        if (!use.writeLock().tryLock()) return;
        try {
            String have = KtYtdlp.versionOf(bin(ctx)), v = KtYtdlp.versionOf(fresh ? n : aside);
            if (fresh && (v == null || k.bad.contains(v) || v.equals(have) || have != null && !KtYtdlp.older(have, v) && !("stable".equals(channel) && KtYtdlpKeep.isNightly(have)))) { n.delete(); return; }
            if (v == null) { aside.delete(); return; }
            place(ctx, fresh ? n : aside, v, have, fresh);
        } finally { use.writeLock().unlock(); }
    }
    /** `from` put in the place of `have`, which is kept beside it; `test`: asked its version, and `have` back when it does not answer. */
    private static void place(Context ctx, File from, String v, String have, boolean test) {
        File y = bin(ctx), old = have == null ? null : new File(keepDir(ctx), have); KtYtdlpKeep k = keep(ctx);
        y.getParentFile().mkdirs(); keepDir(ctx).mkdirs();
        if (old != null && !y.renameTo(old)) { Log.w(TAG, "yt-dlp " + have + " could not be put aside"); return; }
        if (!from.renameTo(y)) { Log.w(TAG, "yt-dlp " + v + " could not be put in place"); if (old != null) old.renameTo(y); return; }
        if (test && !starts()) {
            // (The one before must start, else it is the phone — no room, no memory — and not the new one.)
            y.delete(); boolean back = old != null && old.renameTo(y), fault = back && starts();
            synchronized (KEEP) { if (fault) k.broken(v); k.write(keepFile(ctx)); }
            Log.w(TAG, "yt-dlp " + v + " does not start" + (fault ? "" : ", nor does the one before")); return;
        }
        synchronized (KEEP) { if (!v.equals(k.current)) k.placed(v); k.write(keepFile(ctx)); for (String x : k.sweep(here(ctx))) new File(keepDir(ctx), x).delete(); }
    }
    static long START_TIMEOUT_MS = 45_000;
    /** Whether the yt-dlp in place answers `--version` (asked twice: a phone short of memory ends a process too). */
    private static boolean starts() {
        for (int i = 0; i < 2; i++) {
            final String pid = "start-" + infoSeq.incrementAndGet(); java.util.concurrent.Future<YoutubeDLResponse> f = infoRun.submit(() -> { YoutubeDLRequest r = requestWithoutUrl(); if (r == null) r = new YoutubeDLRequest("https://localhost/"); r.addOption("--version"); return YoutubeDL.getInstance().execute(r, pid, null); });
            try { YoutubeDLResponse a = f.get(START_TIMEOUT_MS, java.util.concurrent.TimeUnit.MILLISECONDS); if (a.getExitCode() == 0 && a.getOut() != null && !a.getOut().trim().isEmpty()) return true; }
            catch (Exception e) { try { YoutubeDL.getInstance().destroyProcessById(pid); } catch (Throwable ignored) {} f.cancel(true); Log.w(TAG, "yt-dlp --version: " + e); if (e instanceof InterruptedException) { Thread.currentThread().interrupt(); return false; } }
        }
        return false;
    }
    /** The release to run looked for now → the version that runs next. Throws when it could not be looked for, or did not start. */
    private static String fetch(Context ctx, boolean changed) throws java.io.IOException {
        File st = stamp(ctx); KtYtdlpKeep k = keep(ctx);
        try {
            String v = KtYtdlp.fetchNewer(bin(ctx), next(ctx), net, k, channel, changed); touch(st, System.currentTimeMillis()); swapIn(ctx);
            // (Looked at once no other download is just putting it in place.)
            String have; boolean waits; use.readLock().lock(); try { have = KtYtdlp.versionOf(bin(ctx)); waits = next(ctx).isFile(); } finally { use.readLock().unlock(); }
            if (v != null && !v.equals(have) && !waits) throw new java.io.IOException(!k.bad.contains(v) ? "kt-video:nostart:yt-dlp" : have == null ? "kt-video:broken:yt-dlp" : "kt-video:rolledback:yt-dlp:" + have);
            return v != null ? v : have;   // (still waiting beside the old one while a run holds that: put in place before the next)
        } catch (java.io.IOException e) { if (!String.valueOf(e.getMessage()).startsWith("kt-video:")) touch(st, System.currentTimeMillis() - CHECK_MS + 3600_000L); throw e; }   // (looked for again in an hour, not before every look)
    }
    private static void touch(File f, long at) { try { f.getParentFile().mkdirs(); f.createNewFile(); f.setLastModified(at); } catch (java.io.IOException ignored) {} }
    static final long CHECK_MS = 24 * 3600_000L;
    private static final java.util.concurrent.atomic.AtomicBoolean checking = new java.util.concurrent.atomic.AtomicBoolean();
    /** Before a run, once a day: is there a newer yt-dlp? One over a month old is replaced first — the video sites change
     *  every few weeks and the old one then fails —, waited for at most FRESH_WAIT_MS; a younger one while it works.
     *  Never a failure of the run itself. */
    static long FRESH_WAIT_MS = 15_000;
    static void fresh(Context ctx) {
        File st = stamp(ctx); long now = System.currentTimeMillis(); if (st.isFile() && now - st.lastModified() < CHECK_MS && st.lastModified() <= now) return;
        String have = KtYtdlp.versionOf(bin(ctx)); if (!checking.compareAndSet(false, true)) return;
        Runnable look = () -> { try { fetch(ctx, false); } catch (Throwable e) { Log.w(TAG, "yt-dlp not checked: " + e); } finally { checking.set(false); } };
        Thread t = new Thread(look, "kt-ytdlp-check"); t.setDaemon(true); t.start();
        if (have == null || KtYtdlp.ageDays(have, now) > 30) try { t.join(FRESH_WAIT_MS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
    /** «Update yt-dlp»: the version that runs from now on; throws with the reason when the release could not be read. */
    static String update(Context ctx) throws Exception { return update(ctx, false); }
    /** `changed`: a page or a download failed the way it does when the site has changed — a nightly is taken when stable has nothing newer. */
    static String update(Context ctx, boolean changed) throws Exception { init(ctx); return fetch(ctx, changed); }
    /** «Go back»: the version before the one in use, which is marked bad so that no update brings it again → the version that runs. */
    static String goBack(Context ctx) throws Exception {
        init(ctx); KtYtdlpKeep k = keep(ctx); String to; synchronized (KEEP) { to = k.goBack(here(ctx)); if (to != null) k.write(keepFile(ctx)); }
        if (to == null) throw new Exception("nothing to roll back to"); swapIn(ctx); return to;   // (a download under way keeps the old one until it ends)
    }
    /** What Settings shows: { version, date, nightly, channel, checked, back (the version «Go back» goes to), bad }. */
    static JSONObject status(Context ctx) throws org.json.JSONException {
        String v = version(ctx); JSONObject o = new JSONObject(); o.put("version", v == null ? JSONObject.NULL : v); o.put("ready", v != null); if (v == null) return o;
        KtYtdlpKeep k = keep(ctx); String d = KtYtdlpKeep.dateOf(v), back = k.backTo(here(ctx)); if (d != null) o.put("date", d); o.put("nightly", KtYtdlpKeep.isNightly(v)); o.put("channel", channel);
        if (stamp(ctx).isFile()) o.put("checked", stamp(ctx).lastModified()); if (back != null) o.put("back", back); o.put("bad", new org.json.JSONArray(k.bad)); return o;
    }
    static String version(Context ctx) { try { init(ctx); return KtYtdlp.versionOf(bin(ctx)); } catch (Throwable e) { return null; } }
    /** The yt-dlp each download last ran with: of several that fail together the first brings the newer one, and the others
     *  — their failure was the old one's — must see that it changed too. */
    private static final java.util.Map<String, String> ranWith = new java.util.concurrent.ConcurrentHashMap<>();
    /** How long a failed download waits for the others to let go of the old yt-dlp (it is never swapped under a run). */
    static long SWAP_WAIT_MS = 60_000;
    /** The newer yt-dlp in place of `was`, waited for a while; false when others still hold the old one. */
    private static boolean swapped(Context ctx, String was, String id) {
        long until = System.currentTimeMillis() + SWAP_WAIT_MS;
        for (;;) { swapIn(ctx); String now = KtYtdlp.versionOf(bin(ctx)); if (now != null && !now.equals(was)) return true; if (stopped.contains(id) || System.currentTimeMillis() > until) return false; try { Thread.sleep(300); } catch (InterruptedException e) { return false; } }
    }
    private static YoutubeDLResponse execute(Context ctx, YoutubeDLRequest r, String pid, kotlin.jvm.functions.Function3<? super Float, ? super Long, ? super String, kotlin.Unit> cb) throws Exception {
        swapIn(ctx); use.readLock().lock();
        if (pid != null && !pid.startsWith("info-")) { String v = KtYtdlp.versionOf(bin(ctx)); if (v != null) ranWith.put(pid, v); }
        // (QuickJS — libqjs.so beside the app's other native libraries — is named by youtubedl-android itself on every run.)
        try { return YoutubeDL.getInstance().execute(r, pid, cb); } finally { use.readLock().unlock(); }
    }
    /** How long a look may take before it is given up (the desktop's 90 s, less on a phone: its Python starts slower but the answer is the same). */
    static long INFO_TIMEOUT_MS = 75_000;
    /** A page read moments ago is reused by the download (its signed addresses expire): this long. */
    static final long INFO_FRESH_MS = 5 * 60 * 1000;
    private static final java.util.concurrent.atomic.AtomicLong infoSeq = new java.util.concurrent.atomic.AtomicLong();
    private static final java.util.concurrent.ExecutorService infoRun = java.util.concurrent.Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "kt-video-info"); t.setDaemon(true); return t; });
    /** The look under way, by the page's token: cancelled when the sheet moves on. */
    static final java.util.Map<String, String> infoProcs = new java.util.concurrent.ConcurrentHashMap<>();
    static File infoDir(Context ctx) { return new File(ctx.getCacheDir(), "video-info"); }
    /** FNV-1a 64 of what was asked: the name a read page is kept under (16 hex digits; kt-core info_id). */
    static String infoId(String url, boolean playlist, String jar) { long h = 0xcbf29ce484222325L; for (byte b : ((playlist ? "p" : "v") + "|" + (jar == null ? "" : jar) + "|" + url).getBytes(java.nio.charset.StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x100000001b3L; } return String.format("%016x", h); }
    /** A read page by the id this side gave it, when still fresh; null otherwise (never a path from the page). */
    static File freshInfo(Context ctx, String id) { if (id == null || !id.matches("[0-9a-f]{16}")) return null; File f = new File(infoDir(ctx), id + ".json"); return f.isFile() && System.currentTimeMillis() - f.lastModified() < INFO_FRESH_MS ? f : null; }

    /** `-J` for a page: the raw JSON yt-dlp prints (the app shapes it). */
    static String info(Context ctx, String url, boolean playlist) throws Exception { return info(ctx, url, playlist, "", null); }
    static String info(Context ctx, String url, boolean playlist, String cookieJar) throws Exception { return info(ctx, url, playlist, cookieJar, null); }
    /** As above, given up after INFO_TIMEOUT_MS (yt-dlp's process ended), or when `token` is cancelled. */
    static String info(Context ctx, String url, boolean playlist, String cookieJar, String token) throws Exception { return info(ctx, url, playlist, cookieJar, token, null); }
    /** As above; `items`: only so much of a list («1:100»). */
    static String info(Context ctx, String url, boolean playlist, String cookieJar, String token, String items) throws Exception { return info(ctx, url, playlist, cookieJar, token, items, false); }
    /** As above; `upcoming`: a page that said it has not begun, asked for when it does (a page without a video is an answer then; not kept). */
    static String info(Context ctx, String url, boolean playlist, String cookieJar, String token, String items, boolean upcoming) throws Exception {
        if (url.startsWith("-")) throw new Exception("ERROR: not a link"); init(ctx); fresh(ctx);
        // (A page that does not answer let go of after 15 s a try; a known extractor error tried once more, not three times — as on the desktop.)
        YoutubeDLRequest r = new YoutubeDLRequest(url); r.addOption("-J"); r.addOption("--no-warnings"); r.addOption("--socket-timeout", "15"); r.addOption("--extractor-retries", "1"); 
        // (A list always only flat — a channel's page asked for as a video read every one of its videos, for minutes —; one video never walks its list.)
        r.addOption("--flat-playlist"); if (!playlist) r.addOption("--no-playlist"); if (upcoming) r.addOption("--ignore-no-formats-error"); if (KtVideoFiles.itemsOk(items)) r.addOption("--playlist-items", items);
        if (cookieJar != null && !cookieJar.isEmpty()) { try { r.addOption("--cookies", KtCookies.disposable(ctx, cookieJar).getAbsolutePath()); } catch (Exception e) { Log.w(TAG, "cookie jar: " + e); } }
        final String pid = "info-" + infoSeq.incrementAndGet(); if (token != null && !token.isEmpty()) infoProcs.put(token, pid);
        java.util.concurrent.Future<YoutubeDLResponse> f = infoRun.submit(() -> execute(ctx, r, pid, null));
        YoutubeDLResponse res;
        try { res = f.get(INFO_TIMEOUT_MS, java.util.concurrent.TimeUnit.MILLISECONDS); }
        catch (java.util.concurrent.TimeoutException e) { try { YoutubeDL.getInstance().destroyProcessById(pid); } catch (Throwable ignored) {} f.cancel(true); throw new Exception("ERROR: timed out"); }
        catch (java.util.concurrent.ExecutionException e) { Throwable c = e.getCause() != null ? e.getCause() : e; throw c instanceof Exception ? (Exception) c : new Exception(c); }
        finally { if (token != null) infoProcs.remove(token); }
        String out = res.getOut();
        // (One video's answer kept a few minutes, for the download that follows.)
        if (!playlist && !upcoming && out != null && out.length() < (48 << 20) && !isList(out)) { try { File d = infoDir(ctx); d.mkdirs(); File[] old = d.listFiles(); if (old != null) for (File o : old) if (System.currentTimeMillis() - o.lastModified() > INFO_FRESH_MS * 2) o.delete(); java.nio.file.Files.write(new File(d, infoId(url, false, cookieJar) + ".json").toPath(), out.getBytes(java.nio.charset.StandardCharsets.UTF_8)); } catch (Exception e) { Log.w(TAG, "info kept: " + e); } }
        return out;
    }
    /** Whether an answer is a list's (in a text of the page a quotation mark is written «\\"»: these words are never one's). */
    static boolean isList(String json) { return json.contains("\"_type\": \"playlist\"") || json.contains("\"_type\":\"playlist\""); }
    /** The look under the page's token stopped (the sheet moved on, or the person asked to try again). */
    static boolean cancelInfo(String token) { String pid = token == null ? null : infoProcs.remove(token); if (pid == null) return false; try { return YoutubeDL.getInstance().destroyProcessById(pid); } catch (Throwable e) { return false; } }
    interface Progress { void on(long done, long total, long speed, String file, String detail); }
    /** What is known live of a running download — phase (info/video/audio/merge/finish), fragment i/n, the stream's
     *  resolution, codecs, container and approximate size — read by the engine on each progress call. */
    static final java.util.Map<String, JSONObject> live = new java.util.concurrent.ConcurrentHashMap<>();
    static final Pattern FRAG = Pattern.compile("\\(frag (\\d+)/(\\d+)\\)");
    /** The audio format a download converts to (for the phase's words), by download id. */
    static final java.util.Map<String, String> audioFmt = new java.util.concurrent.ConcurrentHashMap<>();
    /** The flags the page's argument builder (src/downloads/videoArgs.ts) writes, and those that take no value: a list with any other is refused. */
    private static final java.util.Set<String> ALLOWED = new java.util.HashSet<>(java.util.Arrays.asList("-f", "-S", "--merge-output-format", "--remux-video", "-x", "--audio-format", "--audio-quality", "--embed-thumbnail", "--convert-thumbnails", "--embed-metadata", "--parse-metadata", "--embed-chapters", "--split-chapters", "--write-subs", "--write-auto-subs", "--sub-langs", "--embed-subs", "--convert-subs", "--sub-format", "-k", "--write-thumbnail", "--write-info-json", "--no-clean-info-json", "--write-comments", "--sponsorblock-remove", "--sponsorblock-mark", "--download-sections", "--add-header", "--no-playlist", "--yes-playlist", "--playlist-items", "-o", "-N", "--http-chunk-size", "--retries", "--fragment-retries", "--throttled-rate", "--buffer-size", "--ignore-errors", "--force-keyframes-at-cuts", "--sleep-subtitles", "--live-from-start"));
    private static final java.util.Set<String> ALONE = new java.util.HashSet<>(java.util.Arrays.asList("-x", "-k", "--embed-thumbnail", "--embed-metadata", "--embed-chapters", "--split-chapters", "--write-subs", "--write-auto-subs", "--embed-subs", "--write-thumbnail", "--write-info-json", "--no-clean-info-json", "--write-comments", "--no-playlist", "--yes-playlist", "--ignore-errors", "--force-keyframes-at-cuts", "--live-from-start"));
    /** The page's finished argument list checked: only known flags, values that are not flags, «-o» patterns inside the download folder. Null when it fails. */
    static java.util.List<String> vet(org.json.JSONArray a) {
        if (a == null || a.length() > 200) return null;
        java.util.List<String> out = new java.util.ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            String f = a.optString(i, null); if (f == null || !f.startsWith("-") || !ALLOWED.contains(f)) return null; out.add(f);
            if (ALONE.contains(f)) continue;
            i++; String v = i < a.length() ? a.optString(i, null) : null; if (v == null || v.length() > 4000 || v.startsWith("-") || v.indexOf('\0') >= 0) return null;
            if (f.equals("-o")) { String t = v.replaceFirst("^(chapter|thumbnail|subtitle|infojson|description|pl_thumbnail|pl_infojson|pl_description|default):", ""); if (t.matches("(?s)^[\\\\/~].*|^[A-Za-z]:.*") || t.contains("..") || t.indexOf('$') >= 0) return null; }
            out.add(v);
        }
        return out;
    }
    private static void note(String id, String line, String[] dest, int[] dests) {
        try {
            JSONObject o = live.get(id); if (o == null) { o = new JSONObject(); live.put(id, o); }
            String l = line.trim();
            if (l.startsWith("KT|")) { String[] p = l.split("\\|", -1); if (p.length >= 7) { if (!"NA".equals(p[1])) o.put("res", p[1]); if (!"NA".equals(p[2]) && !"none".equals(p[2])) o.put("vcodec", p[2].replaceAll("\\..*$", "")); if (!"NA".equals(p[3]) && !"none".equals(p[3])) o.put("acodec", p[3].replaceAll("\\..*$", "")); if (!"NA".equals(p[4])) o.put("ext", p[4]); try { o.put("sizeApprox", Long.parseLong(p[5])); } catch (Exception ignored) {} try { o.put("duration", (long) Double.parseDouble(p[6])); } catch (Exception ignored) {} } return; }
            if (l.startsWith("[download] Destination:")) { if (KtVideoFiles.beside(l.substring(23))) return; dests[0]++; String f = l.substring(24).trim(); boolean audio = dests[0] > 1 || f.matches(".*\\.(m4a|opus|webm|mp3|ogg|aac)$") && dest[0] == null; o.put("phase", audio && dests[0] > 1 ? "audio" : "video"); o.remove("frag"); o.remove("frags"); return; }
            if (l.startsWith("[Merger]")) { o.put("phase", "merge"); return; }
            if (l.startsWith("[ExtractAudio]")) { o.put("phase", "convert " + audioFmt.getOrDefault(id, "")); return; }
            if (l.startsWith("[EmbedThumbnail]") || l.startsWith("[Metadata]") || l.startsWith("[EmbedSubtitle]") || l.startsWith("[ThumbnailsConvertor]")) { o.put("phase", "embed"); return; }
            if (l.startsWith("[SponsorBlock]") || l.startsWith("[ModifyChapters]") || l.startsWith("[FixupM3u8]") || l.startsWith("[VideoRemuxer]") || l.startsWith("[VideoConvertor]") || l.startsWith("[EmbedSubtitle]")) { o.put("phase", "finish"); return; }
            if (l.startsWith("[info]") || l.startsWith("[youtube]") || l.startsWith("[generic]") || l.startsWith("[hlsnative]") || l.startsWith("[dashsegments]")) { if (!o.has("phase")) o.put("phase", "info"); }
            Matcher f = FRAG.matcher(l); if (f.find()) { o.put("frag", Integer.parseInt(f.group(1))); o.put("frags", Integer.parseInt(f.group(2))); }
        } catch (Exception ignored) {}
    }
    /** Runs one download; blocks until it ends; `id` lets it be cancelled with cancel(). Throws on failure. */
    /** The exact arguments of the last attempt, by download id (shown as «the command», taken as the start of «edit and try again»). */
    static final java.util.Map<String, java.util.List<String>> lastCommand = new java.util.concurrent.ConcurrentHashMap<>();
    /** A download taken off the list: the words kept for it go with it. */
    static void forget(String id) { lastCommand.remove(id); ranWith.remove(id); audioFmt.remove(id); live.remove(id); }
    /** A failure this run could not mend by itself: what the engine does about it — «wait» for the network, «pause» the
     *  site, «disk» (pause everything), or «stop» (told as it is) — see KtVideoNext. */
    static final class Halt extends Exception { final String step; Halt(String step, Exception e) { super(e.getMessage(), e); this.step = step; } }
    /** The speed one video may take, bytes a second (0: no limit): the videos' own setting, and the limit over all downloads. */
    static volatile long limit = 0, limitAll = 0;
    static long limitNow() { long a = limit, b = limitAll; return a <= 0 ? Math.max(0, b) : b <= 0 ? a : Math.min(a, b); }
    /** What was tried for a download, kept with it: a fault met again after a pause is not begun from nothing. (No YouTube
     *  «player client» is ever forced: which one works changes by the month and yt-dlp's own choice follows it. No
     *  --impersonate either: this Python has no curl_cffi for it.) */
    static KtVideoNext.Tried tried(JSONObject meta) { return KtVideoNext.Tried.of(meta == null ? "" : meta.optString("tried", "")); }
    static void putTried(JSONObject meta, KtVideoNext.Tried t) { if (meta != null) try { String s = t.text(); if (s.isEmpty()) meta.remove("tried"); else meta.put("tried", s); } catch (Exception ignored) {} }
    /** The person asks again: everything may be tried anew. */
    static void forgetTried(JSONObject meta) { if (meta != null) for (String k : new String[] { "tried", "stepArgs", "healed", "wentBack", "noInfo" }) meta.remove(k); }
    static File run(Context ctx, String id, String url, File dir, JSONObject meta0, Progress pr) throws Exception {
        init(ctx); fresh(ctx);
        final JSONObject meta = meta0 == null ? new JSONObject() : meta0; KtVideoNext.Tried t = tried(meta); Exception first = null; boolean trial = false;
        try { for (;;) {
            try {
                File out = runOnce(ctx, id, url, dir, meta, pr);
                String v = ranWith.get(id); synchronized (KEEP) { KtYtdlpKeep k = keep(ctx); if (trial) k.verdict(true); else if (v != null) k.works(v); k.write(keepFile(ctx)); } trial = false;
                if (t.plain) meta.put("extrasMissed", true);
                if (out != null && meta.has("bilingual")) { try { bilingual(out, meta.optString("bilingual")); } catch (Throwable e) { Log.w(TAG, "bilingual", e); } }
                return out;
            } catch (Exception e) {
                if (wrote.get(id) != null) KtVideoLive.endRest(wrote.get(id));
                if (cancelled(id) || liveLeft(dir, wrote.get(id) == null ? null : KtVideoFiles.rel(dir, wrote.get(id)), meta) != null) throw e;   // (a live stream started anew writes over what it had: the engine makes a video of that)
                String err = String.valueOf(e.getMessage()), kind = KtVideoNext.kind(err), ran = ranWith.get(id); if (ran == null) ran = String.valueOf(KtYtdlp.versionOf(bin(ctx)));
                if (first == null) first = e;   // (what is told in the end: the run as asked, not the last thing tried)
                for (boolean again = false; !again; ) {
                    t.saved = meta.optBoolean("infoUsed", false) && !meta.optBoolean("noInfo", false); synchronized (KEEP) { t.canBack = keep(ctx).canBack(); }
                    String step = KtVideoNext.next(kind, t); again = true;
                    switch (step) {
                        // (The page read before could not be used — its addresses expired, or it was refused —, or a fresh one's did: read again.)
                        case "read": meta.put("noInfo", true); t.read = true; break;
                        case "update": {
                            t.update = true; pr.on(0, 0, 0, null, "yt-dlp update"); String after = KtYtdlp.versionOf(bin(ctx));
                            // (Another download brought the newer one while this one still ran with the old: that is the update.)
                            if (after == null || !KtYtdlp.older(ran, after)) try { after = update(ctx, kind.equals("changed")); } catch (Exception up) { after = null; Log.w(TAG, "yt-dlp not updated: " + up); }
                            if (after != null && !after.equals(ran) && swapped(ctx, ran, id)) { meta.put("healed", after); first = null; } else again = false;
                            break;
                        }
                        case "back": {
                            t.back = true; String to; synchronized (KEEP) { KtYtdlpKeep k = keep(ctx); to = kind.equals("engine") ? k.broken(ran) : k.suspect(); k.write(keepFile(ctx)); } trial = !kind.equals("engine");
                            if (to != null && !to.isEmpty() && swapped(ctx, ran, id)) { meta.put("wentBack", to); first = null; } else again = false;
                            break;
                        }
                        case "slower": t.slower = true; steps(meta, step, err); break;
                        case "short": t.shorter = true; steps(meta, step, err); break;
                        case "plain": t.plain = true; steps(meta, step, err); break;
                        default: {
                            // (The extras failed twice, but the video itself is whole: kept.)
                            File there = kind.equals("after") ? whole(dir, id) : null; if (there != null) { meta.put("extrasMissed", true); return there; }
                            boolean plain = step.equals("stop") && !kind.equals("person") && !kind.equals("never"); throw new Halt(step, plain ? first : e);
                        }
                    }
                    if (cancelled(id)) throw e;
                    putTried(meta, t); if (again && !step.equals("update") && !step.equals("back")) pr.on(0, 0, 0, null, "retry: " + step);
                }
            }
        } } finally { if (trial) synchronized (KEEP) { KtYtdlpKeep k = keep(ctx); k.verdict(false); k.write(keepFile(ctx)); } }
    }
    private static void steps(JSONObject meta, String step, String err) throws org.json.JSONException { meta.put("stepArgs", (meta.optString("stepArgs", "") + " " + String.join(" ", KtVideoNext.stepArgs(step, err))).trim()); }
    /** The file each run was writing, by download id: the joined one, once yt-dlp has named it. */
    private static final java.util.Map<String, String> wrote = new java.util.concurrent.ConcurrentHashMap<>();
    private static File whole(File dir, String id) { String w = wrote.get(id); if (w == null || !w.equals(KtVideoFiles.streamBase(w))) return null; File f = new File(w); return f.isFile() && f.length() > 0 && !new File(w + ".part").exists() ? f : null; }
    /** A request with no address of its own (the page read before given with --load-info-json); null when this
     *  youtubedl-android has no such constructor — the download then asks the site again, as before. */
    private static YoutubeDLRequest requestWithoutUrl() { try { return YoutubeDLRequest.class.getConstructor(java.util.List.class).newInstance(new java.util.ArrayList<String>()); } catch (Throwable e) { return null; } }
    /* ---------- a bilingual subtitle: two .srt files beside the video (yt-dlp's «stem.lang.srt») merged, cue by cue ---------- */
    static void bilingual(File out, String pair) throws java.io.IOException {
        String[] ls = pair.split(","); if (ls.length < 2) return;
        String stem = out.getName().replaceAll("\\.[^.]+$", ""); File dir = out.getParentFile();
        File a = subFile(dir, stem, ls[0]), b = subFile(dir, stem, ls[1]); if (a == null || b == null) return;
        java.util.List<String[]> ca = cues(a), cb = cues(b); if (ca.isEmpty() || cb.isEmpty()) return;
        StringBuilder sb = new StringBuilder(); int n = 1;
        for (String[] x : ca) {
            long s1 = ms(x[0]), e1 = ms(x[1]); StringBuilder other = new StringBuilder();
            for (String[] y : cb) { long s2 = ms(y[0]), e2 = ms(y[1]); long ov = Math.min(e1, e2) - Math.max(s1, s2); if (ov > 0 && ov * 2 >= Math.min(e1 - s1, e2 - s2)) { if (other.length() > 0) other.append(' '); other.append(y[2].replace('\n', ' ')); } }
            sb.append(n++).append('\n').append(x[0]).append(" --> ").append(x[1]).append('\n').append(x[2]); if (other.length() > 0) sb.append('\n').append(other); sb.append("\n\n");
        }
        File merged = new File(dir, stem + "." + ls[0] + "-" + ls[1] + ".srt");
        try (java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(merged), java.nio.charset.StandardCharsets.UTF_8)) { w.write(sb.toString()); }
    }
    private static File subFile(File dir, String stem, String lang) { File[] k = dir.listFiles(); if (k == null) return null; for (File f : k) { String n = f.getName(); if (n.startsWith(stem + ".") && n.endsWith(".srt") && (n.equals(stem + "." + lang + ".srt") || n.matches(java.util.regex.Pattern.quote(stem + "." + lang) + "-[A-Za-z]+\\.srt"))) return f; } return null; }
    private static final Pattern TIMES = Pattern.compile("(\\d{1,2}:\\d{2}:\\d{2}[,.]\\d{1,3})\\s*-->\\s*(\\d{1,2}:\\d{2}:\\d{2}[,.]\\d{1,3})");
    static java.util.List<String[]> cues(File f) throws java.io.IOException {
        String text = new String(java.nio.file.Files.readAllBytes(f.toPath()), java.nio.charset.StandardCharsets.UTF_8).replace("\r", ""); java.util.List<String[]> out = new java.util.ArrayList<>();
        for (String block : text.split("\n\n+")) { String[] lines = block.trim().split("\n"); for (int i = 0; i < lines.length; i++) { Matcher m = TIMES.matcher(lines[i]); if (m.find()) { StringBuilder t = new StringBuilder(); for (int j = i + 1; j < lines.length; j++) { if (t.length() > 0) t.append('\n'); t.append(lines[j].replaceAll("<[^>]+>", "")); } if (t.length() > 0) out.add(new String[] { m.group(1), m.group(2), t.toString() }); break; } } }
        return out;
    }
    private static long ms(String t) { String[] p = t.replace('.', ',').split("[:,]"); long h = Long.parseLong(p[0]), m = Long.parseLong(p[1]), s = Long.parseLong(p[2]); String f = p.length > 3 ? p[3] : "0"; while (f.length() < 3) f += "0"; return ((h * 60 + m) * 60 + s) * 1000 + Long.parseLong(f.substring(0, 3)); }
    private static final java.util.Set<String> stopped = java.util.Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<>());
    private static boolean cancelled(String id) { return stopped.remove(id); }
    /** Before a run: a stop asked while none was under way is forgotten (it would end the next at its first fault). */
    /** What a live download (`meta.live`) that did not end by itself left in its folder; null: no such one, or nothing arrived. */
    static KtVideoLive.Kept liveLeft(File dir, String own, JSONObject meta) {
        if (own == null || meta == null || meta.optString("live").isEmpty()) return null; File[] fs = new File(dir, KtVideoFiles.folder(own)).listFiles(); if (fs == null) return null;
        java.util.List<String> names = new java.util.ArrayList<>(); java.util.List<Long> sizes = new java.util.ArrayList<>(); for (File f : fs) if (f.isFile()) { names.add(f.getName()); sizes.add(f.length()); } return KtVideoLive.kept(own, names, sizes);
    }
    /** … made a video that plays: the streams copied into one file, or — ffmpeg missing, or unable — the first as it is. Null when neither worked. */
    static File liveJoin(Context ctx, File dir, String own, KtVideoLive.Kept k, boolean audio) {
        File at = new File(dir, KtVideoFiles.folder(own)); java.util.List<String> in = new java.util.ArrayList<>(); for (String n : k.inputs) in.add(new File(at, n).getAbsolutePath());
        for (String kind : KtVideoLive.kinds(audio)) {
            File out = new File(at, k.stem + "." + kind);
            try { Process p = KtPacks.command(ctx, KtPacks.ffmpegBin(ctx), KtVideoLive.joinArgs(in, audio, kind, out.getAbsolutePath())).redirectErrorStream(true).start(); p.getOutputStream().close(); StringBuilder log = new StringBuilder(); try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(p.getInputStream()))) { for (String l; (l = r.readLine()) != null; ) if (log.length() < 2000) log.append(l).append(' '); }
                if (p.waitFor() == 0 && out.length() > 0) { for (String n : k.inputs) new File(at, n).delete(); for (String n : k.leftovers) new File(at, n).delete(); return out; } Log.w(TAG, "live " + kind + ": " + log);
            } catch (Exception e) { Log.w(TAG, "live " + kind, e); } out.delete();
        }
        File raw = new File(at, k.stem + ".ts"); return new File(at, k.inputs.get(0)).renameTo(raw) ? raw : null;
    }
    static boolean begin(String id) { stopped.remove(id); return true; }
    private static File runOnce(Context ctx, String id, String url, File dir, JSONObject meta, Progress pr) throws Exception {
        boolean audioOnly = meta != null && meta.optBoolean("audioOnly", false); String format = meta != null ? meta.optString("format", "") : ""; String container = meta != null ? meta.optString("container", "") : "";
        int idx = meta != null ? meta.optInt("playlistIndex", 0) : 0;
        // (The page read moments ago for the chooser, when still fresh: the site is not asked again.)
        File infoFile = meta != null && !meta.optBoolean("noInfo", false) ? freshInfo(ctx, meta.optString("infoId", null)) : null;
        YoutubeDLRequest r = infoFile != null ? requestWithoutUrl() : null;
        if (r != null) { r.addOption("--load-info-json", infoFile.getAbsolutePath()); try { meta.put("infoUsed", true); } catch (Exception ignored) {} }
        else { r = new YoutubeDLRequest(url); if (meta != null) { try { meta.remove("infoUsed"); } catch (Exception ignored) {} } }
        r.addOption("--no-warnings"); r.addOption("--continue"); r.addOption("--no-mtime"); r.addOption("--newline");
        String outName = meta != null ? KtVideoFiles.cutBytes(meta.optString("outName", "").replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]+", " ").trim(), 200) : "";
        String tpl = meta != null ? meta.optString("template", "") : ""; if (tpl.isEmpty() || tpl.contains("/") || tpl.contains("\\") || tpl.contains("..")) tpl = "%(title).150B [%(id).32B]";
        // (A list the page built is run as it is, vetted, in the download folder (-P); a task from before it runs the older way below.)
        org.json.JSONArray ya = meta != null ? meta.optJSONArray("args") : null; java.util.List<String> vetted = ya != null ? vet(ya) : null;
        if (ya != null && vetted == null) throw new Exception("invalid options");
        if (meta != null && !meta.optString("audioFmt", "").isEmpty()) audioFmt.put(id, meta.optString("audioFmt")); else audioFmt.remove(id);
        if (vetted != null) {
            r.addOption("-P", dir.getAbsolutePath()); vetted = KtVideoFiles.runnable(vetted);
            for (int i = 0; i < vetted.size(); i++) { String a0 = vetted.get(i); if (ALONE.contains(a0) || i + 1 >= vetted.size()) r.addOption(a0); else r.addOption(a0, vetted.get(++i)); }
        } else {
        // (One deliberate flag: a list the page built says --no-playlist or --yes-playlist itself; the older way never walks a list.)
        r.addOption("--no-playlist");
        r.addOption("-o", new File(dir, !outName.isEmpty() ? outName + ".%(ext)s" : (idx > 0 ? String.format("%02d - ", idx) : "") + tpl + ".%(ext)s").getAbsolutePath());
        if (meta != null && meta.optBoolean("chapters", false)) r.addOption("--embed-chapters");
        // Parts: time ranges (several, «1:30-2:00»), or chapters whose names match; the file split by its chapters when asked.
        String section = meta != null ? meta.optString("section", "") : ""; for (String sec : section.split("\\s*[,;]\\s*")) { if (sec.matches("[\\d:.]+-[\\d:.]+")) r.addOption("--download-sections", "*" + sec); }
        String chapterMatch = meta != null ? meta.optString("chapterMatch", "") : ""; if (!chapterMatch.isEmpty()) r.addOption("--download-sections", chapterMatch);
        if (meta != null && meta.optBoolean("splitChapters", false)) { r.addOption("--split-chapters"); r.addOption("-o", "chapter:" + new File(dir, (!outName.isEmpty() ? outName : tpl) + " - %(section_number)02d %(section_title).60B.%(ext)s").getAbsolutePath()); }
        JSONObject hd = meta != null ? meta.optJSONObject("headers") : null;
        if (hd != null) for (java.util.Iterator<String> it = hd.keys(); it.hasNext(); ) { String k = it.next(); String v = hd.optString(k, ""); if (!k.isEmpty() && !v.isEmpty()) r.addOption("--add-header", k + ":" + v); }
        if (audioOnly) { r.addOption("-f", format.isEmpty() ? "bestaudio/best" : format); r.addOption("-x"); if (!container.isEmpty()) r.addOption("--audio-format", container); }
        else { r.addOption("-f", format.isEmpty() ? "bestvideo+bestaudio/best" : format + "/best"); r.addOption("--merge-output-format", container.isEmpty() ? "mp4" : container); }
        if (meta != null && meta.has("subs")) { r.addOption("--ignore-errors"); r.addOption("--write-subs"); r.addOption("--sub-langs", meta.optString("subs")); r.addOption("--embed-subs"); if (meta.has("bilingual")) { r.addOption("--sub-format", "srt/best"); r.addOption("--convert-subs", "srt"); r.addOption("-k"); } }
        if (meta != null && meta.optBoolean("embedThumb", false)) r.addOption("--embed-thumbnail");
        if (meta != null && meta.optBoolean("infoJson", false)) { r.addOption("--write-info-json"); r.addOption("--no-clean-info-json"); }
        if (meta != null && meta.optBoolean("comments", false)) r.addOption("--write-comments");
        if (meta != null && meta.optBoolean("liveChat", false)) { r.addOption("--write-subs"); r.addOption("--sub-langs", (meta.has("subs") ? meta.optString("subs") + "," : "") + "live_chat"); }
        if (meta != null && meta.optBoolean("cover", false)) { r.addOption("--write-thumbnail"); r.addOption("--convert-thumbnails", "jpg"); r.addOption("-o", "thumbnail:" + new File(dir, (!outName.isEmpty() ? outName : tpl) + ".%(ext)s").getAbsolutePath()); }
        if (meta == null || meta.optBoolean("embedMeta", true)) r.addOption("--embed-metadata");
        // SponsorBlock: segments cut out, or only marked as chapters (the player skips them), of the categories chosen.
        String sbMode = meta != null ? meta.optString("sponsorMode", meta.optBoolean("sponsorblock", false) ? "remove" : "off") : "off"; String sbCats = meta != null ? meta.optString("sponsorCats", "sponsor") : "sponsor"; if (sbCats.isEmpty()) sbCats = "sponsor";
        if ("remove".equals(sbMode)) r.addOption("--sponsorblock-remove", sbCats); else if ("mark".equals(sbMode)) { r.addOption("--sponsorblock-mark", sbCats); r.addOption("--embed-chapters"); }
        }
        // (The speed allowed: with it one piece at a time — each piece's connection would take the whole of it.)
        { long lim = limitNow(); if (lim > 0) { r.addOption("--limit-rate", String.valueOf(lim)); r.addOption("-N", "1"); } }
        // What another try adds (KtVideoNext.stepArgs), then the reader's own arguments («edit and try again»: whole words, split on spaces, quotes kept together).
        { String more = meta != null ? meta.optString("stepArgs", "") : ""; if (!more.isEmpty()) { String[] st = more.split(" "); for (int i = 0; i < st.length; i++) { if (st[i].startsWith("-") && i + 1 < st.length && !st[i + 1].startsWith("-")) r.addOption(st[i], st[++i]); else r.addOption(st[i]); } } }
        String extra = meta != null ? meta.optString("extraArgs", "") : "";
        if (!extra.isEmpty()) { java.util.List<String> xs = splitArgs(extra); for (int i = 0; i < xs.size(); i++) { String a = xs.get(i); if (a.startsWith("-") && i + 1 < xs.size() && !xs.get(i + 1).startsWith("-")) { r.addOption(a, xs.get(++i)); } else r.addOption(a); } }
        String jar = meta != null ? meta.optString("cookieJar", "") : ""; if (!jar.isEmpty()) { try { r.addOption("--cookies", KtCookies.disposable(ctx, jar).getAbsolutePath()); } catch (Exception e) { Log.w(TAG, "cookie jar: " + e); } }
        // (What is about to be downloaded, and the finished file's path. --print at an EARLIER stage than «before_dl» makes
        // yt-dlp only simulate — it printed the line, downloaded nothing and ended well: «yt-dlp made no file» for every
        // video on every phone —, and any --print is quiet unless told not to be: the progress lines read below.)
        r.addOption("--no-simulate"); r.addOption("--no-quiet");
        r.addOption("--print", "before_dl:KT|%(resolution)s|%(vcodec)s|%(acodec)s|%(ext)s|%(filesize_approx)s|%(duration)s");
        r.addOption("--print", "after_move:KTFILE|%(filepath)s");
        r.addOption("--print", "after_move:KTSUB|%(requested_subtitles|)l|%(requested_subtitles.:.filepath|)j");
        lastCommand.put(id, r.buildCommand()); live.remove(id); wrote.remove(id);
        final String[] dest = { null }, made = { null }; final long[] last = { 0 }; final int[] dests = { 0 }; final boolean[] side = { false };
        // (What it leaves on the storage, for the day it is deleted: the parts it is split into, a whole list's files; and the subtitles the site refused.)
        final java.util.List<String> parts = strings(meta, "parts"), all = strings(meta, "made");
        YoutubeDLResponse res = execute(ctx, r, id, (progress, eta, line) -> {
            try {
                { String l0 = line.trim(); if (l0.startsWith("KTFILE|")) { made[0] = l0.substring(7); String f = KtVideoFiles.rel(dir, made[0]); if (!all.contains(f)) all.add(f); if (meta != null && all.size() > 1) meta.put("made", new org.json.JSONArray(all)); return kotlin.Unit.INSTANCE; }
                  // (A whole list's last line would speak for its last video alone.)
                  if (l0.startsWith("KTSUB|")) { java.util.List<String> no = KtVideoFiles.subsMissed(l0); if (meta != null) { if (no.isEmpty() || all.size() > 1) meta.remove("subsMissed"); else meta.put("subsMissed", new org.json.JSONArray(no)); } return kotlin.Unit.INSTANCE; }
                  String part = KtVideoFiles.part(l0); if (part != null) { part = KtVideoFiles.rel(dir, part); if (meta != null && !parts.contains(part)) { parts.add(part); meta.put("parts", new org.json.JSONArray(parts)); } return kotlin.Unit.INSTANCE; } }
                // (A subtitle or a live chat is fetched before the video: neither a stream of it nor its name, and its few bytes are not the download's.)
                note(id, line, dest, dests); Matcher d = DEST.matcher(line.trim()); if (d.find()) { side[0] = KtVideoFiles.beside(d.group(1)); if (!side[0]) { dest[0] = d.group(1); wrote.put(id, dest[0]); } }
                if (side[0]) return kotlin.Unit.INSTANCE;
                Matcher m = LINE.matcher(line); long total = 0, speed = 0, done = 0;
                if (m.find()) { total = (long) (Double.parseDouble(m.group(2)) * unit(m.group(3))); done = (long) (total * Double.parseDouble(m.group(1)) / 100.0); if (m.group(4) != null) speed = (long) (Double.parseDouble(m.group(4)) * unit(m.group(5))); }
                long now = System.currentTimeMillis(); if (now - last[0] > 300 || done >= total) { last[0] = now; pr.on(done, total, speed, dest[0] != null ? KtVideoFiles.rel(dir, dest[0]) : null, line.startsWith("[download]") ? null : line.trim()); }
            } catch (Exception ignored) {}
            return kotlin.Unit.INSTANCE;
        });
        if (res.getExitCode() != 0) throw new Exception(lastError(res.getErr()));
        if (made[0] != null && new File(made[0]).isFile()) return new File(made[0]);
        return dest[0] != null ? new File(KtVideoFiles.streamBase(dest[0])) : null;
    }
    /** A list of names in a download's meta. */
    static java.util.List<String> strings(JSONObject meta, String key) { java.util.List<String> out = new java.util.ArrayList<>(); org.json.JSONArray a = meta == null ? null : meta.optJSONArray(key); if (a != null) for (int i = 0; i < a.length(); i++) { String v = a.optString(i, ""); if (!v.isEmpty()) out.add(v); } return out; }
    /** The subtitles a site refused a finished video, asked for once more — they alone, beside `main` (relative to `dir`);
     *  the video is not touched. Returns the languages still missing. */
    static java.util.List<String> subsAgain(Context ctx, String id, String url, File dir, JSONObject meta, String main) throws Exception {
        java.util.List<String> langs = strings(meta, "subsMissed"); if (langs.isEmpty() || main.isEmpty()) return langs;
        // (One language at a time with a breath between them: sites limit subtitles first. One that says «too many» is asked no more; the rest stay to be asked for later.)
        init(ctx); fresh(ctx); stopped.remove(id); String said = ""; int n = 0; String stem = KtVideoFiles.stem(KtVideoFiles.name(main)); File folder = new File(dir, main).getParentFile();
        for (String l : langs) {
            if (n++ > 0) Thread.sleep(SUBS_PAUSE_MS); if (stopped.contains(id)) break;
            said = subsRun(ctx, id, url, dir, meta, java.util.Collections.singletonList(l), main);
            File srt = new File(folder, stem + "." + l + ".srt"); if (srt.exists()) try { String t = KtCaptions.cleanSrt(new String(java.nio.file.Files.readAllBytes(srt.toPath()), java.nio.charset.StandardCharsets.UTF_8)); if (t != null) java.nio.file.Files.write(srt.toPath(), t.getBytes(java.nio.charset.StandardCharsets.UTF_8)); } catch (Exception e) { Log.w(TAG, "captions: " + e); }
            if (said.contains("429") || said.contains("Too Many Requests")) break;
        }
        java.util.List<String> left = KtVideoFiles.subsAbsent(stem, langs, KtVideoFiles.names(dir, KtVideoFiles.folder(main)));
        if (left.isEmpty() && meta.has("bilingual")) { try { bilingual(new File(dir, main), meta.optString("bilingual")); } catch (Throwable e) { Log.w(TAG, "bilingual", e); } }
        return left;
    }
    static long SUBS_PAUSE_MS = 2500;
    /** One run for `langs`, with the list the page wrote for them (`meta.subsArgs`), else the video's own; what yt-dlp said when it failed. */
    private static String subsRun(Context ctx, String id, String url, File dir, JSONObject meta, java.util.List<String> langs, String main) {
        org.json.JSONArray ya = meta.optJSONArray("subsArgs"); if (ya == null || vet(ya) == null) ya = meta.optJSONArray("args"); java.util.List<String> own = ya != null ? vet(ya) : null; if (own == null) own = java.util.Collections.singletonList("--no-playlist");
        YoutubeDLRequest r = new YoutubeDLRequest(url); r.addOption("--no-warnings"); r.addOption("--no-mtime"); r.addOption("-P", dir.getAbsolutePath());
        java.util.List<String> as = KtVideoFiles.subsArgs(own, langs, main);
        for (int i = 0; i < as.size(); i++) { String a = as.get(i); if (a.equals("--skip-download") || ALONE.contains(a)) r.addOption(a); else r.addOption(a, as.get(++i)); }
        String jar = meta.optString("cookieJar", ""); if (!jar.isEmpty()) { try { r.addOption("--cookies", KtCookies.disposable(ctx, jar).getAbsolutePath()); } catch (Exception e) { Log.w(TAG, "cookie jar: " + e); } }
        try { execute(ctx, r, id, null); return ""; } catch (Exception e) { Log.w(TAG, "subtitles: " + e); return String.valueOf(e.getMessage()); }
    }
    static java.util.List<String> splitArgs(String s) { java.util.List<String> out = new java.util.ArrayList<>(); Matcher m = java.util.regex.Pattern.compile("\"([^\"]*)\"|'([^']*)'|(\\S+)").matcher(s); while (m.find()) out.add(m.group(1) != null ? m.group(1) : m.group(2) != null ? m.group(2) : m.group(3)); return out; }
    static boolean cancel(String id) { stopped.add(id); try { return YoutubeDL.getInstance().destroyProcessById(id); } catch (Throwable e) { return false; } }
    private static double unit(String u) { return "K".equals(u) ? 1024 : "M".equals(u) ? 1048576 : 1073741824; }
    static String lastError(String err) { if (err == null) return "yt-dlp failed"; String out = null; for (String l : err.split("\n")) if (l.contains("ERROR")) out = l; if (out == null) { String[] ls = err.trim().split("\n"); out = ls[ls.length - 1]; } return out.replaceFirst("^ERROR:\\s*", "").trim(); }
}
