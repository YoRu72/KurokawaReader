package app.kurokawa.tools;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Tools 0.24: the phone's half of the High-quality GIF add-on — pure (no Android), tested alone by
 * tests/native/gifpack.sh. The page plans both stages with its twin of the shell's planner (src/capture/clipPlan.ts:
 * stage 1's ffmpeg list writing PNG frames into «{work}», stage 2's flags for the add-on's program, the disk need);
 * this class fills in the work folder, refuses what does not fit, names the frames in order and builds the command
 * that runs the add-on's program. The program is a separate executable from its own pack (KtPacks «gif»): an app
 * targeting Android 10+ may not exec a file in its own data folder, so there it is started through the system's
 * dynamic linker (/system/bin/linker64 <program> …), which maps it as a library would be — the one way a downloaded
 * program runs without riding inside the APK.
 */
final class KtGifPackPlan {
    private KtGifPackPlan() {}
    static final String WORK = "{work}";

    /** The work folder's name for a run (as burnplan.rs pack_work_dir: kt-gifpack-<id, safe>). */
    static String workName(String id) {
        StringBuilder b = new StringBuilder();
        for (char c : (id == null ? "" : id).toCharArray()) { if (b.length() >= 80) break; b.append(Character.isLetterOrDigit(c) && c < 128 || c == '-' || c == '_' ? c : '_'); }
        return "kt-gifpack-" + (b.length() == 0 ? "run" : b.toString());
    }
    /** Stage 1's list with «{work}» made the work folder. */
    static List<String> stage1(List<String> planned, String work) {
        List<String> out = new ArrayList<>();
        for (String a : planned) out.add(a.startsWith(WORK) ? work + a.substring(WORK.length()) : a);
        return out;
    }
    /** Why a run is refused before anything is written ("" when it may go): too many frames, or not enough room. */
    static String refusal(long count, long maxFrames, long need, long free) {
        if (maxFrames > 0 && count > maxFrames + 1) return "frames:" + count + ":" + maxFrames;
        if (free <= 0 || free < need) return "space:" + need + ":" + Math.max(0, free);
        return "";
    }
    /** The frame files stage 1 wrote, in order (frame000001.png …). */
    static List<String> frames(String[] names) {
        List<String> v = new ArrayList<>();
        if (names != null) for (String n : names) if (n.startsWith("frame") && n.endsWith(".png")) v.add(n);
        java.util.Collections.sort(v);
        return v;
    }
    /** The command that runs the add-on's program: its flags (the page's plan), then the frames; through the system's
     *  linker on Android 10+ (API 29), directly before. */
    static List<String> command(int sdk, boolean is64, String program, List<String> flags, List<String> frames) {
        List<String> cmd = new ArrayList<>();
        if (sdk >= 29) cmd.add(is64 ? "/system/bin/linker64" : "/system/bin/linker");
        cmd.add(program); cmd.addAll(flags); cmd.addAll(frames);
        return cmd;
    }
    /** The add-on's progress from one line of its output («12/40», «Frame 12 / 40», «12 of 40»; the last such pair). */
    static int[] progress(String line) {
        int[] best = null; int i = 0; int n = line.length();
        while (i < n) {
            if (Character.isDigit(line.charAt(i)) && (i == 0 || !Character.isDigit(line.charAt(i - 1)))) {
                int j = i; while (j < n && Character.isDigit(line.charAt(j))) j++;
                if (j - i <= 9) {
                    int a = Integer.parseInt(line.substring(i, j)); int k = j; while (k < n && line.charAt(k) == ' ') k++;
                    int m = -1; if (k < n && line.charAt(k) == '/') m = k + 1; else if (k + 1 < n && line.charAt(k) == 'o' && line.charAt(k + 1) == 'f') m = k + 2;
                    if (m > 0) { while (m < n && line.charAt(m) == ' ') m++; int e = m; while (e < n && Character.isDigit(line.charAt(e))) e++; if (e > m && e - m <= 9) { int b = Integer.parseInt(line.substring(m, e)); if (b > 0 && a <= b) best = new int[] { a, b }; } }
                    i = Math.max(k, i + 1); continue;
                }
            }
            i++;
        }
        return best;
    }
    static List<String> list(String... xs) { return new ArrayList<>(Arrays.asList(xs)); }
}
