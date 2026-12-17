import java.nio.file.*;
// KtRangePlan (KtStream /remote: a network storage's video read from where mpv seeks) on a JVM: the player's Range
// header against the file's size → 200, 206 with the right bytes, 416 past the end; the head it writes; and KtStream,
// KtPlugin and KtRemote wired to it (a signed /remote address, a connection of its own per request).
public class RangePlanT {
  static int bad = 0;
  static void check(String what, boolean ok) { System.out.println((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; }
  static boolean is(long[] p, long s, long a, long b) { return p[0] == s && p[1] == a && p[2] == b; }
  public static void main(String[] a) throws Exception {
    check("no Range: the whole file", is(KtRangePlan.plan(null, 1000), 200, 0, 999));
    check("bytes=0-: 206 of all of it", is(KtRangePlan.plan("bytes=0-", 1000), 206, 0, 999));
    check("bytes=500-: from the seek to the end", is(KtRangePlan.plan("bytes=500-", 1000), 206, 500, 999));
    check("bytes=100-199: that part", is(KtRangePlan.plan("bytes=100-199", 1000), 206, 100, 199));
    check("an end past the file: cut to its last byte", is(KtRangePlan.plan("bytes=900-5000", 1000), 206, 900, 999));
    check("bytes=-100: the last hundred", is(KtRangePlan.plan("bytes=-100", 1000), 206, 900, 999));
    check("a start past the end: 416", KtRangePlan.plan("bytes=1000-", 1000)[0] == 416);
    check("an end before the start: 416", KtRangePlan.plan("bytes=50-10", 1000)[0] == 416);
    check("rubbish: the whole file", is(KtRangePlan.plan("pages=3", 1000), 200, 0, 999));
    check("size unknown: 200 from the start asked, no length", is(KtRangePlan.plan("bytes=300-", -1), 200, 300, -1));
    String h = KtRangePlan.head(KtRangePlan.plan("bytes=100-199", 1000), 1000, "video/mp4");
    check("206 head: Content-Range, length 100, ranges, CORS", h.startsWith("HTTP/1.1 206") && h.contains("Content-Range: bytes 100-199/1000") && h.contains("Content-Length: 100") && h.contains("Accept-Ranges: bytes") && h.contains("Access-Control-Allow-Origin: *") && h.endsWith("\r\n\r\n"));
    String h2 = KtRangePlan.head(KtRangePlan.plan("bytes=300-", -1), -1, "video/x-matroska");
    check("size unknown: no Content-Length", h2.startsWith("HTTP/1.1 200") && !h2.contains("Content-Length"));
    check("416 head: the size told", KtRangePlan.head(KtRangePlan.plan("bytes=2000-", 1000), 1000, "video/mp4").contains("bytes */1000"));
    String stream = new String(Files.readAllBytes(Paths.get(a[0])), "UTF-8"), plugin = new String(Files.readAllBytes(Paths.get(a[1])), "UTF-8"), remote = new String(Files.readAllBytes(Paths.get(a[2])), "UTF-8");
    check("KtStream routes /remote to its handler", stream.contains("path.startsWith(\"/remote?\")) { remote(path"));
    check("/remote is signed over the connection and the path", stream.contains("sign(what, e)") && stream.contains("signed(conn + \"\\n\" + rp, q)"));
    check("/remote plans with KtRangePlan and reads from the offset", stream.contains("KtRangePlan.plan(range, size)") && stream.contains("c.read(rp, plan[1])"));
    check("/remote opens a connection of its own and closes it", stream.contains("KtRemote.fresh(engine.context(), conn)") && stream.contains("finally { if (c != null) c.close(); }"));
    check("KtRemote.fresh is not cached (client() caches it)", remote.contains("static Client fresh(Context ctx, String id)") && remote.contains("c = fresh(ctx, id);\n        OPEN.put(id, c);"));
    check("KtPlugin.remoteStreamUrl and systemAccent", plugin.contains("public void remoteStreamUrl(PluginCall call)") && plugin.contains("remoteUrl(call.getString(\"id\"") && plugin.contains("system_accent1_500"));
    System.out.println(bad == 0 ? "all ok" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
