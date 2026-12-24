package app.kurokawa.tools;

import java.io.IOException;
import java.net.URLEncoder;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * One round of looking for new chapters while the app is closed: what KtUpdateJob does with the plan the page wrote down
 * (src/manga/phonePlan.ts), without a window. It asks for the works that are due by their own rhythm, and first the lists
 * of what came out last, which say of many works at once that nothing came; a few sites side by side, one question at a
 * time to each. An answer like the one before is one word. Nothing is learned here: each answer is a line for the page,
 * which takes the round over as if it had asked itself (updates.ts, `take`), so no site is asked twice. Stopped, it goes on
 * where it was; and what the page has not taken yet is known here all the same.
 * The way of the round is ported from Mihon's LibraryUpdateWorker.kt and FetchInterval.kt (commit
 * e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project, Apache
 * License 2.0 (NOTICE.md). Changed: lists and a catalogue are asked before the works, a work has others to stand in, and
 * what is found is written into the library later. The lists are read as in src/manga/latest.ts.
 * No Android in here: tests/native/round.sh runs it against made-up sites.
 */
final class KtChapterRound {
    /** Sites side by side; works in a round, and of one site; pages of a list; works a catalogue answers for at once; works that make a list worth reading. */
    static final int SITES = 5, WORKS = 200, EACH = 60, PAGES = 3, MANY = 100, LIST = 3;
    /** As in watch.ts (`HOW`) and latest.ts. */
    private static final int ORDER = 5, GONE = 2, FIRST = 10, KEPT = 60, LOOKS = 3, SHOWN = 2, BAD = 3, DOUBT = 30, BAD_REST = 7;
    private static final long DAY = KtLookRules.DAY, HOUR = KtLookRules.HOUR, NAP = 60_000;
    static final String MD = "mangadex.org";

    /** What stands outside: the engine, the catalogue, the clock, and whoever keeps what is said here. */
    interface Door {
        /** A question to the engine: an answer, a no ({@link Refused}), or nobody there ({@link IOException}). */ JSONObject ask(String path, JSONObject body) throws IOException, JSONException;
        JSONObject web(String url) throws IOException, JSONException;
        long now(); boolean stopped(); void rest(long ms) throws InterruptedException;
        /** One line for the page. */ void put(JSONObject line);
        /** The state has changed. (Nothing writes in it meanwhile.) */ void keep();
        /** So many of so many are done; `total` 0: nobody knows yet. */ void step(int done, int total);
    }
    static final class Refused extends IOException { final String kind, link; final long wait; Refused(String kind, String said, String link, long wait) { super(said); this.kind = kind; this.link = link; this.wait = wait; } }

    /** Milliseconds between two questions to one site. */ long gap = 800;
    private final JSONObject plan, state, told, srcs, works, lists; private final Door door; private final List<JSONObject> found; private final JSONObject turn; private final long began; private final boolean only, calm;
    private KtChapterRound(JSONObject plan, JSONObject state, JSONObject told, JSONObject turn, List<JSONObject> found, Door door) throws JSONException {
        this.plan = plan; this.state = state; this.told = told; this.turn = turn; this.found = found; this.door = door; began = turn.optLong("began"); only = turn.optBoolean("only"); calm = !"user".equals(turn.optString("by")); srcs = part(plan, "srcs"); works = part(state, "works"); lists = part(state, "lists");
    }
    private static JSONObject part(JSONObject s, String k) throws JSONException { JSONObject o = s.optJSONObject(k); if (o == null) s.put(k, o = new JSONObject()); return o; }

