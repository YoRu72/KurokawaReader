import org.json.JSONObject;
/** KtHanded: what the page gets each time it asks (takePlay) — nothing, «coming» with the name, the video once. */
public class HandedT {
  static int bad = 0;
  static void ok(String n, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + n); if (!c) bad++; }
  static JSONObject take() { return new JSONObject(KtHanded.take()); }
  public static void main(String[] a) {
    ok("nothing handed in: {}", take().length() == 0);
    KtHanded.soon("Lantern \"Grove\" 01.mkv");
    JSONObject w = take(); ok("announced: waiting, its name (quoted safely), an id", w.optBoolean("waiting") && w.optString("name").equals("Lantern \"Grove\" 01.mkv") && w.optInt("id") == 1);
    ok("still waiting when asked again (a cold start's page asks before the engine is up)", take().optBoolean("waiting"));
    KtHanded.ready("{\"url\":\"http://127.0.0.1:1/v\",\"name\":\"v.mkv\",\"position\":12.5}");
    JSONObject p = take(); ok("ready: the video, same id", p.has("play") && p.getJSONObject("play").getString("url").equals("http://127.0.0.1:1/v") && p.getJSONObject("play").getDouble("position") == 12.5 && p.optInt("id") == 1 && !p.has("waiting"));
    ok("taken once: then {}", take().length() == 0);
    KtHanded.ready("{\"url\":\"u\"}"); ok("ready without an announcement (a renderer reload): still handed", take().has("play"));
    KtHanded.soon("a"); KtHanded.ready("{\"url\":\"a\"}"); KtHanded.soon("b");
    JSONObject n = take(); ok("a newer hand-over replaces one not taken yet", n.optBoolean("waiting") && n.optString("name").equals("b") && n.optInt("id") == 3);
    KtHanded.gone(); ok("given up: {} (the page closes its opening screen)", take().length() == 0);
    KtHanded.soon(null); ok("no name: an empty one", take().optString("name", "x").equals(""));
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
