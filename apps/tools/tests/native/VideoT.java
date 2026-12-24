import com.yausername.youtubedl_android.YoutubeDL;
import java.io.File; import java.util.*; import org.json.JSONObject; import org.json.JSONArray;

/** tests/native/video.sh: KtVideo against a scripted stand-in of youtubedl-android. */
public class VideoT {
  static int fails = 0;
  static void ok(String n, boolean c, Object x) { System.out.println((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + x)); if (!c) fails++; }
  static List<String> last() { return YoutubeDL.ran.get(YoutubeDL.ran.size() - 1); }
  /** A stand-in yt-dlp file: the real one's shape («#!» line, then a zip with yt_dlp/version.py), its size padded. */
  static byte[] fake(String v) throws Exception { return fake(v, ""); }
  /** `init`: what is in its yt_dlp/__init__.py (the Python it needs); «does not start» after the zip: its --version fails. */
  static byte[] fake(String v, String init) throws Exception {
    java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); o.write("#!/usr/bin/env python3\n".getBytes());
    try (java.util.zip.ZipOutputStream z = new java.util.zip.ZipOutputStream(o)) { byte[] pad = new byte[150_000]; new Random(v.hashCode()).nextBytes(pad); z.putNextEntry(new java.util.zip.ZipEntry("pad")); z.write(pad); z.closeEntry(); z.putNextEntry(new java.util.zip.ZipEntry("yt_dlp/version.py")); z.write(("# made\n__version__ = '" + v + "'\n").getBytes()); z.closeEntry(); z.putNextEntry(new java.util.zip.ZipEntry("yt_dlp/__init__.py")); z.write(init.getBytes()); z.closeEntry(); }
    if (init.contains("broken")) o.write("does not start".getBytes()); return o.toByteArray();
  }
  static String hex(byte[] b) throws Exception { StringBuilder s = new StringBuilder(); for (byte x : java.security.MessageDigest.getInstance("SHA-256").digest(b)) s.append(String.format("%02x", x)); return s.toString(); }
  /** The release a loopback server gives (null: 503). */
  static volatile byte[] release = null; static volatile String sums = null; static volatile int asked = 0, sent = 0, nights = 0;
  /** The nightly builds' release (null: 503); the version the releases' redirects name (null: they do not). */
  static volatile byte[] nightly = null; static volatile String nightlySums = null, tag = null, nightlyTag = null;
  static void offerNightly(String v) throws Exception { nightly = v == null ? null : fake(v); nightlySums = v == null ? null : hex(nightly) + "  yt-dlp\n"; nightlyTag = v; }
  static void offer(String v) throws Exception { offer(v, ""); }
  static void offer(String v, String init) throws Exception { release = fake(v, init); tag = tag == null ? null : v; sums = "0000000000000000000000000000000000000000000000000000000000000000  yt-dlp.exe\n" + hex(release) + "  yt-dlp\n"; }
  static com.sun.net.httpserver.HttpServer serve() throws Exception {
    com.sun.net.httpserver.HttpServer h = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
    h.createContext("/", x -> { boolean list = x.getRequestURI().getPath().endsWith("SUMS"); if (list) asked++; else sent++;
      String path = x.getRequestURI().getPath(); boolean night = path.startsWith("/nightly/"); String t = night ? nightlyTag : tag;
      if (path.contains("/latest/")) { x.getResponseHeaders().add("Location", path.replace("/latest/", t == null ? "/files/" : "/download/" + t + "/")); x.sendResponseHeaders(302, -1); x.close(); return; }
      if (night && !list) nights++;
      byte[] b = list ? (night ? nightlySums == null ? null : nightlySums.getBytes() : sums == null ? null : sums.getBytes()) : night ? nightly : release; if (b == null) { x.sendResponseHeaders(503, -1); x.close(); return; } x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b); x.close(); });
    h.start(); return h;
  }
  static void write(File f, byte[] b) throws Exception { f.getParentFile().mkdirs(); java.nio.file.Files.write(f.toPath(), b); }
  static List<String> l(String... xs) { return new ArrayList<>(Arrays.asList(xs)); }
  static String run1(android.content.Context ctx, File dir, String id, JSONObject m) { try { KtVideo.run(ctx, id, "https://www.youtube.com/watch?v=" + id, dir, m, (d, t, s, f, det) -> {}); return "done"; } catch (KtVideo.Halt e) { return e.step + ": " + e.getMessage(); } catch (Exception e) { return "threw: " + e; } }
  /** One of the shared runs, played: its files written, its lines said, in the phone's form of the progress. */
  static void play(String name, File dir) throws Exception {
    StringBuilder out = new StringBuilder(), err = new StringBuilder(); int exit = 0, n = 0; boolean mine = false;
    for (String l : java.nio.file.Files.readAllLines(new File(System.getProperty("cases"), "ytdlp-fake/runs.txt").toPath())) { if (l.startsWith("== ")) { mine = l.substring(3).trim().equals(name); continue; } if (!mine || l.isEmpty() || l.startsWith("#")) continue; n++; String[] p = l.split(" ", 2); String x = p[1].replace("{dir}", dir.getPath());
      switch (p[0]) { case "say": out.append(x).append('\n'); break; case "err": err.append(x).append('\n'); break; case "exit": exit = Integer.parseInt(x); break; case "file": { String[] f = x.split(" ", 2); write(new File(dir, f[1]), new byte[Integer.parseInt(f[0])]); break; }
        case "progress": { String[] v = x.split(" ", 4); out.append(String.format(java.util.Locale.ROOT, "[download] %5.1f%% of %.2fKiB at %.2fKiB/s ETA 00:02\n", 100.0 * Long.parseLong(v[0]) / Long.parseLong(v[1]), Long.parseLong(v[1]) / 1024.0, Long.parseLong(v[2]) / 1024.0)); break; } default: } }
    if (n == 0) throw new Exception("no run " + name); YoutubeDL.script.clear(); YoutubeDL.script.add(new Object[] { 2, exit, out.toString(), err.toString() });
  }
  static void say(int exit, String err) { YoutubeDL.script.add(new Object[] { 2, exit, "", err }); }
  /** Versions side by side: one that does not start, a nightly for a site that changed, the last good one, «Go back». */
  static void keeper(android.content.Context ctx, File y, File dir) throws Exception {
    YoutubeDL.script.clear(); tag = "2099.02.01"; File keep = new File(y.getParentFile().getParentFile(), "yt-dlp.keep"); String now = "2099.02.01", why;
    ok("the one before is kept beside the one in use", new File(keep, "2099.01.01").isFile() && now.equals(KtYtdlp.versionOf(y)), Arrays.toString(keep.list()));
    // One that does not start: tried once before it is used, and never fetched again.
    offer("2099.03.01", "broken"); sent = 0; why = null; try { KtVideo.update(ctx); } catch (Exception e) { why = e.getMessage(); }
    ok("a release that does not start is taken away at once, the one before runs", ("kt-video:rolledback:yt-dlp:" + now).equals(why) && now.equals(KtYtdlp.versionOf(y)) && !new File(keep, "2099.03.01").exists(), why + " " + KtYtdlp.versionOf(y));
    int before = sent; ok("…and is not fetched again, whoever asks", now.equals(KtVideo.update(ctx)) && sent == before, sent + " " + before);
    // One that needs a newer Python than the app's.
    offer("2099.03.02", "if sys.version_info < (3, 14):\n    raise ImportError('x')"); why = null; try { KtVideo.update(ctx); } catch (Exception e) { why = e.getMessage(); }
    ok("one that needs a newer Python than the app's is not taken", why != null && why.contains("Python 3.14") && now.equals(KtYtdlp.versionOf(y)), why);
    // No line for it in the list: refused.
    offer("2099.03.03"); sums = "aa  yt-dlp.exe\n"; why = null; try { KtVideo.update(ctx); } catch (Exception e) { why = e.getMessage(); } ok("a release whose list does not name it is refused", why != null && why.contains("no checksum") && now.equals(KtYtdlp.versionOf(y)), why);
    // A nightly: not asked for a fault that is not the site's, taken for one that is, when stable has nothing newer.
    offer(now); offerNightly("2099.02.20.112233"); nights = 0;
    say(1, "ERROR: unable to download video data: HTTP Error 403: Forbidden"); say(1, "ERROR: unable to download video data: HTTP Error 403: Forbidden"); String got = run1(ctx, dir, "k1", new JSONObject());
    ok("a refusal alone does not bring a nightly", got.startsWith("stop: ") && nights == 0 && now.equals(KtYtdlp.versionOf(y)), got + " " + nights);
    JSONObject m = new JSONObject(); say(1, "ERROR: [youtube] k: Unable to extract nsig function"); say(0, ""); got = run1(ctx, dir, "k2", m);
    ok("a site that changed, stable already the newest: the nightly", "done".equals(got) && "2099.02.20.112233".equals(KtYtdlp.versionOf(y)) && "2099.02.20.112233".equals(m.optString("healed")), got + " " + m);
    JSONObject st = KtVideo.status(ctx); ok("Settings can tell it: nightly, its day, the one «Go back» goes to", st.getBoolean("nightly") && "2099-02-20".equals(st.getString("date")) && now.equals(st.getString("back")), st);
    // Stable again as soon as one newer appears.
    offer("2099.03.05"); ok("stable again once one newer appears", "2099.03.05".equals(KtVideo.update(ctx)) && "2099.03.05".equals(KtYtdlp.versionOf(y)), KtYtdlp.versionOf(y));
    // The new one does not do its work: the last good one tries the same download; that works → the new one is bad.
    offerNightly(null); m = new JSONObject(); say(1, "ERROR: [youtube] k: Unable to extract player response"); say(0, ""); got = run1(ctx, dir, "k3", m);
    ok("a new one that cannot do it gives way to the last that worked", "done".equals(got) && "2099.02.20.112233".equals(KtYtdlp.versionOf(y)) && "2099.02.20.112233".equals(m.optString("wentBack")), got + " " + m + " " + KtYtdlp.versionOf(y));
    ok("…and is not taken again by an update", "2099.02.20.112233".equals(KtVideo.update(ctx)), KtYtdlp.versionOf(y));
    // Both fail: the site's fault, the new one stays.
    offer("2099.04.01"); KtVideo.update(ctx); say(1, "ERROR: [youtube] k: Unable to extract player response"); say(1, "ERROR: [youtube] k: Unable to extract player response"); got = run1(ctx, dir, "k4", new JSONObject());
    say(0, ""); run1(ctx, dir, "k5", new JSONObject()); ok("both failing, the new one is kept", got.startsWith("stop: ") && "2099.04.01".equals(KtYtdlp.versionOf(y)), got + " " + KtYtdlp.versionOf(y));
    // «Go back», and the setting.
    got = KtVideo.goBack(ctx); ok("«Go back»: the one before, the one left never taken again", "2099.02.20.112233".equals(got) && got.equals(KtYtdlp.versionOf(y)) && got.equals(KtVideo.update(ctx)), got);
    KtVideo.channel = "stable"; offer("2099.02.15"); ok("«Stable» leaves a nightly for the newest stable", "2099.02.15".equals(KtVideo.update(ctx)) && "2099.02.15".equals(KtYtdlp.versionOf(y)), KtYtdlp.versionOf(y));
    KtVideo.channel = "nightly"; offerNightly("2099.02.28.1"); ok("«Nightly» takes the newest nightly", "2099.02.28.1".equals(KtVideo.update(ctx)) && "2099.02.28.1".equals(KtYtdlp.versionOf(y)), KtYtdlp.versionOf(y));
    KtVideo.channel = "auto"; offerNightly(null); offer("2099.02.15"); String[] here = keep.list(); ok("only a few are kept", here != null && here.length <= 4, Arrays.toString(here));
    // What happens next.
    YoutubeDL.script.clear(); m = new JSONObject(); say(1, "ERROR: [youtube] k: Private video. Sign in if you've been granted access"); int ran = YoutubeDL.ran.size(); got = run1(ctx, dir, "n1", m);
    ok("a private video is not tried again", got.startsWith("stop: ") && YoutubeDL.ran.size() == ran + 1, got);
    say(1, "ERROR: unable to download video data: HTTP Error 429: Too Many Requests"); got = run1(ctx, dir, "n2", new JSONObject()); ok("a site that asks to slow down: the engine is told to pause it", got.startsWith("pause: "), got);
    say(1, "ERROR: unable to download video data: <urlopen error [Errno 101] Network is unreachable>"); got = run1(ctx, dir, "n3", new JSONObject()); ok("no network: waited for", got.startsWith("wait: "), got);
    say(1, "ERROR: unable to write data: [Errno 28] No space left on device"); got = run1(ctx, dir, "n4", new JSONObject()); ok("no room: everything is paused", got.startsWith("disk: "), got);
    say(1, "ERROR: unable to open for writing: [Errno 36] File name too long: 'x'"); say(0, ""); got = run1(ctx, dir, "n5", new JSONObject()); ok("a name too long: a shorter one, by itself", "done".equals(got) && String.join(" ", last()).contains("--trim-filenames 60"), last());
    File kept = new File(dir, "Kept [n6].mp4"); write(kept, new byte[9]); m = new JSONObject(); YoutubeDL.script.add(new Object[] { 2, 1, "[download] Destination: " + kept.getPath(), "ERROR: Postprocessing: Error opening output files: Invalid argument" }); YoutubeDL.script.add(new Object[] { 2, 1, "[download] " + kept.getPath() + " has already been downloaded\n[download] Destination: " + kept.getPath(), "ERROR: Postprocessing: Error opening output files: Invalid argument" });
    File f = KtVideo.run(ctx, "n6", "https://www.youtube.com/watch?v=n6", dir, m, (d, t, s, n, det) -> {}); ok("a fault after the download, twice: the video is kept", kept.equals(f) && m.optBoolean("extrasMissed"), f + " " + m);
    KtVideo.limit = 500_000; say(0, ""); run1(ctx, dir, "n7", new JSONObject()); KtVideo.limitAll = 200_000; say(0, ""); run1(ctx, dir, "n8", new JSONObject()); ok("the speed allowed, the lower of the two", String.join(" ", YoutubeDL.ran.get(YoutubeDL.ran.size() - 2)).contains("--limit-rate 500000 -N 1") && String.join(" ", last()).contains("--limit-rate 200000"), last()); KtVideo.limit = KtVideo.limitAll = 0;
  }
  /** The tables both platforms share (core/kt-core/src/*-cases.txt), and a site's pause. */
  static void next() throws Exception {
    int n = 0;
    for (String l : java.nio.file.Files.readAllLines(new File(System.getProperty("cases"), "videonext-cases.txt").toPath())) { if (l.trim().isEmpty() || l.startsWith("#")) continue; String[] p = l.split(" \\| "); for (int i = 0; i < p.length; i++) p[i] = p[i].trim(); n++; String got, want;
      if (p[0].equals("next")) { KtVideoNext.Tried t = KtVideoNext.Tried.of(p[2]); t.canUpdate = !p[2].contains("custom"); t.canBack = p[2].contains("good"); got = KtVideoNext.next(p[1], t); want = p[3]; } else if (p[0].equals("site")) { got = KtVideoNext.siteOf(p[1]); want = p[2]; } else { got = KtVideoNext.kind(p[1]); want = p[0]; }
      if (!want.equals(got)) ok("case: " + l, false, got); }
    ok("the shared cases of what happens next", n > 60, n); n = 0;
    for (String l : java.nio.file.Files.readAllLines(new File(System.getProperty("cases"), "videokeep-cases.txt").toPath())) { if (l.trim().isEmpty() || l.startsWith("#")) continue; String[] p = l.split(" \\| "); for (int i = 0; i < p.length; i++) { p[i] = p[i].trim(); if (p[0].equals("choose") && i > 1 && i < 5 && p[i].equals("-")) p[i] = ""; } n++;
      if (p[0].equals("choose")) { String got = KtYtdlpKeep.choose(p[1], p[2], p[3], p[4], p[5].equals("changed"), p[6].equals("-") ? l() : l(p[6].split(","))); if (!p[7].equals(got == null ? "-" : got)) ok("case: " + l, false, got); continue; }
      KtYtdlpKeep k = new KtYtdlpKeep(); for (String s : p[1].split(" ")) { String[] a = s.split(":", 2); String v = a.length > 1 ? a[1] : ""; switch (a[0]) { case "placed": k.placed(v); break; case "works": k.works(v); break; case "broken": k.broken(v); break; case "suspect": k.suspect(); break; case "ok": k.verdict(true); break; case "fails": k.verdict(false); break; case "back": k.goBack(l(v.split(","))); break; case "restart": k = KtYtdlpKeep.parse(k.text()); break; default: ok("case: " + l, false, s); } }
      String got = (k.current.isEmpty() ? "-" : k.current) + " " + (k.good.isEmpty() ? "-" : k.good) + " " + (k.trial.isEmpty() ? "-" : k.trial) + " " + (k.bad.isEmpty() ? "-" : String.join(",", k.bad)); if (!p[2].equals(got)) ok("case: " + l, false, got); }
    ok("the shared cases of which yt-dlp runs", n > 25, n);
    n = 0; for (String l : java.nio.file.Files.readAllLines(new File(System.getProperty("cases"), "videolive-cases.txt").toPath())) { if (l.trim().isEmpty() || l.startsWith("#")) continue; String[] p = l.split("\\|", -1); for (int i = 0; i < p.length; i++) p[i] = p[i].trim(); n++; List<String> names = new ArrayList<>(); List<Long> sizes = new ArrayList<>(); for (String f : p[2].split(",")) if (!f.isEmpty()) { names.add(f.substring(0, f.lastIndexOf(':')).trim()); sizes.add(Long.valueOf(f.substring(f.lastIndexOf(':') + 1))); }
      KtVideoLive.Kept k = KtVideoLive.kept(p[1], names, sizes); String got = k == null ? "||" : String.join(",", k.inputs) + "|" + k.stem + "|" + String.join(",", k.leftovers); if (!got.equals(p[3] + "|" + p[4] + "|" + p[5])) ok("case: " + l, false, got); }
    ok("the shared cases of what a stopped live stream is made of", n > 11, n);
    // The runs both stand-ins play (core/kt-core/src/ytdlp-fake/runs.txt): a stream that broke off is not started anew over what it had, and becomes one file.
    android.content.Context ctx = new android.content.Context(); JSONObject m = new JSONObject().put("live", "start"); File dir = java.nio.file.Files.createTempDirectory("live").toFile(); play("live-start", dir); int ran = YoutubeDL.ran.size(); String got = run1(ctx, dir, "l1", m);
    ok("a live stream that broke off is not started anew", YoutubeDL.ran.size() == ran + 1 && !got.equals("done"), got); String own = "On air [live0000001].mp4";
    KtVideoLive.Kept k = KtVideo.liveLeft(dir, own, m); File out = KtVideo.liveJoin(ctx, dir, own, k, false); ok("… what it left becomes one file, the rest is cleared", out != null && out.getName().equals(own) && out.length() == 9800 && dir.list().length == 1, Arrays.toString(dir.list()));
    ok("… a finished one is none", KtVideo.liveLeft(dir, own, m) == null && KtVideo.liveLeft(dir, own, new JSONObject()) == null, ""); write(new File(dir, "bad.mp4.part"), new byte[5]); out = KtVideo.liveJoin(ctx, dir, "bad.mp4", KtVideo.liveLeft(dir, "bad.mp4", m), false); ok("… and ffmpeg unable: kept as it is", out != null && out.getName().equals("bad.ts") && out.length() == 5, out);
    dir = java.nio.file.Files.createTempDirectory("live").toFile(); m = new JSONObject().put("live", "now"); play("live-now", dir); got = run1(ctx, dir, "l2", m); k = KtVideo.liveLeft(dir, own, m); ok("from now: the one file it wrote", k != null && k.inputs.equals(Arrays.asList(own + ".part")) && !got.equals("done"), got);
    dir = java.nio.file.Files.createTempDirectory("live").toFile(); play("live-nothing", dir); got = run1(ctx, dir, "l3", m); ok("ended before anything came: nothing to keep, and it says why", got.startsWith("stop: ") && got.contains("has ended") && KtVideo.liveLeft(dir, own, m) == null, got);
    for (String w : new String[] { "not-begun", "protected", "private" }) { dir = java.nio.file.Files.createTempDirectory("live").toFile(); play(w, dir); ran = YoutubeDL.ran.size(); got = run1(ctx, dir, "r-" + w, new JSONObject()); ok(w + ": left to the person, not tried again", got.startsWith("stop: ") && YoutubeDL.ran.size() == ran + 1, got); }
    for (String w : new String[] { "name-too-long", "expired" }) { dir = java.nio.file.Files.createTempDirectory("live").toFile(); play(w, dir); YoutubeDL.script.add(new Object[] { 2, 0, "", "" }); got = run1(ctx, dir, "r-" + w, new JSONObject()); ok(w + ": mended by itself", "done".equals(got), got); }
    dir = java.nio.file.Files.createTempDirectory("live").toFile(); play("rate-limit", dir); got = run1(ctx, dir, "r-limit", new JSONObject()); ok("slowed down in the middle: its site is paused", got.startsWith("pause: "), got);
    dir = java.nio.file.Files.createTempDirectory("live").toFile(); play("cut-off", dir); got = run1(ctx, dir, "r-cut", new JSONObject()); ok("cut off in the middle: waited for", got.startsWith("wait: "), got);
    dir = java.nio.file.Files.createTempDirectory("live").toFile(); play("subtitle-refused", dir); m = new JSONObject().put("subs", "en,ar"); got = run1(ctx, dir, "r-subs", m); ok("one subtitle refused: the video is there, the missing one is told", "done".equals(got) && "[\"ar\"]".equals(String.valueOf(m.opt("subsMissed"))), got + " " + m);
    // yt-dlp stopped: the ffmpeg it had started goes too.
    Process p = new ProcessBuilder(System.getProperty("ffmpeg"), "-i", "wait", "file:" + new File(dir, "Going on.mp4.part")).start(); Thread.sleep(300); KtVideoLive.endRest(new File(dir, "Going on.mp4").getPath()); ok("the ffmpeg of a stopped stream is ended, another's is not", p.waitFor(100, java.util.concurrent.TimeUnit.MILLISECONDS), p.isAlive());
    KtVideoNext.Gate g = new KtVideoNext.Gate(); long min = 60_000, t = 1000 + 2 * min;
    ok("a site that asked to slow down: none before its time, one alone, then the rest", g.ask("a", "1", 0) == -1 && g.limited("a", "1", 0, 1000, "429") == t && g.limited("a", "2", 0, 5000, "429") == t && g.ask("a", "3", 60_000) == t && g.ask("b", "4", 60_000) == -1
      && g.ask("a", "1", t) == -1 && g.ask("a", "2", t) == 0 && g.limited("a", "1", t, t + 1, "429") == t + 1 + 5 * min && g.ask("a", "2", t + 1 + 5 * min) == -1 && g.through("a", "2", t + 2 + 5 * min) && g.ask("a", "1", t + 3 + 5 * min) == -1 && g.ask("a", "3", t + 3 + 5 * min) == -1, "");
  }
  /** What a video leaves behind: the cases of kt-core's videofiles.rs, and the runs that tell them. */
  /** The archive of what was downloaded: a name once, titles whole, one taken off, never without end. */
  static void archive(File root) throws Exception {
    File f = new File(root, "video-archive.txt"); KtVideoArchive.finished(f, "youtube:abc", "A\ttitle\nof two lines"); KtVideoArchive.finished(f, "vimeo:1", "عنوان"); KtVideoArchive.finished(f, "youtube:abc", "Again"); KtVideoArchive.finished(f, " ", "x");
    try (java.io.FileOutputStream o = new java.io.FileOutputStream(f, true)) { o.write("cut sho".getBytes()); }
    java.util.function.Supplier<String> k = () -> { StringBuilder b = new StringBuilder(); for (KtVideoArchive.Entry e : KtVideoArchive.all(f)) b.append(e.key).append('=').append(e.title).append(';'); return b.toString(); };
    ok("the archive: a name once, where it was written last", k.get().equals("vimeo:1=عنوان;youtube:abc=Again;"), k.get());
    KtVideoArchive.add(f, l2(new KtVideoArchive.Entry("x:1", 5, "Old"), new KtVideoArchive.Entry("x:1", 6, "Old"))); KtVideoArchive.remove(f, l("vimeo:1")); ok("…carried over and taken off", k.get().equals("youtube:abc=Again;x:1=Old;"), k.get());
    List<KtVideoArchive.Entry> many = new ArrayList<>(); for (int i = 0; i < KtVideoArchive.MAX + 5; i++) many.add(new KtVideoArchive.Entry("s:" + i, i, "")); KtVideoArchive.add(f, many); ok("…never without end", KtVideoArchive.all(f).size() == KtVideoArchive.MAX && KtVideoArchive.all(f).get(0).key.equals("s:5"), KtVideoArchive.all(f).size()); KtVideoArchive.clear(f); ok("…and cleared", KtVideoArchive.all(f).isEmpty(), "");
  }
  @SafeVarargs static <T> List<T> l2(T... x) { return new ArrayList<>(Arrays.asList(x)); }
  /** Rolling captions: the cases both platforms share, and a file. */
  static void captions() throws Exception {
    int n = 0; for (String line : java.nio.file.Files.readAllLines(new File(System.getProperty("cases"), "captions-cases.txt").toPath())) { if (line.trim().isEmpty() || line.startsWith("#")) continue; String[] p = line.split(" \\| "); n++;
      List<KtCaptions.Cue> got = KtCaptions.unroll(cueList(p[0])); String want = p[1].trim().equals("=") ? "null" : String.valueOf(cueList(p[1])); if (!String.valueOf(got).equals(want)) ok("captions " + p[0], false, got + " / " + want); }
    ok("the shared cases of rolling captions", n >= 5, n);
    String t = "1\n00:00:00,000 --> 00:00:01,000\none\n\n2\n00:00:01,000 --> 00:00:02,000\none\ntwo\n\n3\n00:00:02,000 --> 00:00:03,000\ntwo\nthree\n\n4\n00:00:03,000 --> 00:00:04,500\nthree\nfour\n", r = KtCaptions.cleanSrt(t);
    ok("…a whole .srt", "1\n00:00:00,000 --> 00:00:01,000\none\n\n2\n00:00:01,000 --> 00:00:02,000\ntwo\n\n3\n00:00:02,000 --> 00:00:03,000\nthree\n\n4\n00:00:03,000 --> 00:00:04,500\nfour\n\n".equals(r), r);
    ok("…one that does not roll is left alone", KtCaptions.cleanSrt("not one") == null, "");
  }
  static List<KtCaptions.Cue> cueList(String s) { List<KtCaptions.Cue> out = new ArrayList<>(); for (String c : s.split(" ; ")) { String x = c.trim(); int i = x.indexOf(':'); String[] t = x.substring(0, i).split("-"); List<String> ls = new ArrayList<>(); for (String y : x.substring(i + 1).split(" / ")) ls.add(y.replace('_', ' ')); out.add(new KtCaptions.Cue(Long.parseLong(t[0]), Long.parseLong(t[1]), ls)); } return out; }
  static void files(android.content.Context ctx, File root) throws Exception {
    File d = new File(root, "Kurokawa"); d.mkdirs();
    ok("a file in its list's folder is named with it", KtVideoFiles.rel(d, d.getPath() + "/قائمة/03 - T.mp4").equals("قائمة/03 - T.mp4") && KtVideoFiles.rel(d, d.getPath() + "2/T.mp4").equals("T.mp4") && KtVideoFiles.rel(d, d.getPath() + "/../x").equals("x"), "");
    for (String n : new String[] { "mp4", "f137.mp4", "f616-drc.webm.part", "f140.m4a.part-Frag12", "f140.m4a.part-Frag12.part", "f616.webm.ytdl", "temp.mp4", "f137.temp.mp4", "en.vtt", "zh-Hans.srt", "en-j3PyPqV-e1s.vtt", "en-ar.srt", "srt", "jpg", "webp", "info.json", "live_chat.json", "live_chat.json.part", "description", "nfo", "chapters.txt", "mp4.part" }) ok("its own: ." + n, KtVideoFiles.own("Talk 1 [x]", "Talk 1 [x]." + n), n);
    for (String n : new String[] { "Talk 10.mp4", "Talk 1 - extra.mp4", "Talk 1.part2.mp4", "Talk 1.5.mp4", "Talk 1.final.mp4", "Talk 1.part2.srt", "Talk 1.txt", "Talk 1.zip", "Talk 1", "Talk 1." }) ok("another's: " + n, !KtVideoFiles.own("Talk 1", n), n);
    List<String> disk = l("Talk.mp4", "Talk.en.vtt", "Talk.jpg", "Talk 2.mp4", "Talkative.mkv", "Talk.f251.webm", "Talk - 01 Intro.mp4", "notes.txt");
    ok("deleted: the video and what it left", KtVideoFiles.toDelete("Talk.mp4", true, l(), l(), disk).equals(l("Talk.mp4", "Talk.en.vtt", "Talk.jpg", "Talk.f251.webm")), KtVideoFiles.toDelete("Talk.mp4", true, l(), l(), disk));
    ok("…with the parts it was split into, never another download's", KtVideoFiles.toDelete("Talk.mp4", true, l("Talk - 01 Intro.mp4"), l("Talk 2.mp4"), disk).equals(l("Talk.mp4", "Talk.en.vtt", "Talk.jpg", "Talk.f251.webm", "Talk - 01 Intro.mp4")) && KtVideoFiles.toDelete("Talk.mp4", true, l(), l("Talk.webm"), disk).equals(l("Talk.mp4")), "");
    ok("its sound taken before, no longer in the list, stays", KtVideoFiles.toDelete("Talk.mp4", true, l(), l(), l("Talk.mp3", "Talk.jpg", "Talk.mp4")).equals(l("Talk.mp4")), "");
    ok("a second try that never ended: only its pieces", KtVideoFiles.toDelete("Talk.mp4", false, l(), l("Talk.mp4"), l("Talk.mp4", "Talk.en.vtt", "Talk.f137.mp4.part", "Talk.f140.m4a", "Talk.temp.mp4")).equals(l("Talk.f137.mp4.part", "Talk.f140.m4a", "Talk.temp.mp4")), "");
    for (String n : new String[] { "L/T.mp4", "L/T.srt", "L/U.mp4", "L/V.mp4", "T.mp4", "M/T.mp4" }) write(new File(d, n), new byte[3]);
    List<String> gone = KtVideoFiles.plan(l("L/T.mp4", "L/U.mp4"), true, l(), l("T.mp4", "L/V.mp4"), f -> KtVideoFiles.names(d, f)); Collections.sort(gone);
    ok("a list's folder: looked in, and only there", gone.equals(l("L/T.mp4", "L/T.srt", "L/U.mp4")), gone);
    KtVideoFiles.delete(d, gone); boolean stays = new File(d, "L").isDirectory(); KtVideoFiles.delete(d, l("L/V.mp4")); ok("the list's folder goes when nothing is left in it, not before", stays && !new File(d, "L").exists() && new File(d, "T.mp4").isFile(), "");
    write(new File(d, "Road 100%/07 - T.mp4"), new byte[3]); write(new File(d, "Third/W.mp4"), new byte[3]);
    ok("an earlier version's entry is found in its list's folder", "Road 100%/07 - T.mp4".equals(KtVideoFiles.movedTo(d, "07 - T.mp4", l("-o", "Road 100%%/07 - %(title).195B.%(ext)s"))) && "Third/W.mp4".equals(KtVideoFiles.movedTo(d, "W.mp4", l("-o", "%(playlist_title).120B/%(title)s.%(ext)s"))) && KtVideoFiles.movedTo(d, "W.mp4", l("-o", "%(title)s.%(ext)s")) == null && KtVideoFiles.movedTo(d, "T.mp4", l("-o", "%(playlist_title)s/%(title)s.%(ext)s")) == null, "");
    ok("names cut by bytes, never inside a letter", KtVideoFiles.cutBytes("あいう", 7).equals("あい") && KtVideoFiles.cutBytes("ab. cd", 4).equals("ab") && KtVideoFiles.cutBytes("a😀b", 4).equals("a"), "");
    // A look: always flat, only so much of a list, and a list's answer is not one video's to download from.
    String ch = "https://www.youtube.com/@kt"; YoutubeDL.script.add(new Object[] { 1, 0, "{\"id\": \"c\", \"_type\": \"playlist\", \"entries\": []}", "" }); KtVideo.info(ctx, ch, false, "", "f1", "1:100");
    ok("a channel asked for as a video is read flat, its first hundred", last().contains("--flat-playlist") && last().contains("--no-playlist") && String.join(" ", last()).contains("--playlist-items 1:100"), last());
    ok("…and its answer is not kept as a video's", KtVideo.freshInfo(ctx, KtVideo.infoId(ch, false, "")) == null, "");
    YoutubeDL.script.add(new Object[] { 1, 0, "{}", "" }); KtVideo.info(ctx, ch, true, "", "f2", "1; --exec"); ok("anything but a range is left out", !last().contains("--playlist-items"), last());
    // A run in a list's folder, a subtitle refused, split by chapters; an earlier list with --throttled-rate.
    String mp4 = new File(d, "قائمة/03 - T.mp4").getPath(); write(new File(mp4), new byte[10]);
    JSONObject m = new JSONObject().put("args", new JSONArray(l("-f", "b", "--throttled-rate", "100K", "--ignore-errors", "--write-subs", "--sub-langs", "en,ar", "-o", "قائمة/03 - %(title)s.%(ext)s")));
    YoutubeDL.script.add(new Object[] { 5, 0, "[download] Destination: " + d.getPath() + "/قائمة/03 - T.en.vtt\n[download] 100% of 1.00KiB\n[download] Destination: " + d.getPath() + "/قائمة/03 - T.f137-drc.mp4\n[download] 100.0% of 10.00MiB at 1.00MiB/s ETA 00:00\n[SplitChapters] Chapter 001; Destination: " + d.getPath() + "/قائمة/03 - T - 01 A.mp4\nKTFILE|" + mp4 + "\nKTSUB|en, ar|[\"" + d.getPath() + "/قائمة/03 - T.en.vtt\"]", "" });
    List<String> named = new ArrayList<>(); long[] top = { 0, Long.MAX_VALUE }; File out = KtVideo.run(ctx, "s1", "https://www.youtube.com/watch?v=s", d, m, (dn, t, s, f, det) -> { if (f != null) named.add(f); if (t > 0) top[1] = Math.min(top[1], t); });
    ok("the finished file keeps its list's folder", new File(mp4).equals(out), out);
    ok("--throttled-rate of an earlier list is left out", !last().contains("--throttled-rate") && !last().contains("100K") && last().contains("--ignore-errors"), last());
    ok("a subtitle is not the video: neither its name nor its size", !named.isEmpty() && named.stream().noneMatch(x -> x.endsWith(".vtt")) && named.get(0).startsWith("قائمة/") && top[1] == 10 * 1048576, named + " " + top[1]);
    ok("the subtitle refused is told, the split parts kept", "[\"ar\"]".equals(String.valueOf(m.optJSONArray("subsMissed"))) && String.valueOf(m.optJSONArray("parts")).contains("01 A.mp4") && !m.has("made"), m);
    // Only the missed ones again, beside the video, which is not asked for.
    YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: HTTP Error 429" }); List<String> left = KtVideo.subsAgain(ctx, "s1", "https://www.youtube.com/watch?v=s", d, m, "قائمة/03 - T.mp4"); String cmd = String.join(" ", last());
    ok("only the missing subtitle asked for, beside the video", cmd.contains("--skip-download") && cmd.contains("--sub-langs ar") && cmd.contains("-o قائمة/03 - T.%(ext)s") && !last().contains("-f") && left.equals(l("ar")), cmd + " " + left);
    write(new File(d, "قائمة/03 - T.ar.vtt"), new byte[3]); YoutubeDL.script.add(new Object[] { 5, 0, "", "" }); ok("…and once it is there, nothing is missing", KtVideo.subsAgain(ctx, "s1", "https://www.youtube.com/watch?v=s", d, m, "قائمة/03 - T.mp4").isEmpty(), "");
    // A whole list as one download: every file it finished is known.
    JSONObject w = new JSONObject().put("args", new JSONArray(l("-f", "b", "--yes-playlist"))); YoutubeDL.script.add(new Object[] { 5, 0, "KTFILE|" + d.getPath() + "/A.mp4\nKTSUB|en|[]\nKTFILE|" + d.getPath() + "/B.mp4\nKTSUB|en|[]", "" }); KtVideo.run(ctx, "s2", "https://www.youtube.com/playlist?list=w", d, w, (dn, t, s, f, det) -> {});
    ok("a whole list: every file it finished is known", "[\"A.mp4\",\"B.mp4\"]".equals(String.valueOf(w.optJSONArray("made"))) && !w.has("subsMissed"), w);
  }
  public static void main(String[] a) throws Exception { try { run(a); } catch (Throwable e) { e.printStackTrace(System.out); System.exit(1); } }
  static void run(String[] a) throws Exception {
    File root = java.nio.file.Files.createTempDirectory("ktv").toFile(); android.content.Context.root = root; File libs = new File(root, "lib"); libs.mkdirs(); android.content.Context.libs = libs.getPath();
    File y = new File(root, "nobackup/youtubedl-android/yt-dlp/yt-dlp"); com.sun.net.httpserver.HttpServer srv = serve(); KtYtdlp.BASE = "http://127.0.0.1:" + srv.getAddress().getPort() + "/latest"; KtYtdlp.NIGHTLY = "http://127.0.0.1:" + srv.getAddress().getPort() + "/nightly/latest"; YoutubeDL.file = y;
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
    YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: unable to download video data: HTTP Error 403: Forbidden" }); YoutubeDL.script.add(new Object[] { 5, 1, "", "ERROR: unable to download video data: HTTP Error 403: Forbidden" }); before = YoutubeDL.ran.size(); String why = null;
    try { KtVideo.run(ctx, "d4", "https://www.youtube.com/watch?v=r", dir, new JSONObject(), (d, t, s, f, det) -> {}); } catch (Exception e) { why = e.getMessage(); }
    ok("a 403 with nothing newer: read again once, then told as it is", why != null && why.contains("403") && YoutubeDL.ran.size() == before + 2 && nights == 0, why + " " + (YoutubeDL.ran.size() - before));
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
    for (int i = 0; i < 2; i++) { final String n = "p" + i; two[i] = new Thread(() -> { try { KtVideo.run(ctx, n, "https://www.youtube.com/watch?v=" + n, dir, new JSONObject(), (d, t, s, f, det) -> {}); went.incrementAndGet(); } catch (Exception e) { System.out.println("     " + n + ": " + e); } }); two[i].start(); Thread.sleep(50); } for (Thread t : two) t.join();
    ok("two failing together: both tried again with the newer one", went.get() == 2 && YoutubeDL.ran.size() == before + 4 && "2099.02.01".equals(KtYtdlp.versionOf(y)), went + " " + (YoutubeDL.ran.size() - before));
    keeper(ctx, y, dir); next(); archive(root); captions();
    ok("older or not, number by number", KtYtdlp.older("2026.9.30", "2026.10.1") && !KtYtdlp.older("2026.12.12", "2026.12.12") && KtYtdlp.older("2026.12.12", "2026.12.12.1"), "");
    files(ctx, root);
    if (a.length > 0) ok("a real yt-dlp file's version read", KtYtdlp.versionOf(new File(a[0])) != null, a[0]);
    srv.stop(0);
    System.out.println(fails == 0 ? "all passed" : fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
}
