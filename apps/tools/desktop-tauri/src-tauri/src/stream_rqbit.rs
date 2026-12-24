// librqbit as torrent streaming's back end (stage P4, the hybrid engine's «far seek» half) — compiled ONLY with
// `--features rqbit` (rqbit-feature.cjs turns it on in CI's copy of Cargo.toml; a plain build never names librqbit).
// Every librqbit call below is one that compiled against librqbit 8.1.1 in CI run 43597302499, plus the per-torrent
// peer options and tracker interval Harbor sets on the same librqbit 8.1.1 (PeerConnectionOptions, force_tracker_interval).
//
// What it does: stream_hybrid.rs has paused aria2 (and owns the torrent for librqbit — hybridlogic's Owners) before
// `add`; librqbit takes the same torrent with aria2's files (`overwrite`: the files on the disk are checked and their
// good pieces kept), only the watched files wanted; each read of the player is a librqbit file stream seeked there,
// which asks for the pieces under it first — the far seek aria2 cannot do. A read that waits while nothing comes, or
// while other pieces come and its own does not, has the transfers begun again (kt-core's torstall.rs: what librqbit
// 8.1.1 forgets); one with no peer and no new byte for 90 s gives up (Err → stream_hybrid falls back to aria2). `stop` deletes the torrent from librqbit's session,
// its files kept; stream_hybrid then hands it back to aria2 (check-integrity).
//
// ONE Tokio runtime of its own (`rt`, two workers «kt-rqbit»): librqbit spawns tasks from its calls and from its drops
// (CI run 43597302499: «there is no reactor running» from librqbit's spawn_utils in a stream server thread → the
// program aborted). So every entry point runs inside `run`, which enters that runtime for the whole call — every
// librqbit value (torrent handles, file streams) is made AND dropped there — and awaits with that runtime's block_on.
// A panic inside librqbit is caught one level up (stream_hybrid.rs `safe`): the build with librqbit unwinds
// (rqbit-feature.cjs sets panic = "unwind" for it), and the torrent goes back to aria2.
use std::collections::{HashMap, HashSet};
use std::io::SeekFrom;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::runtime::Runtime;

use kt_core::torstall;

use crate::hybridlogic as hl;
use crate::stream_engine::{Aria2Stream, FileEntry, Source, StreamEngine};

struct Held {
    handle: Arc<librqbit::ManagedTorrent>,
    rq_id: usize,
    files: HashSet<usize>,
    /// When its transfers were last begun again (torstall.rs).
    again: Option<Instant>,
}

pub struct RqbitStream {
    session: Arc<librqbit::Session>,
    held: Mutex<HashMap<String, Held>>,
    /// Held while a torrent is paused and taken up again, or let go: one at a time. Taken before `held`'s lock.
    turn: Mutex<()>,
    aria2: Aria2Stream,
}

static RT: OnceLock<Option<Runtime>> = OnceLock::new();
static ENGINE: OnceLock<Option<Arc<RqbitStream>>> = OnceLock::new();
static WHY: OnceLock<String> = OnceLock::new();

/// librqbit's own runtime (made once, never dropped).
fn rt() -> Result<&'static Runtime, String> {
    RT.get_or_init(|| {
        match tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_name("kt-rqbit").enable_all().build() {
            Ok(r) => Some(r),
            Err(e) => {
                eprintln!("rqbit: no runtime: {}", e);
                None
            }
        }
    })
    .as_ref()
    .ok_or_else(|| "rqbit: no runtime".to_string())
}

/// `f` inside librqbit's runtime: entered for the whole call (spawns and drops find it), `rt.block_on` for awaits.
fn run<T>(f: impl FnOnce(&'static Runtime) -> T) -> Result<T, String> {
    let rt = rt()?;
    let _inside = rt.enter();
    Ok(f(rt))
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    match m.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    }
}

