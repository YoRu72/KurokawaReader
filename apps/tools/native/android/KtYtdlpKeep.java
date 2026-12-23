package app.kurokawa.tools;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Which yt-dlp runs: the one in use, the last with which a download ended well, those marked bad; stable or nightly —
 * the rules of core/kt-core/src/videokeep.rs, which the computer uses (both read videokeep-cases.txt). The other versions
 * lie beside the one in use, by their names (`dir`/<version>). No Android class: tests/native/video.sh runs it.
 */
final class KtYtdlpKeep {
    String current = "", good = "", trial = ""; final List<String> bad = new ArrayList<>();

    static boolean isVersion(String v) { return v != null && v.matches("\\d{1,8}(\\.\\d{1,8}){2,3}"); }
    /** A nightly's version has the time after the date. */
    static boolean isNightly(String v) { return v != null && v.split("\\.").length == 4; }
    /** The day a version was made, «2026-12-06»; null when it is not a dated one. */
    static String dateOf(String v) { if (!isVersion(v)) return null; String[] p = v.split("\\."); int y = Integer.parseInt(p[0]), m = Integer.parseInt(p[1]), d = Integer.parseInt(p[2]); return y >= 2020 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", y, m, d) : null; }

    private static boolean takes(List<String> bad, String have, String v) { return !v.isEmpty() && !bad.contains(v) && (have.isEmpty() || KtYtdlp.older(have, v)); }
    /** Whether the nightly releases are looked at too: by the setting, or a site changed and stable has nothing newer. */
    static boolean asksNightly(String channel, String have, String stable, boolean changed, List<String> bad) { return "nightly".equals(channel) || !"stable".equals(channel) && changed && !takes(bad, have, stable); }
    /** The version to fetch, or null. */
    static String choose(String channel, String have, String stable, String nightly, boolean changed, List<String> bad) {
        if ("nightly".equals(channel) && takes(bad, have, nightly)) return nightly;
        if ("stable".equals(channel) && isNightly(have) && takes(bad, "", stable)) return stable;
        if (takes(bad, have, stable)) return stable;
        return asksNightly(channel, have, stable, changed, bad) && takes(bad, have, nightly) ? nightly : null;
    }

    static KtYtdlpKeep parse(String t) {
        KtYtdlpKeep k = new KtYtdlpKeep();
        for (String l : t.split("\n")) { int i = l.indexOf('='); if (i < 0) continue; String b = l.substring(i + 1).trim(), v = isVersion(b) ? b : "";
            switch (l.substring(0, i).trim()) { case "current": k.current = v; break; case "good": k.good = v; break; case "trial": k.trial = v; break; case "bad": for (String x : b.split(",")) if (isVersion(x)) k.bad.add(x); break; default: } }
        // (A trial the app's end cut short is decided by nothing: the new one is in use again.)
        if (!k.trial.isEmpty()) { k.current = k.trial; k.trial = ""; }
        return k;
    }
    String text() { return "current=" + current + "\ngood=" + good + "\nbad=" + String.join(",", bad) + "\ntrial=" + trial + "\n"; }
    static KtYtdlpKeep read(File f) { try { return parse(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)); } catch (IOException e) { return new KtYtdlpKeep(); } }
    void write(File f) { try { f.getParentFile().mkdirs(); File tmp = new File(f.getPath() + ".tmp"); Files.write(tmp.toPath(), text().getBytes(StandardCharsets.UTF_8)); if (!tmp.renameTo(f)) tmp.delete(); } catch (IOException ignored) {} }

    private void mark(String v) { if (!v.isEmpty() && !bad.contains(v)) { bad.add(v); if (bad.size() > 12) bad.remove(0); } }
    void placed(String v) { current = v; trial = ""; }
    /** A download ended well with `v`. */
    void works(String v) { if (v.equals(current) && trial.isEmpty()) good = v; }
    /** `v` does not start → what runs instead («»: none, it is fetched anew). One that worked before is not bad: its file is. */
    String broken(String v) { if (!v.equals(good)) mark(v); if (current.equals(v) || current.isEmpty()) current = good.equals(v) ? "" : good; return current; }
    boolean canBack() { return !good.isEmpty() && !good.equals(current) && trial.isEmpty(); }
    /** The one in use set aside for the last good one, for one download → the version that runs, or null. */
    String suspect() { if (!canBack()) return null; trial = current; current = good; return current; }
    /** How that download ended: well → the one set aside is bad; not → it is in use again. */
    void verdict(boolean ok) { String t = trial; trial = ""; if (t.isEmpty()) return; if (ok) mark(t); else current = t; }
    private static void newestFirst(List<String> l) { l.sort((a, b) -> a.equals(b) ? 0 : KtYtdlp.older(a, b) ? 1 : -1); }
    /** The version «Go back» goes to, of those here; null when there is none. */
    String backTo(List<String> here) { List<String> c = new ArrayList<>(); for (String v : here) if (KtYtdlp.older(v, current) && !bad.contains(v)) c.add(v); newestFirst(c); return c.isEmpty() ? null : c.get(0); }
    /** «Go back» pressed: the one in use marked bad, so no update brings it again. */
    String goBack(List<String> here) { String to = backTo(here); if (to == null) return null; String was = current; current = to; mark(was); trial = ""; if (good.equals(was)) good = to; return to; }
    /** Those of `here` no longer needed: all but the one in use, the last good one, and the two newest others. */
    List<String> sweep(List<String> here) { List<String> o = new ArrayList<>(here), out = new ArrayList<>(); o.removeAll(Arrays.asList(current, good, trial)); newestFirst(o); int left = 2; for (String v : o) if (left > 0 && !bad.contains(v)) left--; else out.add(v); return out; }
}
