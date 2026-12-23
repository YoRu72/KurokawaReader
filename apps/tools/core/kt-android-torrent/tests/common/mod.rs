//! What the loopback tests share: the library's own calls (the ones Java makes), the self-test's torrent maker and
//! tracker answer, and a seed of our own whose every answer the test decides (`Seed`). Everything is on 127.0.0.1 and
//! made up: no DHT, no public tracker, no real torrent.
#![allow(dead_code)]

#[path = "../../../../desktop-tauri/src-tauri/src/torrentmake.rs"]
pub mod tm;

use kt_core::vidjson::{self, J};
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

pub fn c(m: &str, args: &str) -> Result<J, String> {
    kt_torrent::dispatch::call_json(m, &vidjson::parse(args).unwrap())
}
pub fn q(s: &str) -> String {
    J::s(s).to_json()
}
pub fn b64(b: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = String::new();
    for ch in b.chunks(3) {
        let n = (ch[0] as u32) << 16 | (*ch.get(1).unwrap_or(&0) as u32) << 8 | *ch.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= ch.len() {
                o.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                o.push('=');
            }
        }
    }
    o
}

/// A tracker on 127.0.0.1 that names these peers to whoever asks.
pub fn tracker(peers: Vec<u16>) -> u16 {
    tracker_of(Arc::new(Mutex::new(peers)))
}
/// The same, its peers told later.
pub fn tracker_of(peers: Arc<Mutex<Vec<u16>>>) -> u16 {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let Ok(mut s) = s else { continue };
            let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
            let mut b = [0u8; 4096];
            let _ = s.read(&mut b);
            let body = tm::tracker_reply(&lock(&peers).iter().map(|p| ([127, 0, 0, 1], *p)).collect::<Vec<_>>(), 3);
            let _ = s.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes());
            let _ = s.write_all(&body);
        }
    });
    port
}