    /* ---------- when ---------- */
    /** The round to go on with or to begin, or null: not yet. One the page left is gone on with; one it has made since ends ours. */
    static JSONObject turn(JSONObject plan, JSONObject state, long now) throws JSONException {
        JSONObject t = state.optJSONObject("turn"), go = plan.optJSONObject("go"); long page = plan.optLong("at"), had = t == null ? 0 : t.optLong("began"), every = Math.max(1, plan.optInt("every", 12)) * HOUR;
        if (go != null && go.optLong("at") > 0 && (had < go.optLong("at") || (had == go.optLong("at") && !t.has("ended")))) return had == go.optLong("at") ? t : new JSONObject().put("began", go.optLong("at")).put("by", go.optString("by", "auto")).put("only", true);
        if (t != null && !t.has("ended") && had >= page && now - had < Math.max(every, DAY)) return t; long last = Math.min(now, Math.max(had, page));
        return plan.optInt("every", 12) > 0 && now - last >= every - 10 * KtLookRules.MIN ? new JSONObject().put("began", now).put("by", "auto") : null;
    }
    /** When there is something to do next: now, later, or (0) never. */
    static long next(JSONObject plan, JSONObject state, long now) throws JSONException { if (turn(plan, state, now) != null) return now; if (plan.optInt("every", 12) <= 0) return 0; JSONObject t = state.optJSONObject("turn"); return Math.min(now, Math.max(t == null ? 0 : t.optLong("began"), plan.optLong("at"))) + plan.optInt("every", 12) * HOUR; }
    /** Android gives it time, or it is gone on with. True: it is over. */
    static boolean run(JSONObject plan, JSONObject state, JSONObject told, List<JSONObject> found, Door door, long gap) throws JSONException {
        JSONObject t = turn(plan, state, door.now()); if (t == null) return true; state.put("turn", t); KtChapterRound r = new KtChapterRound(plan, state, told, t, found, door); r.gap = gap; return r.go();
    }

    /* ---------- the sites, each in its own line ---------- */
    /** One work to be asked for at one source. */
    private static final class Task { final JSONObject w; final String src; final int rank; final long since; Task(JSONObject w, String src, int rank, long since) { this.w = w; this.src = src; this.rank = rank; this.since = since; } }
    private final class Site { final String id; /** The works it watches, and at which of its sources. */ final List<JSONObject> mine = new ArrayList<>(); final Set<String> from = new java.util.LinkedHashSet<>(); final ArrayDeque<Task> line = new ArrayDeque<>(); boolean busy, open = only; int asked, naps; long rests; Site(String id) { this.id = id; } int left() { return open ? line.size() : mine.size() + 1; } }
    private final Map<String, Site> sites = new LinkedHashMap<>(); /** No more questions to these in this round: a source, or `@` and a site. */ private final Map<String, Refused> shut = new java.util.concurrent.ConcurrentHashMap<>(); private final Set<String> taken = new HashSet<>(); private final Map<String, Integer> row = new HashMap<>(); private final Map<String, Map<String, JSONObject>> at = new HashMap<>(); private final List<String> quiet = new ArrayList<>();
    private int active, done, total; private volatile boolean dead;
    private Refused closed(String src) { Refused e = shut.get("@" + siteOf(src)); return e != null ? e : shut.get(src); }
    private String siteOf(String src) { JSONObject s = srcs.optJSONObject(src); return s == null ? src : s.optString("site", src); }
    /** (How many there will be is known when every site has begun.) */
    private void say() { boolean all = true; for (Site s : sites.values()) all &= s.open; door.step(done, all ? total : 0); }
    private Site site(String src) { String id = siteOf(src); Site x = sites.get(id); if (x == null) sites.put(id, x = new Site(id)); return x; }

