package app.kurokawa.tools;

/** Tools 0.27.1 — the player's screen turn, without Android types (KtPlugin.orientation applies it; tests/native/turn.sh
 *  runs it): the page's word → the activity's requested orientation, and when a turn the rotate button locked may let
 *  go again. The numbers are ActivityInfo's SCREEN_ORIENTATION_* values, fixed by the Android API. */
final class KtTurn {
    private KtTurn() {}
    static final int UNSPECIFIED = -1, LANDSCAPE = 0, PORTRAIT = 1, SENSOR_LANDSCAPE = 6, SENSOR_PORTRAIT = 7, REVERSE_LANDSCAPE = 8, REVERSE_PORTRAIT = 9, FULL_SENSOR = 10;
    /** No orientation of the app's own kept yet (the player has not turned the screen). */
    static final int NONE = Integer.MIN_VALUE;
    /** The page's word given back to the app (the player left): «auto», «app» or nothing known. */
    static boolean isApp(String to) { return code(to, NONE) == UNSPECIFIED; }
    /** landscape / portrait: either way of each, whatever the system's rotation lock says; device: the phone's sensor,
     *  landscape-lock / landscape-reverse / portrait-lock / portrait-reverse: that one way only;
     *  every way the phone is held, whatever the system's rotation lock says (0.27.3: a video turns with the phone by
     *  default — with the lock on, FULL_USER never turned it); anything else: the
     *  app's own orientation, as it was before the player turned the screen (`app`, UNSPECIFIED when unknown). */
    static int code(String to, int app) {
        if ("landscape".equals(to)) return SENSOR_LANDSCAPE;
        if ("portrait".equals(to)) return SENSOR_PORTRAIT;
        if ("device".equals(to)) return FULL_SENSOR;
        // (C20, Player › Orientation: one way only — for lying down or a stand —, REX Player's fixed and reverse turns.)
        if ("landscape-lock".equals(to)) return LANDSCAPE;
        if ("landscape-reverse".equals(to)) return REVERSE_LANDSCAPE;
        if ("portrait-lock".equals(to)) return PORTRAIT;
        if ("portrait-reverse".equals(to)) return REVERSE_PORTRAIT;
        return app == NONE ? UNSPECIFIED : app;
    }
    /** Whether the sensor's reading (OrientationEventListener's degrees, 0…359; -1 lying flat) holds the phone the way a
     *  lock asks — sideways near 90° or 270°, upright near 0° or 180° — within 25°: the rotate button's lock lets go
     *  (the sensor followed again) once the phone is turned to match it. */
    static boolean held(int deg, boolean landscape) {
        if (deg < 0) return false; int d = ((deg % 360) + 360) % 360;
        int off = landscape ? Math.min(Math.abs(d - 90), Math.abs(d - 270)) : Math.min(Math.min(d, 360 - d), Math.abs(d - 180));
        return off <= 25;
    }
}
