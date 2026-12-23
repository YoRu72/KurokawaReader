package app.kurokawa.tools;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.file.DirectoryIteratorException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * A folder walked with everything below it: the storage analyzer's report, its doubles, and the search by name. Plain
 * Java (no android.*), so tests/native/filewalk.sh runs the very code on temp folders. One attribute call per entry,
 * links never followed. Of a storage only Android/data and Android/obb are left out — other apps' own folders, which
 * Android lets nobody else read —: Android/media (where messengers keep their pictures and videos) is walked and
 * counted like any other folder.
 */
final class KtFileWalk {
    private KtFileWalk() {}

    static final int LIST = 60, FOLDERS = 40, SMALL = 200, DEEP = 64;
    /** A file seen on the walk, in one record (no File object: a phone holds hundreds of thousands). */
    static final class Seen { final String path, name; final long size, mtime; Seen(String path, String name, long size, long mtime) { this.path = path; this.name = name; this.size = size; this.mtime = mtime; } }

    /** A folder other apps keep to themselves, straight under a storage's «Android»: <storage>/Android/data, …/obb. */
    static boolean closed(String root, String dir) {
        String d = dir.endsWith("/") ? dir.substring(0, dir.length() - 1) : dir; String l = d.toLowerCase(Locale.ROOT);
        if (!l.endsWith("/android/data") && !l.endsWith("/android/obb")) return false;
        String over = d.substring(0, l.lastIndexOf("/android/"));
        return over.equals(trimSlash(root)) || over.matches("/storage/emulated/\\d+|/storage/[^/]+|/sdcard|/mnt/sdcard|/data/media/\\d+");
    }
    private static String trimSlash(String s) { return s.length() > 1 && s.endsWith("/") ? s.substring(0, s.length() - 1) : s; }

