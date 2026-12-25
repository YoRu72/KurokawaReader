/** KtMangaService.Rest by a clock of its own: the engine looks when it said it would, and says when it may be let go. */
public class MangaRestT {
    static int fails = 0;
    static void ok(String what, boolean good, Object got) { System.out.println((good ? "ok   " : "FAIL ") + what + (good ? "" : "  — " + got)); if (!good) fails++; }

    /** Out of sight at 0, the last question at `asked`, chapters until `until`: when it goes. */
    static long goes(long asked, long until) {
        Rest r = new Rest(); long now = 0, ms = r.unseen(0); int looks = 0;
        while (now < 3_600_000) {
            if (ms < 0) { now = until; ms = 1000; }     // (told that they are over: it looks a second later)
            now += ms; looks++; ms = r.look(now, now < asked ? 0 : now - asked, now < until, false); if (ms == 0) { if (looks > 6) ok("few looks", false, looks); return now; }
        }
        return -1;
    }

    public static void main(String[] a) {
        ok("nobody asks: after a minute", goes(-600_000, 0) == 60_000, goes(-600_000, 0));
        ok("asked just before it was left: no later", goes(0, 0) == 60_000, goes(0, 0));
        ok("asked behind the app: half a minute after that", goes(55_000, 0) == 85_000, goes(55_000, 0));
        ok("never later than two minutes after the last question", goes(100_000, 0) <= 220_000 && goes(100_000, 0) >= 130_000, goes(100_000, 0));
        long d = goes(600_000, 600_000); ok("not while chapters come, and soon after them", d >= 630_000 && d <= 661_000, d);

        Rest r = new Rest(); ok("the app is seen: never", r.look(5_000_000, 5_000_000, false, false) == -1 && r.look(5_000_000, 5_000_000, false, true) == -1, "");
        r.unseen(0); r.seen(); ok("back before: nothing", r.look(60_000, 60_000, false, false) == -1, "");
        long w = r.unseen(70_000); ok("left again: counted anew", w == 60_000 && r.look(100_000, 100_000, false, false) == 30_000, w);
        ok("told twice: counted from the first", r.unseen(110_000) == 20_000, "");

        // Stopped by the phone for an hour, and going on because its reader is back.
        r = new Rest(); r.unseen(0); w = r.look(3_600_000, 3_600_000, false, false); ok("much later than planned: a moment for the reader to say so", w > 0 && w <= 3000, w);
        ok("nobody came: now", r.look(3_600_000 + w, 3_600_000, false, false) == 0, "");
        r = new Rest(); r.unseen(0); r.look(3_600_000, 3_600_000, false, false); r.seen(); ok("somebody did: never", r.look(3_603_000, 3_603_000, false, false) == -1, "");

        r = new Rest(); r.unseen(0); ok("the phone is short of memory: at once", r.look(5_000, 40_000, false, true) == 0, "");
        r = new Rest(); r.unseen(0); ok("but not in the middle of something", r.look(5_000, 0, false, true) == 30_000 && r.look(6_000, 40_000, true, true) == -1, "");
        System.out.println(fails > 0 ? "mangarest: " + fails + " FAILED" : "mangarest: passed"); if (fails > 0) System.exit(1);
    }
}
