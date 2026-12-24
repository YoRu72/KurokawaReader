package app.kurokawa.tools;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/** tests/native/gifrun.sh: KtGifRun with the machine's ffmpeg and the host build of the Rust core. */
public class GifRunT {
    static int fails = 0, passes = 0;
    static void ok(String n, boolean c, Object said) { if (c) passes++; else { fails++; System.out.println("FAIL " + n + " — " + said); } }
    static File dir;
    static List<String> frames(String input) {
        return new ArrayList<>(Arrays.asList("ffmpeg", "-y", "-hide_banner", "-nostdin", "-ss", "0.2", "-i", input, "-t", "1.5", "-map", "0:v:0", "-an", "-sn", "-vf", "fps=10,scale=160:90:flags=lanczos", "-pix_fmt", "rgba", "-nostats", "-f", "rawvideo", "pipe:1"));
    }
    static KtGifRun.Ask ask(String name) { KtGifRun.Ask a = new KtGifRun.Ask(); a.out = new File(dir, name).getPath(); a.w = 160; a.h = 90; a.fpsMilli = 10000; return a; }
    static KtGifRun.Result make(KtGifRun.Ask a) { return KtGifRun.run(new ProcessBuilder(frames(new File(dir, "clip.mkv").getPath())), a, () -> false, (p) -> {}, (n) -> {}); }
    static byte[] bytes(KtGifRun.Ask a) throws Exception { return Files.readAllBytes(new File(a.out).toPath()); }
    static String sh(String... c) throws Exception { Process p = new ProcessBuilder(c).redirectErrorStream(true).start(); String s = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8).trim(); p.waitFor(); return s; }
    static int at(byte[] b, String s) { return new String(b, StandardCharsets.ISO_8859_1).indexOf(s); }

    public static void main(String[] v) throws Exception {
        dir = new File(v[0]);
        if (v.length > 1) {
            KtGifRun.Ask a = ask("absent.gif"); KtGifRun.Result r = make(a);
            ok("no core: said so before ffmpeg runs, nothing written", r.code == 127 && r.log.equals("no-core") && !new File(a.out).exists(), r.log); end();
        }
        ok("the core is here", KtCore.available(), KtCore.status());
        KtGifRun.Ask a = ask("balanced.gif"); final long[] seen = { 0 };
        KtGifRun.Result r = KtGifRun.run(new ProcessBuilder(frames(new File(dir, "clip.mkv").getPath())), a, () -> false, (p) -> {}, (n) -> seen[0] = n);
        byte[] b = bytes(a);
        ok("made: every frame read, the size said is the file's", r.code == 0 && r.framesIn == 15 && seen[0] == 15 && r.bytes == b.length, r.code + " " + r.log + " " + r.framesIn);
        ok("a player reads it: 15 frames, 1.5 s, 160x90", sh("ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_read_frames:format=duration", "-of", "csv=p=0", a.out).replaceAll("\\s+", " ").equals("160,90,15 1.500000"), sh("ffprobe", "-v", "error", "-count_frames", "-show_entries", "stream=width,height,nb_read_frames:format=duration", "-of", "csv=p=0", a.out));
        // The computer's way in, on the same frames: the same file, byte for byte.
        String line = String.join(" ", frames(new File(dir, "clip.mkv").getPath()).stream().map((x) -> "'" + x + "'").toArray(String[]::new));
        for (String q : new String[] { "small", "balanced", "best" }) {
            KtGifRun.Ask x = ask("phone-" + q + ".gif"); x.quality = q; make(x);
            sh("sh", "-c", line + " 2>/dev/null | '" + dir + "/gifcli' 160 90 10 " + q + " 0 '" + dir + "/pc-" + q + ".gif'");
            File pc = new File(dir, "pc-" + q + ".gif");
            ok("the phone's «" + q + "» is the computer's, byte for byte", pc.isFile() && Arrays.equals(bytes(x), Files.readAllBytes(pc.toPath())), bytes(x).length + " / " + pc.length());
        }
        KtGifRun.Ask l = ask("lossy.gif"); l.lossy = 90; make(l); KtGifRun.Ask n = ask("lossless.gif"); n.lossy = 0; make(n);
        ok("lossy makes it smaller", bytes(l).length < bytes(n).length, bytes(l).length + " / " + bytes(n).length);
        KtGifRun.Ask m = ask("motion.gif"); m.lossy = 0; m.motion = 0; make(m);
        ok("motion quality changes it", !Arrays.equals(bytes(m), bytes(n)), bytes(m).length);
        KtGifRun.Ask f = ask("fast.gif"); f.lossy = 0; f.fast = true; make(f);
        ok("fast changes it", !Arrays.equals(bytes(f), bytes(n)), bytes(f).length);
        KtGifRun.Ask o = ask("once.gif"); o.loop = -1; make(o); KtGifRun.Ask t = ask("three.gif"); t.loop = 3; make(t);
        int i = at(bytes(t), "NETSCAPE2.0");
        ok("loop: once has no loop block, three times says 3, for ever 0", at(bytes(o), "NETSCAPE2.0") < 0 && i > 0 && bytes(t)[i + 13] == 3 && b[at(b, "NETSCAPE2.0") + 13] == 0, i);
        // A cancel in the middle: nothing left, ffmpeg ended.
        AtomicBoolean stop = new AtomicBoolean(); AtomicReference<Process> proc = new AtomicReference<>(); KtGifRun.Ask c = ask("cancel.gif");
        KtGifRun.Result rc = KtGifRun.run(new ProcessBuilder("ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10", "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1"), c, stop::get, proc::set, (k) -> { if (k == 5) stop.set(true); });
        ok("cancelled: said so, no file, ffmpeg ended", rc.cancelled && rc.code == 255 && !new File(c.out).exists() && !proc.get().isAlive(), rc.code + " " + rc.log);
        KtGifRun.Ask x = ask("bad.gif"); KtGifRun.Result rb = KtGifRun.run(new ProcessBuilder(frames(new File(dir, "gone.mkv").getPath())), x, () -> false, (p) -> {}, (k) -> {});
        ok("a file ffmpeg cannot read: its reason, no file", rb.code == 1 && rb.log.contains("No such file") && !new File(x.out).exists(), rb.log);
        KtGifRun.Ask w = ask("no/folder/x.gif"); KtGifRun.Result rw = make(w);
        ok("a folder that cannot be written: said so", rw.code == 1 && rw.log.startsWith("write:"), rw.log);
        KtGifRun.Ask z = ask("zero.gif"); z.w = 0; ok("no size: refused", make(z).code == 1, "");
        ok("only a plan whose frames come to the pipe is run", KtGifRun.toPipe(frames("a")) && !KtGifRun.toPipe(Arrays.asList("-i", "a", "b.mp4")) && !KtGifRun.toPipe(null), "");
        end();
    }
    static void end() { System.out.println(fails == 0 ? "gifrun: all passed (" + passes + ")" : "gifrun: errors " + fails); System.exit(fails == 0 ? 0 : 1); }
}
