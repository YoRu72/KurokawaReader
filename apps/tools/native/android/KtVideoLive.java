package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A live download stopped by hand, or cut off: what it left in the folder, and the ffmpeg run that makes a playable video
 * of it — kt-core's videolive.rs on a phone, checked against the same videolive-cases.txt (tests/native/video.sh). No
 * Android class.
 */
final class KtVideoLive {
    private KtVideoLive() {}
    static final class Kept { final List<String> inputs = new ArrayList<>(), leftovers = new ArrayList<>(); String stem = ""; }
    private static final Pattern STREAM = Pattern.compile("^(.+)\\.f\\d[A-Za-z0-9_-]*\\.([^.]+)$", Pattern.DOTALL);
    private static final List<String> KINDS = Arrays.asList("mp4", "mkv", "webm", "m4a", "mka", "ts", "flv", "mov", "aac", "opus", "mp3");
    /** «Title.f299.mp4» → «Title.mp4»; null: a file of its own. */
    private static String wholeName(String n) { Matcher m = STREAM.matcher(n); return m.matches() ? m.group(1) + "." + m.group(2) : null; }
    private static boolean taken(String stem, List<String> names) { for (String k : KINDS) for (String n : names) if (n.equalsIgnoreCase(stem + "." + k)) return true; return false; }
    /** One of its streams, finished or not; a finished whole file is another's, or an earlier one. */
    private static boolean mine(String n, String stem) {
        boolean open = n.endsWith(".part"); String base = open ? n.substring(0, n.length() - 5) : n, w = wholeName(base), full = w != null ? w : base;
        return (open || w != null) && KtVideoFiles.stem(full).equals(stem) && KINDS.contains(full.substring(full.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT));
    }

    /** ffmpeg ended when the yt-dlp that started it was: stopped, yt-dlp leaves it running, and it goes on writing the file (`path`, as
     *  yt-dlp named it) as long as the stream lasts. Asked to finish first, so that what it wrote is whole. */
    static void endRest(String path) {
        List<String> left = running(path); for (int i = 0; i < 50 && !left.isEmpty(); i++) { if (i == 0 || i == 30) for (String p : left) try { new ProcessBuilder("kill", i == 0 ? "-2" : "-9", p).start().waitFor(); } catch (Exception ignored) {} try { Thread.sleep(100); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; } left = running(path); }
    }
    private static List<String> running(String path) {
        List<String> out = new ArrayList<>(); java.io.File[] ps = new java.io.File("/proc").listFiles(); if (ps == null || path == null || path.length() < 4) return out;
        for (java.io.File p : ps) { if (!p.getName().matches("\\d+")) continue; java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); try (java.io.InputStream in = new java.io.FileInputStream(new java.io.File(p, "cmdline"))) { byte[] c = new byte[4096]; for (int n; (n = in.read(c)) > 0 && b.size() < 1 << 18; ) b.write(c, 0, n); } catch (java.io.IOException e) { continue; }   // (another app's, or gone)
            String l = new String(b.toByteArray(), java.nio.charset.StandardCharsets.UTF_8); String[] a = l.split("\0"); if (l.contains(path) && (a[0].endsWith("ffmpeg") || a[0].endsWith("ffmpeg.so") || a.length > 1 && a[1].endsWith("ffmpeg"))) out.add(p.getName()); }
        return out;
    }
    /** `own`: the download's file as last named (with its folder), `names` and `sizes`: what stands in that folder. Null when nothing arrived. */
    static Kept kept(String own, List<String> names, List<Long> sizes) {
        own = KtVideoFiles.name(own); String name = KtVideoFiles.stem(wholeName(own) != null ? wholeName(own) : own); if (name.isEmpty()) return null; Kept o = new Kept();
        for (int i = 0; i < names.size(); i++) if (sizes.get(i) > 0 && mine(names.get(i), name)) o.inputs.add(names.get(i));
        if (o.inputs.isEmpty()) return null; o.inputs.sort((a, b) -> Long.compare(sizes.get(names.indexOf(b)), sizes.get(names.indexOf(a))));
        o.stem = name; for (int n = 2; taken(o.stem, names); n++) o.stem = name + " (" + n + ")";
        for (String n : names) { int f = n.indexOf(".part-Frag"); String b = f > 0 ? n.substring(0, f) : n.endsWith(".ytdl") ? n.substring(0, n.length() - 5) : null; if (b != null && mine(b + ".part", name)) o.leftovers.add(n); }
        return o;
    }
    static String[] kinds(boolean audio) { return audio ? new String[] { "m4a", "mka" } : new String[] { "mp4", "mkv" }; }
    static List<String> joinArgs(List<String> inputs, boolean audio, String kind, String out) {
        List<String> a = new ArrayList<>(Arrays.asList("-hide_banner", "-loglevel", "error", "-nostdin", "-y")); for (String i : inputs) a.addAll(Arrays.asList("-fflags", "+genpts+discardcorrupt", "-i", i));
        for (int n = 0; n < inputs.size(); n++) { if (!audio) a.addAll(Arrays.asList("-map", n + ":v?")); a.addAll(Arrays.asList("-map", n + ":a?")); }
        a.addAll(Arrays.asList("-c", "copy")); if (kind.equals("mp4") || kind.equals("m4a")) a.addAll(Arrays.asList("-movflags", "+faststart")); a.add(out); return a;
    }
}
