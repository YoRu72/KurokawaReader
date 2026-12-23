package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Automatic captions made readable: a site's rolling captions say every line two or three times once they are an .srt
 *  (each cue holds the last line and the new one). The lines said already are left out, a cue with nothing new makes the
 *  one before it longer; a file whose lines do not roll is left alone. The computer's copy is kt-core captions.rs; both
 *  run core/kt-core/src/captions-cases.txt (tests/native/VideoT.java). */
final class KtCaptions {
    static final class Cue { final long start; long end; final List<String> lines; Cue(long s, long e, List<String> l) { start = s; end = e; lines = l; }
        @Override public String toString() { return start + "-" + end + ":" + String.join(" / ", lines); } }
    private KtCaptions() {}

    private static int overlap(List<String> a, List<String> b) { for (int k = Math.min(a.size(), b.size()); k > 0; k--) if (a.subList(a.size() - k, a.size()).equals(b.subList(0, k))) return k; return 0; }
    /** (Said again at once, not a word that comes twice in a talk.) */
    private static int rolls(List<Cue> cs, int i) { return i > 0 && cs.get(i).start - cs.get(i - 1).end <= 150 ? overlap(cs.get(i - 1).lines, cs.get(i).lines) : 0; }
    /** null: they do not roll. */
    static List<Cue> unroll(List<Cue> cues) {
        List<Cue> cs = new ArrayList<>(); for (Cue c : cues) { List<String> l = new ArrayList<>(); for (String x : c.lines) if (!x.trim().isEmpty()) l.add(x.trim()); if (!l.isEmpty()) cs.add(new Cue(c.start, c.end, l)); }
        int n = 0; for (int i = 1; i < cs.size(); i++) if (rolls(cs, i) > 0) n++; if (n < 3 || n * 5 < (cs.size() - 1) * 2) return null;
        List<Cue> out = new ArrayList<>(); for (int i = 0; i < cs.size(); i++) { Cue c = cs.get(i); List<String> rest = c.lines.subList(rolls(cs, i), c.lines.size());
            if (!rest.isEmpty()) out.add(new Cue(c.start, c.end, new ArrayList<>(rest))); else if (!out.isEmpty()) out.get(out.size() - 1).end = Math.max(out.get(out.size() - 1).end, c.end); }
        return out;
    }
    private static final Pattern TIMES = Pattern.compile("(\\d{1,2}):(\\d{2}):(\\d{2})[,.](\\d{3})\\s*-->\\s*(\\d{1,2}):(\\d{2}):(\\d{2})[,.](\\d{3})");
    private static long ms(Matcher m, int g) { return ((Long.parseLong(m.group(g)) * 60 + Long.parseLong(m.group(g + 1))) * 60 + Long.parseLong(m.group(g + 2))) * 1000 + Long.parseLong(m.group(g + 3)); }
    private static String time(long t) { return String.format(Locale.ROOT, "%02d:%02d:%02d,%03d", t / 3600000, t / 60000 % 60, t / 1000 % 60, t % 1000); }
    /** An .srt's text without the lines said twice (null: nothing to do). */
    static String cleanSrt(String text) {
        List<Cue> cues = new ArrayList<>(); Cue at = null;
        for (String l : text.replace("\r", "").replace("\uFEFF", "").split("\n", -1)) { Matcher m = TIMES.matcher(l); if (m.find()) { if (at != null) number(at); at = new Cue(ms(m, 1), ms(m, 5), new ArrayList<>()); cues.add(at); } else if (at != null) at.lines.add(l.replaceAll("<[^>]*>", "")); }
        List<Cue> out = unroll(cues); if (out == null) return null; StringBuilder sb = new StringBuilder(); int n = 1;
        for (Cue c : out) sb.append(n++).append('\n').append(time(c.start)).append(" --> ").append(time(c.end)).append('\n').append(String.join("\n", c.lines)).append("\n\n"); return sb.toString();
    }
    /** (The next cue's number stands under this one's text, after an empty line.) */
    private static void number(Cue c) { int i = c.lines.size() - 1; if (i >= 0 && c.lines.get(i).trim().matches("\\d+") && (i == 0 || c.lines.get(i - 1).trim().isEmpty())) c.lines.remove(i); }
}
