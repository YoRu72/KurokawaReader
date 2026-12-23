//! A download must not stand still one piece short of the end (the loopback swarm did, twice in CI: 12 550 144 of
//! 12 582 912 bytes for 300 s). librqbit 8.1.1 loses pieces in ways of its own (kt-core's torstall.rs names them); each
//! test here makes one of them happen on purpose, with a seed of our own on 127.0.0.1 (common/mod.rs, `Seed`) and
//! made-up bytes, through the library's own `tor.*` calls. Run: `cargo test --release --test stall -- --nocapture`.

mod common;

use common::*;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const BLOCK: usize = 16 * 1024;

/// One test at a time: a poll tells each row once, so two tests polling would take each other's.
fn alone() -> MutexGuard<'static, ()> {
    static ONE: Mutex<()> = Mutex::new(());
    lock(&ONE)
}

struct Case {
    id: &'static str,
    /// Where the made-up file is written.
    file: PathBuf,
    body: Arc<Vec<u8>>,
    /// The file's own bytes: the first `size` of `body` (a second file behind it, when there is one).
    size: usize,
    seed: Seed,
    at: Instant,
}
impl Case {
    /// A made-up file of `mib` MiB, a seed of it that answers by `decide` and tells `gave`, and the task added.
    fn new(id: &'static str, mib: usize, piece: usize, rate: u64, decide: impl Fn(&Ask) -> Act + Send + Sync + 'static, gave: impl Fn(&Ask) + Send + Sync + 'static) -> Case {
        Case::with_second(id, mib, 0, piece, rate, decide, gave)
    }
    /// The same with a second file of `second` MiB in the torrent.
    fn with_second(id: &'static str, mib: usize, second: usize, piece: usize, rate: u64, decide: impl Fn(&Ask) -> Act + Send + Sync + 'static, gave: impl Fn(&Ask) + Send + Sync + 'static) -> Case {
        let root = std::env::temp_dir().join(format!("kt-tor-stall-{}", std::process::id()));
        let dir = root.join(id);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let size = mib << 20;
        let body = Arc::new(tm::noise(size + (second << 20), id.bytes().fold(7, |a, b| a * 31 + b as u64)));
        // (The seed's port has to be in the tracker's answer and the tracker's in the torrent, whose hash the seed says:
        // the tracker is told the seed's port once both are there.)
        let port = Arc::new(Mutex::new(Vec::new()));
        let tport = tracker_of(port.clone());
        let (first, rest) = body.split_at(size);
        let files: &[(&str, &[u8])] = &[("made-up.mkv", first), ("made-up.srt", rest)];
        let multi = second > 0;
        let name = if multi { "made-up" } else { "made-up.mkv" };
        let made = tm::make(name, if multi { files } else { &files[..1] }, piece, &format!("http://127.0.0.1:{}/announce", tport), true);
        let seed = Seed::new(made.info_hash_raw, body.clone(), piece, rate, decide, gave);
        lock(&port).push(seed.port);
        start_session(&root.join("rqbit"));
        add_torrent(id, &made, name, multi, &dir);
        let file = if multi { dir.join(name) } else { dir }.join("made-up.mkv");
        Case { id, file, body, size, seed, at: Instant::now() }
    }
    /// Done within `secs`, the same bytes on the disk, each counted once; then let go.
    fn done(self, secs: u64) {
        poll_row(self.id, state_is("done"), secs);
        println!("{}: whole in {:.1} s, {} connections, {} blocks asked for of {}", self.id, self.at.elapsed().as_secs_f64(), self.seed.conns.load(Ordering::SeqCst), lock(&self.seed.asks).len(), self.body.len() / BLOCK);
        assert!(std::fs::read(&self.file).unwrap() == self.body[..self.size], "the downloaded file differs");
        // (Asked of the backend: a row has no numbers per file for a task that came as a .torrent.)
        let held = (0..64).filter_map(|rid| kt_torrent::backend::stats(rid).ok()).find(|l| l.stats.total_bytes == self.size as u64).expect("held");
        if let Some(per_file) = held.file_done {
            assert_eq!(per_file[0], self.size as u64, "the file's bytes are counted wrong");
        }
        c("tor.remove", &format!(r#"{{"id":"{}","deleteFiles":true}}"#, self.id)).unwrap();
    }
}

/// How long after a piece's last block was sent its hash is likely being checked, in ms: tried in turn.
const INTO_THE_CHECK: [u64; 6] = [2, 5, 9, 14, 3, 7];
/// Pieces big enough for their check to take milliseconds, as a phone's do.
const BIG: usize = 8 << 20;

/// Says on the channel when a piece's last block has been sent on a connection.
fn piece_sent() -> (impl Fn(&Ask) + Send + Sync + 'static, mpsc::Receiver<usize>) {
    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let given: Mutex<HashMap<(usize, usize), usize>> = Mutex::new(HashMap::new());
    let gave = move |a: &Ask| {
        let mut g = lock(&given);
        let n = g.entry((a.conn, a.piece)).or_insert(0);
        *n += 1;
        if *n == BIG / BLOCK {
            let _ = lock(&tx).send(a.piece);
        }
    };
    (gave, rx)
}

/// The user pauses just while a piece's hash is being checked (the CI's case: a piece here takes milliseconds to check,
/// on a phone tens of them). The piece is then neither here, nor asked for, nor wanted again.
#[test]
fn paused_during_a_hash_check() {
    let _one = alone();
    let (gave, sent) = piece_sent();
    let k = Case::new("late", 96, BIG, 0, |_| Act::Give, gave);
    for wait in INTO_THE_CHECK {
        let Ok(p) = sent.recv_timeout(Duration::from_secs(60)) else { break };
        std::thread::sleep(Duration::from_millis(wait));
        c("tor.pause", r#"{"id":"late"}"#).unwrap();
        println!("paused {} ms after piece {}'s last block", wait, p);
        std::thread::sleep(Duration::from_millis(200));
        while sent.try_recv().is_ok() {}
        c("tor.resume", r#"{"id":"late"}"#).unwrap();
    }
    k.done(90);
}

/// The only seed drops at the last piece, three times running: librqbit alone comes back after 10 s, then 60, then 360.
#[test]
fn dropped_at_the_last_piece() {
    let _one = alone();
    let k = Case::new("cut", 4, 256 << 10, 0, |a| if a.piece == 15 && a.conn < 3 { Act::Cut } else { Act::Give }, |_| ());
    k.done(150);
}

/// The last piece's request is lost while the peer stays and keeps saying it is there: no timeout of librqbit's ends it.
#[test]
fn a_request_lost_at_the_last_piece() {
    let _one = alone();
    let k = Case::new("lost", 4, 256 << 10, 0, |a| if a.piece == 15 && a.conn == 0 { Act::Lose } else { Act::Give }, |_| ());
    k.done(120);
}

/// A reader far ahead, whose peer drops as the piece under it is asked for: librqbit keeps that piece as «being
/// fetched» by the peer that left, so the reader would wait until the download, in order, gets there.
#[test]
fn a_reader_whose_peer_dropped() {
    let _one = alone();
    const PIECE: usize = 256 << 10;
    let far = 60usize << 20;
    let cut = AtomicBool::new(false);
    let k = Case::new("far", 64, PIECE, 1 << 20, move |a| if a.piece == far / PIECE && !cut.swap(true, Ordering::SeqCst) { Act::Cut } else { Act::Give }, |_| ());
    poll_row(k.id, |r| r.get("done").map(|x| x.number()).unwrap_or(0.0) > 0.0, 60);
    let t = Instant::now();
    let read = std::thread::spawn(move || kt_torrent::dispatch::call_bytes(b"bytes.tor.read", format!(r#"{{"id":"far","file":0,"off":{},"len":4096,"timeoutMs":120000}}"#, far).as_bytes(), &[]));
    while !read.is_finished() {
        let _ = c("tor.poll", r#"{"now":1,"seed":false,"ratioPct":0,"minutes":0,"held":false}"#).unwrap();
        std::thread::sleep(Duration::from_millis(300));
    }
    let got = read.join().unwrap().expect("the far read");
    println!("far: read after {:.1} s", t.elapsed().as_secs_f64());
    assert!(got == k.body[far..far + got.len()], "the far bytes");
    assert!(t.elapsed() < Duration::from_secs(40), "the reader waited for the download to get there");
    c("tor.remove", r#"{"id":"far","deleteFiles":true}"#).unwrap();
}

/// The wanted files changed (the second file wanted, left out, wanted …) just while a piece's hash is being checked:
/// librqbit alone then fetches the piece again and counts it twice, and a file it counts whole is asked for no more.
#[test]
fn files_changed_during_a_hash_check() {
    let _one = alone();
    let (gave, sent) = piece_sent();
    let k = Case::with_second("files", 96, 8, BIG, 12 << 20, |_| Act::Give, gave);
    for wait in INTO_THE_CHECK {
        let Ok(p) = sent.recv_timeout(Duration::from_secs(60)) else { break };
        std::thread::sleep(Duration::from_millis(wait));
        c("tor.files", r#"{"id":"files","files":[1,1]}"#).unwrap();
        c("tor.files", r#"{"id":"files","files":[1,0]}"#).unwrap();
        println!("files changed {} ms after piece {}'s last block", wait, p);
        std::thread::sleep(Duration::from_millis(100));
        while sent.try_recv().is_ok() {}
    }
    k.done(90);
}
