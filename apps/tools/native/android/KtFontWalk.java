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
}
