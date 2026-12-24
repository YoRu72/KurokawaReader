package app.kurokawa.tools;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** The videos downloaded before, by their one name (src/video/archiveKey.ts): a line each — name, when, title — in a file
 *  the engine keeps, so a list says which of its videos are here already, after a restart and with the page closed.
 *  The computer's copy is kt-core videoarchive.rs. No Android in here (tests/native/VideoT.java). */
final class KtVideoArchive {
    static final int MAX = 20000;
    static final class Entry { final String key, title; final long at; Entry(String k, long a, String t) { key = k; at = a; title = t; } }
    private KtVideoArchive() {}

    private static String plain(String s, int max) { String v = (s == null ? "" : s).replaceAll("\\p{Cntrl}", " "); if (v.codePointCount(0, v.length()) > max) v = v.substring(0, v.offsetByCodePoints(0, max)); return v.trim(); }
    static String line(String key, long at, String title) { String k = plain(key, 400); return k.isEmpty() ? "" : k + "\t" + at + "\t" + plain(title, 200) + "\n"; }
    /** A name once, where it was written last; a line cut short by a crash is passed over. */
    static List<Entry> read(String text) {
        Set<String> seen = new HashSet<>(); List<Entry> out = new ArrayList<>(); String[] ls = text.split("\n");
        for (int i = ls.length - 1; i >= 0 && out.size() < MAX; i--) { String[] p = ls[i].split("\t", 3); if (p.length < 2 || p[0].trim().isEmpty() || !p[1].trim().matches("\\d{1,18}") || !seen.add(p[0].trim())) continue; out.add(new Entry(p[0].trim(), Long.parseLong(p[1].trim()), p.length > 2 ? p[2] : "")); }
        Collections.reverse(out); return out;
    }
    static synchronized List<Entry> all(File f) { try { return f.exists() ? read(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)) : new ArrayList<>(); } catch (Exception e) { return new ArrayList<>(); } }
    private static void put(File f, List<Entry> xs) throws java.io.IOException {
        StringBuilder sb = new StringBuilder(); for (Entry e : xs.subList(Math.max(0, xs.size() - MAX), xs.size())) sb.append(line(e.key, e.at, e.title));
        File t = new File(f.getPath() + ".new"); Files.write(t.toPath(), sb.toString().getBytes(StandardCharsets.UTF_8)); Files.move(t.toPath(), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }
    static synchronized void finished(File f, String key, String title) throws java.io.IOException { String l = line(key, System.currentTimeMillis(), title); if (l.isEmpty()) return; try (FileOutputStream o = new FileOutputStream(f, true)) { o.write(l.getBytes(StandardCharsets.UTF_8)); } }
    static synchronized List<Entry> add(File f, List<Entry> more) throws java.io.IOException { List<Entry> xs = all(f); xs.addAll(more); put(f, xs); xs = all(f); put(f, xs); return xs; }
    static synchronized List<Entry> remove(File f, Collection<String> keys) throws java.io.IOException { List<Entry> xs = all(f); Set<String> gone = new HashSet<>(keys); xs.removeIf(e -> gone.contains(e.key)); put(f, xs); return xs; }
    static synchronized void clear(File f) { f.delete(); }
}
