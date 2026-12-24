package app.kurokawa.tools;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;
import org.libtorrent4j.AddTorrentParams;
import org.libtorrent4j.AlertListener;
import org.libtorrent4j.FileStorage;
import org.libtorrent4j.Priority;
import org.libtorrent4j.SessionHandle;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.Sha1Hash;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;
import org.libtorrent4j.Vectors;
import org.libtorrent4j.alerts.AddTorrentAlert;
import org.libtorrent4j.alerts.Alert;
import org.libtorrent4j.alerts.AlertType;
import org.libtorrent4j.alerts.MetadataReceivedAlert;
import org.libtorrent4j.alerts.SaveResumeDataAlert;
import org.libtorrent4j.alerts.TorrentAlert;
import org.libtorrent4j.alerts.TorrentErrorAlert;
import org.libtorrent4j.alerts.TorrentFinishedAlert;
import org.libtorrent4j.swig.add_torrent_params;
import org.libtorrent4j.swig.error_code;
import org.libtorrent4j.swig.libtorrent;
import org.libtorrent4j.swig.settings_pack;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The downloads: torrents through libtorrent (one session for the app), plain files through KrDownloader (several
 * connections), every one a Task with the same JSON shape the page shows. The tasks and the torrents' resume
 * data are kept in the app's files dir, so what was under way comes back after the app restarts.
 *
 * Everything here runs off the main thread (the plugin calls it from a background executor; libtorrent's alerts
 * arrive on its own thread). `Listener.changed` is called at most every ~700 ms while anything moves.
 */
final class KtEngine {
    private static final String TAG = "KtEngine";
    interface Listener { void changed(JSONArray tasks); }

    /** One download, torrent or file. */
    static final class Task {
        /** Paused by the app itself (no Wi-Fi, a low battery), not by the user: resumed when that passes. */ transient String heldBy;
        /** One run of a video at a time: started again while the last one still stops, it waits for that. */ final Object videoLock = new Object(); volatile int videoRun;
        /** «Download now» asked on one held: let through the holds until they all pass (or it is paused). */ transient boolean anyway;
        /** Resumed while its last run was still stopping: started again when that run ends. */ transient volatile boolean restart;
        String id, kind, name, dir, state = "queued", error, infoHash;
        JSONObject source = new JSONObject(), meta;
        long done, total, downSpeed, upSpeed, addedAt = System.currentTimeMillis(), doneAt;
        int peers, seeds, connections; java.util.List<KrDownloader.Seg> segs;
        boolean sequential, paused;
        int limitDown, limitUp;   // this torrent's own speed limits (bytes/s; 0 = none)
        /** A torrent's pieces seen from afar (one digit 0–9 for each of 100 stretches: how much of it is here), how
         *  many pieces there are and are here, and when that was last read. */
        String pieceMap; int numPieces, havePieces; long mapAt;
        /** The video file whose head and tail are here (playable while it comes), or -1; since when no peer was seen; the last DHT nudge. */
        int readyFile = -1; long noPeersSince, dhtNudgeAt;
        int[] priorities; // per file: 0 skip, 1 normal, 2 high (null = all normal)
        // torrent
        TorrentHandle th; String magnet; byte[] torrentBytes; TorrentInfo info;
        // http
        AtomicBoolean cancel; Thread httpThread; AtomicLong got = new AtomicLong(); File httpOut; int wantConnections = 8; long lastT; long lastGot; boolean autoName; /** This download's own speed limit (HTTP), live-adjustable. */ KrDownloader.Limiter limiter; /** The run's result while it runs: its wait to ask again (D4: the card's countdown). */ volatile KrDownloader.Result http;
    }

    private final Context ctx;
    Context context() { return ctx; }
    private final Listener listener;
    private final File stateDir;
    private final Map<String, Task> tasks = new LinkedHashMap<>();
    private SessionManager session;
    private final Map<String, Task> byHash = new ConcurrentHashMap<>();
    private volatile boolean seedAfterDone = false;
    /* Senpwai's torrent options: peer discovery, encryption, and when seeding stops (0 = never). */
    /** Public trackers added to every public torrent (the page refreshes the list daily; this one until then). */
    static final String[] TRACKERS = { "udp://tracker.opentrackr.org:1337/announce", "udp://open.demonii.com:1337/announce", "udp://open.stealth.si:80/announce", "udp://tracker.torrent.eu.org:451/announce", "udp://exodus.desync.com:6969/announce", "udp://explodie.org:6969/announce", "udp://tracker.qu.ax:6969/announce", "udp://opentracker.io:6969/announce", "udp://tracker.dler.org:6969/announce", "udp://tracker.tiny-vps.com:6969/announce", "udp://tracker-udp.gbitt.info:80/announce", "udp://tracker.0x7c0.com:6969/announce", "http://tracker.opentrackr.org:1337/announce", "http://nyaa.tracker.wf:7777/announce" };
    private volatile String[] extraTrackers = TRACKERS; private volatile boolean addTrackers = true;
    /** Connections for one torrent (Hayase's 80); the session's budget is connections_limit. */
    private volatile int connsPerTorrent = 150;
    /** Finished files hashed and identical ones hard-linked (Settings → Downloads). */ private volatile boolean dedupe = false;
    private volatile boolean dht = true, lsd = true, upnp = true, natpmp = true; private volatile String enc = "enabled"; private volatile double seedRatio = 0; private volatile int seedMinutes = 0;
    private int listenPort = 0, maxActive = 3;
    /** Video jobs at once (Settings → Downloads «Simultaneous video downloads»; each runs Python and yt-dlp): the rest wait «queued», oldest first. */
    private volatile int maxVideo = 2;
    /** The downloads cut by the app's end were looked at (configure's continueAfterKill). */ private boolean continued;
    /** The sites that asked to slow down: none of their videos starts before its time (KtVideoNext). */ private final KtVideoNext.Gate gate = new KtVideoNext.Gate();
    /** Connections over every file download at once (OmniGet's global budget): a new download gets what is left of it. */
    private int budget = 24;
    /** Hosts that answer one request at a time well and many badly (YouTube, Instagram, TikTok, X, Reddit…): a pause between requests. */
    private static final Map<String, Long> hostNextAt = new ConcurrentHashMap<>();
    static long minIntervalOf(String host) { return host.matches("(.*\\.)?(youtube|googlevideo|instagram|cdninstagram|tiktok|tiktokcdn|twitter|x|twimg|reddit|redd|pinterest|pinimg)\\.(com|net|it)") ? 800 : 0; }
    /** Waits its turn on a host that is given one request at a time; nothing for the rest. */
    static void takeTurn(String host) { long iv = minIntervalOf(host); if (iv <= 0) return; long wait; synchronized (hostNextAt) { long now = System.currentTimeMillis(); long next = hostNextAt.getOrDefault(host, 0L); wait = Math.max(0, next - now); hostNextAt.put(host, Math.max(now, next) + iv); } if (wait > 0) try { Thread.sleep(wait); } catch (InterruptedException ignored) {} }
    /* Prism's connection settings: the name the app gives servers, tries per chunk, how long to wait, a proxy,
       and what to do when the file is there already. Plus what each server was found to accept. */
    static final String APP_UA = "Mozilla/5.0 (Linux; Android 13) KurokawaTools/0.1";
    private volatile String ua = APP_UA, proxy = "", conflict = "rename", bindIface = ""; private volatile int retries = 5, timeoutS = 60; private volatile boolean torrentProxy = false, anonymous = false;
    private final Map<String, Integer> hostLimit = new ConcurrentHashMap<>();
    /** The name the unreadable task list was kept under, when that happened at start (told once to the page). */
    volatile String quarantined;
    private Thread ticker;
    private volatile long lastTell = 0;
    private final KtStream stream;

    KtEngine(Context ctx, Listener listener) {
        this.ctx = ctx.getApplicationContext(); this.listener = listener;
        stateDir = new File(this.ctx.getFilesDir(), "kt"); stateDir.mkdirs();
        stream = new KtStream(this);
        load();
    }

