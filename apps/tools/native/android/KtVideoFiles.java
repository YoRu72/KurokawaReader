package app.kurokawa.tools;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** What a video download leaves on the phone's storage: yt-dlp's file names as the app keeps them (relative to the
 *  download folder, so one saved in its list's own folder is found, opened and deleted there), which files belong to a
 *  video (deleting one never takes another's), the subtitles a site refused, and the run that fetches only those.
 *  The same rules as kt-core's videofiles.rs on the computer; both are tested on the same cases. No Android in it. */
final class KtVideoFiles {
    private KtVideoFiles() {}

    /** `file` relative to `dir`; null for one outside it, or a name alone. */
    static String inside(File dir, String file) {
        String d = dir.getAbsolutePath(), f = file.trim(); if (!d.endsWith("/")) d += "/"; if (!f.startsWith(d)) return null;
        String rel = f.substring(d.length()).replaceFirst("^/+", ""); if (rel.isEmpty()) return null;
        for (String p : rel.split("/")) if (p.equals("..") || p.equals(".")) return null;
        return rel;
    }
    /** The same, and for one outside it its name alone. */
    static String rel(File dir, String file) { String r = inside(dir, file); return r != null ? r : new File(file.trim()).getName(); }
    static String folder(String rel) { int i = rel.lastIndexOf('/'); return i < 0 ? "" : rel.substring(0, i); }
    static String name(String rel) { return rel.substring(rel.lastIndexOf('/') + 1); }
    /** A name without its last ending. */
    static String stem(String name) { int i = name.lastIndexOf('.'); return i > 0 ? name.substring(0, i) : name; }
    /** «List/T.f137.mp4» → «List/T.mp4», «T.mp4.part» → «T.mp4». */
    static String streamBase(String rel) { return rel.replaceAll("\\.part$", "").replaceAll("\\.f\\d[\\w-]*\\.(\\w+)$", ".$1"); }

    private static final String MEDIA = "(?:mp4|mkv|webm|m4v|mov|flv|avi|3gp|ts|m4a|mp3|opus|ogg|oga|flac|wav|aac|mka|mhtml)", SUBS = "(?:srt|vtt|ass|ssa|ttml|lrc|srv[123]|json3)";
    /** What yt-dlp puts between the name and the ending of a stream it will join (f137, f616-drc, fhls-1080), and its marks of an unfinished file. */
    private static final String STREAM = "f(?:\\d|hls|dash|http)[a-z0-9_-]*", OPEN = "(?:\\.(?:part|ytdl|temp|aria2)|(?<=\\.part)-frag\\d+)";
    /** A subtitle's language as yt-dlp writes it: en, zh-hans, en-j3pypqv-e1s, and the app's own «en-ar». */
    private static final String LANGUAGE = "[a-z]{2,3}(?:[-_][a-z0-9_-]{1,30})?";
    private static final Pattern OWN = Pattern.compile("(?:info\\.json|description|annotations\\.xml|nfo|chapters\\.txt|comments\\.txt|(?:(?:(?:" + STREAM + "\\.temp|temp\\." + STREAM + "|" + STREAM + "|temp)\\.)?" + MEDIA + "|(?:" + LANGUAGE + "\\.)?" + SUBS + "|live_chat\\.json|jpe?g|png|webp|gif|avif)" + OPEN + "*)");
    private static final Pattern TWIN = Pattern.compile(MEDIA);
    private static final Pattern PIECE = Pattern.compile(".*" + OPEN + "|.+\\." + MEDIA);
    private static String rest(String stem, String name) { return !stem.isEmpty() && name.startsWith(stem + ".") ? name.substring(stem.length() + 1).toLowerCase(Locale.ROOT) : null; }
    /** Whether `name` is a file the video whose name is `stem` left: its streams and pieces, its subtitles by language, its
     *  cover, its facts (yt-dlp's and the app's, src/downloads/sidecars.ts). A name that only begins alike — «Talk 1» and «Talk 10», «Talk.part2» — is another file. */
    static boolean own(String stem, String name) { String r = rest(stem, name); return r != null && OWN.matcher(r).matches(); }
    /** The files to delete with a video, among `names` (what its folder holds): the file itself, what it left, and the
     *  parts it was split into. `others`: the other downloads' files there — never touched, and where one has the same name
     *  with another ending, what stands beside it stays too: it may be that one's. `whole`: this video is finished (its file
     *  is its own, though a second entry may show it); one that is not may bear the name of one that is. */
    static List<String> toDelete(String main, boolean whole, List<String> parts, List<String> others, List<String> names) {
        String st = stem(main); boolean shared = false; for (String o : others) if (stem(o).equals(st) && !(whole && o.equals(main))) shared = true;
        // («Talk.mp3» beside a finished «Talk.mp4»: the same page's sound, taken before and since cleared from the list.)
        if (whole) for (String n : names) if (!n.equals(main) && TWIN.matcher(String.valueOf(rest(st, n))).matches()) shared = true;
        List<String> out = new ArrayList<>();
        for (String n : names) {
            if (whole && n.equals(main)) { out.add(n); continue; }
            if (others.contains(n)) continue;
            String r = rest(st, n);
            if (n.equals(main) || parts.contains(n) || own(st, n) && (!shared || !whole && PIECE.matcher(r).matches())) out.add(n);
        }
        return out;
    }
    interface Names { List<String> of(String folder); }
    private static List<String> here(List<String> rels, String folder) { List<String> o = new ArrayList<>(); for (String r : rels) if (folder(r).equals(folder)) o.add(name(r)); return o; }
    /** All of it, for one video or a whole list (`mains`: every file it finished), as paths relative to the download folder. */
    static List<String> plan(List<String> mains, boolean whole, List<String> parts, List<String> others, Names names) {
        List<String> out = new ArrayList<>();
        for (String m : mains) { String d = folder(m); if (name(m).isEmpty()) continue; for (String n : toDelete(name(m), whole, here(parts, d), here(others, d), names.of(d))) { String p = d.isEmpty() ? n : d + "/" + n; if (!out.contains(p)) out.add(p); } }
        return out;
    }
    /** What a folder in the download folder holds. */
    static List<String> names(File dir, String folder) { File[] k = (folder.isEmpty() ? dir : new File(dir, folder)).listFiles(); List<String> o = new ArrayList<>(); if (k != null) for (File f : k) if (!f.isDirectory()) o.add(f.getName()); return o; }
    /** Deleted, and a list's folder with them once nothing is left in it. */
    static void delete(File dir, List<String> rels) { for (String r : rels) new File(dir, r).delete(); tidy(dir, rels); }
    /** The folders `rels` lay in, taken away when they are empty (never the download folder itself). */
    static void tidy(File dir, List<String> rels) {
        java.util.Set<String> folders = new java.util.LinkedHashSet<>(); for (String r : rels) if (!folder(r).isEmpty()) folders.add(folder(r));
        for (String f : folders) { File d = new File(dir, f); String[] left = d.list(); if (left != null && left.length == 0) d.delete(); }
    }

    /** The folder a list of arguments saves into («-o Folder/03 - %(title)…»), when it is written out — «%%» is a «%» —; null for one in the download folder itself or named by yt-dlp. */
    static String folderOf(List<String> args) {
        for (int i = 0; i + 1 < args.size(); i++) {
            if (!args.get(i).equals("-o")) continue; String o = args.get(i + 1); if (o.matches("(?s)^(chapter|thumbnail|subtitle):.*")) continue;
            int k = o.indexOf('/'); if (k < 0) return null; String d = o.substring(0, k); if (d.replace("%%", "").indexOf('%') >= 0) return null;
            d = d.replace("%%", "%"); return d.isEmpty() || d.equals(".") || d.equals("..") ? null : d;
        }
        return null;
    }
    /** Where a video kept by an earlier version is: its list's folder was left out of its name. Null: where it says, or nowhere to be found. */
    static String movedTo(File dir, String name, List<String> args) {
        boolean inFolder = false; for (int i = 0; i + 1 < args.size(); i++) if (args.get(i).equals("-o") && !args.get(i + 1).startsWith("chapter:") && args.get(i + 1).indexOf('/') >= 0) inFolder = true;
        if (name.isEmpty() || name.indexOf('/') >= 0 || !inFolder || new File(dir, name).isFile()) return null;
        String f = folderOf(args); if (f != null && new File(dir, f + "/" + name).isFile()) return f + "/" + name;
        File[] ds = dir.listFiles(File::isDirectory); String one = null; if (ds != null) for (File d : ds) if (new File(d, name).isFile()) { if (one != null) return null; one = d.getName() + "/" + name; }
        return one;
    }

    /** `KTSUB|` + the languages asked for that the page has + `|` + the files written (JSON): those without one. yt-dlp
     *  leaves a subtitle the site refuses out and goes on with the video (--ignore-errors). */
    static List<String> subsMissed(String line) {
        List<String> out = new ArrayList<>(); String[] p = line.split("\\|", 3); if (p.length < 3 || !p[0].equals("KTSUB")) return out;
        for (String l0 : p[1].split(",")) { String l = l0.trim(); if (l.isEmpty() || l.equals("NA") || l.equals("live_chat") || !l.matches("[A-Za-z0-9_-]{1,40}")) continue; if (!Pattern.compile("\\." + l + "\\.[A-Za-z0-9]+\"").matcher(p[2]).find()) out.add(l); }
        return out;
    }
    /** The languages of `langs` with no subtitle beside the video among `names`. */
    static List<String> subsAbsent(String stem, List<String> langs, List<String> names) {
        List<String> out = new ArrayList<>(); for (String l : langs) { boolean there = false; for (String n : names) if (n.startsWith(stem + "." + l + ".") && n.substring(stem.length() + l.length() + 2).matches(SUBS)) there = true; if (!there) out.add(l); }
        return out;
    }
    /** The run that fetches only the subtitles missed, beside the finished video (`main`, relative): what the page's list
     *  says of where from and how kept, nothing that touches the video. */
    static List<String> subsArgs(List<String> args, List<String> langs, String main) {
        List<String> out = new ArrayList<>(Arrays.asList("--skip-download", "--ignore-errors", "--write-subs"));
        for (int i = 0; i < args.size(); i++) { String a = args.get(i);
            if (a.equals("--write-auto-subs") || a.equals("--yes-playlist") || a.equals("--no-playlist")) out.add(a);
            else if ((a.equals("--sub-format") || a.equals("--convert-subs") || a.equals("--add-header") || a.equals("--playlist-items") || a.equals("--retries")) && i + 1 < args.size()) { out.add(a); out.add(args.get(++i)); } }
        String d = folder(main); out.addAll(Arrays.asList("--sub-langs", String.join(",", langs), "-o", ((d.isEmpty() ? "" : d + "/") + stem(name(main))).replace("%", "%%") + ".%(ext)s"));
        return out;
    }
    /** A list as it is run: without --throttled-rate, which lists kept from before the update still hold (under 100 KB/s it
     *  made yt-dlp ask the site for the video again every few seconds — on a slow connection nothing was ever finished). */
    static List<String> runnable(List<String> args) { List<String> out = new ArrayList<>(); for (int i = 0; i < args.size(); i++) if (args.get(i).equals("--throttled-rate")) i++; else out.add(args.get(i)); return out; }
    /** How much of a list to read («1:100»), as --playlist-items takes it. */
    static boolean itemsOk(String s) { return s != null && s.matches("\\d{1,5}:\\d{1,5}"); }
    private static final Pattern BESIDE = Pattern.compile("(?i).*\\.(?:live_chat\\.json|" + SUBS + ")" + OPEN + "*", Pattern.DOTALL);
    /** Whether a file yt-dlp says it writes is something beside the video — a subtitle, a live chat —, not a stream of it. */
    static boolean beside(String file) { return BESIDE.matcher(file.trim()).matches(); }
    private static final Pattern SPLIT = Pattern.compile("^\\[SplitChapters\\] .*?; Destination: (.+)$");
    /** A file the video was split into by its chapters, named in yt-dlp's line; null for any other line. */
    static String part(String line) { Matcher m = SPLIT.matcher(line); return m.find() ? m.group(1).trim() : null; }
    /** A name cut to `max` bytes (UTF-8), never inside a letter, no blank or full stop left at its end. */
    static String cutBytes(String s, int max) {
        int bytes = 0, i = 0; while (i < s.length()) { int cp = s.codePointAt(i); int n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4; if (bytes + n > max) return s.substring(0, i).replaceAll("[ .]+$", ""); bytes += n; i += Character.charCount(cp); }
        return s;
    }
}
