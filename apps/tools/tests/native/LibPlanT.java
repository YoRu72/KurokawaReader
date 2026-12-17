// KtLibPlan's rules, run outside Android (tests/native/libplan.sh): covers, frame times, sample sizes, tracks.
public class LibPlanT {
    static int fails = 0;
    static void ok(String what, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + what); if (!c) fails++; }
    public static void main(String[] a) {
        ok("a cover of the video's own name first, any case", "Ep 01.JPG".equals(KtLibPlan.coverFor("Ep 01.mkv", new String[] { "cover.jpg", "Ep 01.JPG", "Ep 02.png" })));
        ok("then the folder's poster before its cover", "poster.webp".equals(KtLibPlan.coverFor("Film.mp4", new String[] { "cover.png", "poster.webp", "notes.txt" })));
        ok("none: null", KtLibPlan.coverFor("Film.mp4", new String[] { "Film.srt", "readme.md" }) == null && KtLibPlan.coverFor("x.mp4", null) == null);
        ok("no share chosen: the reader's own way", KtLibPlan.frameAtUs(60_000, -1) == -1L);
        ok("the start", KtLibPlan.frameAtUs(60_000, 0) == 0L);
        ok("a quarter in", KtLibPlan.frameAtUs(60_000, 25) == 15_000_000L);
        ok("held inside the video", KtLibPlan.frameAtUs(60_000, 100) == 59_900_000L && KtLibPlan.frameAtUs(0, 50) == 0L);
        ok("sample sizes: powers of two, never below the size asked", KtLibPlan.sampleSize(4000, 3000, 320) == 8 && KtLibPlan.sampleSize(300, 200, 320) == 1 && KtLibPlan.sampleSize(0, 0, 320) == 1);
        ok("track kinds", "video".equals(KtLibPlan.trackType("video/avc")) && "audio".equals(KtLibPlan.trackType("audio/opus")) && "subtitle".equals(KtLibPlan.trackType("application/x-subrip")) && "subtitle".equals(KtLibPlan.trackType("text/x-ssa")) && "subtitle".equals(KtLibPlan.trackType("application/pgs")) && "other".equals(KtLibPlan.trackType("application/octet-stream")) && "other".equals(KtLibPlan.trackType(null)));
        ok("codec names as ffprobe gives them", "h264".equals(KtLibPlan.codecOf("video/avc")) && "hevc".equals(KtLibPlan.codecOf("VIDEO/HEVC")) && "aac".equals(KtLibPlan.codecOf("audio/mp4a-latm")) && "subrip".equals(KtLibPlan.codecOf("application/x-subrip")) && "ass".equals(KtLibPlan.codecOf("text/x-ssa")) && "hdmv_pgs_subtitle".equals(KtLibPlan.codecOf("application/pgs")) && "x-foo".equals(KtLibPlan.codecOf("video/x-foo")));
        ok("containers", "matroska".equals(KtLibPlan.containerOf("/a/b.MKV")) && "mp4".equals(KtLibPlan.containerOf("c.m4v")) && "mpegts".equals(KtLibPlan.containerOf("d.m2ts")) && "".equals(KtLibPlan.containerOf("noext")));
        if (fails > 0) { System.out.println(fails + " failed"); System.exit(1); }
        System.out.println("all passed");
    }
}