/// The engine (its session made once; None when librqbit could not start here — `why` says why).
pub fn engine() -> Option<Arc<dyn StreamEngine>> {
    let e = ENGINE.get_or_init(|| {
        // (A fresh folder each run: nothing librqbit might have kept of an earlier run is taken up again — a torrent it
        // restored by itself would write aria2's files without stream_hybrid's ownership. One app runs at a time.)
        let dir = std::env::temp_dir().join("kurokawa-rqbit");
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);
        // (No DHT in a self-test run: its swarm is loopback only — the made-up torrent's own tracker on 127.0.0.1.
        // Elsewhere DHT is on, as aria2's is, for magnets.)
        let no_dht = kurokawa_shell::selftest::active();
        let start = |disable_dht: bool| {
            let opts = librqbit::SessionOptions { disable_dht, enable_upnp_port_forwarding: false, ..Default::default() };
            run(|rt| rt.block_on(librqbit::Session::new_with_opts(dir.clone(), opts)).map_err(|e| format!("{:#}", e))).and_then(|r| r)
        };
        // (Tiers, as Harbor's torrent engine starts — lifecycle.rs, MIT: a session whose DHT cannot start — its UDP port
        // refused, a network without UDP — is made again without it rather than not at all; its HTTPS trackers still
        // find peers, and aria2 stays the fallback either way.)
        let made = match start(no_dht) {
            Err(e) if !no_dht => {
                eprintln!("rqbit: no session with the DHT ({}); again without it", e);
                start(true)
            }
            other => other,
        };
        match made {
            Ok(session) => Some(Arc::new(RqbitStream { session, held: Mutex::new(HashMap::new()), turn: Mutex::new(()), aria2: Aria2Stream::new() })),
            Err(e) => {
                let _ = WHY.set(format!("no session: {}", e));
                eprintln!("rqbit: no session: {}", e);
                None
            }
        }
    });
    e.as_ref().map(|x| x.clone() as Arc<dyn StreamEngine>)
}

/// Whether the engine has started this run (its folder in the temp folder is then in use: tempfiles.rs leaves it).
pub fn started() -> bool {
    ENGINE.get().is_some_and(|e| e.is_some())
}

/// Why the session did not start (empty when it did, or was never asked).
pub fn why() -> String {
    WHY.get().cloned().unwrap_or_default()
}

/// (verified bytes, live peers, down B/s, up B/s, total bytes wanted) of a torrent librqbit holds. Inside `run` only.
fn live(h: &Arc<librqbit::ManagedTorrent>) -> (u64, u64, u64, u64, u64) {
    let st = h.stats();
    let (down, up, peers) = match st.live.as_ref() {
        Some(l) => ((l.download_speed.mbps * 1048576.0) as u64, (l.upload_speed.mbps * 1048576.0) as u64, l.snapshot.peer_stats.live as u64),
        None => (0, 0, 0),
    };
    // (Cast: the field types are not known here; only that they are numbers.)
    #[allow(clippy::unnecessary_cast)]
    let out = (st.progress_bytes as u64, peers, down, up, st.total_bytes as u64);
    out
}

/// (bytes that came since the torrent last went on, peers heard of since then, connected peers). Inside `run` only.
#[allow(clippy::unnecessary_cast)]
fn came(h: &Arc<librqbit::ManagedTorrent>) -> (u64, u64, u64) {
    h.stats().live.as_ref().map(|l| (l.snapshot.fetched_bytes as u64, l.snapshot.peer_stats.seen as u64, l.snapshot.peer_stats.live as u64)).unwrap_or_default()
}

impl RqbitStream {
    fn handle(&self, id: &str) -> Option<Arc<librqbit::ManagedTorrent>> {
        lock(&self.held).get(id).map(|h| h.handle.clone())
    }

    /// `files` wanted, the torrent paused for the change and every wanted piece that is not here queued again: librqbit
    /// 8.1.1 loses count of pieces on their way otherwise (torstall.rs). Inside `run` only, the turn held.
    fn begin(&self, rt: &Runtime, h: &Arc<librqbit::ManagedTorrent>, files: &HashSet<usize>) -> Result<(), String> {
        rt.block_on(async {
            if h.live().is_some() {
                self.session.pause(h).await?;
            }
            let changed = self.session.update_only_files(h, files).await;
            self.session.unpause(h).await?;
            changed
        })
        .map_err(|e| format!("rqbit: {:#}", e))
    }

