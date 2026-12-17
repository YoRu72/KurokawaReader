package app.kurokawa.tools;

/** What reaches the player from outside the page, without Android types (MainActivity uses it; tests/native/playerin.sh
 *  runs it): the hardware volume keys while the player is up, and a playlist handed in by another app the way MX
 *  Player's intent API has it («video_list» and «video_list.name», as REX Player reads them). */
final class KtPlayerIn {
    private KtPlayerIn() {}
    // (android.view.KeyEvent's values, copied so this class stays plain Java.)
    static final int KEYCODE_VOLUME_UP = 24, KEYCODE_VOLUME_DOWN = 25, ACTION_DOWN = 0;

    /** A volume key while the player shows (not floating, not left): +1 or -1 on its press — repeats too —, 0 on its
     *  release; null when it is not the player's (the system's own panel then). Both its press and its release are
     *  taken, else Android shows its own panel for the half not taken. */
    static Integer volumeKey(int keyCode, int action, boolean playerUp) {
        if (!playerUp || (keyCode != KEYCODE_VOLUME_UP && keyCode != KEYCODE_VOLUME_DOWN)) return null;
        if (action != ACTION_DOWN) return 0;
        return keyCode == KEYCODE_VOLUME_UP ? 1 : -1;
    }

    /** The queue another app handed in: the addresses in their order, each one's title (its «video_list.name», else the
     *  address's last part, else «Video n»), and which one was asked for (the intent's own address; -1 when it is not in
     *  the list — the caller puts it first —, 0 when none was named). null when the list is empty or has only that one. */
    static final class Queue { final String[] urls, names; final int at; Queue(String[] u, String[] n, int a) { urls = u; names = n; at = a; } }
    static Queue queue(String[] list, String[] names, String current) {
        if (list == null) return null;
        java.util.List<String> u = new java.util.ArrayList<>(); java.util.List<String> n = new java.util.ArrayList<>();
        for (int i = 0; i < list.length; i++) {
            String s = list[i]; if (s == null || s.trim().isEmpty()) continue;
            String nm = names != null && i < names.length && names[i] != null && !names[i].trim().isEmpty() ? names[i].trim() : last(s);
            u.add(s.trim()); n.add(nm == null || nm.isEmpty() ? "Video " + (u.size()) : nm);
        }
        if (u.size() < 2) return null;
        int at = 0;
        if (current != null) {
            int i = indexIgnoreCase(u, current);
            if (i < 0) { String p = path(current); for (int k = 0; k < u.size() && p != null; k++) { String q = path(u.get(k)); if (q != null && q.equalsIgnoreCase(p)) { i = k; break; } } }
            at = i;
        }
        return new Queue(u.toArray(new String[0]), n.toArray(new String[0]), at);
    }
    private static int indexIgnoreCase(java.util.List<String> l, String s) { for (int i = 0; i < l.size(); i++) if (l.get(i).equalsIgnoreCase(s)) return i; return -1; }
    /** An address's path without its scheme, host, query and trailing slash. */
    static String path(String s) {
        if (s == null) return null; String x = s; int q = x.indexOf('?'); if (q >= 0) x = x.substring(0, q); int sch = x.indexOf("://");
        if (sch >= 0) { int sl = x.indexOf('/', sch + 3); x = sl >= 0 ? x.substring(sl) : ""; } else if (x.startsWith("file:")) x = x.substring(5);
        while (x.endsWith("/") && x.length() > 1) x = x.substring(0, x.length() - 1);
        return decode(x);
    }
    /** The last part of an address (a content address's last part may hold «primary:Movies/x.mkv»: its file name then). */
    static String last(String s) {
        String p = path(s); if (p == null || p.isEmpty()) return null; String l = p.substring(p.lastIndexOf('/') + 1);
        int c = l.lastIndexOf(':'); if (c >= 0) l = l.substring(c + 1); l = l.substring(l.lastIndexOf('/') + 1);
        return l.isEmpty() ? null : l;
    }
    private static String decode(String s) { try { return java.net.URLDecoder.decode(s.replace("+", "%2B"), "UTF-8"); } catch (Throwable e) { return s; } }
}
