import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** The phone's own look at followed channels against the page's table (tests/data/follow.json; tests/videofollow.cjs reads the same). */
public class FollowT {
    static int pass = 0, fail = 0;
    static void ok(String n, boolean c, Object x) { if (c) pass++; else { fail++; System.out.println("FAIL " + n + " " + x); } }
    public static void main(String[] a) throws Exception {
        JSONArray l = new JSONArray(new String(Files.readAllBytes(Paths.get(a[0])), StandardCharsets.UTF_8));
        for (int i = 0; i < l.length(); i++) {
            JSONObject c = l.getJSONObject(i); List<String> got = new ArrayList<>(), want = new ArrayList<>(); for (JSONObject x : KtFollowRules.fresh(c.getJSONObject("answer"), c, null)) got.add(x.getString("k")); JSONArray w = c.getJSONArray("fresh"); for (int j = 0; j < w.length(); j++) want.add(w.getString(j)); ok(c.getString("name"), got.equals(want), got + " for " + want);
        }
        JSONObject c = l.getJSONObject(0); ok("told once already: not again", KtFollowRules.fresh(c.getJSONObject("answer"), c, new JSONArray().put("n1")).isEmpty(), "");
        JSONObject x = KtFollowRules.fresh(c.getJSONObject("answer"), c, null).get(0); ok("what the page needs of it", x.getString("url").endsWith("v=n1") && x.getString("site").equals("Youtube") && x.getString("title").equals("T n1"), x);
        JSONArray f = new JSONArray(); long now = 1_800_000_000_000L, h = 3_600_000L; for (Object[] y : new Object[][] { { "late", 30 }, { "soon", 2 }, { "later", 40 }, { "new", 13 } }) f.put(new JSONObject().put("id", y[0]).put("every", 720).put("asked", now - ((Integer) y[1]) * h));
        List<String> due = new ArrayList<>(); for (JSONObject y : KtFollowRules.due(f, new JSONObject(), now, 2)) due.add(y.getString("id")); ok("the longest unasked first, no more than so many", due.equals(Arrays.asList("later", "late")), due);
        due.clear(); for (JSONObject y : KtFollowRules.due(f, new JSONObject().put("v:later", now - h), now, 9)) due.add(y.getString("id")); ok("one the phone asked itself is left", due.equals(Arrays.asList("late", "new")), due);
        // The words of the one notice, and what joins it.
        JSONObject W = new JSONObject().put("videos", "New videos: {n}").put("comma", ", ").put("digits", "0123456789"); List<String> one = Arrays.asList("Chan");
        ok("one: whose it is, and its name", KtLookRules.videos(1, "Hello", one, W).equals("\u2068Chan\u2069 · \u2068Hello\u2069"), KtLookRules.videos(1, "Hello", one, W)); ok("more: how many, of which channels", KtLookRules.videos(7, "", Arrays.asList("A", "B", "C", "D"), W).equals("New videos: 7 · \u2068A\u2069, \u2068B\u2069, \u2068C\u2069…"), KtLookRules.videos(7, "", Arrays.asList("A", "B", "C", "D"), W));
        JSONObject n1 = KtLookRules.videoNote(Arrays.asList(new JSONObject().put("id", "videos.1").put("title", "New videos").put("from", "A").put("at", 5).put("items", new JSONArray().put(new JSONObject().put("title", "x").put("thumb", "https://i.test/1.jpg")))), W), n2 = new JSONObject(n1.toString()).put("chs", new JSONArray().put("B")).put("count", 2); JSONObject j = KtLookRules.join(n1, n2, W);
        ok("new ones join the notice that stands", j.getInt("count") == 3 && j.getString("text").equals("New videos: 3 · \u2068B\u2069, \u2068A\u2069") && n1.getString("pic").endsWith("1.jpg"), j);
        System.out.println("\n" + pass + " passed, " + fail + " failed"); if (fail > 0) System.exit(1);
    }
}
