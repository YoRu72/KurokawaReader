package app.kurokawa.tools;

/** A video handed in by another app («Open with» Kurokawa Player — MainActivity handMedia), kept here until the page
 *  takes it (KtPlugin takePlay): a cold start's page that is not listening yet cannot lose it, and it knows before its
 *  first screen that the player comes first. Pure Java: tests/native/handed.sh. */
final class KtHanded {
    private static String soon = null, play = null; private static int id = 0;
    private KtHanded() {}
    /** Announced at once (its name, for the player's opening screen); what to play follows with `ready`. */
    static synchronized void soon(String name) { id++; soon = name == null ? "" : name; play = null; }
    static synchronized void ready(String json) { play = json; soon = null; }
    /** Given up (the hand-over failed): the page's opening screen closes when it asks again. */
    static synchronized void gone() { soon = null; }
    /** {"play":…,"id":n} once, {"waiting":true,"name":…,"id":n} while it is coming, {} otherwise. */
    static synchronized String take() {
        if (play != null) { String p = play; play = null; return "{\"play\":" + p + ",\"id\":" + id + "}"; }
        if (soon != null) return "{\"waiting\":true,\"name\":" + org.json.JSONObject.quote(soon) + ",\"id\":" + id + "}";
        return "{}";
    }
}
