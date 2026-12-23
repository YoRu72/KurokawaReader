import java.io.*; import java.nio.charset.StandardCharsets; import java.nio.file.*; import java.util.*; import java.util.concurrent.atomic.AtomicBoolean; import org.json.*;
/** The analyzer's walk (Android/media counted, only Android/data and Android/obb left out; a folder counts all that lies
 *  below it), the doubles asked for apart, the search (Arabic letters folded as the page folds them, stopped when told),
 *  and the editor's save: the old file is there until the new one is whole. */
public class FileWalkT {
  static int fails = 0; static void ok(String what, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + what); if (!c) fails++; }
  static File mk(File d, String rel, int size) throws IOException { File f = new File(d, rel); f.getParentFile().mkdirs(); byte[] b = new byte[size]; new Random(rel.hashCode()).nextBytes(b); Files.write(f.toPath(), b); return f; }
  static String read(File f) { try { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); } catch (IOException e) { return null; } }
  static JSONObject of(JSONArray a, String k, String v) { for (int i = 0; i < a.length(); i++) if (a.getJSONObject(i).optString(k).equals(v)) return a.getJSONObject(i); return null; }
  static Set<String> names(JSONArray a) { Set<String> s = new TreeSet<>(); for (int i = 0; i < a.length(); i++) s.add(a.getJSONObject(i).optString("name")); return s; }
  static void del(File f) { if (f.isDirectory() && !Files.isSymbolicLink(f.toPath())) for (File c : f.listFiles()) del(c); f.delete(); }

  public static void main(String[] a) throws Exception {
    File s = Files.createTempDirectory("ktwalk").toFile();
    // ---- the report
    mk(s, "Android/media/com.chat/Media/Images/photo.jpg", 300_000); mk(s, "Android/data/com.app/files/cache.bin", 900_000); mk(s, "Android/obb/com.game/main.obb", 800_000); mk(s, "Android/note.txt", 10);
    mk(s, "Deep/a/b/c/d/e/film.mkv", 700_000); mk(s, "Deep/a/song.mp3", 50_000); mk(s, "Backup/Android/data/kept.zip", 40_000); mk(s, "DCIM/Screenshots/one.png", 1000); mk(s, "x.apk", 2000); mk(s, "half.ktpart", 30);
    Files.createSymbolicLink(new File(s, "Deep/loop").toPath(), s.toPath());
    File o = mk(s, "old.iso", 2_000_000); o.setLastModified(System.currentTimeMillis() - 800L * 86400000);
    JSONObject r = KtFileWalk.analyze(s, new AtomicBoolean(), null); JSONArray f = r.getJSONArray("folders");
    ok("Android/media is counted, Android/data and Android/obb are not", of(r.getJSONArray("largest"), "name", "photo.jpg") != null && of(r.getJSONArray("largest"), "name", "cache.bin") == null && of(r.getJSONArray("largest"), "name", "main.obb") == null);
    ok("a folder of that name inside a backup is", of(r.getJSONArray("largest"), "name", "kept.zip") != null);
    ok("a folder counts all below it, however deep", of(f, "path", s.getPath() + "/Deep").getLong("size") == 750_000 && of(f, "path", s.getPath() + "/Deep").getLong("count") == 2 && of(f, "path", s.getPath() + "/Deep/a/b/c/d/e").getLong("size") == 700_000);
    ok("the storage itself is no row of its own folders", of(f, "path", s.getPath()) == null);
    ok("a link is not followed (a loop ends)", r.getLong("files") == 9);
    ok("the total is the sum of the kinds", r.getLong("total") == sum(r.getJSONArray("kinds")) && r.getLong("total") == 300_000 + 10 + 700_000 + 50_000 + 40_000 + 1000 + 2000 + 30 + 2_000_000);
    ok("old files, screenshots, leftovers and apps told", names(r.getJSONArray("old")).equals(Set.of("old.iso")) && r.getInt("screenshotsCount") == 1 && names(r.getJSONArray("temp")).equals(Set.of("half.ktpart")) && names(r.getJSONArray("apks")).equals(Set.of("x.apk")));
    ok("the report comes without the doubles (they read the files)", !r.has("duplicates"));
    ok("the paths of a storage by its known places", KtFileWalk.closed("/x", "/storage/emulated/0/Android/data") && KtFileWalk.closed("/x", "/storage/1A2B-3C4D/Android/obb") && !KtFileWalk.closed("/x", "/storage/emulated/0/Android/media") && !KtFileWalk.closed("/x", "/storage/emulated/0/Backup/Android/data"));
    // ---- the doubles
    File p1 = mk(s, "Pictures/p.jpg", 200_000); new File(s, "Copies").mkdirs(); Files.copy(p1.toPath(), new File(s, "Copies/p copy.jpg").toPath()); byte[] near = Files.readAllBytes(p1.toPath()); near[70_000] ^= 1; Files.write(new File(s, "Copies/near.jpg").toPath(), near);
    KtFileWalk.analyze(s, null, null); JSONObject d = KtFileWalk.duplicates(s, new AtomicBoolean(), null);
    ok("doubles: one group, the true copy only", d.getJSONArray("duplicates").length() == 1 && names(d.getJSONArray("duplicates").getJSONObject(0).getJSONArray("files")).equals(Set.of("p.jpg", "p copy.jpg")) && d.getLong("duplicatesSize") == 200_000);
    ok("doubles: found without a report before it", KtFileWalk.duplicates(s, null, null).getLong("duplicatesSize") == 200_000);
    AtomicBoolean stop = new AtomicBoolean(true); ok("a stopped run says so and finds nothing more", KtFileWalk.analyze(s, stop, null).optBoolean("cancelled") && KtFileWalk.duplicates(s, stop, null).getJSONArray("duplicates").length() == 0);
    // ---- the search
    mk(s, "Books/مدرسة الحياة.pdf", 10); mk(s, "Books/إلى أين.txt", 10); mk(s, "Books/حلقة ٣.mkv", 10); mk(s, "Books/کتاب فارسی.pdf", 10); mk(s, "Books/Café Noir.txt", 10); mk(s, "Android/media/x/مدرسه.txt", 10); mk(s, ".hidden/مدرسة.txt", 10);
    ok("search: taa marbuta and haa are one, Android/media is searched, the hidden left out", names(KtFileWalk.search(s, "مدرسه", false, 400, null)).equals(Set.of("مدرسة الحياة.pdf", "مدرسه.txt")));
    ok("search: hidden ones when asked", names(KtFileWalk.search(s, "مَدْرَسَة", true, 400, null)).size() == 3);
    ok("search: hamza and alef maqsura", names(KtFileWalk.search(s, "الي اين", false, 400, null)).equals(Set.of("إلى أين.txt")));
    ok("search: digits of any writing", names(KtFileWalk.search(s, "حلقه 3", false, 400, null)).equals(Set.of("حلقة ٣.mkv")));
    ok("search: a Persian kaf and yeh", names(KtFileWalk.search(s, "كتاب فارسي", false, 400, null)).equals(Set.of("کتاب فارسی.pdf")));
    ok("search: accents and letter case", names(KtFileWalk.search(s, "CAFE noir", false, 400, null)).equals(Set.of("Café Noir.txt")));
    ok("search: a folder found is told as one", of(KtFileWalk.search(s, "Books", false, 400, null), "name", "Books").getBoolean("dir"));
    ok("search: stops at the limit asked", KtFileWalk.search(s, "", true, 3, null).length() == 3);
    ok("search: a stopped one gives up", KtFileWalk.search(s, "a", true, 400, new AtomicBoolean(true)).length() == 0);
    // ---- the save
    File w = mk(s, "Notes/a.txt", 0); KtFileJobs.write(w, "one".getBytes()); KtFileJobs.write(w, "الثانية".getBytes(StandardCharsets.UTF_8));
    ok("save: the new text, nothing left beside it", "الثانية".equals(read(w)) && w.getParentFile().list().length == 1);
    KtFileJobs.write(new File(s, "Notes/new.txt"), "n".getBytes()); ok("save: a file that was not there is made", "n".equals(read(new File(s, "Notes/new.txt"))));
    { File b = mk(s, "Block/b.txt", 0); Files.write(b.toPath(), "OLD".getBytes()); mk(s, "Block/b.txt.ktpart/in", 1); String e = null; try { KtFileJobs.write(b, "NEW".getBytes()); } catch (IOException x) { e = x.getMessage(); } ok("save: when the passing file cannot be written, the old text stays", e != null && "OLD".equals(read(b))); }
    { StringBuilder nm = new StringBuilder(); while (nm.length() < 124) nm.append("ن"); File l = new File(s, "Notes/" + nm + ".txt"); Files.write(l.toPath(), "OLD".getBytes()); KtFileJobs.write(l, "NEW".getBytes()); ok("save: a name as long as names get", "NEW".equals(read(l)) && l.getParentFile().list().length == 3); }
    { File t = mk(s, "Real/t.txt", 0), ln = new File(s, "Notes/link.txt"); Files.createSymbolicLink(ln.toPath(), t.toPath()); KtFileJobs.write(ln, "THRU".getBytes()); ok("save: through a link, the link kept", "THRU".equals(read(t)) && Files.isSymbolicLink(ln.toPath())); }
    { File part = mk(s, "Put/p.ktpart", 5), to = mk(s, "Put/p", 9); ok("a finished part is put over the old file in one step", KtFileJobs.putInPlace(part, to) && to.length() == 5 && to.getParentFile().list().length == 1); }
    { File part = mk(s, "Dir/new.ktpart/in.txt", 5).getParentFile(), to = mk(s, "Dir/new", 9); ok("a folder put in a file's place", KtFileJobs.putInPlace(part, to) && new File(to, "in.txt").length() == 5 && to.getParentFile().list().length == 1); }
    // ---- a photo's turn
    ok("a photo's eight ways of being held", Arrays.equals(KtFileWalk.turnOf(1), new int[] { 0, 0 }) && Arrays.equals(KtFileWalk.turnOf(6), new int[] { 90, 0 }) && Arrays.equals(KtFileWalk.turnOf(8), new int[] { 270, 0 }) && Arrays.equals(KtFileWalk.turnOf(3), new int[] { 180, 0 }) && Arrays.equals(KtFileWalk.turnOf(5), new int[] { 90, 1 }) && Arrays.equals(KtFileWalk.turnOf(0), new int[] { 0, 0 }));
    del(s); System.out.println(fails == 0 ? "all passed" : fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
  static long sum(JSONArray k) { long n = 0; for (int i = 0; i < k.length(); i++) n += k.getJSONObject(i).getLong("size"); return n; }
}