    /* ---------- the session ---------- */
    synchronized SessionManager session() {
        if (session != null && session.isRunning()) return session;
        session = new SessionManager(false);
        SettingsPack sp = new SettingsPack();
        applyNet(sp);
        sp.setString(settings_pack.string_types.user_agent.swigValue(), "KurokawaTools/0.1 libtorrent/2.0");
        sp.activeDownloads(maxActive); sp.setInteger(settings_pack.int_types.active_seeds.swigValue(), seedAfterDone ? 5 : 0);
        sp.connectionsLimit(500);
        tune(sp);
        if (listenPort > 0) sp.setString(settings_pack.string_types.listen_interfaces.swigValue(), "0.0.0.0:" + listenPort + ",[::]:" + listenPort);
        session.addListener(new AlertListener() {
            @Override public int[] types() { return new int[]{ AlertType.ADD_TORRENT.swig(), AlertType.METADATA_RECEIVED.swig(), AlertType.TORRENT_FINISHED.swig(), AlertType.SAVE_RESUME_DATA.swig(), AlertType.TORRENT_ERROR.swig(), AlertType.STATE_UPDATE.swig() }; }
            @Override public void alert(Alert<?> a) { try { onAlert(a); } catch (Throwable e) { Log.w(TAG, "alert", e); } }
        });
        // libtorrent's own disk access (memory-mapped, on its own threads) — fast. The simple one (posix) does every
        // read, write and check on the network's thread, so peers wait while a big torrent is checked: it is only a
        // choice in Settings («Simple disk access»), for a phone whose storage misbehaves with the fast one.
        SessionParams params = new SessionParams(sp);
        // (The simple (posix) disk access by default since 0.14.2: the memory-mapped one crashed libtorrent's disk threads on
        // several phones — heap corruption, SIGABRT —; the fast one is a choice in Settings for phones it suits.)
        boolean simpleDisk = true; try { simpleDisk = ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).getBoolean("simpleDisk", true); } catch (Throwable ignored) {}
        // (A crash inside libtorrent last time — its memory-mapped disk access on a phone whose storage does not take it:
        // seen as heap corruption on its disk threads, Android 16–17 —: the simple disk access from now on, by itself.)
        if (!simpleDisk) try {
            File cf = new File(new File(ctx.getFilesDir(), "kt"), "crash.txt");
            if (cf.isFile()) { String c = new String(java.nio.file.Files.readAllBytes(cf.toPath()), java.nio.charset.StandardCharsets.UTF_8);
                if (c.contains("libtorrent4j") && (c.contains("SIGABRT") || c.contains("SIGSEGV") || c.contains("SIGBUS"))) { simpleDisk = true; ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putBoolean("simpleDisk", true).putBoolean("simpleDiskAuto", true).apply(); Log.w(TAG, "libtorrent crashed last time: simple disk access on"); } }
        } catch (Throwable ignored) {}
        if (simpleDisk) try { params.setPosixDiskIO(); } catch (Throwable e) { Log.w(TAG, "posix disk io", e); }
        // (The DHT's table of nodes from last time: peers are asked at once instead of the DHT starting cold.)
        try { File st = new File(stateDir, "dht.dat"); if (st.length() > 0) { SessionParams old = new SessionParams(java.nio.file.Files.readAllBytes(st.toPath())); params.swig().setDht_state(old.swig().getDht_state()); } } catch (Throwable e) { Log.w(TAG, "dht state", e); }
        session.start(params);
        startTicker();
        return session;
    }

    private void onAlert(Alert<?> a) {
        AlertType t = a.type();
        if (t == AlertType.ADD_TORRENT) {
            AddTorrentAlert aa = (AddTorrentAlert) a;
            if (aa.error().isError()) { Task x = byHash.get(hashOf(aa.params())); if (x != null && (x.th == null || !x.th.isValid())) { x.state = "failed"; x.error = aa.error().getMessage(); } persist(); tell(true); return; }
            TorrentHandle th = aa.handle(); String h = th.infoHash().toHex();
            Task x = byHash.get(h);
            // The handle an alert gives points into the alert itself, which libtorrent frees once the alert has been
            // handled: kept, it was read later from another thread (the page asking for the list) and the whole app
            // ended (SIGSEGV in torrent_handle::is_valid, from KtEngine.files). The session's own copy is kept instead.
            if (x != null) { TorrentHandle own = session.find(th.infoHash()); x.th = own; if (own == null) { tell(true); return; } th = own; applyOwn(x); if (x.priorities != null) applyPriorities(x); else { TorrentInfo tj = infoOf(x); if (tj != null) applyPlace(x, tj); } if (x.sequential) th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD); if (x.paused) { th.unsetFlags(TorrentFlags.AUTO_MANAGED); th.pause(); } else th.resume(); }
            tell(true);
        } else if (t == AlertType.METADATA_RECEIVED) {
            TorrentHandle th = ((MetadataReceivedAlert) a).handle(); Task x = byHash.get(th.infoHash().toHex());
            if (x != null) { TorrentInfo ti = own(th.torrentFile()); if (ti != null) { x.name = ti.name(); x.total = ti.totalSize(); if (x.priorities != null) applyPriorities(x); applyPlace(x, ti); keepInfo(x, ti); } th.saveResumeData(TorrentHandle.SAVE_INFO_DICT); persist(); tell(true); }
        } else if (t == AlertType.TORRENT_FINISHED) {
            TorrentHandle th = ((TorrentFinishedAlert) a).handle(); Task x = byHash.get(th.infoHash().toHex());
            if (x != null) { if (x.doneAt == 0) x.doneAt = System.currentTimeMillis(); TorrentInfo ti = own(th.torrentFile()); if (ti != null) { keepInfo(x, ti); scan(x); } th.saveResumeData(TorrentHandle.SAVE_INFO_DICT); if (!seedAfterDone) th.pause(); persist(); tell(true); }
        } else if (t == AlertType.SAVE_RESUME_DATA) {
            SaveResumeDataAlert sa = (SaveResumeDataAlert) a; Task x = byHash.get(sa.handle().infoHash().toHex());
            if (x != null) { try { byte[] data = AddTorrentParams.writeResumeDataBuf(sa.params()); try (FileOutputStream fo = new FileOutputStream(new File(stateDir, x.id + ".fastresume"))) { fo.write(data); } } catch (Exception e) { Log.w(TAG, "resume", e); } }
        } else if (t == AlertType.TORRENT_ERROR) {
            TorrentErrorAlert ea = (TorrentErrorAlert) a; Task x = byHash.get(ea.handle().infoHash().toHex());
            if (x != null) { x.error = errOf(ea.error().getMessage()); tell(true); }
        } else if (t == AlertType.STATE_UPDATE) {
            tell(false);
        }
    }
    private static String hashOf(AddTorrentParams p) { try { return p.getInfoHashes().getBest().toHex(); } catch (Exception e) { return ""; } }

    private void startTicker() {
        if (ticker != null && ticker.isAlive()) return;
        ticker = new Thread(() -> {
            while (session != null && session.isRunning()) {
                try { Thread.sleep(700); } catch (InterruptedException e) { return; }
                // (A torrent whose handle could not be had when it was added: asked of the session again.)
                try { for (Task x : snapshot()) if ("torrent".equals(x.kind) && x.th == null && x.infoHash != null && !x.infoHash.isEmpty() && byHash.get(x.infoHash) == x) { TorrentHandle h = session.find(org.libtorrent4j.Sha1Hash.parseHex(x.infoHash)); if (h != null) { x.th = h; applyOwn(x); if (x.paused) h.pause(); } } } catch (Throwable ignored) {}
                try { if (anyTorrentActive()) session.postTorrentUpdates(); else tell(false); } catch (Throwable ignored) {}
                try { if (System.currentTimeMillis() % 600000 < 700) saveDht(); } catch (Throwable ignored) {}
                try { releaseOthers(); } catch (Throwable ignored) {}
                // (Resume data saved now and then, so a kill loses little.)
                try { if (System.currentTimeMillis() % 30000 < 700) for (Task x : snapshot()) if (x.th != null && x.th.isValid() && x.th.needSaveResumeData()) x.th.saveResumeData(TorrentHandle.SAVE_INFO_DICT); } catch (Throwable ignored) {}
            }
        }, "kt-ticker");
        ticker.setDaemon(true); ticker.start();
    }
    private boolean anyTorrentActive() { for (Task x : snapshot()) if (x.th != null && !x.paused && !"done".equals(x.state)) return true; return false; }
    private synchronized List<Task> snapshot() { return new ArrayList<>(tasks.values()); }

    /* ---------- the tasks ---------- */
    synchronized JSONArray list() { JSONArray arr = new JSONArray(); for (Task x : tasks.values()) arr.put(json(x)); return arr; }
    JSONObject get(String id) { Task x; synchronized (this) { x = tasks.get(id); } return x == null ? null : json(x); }
    Task task(String id) { synchronized (this) { return tasks.get(id); } }

    JSONObject add(JSONObject o) throws Exception {
        Task x = new Task();
        x.id = o.optString("id", Long.toString(System.currentTimeMillis(), 36) + Integer.toString((int) (Math.random() * 46655), 36));
        x.source = o.getJSONObject("source"); x.meta = o.optJSONObject("meta");
        x.dir = o.optString("dir", ""); if (x.dir.isEmpty()) x.dir = defaultDir().getAbsolutePath();
        x.sequential = o.optBoolean("sequential", false); x.paused = o.optBoolean("paused", false);
        x.wantConnections = Math.max(1, Math.min(32, o.optInt("connections", 24)));
        String name = o.optString("name", ""); if (!name.isEmpty()) x.name = name;
        if (x.meta != null && x.meta.optBoolean("wifiOnly") && netCb == null) watchNetwork(true);
        // (A hold — Wi-Fi only on mobile data, a low battery — that applies: added paused and marked, started when it passes.)
        if (!x.paused) { String h = holdFor(x); if (h != null) { x.paused = true; x.heldBy = h; } }
        JSONArray files = o.optJSONArray("files");
        if (files != null) { x.priorities = new int[0]; List<Integer> want = new ArrayList<>(); for (int i = 0; i < files.length(); i++) want.add(files.getInt(i)); x.priorities = new int[Math.max(0, max(want) + 1)]; for (int i : want) x.priorities[i] = 1; }
        if (o.has("video") && x.source.has("url")) { x.kind = "video"; JSONObject v = o.getJSONObject("video"); if (x.meta == null) x.meta = new JSONObject(); x.meta.put("kind", "video"); for (java.util.Iterator<String> it = v.keys(); it.hasNext(); ) { String k = it.next(); x.meta.put(k, v.get(k)); } if (x.name == null) x.name = v.optString("title", x.source.getString("url")); synchronized (this) { tasks.put(x.id, x); } if (!x.paused) startVideo(x); else x.state = "paused"; }
        else if (x.source.has("magnet") || x.source.has("torrent")) { x.kind = "torrent"; Task same = sameTorrentAs(x); if (same != null) return join(same, x); addTorrent(x); }
        else if (x.source.has("url")) { x.kind = "http"; if (x.name == null) { x.name = nameFromUrl(x.source.getString("url")); x.autoName = true; } synchronized (this) { tasks.put(x.id, x); } if (x.paused) x.state = "paused"; else if (busyHttp() >= maxActive) x.state = "queued"; else startHttp(x); }
        else throw new IllegalArgumentException("source");
        persist(); tell(true);
        return json(x);
    }
    /** The torrent of this source the list holds already (not failed), or null. */
    private Task sameTorrentAs(Task x) {
        String h;
        try { h = x.source.has("torrent") ? TorrentInfo.bdecode(android.util.Base64.decode(x.source.getString("torrent"), android.util.Base64.DEFAULT)).infoHash().toHex() : hashOf(AddTorrentParams.parseMagnetUri(x.source.getString("magnet"))); } catch (Throwable e) { return null; }
        for (Task y : snapshot()) if (KtDlRules.sameTorrent(h, y.kind, y.infoHash, y.state)) return y;
        return null;
    }
    /** A second ask for a torrent in the list (another episode of a batch, auto-download, the same magnet again): the
     *  files it asks added to the one there, whose task is answered. (Its folder, placement and state stay the first's.) */
    private JSONObject join(Task y, Task x) {
        try { JSONObject fe = x.meta == null ? null : x.meta.optJSONObject("fileEps"); if (fe != null) { if (y.meta == null) y.meta = new JSONObject(); JSONObject have = y.meta.optJSONObject("fileEps"); if (have == null) { have = new JSONObject(); y.meta.put("fileEps", have); } for (Iterator<String> it = fe.keys(); it.hasNext(); ) { String k = it.next(); if (!have.has(k)) have.put(k, fe.get(k)); } } } catch (Exception e) { Log.w(TAG, "join", e); }
        TorrentInfo ti = infoOf(y); int[] want = KtDlRules.mergeWanted(y.priorities, x.priorities, ti == null ? 0 : ti.numFiles());
        if (KtDlRules.wantsMore(y.priorities, want)) {
            if (want != null) setFiles(y.id, want); else { y.priorities = null; applyPriorities(y); }
            if (KtDlRules.wakeToFetch(y.state, y.th != null && y.th.isValid(), rsTor.holds(y))) { y.doneAt = 0; try { resume(y.id); } catch (Exception e) { Log.w(TAG, "join resume", e); } }
        }
        persist(); tell(true);
        return json(y);
    }
    private static int max(List<Integer> l) { int m = -1; for (int i : l) m = Math.max(m, i); return m; }

    private void addTorrent(Task x) throws Exception {
        if (!x.dir.startsWith("content:") && !writable(new File(x.dir))) { x.state = "failed"; x.error = "noFolderAccess"; x.paused = true; synchronized (this) { tasks.put(x.id, x); } if (x.infoHash == null && x.source.has("magnet")) { try { x.infoHash = hashOf(AddTorrentParams.parseMagnetUri(x.source.getString("magnet"))); } catch (Exception ignored) {} } return; }
        if (torRust(x)) return;   // (stage M3: the Rust engine took it — torEngine «rust»)
        SessionManager s = session();
        AddTorrentParams p;
        if (x.source.has("torrent")) {
            x.torrentBytes = android.util.Base64.decode(x.source.getString("torrent"), android.util.Base64.DEFAULT);
            TorrentInfo ti = TorrentInfo.bdecode(x.torrentBytes);
            p = new AddTorrentParams(); p.setTorrentInfo(ti); if (x.name == null) x.name = ti.name(); x.total = ti.totalSize();
            x.infoHash = ti.infoHash().toHex();
            // (Kept with the task, so it comes back after a restart.)
            try (FileOutputStream fo = new FileOutputStream(new File(stateDir, x.id + ".torrent"))) { fo.write(x.torrentBytes); }
        } else {
            x.magnet = x.source.getString("magnet");
            p = AddTorrentParams.parseMagnetUri(x.magnet);
            if (x.name == null) { String dn = p.getName(); x.name = dn != null && !dn.isEmpty() ? dn : "magnet"; }
            x.infoHash = hashOf(p);
        }
        // (Another task in the list has this torrent: libtorrent would refuse it, and its alerts were taken from that one.)
        { Task owner = byHash.get(x.infoHash); boolean listed; synchronized (this) { listed = owner != null && tasks.get(owner.id) == owner; }
          if (!KtDlRules.takesHash(x.id, owner == null ? null : owner.id, listed, owner == null ? null : owner.state)) { x.state = "failed"; if (x.error == null) x.error = "duplicate torrent"; x.paused = true; synchronized (this) { tasks.put(x.id, x); } return; } }
        File res = new File(stateDir, x.id + ".fastresume");
        if (res.exists()) { try { byte[] rd = java.nio.file.Files.readAllBytes(res.toPath()); error_code ec = new error_code(); add_torrent_params rp = libtorrent.read_resume_data_ex(Vectors.bytes2byte_vector(rd), ec); if (!ec.failed()) { AddTorrentParams q = new AddTorrentParams(rp); if (x.torrentBytes != null) q.setTorrentInfo(TorrentInfo.bdecode(x.torrentBytes)); p = q; } } catch (Exception e) { Log.w(TAG, "fastresume", e); } }
        // (Public trackers added — never to a private torrent, whose tracker alone may know of it.)
        try {
            TorrentInfo pti = p.getTorrentInfo(); boolean priv = pti != null && pti.isPrivate();
            if (addTrackers && !priv) {
                java.util.List<String> tr = new java.util.ArrayList<>(p.getTrackers()); java.util.List<Integer> tiers = new java.util.ArrayList<>(p.getTrackerTiers());
                while (tiers.size() < tr.size()) tiers.add(0); int next = 0; for (int t : tiers) next = Math.max(next, t + 1);
                java.util.Set<String> have = new java.util.HashSet<>(tr); for (String u : extraTrackers) if (u != null && !u.isEmpty() && have.add(u)) { tr.add(u); tiers.add(next); }
                p.setTrackers(tr); p.setTrackerTiers(tiers);
            }
        } catch (Throwable e) { Log.w(TAG, "trackers", e); }
        // (0.21 P9: with DoH on, the UDP trackers given by the chain's addresses — libtorrent would ask the network's DNS
        // for their names; an HTTP(S) tracker keeps its name, and the swarm page says the engine finds it.)
        // (A UDP tracker the chain could not answer is left out — never a name for libtorrent to look up by the network's
        // DNS; each one's own name and what answered it kept with the task, so the swarm page shows them after a restart.)
        try { if (KrDoh.on()) { if (x.meta == null) x.meta = new JSONObject(); java.util.List<String> tr = new java.util.ArrayList<>(p.getTrackers()); java.util.List<Integer> tiers = new java.util.ArrayList<>(p.getTrackerTiers()); while (tiers.size() < tr.size()) tiers.add(0);
            java.util.List<String> via = KrDoh.trackersViaDoh(tr, 5000);
            if (!via.equals(tr)) { java.util.List<Integer> nt = new java.util.ArrayList<>(); JSONObject names = new JSONObject(); JSONArray dropped = new JSONArray();
                for (int i = 0; i < tr.size(); i++) { String u = tr.get(i); String[] og = null; for (String v : via) { String[] o2 = KrDoh.trackerOrigin.get(v); if (o2 != null && o2[0].equals(u)) og = o2; } if (via.contains(u)) nt.add(tiers.get(i)); else if (og != null) { nt.add(tiers.get(i)); } else dropped.put(u); }
                for (String v : via) { String[] o2 = KrDoh.trackerOrigin.get(v); if (o2 != null && !o2[0].equals(v)) names.put(v, new JSONArray().put(o2[0]).put(o2[1])); }
                while (nt.size() > via.size()) nt.remove(nt.size() - 1); while (nt.size() < via.size()) nt.add(0);
                p.setTrackers(via); p.setTrackerTiers(nt); x.meta.put("dohTrackers", names); x.meta.put("dohDropped", dropped); persist(); } } } catch (Throwable e) { Log.w(TAG, "trackers via DoH", e); }
        p.setSavePath(x.dir);
        // (A paused one is added paused and not auto-managed: libtorrent's queue starts auto-managed paused torrents by
        // itself — so a download paused by the user started again each time the app was opened.)
        p.setFlags(p.getFlags().or_(TorrentFlags.UPDATE_SUBSCRIBE).or_(TorrentFlags.DUPLICATE_IS_ERROR));
        if (!x.paused) p.setFlags(p.getFlags().or_(TorrentFlags.AUTO_MANAGED));
        if (x.sequential) p.setFlags(p.getFlags().or_(TorrentFlags.SEQUENTIAL_DOWNLOAD));
        if (x.paused) p.setFlags(p.getFlags().or_(TorrentFlags.PAUSED));
        if (x.priorities != null && x.total > 0) p.filePriorities(prioArray(x, p.getTorrentInfo()));
        x.state = x.paused ? "paused" : (x.torrentBytes != null ? "downloading" : "metadata");
        synchronized (this) { tasks.put(x.id, x); } byHash.put(x.infoHash, x);
        s.swig().async_add_torrent(p.swig());
        KtService.ensure(ctx);
    }
    private Priority[] prioArray(Task x, TorrentInfo ti) {
        int n = ti == null ? (x.priorities == null ? 0 : x.priorities.length) : ti.numFiles();
        Priority[] out = new Priority[n];
        for (int i = 0; i < n; i++) { int v = x.priorities != null && i < x.priorities.length ? x.priorities[i] : (x.priorities == null ? 1 : 0); out[i] = v == 0 ? Priority.IGNORE : v == 2 ? Priority.TOP_PRIORITY : Priority.DEFAULT; }
        return out;
    }
    private void applyPriorities(Task x) { if (x.th == null || !x.th.isValid()) return; TorrentInfo ti = infoOf(x); if (ti == null) return; if (x.priorities != null && x.priorities.length < ti.numFiles()) { int[] np = new int[ti.numFiles()]; System.arraycopy(x.priorities, 0, np, 0, x.priorities.length); x.priorities = np; } x.th.prioritizeFiles(prioArray(x, ti)); applyPlace(x, ti); }
    /** (AN3) The app's folder layout: each file's own path under the download folder (meta.placePaths, index → relative
     *  path — a batch's wrapper folder dropped, extras under Extras/), set once the torrent's details are in; libtorrent
     *  writes the files there from the start. Paths never leave the download folder. */
    private void applyPlace(Task x, TorrentInfo ti) {
        JSONObject pp = x.meta == null ? null : x.meta.optJSONObject("placePaths"); if (pp == null || x.meta.optBoolean("placed") || x.th == null || !x.th.isValid()) return;
        try { for (java.util.Iterator<String> it = pp.keys(); it.hasNext(); ) { String k = it.next(); int i = Integer.parseInt(k); String rel = placeOf(x, i); if (rel != null && i >= 0 && i < ti.numFiles()) x.th.renameFile(i, rel); } x.meta.put("placed", true); persist(); } catch (Exception e) { Log.w(TAG, "place", e); }
    }
    /** A file's placed path (relative), when the layout gave it one and it stays inside the download folder. */
    static String placeOf(Task x, int i) {
        JSONObject pp = x.meta == null ? null : x.meta.optJSONObject("placePaths"); if (pp == null) return null; String rel = pp.optString(String.valueOf(i), "");
        if (rel.isEmpty() || rel.startsWith("/") || rel.contains("..") || rel.contains("\\")) return null; return rel;
    }
    private static String pathOf(Task x, FileStorage fs, int i) { String r = placeOf(x, i); return KtDlRules.filePath(r, r != null && x.meta.optBoolean("placed"), fs.filePath(i)); }

    void pause(String id) { Task x = task(id); if (x == null) return; if (rsTor.holds(x)) rsTor.pause(x); x.paused = true; x.heldBy = null; x.anyway = false; x.http = "video".equals(x.kind) ? null : x.http; if (x.meta != null) x.meta.remove("interrupted"); if ("video".equals(x.kind)) { KtVideo.cancel(x.id); gate.ended(x.id); bg.execute(this::pumpVideo); } if (x.th != null) { x.th.unsetFlags(TorrentFlags.AUTO_MANAGED); x.th.pause(); x.th.saveResumeData(TorrentHandle.SAVE_INFO_DICT); } if (x.cancel != null) { x.cancel.set(true); } x.state = "paused"; persist(); tell(true); if ("http".equals(x.kind)) bg.execute(() -> { try { if (x.httpThread != null) x.httpThread.join(3000); } catch (InterruptedException ignored) {} pumpQueue(); }); }
    void resume(String id) throws Exception { resume(id, false); }
    /** `anyway`: the user's «Download now» on one held — started in spite of the holds. Otherwise a hold that applies
     *  keeps it paused, marked with its reason (resumed by itself when the hold passes). */
    void resume(String id, boolean anyway) throws Exception {
        Task x = task(id); if (x == null) return;
        // (Asked for by the person: everything may be tried anew, its site asked at once, and a storage that was full looked at again.)
        if ("video".equals(x.kind) && !"done".equals(x.state)) { KtVideo.forgetTried(x.meta); gate.now(KtVideoNext.siteOf(x.source.optString("url"))); }
        if ("space".equals(x.heldBy) && new File(x.dir).getUsableSpace() > KtDlRules.ROOM) hold("space", false);
        letGo(id, anyway);
    }
    private void letGo(String id, boolean anyway) throws Exception { Task x = task(id); if (x == null) return; if (anyway) x.anyway = true; if (x.meta != null) x.meta.remove("interrupted");
        // (A finished video that missed subtitles: they alone, again; the video stays as it is.)
        if ("video".equals(x.kind) && "done".equals(x.state) && !KtVideo.strings(x.meta, "subsMissed").isEmpty()) { subsAgain(x); return; }
        String h = holdFor(x); if (h != null) { x.paused = true; x.heldBy = h; x.state = "paused"; persist(); tell(true); return; }
        x.heldBy = null; x.paused = false; x.error = null; if ("torrent".equals(x.kind)) { if (rsTor.holds(x)) rsTor.resume(x); else if (x.th != null && x.th.isValid()) { x.th.setFlags(TorrentFlags.AUTO_MANAGED); x.th.resume(); x.state = x.th.status().hasMetadata() ? "downloading" : "metadata"; } else addTorrent(x); KtService.ensure(ctx); } else if ("video".equals(x.kind)) startVideo(x); else if (busyHttp() >= maxActive) x.state = "queued"; else startHttp(x); persist(); tell(true); }
    /* ---------- everything at once, and the app's own pauses (Wi-Fi only, a low battery) ---------- */
    void pauseAll() { for (Task x : snapshot()) if (x.heldBy != null || !x.paused && isMoving(x)) pause(x.id); }
    void resumeAll() { for (Task x : snapshot()) if (x.paused && !"done".equals(x.state) && !"seeding".equals(x.state)) { try { resume(x.id); } catch (Exception e) { Log.w(TAG, "resume all", e); } } }
    private static boolean isMoving(Task x) { return "downloading".equals(x.state) || "metadata".equals(x.state) || "queued".equals(x.state) || "checking".equals(x.state); }
    private final java.util.Set<String> holds = java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    /** While the downloads are being held or let go, one after the other: the service is not stopped in between. */ private volatile boolean holding;
    /** A reason to hold the downloads (`on`) or its end: held ones resumed when no reason is left. */
    synchronized void hold(String reason, boolean on) {
        if (on) holds.add(reason); else holds.remove(reason);
        holding = true;
        try { for (Task x : snapshot()) {
            // (Each held one looked at again: started once nothing holds it — the battery passing frees those not Wi-Fi only even
            // on mobile data; before, they waited for every hold to pass.)
            if (x.heldBy != null) { String h = holdFor(x); if (h != null) x.heldBy = h; else try { letGo(x.id, false); } catch (Exception e) { Log.w(TAG, "resume held", e); } }
            else if (on && !x.paused && !x.anyway && isMoving(x) && heldBy(x, reason)) { pause(x.id); x.heldBy = reason; }
        } } finally { holding = false; }
        if (holds.isEmpty()) for (Task x : snapshot()) x.anyway = false;
        tell(true);
    }
    /** (After a restart: downloads held before come back marked; once the holds are known again — just before, in
     *  configure — those nothing holds now are let go, as hold() lets them go when a hold passes.) */
    private synchronized void recheckHeld() { for (Task x : snapshot()) if (x.heldBy != null && holdFor(x) == null) { try { letGo(x.id, false); } catch (Exception e) { Log.w(TAG, "resume held", e); } } }
    /** Whether `reason` holds this task: a metered network holds those marked Wi-Fi only when the switch is off. */
    private boolean heldBy(Task x, String reason) { return KtDlRules.holds(reason, wifiOnly, x.meta != null && x.meta.optBoolean("wifiOnly")); }
    /** The hold that keeps this task from starting now, or null. */
    private String holdFor(Task x) { java.util.List<String> hs; synchronized (holds) { hs = new ArrayList<>(holds); } return KtDlRules.holdOf(hs, wifiOnly, x.meta != null && x.meta.optBoolean("wifiOnly"), x.anyway); }
    /** Whether the network needs watching: the Wi-Fi only switch, or any download marked so. */
    private boolean needNet() { if (wifiOnly) return true; for (Task x : snapshot()) if (x.meta != null && x.meta.optBoolean("wifiOnly") && !"done".equals(x.state) && !"seeding".equals(x.state)) return true; return false; }
    String heldReason() { synchronized (holds) { return holds.isEmpty() ? null : holds.iterator().next(); } }
    private android.net.ConnectivityManager.NetworkCallback netCb; private android.content.BroadcastReceiver batteryRx; private boolean wifiOnly, batteryGuard;
    /** Wi-Fi only: downloads held on a metered network (mobile data, a hotspot), resumed on Wi-Fi. */
    private void watchNetwork(boolean on) {
        android.net.ConnectivityManager cm = (android.net.ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE); if (cm == null) return;
        if (netCb != null) { try { cm.unregisterNetworkCallback(netCb); } catch (Exception ignored) {} netCb = null; }
        if (!on) { hold("metered", false); return; }
        netCb = new android.net.ConnectivityManager.NetworkCallback() {
            @Override public void onCapabilitiesChanged(android.net.Network n, android.net.NetworkCapabilities c) { hold("metered", !c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED)); }
            @Override public void onLost(android.net.Network n) { /* (nothing to download over; the downloads wait by themselves: patient()) */ }
        };
        try { cm.registerDefaultNetworkCallback(netCb); } catch (Exception e) { Log.w(TAG, "network callback", e); }
        try { hold("metered", cm.isActiveNetworkMetered()); } catch (Exception ignored) {}
    }
    /** A low battery (15 % or less, not charging): downloads held until it charges or passes 20 %. */
    private void watchBattery(boolean on) {
        if (batteryRx != null) { try { ctx.unregisterReceiver(batteryRx); } catch (Exception ignored) {} batteryRx = null; }
        if (!on) { hold("battery", false); return; }
        batteryRx = new android.content.BroadcastReceiver() { @Override public void onReceive(Context c, android.content.Intent i) {
            int lvl = i.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1), scale = i.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100), plug = i.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, 0);
            if (lvl < 0) return; int pct = lvl * 100 / Math.max(1, scale); boolean held = holds.contains("battery");
            if (plug != 0 || pct >= 20) { if (held) hold("battery", false); } else if (pct <= 15 && !held) hold("battery", true);
        } };
        // (The level now — the sticky broadcast — read at once, so the holds are known before held downloads are looked at.)
        try { android.content.Intent now = ctx.registerReceiver(batteryRx, new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED)); if (now != null) batteryRx.onReceive(ctx, now); } catch (Exception e) { Log.w(TAG, "battery", e); }
    }
    void remove(String id, boolean deleteFiles) {
        Task x; synchronized (this) { x = tasks.remove(id); } if (x == null) return;
        if (rsTor.holds(x)) rsTor.remove(x, deleteFiles);   // (stage M3)
        boolean loaded = x.th != null && x.th.isValid() && session != null;
        // (A finished torrent not loaded after a restart: its files found from the copy kept, and deleted here.)
        TorrentInfo kept = deleteFiles && !loaded && "torrent".equals(x.kind) ? infoOf(x) : null;
        if (loaded) { infoOf(x); TorrentHandle h = x.th; x.th = null; if (deleteFiles) session.remove(h, SessionHandle.DELETE_FILES); else session.remove(h); }
        if (kept != null) { java.util.Set<File> dirs = new java.util.HashSet<>(); for (int i = 0; i < kept.numFiles(); i++) { String rel = pathOf(x, kept.files(), i); if (!KtDlRules.deleteOnRemove(!rel.equals(kept.files().filePath(i)), x.priorities, i)) continue; File f = new File(x.dir, rel); f.delete(); new File(f.getPath() + ".part").delete(); File d = f.getParentFile(); while (d != null && !d.getAbsolutePath().equals(new File(x.dir).getAbsolutePath())) { dirs.add(d); d = d.getParentFile(); } } List<File> ds = new ArrayList<>(dirs); ds.sort((a, b) -> b.getAbsolutePath().length() - a.getAbsolutePath().length()); for (File d : ds) { String[] k = d.list(); if (k != null && k.length == 0) d.delete(); } }
        if (x.infoHash != null) byHash.remove(x.infoHash, x);
        if (stream != null) stream.forget(x.id, x.infoHash);
        if (x.cancel != null) x.cancel.set(true);
        if ("video".equals(x.kind)) { KtVideo.cancel(x.id); KtVideo.forget(x.id); gate.ended(x.id); bg.execute(this::pumpVideo); if (deleteFiles && x.httpOut != null) KtVideoFiles.delete(new File(x.dir), ownFiles(x)); }
        if (deleteFiles && x.httpOut != null && !"video".equals(x.kind)) { x.httpOut.delete(); new File(x.httpOut.getPath() + ".part").delete(); }
        new File(stateDir, id + ".http").delete(); new File(stateDir, id + ".fastresume").delete(); new File(stateDir, id + ".torrent").delete();
        // (D4: a file download still stopping writes its record — and, removed before its first byte, makes its .part — after
        // the deletes above: once its run has ended, they are deleted again, so nothing is left behind.)
        final Thread run = x.httpThread; final File out0 = x.httpOut;
        if ("http".equals(x.kind) && run != null && run.isAlive()) bg.execute(() -> { try { run.join(15000); } catch (InterruptedException ignored) {} new File(stateDir, id + ".http").delete(); if (deleteFiles && out0 != null) { new File(out0.getPath() + ".part").delete(); if (!"done".equals(x.state)) out0.delete(); } });
        persist(); tell(true); KtService.maybeStop(ctx, this);
        if ("http".equals(x.kind)) bg.execute(() -> { try { if (x.httpThread != null) x.httpThread.join(3000); } catch (InterruptedException ignored) {} pumpQueue(); });
    }
    /** A task's file, relative to its download folder (a video saved in its list's folder: with it). */
    private static String relOut(Task x) { return x.httpOut != null ? KtVideoFiles.rel(new File(x.dir), x.httpOut.getAbsolutePath()) : x.name; }
    /** What a video left on the storage — itself, its pieces, subtitles, cover, the parts it was split into, a whole list's
     *  files —, never another download's that is named alike. */
    private List<String> ownFiles(Task x) {
        File dir = new File(x.dir); List<String> mains = KtVideo.strings(x.meta, "made"), others = new ArrayList<>(); String own = relOut(x); if (!mains.contains(own)) mains.add(own);
        // (One that failed has no file to lose.)
        for (Task t : snapshot()) { if (t == x || t.dir == null || t.httpOut == null || "failed".equals(t.state)) continue;
            List<String> fs = KtVideo.strings(t.meta, "made"); fs.addAll(KtVideo.strings(t.meta, "parts")); fs.add(relOut(t)); for (String f : fs) { String r = KtVideoFiles.inside(dir, new File(t.dir, f).getAbsolutePath()); if (r != null) others.add(r); } }
        return KtVideoFiles.plan(mains, "done".equals(x.state), KtVideo.strings(x.meta, "parts"), others, d -> KtVideoFiles.names(dir, d));
    }
    static File archive(Context c) { return new File(c.getFilesDir(), "video-archive.txt"); }
    /** Subtitles for a finished video, chosen now: `langs`, asked for with `args` (the page's list, vetted when it is run). */
    boolean videoSubs(String id, List<String> langs, JSONArray args) {
        Task x = task(id); if (x == null || !"video".equals(x.kind) || !"done".equals(x.state) || x.meta == null || x.meta.optBoolean("subsTrying")) return false;
        List<String> ok = new ArrayList<>(); for (String l : langs) if (l.matches("[A-Za-z0-9_-]{1,40}") && ok.size() < 12) ok.add(l); if (ok.isEmpty()) return false;
        try { x.meta.put("subsMissed", new JSONArray(ok)); if (args != null) x.meta.put("subsArgs", args); else x.meta.remove("subsArgs"); } catch (Exception e) { return false; }
        subsAgain(x); return true;
    }
    /** The subtitles a site refused a finished video, asked for again; `meta.subsTrying` while it runs. */
    private void subsAgain(Task x) {
        synchronized (this) { if (x.httpOut == null || x.meta.optBoolean("subsTrying")) return; try { x.meta.put("subsTrying", true); } catch (Exception ignored) {} }
        tell(true);
        bg.execute(() -> {
            List<String> left = KtVideo.strings(x.meta, "subsMissed");
            try { left = KtVideo.subsAgain(ctx, x.id, x.source.getString("url"), new File(x.dir), x.meta, relOut(x)); } catch (Throwable e) { Log.w(TAG, "subtitles", e); }
            try { x.meta.remove("subsTrying"); if (left.isEmpty()) x.meta.remove("subsMissed"); else x.meta.put("subsMissed", new JSONArray(left)); } catch (Exception ignored) {}
            if (task(x.id) == x) { scan(x); persist(); tell(true); }
        });
    }
    void setFiles(String id, int[] prios) {
        Task x = task(id); if (x == null) return; x.priorities = prios; applyPriorities(x);
        if (rsTor.holds(x)) rsTor.setFiles(x, prios);   // (stage M3)
        // (A finished torrent given more files to fetch: woken up again, unless it was paused by hand.)
        try { if (!x.paused && x.th != null && x.th.isValid()) { long[] prog = x.th.fileProgress(); TorrentInfo ti = infoOf(x); boolean more = false;
            if (ti != null) for (int i = 0; i < Math.min(prios.length, ti.numFiles()); i++) if (prios[i] > 0 && prog[i] < ti.files().fileSize(i)) { more = true; break; }
            if (more && ("done".equals(x.state) || "seeding".equals(x.state) || x.th.status().isFinished())) { x.doneAt = 0; x.th.setFlags(TorrentFlags.AUTO_MANAGED); x.th.resume(); x.state = "downloading"; KtService.ensure(ctx); } } } catch (Throwable ignored) {}
        persist(); tell(true);
    }
    void setSequential(String id, boolean on) { Task x = task(id); if (x == null || x.th == null) return; x.sequential = on; if (on) x.th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD); else x.th.unsetFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD); persist(); }
    void setLimits(long down, long up) { rsTor.setLimits(down, up); KrDownloader.GLOBAL.set(down); KtVideo.limitAll = Math.max(0, down); SessionManager s = session(); s.downloadRateLimit((int) Math.min(Integer.MAX_VALUE, down)); s.uploadRateLimit((int) Math.min(Integer.MAX_VALUE, up)); }
    /** A torrent's own settings on its handle: speed limits, its share of connections. */
    private void applyOwn(Task x) {
        try { TorrentHandle h = x.th; if (h == null || !h.isValid()) return; h.setDownloadLimit(x.limitDown > 0 ? x.limitDown : -1); h.setUploadLimit(x.limitUp > 0 ? x.limitUp : -1); h.swig().set_max_connections(connsPerTorrent > 0 ? connsPerTorrent : 16777215); } catch (Throwable e) { Log.w(TAG, "own", e); }
    }
    /* ---------- one torrent up close: its peers and trackers; checked again, announced again, its own limits ---------- */
    JSONObject torrentDetail(String id) throws Exception {
        Task x = task(id); JSONObject o = new JSONObject(); if (x == null || x.th == null || !x.th.isValid()) return o;
        JSONArray peers = new JSONArray(); int n = 0;
        for (org.libtorrent4j.PeerInfo p : x.th.peerInfo()) { if (n++ >= 200) break; JSONObject q = new JSONObject(); q.put("ip", p.ip()); q.put("client", p.client()); q.put("down", p.downSpeed()); q.put("up", p.upSpeed()); q.put("progress", p.progress()); q.put("total", p.totalDownload()); q.put("utp", String.valueOf(p.connectionType()).toLowerCase(java.util.Locale.ROOT).contains("utp")); peers.put(q); }
        JSONArray trs = new JSONArray();
        for (org.libtorrent4j.AnnounceEntry e : x.th.trackers()) {
            JSONObject q = new JSONObject(); q.put("url", e.url()); q.put("tier", e.tier()); String state = "waiting", msg = ""; int fails = 0;
            for (org.libtorrent4j.AnnounceEndpoint ep : e.endpoints()) { org.libtorrent4j.AnnounceInfohash ih = ep.infohashV1(); if (ih == null) continue; if (ih.updating()) state = "updating"; else if (ih.isWorking() && !"updating".equals(state)) state = "working"; else if (ih.fails() > 0 && "waiting".equals(state)) state = "failing"; if (!ih.message().isEmpty()) msg = ih.message(); fails = Math.max(fails, ih.fails()); }
            q.put("state", state); q.put("message", msg); q.put("fails", fails);
            // (Which way its name was found: the DoH chain — its own name and the resolver that answered — or the engine's own.)
            JSONObject kept = x.meta == null ? null : x.meta.optJSONObject("dohTrackers"); JSONArray kn = kept == null ? null : kept.optJSONArray(e.url());
            String[] og = kn != null ? new String[] { kn.optString(0), kn.optString(1) } : KrDoh.trackerOrigin.get(e.url()); if (og != null) { q.put("name", og[0]); q.put("dns", og[1]); } else if (KrDoh.on() && !e.url().toLowerCase(java.util.Locale.ROOT).startsWith("udp://")) q.put("dns", "engine");
            trs.put(q);
        }
        // (The UDP trackers left out because no resolver answered for them: listed, said so.)
        JSONArray dropped = x.meta == null ? null : x.meta.optJSONArray("dohDropped"); if (dropped != null) for (int i = 0; i < dropped.length(); i++) { JSONObject q = new JSONObject(); q.put("url", dropped.optString(i)); q.put("tier", 0); q.put("state", "waiting"); q.put("message", ""); q.put("fails", 0); q.put("dns", "dropped"); trs.put(q); }
        o.put("peers", peers); o.put("trackers", trs); o.put("limitDown", x.limitDown); o.put("limitUp", x.limitUp);
        try { TorrentStatus st = x.th.status(); o.put("seeds", st.numSeeds()); o.put("peersConnected", st.numPeers()); o.put("seedsInSwarm", st.listSeeds()); o.put("peersInSwarm", st.listPeers()); o.put("ratio", st.allTimeDownload() > 0 ? (double) st.allTimeUpload() / st.allTimeDownload() : 0); } catch (Throwable ignored) {}
        return o;
    }
    /* ---------- watching first: while a stream is read, the other torrents wait (a trickle each) ---------- */
    private volatile long streamAt = 0; private volatile String streamHash = null; private volatile boolean othersHeld = false;
    void streaming(TorrentHandle th) {
        streamAt = System.currentTimeMillis();
        try { String hsh = th.infoHash().toHex(); if (othersHeld && hsh.equals(streamHash)) return; streamHash = hsh; othersHeld = true;
            for (Task x : snapshot()) if (x.th != null && x.th.isValid() && !hsh.equals(x.infoHash)) x.th.setDownloadLimit(48 * 1024);
        } catch (Throwable e) { Log.w(TAG, "streaming", e); }
    }
    /** No stream read for a minute: the others back to their own limits. */
    private void releaseOthers() { if (!othersHeld || System.currentTimeMillis() - streamAt < 60000) return; othersHeld = false; streamHash = null; for (Task x : snapshot()) applyOwn(x); }
    void recheck(String id) { Task x = task(id); if (x != null && x.th != null && x.th.isValid()) { x.th.forceRecheck(); x.state = "checking"; tell(true); } }
    /** Trackers given by the reader added to a torrent (those it has already skipped), then announced. */
    int addTrackers(String id, java.util.List<String> urls) {
        Task x = task(id); if (x == null || x.th == null || !x.th.isValid()) return 0;
        java.util.List<org.libtorrent4j.AnnounceEntry> tr = x.th.trackers(); java.util.Set<String> have = new java.util.HashSet<>(); int tier = 0; for (org.libtorrent4j.AnnounceEntry e : tr) { have.add(e.url()); tier = Math.max(tier, e.tier() + 1); }
        int n = 0; for (String u : urls) { u = u == null ? "" : u.trim(); if (u.isEmpty() || !u.matches("^(udp|https?|wss?)://.*") || !have.add(u)) continue; org.libtorrent4j.AnnounceEntry e = new org.libtorrent4j.AnnounceEntry(u); e.tier((short) tier); x.th.addTracker(e); n++; }
        if (n > 0) { x.th.forceReannounce(); try { x.th.saveResumeData(TorrentHandle.SAVE_INFO_DICT); } catch (Throwable ignored) {} }
        return n;
    }
    void reannounce(String id) { Task x = task(id); if (x != null && x.th != null && x.th.isValid()) { x.th.forceReannounce(); try { x.th.swig().force_dht_announce(); } catch (Throwable ignored) {} } }
    void setTaskLimits(String id, int down, int up) { Task x = task(id); if (x == null) return; x.limitDown = Math.max(0, down); x.limitUp = Math.max(0, up); applyOwn(x); if (x.limiter != null) x.limiter.set(x.limitDown); persist(); tell(true); }
    /** Watching a file while it comes (Seanime's order): its first 8 MB now, the next 24 MB soon, its last 4 MB
     *  early too (where a video keeps its index, which players read first to seek), then the rest in order. */
    void prepareStream(String id, int fileIndex) {
        try {
            Task x = task(id); if (x == null || x.th == null || !x.th.isValid()) return; TorrentInfo ti = infoOf(x); if (ti == null) return;
            FileStorage fs = ti.files(); if (fileIndex < 0 || fileIndex >= fs.numFiles()) return; long size = fs.fileSize(fileIndex); if (size <= 0) return;
            int first = fs.mapFile(fileIndex, 0, 1).piece(), last = fs.mapFile(fileIndex, size - 1, 1).piece();
            // (Stage M3: a torrent on «director» — its first plan laid by kt-core's director; its own rules below otherwise, or when the director fails.)
            if (directed(x) && director.open(x.id + ":" + fileIndex, ti.pieceLength(), ti.numPieces(), fs.fileOffset(fileIndex), size, System.currentTimeMillis()) && director.read(x.id + ":" + fileIndex, 0, stream.wires(x.th), System.currentTimeMillis(), true)) { if (!x.sequential) { x.sequential = true; x.th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD); } return; }
            int now = fs.mapFile(fileIndex, Math.min(size - 1, 8L << 20), 1).piece(), soon = fs.mapFile(fileIndex, Math.min(size - 1, 32L << 20), 1).piece(), tail = fs.mapFile(fileIndex, Math.max(0, size - (4L << 20)), 1).piece();
            for (int k = first; k <= last; k++) { if (x.th.havePiece(k)) continue; if (k <= now) { x.th.piecePriority(k, Priority.TOP_PRIORITY); x.th.setPieceDeadline(k, (k - first) * 300); } else if (k <= soon || k >= tail) x.th.piecePriority(k, Priority.SIX); }
            if (!x.sequential) { x.sequential = true; x.th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD); }
        } catch (Throwable e) { Log.w(TAG, "prepare stream", e); }
    }
    /** Finding peers fast and keeping them busy (what Flud and qBittorrent change from libtorrent's cautious defaults):
     *  every tracker announced to at once, more connection attempts a second and a bigger boost for a new torrent,
     *  a shorter wait on peers that do not answer, deeper request queues, and more threads for the disk. */
    private void tune(SettingsPack sp) {
        sp.setBoolean(settings_pack.bool_types.announce_to_all_trackers.swigValue(), true);
        sp.setBoolean(settings_pack.bool_types.announce_to_all_tiers.swigValue(), true);
        sp.setInteger(settings_pack.int_types.connection_speed.swigValue(), 100);
        sp.setInteger(settings_pack.int_types.torrent_connect_boost.swigValue(), 100);
        sp.setInteger(settings_pack.int_types.peer_connect_timeout.swigValue(), 7);
        sp.setInteger(settings_pack.int_types.max_out_request_queue.swigValue(), 1500);
        sp.setInteger(settings_pack.int_types.max_allowed_in_request_queue.swigValue(), 2000);
        sp.setInteger(settings_pack.int_types.send_buffer_watermark.swigValue(), 3 * 1024 * 1024);
        sp.setInteger(settings_pack.int_types.send_buffer_watermark_factor.swigValue(), 150);
        sp.setInteger(settings_pack.int_types.aio_threads.swigValue(), 4);
        sp.setInteger(settings_pack.int_types.hashing_threads.swigValue(), Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2)));
        sp.setInteger(settings_pack.int_types.active_limit.swigValue(), 60);
        sp.setInteger(settings_pack.int_types.dht_upload_rate_limit.swigValue(), 50000);
        sp.setInteger(settings_pack.int_types.max_peerlist_size.swigValue(), 4000);
        sp.setBoolean(settings_pack.bool_types.smooth_connects.swigValue(), false);
        // (TCP before µTP when a peer has both — µTP backs off sooner, and phones see slower µTP than TCP — and
        // bigger socket buffers, so a fast peer is not held back by a small window.)
        sp.setInteger(settings_pack.int_types.mixed_mode_algorithm.swigValue(), settings_pack.bandwidth_mixed_algo_t.prefer_tcp.swigValue());
        sp.setInteger(settings_pack.int_types.recv_socket_buffer_size.swigValue(), 1 << 20);
        sp.setInteger(settings_pack.int_types.send_socket_buffer_size.swigValue(), 1 << 20);
        // (More requests kept with each peer — ten seconds' worth instead of three — so a fast or far peer is never
        // left waiting between them; pieces taken next to each other, so the disk writes in long runs; a peer that
        // went away tried again sooner; whole pieces asked of fast peers, so pieces finish instead of all being
        // half-filled at once.)
        sp.setInteger(settings_pack.int_types.request_queue_time.swigValue(), 10);
        sp.setBoolean(settings_pack.bool_types.piece_extent_affinity.swigValue(), true);
        sp.setInteger(settings_pack.int_types.min_reconnect_time.swigValue(), 10);
        sp.setInteger(settings_pack.int_types.whole_pieces_threshold.swigValue(), 30);
        sp.setInteger(settings_pack.int_types.max_failcount.swigValue(), 5);
        sp.setInteger(settings_pack.int_types.peer_timeout.swigValue(), 60);
        sp.setInteger(settings_pack.int_types.inactivity_timeout.swigValue(), 240);
        sp.setInteger(settings_pack.int_types.unchoke_slots_limit.swigValue(), 16);
        // (More peers at once, and more room for what they send before it is written: a fast connection kept
        // full instead of waiting on the disk or on a small peer list.)
        sp.setInteger(settings_pack.int_types.connections_limit.swigValue(), 500);
        sp.setInteger(settings_pack.int_types.max_queued_disk_bytes.swigValue(), 16 << 20);
        sp.setInteger(settings_pack.int_types.max_peer_recv_buffer_size.swigValue(), 4 << 20);
        sp.setInteger(settings_pack.int_types.send_not_sent_low_watermark.swigValue(), 512 << 10);
        // (The DHT found at once on a first start — several well-known nodes, not one —; uploads given to the
        // peers that give back the most (rate-based: libtorrent's 2 = rate_based_choker, and 1 = fastest_upload
        // when seeding), which is what keeps them sending; and peers behind one shared address all let in.)
        sp.setString(settings_pack.string_types.dht_bootstrap_nodes.swigValue(), "dht.libtorrent.org:25401,router.bittorrent.com:6881,dht.transmissionbt.com:6881,router.utorrent.com:6881");
        sp.setInteger(settings_pack.int_types.choking_algorithm.swigValue(), 2);
        sp.setInteger(settings_pack.int_types.seed_choking_algorithm.swigValue(), 1);
        sp.setBoolean(settings_pack.bool_types.allow_multiple_connections_per_ip.swigValue(), true);
    }
    /** The DHT's nodes kept for the next start. */
    void saveDht() {
        try { SessionManager s = session; if (s == null || !s.isRunning()) return;
            org.libtorrent4j.swig.session_params sp = s.swig().session_state(org.libtorrent4j.swig.session_handle.save_dht_state);
            byte[] b = Vectors.byte_vector2bytes(org.libtorrent4j.swig.session_params.write_session_params_buf(sp, org.libtorrent4j.swig.session_handle.save_dht_state));
            if (b.length > 0) { File tmp = new File(stateDir, "dht.dat.tmp"); try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(b); } tmp.renameTo(new File(stateDir, "dht.dat")); }
        } catch (Throwable e) { Log.w(TAG, "save dht", e); }
    }
    private void applyNet(SettingsPack sp) {
        sp.setBoolean(settings_pack.bool_types.enable_dht.swigValue(), dht);
        sp.setBoolean(settings_pack.bool_types.enable_lsd.swigValue(), lsd);
        sp.setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), upnp);
        sp.setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), natpmp);
        int pol = "forced".equals(enc) ? settings_pack.enc_policy.pe_forced.swigValue() : "disabled".equals(enc) ? settings_pack.enc_policy.pe_disabled.swigValue() : settings_pack.enc_policy.pe_enabled.swigValue();
        sp.setInteger(settings_pack.int_types.out_enc_policy.swigValue(), pol); sp.setInteger(settings_pack.int_types.in_enc_policy.swigValue(), pol);
        sp.setInteger(settings_pack.int_types.share_ratio_limit.swigValue(), seedRatio > 0 ? (int) Math.round(seedRatio * 100) : 1000000);
        sp.setInteger(settings_pack.int_types.seed_time_limit.swigValue(), seedMinutes > 0 ? seedMinutes * 60 : Integer.MAX_VALUE);
        // Senpwai's: the Connection proxy for torrents too (peers, trackers, names), a network interface to keep to
        // (a VPN's: tun0, wg0…), anonymous mode.
        java.net.Proxy px = torrentProxy ? proxyOf(proxy) : null;
        if (px != null && px.address() instanceof java.net.InetSocketAddress) {
            java.net.InetSocketAddress ad = (java.net.InetSocketAddress) px.address();
            sp.setInteger(settings_pack.int_types.proxy_type.swigValue(), px.type() == java.net.Proxy.Type.SOCKS ? settings_pack.proxy_type_t.socks5.swigValue() : settings_pack.proxy_type_t.http.swigValue());
            sp.setString(settings_pack.string_types.proxy_hostname.swigValue(), ad.getHostString()); sp.setInteger(settings_pack.int_types.proxy_port.swigValue(), ad.getPort());
            sp.setBoolean(settings_pack.bool_types.proxy_peer_connections.swigValue(), true); sp.setBoolean(settings_pack.bool_types.proxy_tracker_connections.swigValue(), true); sp.setBoolean(settings_pack.bool_types.proxy_hostnames.swigValue(), true);
        } else sp.setInteger(settings_pack.int_types.proxy_type.swigValue(), settings_pack.proxy_type_t.none.swigValue());
        sp.setString(settings_pack.string_types.outgoing_interfaces.swigValue(), bindIface);
        if (!bindIface.isEmpty()) sp.setString(settings_pack.string_types.listen_interfaces.swigValue(), bindIface + ":" + (listenPort > 0 ? listenPort : 6881));
        sp.setBoolean(settings_pack.bool_types.anonymous_mode.swigValue(), anonymous);
    }
    void configure(JSONObject o) {
        if (o.has("wifiOnly")) { boolean changed = o.optBoolean("wifiOnly") != wifiOnly; wifiOnly = o.optBoolean("wifiOnly"); if (KtDlRules.watchNet(netCb != null, needNet(), changed)) watchNetwork(needNet()); }
        if (o.has("batteryGuard") && o.optBoolean("batteryGuard") != batteryGuard) { batteryGuard = o.optBoolean("batteryGuard"); watchBattery(batteryGuard); }
        recheckHeld();
        if (o.has("seed")) seedAfterDone = o.optBoolean("seed");
        if (o.has("dht")) dht = o.optBoolean("dht", true); if (o.has("lsd")) lsd = o.optBoolean("lsd", true); if (o.has("upnp")) upnp = o.optBoolean("upnp", true); if (o.has("natpmp")) natpmp = o.optBoolean("natpmp", true);
        if (o.has("enc")) enc = o.optString("enc", "enabled"); if (o.has("seedRatio")) seedRatio = o.optDouble("seedRatio", 0); if (o.has("seedMinutes")) seedMinutes = o.optInt("seedMinutes", 0);
        if (o.has("listenPort")) listenPort = o.optInt("listenPort");
        if (o.has("maxActive")) { maxActive = Math.max(1, o.optInt("maxActive", 3)); pumpQueue(); }
        if (o.has("maxVideo")) { maxVideo = Math.max(1, Math.min(10, o.optInt("maxVideo", 2))); pumpVideo(); }
        if (o.has("videoLimit")) KtVideo.limit = Math.max(0, o.optLong("videoLimit", 0));   // (bytes a second for one video, from its next start)
        if (o.has("ytChannel")) { String ch = o.optString("ytChannel", "auto"); KtVideo.channel = ch.equals("stable") || ch.equals("nightly") ? ch : "auto"; }
        // (Those running when the app was ended go on by themselves, once, when the setting says so — after the holds are known.)
        if (o.has("continueAfterKill") && !continued) { continued = true; if (o.optBoolean("continueAfterKill")) for (Task t : snapshot()) if (t.paused && t.heldBy == null && t.meta != null && t.meta.optBoolean("interrupted")) try { letGo(t.id, false); } catch (Exception e) { Log.w(TAG, "continue", e); } }
        if (o.has("connBudget")) budget = Math.max(4, Math.min(128, o.optInt("connBudget", 24)));
        if (o.has("net")) { JSONObject n = o.optJSONObject("net"); if (n != null) { String u = n.optString("ua", "").trim(); ua = u.isEmpty() ? APP_UA : u; retries = Math.max(0, Math.min(30, n.optInt("retries", 5))); timeoutS = Math.max(5, Math.min(600, n.optInt("timeout", 60))); proxy = n.optString("proxy", "").trim(); conflict = n.optString("conflict", "rename"); } }
        if (o.optBoolean("forgetHosts", false)) { hostLimit.clear(); saveHosts(); }
        if (o.has("screenEngine")) try { boolean rs = "rust".equals(o.optString("screenEngine")); ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putString("screenEngine", rs ? "rust" : "classic").apply(); KtScreenRs.rust = rs; } catch (Throwable ignored) {}   // (stage M4: the screen translator's engine)
        if (o.has("dlEngine")) try { ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putString("dlEngine", "rust".equals(o.optString("dlEngine")) ? "rust" : "java").apply(); } catch (Throwable ignored) {}   // (stage M2: read when a download starts)
        if (o.has("torEngine")) try { String v = o.optString("torEngine"); ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putString("torEngine", "rust".equals(v) || "director".equals(v) ? v : "classic").apply(); } catch (Throwable ignored) {}   // (stage M3: read when a torrent is added)
        if (o.has("fileEngine")) try { String v = "rust".equals(o.optString("fileEngine")) ? "rust" : "classic"; ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putString("fileEngine", v).apply(); KtFileExec.choice = v; } catch (Throwable ignored) {}   // (stage M5: from the next job)
        if (o.has("simpleDisk")) try { ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).edit().putBoolean("simpleDisk", o.optBoolean("simpleDisk", true)).apply(); } catch (Throwable ignored) {}   // (from the next start)
        if (o.has("connsPerTorrent")) { connsPerTorrent = Math.max(0, o.optInt("connsPerTorrent", 150)); for (Task t : snapshot()) applyOwn(t); }
        if (o.has("connsTotal")) { int n = Math.max(20, o.optInt("connsTotal", 500)); try { SessionManager sm = session; if (sm != null && sm.isRunning()) { SettingsPack sp = new SettingsPack(); sp.connectionsLimit(n); sm.applySettings(sp); } } catch (Throwable ignored) {} }
        if (o.has("addTrackers")) addTrackers = o.optBoolean("addTrackers", true);
        if (o.has("dedupe")) dedupe = o.optBoolean("dedupe", false);
        if (o.has("trackers")) { JSONArray a = o.optJSONArray("trackers"); if (a != null && a.length() > 0) { java.util.List<String> l = new java.util.ArrayList<>(); for (int i = 0; i < a.length(); i++) { String u = a.optString(i, "").trim(); if (u.matches("(?i)^(udp|https?|wss?)://\\S+$")) l.add(u); } if (!l.isEmpty()) extraTrackers = l.toArray(new String[0]); } }
        if (o.has("torrentProxy")) torrentProxy = o.optBoolean("torrentProxy"); if (o.has("bindIface")) bindIface = o.optString("bindIface", "").trim(); if (o.has("anonymous")) anonymous = o.optBoolean("anonymous");
        if (session != null && session.isRunning()) {
            SettingsPack sp = new SettingsPack(); sp.activeDownloads(maxActive); sp.setInteger(settings_pack.int_types.active_seeds.swigValue(), seedAfterDone ? 5 : 0);
            if (o.has("listenPort")) sp.setString(settings_pack.string_types.listen_interfaces.swigValue(), listenPort > 0 ? "0.0.0.0:" + listenPort + ",[::]:" + listenPort : "0.0.0.0:6881,[::]:6881");
            applyNet(sp); session.applySettings(sp);
            if (o.has("seed")) for (Task x : snapshot()) if (x.th != null && x.th.isValid() && x.th.status().isFinished()) { if (seedAfterDone) x.th.resume(); else x.th.pause(); }
        }
        try { JSONObject cfg = new JSONObject(); cfg.put("ua", ua); cfg.put("torrentProxy", torrentProxy); cfg.put("bindIface", bindIface); cfg.put("anonymous", anonymous); cfg.put("retries", retries); cfg.put("timeout", timeoutS); cfg.put("proxy", proxy); cfg.put("conflict", conflict); cfg.put("seed", seedAfterDone); cfg.put("listenPort", listenPort); cfg.put("maxActive", maxActive); cfg.put("dht", dht); cfg.put("lsd", lsd); cfg.put("upnp", upnp); cfg.put("natpmp", natpmp); cfg.put("enc", enc); cfg.put("seedRatio", seedRatio); cfg.put("seedMinutes", seedMinutes); write(new File(stateDir, "config.json"), cfg.toString()); } catch (Exception ignored) {}
    }

    /** A magnet's (or .torrent's) metadata without keeping it: name, size, files. */
    JSONObject torrentInfo(JSONObject source) throws Exception {
        TorrentInfo ti;
        if (source.has("torrent")) ti = TorrentInfo.bdecode(android.util.Base64.decode(source.getString("torrent"), android.util.Base64.DEFAULT));
        else { byte[] data = session().fetchMagnet(source.getString("magnet"), 60, new File(ctx.getCacheDir(), "kt-meta")); if (data == null) throw new Exception("timeout"); ti = TorrentInfo.bdecode(data); }
        JSONObject out = new JSONObject(); out.put("name", ti.name()); out.put("infoHash", ti.infoHash().toHex()); out.put("total", ti.totalSize());
        JSONArray files = new JSONArray(); FileStorage fs = ti.files();
        for (int i = 0; i < fs.numFiles(); i++) { JSONObject f = new JSONObject(); f.put("index", i); f.put("path", fs.filePath(i)); f.put("size", fs.fileSize(i)); files.put(f); }
        out.put("files", files); return out;
    }

    /* ---------- HTTP ---------- */
    /** A video page through yt-dlp: progress from its lines; the file it names becomes the task's file. */
    private int busyVideo(Task but) { int n = 0; for (Task t : snapshot()) if (t != but && "video".equals(t.kind) && "downloading".equals(t.state)) n++; return n; }
    /** The waiting video jobs started while there is room, in the order they were added (a paused site's stay where they are). */
    private synchronized void pumpVideo() { for (Task t : snapshot()) { if (busyVideo(null) >= maxVideo) break; if ("video".equals(t.kind) && "queued".equals(t.state) && !t.paused) startVideo(t); } }
    private synchronized void startVideo(Task x) {
        // (No room: it waits its turn — its place shown in the list — and starts when one ends.)
        if (busyVideo(x) >= maxVideo) { x.state = "queued"; x.downSpeed = 0; persist(); tell(true); return; }
        // (Its site asked to slow down: until when is shown, and one alone is tried then; the rest once that gets through.)
        final String site = KtVideoNext.siteOf(x.source.optString("url")); long now = System.currentTimeMillis(), at = gate.ask(site, x.id, now);
        if (at >= 0) { boolean same = "queued".equals(x.state) && (x.http != null) == (at > 0); x.state = "queued"; x.downSpeed = 0; x.http = at > 0 ? wait("limited", at) : null; if (!same) { persist(); tell(true); } if (at > 0) wake(at); return; }
        x.state = "downloading"; x.error = null; x.http = null; final int run = ++x.videoRun; KtService.ensure(ctx); tell(true);
        bg.execute(() -> { synchronized (x.videoLock) {
            if (x.videoRun != run) return; if (x.paused || task(x.id) != x) { gate.ended(x.id); return; }
            final long started = System.currentTimeMillis();
            try {
                if (liveKept(x)) return;   // (a live stream taken up again would write over what it had)
                File out = videoRun(x, site);
                if (x.paused || x.videoRun != run) return;
                if (out != null) { x.httpOut = out; x.name = out.getName().replaceAll("\\.[^.]+$", ""); if (out.exists()) { x.total = out.length(); } }
                // (yt-dlp ended without an error but left nothing — no file, or an empty one —: a failure, not «done» at 0 B.)
                File made = out != null ? out : x.httpOut; if (made == null || (made.exists() && made.length() == 0)) throw new Exception("yt-dlp made no file");
                gate.through(site, x.id, System.currentTimeMillis()); KtVideo.putTried(x.meta, new KtVideoNext.Tried());
                x.done = x.total; x.downSpeed = 0; x.state = "done"; x.doneAt = System.currentTimeMillis(); KtVideo.live.remove(x.id); if (x.meta != null) { x.meta.remove("phase"); x.meta.remove("frag"); x.meta.remove("frags"); } scan(x);
                if (x.meta != null && !x.meta.optString("vkey").isEmpty()) try { KtVideoArchive.finished(archive(ctx), x.meta.getString("vkey"), x.name); } catch (Exception e) { Log.w(TAG, "archive: " + e); }
                // (Subtitles beside the video come after it, one by one: a site that refuses them no longer holds the video up.)
                List<String> later = KtVideo.strings(x.meta, "subsLater"); if (!later.isEmpty()) { x.meta.remove("subsLater"); x.meta.put("subsMissed", new JSONArray(later)); }
                persist(); tell(true); if (!later.isEmpty()) subsAgain(x); KtService.maybeStop(ctx, this);
            } catch (Exception e) {
                if (x.videoRun != run) return;   // (paused and started again meanwhile: that run tells how it goes)
                if (liveKept(x)) return;
                String step = e instanceof KtVideo.Halt ? ((KtVideo.Halt) e).step : "stop"; if (x.meta != null && x.meta.optBoolean("noRetry") && step.equals("pause")) step = "stop";
                x.downSpeed = 0; x.http = null;
                if (x.paused) x.state = "paused";
                else if (step.equals("disk")) { x.error = null; persist(); noRoom(x); }
                else if (step.equals("pause")) {
                    KtVideoNext.Tried t = KtVideo.tried(x.meta); t.limited++; KtVideo.putTried(x.meta, t);
                    long until = gate.limited(site, x.id, started, System.currentTimeMillis(), e.getMessage()); x.state = "queued"; x.http = wait("limited", until);
                    for (Task o : snapshot()) if (o != x && "video".equals(o.kind) && "queued".equals(o.state) && site.equals(KtVideoNext.siteOf(o.source.optString("url")))) o.http = wait("limited", until);
                    wake(until);
                } else { x.state = "failed"; x.error = errOf(e); }
                persist(); tell(true); KtService.maybeStop(ctx, this);
            } finally { if (!"downloading".equals(x.state)) gate.ended(x.id); pumpVideo(); }
        } });
    }
    /** What a stream on the air has come to, read from its files: yt-dlp says no size of one, and its picture and sound come side by side. */
    private void liveWatch(Task x) {
        final int run = x.videoRun; Thread t = new Thread(() -> { while (x.videoRun == run && "downloading".equals(x.state) && !"merge".equals(x.meta.optString("phase"))) {
            try { Thread.sleep(2000); } catch (InterruptedException e) { return; } if (x.httpOut == null || !"downloading".equals(x.state)) continue; File at = new File(x.dir, KtVideoFiles.folder(relOut(x))); KtVideoLive.Kept k = KtVideo.liveLeft(new File(x.dir), relOut(x), x.meta); if (k == null) continue;
            long sum = 0; for (String n : k.inputs) sum += new File(at, n).length(); x.downSpeed = Math.max(0, sum - x.done) / 2; x.done = sum; tell(false); } }, "kt-live"); t.setDaemon(true); t.start();
    }
    /** A live download that ended before its stream did — «Stop and keep», the connection gone, the app closed in the middle —: what
     *  arrived is made a video that plays (KtVideoLive). `meta.livePart`: stopped by hand, `meta.liveCut`: cut off. False: no such one. */
    private boolean liveKept(Task x) {
        if (x.httpOut == null || task(x.id) != x) return false; File dir = new File(x.dir); String own = relOut(x); KtVideoLive.Kept k = KtVideo.liveLeft(dir, own, x.meta); if (k == null) return false;
        boolean hand = x.paused && x.heldBy == null; x.paused = false; x.heldBy = null; x.http = null; x.error = null; x.downSpeed = 0; x.state = "downloading"; try { x.meta.put("phase", "merge"); } catch (Exception ignored) {} KtService.ensure(ctx); tell(true);
        File out = KtVideo.liveJoin(ctx, dir, own, k, x.meta.optBoolean("audioOnly")); for (String m : new String[] { "phase", "frag", "frags", "interrupted" }) x.meta.remove(m);
        if (out == null) { x.paused = true; x.state = "paused"; persist(); tell(true); return true; }
        x.httpOut = out; x.name = KtVideoFiles.stem(out.getName()); x.done = x.total = out.length(); x.state = "done"; x.doneAt = System.currentTimeMillis(); KtVideo.live.remove(x.id); for (String m : new String[] { "live", "parts", "made", "tried", "stepArgs" }) x.meta.remove(m); try { x.meta.put(hand ? "livePart" : "liveCut", true); } catch (Exception ignored) {}
        scan(x); persist(); tell(true); KtService.maybeStop(ctx, this); return true;
    }
    private static KrDownloader.Result wait(String why, long until) { KrDownloader.Result w = new KrDownloader.Result(); w.retryWhy = why; w.retryAt = until; return w; }
    private long wakeAt;
    /** The queue looked at again at `at` (a site's pause is over). */
    private void wake(long at) { synchronized (gate) { if (wakeAt > System.currentTimeMillis() && wakeAt <= at) return; wakeAt = at; } bg.execute(() -> { try { Thread.sleep(Math.max(0, at - System.currentTimeMillis()) + 500); } catch (InterruptedException e) { return; } pumpVideo(); }); }
    /** The storage is full: every download waits, and goes on by itself once there is room for the one that met it. */
    private void noRoom(Task x) {
        final File dir = new File(x.dir); final long need = Math.max(KtDlRules.ROOM, x.total - x.done + KtDlRules.ROOM / 4); hold("space", true); if (!"paused".equals(x.state)) { x.paused = true; x.heldBy = "space"; x.state = "paused"; }
        bg.execute(() -> { while (holds.contains("space") && "space".equals(x.heldBy)) { try { Thread.sleep(15_000); } catch (InterruptedException e) { return; } if (dir.getUsableSpace() > need) hold("space", false); } });
    }
    /** One video through yt-dlp; stopped by the phone losing its network, it goes on from where it was once there is one —
     *  and, the network here but the connection cut, after a while longer each time, as often as KtVideoNext says. */
    private File videoRun(Task x, String site) throws Exception {
        final boolean live = x.meta != null && !x.meta.optString("live").isEmpty(); if (live) liveWatch(x);
        for (;;) {
            final long from = x.done; if (!KtVideo.begin(x.id) || x.paused) throw new Exception("paused");
            try { return KtVideo.run(ctx, x.id, x.source.getString("url"), new File(x.dir), x.meta, (done, total, speed, file, detail) -> {
                if (done > 0 && speed > 0 && gate.through(site, x.id, System.currentTimeMillis())) { for (Task o : snapshot()) if (o != x && "queued".equals(o.state) && o.http != null) o.http = null; bg.execute(this::pumpVideo); }
                if (!live) { if (total > 0) { x.total = total; x.done = done; } x.downSpeed = speed; } JSONObject lv = KtVideo.live.get(x.id); if (lv != null && x.meta != null) { try { for (java.util.Iterator<String> it = lv.keys(); it.hasNext(); ) { String k = it.next(); x.meta.put(k, lv.get(k)); } } catch (Exception ignored) {} } if (file != null) { x.httpOut = new File(x.dir, KtVideoFiles.streamBase(file)); x.name = x.httpOut.getName().replaceAll("\\.[^.]+$", ""); } tell(false); });
            } catch (Exception e) {
                boolean here = online(), cut = e instanceof KtVideo.Halt && ((KtVideo.Halt) e).step.equals("wait");
                if (x.paused || task(x.id) != x || x.httpOut != null && KtVideo.liveLeft(new File(x.dir), relOut(x), x.meta) != null || here && (!cut || x.meta != null && x.meta.optBoolean("noRetry"))) throw e;
                KtVideoNext.Tried t = KtVideo.tried(x.meta); if (x.done > from + (1 << 20)) t.net = 0;   // (it got on since: counted anew)
                x.downSpeed = 0;
                if (here) { x.http = wait("net", System.currentTimeMillis() + KtVideoNext.netWaitMs(t.net++)); KrDownloader.Result w = x.http; while (System.currentTimeMillis() < w.retryAt && !x.paused && task(x.id) == x) { tell(false); Thread.sleep(300); } }
                else x.http = wait(KrDownloader.OFFLINE, 0);
                KtVideo.putTried(x.meta, t);
                while (!online()) { if (x.paused || task(x.id) != x) { x.http = null; throw e; } x.http = wait(KrDownloader.OFFLINE, System.currentTimeMillis() + KrDownloader.OFFLINE_SHOWN_MS); tell(false); Thread.sleep(500); }
                x.http = null; Thread.sleep(1500);   // (the new network's names answer a moment after it is there)
                if (x.paused || task(x.id) != x) throw e;
            }
        }
    }
    private synchronized void startHttp(Task x) {   // (one at a time: the queue, a hold passing and a restart may start the same download together)
        // (Its last run still stopping — paused and resumed at once —: started again when that run ends; before, the resume
        // was lost and it stayed «paused» though not paused.)
        if (x.httpThread != null && x.httpThread.isAlive()) { if (Thread.currentThread() != x.httpThread && x.cancel != null && x.cancel.get()) { x.restart = true; x.state = "queued"; } return; }
        x.restart = false; x.cancel = new AtomicBoolean(false); x.state = "downloading"; x.error = null;
        final String url = x.source.optString("url"); JSONObject headers0 = x.source.optJSONObject("headers");
        // (A cookie jar named for this download: its cookies for the host as the Cookie header, unless one was given.)
        if (x.meta != null && !x.meta.optString("cookieJar", "").isEmpty()) { try { String ck = KtCookies.headerFor(ctx, x.meta.optString("cookieJar"), new URL(url).getHost()); if (!ck.isEmpty()) { JSONObject h2 = new JSONObject(); if (headers0 != null) { Iterator<String> it = headers0.keys(); while (it.hasNext()) { String k = it.next(); h2.put(k, headers0.get(k)); } } if (!h2.has("Cookie") && !h2.has("cookie")) h2.put("Cookie", ck); headers0 = h2; } } catch (Exception ignored) {} }
        final JSONObject headers = headers0 == null ? null : new Own(url, headers0);
        x.httpThread = new Thread(() -> { try {
            try {
                File dir = new File(x.dir); dir.mkdirs();
                if (!writable(dir)) throw new IOException("EPERM");
                String safe = cleanName(x.name); if (safe.isEmpty()) safe = "download";
                File state = new File(stateDir, x.id + ".http");
                File part = new File(dir, safe + ".part");
                // A name another download into this folder holds (under way, waiting, paused — begun or not), or a file
                // of that name there already, and this download not begun: another name, or as the settings say.
                String pick; synchronized (this) { pick = KtDlRules.pickName(dir, safe, state.exists() || x.done > 0, conflict, reservedFor(x)); if (pick != null && !pick.equals(safe)) x.name = pick; }
                if (pick == null || !pick.equals(safe)) {
                    if (pick == null) { x.httpOut = new File(dir, safe); x.done = x.total = x.httpOut.length(); x.state = "done"; x.doneAt = System.currentTimeMillis(); x.error = null; x.downSpeed = 0; if (x.meta == null) x.meta = new JSONObject(); x.meta.put("skipped", true); persist(); tell(true); KtService.maybeStop(ctx, KtEngine.this); return; }
                    safe = pick; part = new File(dir, safe + ".part");
                }
                x.httpOut = new File(dir, safe);
                // (A stream's playlist — HLS — is a list of pieces, not the video: fetched piece by piece and joined here.)
                if (KtHls.looksLike(url) || (x.meta != null && x.meta.optBoolean("hls"))) { runHls(x, url, headers, dir, safe); return; }
                final KrDownloader.Result info = new KrDownloader.Result(); x.segs = info.segs; x.http = info;
                final String host = hostOf(url); Integer lim = hostLimit.get(host);
                final KrDownloader.Opts opt = new KrDownloader.Opts(); opt.retries = x.meta != null && x.meta.optBoolean("noRetry") ? 0 : retries; opt.state = state; opt.expectName = safe;
                if (x.limiter == null) x.limiter = new KrDownloader.Limiter(x.limitDown); else x.limiter.set(x.limitDown); opt.limiter = x.limiter;
                // (A MEGA file: its key given to the downloader, which writes it decrypted.)
                if (x.meta != null && !x.meta.optString("megaKey", "").isEmpty()) try { opt.megaKey = android.util.Base64.decode(x.meta.optString("megaKey"), android.util.Base64.URL_SAFE | android.util.Base64.NO_PADDING | android.util.Base64.NO_WRAP); } catch (Throwable ignored) {}
                // (The server's own name for the file — Content-Disposition, or the right extension for its type — taken
                // as soon as the server answers, not at the end: an APK no longer shows as «.bin» while it comes.)
                final File dirF = dir;
                opt.named = (n, mime) -> {
                    if (!x.autoName) return null; String nn = n == null ? null : cleanName(n);
                    if (nn == null || nn.isEmpty()) nn = KrDownloader.withTypeExt(x.name, mime); if (nn == null || nn.equals(x.name)) { x.autoName = false; return null; }
                    synchronized (KtEngine.this) { java.util.Set<String> rs = reservedFor(x); if ((new File(dirF, nn).exists() && !"overwrite".equals(conflict)) || rs.contains(nn.toLowerCase(java.util.Locale.ROOT))) nn = KtDlRules.freeName(dirF, nn, rs); x.name = nn; } x.httpOut = new File(dirF, nn); x.autoName = false; persist(); tell(true); return new File(dirF, nn + ".part");
                };
                opt.cookies = (u, set) -> { try { android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance(); for (String c : set) cm.setCookie(u.toString(), c); } catch (Throwable ignored) {} };
                // (What the host is known to take, and what the budget over every download leaves: the smaller.)
                int inUse = 0; for (Task t : snapshot()) if (t != x && "http".equals(t.kind) && "downloading".equals(t.state)) inUse += Math.max(1, t.connections);
                final int conns = KtDlRules.share(x.wantConnections, lim, budget, inUse);
                final Runnable tick = () -> { x.total = Math.max(0, info.total); /* (-1 while the size is unknown: 0, «unknown», on the page) */ x.done = x.got.get(); x.connections = info.connections; long now = System.currentTimeMillis(); if (now - x.lastT >= 700) { long g = x.got.get(); x.downSpeed = x.lastT == 0 ? 0 : (long) ((g - x.lastGot) / ((now - x.lastT) / 1000.0)); x.lastT = now; x.lastGot = g; tell(false); } };
                KrDownloader.Result r;
                final File part0 = part;
                // (Stage M2: the engine for this run — the Rust core's decisions when chosen in Settings → Advanced and
                // the core is here, else Java's; see dlFetch.)
                final boolean[] rustEng = { useRustEngine(x) };
                try { r = dlFetch(x, rustEng, new URL(url), part0, conns, patient(x, info, tick, u -> open(u, headers, false)), x.cancel, x.got, info, tick, opt); }
                catch (KrDownloader.Status st403) {
                    // (403 and nothing fetched yet: asked once more the way a browser following a link would — the site's
                    // own origin as the referer, the fetch hints a navigation carries, a plain range — before giving up.)
                    if (st403.code != 403 || x.got.get() > 0 || x.cancel.get()) throw st403;
                    JSONObject h2 = new Own(url, headers);
                    URL u0 = new URL(url); String origin = u0.getProtocol() + "://" + u0.getHost() + (u0.getPort() > 0 ? ":" + u0.getPort() : "") + "/";
                    if (!h2.has("Referer") && !h2.has("referer")) h2.put("Referer", origin);
                    h2.put("Sec-Fetch-Site", "same-origin"); h2.put("Sec-Fetch-Mode", "navigate"); h2.put("Sec-Fetch-Dest", "document"); h2.put("Sec-Fetch-User", "?1"); h2.put("Accept", "*/*"); h2.put("Accept-Language", "en-US,en;q=0.9");
                    final JSONObject hh = h2; r = dlFetch(x, rustEng, new URL(url), part0, conns, patient(x, info, tick, u -> open(u, hh, false)), x.cancel, x.got, info, tick, opt);
                }
                catch (IOException e) {
                    // (With DNS over HTTPS on, a connection that failed on the way — not an answer the server gave —
                    // tried once more by the network's own DNS.)
                    if (!KrDoh.on() || e instanceof KrDownloader.Status || e instanceof KrDownloader.WebPage || e instanceof KrDownloaderRs.RustError || x.cancel.get()) throw e;
                    try { r = dlFetch(x, rustEng, new URL(url), part0, conns, patient(x, info, tick, u -> open(u, headers, true)), x.cancel, x.got, info, tick, opt); }
                    catch (IOException e2) {
                        // (Neither way reached it: the site forced through the resolver with the TLS hello split — a
                        // filter reading names — and tried a last time.)
                        if (e2 instanceof KrDownloader.Status || e2 instanceof KrDownloader.WebPage || e2 instanceof KrDownloaderRs.RustError || x.cancel.get() || KrDoh.isForced(new URL(url).getHost())) throw e2;
                        KrDoh.force(new URL(url).getHost());
                        r = dlFetch(x, rustEng, new URL(url), part0, conns, patient(x, info, tick, u -> open(u, headers, false)), x.cancel, x.got, info, tick, opt);
                    }
                }
                if (r.out != null) part = r.out;
                // (The name the server gives — Content-Disposition — when the user gave none and the link's was a code.)
                if (x.autoName && r.fileName != null) { String n = cleanName(r.fileName); if (!n.isEmpty() && !n.equals(safe)) { File want = new File(dir, n); synchronized (KtEngine.this) { java.util.Set<String> rs = reservedFor(x); if ((want.exists() && !"overwrite".equals(conflict)) || rs.contains(n.toLowerCase(java.util.Locale.ROOT))) n = KtDlRules.freeName(dir, n, rs); x.name = n; } x.httpOut = new File(dir, n); } x.autoName = false; }
                // (A server that refused connections: asked no more than it accepted next time; a host that took every connection
                // its limit allowed: the limit doubled, up to what is asked — see KtDlRules.nextHostLimit. A link that dropped is
                // not a refusal and changes nothing.)
                if (!host.isEmpty()) { Integer nl = KtDlRules.nextHostLimit(lim, x.wantConnections, r.refused, r.connections); if (nl != null && !nl.equals(lim)) { hostLimit.put(host, nl); saveHosts(); } }
                if (x.cancel.get()) { x.downSpeed = 0; x.done = x.got.get(); persist(); return; }
                if (r.total > 0 && part.length() != r.total) throw new IOException("incomplete");
                // (What came is a playlist after all — a link with no «.m3u8» in it: the stream fetched from it.)
                if (part.length() < (4 << 20) && "m3u8".equals(KrDownloader.sniffExt(part))) { part.delete(); state.delete(); x.got.set(0); x.done = 0; if (x.meta == null) x.meta = new JSONObject(); x.meta.put("hls", true); runHls(x, url, headers, dir, safe); return; }
                // (A page saved where a media file was expected — a sign-in, an error, a storage's «<Error>» — is not kept as the file.)
                if (KrDownloader.isPageNotMedia(part, x.name)) { part.delete(); throw new KrDownloader.WebPage(); }
                if (x.httpOut.exists()) x.httpOut.delete();
                if (!part.renameTo(x.httpOut)) throw new IOException("cannot keep the file");
                state.delete();
                // (What the file really is, from its first bytes — sites that send every file as «.bin» or with no type —:
                // its extension put right, so an APK is an APK, a video plays, a book opens.)
                try { String nm = KrDownloader.withSniffed(x.name, KrDownloader.sniffExt(x.httpOut)); if (nm != null) { File to = new File(dir, nm); java.util.Set<String> rs; synchronized (KtEngine.this) { rs = reservedFor(x); } if (to.exists() || rs.contains(nm.toLowerCase(java.util.Locale.ROOT))) to = new File(dir, KtDlRules.freeName(dir, nm, rs)); if (x.httpOut.renameTo(to)) { x.name = to.getName(); x.httpOut = to; } } } catch (Throwable ignored) {}
                // (The file hashed and, when its bytes are here already, made a link to them — when the setting says.)
                if (dedupe) { try { JSONObject dd = KtDedupe.onDone(ctx, x.httpOut); if (x.meta == null) x.meta = new JSONObject(); if (dd.has("sha256")) x.meta.put("sha256", dd.getString("sha256")); if (dd.optBoolean("linked")) x.meta.put("linked", true); } catch (Throwable e) { Log.w(TAG, "dedupe", e); } }
                x.done = x.total = x.httpOut.length(); x.state = "done"; x.doneAt = System.currentTimeMillis(); x.downSpeed = 0; scan(x);
            } catch (Throwable e) {
                // (The Rust engine failed after bytes had come: paused with the reason, and the next run is Java's — it
                // goes on from the same record.)
                if (e instanceof KrDownloaderRs.RustError && !x.cancel.get()) { Log.w(TAG, "rust engine, paused: " + e.getMessage()); x.paused = true; x.state = "paused"; x.error = String.valueOf(e.getMessage()); x.done = x.got.get(); try { if (x.meta == null) x.meta = new JSONObject(); x.meta.put("dlEngine", "java"); } catch (Exception ignored) {} }
                else if (!x.cancel.get()) { x.state = "failed"; x.error = e instanceof KrDownloader.WebPage ? "page" : e instanceof KrDownloader.Status ? "HTTP " + ((KrDownloader.Status) e).code : errOf(e); x.done = x.got.get(); } x.downSpeed = 0; }
            persist(); tell(true); pumpQueue(); KtService.maybeStop(ctx, KtEngine.this);
        } finally { afterRun(x); } }, "kt-http-" + x.id);
        x.httpThread.start();
        KtService.ensure(ctx);
    }
    /* ---------- stage M2: the download engine, Java's or the Rust core's (Settings → Advanced, phones) ---------- */

    /** Stage M4: HLS follows the download engine (Rust chosen and the core here: the playlists read by Rust). */
    private boolean useRustHls() { try { return "rust".equals(dlEngineChoice()) && KtCore.available(); } catch (Throwable e) { return false; } }
    /** The engine chosen in the settings («java» unless «rust» was chosen; kept in the «kt» preferences). */
    String dlEngineChoice() { try { return "rust".equals(ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).getString("dlEngine", "java")) ? "rust" : "java"; } catch (Throwable e) { return "java"; } }
    /** The engine this download's run uses: Rust when chosen and the core is here, unless the Rust engine already
     *  failed it once (then Java, from its record). */
    private boolean useRustEngine(Task x) {
        if (!"rust".equals(dlEngineChoice())) return false;
        if (x.meta != null && "java".equals(x.meta.optString("dlEngine", ""))) return false;
        try { return KtCore.available(); } catch (Throwable e) { return false; }
    }
    /** One fetch through the engine `rs[0]` names. A Rust failure before this run's first byte: counted, and the same
     *  download started again on Java at once (rs[0] then stays false for the tries after it); after bytes it is thrown
     *  on (the run pauses). */
    private KrDownloader.Result dlFetch(Task x, boolean[] rs, URL u, File out, int conns, KrDownloader.Opener op, AtomicBoolean cancel, AtomicLong got, KrDownloader.Result info, Runnable tick, KrDownloader.Opts opt) throws Exception {
        if (!rs[0]) return KrDownloader.fetch(u, out, conns, op, cancel, got, info, tick, opt);
        try { return KrDownloaderRs.fetch(u, out, conns, op, cancel, got, info, tick, opt); }
        catch (KrDownloaderRs.RustError e) {
            if (e.wrote > 0 || cancel.get()) throw e;
            KrDownloaderRs.FALLBACKS.incrementAndGet(); rs[0] = false; Log.w(TAG, "rust engine failed before the first byte, Java takes it: " + e.getMessage());
            try { if (x.meta == null) x.meta = new JSONObject(); x.meta.put("dlEngine", "java"); } catch (Exception ignored) {}
            return KrDownloader.fetch(u, info.out != null ? info.out : out, conns, op, cancel, got, info, tick, opt);
        }
    }

    /* ---------- stage M3: the torrent engine per torrent — Classic, Director or Rust (Settings → Advanced, phones) ---------- */

    /** The engine chosen in the settings for new torrents («classic» unless «director» or «rust»; the «kt» preferences). */
    String torEngineChoice() { try { String v = ctx.getSharedPreferences("kt", Context.MODE_PRIVATE).getString("torEngine", "classic"); return "rust".equals(v) || "director".equals(v) ? v : "classic"; } catch (Throwable e) { return "classic"; } }
    /** The streaming director (kt-core's tordirector through libkt_android), for torrents on «director». */
    final KtTorDirector director = new KtTorDirector();
    /** Whether a torrent's stream is steered by the director (its engine «director», the core here). */
    boolean directed(Task x) { return x != null && x.meta != null && "director".equals(x.meta.optString("torEngine", "")) && KtCore.available(); }
    /** The Rust engine (librqbit, libkt_torrent.so), for torrents on «rust». */
    final KtTorrentRsEngine rsTor = new KtTorrentRsEngine(new KtTorrentRsEngine.Host() {
        @Override public File stateDir() { return stateDir; }
        @Override public boolean seedAfterDone() { return seedAfterDone; }
        @Override public double seedRatio() { return seedRatio; }
        @Override public int seedMinutes() { return seedMinutes; }
        @Override public boolean held() { synchronized (holds) { return !holds.isEmpty(); } }
        @Override public int listenPort() { return listenPort; }
        @Override public boolean dht() { return dht; }
        @Override public boolean upnp() { return upnp; }
        @Override public boolean addTrackers() { return addTrackers; }
        @Override public List<String> trackers() { return java.util.Arrays.asList(extraTrackers); }
        @Override public void toClassic(Task x, boolean start) { try { if (start) addTorrent(x); else if (x.infoHash != null) byHash.put(x.infoHash, x); } catch (Throwable e) { x.state = "failed"; x.error = errOf(e); } persist(); }
        @Override public void changed() { persist(); tell(true); KtService.maybeStop(ctx, KtEngine.this); }
        @Override public Map<String, Task> byId() { synchronized (KtEngine.this) { return new LinkedHashMap<>(tasks); } }
    });
    /** A torrent's engine decided when it is first added (kept in its meta as torEngine) and, when that is «rust», the
     *  torrent given to librqbit — true then (libtorrent is not touched). A torrent marked «rust» whose library is gone
     *  or that cannot be taken now goes to libtorrent (marked classic; its files there are checked). */
    private boolean torRust(Task x) {
        String eng = x.meta == null ? "" : x.meta.optString("torEngine", "");
        if (eng.isEmpty()) {
            // (Only a torrent added now is given a choice: one kept from before this stage — its info-hash known — stays classic.)
            eng = x.infoHash != null && !x.infoHash.isEmpty() ? "classic" : KtTorrentRsEngine.choose(torEngineChoice(), x.dir, torrentProxy && proxyOf(proxy) != null, bindIface, anonymous, enc, false);
            try { if (x.meta == null) x.meta = new JSONObject(); x.meta.put("torEngine", eng); } catch (Exception ignored) {}
        }
        if (!"rust".equals(eng)) return false;
        if (x.meta.optBoolean("rustFailed", false) || !KtTorrentRs.available()) { try { x.meta.put("torEngine", "classic"); } catch (Exception ignored) {} return false; }
        String name = x.name; boolean multi = false;
        try {
            if (x.source.has("torrent")) {
                x.torrentBytes = android.util.Base64.decode(x.source.getString("torrent"), android.util.Base64.DEFAULT); TorrentInfo ti = TorrentInfo.bdecode(x.torrentBytes);
                name = ti.name(); multi = ti.numFiles() > 1; if (x.name == null) x.name = name; x.total = ti.totalSize(); x.infoHash = ti.infoHash().toHex(); x.info = ti;
                try (FileOutputStream fo = new FileOutputStream(new File(stateDir, x.id + ".torrent"))) { fo.write(x.torrentBytes); }
            } else {
                x.magnet = x.source.getString("magnet"); AddTorrentParams mp = AddTorrentParams.parseMagnetUri(x.magnet);
                if (x.name == null) { String dn = mp.getName(); x.name = dn != null && !dn.isEmpty() ? dn : "magnet"; } x.infoHash = hashOf(mp); name = null;
            }
        } catch (Throwable e) { Log.w(TAG, "rust engine: not read", e); try { x.meta.put("torEngine", "classic"); } catch (Exception ignored) {} return false; }
        // (One engine per info-hash: one libtorrent already has is left to it.)
        if (x.infoHash == null || x.infoHash.isEmpty() || (byHash.containsKey(x.infoHash) && byHash.get(x.infoHash) != x)) { try { x.meta.put("torEngine", "classic"); } catch (Exception ignored) {} return false; }
        synchronized (this) { tasks.put(x.id, x); }
        if (!rsTor.add(x, name, multi)) { Log.w(TAG, "rust engine refused the torrent: libtorrent takes it"); return false; }
        byHash.put(x.infoHash, x);
        KtService.ensure(ctx);
        return true;
    }

    /** A run ended: started again when it was resumed while stopping (from another thread, once this one is gone). */
    private void afterRun(Task x) {
        if (!x.restart) return; x.restart = false;
        if (!KtDlRules.restartAfterStop(true, x.paused, task(x.id) == x ? x.state : "removed")) return;
        final Thread me = Thread.currentThread();
        bg.execute(() -> { try { me.join(5000); } catch (InterruptedException ignored) {} try { if (!x.paused && task(x.id) == x && "queued".equals(x.state)) { if (busyHttp() >= maxActive) { persist(); tell(true); } else { startHttp(x); persist(); tell(true); } } } catch (Throwable e) { Log.w(TAG, "restart", e); } });
    }
    /** The names (lower case) other unfinished file downloads into this one's folder hold — begun or not. */
    private synchronized java.util.Set<String> reservedFor(Task x) {
        java.util.Set<String> r = new java.util.HashSet<>(); String d = new File(x.dir).getAbsolutePath();
        for (Task t : tasks.values()) { if (t == x || !("http".equals(t.kind) || "video".equals(t.kind)) || "done".equals(t.state) || t.dir == null || !new File(t.dir).getAbsolutePath().equals(d)) continue;
            if (t.name != null) r.add(cleanName(t.name).toLowerCase(java.util.Locale.ROOT)); if (t.httpOut != null) r.add(t.httpOut.getName().toLowerCase(java.util.Locale.ROOT)); }
        return r;
    }
    /** Whether the phone has a network now (true when it cannot be told). */
    private boolean online() {
        try { android.net.ConnectivityManager cm = (android.net.ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE); if (cm == null) return true;
            android.net.Network n = cm.getActiveNetwork(); if (n == null) return false; android.net.NetworkCapabilities c = cm.getNetworkCapabilities(n); return c == null || c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET); } catch (Throwable e) { return true; }
    }
    private KrDownloader.Opener patient(Task x, KrDownloader.Result info, Runnable tick, KrDownloader.Opener op) { return KrDownloader.patient(op, this::online, x.cancel, info, tick); }
    /** The HLS way of a file download: pieces i/n and the phase on the task, the joined file kept as the task's file. */
    private void runHls(Task x, String url, JSONObject headers, File dir, String safe) {
        try {
            if (x.meta == null) x.meta = new JSONObject();
            int height = 0; try { String q = x.meta.optString("quality", ""); java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d{3,4})").matcher(q); if (m.find()) height = Integer.parseInt(m.group(1)); } catch (Exception ignored) {}
            File work = new File(stateDir, x.id + ".hls");
            final long[] lastT = { 0, 0 };
            final KrDownloader.Result wait = new KrDownloader.Result(); x.http = wait;   // (no network: said on the card and in the notification)
            KtHls.Result r = KtHls.run(ctx, url, new File(dir, safe), work, Math.max(1, Math.min(x.wantConnections, 8)), height, patient(x, wait, () -> { x.downSpeed = 0; tell(false); }, u -> open(u, headers, false)), x.cancel, (piece, pieces, bytes, phase) -> {
                x.got.set(bytes); x.done = bytes; if (pieces > 0) x.total = (long) (bytes * (double) pieces / Math.max(1, piece)); try { x.meta.put("frag", piece); x.meta.put("frags", pieces); x.meta.put("phase", phase); } catch (Exception ignored) {}
                long now = System.currentTimeMillis(); if (now - lastT[0] >= 700) { x.downSpeed = lastT[0] == 0 ? 0 : (long) ((bytes - lastT[1]) / ((now - lastT[0]) / 1000.0)); lastT[0] = now; lastT[1] = bytes; tell(false); }
            }, useRustHls());   // (stage M4: the playlists read by Rust when the download engine is Rust)
            if (x.cancel.get() || r.out == null) { x.downSpeed = 0; persist(); tell(true); pumpQueue(); KtService.maybeStop(ctx, KtEngine.this); return; }
            x.httpOut = r.out; x.name = r.out.getName(); x.done = x.total = r.out.length(); x.state = "done"; x.doneAt = System.currentTimeMillis(); x.downSpeed = 0; x.meta.remove("phase"); scan(x); KtHls.deleteTree(work);
        } catch (Throwable e) { if (!x.cancel.get()) { x.state = "failed"; x.error = e instanceof KrDownloader.Status ? "HTTP " + ((KrDownloader.Status) e).code : errOf(e); } x.downSpeed = 0; }
        persist(); tell(true); pumpQueue(); KtService.maybeStop(ctx, KtEngine.this);
    }
    /* ---------- the queue (Prism's): no more file downloads at once than set; the rest wait in their order ---------- */
    private int busyHttp() { int n = 0; for (Task t : snapshot()) if ("http".equals(t.kind) && "downloading".equals(t.state)) n++; return n; }
    /** The next waiting ones started, in the list's order, while there is room. */
    private void pumpQueue() { for (Task t : snapshot()) { if (busyHttp() >= maxActive) break; if ("http".equals(t.kind) && "queued".equals(t.state) && !t.paused) { String h = holdFor(t); if (h != null) { t.paused = true; t.heldBy = h; t.state = "paused"; tell(true); continue; } startHttp(t); } } }
    /** A download moved in the list: -1 up, +1 down, -2 to the top, +2 to the bottom (what waits starts in this order). */
    void move(String id, int how) {
        synchronized (this) {
            List<String> ids = new ArrayList<>(tasks.keySet()); int i = ids.indexOf(id); if (i < 0) return;
            ids.remove(i); int to = how == -2 ? 0 : how == 2 ? ids.size() : Math.max(0, Math.min(ids.size(), i + how)); ids.add(to, id);
            Map<String, Task> copy = new LinkedHashMap<>(tasks); tasks.clear(); for (String k : ids) tasks.put(k, copy.get(k));
        }
        persist(); tell(true);
    }
    private static String hostOf(String url) { try { return new URL(url).getHost().toLowerCase(java.util.Locale.ROOT); } catch (Exception e) { return ""; } }
    /** «name (2).ext»: the first name not taken in `dir`. */
    static String freeName(File dir, String name) { return KtDlRules.freeName(dir, name, null); }
    private void saveHosts() { try { JSONObject h = new JSONObject(); for (Map.Entry<String, Integer> e : hostLimit.entrySet()) h.put(e.getKey(), e.getValue()); write(new File(stateDir, "hosts.json"), h.toString()); } catch (Exception ignored) {} }
    JSONObject hosts() { JSONObject h = new JSONObject(); try { for (Map.Entry<String, Integer> e : hostLimit.entrySet()) h.put(e.getKey(), e.getValue()); } catch (Exception ignored) {} return h; }
    /** A new address for a download whose link ran out (a signed or expiring link): the same file, gone on from where it stopped. */
    void setUrl(String id, String url) throws Exception { setUrl(id, url, null); }
    void setUrl(String id, String url, JSONObject headers) throws Exception {
        Task x = task(id); if (x == null || !"http".equals(x.kind)) throw new IllegalArgumentException("not a file download");
        if (x.cancel != null) x.cancel.set(true); if (x.httpThread != null) x.httpThread.join(5000);
        x.source.put("url", url); if (headers != null && headers.length() > 0) x.source.put("headers", headers); x.paused = false; x.error = null; persist(); startHttp(x); tell(true);
    }
    /** The headers given with a download, and the site they were given for: what signs in there is not sent on to another
     *  one it redirects to (a storage's signed address is refused with them, and they are nobody else's business). */
    private static final class Own extends JSONObject {
        final URL site;
        Own(String url, JSONObject of) { URL u = null; try { u = new URL(url); } catch (java.net.MalformedURLException ignored) {} site = u; if (of != null) for (Iterator<String> it = of.keys(); it.hasNext(); ) { String k = it.next(); try { put(k, of.get(k)); } catch (org.json.JSONException ignored) {} } }
        static boolean sends(JSONObject h, String key, URL at) { return !(h instanceof Own) || ((Own) h).site == null || KtDlRules.sendsOn(((Own) h).site, at, key); }
    }
    private HttpURLConnection open(URL u, JSONObject headers, boolean plainDns) throws IOException {
        takeTurn(hostOf(u.toString()));
        java.net.Proxy px = proxyOf(proxy);
        // (The network's own DNS only when DoH is off, or the reader allowed it as a fall-back — 0.21 P9; else DoH again.)
        HttpURLConnection c = px != null ? (HttpURLConnection) u.openConnection(px) : plainDns && KrDoh.systemOk(u.getHost(), "a download tried once more by the system's DNS") ? (HttpURLConnection) u.openConnection() : KrDoh.open(u);
        // (The cookies the site set — here or in the app's browser, where a site's check is passed.)
        try { String ck = android.webkit.CookieManager.getInstance().getCookie(u.toString()); if (ck != null && !ck.isEmpty() && (headers == null || !Own.sends(headers, "Cookie", u) || (!headers.has("Cookie") && !headers.has("cookie")))) c.setRequestProperty("Cookie", ck); } catch (Throwable ignored) {}
        c.setConnectTimeout(Math.min(30000, timeoutS * 1000)); c.setReadTimeout(timeoutS * 1000); c.setInstanceFollowRedirects(false);
        c.setRequestProperty("User-Agent", ua);
        if (headers != null) { Iterator<String> it = headers.keys(); while (it.hasNext()) { String k = it.next(); if (Own.sends(headers, k, u)) c.setRequestProperty(k, headers.optString(k)); } }
        return c;
    }
    /** «http://host:port» or «socks5://host:port» (or «host:port», http) — or none. */
    static java.net.Proxy proxyOf(String p) {
        if (p == null || p.trim().isEmpty()) return null;
        try { String s = p.trim(); java.net.Proxy.Type t = s.toLowerCase(java.util.Locale.ROOT).startsWith("socks") ? java.net.Proxy.Type.SOCKS : java.net.Proxy.Type.HTTP;
            s = s.replaceFirst("^[a-zA-Z0-9]+://", ""); int c = s.lastIndexOf(':'); String h = c > 0 ? s.substring(0, c) : s; int port = c > 0 ? Integer.parseInt(s.substring(c + 1).replaceAll("/.*$", "")) : (t == java.net.Proxy.Type.SOCKS ? 1080 : 8080);
            return new java.net.Proxy(t, java.net.InetSocketAddress.createUnresolved(h, port)); } catch (Exception e) { return null; }
    }
    /** A file name the file system takes (KrDownloader.cleanName), and the name a link gives (KrDownloader.nameFromUrl). */
    static String cleanName(String n) { return KrDownloader.cleanName(n); }
    static String nameFromUrl(String url) { return KrDownloader.nameFromUrl(url); }

    /* ---------- what the page sees ---------- */
    boolean anyActive() { if (holding) return true; for (Task x : snapshot()) if (KtDlRules.keepsAlive(x.kind, x.state, x.paused, x.heldBy) || ("seeding".equals(x.state) && seedAfterDone)) return true; return false; }

    private void tell(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && now - lastTell < 700) return;
        lastTell = now;
        refreshTorrents();
        JSONArray arr = list();
        try { listener.changed(arr); } catch (Exception e) { Log.w(TAG, "listener", e); }
    }
    private void refreshTorrents() {
        for (Task x : snapshot()) {
            if (x.th == null || !x.th.isValid()) continue;
            try {
                TorrentStatus st = x.th.status();
                x.total = st.totalWanted() > 0 ? st.totalWanted() : st.total();
                // (libtorrent counts a piece only once it is whole and checked; with many peers each filling its own
                // piece, the count stood still at 0 B for long stretches. The blocks already in — 16 KiB each — of the
                // pieces under way are counted too, so the progress moves as the bytes come.)
                long partial = 0; java.util.Map<Integer, Float> part = new java.util.HashMap<>();
                boolean active = !x.paused && st.state() == TorrentStatus.State.DOWNLOADING;
                if (active) { try { for (org.libtorrent4j.PartialPieceInfo pp : x.th.getDownloadQueue()) { int got = pp.finished() + pp.writing(); partial += (long) got * 16384; if (pp.blocksInPiece() > 0) part.put(pp.pieceIndex(), got / (float) pp.blocksInPiece()); } } catch (Throwable ignored) {} }
                x.done = Math.min(x.total > 0 ? x.total : Long.MAX_VALUE, st.totalWantedDone() + partial);
                long nowMs = System.currentTimeMillis();
                if (nowMs - x.mapAt > (active ? 1500 : 15000)) { x.mapAt = nowMs; try { pieceMap(x, part); } catch (Throwable ignored) {} try { x.readyFile = readyFile(x); } catch (Throwable ignored) {} }
                // (No peer for a while on a torrent under way: its trackers asked again and the DHT asked — turned on for the session if it was off — so a torrent whose trackers are dead still finds its swarm.)
                if (active && st.numPeers() == 0 && !st.isFinished()) { if (x.noPeersSince == 0) x.noPeersSince = nowMs; else if (nowMs - x.noPeersSince > 45000 && nowMs - x.dhtNudgeAt > 90000) { x.dhtNudgeAt = nowMs; dhtFallback(x); } } else x.noPeersSince = 0; x.downSpeed = st.downloadPayloadRate(); x.upSpeed = st.uploadPayloadRate(); x.seeds = st.numSeeds(); x.peers = Math.max(0, st.numPeers() - x.seeds);   // (libtorrent's peers count the seeds too)
                if (x.name == null || x.name.isEmpty() || "magnet".equals(x.name)) { String n = st.name(); if (n != null && !n.isEmpty()) x.name = n; }
                if (x.paused) x.state = "paused";
                else if (st.errorCode() != null && st.errorCode().isError()) { x.state = "failed"; x.error = errOf(st.errorCode().getMessage()); }
                else switch (st.state()) {
                    case CHECKING_FILES: case CHECKING_RESUME_DATA: x.state = "checking"; break;
                    case DOWNLOADING_METADATA: x.state = "metadata"; break;
                    case FINISHED: case SEEDING: x.state = seedAfterDone ? "seeding" : "done"; if (x.doneAt == 0) x.doneAt = System.currentTimeMillis(); break;
                    default: x.state = "downloading";
                }
            } catch (Exception ignored) {}
        }
    }
    /** The largest video file wanted whose first 8 MB and last 2 MB are here: playable while the rest comes. */
    private int readyFile(Task x) {
        TorrentInfo ti = x.th.torrentFile(); if (ti == null) return -1; FileStorage fs = ti.files(); Priority[] pr = x.th.filePriorities();
        int best = -1; long bestSize = 0;
        for (int i = 0; i < fs.numFiles(); i++) { if (pr != null && i < pr.length && pr[i] == Priority.IGNORE) continue; String p = fs.filePath(i).toLowerCase(java.util.Locale.ROOT); if (!p.matches(".*\\.(mkv|mp4|m4v|webm|avi|mov|ts|wmv|flv|mpg|mpeg)$")) continue; if (fs.fileSize(i) > bestSize) { bestSize = fs.fileSize(i); best = i; } }
        if (best < 0) return -1;
        TorrentStatus ps = x.th.status(TorrentHandle.QUERY_PIECES); org.libtorrent4j.PieceIndexBitfield bf = ps.pieces(); if (bf.size() <= 0) return -1;
        long off = fs.fileOffset(best), size = fs.fileSize(best); int pl = ti.pieceLength(); if (pl <= 0) return -1;
        long head = Math.min(size, 8L << 20), tail = Math.min(size, 2L << 20);
        for (long b = off; b < off + head; b += pl) if (!bf.getBit((int) (b / pl))) return -1;
        for (long b = off + size - tail; b < off + size; b += pl) if (!bf.getBit((int) (b / pl))) return -1;
        if (!bf.getBit((int) ((off + size - 1) / pl))) return -1;
        return best;
    }
    /** Trackers asked again and the DHT asked; the DHT turned on for this session when the settings had it off (noted on the task). */
    private void dhtFallback(Task x) {
        try {
            if (!dht) { dht = true; SettingsPack sp = new SettingsPack(); sp.setBoolean(settings_pack.bool_types.enable_dht.swigValue(), true); session().applySettings(sp); }
            if (x.meta == null) x.meta = new JSONObject(); x.meta.put("dhtFallback", true);
            x.th.forceReannounce(); try { x.th.swig().force_dht_announce(); } catch (Throwable ignored) {}
        } catch (Throwable e) { Log.w(TAG, "dht fallback", e); }
    }
    /** The pieces in a hundred stretches, each a digit for how much of it is here (partly filled pieces counted by
     *  their blocks); the count of pieces here. */
    private void pieceMap(Task x, java.util.Map<Integer, Float> part) {
        TorrentStatus ps = x.th.status(TorrentHandle.QUERY_PIECES); org.libtorrent4j.PieceIndexBitfield bf = ps.pieces(); int n = bf.size(); if (n <= 0) return;
        int buckets = Math.min(100, n); float[] fill = new float[buckets]; int[] count = new int[buckets]; int have = 0;
        for (int i = 0; i < n; i++) { int b = (int) ((long) i * buckets / n); count[b]++; if (bf.getBit(i)) { fill[b] += 1; have++; } else { Float f = part.get(i); if (f != null) fill[b] += f; } }
        StringBuilder sb = new StringBuilder(buckets); for (int b = 0; b < buckets; b++) { float f = count[b] > 0 ? fill[b] / count[b] : 0; sb.append((char) ('0' + Math.min(9, (int) Math.ceil(f * 9 - 0.0001)))); }
        x.pieceMap = sb.toString(); x.numPieces = n; x.havePieces = have;
    }
    JSONObject json(Task x) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", x.id); o.put("kind", x.kind); o.put("name", x.name == null ? "" : x.name); o.put("source", x.source); o.put("dir", x.dir); o.put("state", x.state); if (x.heldBy != null) o.put("heldBy", x.heldBy);
            o.put("done", x.done); o.put("total", Math.max(0, x.total)); o.put("downSpeed", x.downSpeed); o.put("upSpeed", x.upSpeed);
            if (x.downSpeed > 0 && x.total > x.done) o.put("eta", (x.total - x.done) / x.downSpeed);
            // (D4: waiting to ask the server again — busy, no connection —: until when and why, for the card's countdown.)
            { KrDownloader.Result h = x.http; if (h != null && ("downloading".equals(x.state) || "queued".equals(x.state)) && h.retryAt > System.currentTimeMillis()) { o.put("retryAt", h.retryAt); o.put("retryWhy", h.retryWhy == null ? "" : h.retryWhy); } }
            if ("torrent".equals(x.kind)) { o.put("peers", x.peers); o.put("seeds", x.seeds); if (x.pieceMap != null) { o.put("pieceMap", x.pieceMap); o.put("numPieces", x.numPieces); o.put("havePieces", x.havePieces); } if (x.readyFile >= 0) o.put("readyFile", x.readyFile); if (x.infoHash != null) o.put("infoHash", x.infoHash); } else { o.put("connections", x.connections);
                if (x.segs != null && "downloading".equals(x.state)) { JSONArray sa = new JSONArray(); synchronized (x.segs) { for (KrDownloader.Seg sg : x.segs) { JSONObject so = new JSONObject(); so.put("start", sg.start); so.put("pos", sg.pos); so.put("end", sg.end); so.put("speed", (long) sg.speed); so.put("active", sg.active); so.put("worker", sg.worker); sa.put(so); } } o.put("segments", sa); } }
            o.put("files", files(x)); o.put("sequential", x.sequential); if (x.limitDown > 0) o.put("limitDown", x.limitDown); if (x.limitUp > 0) o.put("limitUp", x.limitUp); if (x.error != null) o.put("error", x.error);
            o.put("addedAt", x.addedAt); if (x.doneAt > 0) o.put("doneAt", x.doneAt); if (x.meta != null) o.put("meta", x.meta); o.put("engine", "native");
        } catch (Exception ignored) {}
        return o;
    }
    private JSONArray files(Task x) {
        JSONArray arr = new JSONArray();
        { JSONArray rf = rsTor.holds(x) ? rsTor.files(x) : null; if (rf != null) return rf; }   // (stage M3: the Rust engine's)
        try {
            if (x.th != null && x.th.isValid()) {
                TorrentInfo ti = infoOf(x);
                if (ti != null) {
                    FileStorage fs = ti.files(); long[] prog = x.th.fileProgress(); Priority[] pr = x.th.filePriorities();
                    for (int i = 0; i < fs.numFiles(); i++) { JSONObject f = new JSONObject(); f.put("index", i); f.put("path", pathOf(x, fs, i)); f.put("size", fs.fileSize(i)); f.put("done", prog != null && i < prog.length ? prog[i] : 0); int p = pr != null && i < pr.length ? pr[i].swig() : 4; f.put("priority", p == 0 ? 0 : p >= 7 ? 2 : 1); arr.put(f); }
                }
            } else if ("torrent".equals(x.kind) && infoOf(x) != null) {
                FileStorage fs = infoOf(x).files(); boolean done = "done".equals(x.state) || "seeding".equals(x.state);
                for (int i = 0; i < fs.numFiles(); i++) { int p = x.priorities == null || i >= x.priorities.length ? 1 : x.priorities[i]; JSONObject f = new JSONObject(); f.put("index", i); f.put("path", pathOf(x, fs, i)); f.put("size", fs.fileSize(i)); f.put("done", done && p > 0 ? fs.fileSize(i) : 0); f.put("priority", p == 0 ? 0 : p >= 2 ? 2 : 1); arr.put(f); }
            } else if ("http".equals(x.kind) || "video".equals(x.kind)) { JSONObject f = new JSONObject(); f.put("index", 0); f.put("path", relOut(x)); f.put("size", x.total); f.put("done", x.done); f.put("priority", 1); arr.put(f); }
        } catch (Exception ignored) {}
        return arr;
    }

    /** The file of a task on disk (a torrent's by index). */
    /** `id` renamed to `name` (a file name, extension included): the file on disk for an HTTP download or a torrent
     *  of one file, the folder for a torrent of many (libtorrent moves its files under the new name); the name kept. */
    String rename(String id, String name) throws Exception {
        Task x = task(id); if (x == null) throw new Exception("notFound");
        String nm = name.replaceAll("[\\/:*?\"<>|\u0000]", "_").trim(); if (nm.isEmpty() || nm.equals(".") || nm.equals("..")) throw new Exception("badName");
        if ("http".equals(x.kind) || "video".equals(x.kind)) {
            boolean done = "done".equals(x.state); File cur = x.httpOut != null ? x.httpOut : new File(x.dir, x.name);
            if (done && cur.exists()) { File to = new File(cur.getParentFile(), nm); if (to.exists() && !to.equals(cur)) throw new Exception("exists"); if (!cur.renameTo(to)) throw new Exception("cannotRename"); x.httpOut = to; }
            else if (!done) throw new Exception("notDone");
            x.name = nm;
        } else {
            TorrentInfo ti = infoOf(x); if (ti == null || x.th == null || !x.th.isValid()) { x.name = nm; persist(); tell(true); return nm; }
            FileStorage fs = ti.files();
            if (fs.numFiles() == 1) x.th.renameFile(0, nm);
            else { String old = fs.filePath(0).split("/")[0]; for (int i = 0; i < fs.numFiles(); i++) { String p = fs.filePath(i); if (p.startsWith(old + "/")) x.th.renameFile(i, nm + p.substring(old.length())); } }
            x.name = nm;
        }
        persist(); tell(true); return nm;
    }
    File fileOf(Task x, int index) {
        if ("http".equals(x.kind) || "video".equals(x.kind)) return x.httpOut != null ? x.httpOut : new File(x.dir, x.name);
        if (rsTor.holds(x)) { File rf = rsTor.fileOf(x, index); if (rf != null) return rf; }   // (stage M3)
        TorrentInfo ti = infoOf(x); if (ti == null) return null;
        if (index < 0 || index >= ti.numFiles()) index = mainFile(x, ti);
        { String rel = placeOf(x, index); if (rel != null && x.meta.optBoolean("placed")) return new File(x.th != null && x.th.isValid() ? x.th.savePath() : x.dir, rel); }
        return new File(ti.files().filePath(index, x.th != null && x.th.isValid() ? x.th.savePath() : x.dir));
    }
    /** The file «Open» means for a torrent: the largest of the files chosen and here (not the first in its list). */
    int mainFile(Task x, TorrentInfo ti) {
        FileStorage fs = ti.files(); long[] prog = null; try { if (x.th != null && x.th.isValid()) prog = x.th.fileProgress(); } catch (Throwable ignored) {}
        int best = 0; long size = -1;
        for (int i = 0; i < fs.numFiles(); i++) { boolean chosen = x.priorities == null || i >= x.priorities.length || x.priorities[i] > 0; boolean here = prog == null || (i < prog.length && prog[i] >= fs.fileSize(i)); if (chosen && here && fs.fileSize(i) > size) { size = fs.fileSize(i); best = i; } }
        return best;
    }
    /** A torrent's description: from its handle, else the copy kept beside the task (a finished torrent is not
     *  loaded again after a restart — its files are still found, opened and listed). */
    TorrentInfo infoOf(Task x) {
        // (Always the app's own copy: the handle's torrentFile() is libtorrent's object itself, freed when the torrent is
        // removed — a list or a stream still reading it then ended the whole app, SIGABRT in free, 0.12.4.)
        if (x.info != null) return x.info;
        try { if (x.th != null && x.th.isValid()) { TorrentInfo ti = own(x.th.torrentFile()); if (ti != null) { x.info = ti; return ti; } } } catch (Throwable ignored) {}
        try { File tf = new File(stateDir, x.id + ".torrent"); if (tf.exists()) x.info = new TorrentInfo(tf); } catch (Throwable ignored) {}
        return x.info;
    }
    /** An owned copy of a torrent's description (freed by Java, not with the torrent). */
    static TorrentInfo own(TorrentInfo ti) { try { return ti == null ? null : new TorrentInfo(new org.libtorrent4j.swig.torrent_info(ti.swig())); } catch (Throwable e) { return null; } }
    private void keepInfo(Task x, TorrentInfo ti) {
        if (x.info == null) x.info = ti; File tf = new File(stateDir, x.id + ".torrent"); if (tf.exists()) return;
        try (FileOutputStream fo = new FileOutputStream(tf)) { org.libtorrent4j.swig.add_torrent_params ap = new org.libtorrent4j.swig.add_torrent_params(); ap.set_ti(ti.swig()); fo.write(org.libtorrent4j.Vectors.byte_vector2bytes(org.libtorrent4j.swig.libtorrent.write_torrent_file_buf_ex(ap))); } catch (Throwable e) { Log.w(TAG, "keep torrent", e); }
    }
    /** Finished downloads in another folder moved to `dest` (the app's folder in Download, by default): their files
     *  renamed there, or copied and the old ones deleted when the two are on different storage; how many moved. */
    int moveFinished(String dest) {
        File to = dest == null || dest.isEmpty() ? defaultDir() : new File(dest); to.mkdirs(); int n = 0;
        for (Task x : snapshot()) {
            if (!"done".equals(x.state) || x.dir == null || x.dir.startsWith("content:") || new File(x.dir).getAbsolutePath().equals(to.getAbsolutePath())) continue;
            if (x.th != null && x.th.isValid()) continue;   // (one seeding is left where it is)
            try {
                List<String> rels = new ArrayList<>();
                if ("torrent".equals(x.kind)) { TorrentInfo ti = infoOf(x); if (ti == null) continue; for (int i = 0; i < ti.numFiles(); i++) rels.add(pathOf(x, ti.files(), i)); }
                else if (x.httpOut != null) { if ("video".equals(x.kind)) rels.addAll(ownFiles(x)); if (!rels.contains(relOut(x))) rels.add(relOut(x)); } else continue;
                boolean ok = true; int moved = 0;
                for (String rel : rels) { File a = new File(x.dir, rel); if (!a.exists()) continue; File b = new File(to, rel); b.getParentFile().mkdirs(); if (!a.renameTo(b)) { try { java.nio.file.Files.copy(a.toPath(), b.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); a.delete(); moved++; } catch (Exception e) { ok = false; } } else moved++; }
                if (!KtDlRules.movedAll(ok, moved)) continue;
                if ("video".equals(x.kind)) KtVideoFiles.tidy(new File(x.dir), rels);
                if (!"torrent".equals(x.kind)) x.httpOut = new File(to, relOut(x));
                x.dir = to.getAbsolutePath(); n++; scan(x);
            } catch (Throwable e) { Log.w(TAG, "move", e); }
        }
        if (n > 0) { persist(); tell(true); }
        return n;
    }
    /** Finished files told to the phone's media store, so the gallery, music and file apps show them at once. */
    void scan(Task x) {
        try {
            List<String> paths = new ArrayList<>();
            if ("torrent".equals(x.kind)) { TorrentInfo ti = infoOf(x); if (ti != null) for (int i = 0; i < ti.numFiles() && paths.size() < 500; i++) if (x.priorities == null || i >= x.priorities.length || x.priorities[i] > 0) paths.add(new File(x.dir, pathOf(x, ti.files(), i)).getAbsolutePath()); }
            else if (x.httpOut != null) paths.add(x.httpOut.getAbsolutePath());
            if (!paths.isEmpty()) android.media.MediaScannerConnection.scanFile(ctx, paths.toArray(new String[0]), null, null);
            List<File> fs = new ArrayList<>(); for (String p : paths) fs.add(new File(p)); KtFileIndex.changed(fs);
        } catch (Throwable ignored) {}
    }
    KtStream stream() { return stream; }
    /** A folder Android does not let the app write to (Android 11+: a folder of its own at the storage's root, or
     *  outside Download and Documents, without «All files access»): said as «noFolderAccess», which the page offers
     *  to fix. */
    static String errOf(Throwable e) { String m = e == null ? null : e.getMessage(); return errOf(m); }
    static String errOf(String m) { if (m == null) return null; return m.contains("EPERM") || m.contains("EACCES") || m.contains("Operation not permitted") || m.contains("Permission denied") ? "noFolderAccess" : m; }
    /** Whether files can be made in `dir` (made if missing). */
    static boolean writable(File dir) {
        try { if (!dir.isDirectory() && !dir.mkdirs()) return false; File probe = new File(dir, ".kt-probe-" + System.nanoTime()); try (FileOutputStream fo = new FileOutputStream(probe)) { fo.write(1); } return probe.delete() || !probe.exists(); } catch (Throwable e) { return false; }
    }
    /** Where downloads go when no folder was chosen: the app's own folder in the phone's Download folder
     *  (Download/Kurokawa) — seen by every file manager, kept if the app is removed — when the phone lets the app
     *  write there; else the app's own storage, as before. */
    private volatile File defaultDirCache;
    /** The same, for a context without an engine (the documents provider, which another app's picker starts). */
    static File defaultDirOf(android.content.Context ctx) {
        try { File pub = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "Kurokawa"); if (pub.isDirectory() && pub.canWrite()) return pub; } catch (Throwable ignored) {}
        File ext = ctx.getExternalFilesDir(null); File d = new File(ext != null ? ext : ctx.getFilesDir(), "Downloads"); d.mkdirs(); return d;
    }
    File defaultDir() {
        File c = defaultDirCache; if (c != null) return c;
        File d = null;
        try {
            File pub = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "Kurokawa");
            boolean allowed = android.os.Build.VERSION.SDK_INT >= 29 || androidx.core.content.ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.WRITE_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (allowed && (pub.isDirectory() || pub.mkdirs())) { File probe = new File(pub, ".kt-probe"); try (FileOutputStream fo = new FileOutputStream(probe)) { fo.write(1); } if (probe.delete() || !probe.exists()) d = pub; }
        } catch (Throwable ignored) {}
        if (d == null) { File ext = ctx.getExternalFilesDir(null); d = new File(ext != null ? ext : ctx.getFilesDir(), "Downloads"); d.mkdirs(); }
        defaultDirCache = d; return d;
    }

    /* ---------- kept across restarts ---------- */
    private final java.util.concurrent.ExecutorService bg = java.util.concurrent.Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "kt-video"); t.setDaemon(true); return t; });
    void persistPublic() { persist(); tell(true); }
    private synchronized void persist() {
        try {
            JSONArray arr = new JSONArray();
            for (Task x : tasks.values()) { JSONObject o = json(x); o.put("priorities", x.priorities == null ? JSONObject.NULL : new JSONArray(toList(x.priorities))); o.put("paused", x.paused); o.put("connections", x.wantConnections); o.put("files", JSONObject.NULL); if ("video".equals(x.kind) && x.httpOut != null) o.put("file", relOut(x)); arr.put(o); }
            // (The list as it was kept beside the new one: read back if the new one is ever cut short.)
            File cur = new File(stateDir, "tasks.json"); if (cur.length() > 2) { try { java.nio.file.Files.copy(cur.toPath(), new File(stateDir, "tasks.json.bak").toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); } catch (Exception ignored) {} }
            write(cur, arr.toString());
        } catch (Exception e) { Log.w(TAG, "persist", e); }
    }
    private static List<Integer> toList(int[] a) { List<Integer> l = new ArrayList<>(); for (int v : a) l.add(v); return l; }
    private static void write(File f, String s) throws IOException { File tmp = new File(f.getPath() + ".tmp"); try (FileOutputStream fo = new FileOutputStream(tmp)) { fo.write(s.getBytes(StandardCharsets.UTF_8)); } if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f); } }
    private void load() {
        try { File cfg = new File(stateDir, "config.json"); if (cfg.exists()) { JSONObject c = new JSONObject(new String(java.nio.file.Files.readAllBytes(cfg.toPath()), StandardCharsets.UTF_8)); seedAfterDone = c.optBoolean("seed", false); listenPort = c.optInt("listenPort", 0); maxActive = c.optInt("maxActive", 3); dht = c.optBoolean("dht", true); lsd = c.optBoolean("lsd", true); upnp = c.optBoolean("upnp", true); natpmp = c.optBoolean("natpmp", true); enc = c.optString("enc", "enabled"); seedRatio = c.optDouble("seedRatio", 0); seedMinutes = c.optInt("seedMinutes", 0); ua = c.optString("ua", APP_UA); torrentProxy = c.optBoolean("torrentProxy", false); bindIface = c.optString("bindIface", ""); anonymous = c.optBoolean("anonymous", false); retries = c.optInt("retries", 5); timeoutS = c.optInt("timeout", 60); proxy = c.optString("proxy", ""); conflict = c.optString("conflict", "rename"); } } catch (Exception ignored) {}
        try { File hf = new File(stateDir, "hosts.json"); if (hf.exists()) { JSONObject h = new JSONObject(new String(java.nio.file.Files.readAllBytes(hf.toPath()), StandardCharsets.UTF_8)); for (Iterator<String> it = h.keys(); it.hasNext(); ) { String k = it.next(); hostLimit.put(k, h.optInt(k, 8)); } } } catch (Exception ignored) {}
        File f = new File(stateDir, "tasks.json"), bak = new File(stateDir, "tasks.json.bak"); if (!f.exists() && !bak.exists()) return;
        try {
            // (The last good copy when this one cannot be read — a write cut short.)
            JSONArray arr; try { arr = new JSONArray(new String(java.nio.file.Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)); }
            catch (Exception e) {
                // (Neither copy readable: the broken file is kept aside under a dated name — never thrown away quietly — and the list starts empty.)
                try { arr = new JSONArray(new String(java.nio.file.Files.readAllBytes(bak.toPath()), StandardCharsets.UTF_8)); }
                catch (Exception e2) { File q = new File(stateDir, "tasks.json.corrupt-" + System.currentTimeMillis()); try { if (f.exists()) java.nio.file.Files.move(f.toPath(), q.toPath()); } catch (Exception ignored) {} Log.w(TAG, "tasks.json unreadable, kept as " + q.getName()); quarantined = q.getName(); return; }
            }
            boolean any = false;
            for (int i = 0; i < arr.length(); i++) { try {
                JSONObject o = arr.getJSONObject(i); Task x = new Task();
                x.id = o.getString("id"); x.kind = o.getString("kind"); x.name = o.optString("name"); x.source = o.optJSONObject("source"); if (x.source == null) x.source = new JSONObject(); x.dir = o.optString("dir"); x.state = o.optString("state", "paused");
                x.limitDown = o.optInt("limitDown", 0); x.limitUp = o.optInt("limitUp", 0); x.done = o.optLong("done"); x.total = o.optLong("total"); x.addedAt = o.optLong("addedAt", System.currentTimeMillis()); x.doneAt = o.optLong("doneAt"); x.meta = o.optJSONObject("meta"); x.sequential = o.optBoolean("sequential"); x.paused = o.optBoolean("paused"); x.infoHash = o.optString("infoHash", null); x.error = o.optString("error", null); x.wantConnections = o.optInt("connections", 8); x.heldBy = KtDlRules.heldAfterLoad(x.paused, o.optString("heldBy", null));
                JSONArray pr = o.optJSONArray("priorities"); if (pr != null) { x.priorities = new int[pr.length()]; for (int k = 0; k < pr.length(); k++) x.priorities[k] = pr.getInt(k); }
                // (A download that was running when the app died comes back paused and marked: the page offers to resume them all.)
                boolean wasRunning = "downloading".equals(x.state) || "queued".equals(x.state);
                if ("http".equals(x.kind)) { x.httpOut = new File(x.dir, x.name); if (!"done".equals(x.state)) { x.state = "paused"; x.paused = true; } }
                if ("video".equals(x.kind)) { String vf = o.optString("file", ""); // (One an earlier version saved in its list's folder and named without it: found again.)
                    if (!vf.isEmpty() && "done".equals(x.state)) { String at = KtVideoFiles.movedTo(new File(x.dir), vf, KtVideo.strings(x.meta, "args")); if (at != null) vf = at; }
                    if (!vf.isEmpty()) x.httpOut = new File(x.dir, vf); if (x.meta != null) x.meta.remove("subsTrying"); if (!"done".equals(x.state)) { x.state = "paused"; x.paused = true; } }
                if (wasRunning && ("http".equals(x.kind) || "video".equals(x.kind))) { try { if (x.meta == null) x.meta = new JSONObject(); x.meta.put("interrupted", true); } catch (Exception ignored) {} }
                tasks.put(x.id, x);
                if ("torrent".equals(x.kind)) {
                    File tf = new File(stateDir, x.id + ".torrent"); if (tf.exists()) { try { x.source.put("torrent", android.util.Base64.encodeToString(java.nio.file.Files.readAllBytes(tf.toPath()), android.util.Base64.NO_WRAP)); } catch (Exception ignored) {} }
                    if (!"done".equals(x.state) || seedAfterDone) { any = true; }
                }
            } catch (Exception e) { Log.w(TAG, "load one", e); } }
            // (A safe start, after the app closed twice right after starting: the torrents kept paused and the torrent
            // engine not started at all — resuming one starts it, so the one that ends the app is told apart.)
            boolean safe = false; try { android.content.SharedPreferences sp = ctx.getSharedPreferences("kt", Context.MODE_PRIVATE); safe = sp.getBoolean("safeStart", false); if (safe) sp.edit().putBoolean("safeStart", false).apply(); } catch (Throwable ignored) {}
            if (safe) { continued = true; for (Task x : snapshot()) if ("torrent".equals(x.kind) && !"done".equals(x.state)) { x.paused = true; x.heldBy = null; x.state = "paused"; } any = false; persist(); }
            if (any) { for (Task x : snapshot()) if ("torrent".equals(x.kind) && (!"done".equals(x.state) || seedAfterDone)) { try { if ("done".equals(x.state)) x.paused = !seedAfterDone; addTorrent(x); } catch (Exception e) { x.state = "failed"; x.error = e.getMessage(); } } }
        } catch (Exception e) { Log.w(TAG, "load", e); }
    }
}
