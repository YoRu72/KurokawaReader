package app.kurokawa.tools;

import app.kurokawa.tools.KtCore;   // (the same package; named so tests/native/dlrules.sh compiles this file outside it)
import java.io.File;
import java.util.Collection;
import java.util.Locale;
import java.util.Set;

/**
 * The download queue's decisions, apart from KtEngine (which needs Android and libtorrent): plain Java, so
 * tests/native/dlrules.sh runs them — which name a download takes, whether a hold keeps it from starting, what a
 * host is asked next time, whether one resumed while it was still stopping starts again.
 *
 * Stage M1 of the Rust port: the same rules are in apps/tools/core/kt-core/src/dlrules.rs. This Java stays the reference
 * and the answer used; on a debuggable build with the Rust core present each answer is also asked of Rust and a
 * difference recorded (KtCore.shadow) — the `*0` methods are the rules, the others add that check.
 */
final class KtDlRules {
    private KtDlRules() {}

    /** The hold that keeps a download from starting now (the first that applies), or null. `anyway`: the user asked for
     *  it now («Download now» on one waiting for Wi-Fi). */
    static String holdOf(Collection<String> holds, boolean wifiOnlyAll, boolean taskWifiOnly, boolean anyway) {
        String r = holdOf0(holds, wifiOnlyAll, taskWifiOnly, anyway);
        if (KtCore.shadowing()) KtCore.shadow("dl.holdOf", r, "holds", holds == null ? null : new java.util.ArrayList<>(holds), "wifiOnlyAll", wifiOnlyAll, "taskWifiOnly", taskWifiOnly, "anyway", anyway);
        return r;
    }
    private static String holdOf0(Collection<String> holds, boolean wifiOnlyAll, boolean taskWifiOnly, boolean anyway) {
        if (anyway || holds == null) return null;
        String metered = null;
        for (String h : holds) { if (!holds0(h, wifiOnlyAll, taskWifiOnly)) continue; if (!"metered".equals(h)) return h; metered = h; }
        return metered;   // (a reason held by every download — the battery — said first; Wi-Fi only after)
    }
    /** Whether `reason` holds a download: a metered network only those marked Wi-Fi only (or all, by the switch). */
    static boolean holds(String reason, boolean wifiOnlyAll, boolean taskWifiOnly) {
        boolean r = holds0(reason, wifiOnlyAll, taskWifiOnly);
        if (KtCore.shadowing() && reason != null) KtCore.shadow("dl.holds", r, "reason", reason, "wifiOnlyAll", wifiOnlyAll, "taskWifiOnly", taskWifiOnly);
        return r;
    }
    private static boolean holds0(String reason, boolean wifiOnlyAll, boolean taskWifiOnly) { return !"metered".equals(reason) || wifiOnlyAll || taskWifiOnly; }