    /// The transfers of a torrent begun again for a reader that waits in vain — unless another reader just did.
    fn begin_again(&self, rt: &Runtime, id: &str) {
        let _turn = lock(&self.turn);
        let (h, files) = match lock(&self.held).get_mut(id) {
            Some(x) if x.again.is_none_or(|t| t.elapsed() >= Duration::from_millis(torstall::READER_MS)) => {
                x.again = Some(Instant::now());
                (x.handle.clone(), x.files.clone())
            }
            _ => return,
        };
        if let Err(e) = self.begin(rt, &h, &files) {
            eprintln!("{}", e);
        }
    }

    /// Inside `run` only.
    fn forget(&self, rt: &Runtime, rq_id: usize) {
        let _ = rt.block_on(self.session.delete(librqbit::api::TorrentIdOrHash::Id(rq_id), false));
    }
}

impl StreamEngine for RqbitStream {
    fn name(&self) -> &'static str {
        "rqbit"
    }

    fn add(&self, src: &Source) -> Result<Vec<FileEntry>, String> {
        // (The file list is aria2's — the torrent's own order —, so the page's indices mean the same.)
        let files = self.aria2.add(src)?;
        if src.torrent.is_none() && src.magnet.is_none() {
            return Err("not a torrent".into());
        }
        if self.handle(&src.id).is_some() {
            return Ok(files);
        }
        run(|rt| -> Result<(), String> {
            // (A magnet gets the public trackers written into it as tr= — librqbit 8.1.1 announces a magnet's own
            // trackers only, not AddTorrentOptions.trackers; Harbor's torrent_engine/trackers.rs, MIT.)
            let add = match (&src.torrent, &src.magnet) {
                (Some(t), _) => librqbit::AddTorrent::from_bytes(t.clone()),
                (None, Some(m)) => librqbit::AddTorrent::from_url(hl::embed_trackers(m, hl::PUBLIC_TRACKERS)),
                _ => return Err("not a torrent".into()),
            };
            // (aria2's own files: the folder hybridlogic::rqbit_folder gives, overwrite on — librqbit checks what is
            // there and keeps every good piece; only the watched file wanted.)
            let only: Vec<usize> = src.want.map(|w| vec![w]).unwrap_or_default();
            let folder = src.folder.clone().unwrap_or_else(|| src.dir.clone());
            // (Harbor's per-torrent options, MIT: a peer given 4 s to connect and 10 s per read or write, so dead ones
            // are let go fast; the trackers asked again every 5 minutes for fresh peers.)
            let peer_opts = librqbit::PeerConnectionOptions { connect_timeout: Some(Duration::from_secs(4)), read_write_timeout: Some(Duration::from_secs(10)), keep_alive_interval: None };
            let opts = librqbit::AddTorrentOptions { only_files: Some(only.clone()), output_folder: Some(folder), overwrite: true, peer_opts: Some(peer_opts), force_tracker_interval: Some(Duration::from_secs(300)), ..Default::default() };
            let resp = rt.block_on(self.session.add_torrent(add, Some(opts))).map_err(|e| format!("rqbit: {:#}", e))?;
            let (rq_id, handle) = match resp {
                librqbit::AddTorrentResponse::Added(i, h) => (i, h),
                librqbit::AddTorrentResponse::AlreadyManaged(i, h) => (i, h),
                _ => return Err("rqbit: listed only".into()),
            };
            // (A magnet's metadata, and the check of the files on the disk: 60 s at most, as Harbor waits.)
            let ready = rt.block_on(async { tokio::time::timeout(Duration::from_secs(60), handle.wait_until_initialized()).await });
            match ready {
                Ok(Ok(())) => {}
                _ => {
                    drop(handle);
                    self.forget(rt, rq_id);
                    return Err("rqbit: not ready in 60 s".into());
                }
            }
            lock(&self.held).insert(src.id.clone(), Held { handle, rq_id, files: only.into_iter().collect(), again: None });
            Ok(())
        })??;
        Ok(files)
    }

    fn select(&self, id: &str, index: usize) -> Result<(), String> {
        run(|rt| -> Result<(), String> {
            // (Another file of the same torrent: the files already watched stay wanted.)
            let _turn = lock(&self.turn);
            let (h, only) = {
                let m = lock(&self.held);
                let held = m.get(id).ok_or("rqbit: not added")?;
                let only: HashSet<usize> = hl::wanted(&held.files, index).into_iter().collect();
                if only == held.files {
                    return Ok(());
                }
                (held.handle.clone(), only)
            };
            self.begin(rt, &h, &only)?;
            if let Some(held) = lock(&self.held).get_mut(id) {
                held.files = only;
            }
            Ok(())
        })?
    }

    fn file(&self, id: &str, index: usize) -> Result<FileEntry, String> {
        self.aria2.file(id, index)
    }

    fn prioritise(&self, _id: &str, _index: usize, _from: u64, _to: u64) {
        // (librqbit's file streams ask for the pieces under their own position first: read_at's stream does it.)
    }

    fn read_at(&self, id: &str, index: usize, pos: u64, buf: &mut [u8], gone: &dyn Fn() -> bool) -> Result<usize, String> {
        let h = self.handle(id).ok_or("rqbit: not added")?;
        let want = buf.len();
        run(|rt| {
            let t0 = Instant::now();
            let (have0, _, _, _, _) = live(&h);
            let mut stall = hl::Stall::new(0, have0, hl::STALL_MS);
            let (mut still, mut passed) = (torstall::Still::new(0), torstall::Reader::new(0, came(&h).0));
            let piece = h.with_metadata(|m| m.lengths.default_piece_length() as u64).map_err(|e| format!("rqbit: {:#}", e))?;
            // (The file stream is made, read and dropped inside the runtime.)
            let mut stream = h.clone().stream(index).map_err(|e| format!("rqbit: {:#}", e))?;
            rt.block_on(stream.seek(SeekFrom::Start(pos))).map_err(|e| e.to_string())?;
            loop {
                if gone() {
                    return Err("gone".to_string());
                }
                // (A read waits for its pieces; looked at every second: a reader that left, pieces librqbit lost, or a
                // swarm that gives nothing for 90 s — then aria2 takes over, stream_hybrid.rs.)
                match rt.block_on(async { tokio::time::timeout(Duration::from_secs(1), stream.read(&mut buf[..want])).await }) {
                    Ok(Ok(n)) => return Ok(n),
                    Ok(Err(e)) => return Err(format!("rqbit: {}", e)),
                    Err(_) => {
                        let now = t0.elapsed().as_millis() as u64;
                        let (have, peers, _, _, _) = live(&h);
                        if stall.observe(now, have, peers) {
                            return Err("rqbit: no peer and no new piece in 90 s".to_string());
                        }
                        let (fetched, known, connected) = came(&h);
                        let (a, b) = (still.look(now, fetched, have, known, connected), passed.look(now, fetched, connected, piece));
                        if a || b {
                            self.begin_again(rt, id);
                        }
                    }
                }
            }
        })?
    }

    fn stats(&self, id: &str, _index: usize) -> Option<Value> {
        let h = self.handle(id)?;
        run(|_| {
            let (have, peers, down, up, total) = live(&h);
            drop(h);
            let progress = if total > 0 { have as f64 / total as f64 } else { 0.0 };
            json!({ "down": down, "up": up, "peers": peers, "progress": progress, "buffered": [], "engine": "rqbit" })
        })
        .ok()
    }

    fn stop(&self, id: &str) {
        let turn = lock(&self.turn);
        let held = lock(&self.held).remove(id);
        if let Some(h) = held {
            // (Its files kept; stream_hybrid.rs hands the download back to aria2 after this. The handle dropped inside.)
            let _ = run(|rt| {
                let rq_id = h.rq_id;
                drop(h);
                self.forget(rt, rq_id);
            });
        }
        drop(turn);
        self.aria2.stop(id);
    }

    fn have_bytes(&self, id: &str) -> Option<u64> {
        let h = self.handle(id)?;
        run(|_| {
            let n = live(&h).0;
            drop(h);
            n
        })
        .ok()
    }
}