    interface Visit { /** An entry (a link: a file of size -1); a folder is gone into when it answers true. */ boolean on(String path, String name, boolean dir, long size, long mtime); void left(String dir); }
    /** `dir`'s entries one by one, each folder's after it (when the visitor wants them), `left` told when a folder is done. */
    static void walk(String root, Path dir, int depth, AtomicBoolean cancel, Visit v) {
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir)) {
            for (Path c : ds) {
                if (cancel != null && cancel.get()) return;
                BasicFileAttributes a; try { a = Files.readAttributes(c, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS); } catch (IOException e) { continue; }
                String path = c.toString(), name = String.valueOf(c.getFileName()); boolean d = a.isDirectory();
                if (d && closed(root, path)) continue;
                if (v.on(path, name, d, d ? 0 : a.isSymbolicLink() ? -1 : a.size(), a.lastModifiedTime().toMillis()) && d) { if (depth < DEEP) walk(root, c, depth + 1, cancel, v); v.left(path); }
            }
        } catch (IOException | DirectoryIteratorException | SecurityException ignored) { /* (a folder that cannot be read: nothing of it is known) */ }
    }

    /** The largest (or oldest…) few of many, kept without keeping them all. */
    private static final class Top {
        final int n; final Comparator<Seen> by; final PriorityQueue<Seen> q; long size; int count;
        Top(int n, Comparator<Seen> by) { this.n = n; this.by = by; this.q = new PriorityQueue<>(n + 1, by); }
        void add(Seen s) { size += s.size; count++; q.add(s); if (q.size() > n) q.poll(); }
        JSONArray list() throws Exception { List<Seen> l = new ArrayList<>(q); l.sort(by.reversed()); JSONArray a = new JSONArray(); for (Seen s : l) a.put(entry(s)); return a; }
    }
    private static final Comparator<Seen> BY_SIZE = (a, b) -> a.size != b.size ? Long.compare(a.size, b.size) : b.path.compareTo(a.path);

    /** The files big enough to look for doubles among, from the last report (its root), until they are looked for. */
    private static String lastRoot; private static List<Seen> lastSeen;
    static final long DOUBLE_MIN = 64 << 10;

    /** What takes the room under `root`: { total, files, kinds, folders, largest, old, screenshots…, temp…, apks }. Each
     *  folder counts all that lies below it. The doubles are looked for apart (`duplicates`): they read the files. */
    static JSONObject analyze(File root, AtomicBoolean cancel, KtFileJobs.Events ev) throws Exception {
        final String top = trimSlash(root.getAbsolutePath()); final long year = System.currentTimeMillis() - 365L * 86400000;
        final Top largest = new Top(LIST, BY_SIZE), old = new Top(LIST, BY_SIZE), shots = new Top(SMALL, BY_SIZE), temp = new Top(SMALL, BY_SIZE), apks = new Top(LIST, BY_SIZE);
        final Map<String, long[]> kinds = new LinkedHashMap<>(); final List<Seen> doubles = new ArrayList<>(); final List<Object[]> folders = new ArrayList<>();
        final ArrayList<long[]> open = new ArrayList<>(); open.add(new long[2]); final long[] told = { 0 };
        walk(top, root.toPath(), 0, cancel, new Visit() {
            @Override public boolean on(String path, String name, boolean dir, long size, long mtime) {
                if (dir) { open.add(new long[2]); return true; }
                if (size < 0) return false;
                long[] in = open.get(open.size() - 1); in[0] += size; in[1]++;
                Seen s = new Seen(path, name, size, mtime); String low = name.toLowerCase(Locale.ROOT);
                String kind = kindOf(name); long[] k = kinds.get(kind); if (k == null) kinds.put(kind, k = new long[2]); k[0] += size; k[1]++;
                largest.add(s); if (mtime < year && size > 1 << 20) old.add(s); if (size >= DOUBLE_MIN) doubles.add(s);
                if (path.contains("/Screenshots/") || low.startsWith("screenshot")) shots.add(s);
                if (leftover(path, low)) temp.add(s); if (kind.equals("apk")) apks.add(s);
                long now = System.currentTimeMillis();
                if (ev != null && now - told[0] > 300) { told[0] = now; try { JSONObject o = new JSONObject(); o.put("id", "analyze"); o.put("status", "progress"); o.put("files", largest.count); o.put("done", largest.size); o.put("name", name); ev.on(o); } catch (Exception ignored) {} }
                return false;
            }
            // (A folder done: its sum added to the folder it lies in — so a big folder shows whole, however deep it goes.)
            @Override public void left(String dir) { long[] t = open.remove(open.size() - 1), up = open.get(open.size() - 1); up[0] += t[0]; up[1] += t[1]; if (t[1] > 0) folders.add(new Object[] { dir, t }); }
        });
        JSONObject r = new JSONObject(); long[] all = open.get(0); r.put("total", all[0]); r.put("files", all[1]); if (cancel != null && cancel.get()) r.put("cancelled", true);
        r.put("largest", largest.list()); r.put("old", old.list());
        r.put("screenshots", shots.list()); r.put("screenshotsSize", shots.size); r.put("screenshotsCount", shots.count);
        r.put("temp", temp.list()); r.put("tempSize", temp.size); r.put("tempCount", temp.count); r.put("apks", apks.list());
        JSONArray ks = new JSONArray(); for (Map.Entry<String, long[]> e : kinds.entrySet()) { JSONObject o = new JSONObject(); o.put("kind", e.getKey()); o.put("size", e.getValue()[0]); o.put("count", e.getValue()[1]); ks.put(o); } r.put("kinds", ks);
        folders.sort((a, b) -> Long.compare(((long[]) b[1])[0], ((long[]) a[1])[0]));
        JSONArray fa = new JSONArray(); for (Object[] f : folders.subList(0, Math.min(FOLDERS, folders.size()))) { JSONObject o = new JSONObject(); o.put("path", f[0]); o.put("size", ((long[]) f[1])[0]); o.put("count", ((long[]) f[1])[1]); fa.put(o); } r.put("folders", fa);
        synchronized (KtFileWalk.class) { boolean whole = cancel == null || !cancel.get(); lastRoot = whole ? top : null; lastSeen = whole ? doubles : null; }
        return r;
    }

    /** The doubles under `root`: { duplicates: [{ size, files }], duplicatesSize } — the same size, then the same first,
     *  middle and last pieces, then the same whole hash; only then are two the same (the page ticks all but one of each
     *  group for deletion). Whole hashes read 4 GB at most; the biggest are looked at first. */
    static JSONObject duplicates(File root, AtomicBoolean cancel, KtFileJobs.Events ev) throws Exception {
        String top = trimSlash(root.getAbsolutePath()); List<Seen> from; synchronized (KtFileWalk.class) { from = top.equals(lastRoot) ? lastSeen : null; lastRoot = null; lastSeen = null; }
        if (from == null) {
            final List<Seen> found = new ArrayList<>();
            walk(top, root.toPath(), 0, cancel, new Visit() { @Override public boolean on(String p, String n, boolean dir, long size, long mtime) { if (dir) return true; if (size >= DOUBLE_MIN) found.add(new Seen(p, n, size, mtime)); return false; } @Override public void left(String dir) {} });
            from = found;
        }
        Map<Long, List<Seen>> by = new HashMap<>(); for (Seen x : from) { List<Seen> l = by.get(x.size); if (l == null) by.put(x.size, l = new ArrayList<>(2)); l.add(x); }
        List<List<Seen>> alike = new ArrayList<>(); for (List<Seen> l : by.values()) if (l.size() > 1) alike.add(l);
        alike.sort((a, b) -> Long.compare(b.get(0).size * (b.size() - 1), a.get(0).size * (a.size() - 1)));
        JSONArray out = new JSONArray(); long saved = 0; long[] budget = { 4L << 30 }; long told = 0;
        for (int i = 0; i < alike.size() && out.length() < 80; i++) {
            if (cancel != null && cancel.get()) break; List<Seen> l = alike.get(i);
            long now = System.currentTimeMillis(); if (ev != null && now - told > 300) { told = now; try { JSONObject o = new JSONObject(); o.put("id", "analyze"); o.put("status", "progress"); o.put("files", i); o.put("ofFiles", alike.size()); o.put("name", l.get(0).name); ev.on(o); } catch (Exception ignored) {} }
            Map<String, List<Seen>> parts = new LinkedHashMap<>(); for (Seen x : l) { String q = pieces(x.path); if (q != null) { List<Seen> g = parts.get(q); if (g == null) parts.put(q, g = new ArrayList<>(2)); g.add(x); } }
            for (List<Seen> g : parts.values()) {
                if (g.size() < 2) continue; Map<String, Seen> back = new HashMap<>(); List<File> fs = new ArrayList<>(); for (Seen x : g) { back.put(x.path, x); fs.add(new File(x.path)); }
                for (List<File> same : KtFileJobs.sameBytes(fs, cancel, budget)) { JSONArray files = new JSONArray(); for (File f : same) files.put(entry(back.get(f.getPath()))); JSONObject o = new JSONObject(); o.put("size", l.get(0).size); o.put("files", files); out.put(o); saved += l.get(0).size * (same.size() - 1); }
            }
        }
        JSONObject r = new JSONObject(); r.put("duplicates", out); r.put("duplicatesSize", saved); return r;
    }
    /** A hash of a file's first, middle and last 64 KB. */
    private static String pieces(String path) {
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(path, "r")) {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1"); byte[] b = new byte[64 << 10]; int n = r.read(b); if (n > 0) md.update(b, 0, n);
            long len = r.length(); if (len > (128 << 10)) { r.seek(len - (64 << 10)); n = r.read(b); if (n > 0) md.update(b, 0, n); r.seek(len / 2); n = r.read(b); if (n > 0) md.update(b, 0, n); }
            return Arrays.toString(md.digest());
        } catch (Exception e) { return null; }
    }
    /** What an app or a cut-short download left behind, by its name or its folder (`low`: the name in small letters). */
    static boolean leftover(String path, String low) {
        return low.endsWith(".part") || low.endsWith(".ktpart") || low.endsWith(".tmp") || low.endsWith(".temp") || low.endsWith(".crdownload") || low.endsWith(".log")
            || path.contains("/cache/") || path.contains("/.cache/") || path.contains("/.thumbnails/") || path.contains("/.trash") || path.contains("/.kurokawa-trash/");
    }
    static JSONObject entry(Seen s) throws Exception { JSONObject o = new JSONObject(); o.put("name", s.name); o.put("path", s.path); o.put("size", s.size); o.put("mtime", s.mtime); o.put("dir", false); o.put("ext", KtFileJobs.extOf(s.name)); return o; }
    private static final Map<String, String> KINDS = new HashMap<>();
    static {
        String[][] k = { { "image", "jpg jpeg png gif webp bmp heic heif avif svg" }, { "audio", "mp3 m4a flac ogg opus wav aac wma" }, { "video", "mp4 mkv webm m4v mov avi ts m2ts mts flv wmv 3gp" },
            { "doc", "pdf epub mobi azw azw3 doc docx xls xlsx ppt pptx txt md rtf odt cbz cbr" }, { "archive", "zip 7z rar tar gz tgz xz bz2 zst lz4 iso 001" }, { "apk", "apk apks xapk apkm" } };
        for (String[] r : k) for (String e : r[1].split(" ")) KINDS.put(e, r[0]);
    }
    static String kindOf(String name) { String k = KINDS.get(KtFileJobs.extOf(name)); return k == null ? "other" : k; }

    /** The files and folders below `dir` whose names hold `q`, up to `limit`: letter case, vowel marks and the forms of
     *  a letter aside (`fold`, the page's own rule). */
    static JSONArray search(File dir, String q, boolean hidden, int limit, AtomicBoolean cancel) throws Exception {
        final String want = fold(q); final List<Seen> got = new ArrayList<>(); final List<Boolean> dirs = new ArrayList<>(); final AtomicBoolean stop = new AtomicBoolean();
        walk(trimSlash(dir.getAbsolutePath()), dir.toPath(), 0, stop, new Visit() {
            @Override public boolean on(String path, String name, boolean d, long size, long mtime) {
                if (cancel != null && cancel.get()) stop.set(true); if (stop.get() || (!hidden && name.startsWith("."))) return false;
                if (want.isEmpty() || fold(name).contains(want)) { got.add(new Seen(path, name, Math.max(0, size), mtime)); dirs.add(d); if (got.size() >= limit) stop.set(true); }
                return d;
            }
            @Override public void left(String dir) {}
        });
        JSONArray out = new JSONArray(); for (int i = 0; i < got.size(); i++) { JSONObject o = entry(got.get(i)); if (dirs.get(i)) { o.put("dir", true); o.remove("ext"); } out.put(o); } return out;
    }

    /* ---------- a name folded for matching: the very rule of src/util/arNorm.ts ---------- */
    static String fold(String s) {
        boolean ascii = true; for (int i = 0; i < s.length() && ascii; i++) ascii = s.charAt(i) < 0x80;
        if (ascii) return spaces(s.toLowerCase(Locale.ROOT));
        String n = Normalizer.normalize(Normalizer.normalize(s, Normalizer.Form.NFKC), Normalizer.Form.NFD); StringBuilder b = new StringBuilder(n.length());
        for (int i = 0; i < n.length(); i++) { char c = n.charAt(i); if (!dropped(c)) b.append(c); }
        n = Normalizer.normalize(b, Normalizer.Form.NFC); b.setLength(0);
        for (int i = 0; i < n.length(); i++) b.append(plain(n.charAt(i)));
        return spaces(b.toString().toLowerCase(Locale.ROOT));
    }
    private static boolean dropped(char c) {
        return c == 0xAD || c == 0x61C || (c >= 0x200B && c <= 0x200F) || (c >= 0x202A && c <= 0x202E) || (c >= 0x2060 && c <= 0x2064) || (c >= 0x2066 && c <= 0x2069) || c == 0xFEFF
            || (c >= 0x300 && c <= 0x36F) || (c >= 0x610 && c <= 0x61A) || (c >= 0x64B && c <= 0x65F) || c == 0x670 || (c >= 0x6D6 && c <= 0x6DC) || (c >= 0x6DF && c <= 0x6E8) || (c >= 0x6EA && c <= 0x6ED) || c == 0x640;
    }
    private static char plain(char c) {
        switch (c) {
            case 'ٱ': case 'ٲ': case 'ٳ': case 'ٵ': return 'ا';
            case 'ة': return 'ه'; case 'ى': case 'ئ': case 'ی': return 'ي'; case 'ؤ': return 'و'; case 'ک': return 'ك';
            default: return (c >= 0x660 && c <= 0x669) || (c >= 0x6F0 && c <= 0x6F9) ? (char) ('0' + (c & 0xf)) : c;
        }
    }
    private static String spaces(String s) {
        StringBuilder b = new StringBuilder(s.length()); boolean gap = false;
        for (int i = 0; i < s.length(); i++) { char c = s.charAt(i); if (Character.isWhitespace(c) || c == 0xA0) { gap = b.length() > 0; continue; } if (gap) { b.append(' '); gap = false; } b.append(c); }
        return b.toString();
    }

    /** A photo's EXIF orientation (1–8) as { degrees to turn, 1 when it is then mirrored left to right }. */
    static int[] turnOf(int orientation) {
        switch (orientation) {
            case 2: return new int[] { 0, 1 }; case 3: return new int[] { 180, 0 }; case 4: return new int[] { 180, 1 }; case 5: return new int[] { 90, 1 };
            case 6: return new int[] { 90, 0 }; case 7: return new int[] { 270, 1 }; case 8: return new int[] { 270, 0 }; default: return new int[] { 0, 0 };
        }
    }
}
