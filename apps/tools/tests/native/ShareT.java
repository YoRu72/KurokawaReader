// KtShareServer, «Share over Wi-Fi» of the phone: the rules on the same cases as sharelogic.rs's tests, then the server
// itself over real sockets. «serve <folder> <page.html>» keeps one running for tests/wifisend.cjs's browser.
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;
import java.util.zip.*;
public class ShareT {
  static int fails = 0;
  static void ok(String n, boolean c) { if (!c) { fails++; System.out.println("FAIL " + n); } }
  static void eq(String n, Object got, Object want) { if (!String.valueOf(want).equals(String.valueOf(got))) { fails++; System.out.println("FAIL " + n + ": " + got + " != " + want); } }
  static final String K = "a1b2c3d4e5f6"; static final String[] U = { "B", "KB", "MB", "GB", "TB" };
  static String at(String rest) { return Arrays.toString(KtShareServer.route("/" + K + rest, K, 2)); }
  static String r(int kind, int n) { return "[" + kind + ", " + n + "]"; }
  static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }

  static void rules() {
    eq("page", at("/") + at("/index.html") + at("/?x=1"), r(2, 0) + r(2, 0) + r(2, 0)); eq("slash", at(""), r(1, 0)); eq("state, upload, zip", at("/s") + at("/u?name=a") + at("/z/All.zip"), r(6, 0) + r(7, 0) + r(5, 0));
    eq("files", at("/d/1/x%20y.mkv?z") + at("/v/0/a.mp4") + at("/d/0/D/a.mp4"), r(3, 1) + r(4, 0) + r(3, 0));
    for (String bad : new String[] { "/d/2/x", "/d/0", "/d//x", "/d/-1/x", "/d/+1/x", "/d/99999999999999999999/x", "/../../etc/passwd", "/d/0/..%2F..%2Fsecret", "/d/%2e%2e/x", "/d/0\\..\\x", "/z", "/z/a/b", "/s/x", "/x", "/v/a/b" }) eq("refused " + bad, at(bad), r(8, 0));
    for (String[] t : new String[][] { { "/a1b2c3d4e5f7/", K }, { "//", "" }, { "/", K }, { "/" + K + "/d/0/a%00b", K }, { "/" + K + "/d/0/%zz", K } }) eq("not there " + t[0], Arrays.toString(KtShareServer.route(t[0], t[1], 2)), r(0, 0));
    eq("query", KtShareServer.query("/k/u?name=a%20%22b%22.mkv&x=1", "name"), "a \"b\".mkv"); ok("no query", KtShareServer.query("/k/u", "name") == null && KtShareServer.query("/k/u?name=%zz", "name") == null);
    List<String> l = Arrays.asList("a<b>&\"c'.mkv", "مسلسل/الحلقة «1» {{size}}.mp4", "p.png"); long[] z = { 1536, 5, 5L << 30 };
    String t = "{{count}}|{{total}}|{{up}}|<!--many-->{{zip}}<!--/many-->|<!--row-->[{{i}} <!--dir-->({{dir}})<!--/dir-->{{name}} {{size}} {{get}}<!--play--> P:{{view}}<!--/play--><!--open--> O:{{view}}<!--/open-->]<!--/row-->|{{count}}";
    String p = KtShareServer.page(t, l, z, U, true);
    ok("page start " + p, p.startsWith("3|5.0 GB|1|z/Kurokawa.zip|[0 a&lt;b&gt;&amp;&quot;c&#39;.mkv 1.5 KB d/0/a%3Cb%3E%26%22c&#39;.mkv]")); ok("a name is not read as a mark " + p, p.contains("[1 (مسلسل)الحلقة «1» {{size}}.mp4 5 B d/1/%D8%A7"));
    ok("play and open " + p, p.contains(" P:v/1/") && p.contains(" O:v/2/p.png]") && !p.contains("P:v/0") && p.endsWith("|3"));
    ok("one file", KtShareServer.page(t, l.subList(0, 1), new long[] { 1536 }, U, false).startsWith("1|1.5 KB|0||[")); ok("the plain page", KtShareServer.page(KtShareServer.PLAIN, l, z, U, false).contains("href='d/0/"));
    eq("sizes", KtShareServer.sizeText(1000, U) + KtShareServer.sizeText(150L << 20, U), "1000 B150 MB");
    StringBuilder s = new StringBuilder(); for (String n : new String[] { "D.x/a.MP4", "a.mkv", "mp4", "x/.png", "a.svg", "a.html" }) s.append(KtShareServer.shownAs(n)).append(';'); eq("shown", s, "play;;;;;;");
    String[][] kept = { { "a.mkv", "a.mkv" }, { "..", "file" }, { "../../etc/passwd", "passwd" }, { "..\\..\\boot.ini", "boot.ini" }, { "C:\\x\\a.txt", "a.txt" }, { "a/", "file" }, { "", "file" }, { ".nomedia", "nomedia" }, { "...", "file" },
      { "حلقة \"1\".mkv", "حلقة _1_.mkv" }, { "a:b?.mkv", "a_b_.mkv" }, { "nul.txt", "_nul.txt" }, { "a\u202egpj.exe", "agpj.exe" }, { "a\u0001b", "a_b" }, { "x. ", "x_" } };
    for (String[] c : kept) eq("kept " + c[0], KtShareServer.keptName(c[0]), c[1]);
    StringBuilder ll = new StringBuilder(); for (int i = 0; i < 400; i++) ll.append('ص'); String lk = KtShareServer.keptName(ll + ".mkv"); int lb = lk.getBytes(StandardCharsets.UTF_8).length; ok("a long name " + lb, lk.endsWith("ص.mkv") && lb >= 230 && lb <= 239);
    eq("numbered", KtShareServer.numbered("a.b.mkv", 2) + KtShareServer.numbered("a", 3) + KtShareServer.numbered(".x", 2), "a.b (2).mkva (3).x (2)");
    eq("names in the ZIP", KtShareServer.zipNames(Arrays.asList("a.mkv", "A.mkv", "a.mkv", "D/a.mkv", "D/../x?.mkv", "/", "D/a (2).mkv", "D/a.mkv")), "[a.mkv, A (2).mkv, a (3).mkv, D/a.mkv, D/x_.mkv, file, D/a (2).mkv, D/a (3).mkv]");
    eq("the ZIP's name", KtShareServer.zipName(Arrays.asList("D/a", "D/b")) + KtShareServer.zipName(Arrays.asList("D/a", "E/b")) + KtShareServer.zipName(Arrays.asList("D/a", "b")) + KtShareServer.zipName(Arrays.asList("a")), "D.zipKurokawa.zipKurokawa.zipKurokawa.zip");
    TimeZone utc = TimeZone.getTimeZone("UTC"); eq("time", KtShareServer.dosTime(1798033201000L, utc), (46 << 25) | (12 << 21) | (23 << 16) | (13 << 11) | (40 << 5)); eq("before 1980", KtShareServer.dosTime(0, utc), (1 << 21) | (1 << 16));
    long B = KtShareServer.BIG; List<KtShareServer.ZipFile> zs = Arrays.asList(new KtShareServer.ZipFile("a", B - 1, 0), new KtShareServer.ZipFile("ب", B, 0), new KtShareServer.ZipFile("c", 3, 0));
    long total = KtShareServer.zipPlan(zs); eq("places", zs.get(1).at, 31 + B - 1 + 16); eq("the plan", total, zs.get(2).at + 31 + 3 + 16 + 47 + 76 + 59 + 98);
    // (Read by tests/wifisend.cjs beside the Rust's.)
    Object[][] rec = { { "a.mkv", 5L, 0L }, { "مسلسل/1.mkv", B - 1, 9L }, { "b", B, 7L }, { "c", 9L << 32, 5L << 32 }, { "d", 1L, B } };
    for (Object[] c : rec) { KtShareServer.ZipFile f = new KtShareServer.ZipFile((String) c[0], (Long) c[1], 0x5d971234); f.crc = 0xfedcba98; f.at = (Long) c[2]; System.out.println("REC " + hex(KtShareServer.zipHead(f)) + " " + hex(KtShareServer.zipAfter(f)) + " " + hex(KtShareServer.zipLine(f))); }
    for (long[] c : new long[][] { { 3, 100, 200 }, { 0xffff, 1, 1 }, { 2, 5, B }, { 70000, 6L << 32, 7L << 32 } }) System.out.println("REC " + hex(KtShareServer.zipEnd(c[0], c[1], c[2])));
  }

  /** One request, by hand: { status, head, body }. */
  static Object[] ask(int port, String method, String path, String more, byte[] body) throws IOException {
    try (Socket s = new Socket("127.0.0.1", port)) {
      s.setSoTimeout(8000); OutputStream o = s.getOutputStream(); o.write((method + " " + path + " HTTP/1.1\r\nHost: x\r\n" + more + "\r\n").getBytes(StandardCharsets.UTF_8)); if (body != null) o.write(body); o.flush();
      ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] x = new byte[65536]; int n; try { while ((n = s.getInputStream().read(x)) > 0) b.write(x, 0, n); } catch (SocketException e) { /* reset after the answer */ }
      byte[] all = b.toByteArray(); int i = 0; while (i + 3 < all.length && !(all[i] == 13 && all[i + 1] == 10 && all[i + 2] == 13 && all[i + 3] == 10)) i++;
      String head = new String(all, 0, Math.min(all.length, i), StandardCharsets.UTF_8); return new Object[] { head.isEmpty() ? 0 : Integer.parseInt(head.split(" ")[1]), head, i + 4 <= all.length ? Arrays.copyOfRange(all, i + 4, all.length) : new byte[0] };
    }
  }
  static String str(Object b) { return new String((byte[]) b, StandardCharsets.UTF_8); }
  static File file(File dir, String name, String text) throws IOException { File f = new File(dir, name); f.getParentFile().mkdirs(); Files.write(f.toPath(), text.getBytes(StandardCharsets.UTF_8)); return f; }

  static void server() throws Exception {
    File d = Files.createTempDirectory("share").toFile(), got = new File(d, "got"); file(d, "S/1.mp4", "0123456789"); file(d, "S/sub/ن \"٢\".mkv", "second"); file(d, "S/.hidden", "no"); File q = file(d, "a <b> & 'c'.txt", "text"); File gone = file(d, "gone.txt", "x");
    try { Files.createSymbolicLink(new File(d, "S/out").toPath(), new File(d, "gone.txt").toPath()); } catch (IOException | UnsupportedOperationException ignored) { }
    List<KtShareServer.Src> src = new ArrayList<>(); KtShareServer.collect(new File(d, "S"), "S", src, 0); KtShareServer.collect(q, q.getName(), src, 0); KtShareServer.collect(gone, "gone.txt", src, 0);
    List<String> labels = new ArrayList<>(); for (KtShareServer.Src s : src) labels.add(s.label); eq("a folder's files, not the hidden one nor the link", labels, "[S/1.mp4, S/sub/ن \"٢\".mkv, a <b> & 'c'.txt, gone.txt]");
    KtShareServer v = new KtShareServer(src, 60000); v.into = got; int p = v.port(); String k = "/" + v.key; ok("the key", v.key.matches("[0-9a-f]{12}")); gone.delete();
    Object[] a = ask(p, "GET", k + "/", "", null); ok("the page", a[0].equals(200) && str(a[2]).contains("a &lt;b&gt; &amp; &#39;c&#39;.txt") && !str(a[2]).contains("<b>") && ((String) a[1]).contains("Content-Security-Policy: default-src 'none'"));
    eq("wrong key", ask(p, "GET", "/000000000000/", "", null)[0], 404); eq("no key", ask(p, "GET", "/", "", null)[0], 404); eq("the slash", ask(p, "GET", k, "", null)[0], 302); eq("out of the list", ask(p, "GET", k + "/d/9/x", "", null)[0], 404); eq("up", ask(p, "GET", k + "/d/0/../../x", "", null)[0], 404);
    a = ask(p, "GET", k + "/d/0/1.mp4", "", null); ok("a file " + a[1], a[0].equals(200) && str(a[2]).equals("0123456789") && ((String) a[1]).contains("Content-Disposition: attachment") && ((String) a[1]).contains("application/octet-stream"));
    a = ask(p, "GET", k + "/v/0/1.mp4", "Range: bytes=2-4\r\n", null); ok("a part, shown " + a[1], a[0].equals(206) && str(a[2]).equals("234") && ((String) a[1]).contains("Content-Type: video/mp4") && ((String) a[1]).contains("inline") && ((String) a[1]).contains("bytes 2-4/10"));
    a = ask(p, "GET", k + "/v/2/x", "", null); ok("a text is never shown", ((String) a[1]).contains("attachment")); eq("past the end", ask(p, "GET", k + "/d/0/x", "Range: bytes=10-\r\n", null)[0], 416); eq("the last two", str(ask(p, "GET", k + "/d/0/x", "Range: bytes=-2\r\n", null)[2]), "89");
    a = ask(p, "HEAD", k + "/d/0/x", "", null); ok("only the head", a[0].equals(200) && ((byte[]) a[2]).length == 0 && ((String) a[1]).contains("Content-Length: 10")); eq("a file gone since", ask(p, "GET", k + "/d/3/gone.txt", "", null)[0], 404);
    a = ask(p, "GET", k + "/z/x.zip", "", null); byte[] zip = (byte[]) a[2]; ok("the ZIP's length told first", ((String) a[1]).contains("Content-Length: " + zip.length + "\r\n")); File zf = new File(d, "all.zip"); Files.write(zf.toPath(), zip);
    try (java.util.zip.ZipFile z = new java.util.zip.ZipFile(zf)) { StringBuilder s = new StringBuilder(); for (Enumeration<? extends ZipEntry> e = z.entries(); e.hasMoreElements(); ) { ZipEntry x = e.nextElement(); s.append(x.getName()).append('=').append(new String(z.getInputStream(x).readAllBytes(), StandardCharsets.UTF_8)).append(';'); } eq("listed back", s, "S/1.mp4=0123456789;S/sub/ن _٢_.mkv=second;a _b_ & 'c'.txt=text;"); }
    String keep = System.getProperty("keepZip"); if (keep != null) Files.write(new File(keep).toPath(), zip);
    // Sending back: off, on, and off again.
    byte[] body = "hello".getBytes(StandardCharsets.UTF_8); String len = "Content-Length: 5\r\n";
    eq("refused when off", ask(p, "POST", k + "/u?name=a.txt", len, body)[0], 403); ok("nothing kept", !got.exists()); eq("state", str(ask(p, "GET", k + "/s", "", null)[2]), "{\"up\":false,\"n\":4}");
    v.upload = true; eq("state on", str(ask(p, "GET", k + "/s", "", null)[2]), "{\"up\":true,\"n\":4}"); eq("not with GET", ask(p, "GET", k + "/u?name=a.txt", "", null)[0], 405); eq("no POST to a file", ask(p, "POST", k + "/d/0/x", len, body)[0], 405);
    eq("no length", ask(p, "POST", k + "/u?name=a.txt", "", null)[0], 411); eq("too much", ask(p, "POST", k + "/u?name=a.txt", "Content-Length: 999999999999999\r\n", null)[0], 507); eq("no key, no file", ask(p, "POST", "/x/u?name=a.txt", len, body)[0], 404);
    final List<String> told = Collections.synchronizedList(new ArrayList<>()); v.kept = f -> told.add(f.getName());
    for (String n : new String[] { "..%2F..%2Fup.txt", "up.txt", "%D8%A3%20%22%D8%A8%22.txt", "..", "" }) eq("kept " + n, ask(p, "POST", k + "/u?name=" + n, len, body)[0], 200);
    String[] in = got.list(); Arrays.sort(in); eq("in the folder, each by its own name", Arrays.toString(in), "[file, file (2), up (2).txt, up.txt, أ _ب_.txt]"); eq("told", told.size(), 5); ok("nothing beside it", !new File(d, "up.txt").exists()); eq("whole", new String(Files.readAllBytes(new File(got, "up (2).txt").toPath())), "hello");
    try (Socket s = new Socket("127.0.0.1", p)) { s.getOutputStream().write(("POST " + k + "/u?name=cut.txt HTTP/1.1\r\nContent-Length: 50\r\n\r\nhalf").getBytes()); } Thread.sleep(300); eq("a broken one leaves nothing", got.list().length, 5);
    v.upload = false; eq("off again", ask(p, "POST", k + "/u?name=a.txt", len, body)[0], 403); ok("counted " + v.receivedBytes(), v.gotFiles() == 5 && v.receivedBytes() >= 25 && v.sentBytes() >= 10 + 3 + 4 + 2 + 20 && v.guestCount() == 1);
    v.add(Collections.singletonList(new KtShareServer.OfFile(q, "more.txt"))); ok("one more, the same address", v.count() == 5 && str(ask(p, "GET", k + "/d/4/more.txt", "", null)[2]).equals("text"));
    v.stop(); ok("stopped", !v.running() && !v.endedIdle()); Thread.sleep(300); try { ask(p, "GET", k + "/", "", null); ok("nobody answers any more", false); } catch (IOException e) { /* so it is */ }
    // Idle: asking after the state does not keep it going, a file does.
    KtShareServer w = new KtShareServer(Collections.singletonList(new KtShareServer.OfFile(q, "a.txt")), 900); long t = System.nanoTime(); for (int i = 0; i < 4; i++) { Thread.sleep(200); ask(w.port(), "GET", "/" + w.key + "/d/0/a", "", null); } ok("still there", w.running());
    try { for (int i = 0; i < 12; i++) { Thread.sleep(200); ask(w.port(), "GET", "/" + w.key + "/s", "", null); } } catch (IOException e) { /* ended */ } ok("ended by itself after " + (System.nanoTime() - t) / 1000000, !w.running() && w.endedIdle());
    try (java.util.stream.Stream<java.nio.file.Path> all = Files.walk(d.toPath())) { all.sorted(Comparator.reverseOrder()).forEach(x -> x.toFile().delete()); }
  }

  public static void main(String[] a) throws Exception {
    if (a.length > 2 && a[0].equals("serve")) {
      List<KtShareServer.Src> src = new ArrayList<>(); File[] l = new File(a[1]).listFiles(); Arrays.sort(l); for (File f : l) KtShareServer.collect(f, f.getName(), src, 0);
      KtShareServer v = new KtShareServer(src, 600000); v.into = new File(a[1] + "-got"); System.out.println("http://127.0.0.1:" + v.port() + "/" + v.key + "/"); BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
      v.page = new String(Files.readAllBytes(new File(a[2]).toPath()), StandardCharsets.UTF_8);
      for (String c; (c = in.readLine()) != null; ) { if (c.startsWith("up ")) v.upload = c.endsWith("on"); else if (c.startsWith("units ")) v.units = c.substring(6).split(" "); else if (c.startsWith("page ")) v.page = new String(Files.readAllBytes(new File(c.substring(5)).toPath()), StandardCharsets.UTF_8); else if (c.equals("stop")) break; System.out.println("ok"); }
      v.stop(); return;
    }
    rules(); server(); System.out.println(fails == 0 ? "share: ok" : "share: " + fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
}
