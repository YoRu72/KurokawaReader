/** KtTurn: the page's words → the requested orientation, the app's own given back, and when the button's lock lets go. */
public class TurnT {
  static int bad = 0;
  static void ok(String n, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + n); if (!c) bad++; }
  public static void main(String[] a) {
    ok("landscape: either way of sideways (SENSOR_LANDSCAPE 6)", KtTurn.code("landscape", KtTurn.NONE) == 6);
    ok("portrait: either way of upright (SENSOR_PORTRAIT 7)", KtTurn.code("portrait", KtTurn.NONE) == 7);
    ok("device: the sensor, whatever the system's lock says (FULL_SENSOR 10)", KtTurn.code("device", 1) == 10);
    ok("auto with nothing kept: UNSPECIFIED", KtTurn.code("auto", KtTurn.NONE) == -1);
    ok("auto: the app's own given back (upright-only app: PORTRAIT 1)", KtTurn.code("auto", 1) == 1);
    ok("an unknown word is the app's own", KtTurn.code("sideways?", 7) == 7 && KtTurn.code(null, KtTurn.NONE) == -1);
    ok("(C20) the one-way turns: landscape 0, reverse landscape 8, portrait 1, reverse portrait 9", KtTurn.code("landscape-lock", KtTurn.NONE) == 0 && KtTurn.code("landscape-reverse", 1) == 8 && KtTurn.code("portrait-lock", KtTurn.NONE) == 1 && KtTurn.code("portrait-reverse", KtTurn.NONE) == 9);
    ok("(C20) the one-way turns are not the app's own", !KtTurn.isApp("landscape-lock") && !KtTurn.isApp("landscape-reverse") && !KtTurn.isApp("portrait-lock") && !KtTurn.isApp("portrait-reverse"));
    ok("isApp: auto, app, null — not landscape, portrait, device", KtTurn.isApp("auto") && KtTurn.isApp("app") && KtTurn.isApp(null) && !KtTurn.isApp("landscape") && !KtTurn.isApp("portrait") && !KtTurn.isApp("device"));
    ok("held sideways: 90 and 270 (and 70, 290)", KtTurn.held(90, true) && KtTurn.held(270, true) && KtTurn.held(70, true) && KtTurn.held(290, true));
    ok("not held sideways: 0, 45, 180, flat", !KtTurn.held(0, true) && !KtTurn.held(45, true) && !KtTurn.held(180, true) && !KtTurn.held(-1, true));
    ok("held upright: 0, 359, 20, 180", KtTurn.held(0, false) && KtTurn.held(359, false) && KtTurn.held(20, false) && KtTurn.held(180, false));
    ok("not held upright: 90, 45, 270, flat", !KtTurn.held(90, false) && !KtTurn.held(45, false) && !KtTurn.held(270, false) && !KtTurn.held(-1, false));
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
