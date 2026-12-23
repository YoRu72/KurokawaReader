import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class FileWorkT {
    static int bad = 0, n = 0;
    static void ok(String what, boolean v, Object got) { n++; System.out.println((v ? "ok   " : "FAIL ") + what + (v ? "" : " — " + got)); if (!v) bad++; }
    static final long MB = 1_000_000;
    static JSONObject ev(Object... kv) { JSONObject o = new JSONObject(); for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; }

    public static void main(String[] a) throws Exception {
        // --- the pace: transferpace.rs's table of moments
        KtPace p = new KtPace(); long[] t = p.tell(0, 0, 100 * MB); ok("one report says nothing", t[0] == -1 && t[1] == -1, Arrays.toString(t));
        t = p.tell(0.2, 2 * MB, 100 * MB); ok("nor do two close ones", t[0] == -1, Arrays.toString(t));
        for (int i = 2; i <= 50; i++) p.tell(i * 0.2, i * 2 * MB, 100 * MB);
        ok("a steady copy has its speed", Math.round(p.rate(10, KtPace.SPEED_SECS)) == 10 * MB, p.rate(10, KtPace.SPEED_SECS));
        KtPace q = new KtPace(); for (int i = 0; i <= 25; i++) q.push(i * 0.2, i * 2 * MB); ok("and its time left", Math.round(q.left(5, 50 * MB)) == 5, q.left(5, 50 * MB));
        KtPace s = new KtPace(); int said = 0; long[] last = { -1, -1 }; for (int i = 0; i <= 50; i++) { long[] now = s.tell(i * 0.2, i * MB + (i % 3) * 200_000, 1000 * MB); if (!Arrays.equals(now, last)) { said++; last = now; } }
        ok("what is told stands for a second", said <= 11 && last[0] > 0 && last[1] > 0, said);
        KtPace z = new KtPace(); for (int i = 0; i <= 20; i++) z.push(i * 0.2, i * 2 * MB); ok("a silence is a stop", z.rate(30, 5) == 0 && z.left(60, MB) == -1, z.rate(30, 5));
        z.rest(); z.push(100, 40 * MB); ok("a question's wait is not in it", z.rate(100, 5) == -1, z.rate(100, 5)); z.push(101, 50 * MB); ok("and the speed starts anew after it", z.rate(101, 5) == 10 * MB, z.rate(101, 5));
        KtPace b = new KtPace(); b.push(0, 0); b.push(5, 50 * MB); b.push(4, 60 * MB); ok("a clock that goes back is not heard", b.rate(5, 5) == 10 * MB, b.rate(5, 5)); b.push(6, 0); ok("a counter that starts again starts the average again", b.rate(6, 5) == -1, b.rate(6, 5));
        t = b.tell(7, MB, 0); ok("no total, no time left", t[0] == MB && t[1] == -1, Arrays.toString(t));

        // --- the notification's words
        List<KtFileWork.Ended> ends = new ArrayList<>(); KtFileWork.shown = (e) -> { if (e != null) ends.add(e); };
        ok("nothing under way: nothing to show", KtFileWork.note("en") == null && !KtFileWork.any(), null);
        boolean[] stopped = { false }; KtFileWork.begin("j1", "copy", () -> stopped[0] = true);
        KtFileWork.Note x = KtFileWork.note("en"); ok("just begun: its name, no numbers", x.title.equals("Copying files") && x.text.isEmpty() && x.pct == -1 && x.cancel.equals("Cancel"), x.title + "|" + x.text + "|" + x.pct);
        JSONObject e = null; for (int i = 0; i <= 20; i++) { e = ev("id", "j1", "status", "progress", "done", i * 1048576L * 2, "total", 1048576L * 400, "files", i, "ofFiles", 200); KtFileWork.paced("j1", e, 1000 + i * 200); }
        ok("the page's event carries speed and time left", e.optLong("speed") == 10 * 1048576L && e.optLong("eta") == 36, e);
        x = KtFileWork.note("en"); ok("how far, how fast, how long", plain(x.text).equals("40 MB / 400 MB · 10 MB/s · 36 s left") && x.pct == 10, plain(x.text) + " " + x.pct);
        x = KtFileWork.note("ar"); ok("in Arabic", x.title.equals("نسخ الملفات") && plain(x.text).equals("40 MB / 400 MB · 10 MB/ث · بقي 36 ث"), x.title + "|" + plain(x.text));
        for (String l : new String[] { "ar", "ja", "ko", "zh" }) for (String k : new String[] { "copy", "move", "delete", "extract", "pack", "test", "lock", "unlock", "download", "upload", "analyze", "duplicates", "check" }) if (KtFileWork.kind(k, l).equals(KtFileWork.kind(k, "en"))) ok("«" + k + "» in " + l, false, null);
        KtFileWork.begin("arc", "extract", () -> { }); KtFileWork.paced("arc", ev("done", 0L, "total", 1048576L * 400), 5000);
        x = KtFileWork.note("en"); ok("two jobs: one line for both", x.title.equals("2 file jobs") && x.pct == 5 && x.cancel.equals("Cancel all"), x.title + " " + x.pct);
        KtFileWork.stopAll(); ok("Cancel reaches the job", stopped[0], null); KtFileWork.end("arc", "cancelled", 0, 0);
        List<JSONObject> heard = new ArrayList<>(); KtFileJobs.Events w = KtFileWork.watch("j1", heard::add);
        w.on(ev("id", "j1", "status", "conflict")); x = KtFileWork.note("en"); ok("a name taken: it waits for the reader", x.asking && x.text.equals("Waiting for your answer") && heard.size() == 1, x.text);
        w.on(ev("id", "j1", "status", "done", "files", 200, "failed", new JSONArray().put("a: why"))); ok("its end is the end", !KtFileWork.any() && heard.size() == 2, KtFileWork.any());
        int was = ends.size(); KtFileWork.end("j1", "failed", 0, 0); ok("an end said twice is one", ends.size() == was && ends.get(was - 1).status.equals("done") && ends.get(was - 1).failed == 1, ends.size());
        ok("a short job's end is not told", KtFileWork.finished(ends.get(was - 1), "en") == null, null);
        String[] f = KtFileWork.finished(new KtFileWork.Ended("move", "done", 60000, 1200, 0), "en"); ok("a long one's is", f[0].equals("Moving files finished") && f[1].equals("1,200 files"), Arrays.toString(f));
        f = KtFileWork.finished(new KtFileWork.Ended("copy", "done", 60000, 1200, 3), "ar"); ok("with what was not done", f[0].equals("اكتمل نسخ الملفات مع أخطاء") && f[1].equals("لم يكتمل: 3"), Arrays.toString(f));
        KtFileWork.begin("h", "check", null); KtFileWork.stopAll(); ok("a check of a file offers no Cancel", KtFileWork.note("en").cancel == null, null); KtFileWork.end("h", "done", 0, 0);
        ok("a cancelled one is not", KtFileWork.finished(new KtFileWork.Ended("copy", "cancelled", 60000, 5, 0), "en") == null, null);

        // --- a real job through it: the events of KtFileJobs, unchanged but for the two numbers
        File d = java.nio.file.Files.createTempDirectory("fw").toFile(); File from = new File(d, "a.bin"), to = new File(d, "to"); to.mkdirs(); java.nio.file.Files.write(from.toPath(), new byte[3_000_000]);
        heard.clear(); KtFileWork.begin("real", "copy", () -> { }); KtFileJobs.run("real", "copy", Arrays.asList(from), to, "ask", KtFileWork.watch("real", heard::add));
        ok("a copy ends and is let go", heard.get(heard.size() - 1).optString("status").equals("done") && new File(to, "a.bin").length() == 3_000_000 && !KtFileWork.any(), heard);
        System.out.println(bad == 0 ? n + " ok" : bad + " failed of " + n); System.exit(bad == 0 ? 0 : 1);
    }
    static String plain(String s) { return s.replaceAll("[\\u2066-\\u2069]", ""); }
}