    /** The name a download not yet begun takes in `dir` (null: skip it, the file is there). `reserved`: the names —
     *  lower case — of the other downloads into this folder not finished, begun or not: never shared, whatever the
     *  setting says (two downloads of one name wrote into one .part; a Google Drive folder may hold two files of one
     *  name, and both are wanted). A file there already: as the settings say. A .part there that no other download
     *  holds is this one's from before (its record lost): kept, its chunks found by their bytes. */
    static String pickName(File dir, String safe, boolean begun, String conflict, Set<String> reserved) {
        String r = pickName0(dir, safe, begun, conflict, reserved);
        if (KtCore.shadowing() && dir != null && safe != null && conflict != null) KtCore.shadow("dl.pickName", r, "dir", dir.getPath(), "safe", safe, "begun", begun, "conflict", conflict, "reserved", reserved == null ? null : new java.util.ArrayList<>(reserved));
        return r;
    }
    private static String pickName0(File dir, String safe, boolean begun, String conflict, Set<String> reserved) {
        if (begun) return safe;
        if (reserved != null && reserved.contains(safe.toLowerCase(Locale.ROOT))) return freeName0(dir, safe, reserved);
        if (new File(dir, safe).exists() && !new File(dir, safe + ".part").exists()) { if ("skip".equals(conflict)) return null; if (!"overwrite".equals(conflict)) return freeName0(dir, safe, reserved); }
        return safe;
    }
    /** «name (2).ext»: the first name not taken in `dir` (by a file, a .part, or another download's name). */
    static String freeName(File dir, String name, Set<String> reserved) {
        String r = freeName0(dir, name, reserved);
        if (KtCore.shadowing() && dir != null && name != null) KtCore.shadow("dl.freeName", r, "dir", dir.getPath(), "name", name, "reserved", reserved == null ? null : new java.util.ArrayList<>(reserved));
        return r;
    }
    private static String freeName0(File dir, String name, Set<String> reserved) {
        int dot = name.lastIndexOf('.'); String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; i < 10000; i++) { String n = stem + " (" + i + ")" + ext; if (!new File(dir, n).exists() && !new File(dir, n + ".part").exists() && (reserved == null || !reserved.contains(n.toLowerCase(Locale.ROOT)))) return n; }
        return stem + " (" + System.currentTimeMillis() + ")" + ext;
    }

    /** What a host is asked next time, after a download that asked it `want` connections with `lim` known before (null:
     *  none) and ended with `connections`: a refusal (429/503, or connections dropped before any byte — never a link
     *  that dropped after bytes came: KrDownloader tells them apart) keeps what it took; a download that used every
     *  connection the limit allowed with no refusal doubles it, up to what is asked — a limit learnt long ago, or
     *  lowered wrongly, is back in a few downloads (1 → 24 in five) instead of a tenth at a time. */
    static Integer nextHostLimit(Integer lim, int want, boolean refused, int connections) {
        Integer r = nextHostLimit0(lim, want, refused, connections);
        if (KtCore.shadowing()) KtCore.shadow("dl.nextHostLimit", r, "lim", lim, "want", want, "refused", refused, "connections", connections);
        return r;
    }
    private static Integer nextHostLimit0(Integer lim, int want, boolean refused, int connections) {
        if (refused) return Math.max(1, connections);
        if (lim != null && lim < want && connections >= lim) return Math.min(want, lim * 2);
        return lim;
    }

    /** A download resumed while its last run was still stopping (pause, then resume at once): started again when that
     *  run ends — unless paused again meanwhile, finished, or removed. */
    static boolean restartAfterStop(boolean resumedWhileStopping, boolean paused, String state) {
        boolean r = restartAfterStop0(resumedWhileStopping, paused, state);
        if (KtCore.shadowing() && state != null) KtCore.shadow("dl.restartAfterStop", r, "resumedWhileStopping", resumedWhileStopping, "paused", paused, "state", state);
        return r;
    }
    private static boolean restartAfterStop0(boolean resumedWhileStopping, boolean paused, String state) {
        return resumedWhileStopping && !paused && !"done".equals(state) && !"removed".equals(state) && !"seeding".equals(state);
    }

    /* ---------- (No Rust twin yet: these are not shadowed.) ---------- */

    /** How many connections a file download is given: what it asks for, what its host is known to take, what is left of the
     *  budget over every download — but FAIR of them at least, when it may have that many: begun while another held the
     *  whole budget it got one, and kept to that one to its end, long after the other was done. */
    static int share(int want, Integer hostLimit, int budget, int inUse) {
        int most = Math.max(1, hostLimit == null ? want : Math.min(want, hostLimit)); return Math.min(most, Math.max(FAIR, budget - inUse));
    }
    static final int FAIR = 4;
    /** Two hosts of one site («www.a.com» and «dl.a.com»; under «co.uk» and the like the name before it counts too), as
     *  a site's cookies are shared; an address by numbers is its own site. */
    static boolean sameSite(String a, String b) {
        if (a == null || b == null) return false; a = a.toLowerCase(Locale.ROOT); b = b.toLowerCase(Locale.ROOT); if (a.equals(b)) return true;
        if (a.matches("[\\d.]+") || b.matches("[\\d.]+") || a.contains(":") || b.contains(":")) return false;
        return siteOf(a).equals(siteOf(b));
    }
    /** Whether a given header is sent on at `now`, the download having been given for `own`: what signs in (Authorization)
     *  to that very host alone — as browsers and curl do; a storage's signed address refuses a second sign-in —, its cookies
     *  within its site, neither from https down to http; everything else goes along. */
    static boolean sendsOn(java.net.URL own, java.net.URL now, String key) {
        boolean auth = key.equalsIgnoreCase("Authorization") || key.equalsIgnoreCase("Proxy-Authorization"), cookie = key.equalsIgnoreCase("Cookie");
        if (!auth && !cookie) return true; if ("https".equalsIgnoreCase(own.getProtocol()) && !"https".equalsIgnoreCase(now.getProtocol())) return false;
        return auth ? own.getHost().equalsIgnoreCase(now.getHost()) : sameSite(own.getHost(), now.getHost());
    }
    private static String siteOf(String h) {
        String[] p = h.split("\\."); int n = p.length; if (n <= 2) return h;
        int k = p[n - 1].length() == 2 && p[n - 2].length() <= 3 ? 3 : 2; return String.join(".", java.util.Arrays.copyOfRange(p, n - k, n));
    }

    /** Whether a torrent being added (`hash`) is one the list holds already (a failed one aside: never in libtorrent's
     *  session). Its files are then added to that one — never a second task: libtorrent refuses the second, whose alerts
     *  then took the first's (no kept copy, no resume data), and removing it took the first's handle and files. */
    static boolean sameTorrent(String hash, String otherKind, String otherHash, String otherState) {
        return hash != null && !hash.isEmpty() && "torrent".equals(otherKind) && hash.equalsIgnoreCase(otherHash) && !"failed".equals(otherState);
    }
    /** The files wanted (per file 0 skip, 1 normal, 2 high; null: all) once a second ask for a torrent adds its own: each
     *  file the higher of the two. `numFiles`: how many the torrent has (0: not known yet — «all» then stays null). */
    static int[] mergeWanted(int[] have, int[] want, int numFiles) {
        if (have == null && want == null) return null;
        if ((have == null || want == null) && numFiles <= 0) return null;
        int n = Math.max(numFiles, Math.max(have == null ? 0 : have.length, want == null ? 0 : want.length));
        int[] r = new int[n]; for (int i = 0; i < n; i++) r[i] = Math.max(prio(have, i), prio(want, i));
        return r;
    }
    /** A file's priority in a list of them (null: every file wanted; past its end: not wanted, as libtorrent is told). */
    static int prio(int[] p, int i) { return p == null ? 1 : i < p.length ? p[i] : 0; }
    /** Whether `after` asks for a file `before` did not. */
    static boolean wantsMore(int[] before, int[] after) {
        if (before == null) return false; if (after == null) return true;
        for (int i = 0; i < after.length; i++) if (after[i] > 0 && prio(before, i) == 0) return true;
        return false;
    }
    /** A finished torrent given more files, not in the session (finished ones are not loaded again after a restart):
     *  added again, to fetch them. */
    static boolean wakeToFetch(String state, boolean loaded, boolean otherEngine) { return ("done".equals(state) || "seeding".equals(state)) && !loaded && !otherEngine; }
    /** Whether a task may take the alerts of its info-hash from the one that has them (`ownerId`, null: none): only from
     *  itself, one no longer listed, or a failed one. */
    static boolean takesHash(String selfId, String ownerId, boolean ownerListed, String ownerState) {
        return ownerId == null || ownerId.equals(selfId) || !ownerListed || "failed".equals(ownerState);
    }

    /** The hold a download kept from before a restart is still marked with (null: paused by the user, or running): it
     *  is let go by itself when the hold has passed, as before the restart. */
    static String heldAfterLoad(boolean paused, String heldBy) { return paused && heldBy != null && !heldBy.isEmpty() ? heldBy : null; }
    /** Whether the network is to be watched afresh: the Wi-Fi only switch changed, or watching is needed (the switch, or
     *  a download marked Wi-Fi only) and not done yet — after a restart the switch is not «changed», and one download
     *  marked alone started no watch. */
    static boolean watchNet(boolean watching, boolean needed, boolean switchChanged) { return switchChanged || (needed && !watching); }

    /** A torrent file's path under its folder: where the folder layout placed it (once placed), else its own path in the
     *  torrent — the copy of the description kept for after a restart has the torrent's own paths, never the renames. */
    static String filePath(String placedRel, boolean placed, String original) { return placed && placedRel != null ? placedRel : original; }
    /** Whether removing a finished torrent «with its files», not loaded, deletes file `i`: a file at its own path in the
     *  torrent (inside the torrent's folder) always; one at a placed path (the show's folder, shared with other
     *  downloads) only when it was wanted — a file never fetched may name another download's episode there. */
    static boolean deleteOnRemove(boolean placedPath, int[] prios, int i) { return !placedPath || prio(prios, i) > 0; }
    /** A finished download moved to another folder: its folder changed only when nothing failed and a file moved (none
     *  found: its files are not in the new folder either). */
    static boolean movedAll(boolean ok, int moved) { return ok && moved > 0; }
    /** The room a full storage must have again before the downloads it stopped go on. */
    static final long ROOM = 200L * 1024 * 1024;
    /** The notification's bar over several downloads: what has come and the whole, of those whose size is known — one of
     *  unknown size counted in the first alone made it pass 100 %. */
    static long[] noteTotals(long[] done, long[] total) { long d = 0, t = 0; for (int i = 0; i < done.length; i++) if (total[i] > 0) { d += Math.min(done[i], total[i]); t += total[i]; } return new long[] { d, t }; }
    /** Whether a download keeps the service (and with it the app) alive: one under way; one queued — its turn comes when
     *  another ends, and from the background Android lets no service start again —; one held until Wi-Fi is back. */
    static boolean keepsAlive(String kind, String state, boolean paused, String heldBy) {
        if ("downloading".equals(state) || "metadata".equals(state) || "checking".equals(state)) return true;
        if ("queued".equals(state) && !paused && ("http".equals(kind) || "video".equals(kind))) return true;
        return paused && "metered".equals(heldBy);
    }
}
