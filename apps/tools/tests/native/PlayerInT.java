/** KtPlayerIn: the volume keys while the player is up, and another app's playlist (MX Player's «video_list»). Made-up addresses only. */
public class PlayerInT {
  static int bad = 0;
  static void ok(String n, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + n); if (!c) bad++; }
  public static void main(String[] a) {
    // (C31) the volume keys
    ok("volume up pressed with the player up: +1", Integer.valueOf(1).equals(KtPlayerIn.volumeKey(24, 0, true)));
    ok("volume down pressed: -1", Integer.valueOf(-1).equals(KtPlayerIn.volumeKey(25, 0, true)));
    ok("released: taken too (0), so Android's panel never shows", Integer.valueOf(0).equals(KtPlayerIn.volumeKey(24, 1, true)));
    ok("no player (or floating, or left): the system's", KtPlayerIn.volumeKey(24, 0, false) == null && KtPlayerIn.volumeKey(25, 1, false) == null);
    ok("another key: not taken", KtPlayerIn.volumeKey(66, 0, true) == null && KtPlayerIn.volumeKey(164 /* mute */, 0, true) == null);
    // (LIB-12) another app's list
    String[] list = { "content://fm.example/files/Show%20S01E01.mkv", "content://fm.example/files/Show%20S01E02.mkv", "", "content://fm.example/files/Show%20S01E03.mkv" };
    KtPlayerIn.Queue q = KtPlayerIn.queue(list, new String[] { "Episode one", null, "skipped", "" }, "content://fm.example/files/Show%20S01E02.mkv");
    ok("three items (the blank one left out), in their order", q != null && q.urls.length == 3 && q.urls[2].endsWith("E03.mkv"));
    ok("titles: the given name, else the address's file name", q != null && q.names[0].equals("Episode one") && q.names[1].equals("Show S01E02.mkv") && q.names[2].equals("Show S01E03.mkv"));
    ok("the one asked for is where the queue starts", q != null && q.at == 1);
    KtPlayerIn.Queue q2 = KtPlayerIn.queue(list, null, "file:///files/Show%20S01E03.mkv");
    ok("matched by its path when the address differs (another scheme)", q2 != null && q2.at == 2);
    ok("not in the list: -1 (the caller puts it first); none named: from the first", KtPlayerIn.queue(list, null, "content://other/x.mkv").at == -1 && KtPlayerIn.queue(list, null, null).at == 0);
    ok("one item or none: no queue", KtPlayerIn.queue(new String[] { "content://a/b.mkv" }, null, null) == null && KtPlayerIn.queue(new String[0], null, null) == null && KtPlayerIn.queue(null, null, null) == null);
    ok("a document address's file name (primary:Movies/x.mkv)", "x.mkv".equals(KtPlayerIn.last("content://com.android.externalstorage.documents/document/primary%3AMovies%2Fx.mkv")));
    ok("nameless: Video n", KtPlayerIn.queue(new String[] { "https://h.example/", "https://h.example/b.mp4" }, null, null).names[0].equals("Video 1"));
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
