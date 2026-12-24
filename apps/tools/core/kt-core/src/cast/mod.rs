//! Casting to a television: DLNA and Chromecast, found, started and followed by one engine both shells use — the PC's
//! directly (desktop-tauri's castlink.rs), the phone's through kt-android's `cast.*` methods. The page asks with plain
//! JSON (`call`) and looks at `cast.status` once a second; one thread per casting talks to the television.
//!
//! The television fetches from `serve`: an address on the home network with a random word in it, that hands out only
//! what is being cast and closes with it. A Chromecast speaks TLS with a certificate it made itself, which nobody can
//! check (Google's own senders check a signature this app has no key for); the TLS is the shell's (`Host::dial`: the
//! PC's rustls) or a loopback tunnel (`cast.tls`: the phone's own SSLSocket), so this stays std only.

pub mod chromecast;
pub mod dlna;
pub mod find;
pub mod net;
pub mod serve;

use crate::vidjson::J;
use net::Url;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

// ---------- small JSON ----------

pub(crate) fn obj(v: &[(&str, J)]) -> J {
    J::Obj(v.iter().map(|(k, x)| (k.to_string(), x.clone())).collect())
}
pub(crate) fn arr(v: Vec<J>) -> J {
    J::Arr(v)
}
pub(crate) fn num(n: f64) -> J {
    J::num(n)
}
fn text(a: &J, k: &str) -> String {
    a.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
fn float(a: &J, k: &str) -> f64 {
    match a.get(k) {
        Some(J::Num(n, _)) if n.is_finite() => *n,
        _ => 0.0,
    }
}

// ---------- what the shell lends ----------

pub trait Wire: Read + Write + Send {}
impl<T: Read + Write + Send> Wire for T {}

type Dial = fn(SocketAddr) -> io::Result<Box<dyn Wire>>;
type Udp = fn(Ipv4Addr) -> io::Result<UdpSocket>;

pub struct Host {
    /// A TLS connection to a Chromecast; reading waits a short while at most (`READ_WAIT`).
    pub dial: Dial,
    /// A UDP socket whose multicasts leave by the network this address is on.
    pub udp: Udp,
    /// 32 random hex digits from the system.
    pub token: fn() -> Option<String>,
}
pub const READ_WAIT: Duration = Duration::from_millis(200);

static HOST: OnceLock<Host> = OnceLock::new();
static TUNNEL: Mutex<Option<(u16, String)>> = Mutex::new(None);

pub fn host(h: Host) {
    let _ = HOST.set(h);
}

fn udp(on: Ipv4Addr) -> io::Result<UdpSocket> {
    let s = match HOST.get() {
        Some(h) => (h.udp)(on)?,
        None => UdpSocket::bind((on, 0))?,
    };
    let _ = s.set_multicast_ttl_v4(4);
    Ok(s)
}

fn dial(host: &str, port: u16) -> io::Result<Box<dyn Wire>> {
    let a = Url { host: host.into(), port, path: "/".into() }.home_addr().ok_or(io::ErrorKind::InvalidInput)?;
    if let Some(h) = HOST.get() {
        return (h.dial)(a);
    }
    let (p, key) = TUNNEL.lock().unwrap().clone().ok_or(io::ErrorKind::Unsupported)?;
    let mut s = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, p).into(), Duration::from_secs(3))?;
    s.set_nodelay(true).ok();
    s.set_read_timeout(Some(Duration::from_secs(12)))?;
    s.set_write_timeout(Some(Duration::from_secs(8)))?;
    s.write_all(format!("{} {} {}\n", key, a.ip(), a.port()).as_bytes())?;
    // «+» once the television's own handshake is done.
    let mut b = [0u8; 1];
    s.read_exact(&mut b)?;
    if b[0] != b'+' {
        return Err(io::ErrorKind::ConnectionRefused.into());
    }
    s.set_read_timeout(Some(READ_WAIT))?;
    Ok(Box::new(s))
}

fn token() -> Result<String, String> {
    if let Some(h) = HOST.get() {
        return (h.token)().filter(|t| t.len() >= 32).ok_or_else(|| "no random bytes".to_string());
    }
    let mut b = [0u8; 16];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).map_err(|e| format!("no random bytes ({})", e))?;
    Ok(b.iter().map(|x| format!("{:02x}", x)).collect())
}

