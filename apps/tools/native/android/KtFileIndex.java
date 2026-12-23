package app.kurokawa.tools;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/**
 * The phone's file index as Java sees it: the names, sizes and dates of the storages' files, kept by the library
 * (libkt_android.so's «fx.*») in memory and in one file of the app's private folder. It answers the search, folder
 * sizes and what takes the room without a walk. Nothing depends on it: without the library, with the index switched off
 * or not ready, every caller walks the folders as before (KtFileWalk). Plain Java, tested on a computer
 * (core/kt-android/jvmtest/fileindex-rust.sh); where the storages are and whether it may run is KtFileScan's to say.
 */
final class KtFileIndex {
    private KtFileIndex() {}

    /** A storage walked longer ago than this is walked again when Files is opened. */
    static final long FRESH = 15 * 60_000L;
    private static volatile List<String> roots = new ArrayList<>();
    private static volatile boolean open;
    static boolean isOpen() { return open; }

    /** The index opened (or, open already, made to agree with the storages there are now): its status as JSON text.
     *  Other apps' own folders are left out — nobody else may read them —; `pause`: nothing is walked now. */
    static String open(File file, List<String> storages, boolean pause, long fresh) throws KtCore.Failure {
        try {
            JSONArray rs = new JSONArray();
            for (String s : storages) { JSONObject r = new JSONObject(); r.put("path", s); r.put("exclude", new JSONArray().put(s + "/Android/data").put(s + "/Android/obb")); rs.put(r); }
            JSONObject a = new JSONObject(); a.put("file", file.getAbsolutePath()); a.put("roots", rs); a.put("fresh", fresh); a.put("paused", pause);
            File dir = file.getParentFile(); if (dir != null) dir.mkdirs();
            String r = ask("open", a.toString()); roots = new ArrayList<>(storages); open = true; return r;
        } catch (JSONException e) { throw new KtCore.Failure("args"); }
    }
    /** A question («status», «search», «sizes», «children», «summary», «refresh», «pause») and its answer, both JSON text. */
    static String ask(String what, String args) throws KtCore.Failure {
        String t = KtCore.call("fx." + what, args); int from = t.indexOf(':'), to = t.lastIndexOf('}');
        if (from < 0 || to <= from) throw new KtCore.Failure("bad answer"); return t.substring(from + 1, to);
    }
    /** Memory given back: saved, and read again at the next `open`. */
    static void close() { if (!open) return; open = false; try { ask("close", "{}"); } catch (KtCore.Failure ignored) {} }
    /** Switched off: closed, and its file gone. */
    static void forget(File file) {
        open = false; try { JSONObject a = new JSONObject(); a.put("file", file.getAbsolutePath()); ask("forget", a.toString()); } catch (Exception ignored) {}
        file.delete();
    }

    /** The app's own work ended at these places (what came, what went): looked at again, each folder with all in it. */
    static void changed(Collection<File> paths) {
        if (!open || paths.isEmpty()) return;
        try { JSONArray ps = new JSONArray(); for (File f : paths) ps.put(f.getAbsolutePath()); JSONObject a = new JSONObject(); a.put("paths", ps); ask("changed", a.toString()); } catch (Exception ignored) { /* (seen at the next walk) */ }
    }
    static void changed(File... paths) { changed(java.util.Arrays.asList(paths)); }
    /** `paths` went into their storages' bins, or something left a bin: the bins looked at again too. */
    static void binned(Collection<File> paths, String bin) { if (!open) return; List<File> all = new ArrayList<>(paths); for (String r : roots) { File b = new File(r, bin); if (b.isDirectory()) all.add(b); } changed(all); }

    /** The files and folders below `dir` whose names match, the best first, as KtFileWalk.search answers — or null when
     *  the index cannot say (not open, that storage not walked yet, a folder it does not hold). What is no longer on the
     *  disk is left out, and the index told of it. */
    static JSONArray search(File dir, String q, boolean hidden, int limit) {
        if (!open || q.trim().isEmpty()) return null;
        try {
            if (!new JSONObject(ask("status", "{}")).optBoolean("ready")) return null;
            JSONObject where = new JSONObject(); where.put("paths", new JSONArray().put(dir.getAbsolutePath()));
            if (new JSONObject(ask("sizes", where.toString())).getJSONObject("sizes").length() == 0) return null;
            JSONObject a = new JSONObject(); a.put("text", q); a.put("under", dir.getAbsolutePath()); a.put("hidden", hidden); a.put("limit", limit);
            JSONObject r = new JSONObject(ask("search", a.toString())); JSONArray got = r.optJSONArray("entries"); if (got == null) return null;
            JSONArray out = new JSONArray(); List<File> gone = new ArrayList<>();
            for (int i = 0; i < got.length(); i++) { JSONObject o = got.getJSONObject(i); File f = new File(o.getString("path")); if (f.exists()) out.put(o); else gone.add(f); }
            changed(gone); return out;
        } catch (Exception e) { return null; }
    }
}
