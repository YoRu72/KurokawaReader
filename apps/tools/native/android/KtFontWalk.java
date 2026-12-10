package app.kurokawa.tools;

/**
 * (PLY2) The walk of the reader's font folder on a phone — no Android in it (the tree is reached through Node, which
 * KtPlugin fills from DocumentFile), so it runs in a plain JVM test (tests/native/fontwalk.sh). Fonts are told by
 * their NAME's extension, any case (providers report fonts as application/octet-stream, font/ttf, x-font-ttf… — the
 * mime is never asked); sub-folders are walked (8 deep, 3000 fonts); every file left out is counted by its kind, a
 * folder that cannot be listed is counted with its error kept — nothing is dropped silently.
 */
final class KtFontWalk {
    interface Node { String name(); boolean isDir(); Iterable<Node> children() throws Exception; }
    static final class Result {
        final java.util.List<Node> fonts = new java.util.ArrayList<>(); final java.util.List<String> names = new java.util.ArrayList<>();
        final java.util.Map<String, Integer> skipped = new java.util.TreeMap<>(); int seen = 0, archives = 0, unreadable = 0; String lastError = null;
    }
    /** Kinds mpv/libass reads from a folder. */
    static boolean isFont(String name) { String l = name.toLowerCase(java.util.Locale.ROOT); return l.endsWith(".ttf") || l.endsWith(".otf") || l.endsWith(".ttc") || l.endsWith(".otc"); }
    /** Font kinds the renderer cannot read from a folder (web fonts, Type 1, bitmap): counted as «skipped». */
    static final java.util.Set<String> FONTLIKE = new java.util.HashSet<>(java.util.Arrays.asList("woff", "woff2", "pfb", "pfa", "pfm", "fon", "fnt", "bdf", "pcf", "afm"));
    static boolean isArchive(String name) { String l = name.toLowerCase(java.util.Locale.ROOT); return l.endsWith(".zip") || l.endsWith(".7z") || l.endsWith(".rar"); }
    static String ext(String name) { int i = name.lastIndexOf('.'); return i < 0 || i == name.length() - 1 ? "(none)" : name.substring(i + 1).toLowerCase(java.util.Locale.ROOT); }
    /** A flat, safe name for the copy: the sub-folders joined with «_». */
    static String flatName(String prefix, String n) { return (prefix + n).replaceAll("[\\\\/:*?\"<>|]+", "_"); }
    /** (FONTNET-E) A fetched font saved into the user's folder: the rule shared with src/player/fontNet/keep.ts and the
     *  PC's fontkeep.rs (tests/data/fontkeep-cases.txt). `have`: {name, size, sha256 or null when not read}. Same bytes →
     *  "already:<name there>"; same name and size, bytes not read → "already:<name>"; else "write:<free name>" (« (2)»…),
     *  never over another file. Names compared without case. */
    static String planKeep(String name, long size, String sha, java.util.List<String[]> have) {
        for (String[] h : have) if (h[2] != null && h[2].equals(sha)) return "already:" + h[0];
        for (String[] h : have) if (h[2] == null && Long.parseLong(h[1]) == size && h[0].equalsIgnoreCase(name)) return "already:" + h[0];
        java.util.Set<String> taken = new java.util.HashSet<>(); for (String[] h : have) taken.add(h[0].toLowerCase(java.util.Locale.ROOT));
        return "write:" + freeName(name, taken);
    }
    static String freeName(String name, java.util.Set<String> takenLower) {
        if (!takenLower.contains(name.toLowerCase(java.util.Locale.ROOT))) return name;
        int dot = name.lastIndexOf('.'); String base = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        for (int n = 2; n < 1000; n++) { String c = base + " (" + n + ")" + ext; if (!takenLower.contains(c.toLowerCase(java.util.Locale.ROOT))) return c; }
        return base + " (" + System.currentTimeMillis() + ")" + ext;
    }
    /** A flat, safe file name (the same as keep.ts safeName). */
    static String safeName(String name) {
        String s = (name == null ? "" : name).replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", "_").replaceAll("^[.\\s]+", "").trim();
        return s.isEmpty() ? "font.ttf" : s;
    }
    static Result walk(Node root, java.util.function.BooleanSupplier stop) { Result r = new Result(); walk(root, "", 0, r, stop); return r; }
    private static void walk(Node dir, String prefix, int depth, Result r, java.util.function.BooleanSupplier stop) {
        if ((stop != null && stop.getAsBoolean()) || r.fonts.size() >= 3000) return;
        Iterable<Node> kids;
        try { kids = dir.children(); } catch (Exception e) { r.unreadable++; r.lastError = e.getClass().getSimpleName() + ": " + e.getMessage(); return; }
        if (kids == null) { r.unreadable++; r.lastError = "NullListing"; return; }
        for (Node f : kids) {
            String n = f.name(); if (n == null || n.startsWith(".")) continue;
            if (f.isDir()) { if (depth < 8) walk(f, prefix + n + "_", depth + 1, r, stop); continue; }
            r.seen++;
            if (isArchive(n)) { r.archives++; continue; }
            if (!isFont(n)) { if (FONTLIKE.contains(ext(n))) r.skipped.merge(ext(n), 1, Integer::sum); continue; }
            r.fonts.add(f); r.names.add(flatName(prefix, n));
        }
    }

