/** KtMediaPlan: the player's state → the session's buttons and state, the notification, the foreground service. */
public class MediaPlanT {
  static int bad = 0;
  static void ok(String n, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + n); if (!c) bad++; }
  static boolean has(KtMediaPlan p, long a) { return (p.actions & a) == a; }
  public static void main(String[] a) {
    // of(open, playing, buffering, visible, background, next, previous, shown)
    KtMediaPlan none = KtMediaPlan.of(false, true, false, true, true, true, true, true);
    ok("nothing open: no session, no buttons, no notification, state none", !none.active && none.actions == 0 && !none.notify && !none.foreground && none.state == KtMediaPlan.S_NONE);
    KtMediaPlan front = KtMediaPlan.of(true, true, false, true, false, false, false, false);
    ok("playing in the app, background play off: the session answers (headset), no notification", front.active && !front.notify && !front.foreground && front.state == KtMediaPlan.S_PLAYING);
    ok("its buttons: play, pause, play/pause, stop, seek, back and forward; no next, no previous", has(front, KtMediaPlan.A_PLAY | KtMediaPlan.A_PAUSE | KtMediaPlan.A_PLAY_PAUSE | KtMediaPlan.A_STOP | KtMediaPlan.A_SEEK_TO | KtMediaPlan.A_REWIND | KtMediaPlan.A_FAST_FORWARD) && !has(front, KtMediaPlan.A_NEXT) && !has(front, KtMediaPlan.A_PREVIOUS));
    KtMediaPlan list = KtMediaPlan.of(true, true, false, true, false, true, true, false);
    ok("next and previous only when there is one", has(list, KtMediaPlan.A_NEXT) && has(list, KtMediaPlan.A_PREVIOUS) && !has(KtMediaPlan.of(true, true, false, true, false, true, false, false), KtMediaPlan.A_PREVIOUS));
    KtMediaPlan away = KtMediaPlan.of(true, false, false, false, false, true, true, false);
    ok("app left, background play off (the player paused itself): the session silent, no buttons — a headset cannot start it unseen", !away.active && away.actions == 0 && !away.notify);
    KtMediaPlan bg = KtMediaPlan.of(true, true, false, false, true, true, false, false);
    ok("background play on, playing, app left: session, notification, foreground service", bg.active && bg.notify && bg.foreground && has(bg, KtMediaPlan.A_NEXT));
    KtMediaPlan bgFront = KtMediaPlan.of(true, true, false, true, true, false, false, false);
    ok("background play on, playing in the app: the notification up already (started while the app is on screen)", bgFront.notify && bgFront.foreground);
    KtMediaPlan paused = KtMediaPlan.of(true, false, false, false, true, false, false, true);
    ok("background play on, paused from the notification: kept, no longer holding the app, state paused", paused.notify && !paused.foreground && paused.active && paused.state == KtMediaPlan.S_PAUSED);
    KtMediaPlan pausedNever = KtMediaPlan.of(true, false, false, true, true, false, false, false);
    ok("background play on, paused before it ever played: no notification", !pausedNever.notify && !pausedNever.foreground);
    ok("background play turned off: the notification goes", !KtMediaPlan.of(true, true, false, true, false, false, false, true).notify);
    ok("waiting for data while playing: buffering; paused while waiting: paused", KtMediaPlan.of(true, true, true, true, false, false, false, false).state == KtMediaPlan.S_BUFFERING && KtMediaPlan.of(true, false, true, true, false, false, false, false).state == KtMediaPlan.S_PAUSED);
    ok("Android's PlaybackState values", KtMediaPlan.A_STOP == 1 && KtMediaPlan.A_PAUSE == 2 && KtMediaPlan.A_PLAY == 4 && KtMediaPlan.A_REWIND == 8 && KtMediaPlan.A_PREVIOUS == 16 && KtMediaPlan.A_NEXT == 32 && KtMediaPlan.A_FAST_FORWARD == 64 && KtMediaPlan.A_SEEK_TO == 256 && KtMediaPlan.A_PLAY_PAUSE == 512 && KtMediaPlan.S_PAUSED == 2 && KtMediaPlan.S_PLAYING == 3 && KtMediaPlan.S_BUFFERING == 6);
    boolean five = true; for (String l : new String[] { "en", "ar", "ja", "ko", "zh" }) { String[] w = KtMediaPlan.words(l); five &= w.length == 7; for (String s : w) five &= s != null && !s.isEmpty(); }
    ok("words in five languages, seven each (play … repeat, shuffle); another language is English", five && KtMediaPlan.words("ar")[1].equals("تشغيل") && KtMediaPlan.words("fr")[2].equals("Pause") && KtMediaPlan.words(null)[0].equals("Video playback"));
    ok("buttons: the page's own action names pass, anything else is dropped", "play".equals(KtMediaPlan.action("play")) && "seekto".equals(KtMediaPlan.action("seekto")) && KtMediaPlan.action("rm -rf") == null && KtMediaPlan.action(null) == null);
    // (C28) repeat and shuffle: buttons the page's action names; their look follows the mode.
    ok("repeat and shuffle pass as actions", "repeat".equals(KtMediaPlan.action("repeat")) && "shuffle".equals(KtMediaPlan.action("shuffle")));
    ok("repeat's icon: off, all, one; shuffle's: on, off", KtMediaPlan.repeatIcon("off").equals("kt_repeat_off") && KtMediaPlan.repeatIcon("all").equals("kt_repeat") && KtMediaPlan.repeatIcon("one").equals("kt_repeat_one") && KtMediaPlan.repeatIcon(null).equals("kt_repeat_off") && KtMediaPlan.shuffleIcon(true).equals("kt_shuffle") && KtMediaPlan.shuffleIcon(false).equals("kt_shuffle_off"));
    // (C27) artwork: where it comes from, and how far it is shrunk while decoding.
    ok("art: a data picture, a web address, a file; anything else none", KtMediaPlan.artKind("data:image/jpeg;base64,AAAA") == KtMediaPlan.ART_DATA && KtMediaPlan.artKind("https://img.example/c.jpg") == KtMediaPlan.ART_WEB && KtMediaPlan.artKind("/storage/emulated/0/Music/cover.jpg") == KtMediaPlan.ART_FILE
      && KtMediaPlan.artKind("") == KtMediaPlan.ART_NONE && KtMediaPlan.artKind(null) == KtMediaPlan.ART_NONE && KtMediaPlan.artKind("javascript:alert(1)") == KtMediaPlan.ART_NONE && KtMediaPlan.artKind("data:text/html;base64,AA") == KtMediaPlan.ART_NONE && KtMediaPlan.artKind("/x/../../etc/passwd") == KtMediaPlan.ART_NONE);
    ok("art sample: 4000 px → 4 (1000 px), 512 px → 1, 1100 → 2", KtMediaPlan.artSample(4000, 3000, 512) == 4 && KtMediaPlan.artSample(512, 512, 512) == 1 && KtMediaPlan.artSample(300, 1100, 512) == 2 && KtMediaPlan.artSample(0, 0, 512) == 1);
    // (C29, G24) the headset's keys
    ok("buttons off: every headset key dropped", KtMediaPlan.dropKey(85, false, true) && KtMediaPlan.dropKey(87, false, true) && KtMediaPlan.dropKey(-1, false, true));
    ok("buttons on: none dropped", !KtMediaPlan.dropKey(85, true, true) && !KtMediaPlan.dropKey(87, true, true) && !KtMediaPlan.dropKey(79, true, true));
    ok("«Play» set to nothing: play, pause, play/pause dropped; next, previous and the hook kept", KtMediaPlan.dropKey(85, true, false) && KtMediaPlan.dropKey(126, true, false) && KtMediaPlan.dropKey(127, true, false) && !KtMediaPlan.dropKey(87, true, false) && !KtMediaPlan.dropKey(88, true, false) && !KtMediaPlan.dropKey(79, true, false));
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
