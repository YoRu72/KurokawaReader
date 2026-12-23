package app.kurokawa.tools;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;

/** The phone's file index through Java (fileindex-rust.sh): opened, asked, told of changes, put away, switched off. */
public class FileIndexT {
    static int ok, bad;
    static void check(String what, boolean c, Object x) { if (c) { ok++; System.out.println("ok   " + what); } else { bad++; System.out.println("FAIL " + what + " — " + x); } }
    static File file(File root, String rel, int size) throws Exception { File f = new File(root, rel); f.getParentFile().mkdirs(); Files.write(f.toPath(), new byte[size]); return f; }
    static JSONObject ask(String what, Object... kv) throws Exception { JSONObject a = new JSONObject(); for (int i = 0; i < kv.length; i += 2) a.put((String) kv[i], kv[i + 1]); return new JSONObject(KtFileIndex.ask(what, a.toString())); }
    static void settled() throws Exception { long t = System.currentTimeMillis(); while (ask("status").getBoolean("busy") || !ask("status").getBoolean("ready")) { if (System.currentTimeMillis() - t > 20000) throw new Error("never settled: " + ask("status")); Thread.sleep(20); } }
    static Set<String> names(JSONArray a) { Set<String> n = new TreeSet<>(); for (int i = 0; i < a.length(); i++) n.add(a.getJSONObject(i).getString("name")); return n; }
    static long total(File d) throws Exception { long t = System.currentTimeMillis(); while (true) { JSONObject r = ask("sizes", "dir", d.getPath()); if (r.getBoolean("sure") || System.currentTimeMillis() - t > 20000) return r.getJSONObject("total").getLong("size"); Thread.sleep(20); } }

    public static void main(String[] a) throws Exception {
        File top = new File(a[0]), phone = new File(top, "storage/emulated/0"), card = new File(top, "storage/1234-ABCD"), idx = new File(top, "private/files.idx");
        file(phone, "DCIM/Camera/صورة ١.jpg", 500); file(phone, "Download/تقريرُ السّنة.pdf", 300); file(phone, "Download/.hidden/report.pdf", 20); file(phone, "Android/media/chat/voice.opus", 70); file(phone, "Android/data/other/secret.bin", 9000); file(card, "Films/Paper Comets.mkv", 4000);
        if (a.length > 1) {
            check("no library: opening says so", failsToOpen(idx, phone), null);
            check("no library: a search cannot say (the folders are walked)", KtFileIndex.search(phone, "report", false, 50) == null && !KtFileIndex.isOpen(), null);
            KtFileIndex.changed(new File(phone, "x")); KtFileIndex.binned(Collections.emptyList(), ".bin"); KtFileIndex.close(); KtFileIndex.forget(idx); check("no library: telling it, closing it and forgetting it do nothing", true, null);
            end(); return;
        }
        String st = KtFileIndex.open(idx, Arrays.asList(phone.getPath(), card.getPath()), false, KtFileIndex.FRESH); check("opened", new JSONObject(st).getBoolean("open"), st); settled();
        check("a name without its marks and with another keyboard's yeh", names(KtFileIndex.search(phone, "تقرير السنه", false, 50)).equals(Collections.singleton("تقريرُ السّنة.pdf")), KtFileIndex.search(phone, "تقرير السنه", false, 50));
        check("an Arabic digit typed as 1", names(KtFileIndex.search(phone, "صوره 1", false, 50)).size() == 1, null);
        check("hidden files stay out, and come when asked for", KtFileIndex.search(phone, "report", false, 50).length() == 0 && KtFileIndex.search(phone, "report", true, 50).length() == 1, null);
        check("one storage does not answer for the other", KtFileIndex.search(phone, "comets", false, 50).length() == 0 && KtFileIndex.search(card, "comets", false, 50).length() == 1, null);
        check("Android/media is known, Android/data is not", KtFileIndex.search(phone, "voice", false, 50).length() == 1 && KtFileIndex.search(phone, "secret", false, 50).length() == 0, null);
        check("a folder it does not hold: cannot say", KtFileIndex.search(new File(phone, "Android/data/other"), "secret", false, 50) == null && KtFileIndex.search(top, "a", false, 50) == null, null);
        JSONObject e = KtFileIndex.search(card, "comets", false, 50).getJSONObject(0), w = KtFileWalk.search(card, "comets", false, 50, null).getJSONObject(0);
        check("an entry as the walk gives it", w.keySet().stream().allMatch((k) -> String.valueOf(w.get(k)).equals(String.valueOf(e.opt(k)))), e + " / " + w);
        check("folder totals", total(phone) == 890 && total(new File(phone, "Download")) == 320, total(phone));

        // Told of the app's own work, without a walk of everything.
        File moved = new File(card, "Films/new.pdf"); File from = new File(phone, "Download/تقريرُ السّنة.pdf"); Files.move(from.toPath(), moved.toPath()); KtFileIndex.changed(from, moved);
        check("a file moved to the card", total(new File(phone, "Download")) == 20 && total(new File(card, "Films")) == 4300, null);
        new File(phone, "Download/.hidden/report.pdf").delete(); check("a file gone from the disk is not offered", KtFileIndex.search(phone, "report", true, 50).length() == 0, null);
        file(phone, ".bin/1/old.zip", 40); KtFileIndex.binned(Collections.singletonList(new File(phone, "Download/old.zip")), ".bin"); settled();
        check("the bin is looked at again", ask("sizes", "paths", new JSONArray().put(new File(phone, ".bin").getPath())).getJSONObject("sizes").getJSONArray(new File(phone, ".bin").getPath()).getLong(0) == 40, null);
        JSONObject sum = ask("summary", "path", phone.getPath(), "rows", 5); check("the storage's summary", sum.getLong("total") == 610 && sum.getJSONArray("kinds").getJSONObject(0).getString("kind").equals("image"), sum);

        KtFileIndex.close(); check("put away: saved, and it cannot say", idx.length() > 0 && KtFileIndex.search(phone, "voice", false, 50) == null, idx.length());
        st = KtFileIndex.open(idx, Collections.singletonList(phone.getPath()), true, KtFileIndex.FRESH); JSONObject s2 = new JSONObject(st);
        check("read back at once, the card taken out gone from it", s2.getBoolean("ready") && !s2.getBoolean("busy") && s2.getJSONArray("roots").length() == 1 && KtFileIndex.search(phone, "voice", false, 50).length() == 1, st);
        KtFileIndex.forget(idx); check("switched off: its file is gone", !idx.exists() && !KtFileIndex.isOpen() && !ask("status").getBoolean("open"), null);
        end();
    }
    static boolean failsToOpen(File idx, File phone) { try { KtFileIndex.open(idx, Collections.singletonList(phone.getPath()), false, 0); return false; } catch (KtCore.Failure f) { return true; } }
    static void end() { System.out.println(ok + " ok, " + bad + " failed"); System.exit(bad == 0 ? 0 : 1); }
}
