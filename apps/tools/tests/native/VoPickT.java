/** KtVoPick: an output asked for mid-file is set now with a surface, else kept for the next one; the same one, nothing. */
public class VoPickT {
  static int bad = 0;
  static void ok(String n, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + n); if (!c) bad++; }
  public static void main(String[] a) {
    ok("leaving direct with a surface: set now", KtVoPick.decide("gpu", "mediacodec_embed", true, false).equals(KtVoPick.NOW));
    ok("back to direct with a surface: set now", KtVoPick.decide("mediacodec_embed", "gpu", true, false).equals(KtVoPick.NOW));
    ok("no surface: kept for the next one", KtVoPick.decide("gpu", "mediacodec_embed", false, false).equals(KtVoPick.LATER));
    ok("the output off (the app left): kept for the next surface", KtVoPick.decide("gpu", "mediacodec_embed", true, true).equals(KtVoPick.LATER));
    ok("the one in use asked again: nothing", KtVoPick.decide("gpu", "gpu", true, false).equals(KtVoPick.SAME));
    ok("nothing asked: nothing", KtVoPick.decide("", "gpu", true, false).equals(KtVoPick.SAME) && KtVoPick.decide(null, "gpu", true, false).equals(KtVoPick.SAME));
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
