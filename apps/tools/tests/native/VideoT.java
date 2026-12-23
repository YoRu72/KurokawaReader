import com.yausername.youtubedl_android.YoutubeDL;
import java.io.File; import java.util.*; import org.json.JSONObject; import org.json.JSONArray;

/** tests/native/video.sh: KtVideo against a scripted stand-in of youtubedl-android. */
public class VideoT {
  static int fails = 0;
  static void ok(String n, boolean c, Object x) { System.out.println((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + x)); if (!c) fails++; }
  static List<String> last() { return YoutubeDL.ran.get(YoutubeDL.ran.size() - 1); }
  /** A stand-in yt-dlp file: the real one's shape («#!» line, then a zip with yt_dlp/version.py), its size padded. */
  static byte[] fake(String v) throws Exception {
    java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); o.write("#!/usr/bin/env python3\n".getBytes());
    try (java.util.zip.ZipOutputStream z = new java.util.zip.ZipOutputStream(o)) { byte[] pad = new byte[150_000]; new Random(v.hashCode()).nextBytes(pad); z.putNextEntry(new java.util.zip.ZipEntry("pad")); z.write(pad); z.closeEntry(); z.putNextEntry(new java.util.zip.ZipEntry("yt_dlp/version.py")); z.write(("# made\n__version__ = '" + v + "'\n").getBytes()); z.closeEntry(); }
    return o.toByteArray();
  }
  static String hex(byte[] b) throws Exception { StringBuilder s = new StringBuilder(); for (byte x : java.security.MessageDigest.getInstance("SHA-256").digest(b)) s.append(String.format("%02x", x)); return s.toString(); }
  /** The release a loopback server gives (null: 503). */
  static volatile byte[] release = null; static volatile String sums = null; static volatile int asked = 0, sent = 0;
  static void offer(String v) throws Exception { release = fake(v); sums = "0000000000000000000000000000000000000000000000000000000000000000  yt-dlp.exe\n" + hex(release) + "  yt-dlp\n"; }
  static com.sun.net.httpserver.HttpServer serve() throws Exception {
    com.sun.net.httpserver.HttpServer h = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
    h.createContext("/", x -> { boolean list = x.getRequestURI().getPath().endsWith("SUMS"); if (list) asked++; else sent++;
      if (x.getRequestURI().getPath().startsWith("/latest/")) { x.getResponseHeaders().add("Location", x.getRequestURI().getPath().replace("/latest/", "/files/")); x.sendResponseHeaders(302, -1); x.close(); return; }
      byte[] b = list ? (sums == null ? null : sums.getBytes()) : release; if (b == null) { x.sendResponseHeaders(503, -1); x.close(); return; } x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b); x.close(); });
    h.start(); return h;
  }
  static void write(File f, byte[] b) throws Exception { f.getParentFile().mkdirs(); java.nio.file.Files.write(f.toPath(), b); }
  public static void main(String[] a) throws Exception {
    File root = java.nio.file.Files.createTempDirectory("ktv").toFile(); android.content.Context.root = root; File libs = new File(root, "lib"); libs.mkdirs(); android.content.Context.libs = libs.getPath();
    File y = new File(root, "nobackup/youtubedl-android/yt-dlp/yt-dlp"); com.sun.net.httpserver.HttpServer srv = serve(); KtYtdlp.BASE = "http://127.0.0.1:" + srv.getAddress().getPort() + "/latest";
    java.util.Calendar now = java.util.Calendar.getInstance(); String recent = now.get(java.util.Calendar.YEAR) + "." + (now.get(java.util.Calendar.MONTH) + 1) + "." + now.get(java.util.Calendar.DAY_OF_MONTH);
    // The APK's placeholder is not a yt-dlp; the pack's copy, newer than the one kept, takes its place; an old one is
    // replaced by the newest before the first look.
    write(y, "# not here yet".getBytes()); ok("the placeholder has no version", KtYtdlp.versionOf(y) == null, "");
    write(new File(root, "packs/python/yt-dlp"), fake("2025.11.12")); offer(recent);
    android.content.Context ctx = new android.content.Context();
    // The look: its flags; one --no-playlist.
    YoutubeDL.script.add(new Object[] { 10, 0, "{\"id\":\"abc\"}", "" });
    String out = KtVideo.info(ctx, "https://www.youtube.com/watch?v=abc", false, "", "t1"); List<String> c = last();
    ok("the look answers", out.contains("abc"), out);
    ok("an old yt-dlp from the pack is replaced by the newest before the first look", recent.equals(KtVideo.version(ctx)) && sent > 0, KtVideo.version(ctx) + " " + sent);
    int asked0 = asked; YoutubeDL.script.add(new Object[] { 1, 0, "{\"id\":\"abc\"}", "" }); KtVideo.info(ctx, "https://www.youtube.com/watch?v=abc", false, "", "t1b"); Thread.sleep(100);
    ok("…and not asked for again the same day", asked == asked0, asked + " " + asked0);
    ok("15 s a try, one extractor retry", String.join(" ", c).contains("--socket-timeout 15") && String.join(" ", c).contains("--extractor-retries 1"), c);
    ok("one --no-playlist, the address last", Collections.frequency(c, "--no-playlist") == 1 && c.get(c.size() - 1).equals("https://www.youtube.com/watch?v=abc"), c);
    ok("the JavaScript runtime is left to youtubedl-android (it names libqjs.so itself)", !c.contains("--js-runtimes"), c);
    String id = KtVideo.infoId("https://www.youtube.com/watch?v=abc", false, ""); ok("the answer kept under its id for a few minutes", KtVideo.freshInfo(ctx, id) != null && id.matches("[0-9a-f]{16}"), id);
    ok("an id that is a path is refused", KtVideo.freshInfo(ctx, "../../etc/passwd") == null, "");
    // The look given up after its time, yt-dlp's process ended.
    KtVideo.INFO_TIMEOUT_MS = 300; YoutubeDL.script.add(new Object[] { 5000, 0, "{}", "" }); long t0 = System.currentTimeMillis(); String err = null;
    try { KtVideo.info(ctx, "https://www.youtube.com/watch?v=slow", false, "", "t2"); } catch (Exception e) { err = e.getMessage(); }
    long ms = System.currentTimeMillis() - t0;
    ok("a look that hangs is given up after its time («timed out»)", "ERROR: timed out".equals(err) && ms < 2000, err + " " + ms);
    ok("…and its yt-dlp process ended", !YoutubeDL.destroyed.isEmpty() && YoutubeDL.destroyed.get(YoutubeDL.destroyed.size() - 1).startsWith("info-"), YoutubeDL.destroyed);
    // Cancelled by its token (the sheet moved on).
    KtVideo.INFO_TIMEOUT_MS = 10_000; YoutubeDL.script.add(new Object[] { 5000, 0, "{}", "" }); final String[] got = { null };
    Thread th = new Thread(() -> { try { KtVideo.info(ctx, "https://www.youtube.com/watch?v=c", false, "", "t3"); got[0] = "answered"; } catch (Exception e) { got[0] = e.getMessage(); } }); th.start();
    Thread.sleep(200); boolean cancelled = KtVideo.cancelInfo("t3"); th.join(3000);
    ok("a look cancelled by its token stops at once", cancelled && got[0] != null && !"answered".equals(got[0]), got[0]);
    ok("an unknown token cancels nothing", !KtVideo.cancelInfo("nope"), "");
    // The download: the kept look reused (no address), and the automatic run with the address when that fails.
    File dir = new File(root, "dl"); dir.mkdirs();
    JSONObject meta = new JSONObject().put("infoId", id).put("args", new JSONArray(Arrays.asList("-f", "22", "--yes-playlist", "-o", "%(title)s.%(ext)s")));
    YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: [youtube] abc: Requested format is not available" }); YoutubeDL.script.add(new Object[] { 5, 0, "", "" });
    int before = YoutubeDL.ran.size(); KtVideo.run(ctx, "d1", "https://www.youtube.com/watch?v=abc", dir, meta, (d, t, s, f, det) -> {});
    List<String> r1 = YoutubeDL.ran.get(before), r2 = YoutubeDL.ran.get(before + 1);
    ok("the download reads the kept look, not the site", r1.contains("--load-info-json") && !r1.contains("https://www.youtube.com/watch?v=abc"), r1);
    ok("that failing, it runs again at once with the address", !r2.contains("--load-info-json") && r2.get(r2.size() - 1).equals("https://www.youtube.com/watch?v=abc") && meta.optBoolean("noInfo"), r2);
    ok("one deliberate playlist flag: the page's --yes-playlist alone", !r1.contains("--no-playlist") && r1.contains("--yes-playlist"), r1);
    // An older task (no list from the page): --no-playlist, once.
    YoutubeDL.script.add(new Object[] { 5, 0, "", "" }); KtVideo.run(ctx, "d2", "https://www.youtube.com/watch?v=old", dir, new JSONObject(), (d, t, s, f, det) -> {});
    ok("the older way: --no-playlist once", Collections.frequency(last(), "--no-playlist") == 1, last());
    // It must really download: a --print before the «before_dl» stage makes yt-dlp only simulate.
    ok("never yt-dlp's «only simulate», and its progress is told", last().contains("--no-simulate") && last().contains("--no-quiet") && last().stream().noneMatch(x -> x.startsWith("pre_process:") || x.startsWith("after_filter:") || x.startsWith("video:")), last());
    File clip = new File(dir, "clip [abc].mp4"); write(clip, new byte[10]);
    YoutubeDL.script.add(new Object[] { 5, 0, "[download] Destination: " + clip.getPath() + ".f1\n[download] 100.0% of 10.00MiB at 1.00MiB/s ETA 00:00\nKTFILE|" + clip.getPath(), "" });
    long[] seen = { 0 }; File madeF = KtVideo.run(ctx, "d2b", "https://www.youtube.com/watch?v=x", dir, new JSONObject(), (d, t, s, f, det) -> { if (d > 0) seen[0] = d; });
    ok("the finished file is the one yt-dlp names, its progress read", clip.equals(madeF) && seen[0] == 10 * 1048576, madeF + " " + seen[0]);
    // Self-healing: an extractor error → one update → one more try.
    String newer = (now.get(java.util.Calendar.YEAR) + 1) + ".01.02"; offer(newer);
    YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: [youtube] h: Unable to extract nsig function; please report this issue" }); YoutubeDL.script.add(new Object[] { 5, 0, "", "" });
    JSONObject hm = new JSONObject(); before = YoutubeDL.ran.size(); KtVideo.run(ctx, "d3", "https://www.youtube.com/watch?v=h", dir, hm, (d, t, s, f, det) -> {});
    ok("an extractor error → yt-dlp updated once → tried again, done", newer.equals(KtVideo.version(ctx)) && YoutubeDL.ran.size() == before + 2 && newer.equals(hm.optString("healed")), hm + " " + KtVideo.version(ctx));
    // A refusal (HTTP 403) with nothing newer: the first reason told, no forced player client, no second update.
    YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: unable to download video data: HTTP Error 403: Forbidden" }); before = YoutubeDL.ran.size(); String why = null;
    try { KtVideo.run(ctx, "d4", "https://www.youtube.com/watch?v=r", dir, new JSONObject(), (d, t, s, f, det) -> {}); } catch (Exception e) { why = e.getMessage(); }
    ok("a 403 with nothing newer: told as it is, once", why != null && why.contains("403") && YoutubeDL.ran.size() == before + 1, why + " " + (YoutubeDL.ran.size() - before));
    // A fault after the download: the plainest way tried, and what is told in the end is the first reason.
    YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: Postprocessing: Conversion failed!" }); YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: something else" }); before = YoutubeDL.ran.size(); why = null;
    try { KtVideo.run(ctx, "d5", "https://www.youtube.com/watch?v=p", dir, new JSONObject(), (d, t, s, f, det) -> {}); } catch (Exception e) { why = e.getMessage(); }
    ok("a fault after the download: the plainest way, then the first reason told", YoutubeDL.ran.size() == before + 2 && last().contains("--no-embed-thumbnail") && why != null && why.contains("Postprocessing"), why);
    ok("no player client is ever forced", YoutubeDL.ran.stream().noneMatch(x -> String.join(" ", x).contains("player_client") || x.contains("--impersonate")), "");
    // The update itself: a file that is not the one the release's checksum names is refused, the one here kept.
    offer("2099.01.01"); release = fake("2098.01.01"); why = null; try { KtVideo.update(ctx); } catch (Exception e) { why = e.getMessage(); }
    ok("a file whose checksum differs is refused, the yt-dlp here kept", "checksum".equals(why) && newer.equals(KtVideo.version(ctx)), why + " " + KtVideo.version(ctx));
    sums = null; why = null; try { KtVideo.update(ctx); } catch (Exception e) { why = e.getMessage(); }
    ok("a release that cannot be read is told, the yt-dlp here kept", "HTTP 503".equals(why) && newer.equals(KtVideo.version(ctx)), why);
    offer("2024.01.01"); String kept = KtVideo.update(ctx); ok("never back to an older one", newer.equals(kept), kept);
    // While one runs, a newer one waits: put in place before the next run.
    offer("2099.01.01"); YoutubeDL.script.add(new Object[] { 1200, 0, "", "" }); Thread run = new Thread(() -> { try { KtVideo.run(ctx, "d6", "https://www.youtube.com/watch?v=l", dir, new JSONObject(), (d, t, s, f, det) -> {}); } catch (Exception ignored) {} }); run.start(); Thread.sleep(300);
    KtVideo.update(ctx); String during = KtYtdlp.versionOf(y); run.join(); YoutubeDL.script.add(new Object[] { 1, 0, "", "" }); KtVideo.run(ctx, "d7", "https://www.youtube.com/watch?v=l", dir, new JSONObject(), (d, t, s, f, det) -> {});
    ok("never swapped under a run, in place for the next", newer.equals(during) && "2099.01.01".equals(KtYtdlp.versionOf(y)), during + " " + KtYtdlp.versionOf(y));
    // Two that fail together, the old yt-dlp's fault: both go on with the newer one, not only the first.
    offer("2099.02.01"); YoutubeDL.script.clear(); String old = "ERROR: [youtube] h: Unable to extract nsig function"; YoutubeDL.script.add(new Object[] { 300, 1, "", old }); YoutubeDL.script.add(new Object[] { 1500, 1, "", old });
    java.util.concurrent.atomic.AtomicInteger went = new java.util.concurrent.atomic.AtomicInteger(); before = YoutubeDL.ran.size(); Thread[] two = new Thread[2];
    for (int i = 0; i < 2; i++) { final String n = "p" + i; two[i] = new Thread(() -> { try { KtVideo.run(ctx, n, "https://www.youtube.com/watch?v=" + n, dir, new JSONObject(), (d, t, s, f, det) -> {}); went.incrementAndGet(); } catch (Exception ignored) {} }); two[i].start(); Thread.sleep(50); } for (Thread t : two) t.join();
    ok("two failing together: both tried again with the newer one", went.get() == 2 && YoutubeDL.ran.size() == before + 4 && "2099.02.01".equals(KtYtdlp.versionOf(y)), went + " " + (YoutubeDL.ran.size() - before));
    ok("older or not, number by number", KtYtdlp.older("2026.9.30", "2026.10.1") && !KtYtdlp.older("2026.12.12", "2026.12.12") && KtYtdlp.older("2026.12.12", "2026.12.12.1"), "");
    if (a.length > 0) ok("a real yt-dlp file's version read", KtYtdlp.versionOf(new File(a[0])) != null, a[0]);
    srv.stop(0);
    System.out.println(fails == 0 ? "all passed" : fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
}