    private boolean go() throws JSONException {
        door.put(new JSONObject().put("t", "begin").put("at", began).put("by", turn.optString("by")).put("now", door.now())); JSONArray l = plan.getJSONArray("works"); int n = 0;
        for (int i = 0; i < l.length(); i++) {
            JSONObject w = l.getJSONObject(i); if (only && !w.optBoolean("must")) continue; for (String[] p : places(w)) { if (!at.containsKey(p[0])) at.put(p[0], new HashMap<>()); at.get(p[0]).put(p[1], w); }
            if (only) { if (waits(w)) { site(w.optString("src")).line.add(new Task(w, w.optString("src"), 0, 0)); taken.add(w.optString("id")); total++; } } else { Site s = site(w.optString("src")); s.mine.add(w); s.from.add(w.optString("src")); }
        }
        for (Iterator<Site> i = sites.values().iterator(); i.hasNext(); ) if (i.next().left() == 0) i.remove(); n = sites.size(); say();
        // (What the page knows by now, and what is not looked after any more, is not kept here.)
        Set<String> ids = new HashSet<>(); for (int i = 0; i < l.length(); i++) { JSONObject w = l.getJSONObject(i), o = works.optJSONObject(w.optString("id")); if (o != null && (had(w) != null || o.optLong("over") >= began || o.has("also"))) ids.add(w.optString("id")); } for (String k : names(works)) if (!ids.contains(k)) works.remove(k); for (String k : names(lists)) if (!srcs.has(k)) lists.remove(k);
        List<Thread> all = new ArrayList<>(); for (int i = 0; i < Math.min(SITES, n); i++) { Thread t = new Thread(this::work, "kt-round-" + i); t.setDaemon(true); t.setPriority(Thread.MIN_PRIORITY + 2); t.start(); all.add(t); } boolean cut = false; for (Thread t : all) while (true) try { t.join(); break; } catch (InterruptedException e) { cut = true; synchronized (this) { dead = true; notifyAll(); } }
        if (cut) Thread.currentThread().interrupt(); JSONArray left = new JSONArray(); boolean whole; int stay = 0; synchronized (this) { for (Site s : sites.values()) { for (Task t : s.line) left.put(t.w.optString("key")); if (!s.open) stay++; } whole = !halted() && left.length() == 0; }
        if (whole) turn.put("ended", door.now()); JSONObject end = new JSONObject().put("t", "end").put("began", began).put("at", door.now()).put("done", done).put("total", total).put("left", left).put("quiet", new JSONArray(quiet)); if (!whole) end.put("cut", true).put("sites", stay); door.put(end); keep(); return whole;
    }
    private synchronized void keep() { door.keep(); }
    private boolean halted() { return dead || door.stopped(); }
    private void work() {
        for (Site s; (s = take()) != null; ) { try { while (step(s)) { /* the next of the same site */ } } catch (Exception e) { /* nobody there to ask, or stopped */ dead = true; } synchronized (this) { s.busy = false; active--; notifyAll(); } }
    }
    /** The site with most left to do that nobody asks now: so they are done at about the same time. */
    private synchronized Site take() {
        while (!halted()) { Site best = null; for (Site s : sites.values()) if (!s.busy && s.left() > 0 && (best == null || s.left() > best.left())) best = s; if (best != null) { best.busy = true; active++; return best; } if (active == 0) return null; try { wait(500); } catch (InterruptedException e) { dead = true; } } return null;
    }
    private boolean step(Site s) throws IOException, JSONException, InterruptedException {
        if (halted()) return false; if (!s.open) { open(s); if (halted()) return false; synchronized (this) { s.open = true; say(); notifyAll(); } return true; } Task t; synchronized (this) { t = s.line.peek(); } if (t == null) return false;
        // (Left alone: another source of the work stands in, or it is said why nobody was asked.)
        Refused no = closed(t.src); if (no != null) { synchronized (this) { s.line.poll(); } no(t.w, t.src, no, door.now() + (no.wait > 0 ? no.wait : DAY)); return true; }
        pause(s); if (halted()) return false; if (chapters(s, t)) synchronized (this) { s.line.remove(t); } return true;
    }
    /** Before the next question to a site: so long after the one before it. */
    private void pause(Site s) throws InterruptedException { long wait = s.rests - door.now(); if (wait > 0) door.rest(wait); s.rests = door.now() + gap; }

    /* ---------- which works are due ---------- */
    /** What was learned of it here since the page said how it stands. */
    private synchronized JSONObject had(JSONObject w) { JSONObject o = works.optJSONObject(w.optString("id")); return o != null && o.optLong("at") > w.optLong("at") ? o : null; }
    /** Not asked for in this round yet: neither where it is watched nor, when that failed, elsewhere. */
    private synchronized boolean waits(JSONObject w) { JSONObject o = works.optJSONObject(w.optString("id")); return asked(w) < began && (o == null || o.optLong("over") != began); }
    /** When it was asked at the source that watches it: by the page, or since then here. */
    private synchronized long asked(JSONObject w) { JSONObject o = had(w); return o != null ? o.optLong("at") : w.optLong("at"); }
    /** From the day before its next chapter is expected until the day after; went that by without it, a turn later. */
    static boolean due(long next, long every, long now) { if (next <= 0) return true; long step = Math.max(1, every) * DAY, n = next; if (now >= n + 2 * DAY) n += (now - n - 2 * DAY) / step * step + step; return now >= n - DAY; }
    private boolean due(JSONObject w, long now) { JSONObject o = had(w); return due(o != null && o.has("next") ? o.optLong("next") : w.optLong("next"), w.optLong("every"), now); }
    private static List<String[]> places(JSONObject w) { List<String[]> l = new ArrayList<>(); JSONArray u = w.optJSONArray("urls"); if (u == null) l.add(new String[] { w.optString("src"), w.optString("url") }); else for (int i = 0; i < u.length(); i++) l.add(new String[] { w.optString("src"), u.optString(i) }); JSONArray a = w.optJSONArray("alt"); if (a != null) for (int i = 0; i < a.length(); i++) l.add(new String[] { a.optJSONArray(i).optString(0), a.optJSONArray(i).optString(1) }); return l; }

