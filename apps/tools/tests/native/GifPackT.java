import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.List;

/** tests/native/gifpack.sh: the phone's half of the High-quality GIF add-on (KtGifPackPlan) on the cases the page's
 *  twin and the shell's Rust share (tests/data/gifpack-cases.txt: the progress lines, the work folder's name), and its
 *  own rules: «{work}» filled in, refusals, the frames in order, the command through the linker on Android 10+. */
public class GifPackT {
    static int fails = 0, passes = 0;
    static void ok(String n, boolean c) { if (c) passes++; else { fails++; System.out.println("FAIL " + n); } }
    public static void main(String[] a) throws Exception {
        List<String> lines = Files.readAllLines(Paths.get(a[0]), java.nio.charset.StandardCharsets.UTF_8);
        int prog = 0, work = 0;
        for (String l : lines) {
            String[] p = l.split("\t", -1);
            if (p[0].equals("line") && p.length >= 3) { int[] r = KtGifPackPlan.progress(p[1]); String got = r == null ? "-" : r[0] + "/" + r[1]; ok("progress «" + p[1] + "» → " + p[2] + " (got " + got + ")", got.equals(p[2])); prog++; }
            if (p[0].equals("work") && p.length >= 3) { String[] in = p[1].split("\\|", -1); String want = p[2].split("\\|", -1)[0]; String name = want.substring(Math.max(want.lastIndexOf('/'), want.lastIndexOf('\\')) + 1); ok("work name of «" + in[1] + "»", KtGifPackPlan.workName(in[1]).equals(name)); work++; }
        }
        ok("the shared progress and work cases were read", prog >= 6 && work >= 3);
        ok("{work} filled in, nothing else touched", KtGifPackPlan.stage1(KtGifPackPlan.list("-i", "/v/{work}.mkv", "{work}/frame%06d.png"), "/c/kt-gifpack-x").equals(Arrays.asList("-i", "/v/{work}.mkv", "/c/kt-gifpack-x/frame%06d.png")));
        ok("refused: too many frames", KtGifPackPlan.refusal(1600, 1500, 10, 100).equals("frames:1600:1500"));
        ok("refused: not enough room", KtGifPackPlan.refusal(10, 1500, 500, 100).equals("space:500:100"));
        ok("refused: free space unknown (0)", KtGifPackPlan.refusal(10, 1500, 1, 0).startsWith("space:"));
        ok("allowed", KtGifPackPlan.refusal(1501, 1500, 100, 100).isEmpty());
        ok("frames in order, nothing else", KtGifPackPlan.frames(new String[] { "frame000010.png", "stills.txt", "frame000002.png", "frame000001.png", "x.png" }).equals(Arrays.asList("frame000001.png", "frame000002.png", "frame000010.png")));
        List<String> c = KtGifPackPlan.command(34, true, "/d/gif-encoder", KtGifPackPlan.list("--fps=12", "-o", "/o/a.gif"), KtGifPackPlan.list("frame000001.png"));
        ok("Android 10+: through the 64-bit linker", c.equals(Arrays.asList("/system/bin/linker64", "/d/gif-encoder", "--fps=12", "-o", "/o/a.gif", "frame000001.png")));
        ok("before Android 10: run directly", KtGifPackPlan.command(28, true, "/d/gif-encoder", KtGifPackPlan.list("-o", "x"), KtGifPackPlan.list()).get(0).equals("/d/gif-encoder"));
        System.out.println(fails == 0 ? "all passed (" + passes + ")" : "errors: " + fails);
        System.exit(fails == 0 ? 0 : 1);
    }
}