    /** A font file's family names from its sfnt «name» table (TrueType, OpenType, collections): the family (ID 1, the
     *  name libass matches) first, then the typographic family (16), the full (4) and the PostScript (6) names; none
     *  for WOFF/WOFF2 or what cannot be read. Read here so the page never pulls the file over the bridge. */
    static java.util.List<String> families(java.io.File f) {
        java.util.List<String> none = new java.util.ArrayList<>(); String n = f.getName().toLowerCase(java.util.Locale.ROOT);
        if (n.endsWith(".woff") || n.endsWith(".woff2") || f.length() < 12 || f.length() > (60L << 20)) return none;
        try { return families(java.nio.file.Files.readAllBytes(f.toPath())); } catch (Exception e) { return none; }
    }
    static java.util.List<String> families(byte[] b) {
        java.nio.ByteBuffer dv = java.nio.ByteBuffer.wrap(b); java.util.List<Object[]> got = new java.util.ArrayList<>();
        if (b.length < 12) return new java.util.ArrayList<>();
        java.util.List<Integer> offs = new java.util.ArrayList<>();
        if (b[0] == 't' && b[1] == 't' && b[2] == 'c' && b[3] == 'f') { long c = dv.getInt(8) & 0xffffffffL; for (int i = 0; i < Math.min(c, 64) && 12 + i * 4 + 4 <= b.length; i++) offs.add(dv.getInt(12 + i * 4)); }
        else offs.add(0);
        for (int off : offs) {
            if (off < 0 || off + 12 > b.length) continue; int count = dv.getShort(off + 4) & 0xffff;
            for (int i = 0; i < count; i++) {
                int rec = off + 12 + i * 16; if (rec + 16 > b.length) break;
                if (!(b[rec] == 'n' && b[rec + 1] == 'a' && b[rec + 2] == 'm' && b[rec + 3] == 'e')) continue;
                int t = dv.getInt(rec + 8); if (t < 0 || t + 6 > b.length) break;
                int cnt = dv.getShort(t + 2) & 0xffff, strs = t + (dv.getShort(t + 4) & 0xffff);
                for (int j = 0; j < cnt; j++) {
                    int r = t + 6 + j * 12; if (r + 12 > b.length) break;
                    int pid = dv.getShort(r) & 0xffff, eid = dv.getShort(r + 2) & 0xffff, nid = dv.getShort(r + 6) & 0xffff, len = dv.getShort(r + 8) & 0xffff, so = strs + (dv.getShort(r + 10) & 0xffff);
                    if (!(nid == 1 || nid == 4 || nid == 6 || nid == 16) || so + len > b.length) continue;
                    StringBuilder s = new StringBuilder();
                    if (pid == 3 || pid == 0) { for (int k = 0; k + 1 < len; k += 2) s.append(dv.getChar(so + k)); }
                    else if (pid == 1 && eid == 0) { for (int k = 0; k < len; k++) s.append((char) (b[so + k] & 0xff)); }
                    String v = s.toString().replace("\0", "").trim(); if (!v.isEmpty()) got.add(new Object[] { nid, got.size(), v });
                }
            }
        }
        java.util.List<Integer> rank = java.util.Arrays.asList(1, 16, 4, 6);
        got.sort((a, z) -> { int d = rank.indexOf((Integer) a[0]) - rank.indexOf((Integer) z[0]); return d != 0 ? d : (Integer) a[1] - (Integer) z[1]; });
        java.util.LinkedHashSet<String> out = new java.util.LinkedHashSet<>(); for (Object[] g : got) out.add((String) g[2]);
        return new java.util.ArrayList<>(out);
    }
}