// ---------- the words ----------

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Dlna,
    Chromecast,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Device {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    pub model: String,
    pub maker: String,
    pub host: String,
    pub port: u16,
    pub av: String,
    pub av_type: String,
    pub rc: String,
    pub rc_type: String,
}

impl Device {
    fn json(&self) -> J {
        let k = if self.kind == Kind::Dlna { "dlna" } else { "chromecast" };
        obj(&[("id", J::s(&self.id)), ("kind", J::s(k)), ("name", J::s(&self.name)), ("model", J::s(&self.model)), ("maker", J::s(&self.maker)), ("host", J::s(&self.host)), ("port", num(self.port as f64)), ("av", J::s(&self.av)), ("avType", J::s(&self.av_type)), ("rc", J::s(&self.rc)), ("rcType", J::s(&self.rc_type))])
    }
    fn read(a: &J) -> Option<Device> {
        let port = float(a, "port");
        let kind = match text(a, "kind").as_str() {
            "dlna" => Kind::Dlna,
            "chromecast" => Kind::Chromecast,
            _ => return None,
        };
        let d = Device { id: text(a, "id"), kind, name: text(a, "name"), model: text(a, "model"), maker: text(a, "maker"), host: text(a, "host"), port: if (1.0..65536.0).contains(&port) { port as u16 } else { return None }, av: text(a, "av"), av_type: text(a, "avType"), rc: text(a, "rc"), rc_type: text(a, "rcType") };
        (!d.id.is_empty() && !d.host.is_empty()).then_some(d)
    }
    fn addr(&self) -> Option<Ipv4Addr> {
        match (Url { host: self.host.clone(), port: self.port, path: "/".into() }).home_addr()? {
            SocketAddr::V4(a) => Some(*a.ip()),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Sub {
    pub name: String,
    pub lang: String,
    pub srt_url: String,
    pub vtt_url: String,
}

/// A video as a television is told of it (every address one it can reach).
#[derive(Clone, Debug, Default)]
pub struct Media {
    pub url: String,
    pub name: String,
    pub mime: String,
    pub title: String,
    pub line: String,
    pub poster: String,
    pub dur: f64,
    pub subs: Vec<Sub>,
}

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum State {
    #[default]
    Idle,
    Buffering,
    Playing,
    Paused,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Fault {
    /// The television does not answer (off, or gone from the network).
    Lost,
    /// It said no: a format it cannot play, or a command it does not know.
    Refused,
    /// It took the video and never began.
    Slow,
    /// Stopped from here, or replaced by another video.
    Stopped,
}

#[derive(Clone, Debug, Default)]
pub struct Look {
    pub state: State,
    pub pos: Option<f64>,
    pub dur: Option<f64>,
    pub volume: Option<f64>,
    /// Why nothing plays, when the television says: to its end, or not.
    pub ended: Option<bool>,
    /// Someone else's video is on the screen.
    pub taken: bool,
}

pub trait Screen: Send {
    /// Puts a video on and returns once it plays; `wait` pauses, and says when to give up.
    fn load(&mut self, m: &Media, start: f64, sub: Option<usize>, wait: &mut dyn FnMut(u64) -> Result<(), Fault>) -> Result<(), Fault>;
    fn play(&mut self) -> Result<(), Fault>;
    fn pause(&mut self) -> Result<(), Fault>;
    fn seek(&mut self, to: f64) -> Result<(), Fault>;
    fn volume(&mut self, v: f64) -> Result<(), Fault>;
    /// Ok(false): only by loading again.
    fn sub(&mut self, m: &Media, i: Option<usize>) -> Result<bool, Fault>;
    fn look(&mut self) -> Result<Look, Fault>;
    fn stop(&mut self);
    fn has_volume(&self) -> bool;
}

// ---------- a casting ----------

struct Job {
    up: Url,
    name: String,
    mime: String,
    title: String,
    line: String,
    poster: String,
    dur: f64,
    start: f64,
    sub: Option<usize>,
    /// name, language, VTT, SRT
    subs: Vec<(String, String, String, String)>,
    generation: u64,
}

enum Cmd {
    Load(Box<Job>),
    Play,
    Pause,
    Seek(f64),
    Volume(f64),
    Sub(Option<usize>),
    Stop,
}

#[derive(Clone)]
struct Snap {
    state: &'static str,
    error: &'static str,
    item: u64,
    pos: f64,
    dur: f64,
    volume: Option<f64>,
    has_volume: bool,
    sub: Option<usize>,
    at: Instant,
    tag: String,
}

struct Session {
    n: u64,
    device: Device,
    tx: Mutex<Sender<Cmd>>,
    snap: Mutex<Snap>,
    /// Raised by every load and by stop: what is being waited for in an older one is given up.
    generation: AtomicU64,
    /// Told to stop: a load that comes now waits for its end and starts a casting of its own.
    ending: AtomicBool,
    done: AtomicBool,
}

static NOW: Mutex<Option<Arc<Session>>> = Mutex::new(None);
static COUNT: AtomicU64 = AtomicU64::new(0);

/// How long a television is kept waiting for the next episode (or a second try) before the address is closed.
const LINGER: Duration = Duration::from_secs(90);

fn worker(se: Arc<Session>, server: serve::Server, rx: Receiver<Cmd>) {
    let mut screen: Option<Box<dyn Screen>> = None;
    let mut media = Media::default();
    let mut looked = Instant::now();
    let mut fails = 0;
    let mut idle = 0;
    // (A jump: the television tells the old place for a moment.)
    let mut hold: Option<(f64, Instant)> = None;
    let mut quiet = Instant::now();
    // (What is being cast now, by its load's number: once a newer one was asked for, nothing more is said of this one.)
    let mine = std::cell::Cell::new(0u64);
    // (A Chromecast's connection dropped while it played: where to go on from, and when that was last done.)
    let mut redo: Option<(f64, Option<usize>)> = None;
    let mut redone: Option<Instant> = None;
    let set = |f: &mut dyn FnMut(&mut Snap)| {
        let mut s = se.snap.lock().unwrap();
        if se.generation.load(Ordering::SeqCst) == mine.get() {
            f(&mut s);
        }
    };
    let playing = |s: &str| matches!(s, "playing" | "paused" | "buffering");
    let ready = Duration::from_millis(1000);
    loop {
        let cmd = match rx.recv_timeout(Duration::from_millis(60)) {
            Ok(c) => Some(c),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => Some(Cmd::Stop),
        };
        let before = se.snap.lock().unwrap().clone();
        let mut again: Option<(f64, Option<usize>, u64)> = redo.take().map(|(at, sub)| (at, sub, mine.get()));
        match cmd {
            Some(Cmd::Stop) => {
                if let Some(s) = screen.as_mut() {
                    s.stop();
                }
                se.snap.lock().unwrap().state = "stopped";
                break;
            }
            Some(Cmd::Load(j)) => {
                let item = before.item + 1;
                mine.set(j.generation);
                let g = server.offer(item, j.up.clone(), &j.name, &j.mime, j.subs.iter().map(|s| (s.2.clone(), s.3.clone())).collect());
                // (What it is, by its first bytes: an address says little, and a wrong name is refused by many.)
                let real = serve::kind_of(&j.up, &|| se.generation.load(Ordering::SeqCst) != j.generation);
                media = Media { url: g.url, name: j.name.clone(), mime: real.clone().ok().flatten().unwrap_or_else(|| j.mime.clone()), title: j.title.clone(), line: j.line.clone(), poster: j.poster.clone(), dur: j.dur, subs: j.subs.iter().zip(g.subs).map(|(s, u)| Sub { name: s.0.clone(), lang: s.1.clone(), vtt_url: u.0, srt_url: u.1 }).collect() };
                set(&mut |x| {
                    x.item = item;
                    x.dur = j.dur;
                });
                if real.is_err() {
                    server.nothing();
                    quiet = Instant::now();
                    set(&mut |x| {
                        x.state = "error";
                        x.error = "source";
                    });
                    continue;
                }
                server.is(&media.mime);
                again = Some((j.start, j.sub, j.generation));
            }
            Some(Cmd::Sub(i)) if playing(before.state) => {
                let i = i.filter(|i| *i < media.subs.len());
                let r = screen.as_mut().map(|s| s.sub(&media, i));
                if matches!(r, Some(Ok(false))) {
                    again = Some((place(&before), i, mine.get()));
                } else if matches!(r, Some(Ok(true))) {
                    set(&mut |x| x.sub = i);
                }
            }
            Some(Cmd::Play) if playing(before.state) => {
                if screen.as_mut().is_some_and(|s| s.play().is_ok()) {
                    set(&mut |x| {
                        x.state = "playing";
                        x.at = Instant::now();
                    });
                }
            }
            Some(Cmd::Pause) if playing(before.state) => {
                if screen.as_mut().is_some_and(|s| s.pause().is_ok()) {
                    let p = place(&before);
                    set(&mut |x| {
                        x.state = "paused";
                        x.pos = p;
                    });
                }
            }
            Some(Cmd::Seek(t)) if playing(before.state) => {
                let t = if before.dur > 0.0 { t.clamp(0.0, (before.dur - 1.0).max(0.0)) } else { t.max(0.0) };
                if screen.as_mut().is_some_and(|s| s.seek(t).is_ok()) {
                    hold = Some((t, Instant::now()));
                    set(&mut |x| {
                        x.pos = t;
                        x.at = Instant::now();
                    });
                }
            }
            Some(Cmd::Volume(v)) => {
                if screen.as_mut().is_some_and(|s| s.volume(v).is_ok()) {
                    set(&mut |x| x.volume = Some(v.clamp(0.0, 1.0)));
                }
            }
            _ => {}
        }
        if let Some((start, sub, generation)) = again {
            server.shows(sub);
            set(&mut |x| {
                x.state = "loading";
                x.error = "";
                x.pos = start;
                x.sub = sub;
            });
            let mut wait = |ms: u64| -> Result<(), Fault> {
                let end = Instant::now() + Duration::from_millis(ms);
                loop {
                    if se.generation.load(Ordering::SeqCst) != generation {
                        return Err(Fault::Stopped);
                    }
                    let left = end.saturating_duration_since(Instant::now());
                    if left.is_zero() {
                        return Ok(());
                    }
                    std::thread::sleep(left.min(Duration::from_millis(50)));
                }
            };
            // (A lost Chromecast connection is opened again; a DLNA television has none.)
            // (It hangs up on who says nothing, as while a torrent's first bytes were waited for: then once more, anew.)
            let mut stale = screen.is_some() && se.device.kind == Kind::Chromecast;
            let r = loop {
                let r = match screen.take().map(Ok).unwrap_or_else(|| new_screen(&se.device)) {
                    Ok(mut s) => {
                        let r = wait(0).and_then(|_| s.load(&media, start, sub, &mut wait));
                        set(&mut |x| x.has_volume = s.has_volume());
                        if r != Err(Fault::Lost) {
                            screen = Some(s);
                        }
                        r
                    }
                    Err(e) => Err(e),
                };
                if r != Err(Fault::Lost) || !std::mem::take(&mut stale) {
                    break r;
                }
            };
            fails = 0;
            idle = 0;
            hold = None;
            quiet = Instant::now();
            match r {
                Ok(()) => set(&mut |x| {
                    x.state = "playing";
                    x.at = Instant::now();
                }),
                Err(Fault::Stopped) => continue,
                Err(f) => {
                    let e = match f {
                        Fault::Lost => "lost",
                        // It never came for the file: a firewall, or a guest network that keeps devices apart.
                        _ if !server.asked() => "unreached",
                        Fault::Slow => "slow",
                        _ => "refused",
                    };
                    if let Some(s) = screen.as_mut() {
                        s.stop();
                    }
                    // (A receiver told to stop is closed: a second try starts from nothing.)
                    screen = None;
                    server.nothing();
                    set(&mut |x| {
                        x.state = "error";
                        x.error = e;
                    });
                    continue;
                }
            }
        }
        let now = se.snap.lock().unwrap().state;
        if !playing(now) {
            if quiet.elapsed() > LINGER {
                if let Some(s) = screen.as_mut() {
                    s.stop();
                }
                break;
            }
            // (Keeps a Chromecast's connection answered while the next episode is found.)
            if se.device.kind == Kind::Chromecast && screen.as_mut().is_some_and(|s| matches!(s.look(), Err(Fault::Lost))) {
                screen = None;
            }
            continue;
        }
        if se.device.kind == Kind::Dlna && looked.elapsed() < ready {
            continue;
        }
        looked = Instant::now();
        let Some(s) = screen.as_mut() else { continue };
        match s.look() {
            Ok(l) => {
                fails = 0;
                let stay = match (&hold, l.pos) {
                    (Some((t, at)), Some(p)) => at.elapsed() < Duration::from_secs(4) && (p - t).abs() > 8.0,
                    _ => false,
                };
                if !stay {
                    hold = None;
                }
                idle = if l.state == State::Idle { idle + 1 } else { 0 };
                let mut over = None;
                set(&mut |x| {
                    x.volume = l.volume.or(x.volume);
                    if let Some(d) = l.dur {
                        x.dur = d;
                    }
                    if l.state != State::Idle {
                        x.state = match l.state {
                            State::Playing => "playing",
                            State::Paused => "paused",
                            _ => "buffering",
                        };
                        if let Some(p) = l.pos.filter(|p| !stay && (l.state != State::Buffering || *p > 0.0)) {
                            x.pos = p;
                            x.at = Instant::now();
                        }
                    } else if idle >= 2 || l.ended.is_some() || l.taken {
                        let end = x.dur > 0.0 && place(x) >= x.dur - (x.dur * 0.03).clamp(3.0, 12.0);
                        over = Some(if l.taken { false } else { l.ended.unwrap_or(false) || end });
                    }
                });
                if let Some(end) = over {
                    server.nothing();
                    quiet = Instant::now();
                    let taken = l.taken;
                    set(&mut |x| {
                        x.pos = if end && x.dur > 0.0 { x.dur } else { x.pos };
                        x.state = if end { "ended" } else { "stopped" };
                    });
                    if !end {
                        // (Stopped with the television's own remote, or another phone's video: left as it is.)
                        if !taken {
                            s.stop();
                        }
                        break;
                    }
                }
            }
            // (The connection dropped, not the television: it plays on. Joined again by itself, once in half a minute.)
            Err(Fault::Lost) if se.device.kind == Kind::Chromecast && now != "paused" && redone.is_none_or(|t| t.elapsed() > Duration::from_secs(30)) => {
                redone = Some(Instant::now());
                screen = None;
                let x = se.snap.lock().unwrap();
                redo = Some((place(&x), x.sub));
            }
            Err(f) => {
                fails += 1;
                if f == Fault::Refused || fails >= if se.device.kind == Kind::Dlna { 4 } else { 1 } {
                    screen = None;
                    server.nothing();
                    quiet = Instant::now();
                    set(&mut |x| {
                        x.pos = place(x);
                        x.state = "error";
                        x.error = if f == Fault::Refused { "refused" } else { "lost" };
                    });
                }
            }
        }
    }
    drop(server);
    se.done.store(true, Ordering::SeqCst);
}

fn new_screen(d: &Device) -> Result<Box<dyn Screen>, Fault> {
    Ok(match d.kind {
        Kind::Dlna => Box::new(dlna::Tv::new(d)?),
        Kind::Chromecast => Box::new(chromecast::Cast::new(d)?),
    })
}

/// Where the video is now: the last place told, and the time since while it plays.
fn place(s: &Snap) -> f64 {
    let p = s.pos + if s.state == "playing" { s.at.elapsed().as_secs_f64().min(4.0) } else { 0.0 };
    if s.dur > 0.0 {
        p.min(s.dur)
    } else {
        p
    }
}

fn status(se: Option<&Arc<Session>>) -> J {
    let Some(se) = se else { return obj(&[("open", J::Bool(false))]) };
    let s = se.snap.lock().unwrap().clone();
    let open = !se.done.load(Ordering::SeqCst);
    obj(&[("open", J::Bool(open)), ("session", num(se.n as f64)), ("item", num(s.item as f64)), ("state", J::s(s.state)), ("error", J::s(s.error)), ("pos", num(place(&s))), ("dur", num(s.dur)), ("volume", s.volume.map(num).unwrap_or(J::Null)), ("hasVolume", J::Bool(s.has_volume)), ("sub", num(s.sub.map(|i| i as f64).unwrap_or(-1.0))), ("device", se.device.json()), ("tag", J::s(&s.tag))])
}

fn give_up(se: &Arc<Session>, wait: Duration) {
    se.ending.store(true, Ordering::SeqCst);
    se.generation.fetch_add(1, Ordering::SeqCst);
    let _ = se.tx.lock().unwrap().send(Cmd::Stop);
    let end = Instant::now() + wait;
    while !se.done.load(Ordering::SeqCst) && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn load(a: &J) -> Result<J, String> {
    let device = a.get("device").and_then(Device::read).ok_or("args: «device»")?;
    // Only this device's own loopback server is handed on (the page opens a relay there first).
    let up = Url::parse(&text(a, "url")).filter(|u| u.host == "127.0.0.1" || u.host == "localhost").ok_or("args: «url» is not this device's own")?;
    let tv = device.addr().ok_or("lost")?;
    let subs: Vec<_> = a.get("subs").and_then(|x| x.as_arr()).map(|v| v.iter().take(40).map(|s| (text(s, "name"), text(s, "lang"), text(s, "vtt"), text(s, "srt"))).collect()).unwrap_or_default();
    let poster = Some(text(a, "poster")).filter(|p| p.starts_with("http://") || p.starts_with("https://")).unwrap_or_default();
    let mime = Some(text(a, "mime")).filter(|m| m.contains('/') && !m.contains(|c: char| c.is_control() || c.is_whitespace())).unwrap_or_else(|| "video/mp4".into());
    let sub = a.get("sub").map(|x| x.number()).filter(|n| *n >= 0.0 && (*n as usize) < subs.len()).map(|n| n as usize);
    let mut g = NOW.lock().unwrap();
    let old = g.clone().filter(|s| !s.done.load(Ordering::SeqCst));
    let one = old.as_ref().is_some_and(|s| s.device.id == device.id && s.device.host == device.host && s.device.av == device.av);
    let same = one && old.as_ref().is_some_and(|s| !s.ending.load(Ordering::SeqCst));
    if let (Some(o), false) = (&old, same) {
        // (The same television, being stopped just now: its «stop» must not come after the new video.)
        give_up(o, Duration::from_secs(if one { 10 } else { 4 }));
    }
    let se = match old.filter(|_| same) {
        Some(s) => s,
        None => {
            let here = net::toward(tv).ok_or("no-network")?;
            let server = serve::Server::open(here, token()?).map_err(|e| format!("no-network ({})", e))?;
            let (tx, rx) = channel();
            let se = Arc::new(Session { n: COUNT.fetch_add(1, Ordering::SeqCst) + 1, device, tx: Mutex::new(tx), snap: Mutex::new(Snap { state: "loading", error: "", item: 0, pos: 0.0, dur: 0.0, volume: None, has_volume: false, sub: None, at: Instant::now(), tag: String::new() }), generation: AtomicU64::new(0), ending: AtomicBool::new(false), done: AtomicBool::new(false) });
            let s = se.clone();
            std::thread::Builder::new().name("kt-cast".into()).spawn(move || worker(s, server, rx)).map_err(|e| e.to_string())?;
            *g = Some(se.clone());
            se
        }
    };
    let generation = se.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let start = float(a, "start").max(0.0);
    let dur = float(a, "dur").max(0.0);
    {
        let mut s = se.snap.lock().unwrap();
        s.state = "loading";
        s.error = "";
        s.pos = start;
        s.dur = dur;
        s.tag = text(a, "tag");
    }
    let job = Job { up, name: text(a, "name"), mime, title: text(a, "title"), line: text(a, "line"), poster, dur, start, sub, subs, generation };
    se.tx.lock().unwrap().send(Cmd::Load(Box::new(job))).map_err(|_| "closed")?;
    Ok(status(Some(&se)))
}

// ---------- finding ----------

struct Finder {
    running: bool,
    found: Vec<(Device, u64)>,
    round: u64,
}
static FOUND: Mutex<Finder> = Mutex::new(Finder { running: false, found: Vec::new(), round: 0 });

fn find(a: &J) -> J {
    let mut f = FOUND.lock().unwrap();
    if a.get("again").is_some_and(|x| x.truthy()) && !f.running {
        f.running = true;
        f.round += 1;
        let round = f.round;
        let ms = float(a, "ms").clamp(500.0, 15000.0);
        let ips = |k: &str| a.get(k).and_then(|x| x.as_arr()).map(|v| v.iter().filter_map(|x| x.as_str()).map(|s| s.to_string()).collect::<Vec<_>>()).unwrap_or_default();
        let given: Vec<Ipv4Addr> = ips("ifs").iter().filter_map(|s| s.parse().ok()).collect();
        let places = |k: &str| ips(k).iter().filter_map(|s| s.parse::<SocketAddrV4>().ok()).filter(|x| net::is_home(&(*x.ip()).into())).collect();
        let extra = find::Extra { ssdp: places("ssdp"), mdns: places("mdns") };
        std::thread::spawn(move || {
            find::search(Duration::from_millis(ms as u64), &given, &extra, &mut |d| {
                let mut f = FOUND.lock().unwrap();
                match f.found.iter().position(|(x, _)| x.id == d.id) {
                    Some(i) => f.found[i] = (d, round),
                    None if f.found.len() < 60 => f.found.push((d, round)),
                    None => {}
                }
            });
            let mut f = FOUND.lock().unwrap();
            // (What did not answer this time is off.)
            f.found.retain(|(_, r)| *r == round);
            f.running = false;
        });
    }
    // A television that is both answers twice: its Chromecast half is the better player, so its other half is left out.
    let cc: Vec<&Device> = f.found.iter().map(|x| &x.0).filter(|d| d.kind == Kind::Chromecast).collect();
    let v: Vec<J> = f.found.iter().map(|x| &x.0).filter(|d| d.kind == Kind::Chromecast || !cc.iter().any(|c| c.host == d.host)).map(|d| d.json()).collect();
    obj(&[("searching", J::Bool(f.running)), ("devices", arr(v))])
}

/// The page's one door: `cast.find`, `cast.load`, `cast.play`, `cast.pause`, `cast.seek`, `cast.volume`, `cast.sub`,
/// `cast.stop`, `cast.status` (and `cast.tls`, the phone's shell's own).
pub fn call(m: &str, a: &J) -> Result<J, String> {
    let now = || NOW.lock().unwrap().clone();
    let tell = |c: Cmd| -> Result<J, String> {
        let se = now().filter(|s| !s.done.load(Ordering::SeqCst)).ok_or("closed")?;
        se.tx.lock().unwrap().send(c).map_err(|_| "closed")?;
        Ok(status(Some(&se)))
    };
    match m {
        "cast.find" => Ok(find(a)),
        "cast.load" => load(a),
        "cast.status" => Ok(status(now().as_ref())),
        "cast.play" => tell(Cmd::Play),
        "cast.pause" => tell(Cmd::Pause),
        "cast.seek" => tell(Cmd::Seek(float(a, "to"))),
        "cast.volume" => tell(Cmd::Volume(float(a, "to"))),
        "cast.sub" => tell(Cmd::Sub(a.get("i").map(|x| x.number()).filter(|n| *n >= 0.0).map(|n| n as usize))),
        "cast.stop" => {
            let se = now();
            if let Some(s) = se.as_ref().filter(|s| !s.done.load(Ordering::SeqCst)) {
                give_up(s, Duration::from_secs(4));
            }
            Ok(status(se.as_ref()))
        }
        "cast.tls" => {
            let (port, key) = (float(a, "port"), text(a, "key"));
            *TUNNEL.lock().unwrap() = ((1.0..65536.0).contains(&port) && key.len() >= 16).then_some((port as u16, key));
            Ok(J::Bool(true))
        }
        _ => Err(format!("no such method: {}", m)),
    }
}

#[cfg(test)]
mod tests;
