// The download queue's decisions (KtDlRules): which name a download takes in a folder where other downloads are under
// way, whether a hold (Wi-Fi only on mobile data, a low battery) keeps it from starting, what a host is asked next
// time after a download, and whether one resumed while it was still stopping starts again. Run by dlrules.sh.
import java.io.*; import java.util.*;
public class RuT {
  static boolean ok = true;
  static void eq(String what, Object got, Object want) { boolean same = Objects.equals(got, want); if (!same) ok = false; System.out.println((same ? "ok   " : "FAIL ") + what + ": " + got + (same ? "" : " (wanted " + want + ")")); }
  public static void main(String[] a) throws Exception {
    File dir = new File("rules"); dir.mkdirs(); for (File f : dir.listFiles()) f.delete();
    Set<String> none = new HashSet<>();
    // Names. Two downloads of «ep.mkv» into one folder, neither begun: the second waits on the first's name, so it takes «ep (2).mkv».
    Set<String> first = new HashSet<>(Collections.singleton("ep.mkv"));
    eq("two of one name, nothing on disk yet", KtDlRules.pickName(dir, "ep.mkv", false, "rename", first), "ep (2).mkv");
    eq("a third, with (2) taken too", KtDlRules.pickName(dir, "ep.mkv", false, "rename", new HashSet<>(Arrays.asList("ep.mkv", "ep (2).mkv"))), "ep (3).mkv");
    eq("the other's name in another case (storage that ignores case)", KtDlRules.pickName(dir, "EP.mkv", false, "rename", first), "EP (2).mkv");
    eq("Google Drive's two files of one name, conflict «overwrite»: still not one .part", KtDlRules.pickName(dir, "ep.mkv", false, "overwrite", first), "ep (2).mkv");
    eq("conflict «skip»: a download under way is not a file there", KtDlRules.pickName(dir, "ep.mkv", false, "skip", first), "ep (2).mkv");
    eq("this one begun already (its record kept): its name kept", KtDlRules.pickName(dir, "ep.mkv", true, "rename", first), "ep.mkv");
    eq("alone: its name", KtDlRules.pickName(dir, "ep.mkv", false, "rename", none), "ep.mkv");
    new FileOutputStream(new File(dir, "ep.mkv")).close();
    eq("the file there (done before), rename", KtDlRules.pickName(dir, "ep.mkv", false, "rename", none), "ep (2).mkv");
    eq("the file there, skip", KtDlRules.pickName(dir, "ep.mkv", false, "skip", none), null);
    eq("the file there, overwrite", KtDlRules.pickName(dir, "ep.mkv", false, "overwrite", none), "ep.mkv");
    new FileOutputStream(new File(dir, "ep.mkv.part")).close();
    eq("the file there and a .part of no other download (this one's, record lost): kept, to be found by its bytes", KtDlRules.pickName(dir, "ep.mkv", false, "rename", none), "ep.mkv");
    new File(dir, "ep.mkv").delete();
    eq("only another download's .part there", KtDlRules.pickName(dir, "ep.mkv", false, "rename", first), "ep (2).mkv");
    eq("a free name passes over files and .parts and names taken", KtDlRules.freeName(dir, "ep.mkv", new HashSet<>(Collections.singleton("ep (2).mkv"))), "ep (3).mkv");
    // Holds.
    List<String> metered = Collections.singletonList("metered"), battery = Collections.singletonList("battery"), both = Arrays.asList("battery", "metered");
    eq("mobile data, the Wi-Fi only switch on", KtDlRules.holdOf(metered, true, false, false), "metered");
    eq("mobile data, this download marked Wi-Fi only", KtDlRules.holdOf(metered, false, true, false), "metered");
    eq("mobile data, neither", KtDlRules.holdOf(metered, false, false, false), null);
    eq("a low battery holds every download", KtDlRules.holdOf(battery, false, false, false), "battery");
    eq("both, not Wi-Fi only: the battery", KtDlRules.holdOf(both, false, false, false), "battery");
    eq("no hold", KtDlRules.holdOf(Collections.<String>emptyList(), true, true, false), null);
    eq("«download now» asked by the user: not held", KtDlRules.holdOf(both, true, true, true), null);
    // A host's limit after a download.
    eq("refused: what it took", KtDlRules.nextHostLimit(null, 8, true, 3), 3);
    eq("refused again with a limit", KtDlRules.nextHostLimit(6, 8, true, 2), 2);
    eq("no limit known, not refused: none kept", KtDlRules.nextHostLimit(null, 8, false, 8), null);
    eq("a limit of 1, every connection used, not refused: doubles", KtDlRules.nextHostLimit(1, 24, false, 1), 2);
    eq("4 → 8", KtDlRules.nextHostLimit(4, 24, false, 4), 8);
    eq("16 → 24 (no more than asked)", KtDlRules.nextHostLimit(16, 24, false, 16), 24);
    eq("fewer used than allowed (a small file): kept", KtDlRules.nextHostLimit(4, 24, false, 2), 4);
    eq("connections: the first takes what it asks", KtDlRules.share(24, null, 24, 0), 24);
    eq("… the second, the budget spent: four, not one", KtDlRules.share(24, null, 24, 24), 4);
    eq("… what is left when that is more", KtDlRules.share(24, null, 24, 14), 10);
    eq("… never more than its host takes, or than it asks", KtDlRules.share(24, 2, 24, 24) * 10 + KtDlRules.share(1, null, 24, 0), 21);
    java.net.URL own = new java.net.URL("https://www.files.com/a"), dl = new java.net.URL("https://dl.files.com/a"), away = new java.net.URL("https://s3.example/a"), plain = new java.net.URL("http://www.files.com/a");
    eq("a sign-in goes to its own host alone, cookies within the site, neither over plain http; the rest goes along", KtDlRules.sendsOn(own, own, "authorization") && !KtDlRules.sendsOn(own, dl, "Authorization") && KtDlRules.sendsOn(own, dl, "Cookie") && !KtDlRules.sendsOn(own, away, "cookie") && !KtDlRules.sendsOn(own, plain, "Cookie") && !KtDlRules.sendsOn(own, plain, "Authorization") && KtDlRules.sendsOn(own, away, "Referer"), true);
    eq("one site: www. and dl. of it", KtDlRules.sameSite("www.files.com", "dl2.files.com") && KtDlRules.sameSite("a.files.co.uk", "files.co.uk") && KtDlRules.sameSite("X.com", "x.com"), true);
    eq("… not another's storage, another «co.uk», another address", KtDlRules.sameSite("huggingface.co", "cdn.hf.co") || KtDlRules.sameSite("a.co.uk", "b.co.uk") || KtDlRules.sameSite("10.0.0.1", "10.0.1.1") || KtDlRules.sameSite("files.com", null), false);
    int lim = 1, n = 0; while (lim < 24 && n < 50) { lim = KtDlRules.nextHostLimit(lim, 24, false, lim); n++; }
    eq("downloads from 1 back to 24", n, 5);
    // Resumed while it was still stopping.
    eq("resumed while stopping", KtDlRules.restartAfterStop(true, false, "queued"), true);
    eq("resumed, then paused again before it stopped", KtDlRules.restartAfterStop(true, true, "paused"), false);
    eq("not resumed", KtDlRules.restartAfterStop(false, false, "paused"), false);
    eq("removed meanwhile", KtDlRules.restartAfterStop(true, false, "removed"), false);
    // The same torrent asked again (episode 4 of a batch whose episode 3 is in the list): joined, never a second task.
    String hx = "0123456789abcdef0123456789abcdef01234567";
    eq("the same info-hash: joins the one there", KtDlRules.sameTorrent(hx, "torrent", hx, "downloading"), true);
    eq("the same, written in capitals", KtDlRules.sameTorrent(hx, "torrent", hx.toUpperCase(Locale.ROOT), "done"), true);
    eq("a failed one is not joined (never in the session)", KtDlRules.sameTorrent(hx, "torrent", hx, "failed"), false);
    eq("another torrent", KtDlRules.sameTorrent(hx, "torrent", "ff" + hx.substring(2), "done"), false);
    eq("a file download is never a torrent", KtDlRules.sameTorrent(hx, "http", hx, "done"), false);
    eq("no hash read", KtDlRules.sameTorrent(null, "torrent", null, "done"), false);
    eq("ep 3 wanted, then ep 4: both", Arrays.toString(KtDlRules.mergeWanted(new int[] { 0, 0, 0, 1 }, new int[] { 0, 0, 0, 0, 1 }, 6)), "[0, 0, 0, 1, 1, 0]");
    eq("a high one stays high", Arrays.toString(KtDlRules.mergeWanted(new int[] { 2, 0 }, new int[] { 1, 1 }, 2)), "[2, 1]");
    eq("all asked the second time, files known", Arrays.toString(KtDlRules.mergeWanted(new int[] { 0, 1 }, null, 3)), "[1, 1, 1]");
    eq("all asked, files not known yet: all", KtDlRules.mergeWanted(new int[] { 0, 1 }, null, 0), null);
    eq("all wanted already: stays all", KtDlRules.mergeWanted(null, new int[] { 0, 1 }, 0), null);
    eq("ep 4 added: more", KtDlRules.wantsMore(new int[] { 0, 0, 0, 1 }, new int[] { 0, 0, 0, 1, 1 }), true);
    eq("the same files again: nothing more", KtDlRules.wantsMore(new int[] { 0, 1 }, new int[] { 0, 1 }), false);
    eq("every file wanted already: nothing more", KtDlRules.wantsMore(null, new int[] { 1, 1 }), false);
    eq("all asked now: more", KtDlRules.wantsMore(new int[] { 0, 1 }, null), true);
    eq("finished, not loaded since a restart: added again", KtDlRules.wakeToFetch("done", false, false), true);
    eq("finished and loaded: woken by its handle instead", KtDlRules.wakeToFetch("done", true, false), false);
    eq("still downloading: nothing to wake", KtDlRules.wakeToFetch("downloading", false, false), false);
    eq("no one has the hash: taken", KtDlRules.takesHash("b", null, false, null), true);
    eq("its own: kept", KtDlRules.takesHash("a", "a", true, "downloading"), true);
    eq("a live one has it: never taken from it (the copy's failed add, the copy's removal)", KtDlRules.takesHash("b", "a", true, "done"), false);
    eq("from a failed one", KtDlRules.takesHash("b", "a", true, "failed"), true);
    eq("from one removed", KtDlRules.takesHash("b", "a", false, "done"), true);
    // Held downloads after a restart.
    eq("held for Wi-Fi before the restart: still held", KtDlRules.heldAfterLoad(true, "metered"), "metered");
    eq("paused by the user: not held", KtDlRules.heldAfterLoad(true, null), null);
    eq("an empty mark: not held", KtDlRules.heldAfterLoad(true, ""), null);
    eq("running (a stale mark): not held", KtDlRules.heldAfterLoad(false, "battery"), null);
    eq("held for Wi-Fi, back on Wi-Fi after the restart: nothing holds it (resumed)", KtDlRules.holdOf(Collections.<String>emptyList(), true, false, false), null);
    eq("after a restart, the switch on and unchanged: the network watched", KtDlRules.watchNet(false, true, false), true);
    eq("one download marked Wi-Fi only, the switch off: watched", KtDlRules.watchNet(false, true, false), true);
    eq("watched already: not again", KtDlRules.watchNet(true, true, false), false);
    eq("nothing needs it", KtDlRules.watchNet(false, false, false), false);
    eq("the switch changed: as before", KtDlRules.watchNet(true, false, true), true);
    // A placed batch's files.
    eq("placed: the show folder's path", KtDlRules.filePath("Show - 01.mkv", true, "Wrapper/Show - 01.mkv"), "Show - 01.mkv");
    eq("not placed yet: its own path", KtDlRules.filePath("Show - 01.mkv", false, "Wrapper/Show - 01.mkv"), "Wrapper/Show - 01.mkv");
    eq("no placed path for it: its own path", KtDlRules.filePath(null, true, "Wrapper/x.nfo"), "Wrapper/x.nfo");
    eq("removed with files: a wanted placed file deleted", KtDlRules.deleteOnRemove(true, new int[] { 1, 0 }, 0), true);
    eq("an unwanted placed one kept (maybe another download's)", KtDlRules.deleteOnRemove(true, new int[] { 1, 0 }, 1), false);
    eq("one inside the torrent's own folder: deleted", KtDlRules.deleteOnRemove(false, new int[] { 1, 0 }, 1), true);
    eq("moved: folder changed", KtDlRules.movedAll(true, 3), true);
    eq("none of its files found: folder kept", KtDlRules.movedAll(true, 0), false);
    eq("one failed: folder kept", KtDlRules.movedAll(false, 2), false);
    eq("the notification's bar: one of unknown size left out", java.util.Arrays.toString(KtDlRules.noteTotals(new long[] { 50, 900 }, new long[] { 100, 0 })), "[50, 100]");
    eq("the next one waiting its turn keeps the service", KtDlRules.keepsAlive("video", "queued", false, null) && KtDlRules.keepsAlive("http", "queued", false, null), true);
    eq("held until Wi-Fi is back: kept", KtDlRules.keepsAlive("http", "paused", true, "metered"), true);
    eq("paused by hand, done or failed: let go", KtDlRules.keepsAlive("http", "paused", true, null) || KtDlRules.keepsAlive("http", "done", false, null) || KtDlRules.keepsAlive("video", "failed", false, null), false);
    System.out.println(ok ? "dlrules: all passed" : "dlrules: FAILED"); System.exit(ok ? 0 : 1);
  }
}