    /** A site begins: the catalogue's one question for all its works, the lists of its sources, and then who is left to ask for. */
    private void open(Site s) throws IOException, JSONException, InterruptedException {
        final Map<String, Set<String>> moved = new HashMap<>(); final Set<String> many = new HashSet<>(); if (MD.equals(s.id)) many(s, moved, many);
        for (String src : s.from) {
            if (halted()) return; long now = door.now(); int n = 0, due = 0; for (JSONObject w : s.mine) if (src.equals(w.optString("src"))) { n++; if (!w.optBoolean("shown") && waits(w) && due(w, now)) due++; }
            JSONObject c = srcs.optJSONObject(src), sig = sig(src); if (c == null || !c.optBoolean("list") || n < LIST || many.contains(src) || closed(src) != null || (sig != null && sig.optInt("bad") >= BAD && now - sig.optLong("badAt") < BAD_REST * DAY)) continue;
            // (Read for the works that are due, and once a day for those that come without being expected.)
            if (sig == null || sig.optLong("at") < began) { if (due < 2 && sig != null && now - sig.optLong("at") < DAY - HOUR) continue; pause(s); if (halted()) return; list(s, src, c.optInt("v"), sig); } sig = sig(src); if (sig != null && sig.optLong("at") >= began) moved.put(src, new HashSet<>(strings(sig.optJSONArray("left"))));
        }
        List<Task> go = new ArrayList<>(); long now = door.now();
        // (Also what a list shows of a work that another source watches: it is asked where it moved.)
        for (Map.Entry<String, Set<String>> m : moved.entrySet()) for (String u : m.getValue()) { JSONObject w = at.containsKey(m.getKey()) ? at.get(m.getKey()).get(u) : null; if (w != null && waits(w)) go.add(new Task(w, m.getKey(), w.optBoolean("wish") ? 0 : 1, asked(w))); }
        for (JSONObject w : s.mine) {
            if (w.optBoolean("shown") || !waits(w) || !due(w, now)) continue; String src = w.optString("src"); long a = asked(w); JSONObject o = had(w); boolean first = a <= 0 || w.optBoolean("first"), old = now - a >= w.optLong("again", 14) * DAY, just = now < w.optLong("loud") || (o != null && now < o.optLong("loud"));
            if (!first && !old && !just && !w.optBoolean("wish") && quiet(src, w, a, moved.get(src), many.contains(src))) { synchronized (this) { quiet.add(w.optString("key")); } continue; } go.add(new Task(w, src, w.optBoolean("wish") ? 0 : first ? 3 : 2, a));
        }
        java.util.Collections.sort(go, (x, y) -> x.rank != y.rank ? x.rank - y.rank : Long.compare(x.since, y.since));
        synchronized (this) { for (Task t : go) { if (s.asked >= EACH || total >= WORKS) break; if (!taken.add(t.w.optString("id"))) continue; s.asked++; total++; s.line.add(t); if (t.src.equals(t.w.optString("src")) && asked(t.w) > 0) also(t.w, now); } }
    }
    /** Well over its time: another source may have it, each of them asked once for every chapter that is missing. And who is
     *  asked only to be sure is not asked alone. */
    private void also(JSONObject w, long now) throws JSONException {
        JSONArray a = w.optJSONArray("alt"); JSONObject h = had(w); boolean over = w.optLong("late") > 0 && now > w.optLong("late") && (h == null || !h.has("loud")); if (a == null || !(over || now - asked(w) >= w.optLong("again", 14) * DAY)) return; long since = now - (over ? Math.max(1, w.optLong("every")) : 60) * DAY; JSONObject had = works.optJSONObject(w.optString("id")), when = had == null ? null : had.optJSONObject("also");
        for (int i = 0; i < a.length(); i++) { String src = a.getJSONArray(i).optString(0); if (Math.max(a.getJSONArray(i).optLong(2), when == null ? 0 : when.optLong(src)) >= since || closed(src) != null || !taken.add(w.optString("id") + "|" + src)) continue; put(new Task(w, src, 4, 0)); total++; part(part(works, w.optString("id")), "also").put(src, now); return; }
    }
    /** (Its site may have been done already, or have nothing else to do.) */
    private void put(Task t) { boolean had = sites.containsKey(siteOf(t.src)); Site x = site(t.src); if (!had) x.open = true; x.line.add(t); notifyAll(); }