pub fn start_session(data: &Path) {
    c("tor.start", &format!(r#"{{"dataDir":{},"listenPort":0,"dht":false,"upnp":false,"trackers":[],"addTrackers":false,"down":0,"up":0}}"#, q(&data.to_string_lossy()))).unwrap();
}
pub fn add_torrent(id: &str, made: &tm::Made, name: &str, multi: bool, dir: &Path) {
    c("tor.add", &format!(r#"{{"id":"{}","hash":"{}","torrent":"{}","dir":{},"name":"{}","multi":{},"paused":false}}"#, id, made.info_hash, b64(&made.torrent), q(&dir.to_string_lossy()), name, multi)).unwrap();
}

/// Polled as Java polls until the task's row is as wanted (its rows printed), `secs` at most.
pub fn poll_row(id: &str, until: impl Fn(&J) -> bool, secs: u64) -> J {
    let t0 = Instant::now();
    while t0.elapsed() < Duration::from_secs(secs) {
        let p = c("tor.poll", r#"{"now":1,"seed":false,"ratioPct":0,"minutes":0,"held":false}"#).unwrap();
        for f in p.get("failed").unwrap().as_arr().unwrap() {
            if f.get("id").and_then(|x| x.as_str()) == Some(id) {
                panic!("{} failed: {}", id, f.to_json());
            }
        }
        for r in p.get("rows").unwrap().as_arr().unwrap() {
            if r.get("id").and_then(|x| x.as_str()) == Some(id) {
                println!("  {}", r.to_json().chars().take(240).collect::<String>());
                if until(r) {
                    return r.clone();
                }
            }
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    panic!("{}: not reached in {} s", id, secs)
}
pub fn state_is(s: &'static str) -> impl Fn(&J) -> bool {
    move |r: &J| r.get("state").and_then(|x| x.as_str()) == Some(s)
}

/* ---------- a seed whose every answer the test decides ---------- */

/// One request of ours, as the seed got it.
#[derive(Clone, Copy, Debug)]
pub struct Ask {
    /// The connection it came on (the first is 0).
    pub conn: usize,
    pub piece: usize,
    pub begin: usize,
    /// How often this block was asked for before, on any connection.
    pub again: usize,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Act {
    Give,
    /// Never answered: the request is lost, the connection stays and says «I am here» every 3 s.
    Lose,
    /// The connection is closed instead.
    Cut,
}
type Decide = dyn Fn(&Ask) -> Act + Send + Sync;

pub struct Seed {
    pub port: u16,
    /// Every request: (connection, piece, block's first byte), in order.
    pub asks: Arc<Mutex<Vec<(usize, usize, usize)>>>,
    pub conns: Arc<AtomicUsize>,
}

pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl Seed {
    /// A seed with the whole of `body` in pieces of `piece_len`: it unchokes at once, gives `rate` bytes a second (0: as
    /// fast as it can) and does with each request what `decide` says. `gave` is told of every block sent.
    pub fn new(info_hash: [u8; 20], body: Arc<Vec<u8>>, piece_len: usize, rate: u64, decide: impl Fn(&Ask) -> Act + Send + Sync + 'static, gave: impl Fn(&Ask) + Send + Sync + 'static) -> Seed {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let asks = Arc::new(Mutex::new(Vec::new()));
        let conns = Arc::new(AtomicUsize::new(0));
        let (decide, gave): (Arc<Decide>, Arc<dyn Fn(&Ask) + Send + Sync>) = (Arc::new(decide), Arc::new(gave));
        let (a, n) = (asks.clone(), conns.clone());
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(s) = s else { continue };
                let conn = n.fetch_add(1, Ordering::SeqCst);
                let (body, asks, decide, gave) = (body.clone(), a.clone(), decide.clone(), gave.clone());
                std::thread::spawn(move || {
                    let _ = serve(s, conn, info_hash, &body, piece_len, rate, &asks, &*decide, &*gave);
                });
            }
        });
        Seed { port, asks, conns }
    }
    /// How often each block was asked for.
    pub fn counts(&self) -> HashMap<(usize, usize), usize> {
        let mut m = HashMap::new();
        for (_, p, b) in lock(&self.asks).iter() {
            *m.entry((*p, *b)).or_insert(0) += 1;
        }
        m
    }
}

#[allow(clippy::too_many_arguments)]
fn serve(mut s: TcpStream, conn: usize, info_hash: [u8; 20], body: &[u8], piece_len: usize, rate: u64, asks: &Mutex<Vec<(usize, usize, usize)>>, decide: &Decide, gave: &(dyn Fn(&Ask) + Send + Sync)) -> std::io::Result<()> {
    s.set_nodelay(true)?;
    let mut hs = [0u8; 68];
    s.read_exact(&mut hs)?;
    hs[..20].copy_from_slice(b"\x13BitTorrent protocol");
    hs[20..28].fill(0);
    hs[28..48].copy_from_slice(&info_hash);
    hs[48..68].copy_from_slice(format!("-KS0001-{:012}", conn).as_bytes());
    let pieces = body.len().div_ceil(piece_len);
    let mut have = vec![0u8; pieces.div_ceil(8)];
    for i in 0..pieces {
        have[i / 8] |= 0x80 >> (i % 8);
    }
    let mut hello = hs.to_vec();
    hello.extend_from_slice(&(1 + have.len() as u32).to_be_bytes());
    hello.push(5);
    hello.extend_from_slice(&have);
    hello.extend_from_slice(&[0, 0, 0, 1, 1]);
    s.write_all(&hello)?;
    s.set_read_timeout(Some(Duration::from_millis(500)))?;
    let (mut buf, mut chunk, mut said) = (Vec::new(), vec![0u8; 65536], Instant::now());
    loop {
        while buf.len() >= 4 {
            let n = u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
            if buf.len() < 4 + n {
                break;
            }
            let msg: Vec<u8> = buf.drain(..4 + n).skip(4).collect();
            if msg.len() != 13 || msg[0] != 6 {
                continue;
            }
            let at = |i: usize| u32::from_be_bytes([msg[i], msg[i + 1], msg[i + 2], msg[i + 3]]) as usize;
            let (piece, begin, len) = (at(1), at(5), at(9));
            let ask = {
                let mut a = lock(asks);
                let again = a.iter().filter(|x| (x.1, x.2) == (piece, begin)).count();
                a.push((conn, piece, begin));
                Ask { conn, piece, begin, again }
            };
            match decide(&ask) {
                Act::Lose => continue,
                Act::Cut => return Ok(()),
                Act::Give => {}
            }
            if rate > 0 {
                std::thread::sleep(Duration::from_secs_f64(len as f64 / rate as f64));
            }
            let from = piece * piece_len + begin;
            let mut out = Vec::with_capacity(13 + len);
            out.extend_from_slice(&(9 + len as u32).to_be_bytes());
            out.push(7);
            out.extend_from_slice(&msg[1..9]);
            out.extend_from_slice(&body[from..from + len]);
            s.write_all(&out)?;
            said = Instant::now();
            gave(&ask);
        }
        match s.read(&mut chunk) {
            Ok(0) => return Ok(()),
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(e) => return Err(e),
        }
        if said.elapsed() >= Duration::from_secs(3) {
            s.write_all(&[0, 0, 0, 0])?;
            said = Instant::now();
        }
    }
}