    /* ---------- the lists ---------- */
    /** How a source's list stood when it was read last: as the page knew it, or as it was read here since. */
    private synchronized JSONObject sig(String src) { JSONObject c = srcs.optJSONObject(src), a = c == null ? null : c.optJSONObject("sig"), b = lists.optJSONObject(src); if (b != null && c != null && b.optInt("v") != c.optInt("v")) b = null; long x = a == null ? -1 : Math.max(a.optLong("at"), a.optLong("badAt")), y = b == null ? -1 : Math.max(b.optLong("at"), b.optLong("badAt")); return y > x ? b : a; }
    /** Seven letters for an address, as `short` in latest.ts. */
    static String mark(String s) { int a = 0x811c9dc5; for (int i = 0; i < s.length(); i++) { a ^= s.charAt(i); a *= 0x01000193; } return Long.toString(a & 0xffffffffL, 36); }
    /** Where the old order begins in the new list, or -1: `meets` in latest.ts. */
    static int meets(List<String> now, List<String> old, boolean whole) {
        Map<String, Integer> was = new HashMap<>(); for (int i = 0; i < old.size(); i++) was.put(old.get(i), i); Set<String> above = new HashSet<>();
        for (int i = 0; i < now.size(); i++) {
            int run = whole ? Math.min(ORDER, now.size() - i) : ORDER; if (i + run > now.size()) return -1; int last = -1; boolean ok = true; for (int j = i; ok && j < i + run; j++) { Integer a = was.get(now.get(j)); if (a == null || a <= last) ok = false; else last = a; }
            if (ok) { Set<String> seen = new HashSet<>(above); seen.addAll(now.subList(i, i + run)); int gone = 0; for (int j = 0; j <= last; j++) if (!seen.contains(old.get(j))) gone++; if (gone <= GONE) return i; } above.add(now.get(i));
        } return whole ? now.size() : -1;
    }
    private static List<String> names(JSONObject o) { List<String> l = new ArrayList<>(); for (Iterator<String> i = o.keys(); i.hasNext(); ) l.add(i.next()); return l; }
    private static List<String> strings(JSONArray a) { List<String> l = new ArrayList<>(); if (a != null) for (int i = 0; i < a.length(); i++) l.add(a.optString(i)); return l; }
    private void list(Site s, String src, int v, JSONObject was) throws IOException, JSONException, InterruptedException {
        List<String> old = strings(was == null ? null : was.optJSONArray("top")), urls = new ArrayList<>(), marks = new ArrayList<>(); boolean had = !old.isEmpty(), more = true; Set<String> seen = new HashSet<>(); int pages = 0, end = -1;
        try {
            while (more && pages < (had ? PAGES : 1)) {
                if (pages > 0) pause(s); if (halted()) return; JSONObject a = look(new JSONObject().put("sourceId", src).put("page", ++pages).put("calm", calm), "latest"); List<String> l = strings(a.optJSONArray("urls")); JSONArray items = a.optJSONArray("items"); if (items != null) for (int i = 0; i < items.length(); i++) l.add(items.getJSONObject(i).optString("url"));
                boolean grew = false; for (String u : l) if (seen.add(u)) { urls.add(u); marks.add(mark(u)); grew = true; } more = a.optBoolean("more") && grew; if (had && (end = meets(marks, old, !more)) >= 0) break;
            } if (urls.isEmpty()) throw new Refused("source-error", "empty", null, 0);
        } catch (JSONException | Refused x) {
            Refused e = x instanceof Refused ? (Refused) x : new Refused("source-error", x.getMessage(), null, 0); if (e.wait > 0 || SHUTS.contains(e.kind) || "no-engine".equals(e.kind)) { fault(s, src, e); return; } long now = door.now(); JSONObject bad = was == null ? new JSONObject().put("v", v) : new JSONObject(was.toString()); synchronized (this) { lists.put(src, bad.put("bad", bad.optInt("bad") + 1).put("badAt", now)); } door.put(new JSONObject().put("t", "list").put("s", src).put("v", v).put("at", now).put("bad", true)); return;
        }
        long now = door.now(); boolean gap = end < 0; Set<String> top = new HashSet<>(old), left = new java.util.LinkedHashSet<>(); Map<String, JSONObject> here = at.get(src); for (int i = 0; i < urls.size(); i++) if (here.containsKey(urls.get(i)) && had && (gap ? !top.contains(marks.get(i)) : i < end)) left.add(urls.get(i));
        // (Owed: it had moved then, and was not asked for since.)
        if (had) for (String u : strings(was.optJSONArray("left"))) { JSONObject w = here.get(u); if (w != null && asked(w) < was.optLong("at") && w.optInt("fails") < 3) left.add(u); }
        JSONObject n = new JSONObject().put("v", v).put("at", now).put("top", new JSONArray(marks.subList(0, Math.min(KEPT, marks.size())))).put("since", had && !gap ? was.optLong("since") : now).put("looks", (was == null ? 0 : was.optInt("looks")) + (had && !gap ? 1 : 0)).put("shown", was == null ? 0 : was.optInt("shown")).put("missed", was == null ? 0 : was.optInt("missed")).put("left", new JSONArray(left)).put("gap", gap || !had); if (was != null && was.has("lastMiss")) n.put("lastMiss", was.optLong("lastMiss")); synchronized (this) { lists.put(src, n); }
        door.put(new JSONObject().put("t", "list").put("s", src).put("v", v).put("at", now).put("urls", new JSONArray(urls)).put("more", more)); keep();
    }
    /** Its source's list was read, is believed, and does not show it; or the catalogue has the same last chapter. */
    private boolean quiet(String src, JSONObject w, long asked, Set<String> moved, boolean byMany) {
        if (byMany) { JSONObject md = md(); String id = w.optString("md"); JSONArray o = md == null || id.isEmpty() ? null : md.optJSONObject("last").optJSONArray(id); return o != null && !moved.contains(w.optString("url")) && asked >= o.optLong(1); } JSONObject g = sig(src);
        if (g == null || g.optLong("at") < began || g.optBoolean("gap") || g.optInt("looks") < LOOKS || g.optInt("shown") < SHOWN || (g.has("lastMiss") && g.optLong("at") - g.optLong("lastMiss") < DOUBT * DAY)) return false;
        String url = w.optString("url"); List<String> top = strings(g.optJSONArray("top")); return w.optJSONArray("urls") == null && (moved == null || !moved.contains(url)) && !top.subList(0, Math.min(FIRST, top.size())).contains(mark(url)) && asked >= g.optLong("since");
    }
    /* ---------- the catalogue that answers for a hundred ---------- */
    private synchronized JSONObject md() { JSONObject a = plan.optJSONObject("md"), b = state.optJSONObject("md"); return b != null && (a == null || b.optLong("at") > a.optLong("at")) ? b : a; }
    private void many(Site s, Map<String, Set<String>> moved, Set<String> sure) throws IOException, JSONException, InterruptedException {
        Map<String, List<JSONObject>> of = new LinkedHashMap<>(); for (JSONObject w : s.mine) if (!w.optString("md").isEmpty()) { if (!of.containsKey(w.optString("md"))) of.put(w.optString("md"), new ArrayList<>()); of.get(w.optString("md")).add(w); } if (of.size() < LIST) return; JSONObject was = md(); JSONObject last = was == null ? new JSONObject() : new JSONObject(was.optJSONObject("last") == null ? "{}" : was.optJSONObject("last").toString()); Set<String> hits = new java.util.LinkedHashSet<>();
        if (was != null) for (String id : strings(was.optJSONArray("left"))) if (of.containsKey(id)) for (JSONObject w : of.get(id)) if (asked(w) < was.optLong("at") && w.optInt("fails") < 3) hits.add(id);
        if (was == null || was.optLong("at") < began) {
            List<String> ids = new ArrayList<>(of.keySet()); JSONObject said = new JSONObject(); try {
                for (int i = 0; i < ids.size(); i += MANY) {
                    pause(s); if (halted()) return; StringBuilder q = new StringBuilder("https://api.mangadex.org/manga?limit=100"); for (String r : new String[] { "safe", "suggestive", "erotica", "pornographic" }) q.append("&contentRating%5B%5D=").append(r); for (String id : ids.subList(i, Math.min(ids.size(), i + MANY))) q.append("&ids%5B%5D=").append(URLEncoder.encode(id, "UTF-8"));
                    JSONArray d = door.web(q.toString()).getJSONArray("data"); for (int j = 0; j < d.length(); j++) { JSONObject m = d.optJSONObject(j), a = m == null ? null : m.optJSONObject("attributes"); if (m != null && m.has("id")) said.put(m.optString("id"), a == null || a.isNull("latestUploadedChapter") ? "" : a.optString("latestUploadedChapter")); }
                }
            } catch (IOException | JSONException e) { return; }
            long now = door.now(); for (Iterator<String> k = said.keys(); k.hasNext(); ) { String id = k.next(), m = mark(said.optString(id)); JSONArray o = last.optJSONArray(id); if (o != null && !m.equals(o.optString(0))) hits.add(id); last.put(id, new JSONArray().put(m).put(o == null ? now : o.optLong(1))); }
            synchronized (this) { state.put("md", new JSONObject().put("at", now).put("last", last).put("left", new JSONArray(hits))); } door.put(new JSONObject().put("t", "md").put("at", now).put("said", said)); keep();
        }
        for (String id : hits) if (of.containsKey(id)) for (JSONObject w : of.get(id)) { String src = w.optString("src"); if (!moved.containsKey(src)) moved.put(src, new HashSet<>()); moved.get(src).add(w.optString("url")); } for (JSONObject w : s.mine) if (!w.optString("md").isEmpty()) { sure.add(w.optString("src")); if (!moved.containsKey(w.optString("src"))) moved.put(w.optString("src"), new HashSet<>()); }
    }

    /* ---------- the works themselves ---------- */
    private volatile boolean older = false;
    /** The engine's `/look`; one that was fetched before this version of the app knows only the question it stands for. */
    private JSONObject look(JSONObject body, String or) throws IOException, JSONException { if (!older) try { return door.ask("look", body); } catch (Refused e) { if (e.getMessage() == null || !e.getMessage().startsWith("no such question")) throw e; older = true; } return door.ask(or, body); }
    /** The mark of the list of one who stands in: as it was read here since, or as the page knew it. */
    private synchronized String markAt(JSONObject w, String src) {
        JSONObject o = works.optJSONObject(w.optString("id")), hs = o == null ? null : o.optJSONObject("hs"), when = o == null ? null : o.optJSONObject("also"); JSONArray a = w.optJSONArray("alt"); if (a != null) for (int i = 0; i < a.length(); i++) { JSONArray x = a.optJSONArray(i); if (src.equals(x.optString(0))) return hs != null && hs.has(src) && when != null && when.optLong(src) > x.optLong(2) ? hs.optString(src) : x.optString(3); } return "";
    }
    /** False: the same question again, after a while. */
    private boolean chapters(Site s, Task t) throws IOException, JSONException, InterruptedException {
        JSONObject w = t.w; String src = t.src, id = w.optString("id"); boolean main = src.equals(w.optString("src")); JSONObject had = had(w); List<String> urls = new ArrayList<>(); for (String[] p : places(w)) if (p[0].equals(src)) urls.add(p[1]);
        String known = urls.size() != 1 || w.optBoolean("wish") ? "" : main ? (had != null ? had : w).optString("h") : markAt(w, src);
        try {
            for (int i = 0; i < urls.size(); i++) {
                if (i > 0) pause(s); if (halted()) return false; JSONObject a = look(new JSONObject().put("sourceId", src).put("url", urls.get(i)).put("known", known).put("calm", calm), "chapters"); boolean same = a.optBoolean("same") && !known.isEmpty(); JSONArray items = a.optJSONArray("items"); if (items == null) items = new JSONArray(); long now = door.now();
                // (Nothing, where there was something: a site in trouble far more often than a work taken down.)
                if (!same && items.length() == 0 && main && w.optInt("n") > 0 && w.optInt("fails") < 3) throw new Refused("empty", "", null, 0);
                JSONObject line = new JSONObject().put("t", "work").put("k", w.optString("key")).put("s", src).put("u", urls.get(i)).put("at", now); if (same) line.put("same", true); else { line.put("items", items); if (a.has("hash")) line.put("h", a.optString("hash")); }
                synchronized (this) { JSONObject was = works.optJSONObject(id), o = new JSONObject(had(w) != null ? was.toString() : "{}"); for (String k : new String[] { "also", "hs" }) if (was != null && was.has(k)) o.put(k, was.get(k)); boolean last = i == urls.size() - 1; if (last) o.put("over", began); if (main && last) { o.put("at", now); if (a.has("hash")) o.put("h", a.optString("hash")); else o.remove("h"); } if (!main && last && a.has("hash")) part(o, "hs").put(src, a.optString("hash")); if (!same) news(w, src, items, o, now); works.put(id, o); row.remove(src); row.remove("@" + s.id); } door.put(line);
            }
        } catch (InterruptedException x) { throw x; } catch (Exception x) { if (x instanceof IOException && !(x instanceof Refused)) throw (IOException) x; Refused e = x instanceof Refused ? (Refused) x : new Refused("source-error", String.valueOf(x.getMessage()), null, 0); if (fault(s, src, e)) return false; no(w, src, e, 0); return true; }
        synchronized (this) { done++; say(); } keep(); return true;
    }
    /** What it brought that is newer than all that is known: told by the phone, where it may be. */
    private void news(JSONObject w, String src, JSONArray cs, JSONObject o, long now) throws JSONException {
        if (w.optBoolean("mute")) return; String id = w.optString("id"), lang = w.optString("lang"); List<KtLookRules.Ch> list = new ArrayList<>(); for (int j = 0; j < cs.length(); j++) { JSONObject y = cs.getJSONObject(j); if ("locked".equals(y.optString("access"))) continue; String l = y.optString("lang"); if (!l.isEmpty() && !lang.isEmpty() && !l.split("-")[0].equalsIgnoreCase(lang.split("-")[0])) continue; list.add(new KtLookRules.Ch(y.optString("url"), y.optString("name"), y.optDouble("number", -1), y.optLong("at"), y.optString("scanlator"), l)); }
        List<KtLookRules.Ch> f = KtLookRules.newer(Math.max(w.optDouble("top", 0), told.optDouble(id, 0)), list, now); if (f.isEmpty()) return; told.put(id, f.get(f.size() - 1).n); JSONArray it = new JSONArray(); for (KtLookRules.Ch y : f) it.put(new JSONObject().put("k", "n:" + KtLookRules.num(y.n, new JSONObject())).put("n", y.n).put("url", y.url).put("src", src).put("name", y.name).put("lang", y.lang.isEmpty() ? lang : y.lang).put("group", y.group).put("date", y.at));
        // (More may come in these days; the next one is counted from this.)
        o.put("loud", now + 3 * DAY); if (w.optLong("every") > 0) o.put("next", now + w.optLong("every") * DAY); JSONObject n = new JSONObject().put("kind", "chapters").put("at", now).put("items", it); for (String k : new String[] { "id", "key", "title", "open", "pic" }) if (w.has(k)) n.put(k, w.get(k)); found.add(n);
    }
    /** Of the extension, not of its site: another one that stands there may be asked. And those that are not asked twice. */
    private static final Set<String> OWN = new HashSet<>(Arrays.asList("untrusted", "unsupported", "own-solver", "source-error", "crashed", "empty")), SHUTS = new HashSet<>(Arrays.asList("needs-page", "untrusted", "unsupported", "own-solver", "limited"));
    /** What goes wrong at a site: waited for a moment (true: the same question again), or no more of it in this round. */
    private boolean fault(Site s, String src, Refused e) throws IOException {
        if ("no-engine".equals(e.kind)) throw e; long wait = e.wait > 0 ? e.wait : 30_000; if ("limited".equals(e.kind) && wait <= NAP && s.naps < 2) { s.naps++; s.rests = door.now() + wait; return true; } if ("gone".equals(e.kind) || "locked".equals(e.kind)) return false;
        String who = OWN.contains(e.kind) ? src : "@" + s.id; synchronized (this) { int n = (row.containsKey(who) ? row.get(who) : 0) + 1; row.put(who, n); if (n >= 3 || SHUTS.contains(e.kind)) shut.put(who, e); } return false;
    }
    /** It brought nothing: another source stands in, if there is one. `until`: it was left alone until then, not asked. */
    private void no(JSONObject w, String src, Refused e, long until) throws JSONException {
        JSONObject l = new JSONObject().put("t", "no").put("k", w.optString("key")).put("s", src).put("at", door.now()).put("why", e.kind).put("said", String.valueOf(e.getMessage())); if (e.link != null) l.put("link", e.link); if (until > 0) l.put("until", until); JSONArray a = w.optJSONArray("alt");
        synchronized (this) {
            JSONObject o = part(works, w.optString("id")); boolean later = o.optLong("over") == began; if (a != null) for (int i = 0; i < a.length() && !later; i++) { String x = a.getJSONArray(i).optString(0); if (x.equals(src) || closed(x) != null || !taken.add(w.optString("id") + "|" + x)) continue; put(new Task(w, x, 5, 0)); total++; later = true; } if (!later) o.put("over", began); done++; say();
        } door.put(l); keep();
    }
}
