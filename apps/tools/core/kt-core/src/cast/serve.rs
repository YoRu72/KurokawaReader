//! The address a television fetches from: open on the home network only while something is being cast, behind a random
//! word, and able to hand out that one video (with the parts its playlist names) and its subtitles — nothing else. The
//! bytes come from this device's own loopback server (the relay the page opened for this video), so files, torrents,
//! sources with headers and HLS all come through the code that already plays them. No address is ever taken from a
//! request: a part is a number, given out when the playlist naming it was sent.

use super::dlna::FEATURES;
use super::net::{self, header, head_lines, read_head, Url};
use std::collections::HashMap;
use std::io::{self, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const PARTS: usize = 200_000;
const LIST: usize = 16 << 20;
const AT_ONCE: usize = 32;
const HLS: &str = "application/vnd.apple.mpegurl";

/// What is on offer now.
struct Item {
    n: u64,
    up: Url,
    mime: String,
    /// VTT and SRT of each subtitle.
    subs: Vec<(String, String)>,
    /// The one on the screen.
    shown: Option<usize>,
    parts: Vec<Url>,
    ids: HashMap<String, usize>,
}

struct Inner {
    gone: AtomicBool,
    token: String,
    at: String,
    item: Mutex<Option<Item>>,
    busy: AtomicUsize,
    /// Whether the television came for the video at all (else a firewall or another network is in the way).
    asked: AtomicBool,
}

pub struct Server {
    inner: Arc<Inner>,
}

/// The video's address and each subtitle's (VTT, SRT).
pub struct Given {
    pub url: String,
    pub subs: Vec<(String, String)>,
}

impl Server {
    pub fn open(on: Ipv4Addr, token: String) -> io::Result<Server> {
        let l = TcpListener::bind((on, 0))?;
        l.set_nonblocking(true)?;
        let at = format!("http://{}:{}", on, l.local_addr()?.port());
        let inner = Arc::new(Inner { gone: AtomicBool::new(false), token, at, item: Mutex::new(None), busy: AtomicUsize::new(0), asked: AtomicBool::new(false) });
        let i = inner.clone();
        std::thread::spawn(move || {
            while !i.gone.load(Ordering::SeqCst) {
                match l.accept() {
                    Ok((s, from)) => {
                        if !net::is_home(&from.ip()) || i.busy.load(Ordering::SeqCst) >= AT_ONCE {
                            continue;
                        }
                        i.busy.fetch_add(1, Ordering::SeqCst);
                        let i = i.clone();
                        std::thread::spawn(move || {
                            let _ = answer(&i, s, from);
                            i.busy.fetch_sub(1, Ordering::SeqCst);
                        });
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(40)),
                }
            }
        });
        Ok(Server { inner })
    }

    /// Puts a video on offer; the one before it is no longer.
    pub fn offer(&self, n: u64, up: Url, name: &str, mime: &str, subs: Vec<(String, String)>) -> Given {
        let base = format!("{}/{}/{}", self.inner.at, self.inner.token, n);
        let given = Given { url: format!("{}/v/{}", base, safe_name(name)), subs: (0..subs.len()).map(|i| (format!("{}/s/{}.vtt", base, i), format!("{}/s/{}.srt", base, i))).collect() };
        self.inner.asked.store(false, Ordering::SeqCst);
        *self.inner.item.lock().unwrap() = Some(Item { n, up, mime: mime.to_string(), subs, shown: None, parts: Vec::new(), ids: HashMap::new() });
        given
    }

    /// The kind of the video on offer, once its first bytes told it.
    pub fn is(&self, mime: &str) {
        if let Some(it) = self.inner.item.lock().unwrap().as_mut() {
            it.mime = mime.to_string();
        }
    }

    /// The subtitle to show: a Samsung television asks for it beside the video, and shows whichever it is told.
    pub fn shows(&self, sub: Option<usize>) {
        if let Some(it) = self.inner.item.lock().unwrap().as_mut() {
            it.shown = sub.filter(|i| *i < it.subs.len());
        }
    }

    pub fn nothing(&self) {
        *self.inner.item.lock().unwrap() = None;
    }

    pub fn asked(&self) -> bool {
        self.inner.asked.load(Ordering::SeqCst)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.nothing();
        self.inner.gone.store(true, Ordering::SeqCst);
    }
}

/// What a video is by its first bytes: Ok(None) when they say nothing known; Err when the video itself does not open
/// (its source is gone, a torrent gives no data).
pub fn kind_of(up: &Url, stop: &dyn Fn() -> bool) -> Result<Option<String>, ()> {
    let end = Instant::now() + Duration::from_secs(45);
    let addr: SocketAddr = (Ipv4Addr::LOCALHOST, up.port).into();
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(5)).map_err(|_| ())?;
    s.write_all(format!("GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nRange: bytes=0-1023\r\nConnection: close\r\n\r\n", up.path, up.port).as_bytes()).map_err(|_| ())?;
    s.set_read_timeout(Some(Duration::from_millis(300))).map_err(|_| ())?;
    let mut got = Vec::new();
    let mut b = [0u8; 4096];
    let mut body = None;
    loop {
        if body.is_none() {
            if let Some(i) = got.windows(4).position(|w: &[u8]| w == b"\r\n\r\n") {
                let head = String::from_utf8_lossy(&got[..i]).into_owned();
                if !head.split_whitespace().nth(1).is_some_and(|c| c.starts_with('2')) {
                    return Err(());
                }
                let h = head_lines(&head);
                if header(&h, "content-type").is_some_and(|t| t.to_ascii_lowercase().contains("mpegurl")) {
                    return Ok(Some(HLS.to_string()));
                }
                body = Some(i + 4);
            }
        }
        if let Some(i) = body {
            if got.len() - i >= 1024 {
                return Ok(sniff(&got[i..]).map(|x| x.to_string()));
            }
        }
        if stop() {
            return Ok(None);
        }
        if Instant::now() > end || got.len() > 80 << 10 {
            return Err(());
        }
        match s.read(&mut b) {
            Ok(0) => return body.filter(|i| got.len() > *i).map(|i| sniff(&got[i..]).map(|x| x.to_string())).ok_or(()),
            Ok(n) => got.extend_from_slice(&b[..n]),
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => {}
            Err(_) => return Err(()),
        }
    }
}

pub fn sniff(b: &[u8]) -> Option<&'static str> {
    let has = |at: usize, w: &[u8]| b.get(at..at + w.len()) == Some(w);
    if has(0, &[0x1a, 0x45, 0xdf, 0xa3]) {
        return Some(if b[..b.len().min(80)].windows(4).any(|w| w == b"webm") { "video/webm" } else { "video/x-matroska" });
    }
    if has(4, b"ftypM4A") || has(4, b"ftypM4B") {
        return Some("audio/mp4");
    }
    if has(4, b"ftyp") || has(4, b"moov") || has(4, b"styp") {
        return Some("video/mp4");
    }
    if b.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(b).starts_with(b"#EXTM3U") {
        return Some(HLS);
    }
    if has(0, b"RIFF") && has(8, b"AVI ") {
        return Some("video/x-msvideo");
    }
    if has(0, &[0, 0, 1, 0xba]) || (has(0, &[0x47]) && has(188, &[0x47])) || (has(4, &[0x47]) && has(196, &[0x47])) {
        return Some("video/mpeg");
    }
    // (A song opened while something is cast goes there too.)
    if has(0, b"ID3") || (b.len() > 2 && b[0] == 0xff && b[1] & 0xe6 == 0xe2) {
        return Some("audio/mpeg");
    }
    if b.len() > 2 && b[0] == 0xff && b[1] & 0xf6 == 0xf0 {
        return Some("audio/aac");
    }
    if has(0, b"fLaC") {
        return Some("audio/flac");
    }
    if has(0, b"RIFF") && has(8, b"WAVE") {
        return Some("audio/wav");
    }
    if has(0, b"OggS") {
        return Some(if b[..b.len().min(80)].windows(6).any(|w| w == b"theora") { "video/ogg" } else { "audio/ogg" });
    }
    has(0, b"FLV").then_some("video/x-flv")
}

/// A file's name as the last piece of an address (letters of any script percent-encoded).
fn safe_name(n: &str) -> String {
    let n: String = n.chars().filter(|c| !c.is_control() && !"/\\?#".contains(*c)).take(80).collect();
    let n = if n.trim().is_empty() { "video".to_string() } else { n };
    n.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{:02X}", b) }).collect()
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |x, (p, q)| x | (p ^ q)) == 0
}

/// Only the page a Chromecast plays in may read an answer from a page (it asks so when a subtitle goes along): Google's
/// receiver, served from gstatic.com. A DLNA television is not a page and needs none.
fn cors(h: &[(String, String)]) -> String {
    match header(h, "origin").filter(|o| receiver(o)) {
        Some(o) => format!("Access-Control-Allow-Origin: {}\r\nVary: Origin\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n", o),
        None => String::new(),
    }
}
pub(super) fn receiver(origin: &str) -> bool {
    match origin.strip_prefix("https://") {
        Some(host) => host == "gstatic.com" || (host.ends_with(".gstatic.com") && host.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')),
        None => false,
    }
}

fn short(s: &mut TcpStream, status: &str, more: &str, body: &[u8], head: bool) -> io::Result<()> {
    let h = format!("HTTP/1.1 {}\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n", status, body.len(), more);
    s.write_all(h.as_bytes())?;
    if !head {
        s.write_all(body)?;
    }
    s.flush()
}

enum Want {
    Media(Url, String),
    Part(Url),
    Text(String, &'static str),
}

fn answer(i: &Inner, mut s: TcpStream, _from: SocketAddr) -> io::Result<()> {
    s.set_nonblocking(false)?;
    s.set_nodelay(true).ok();
    s.set_read_timeout(Some(Duration::from_secs(15)))?;
    s.set_write_timeout(Some(Duration::from_secs(15)))?;
    let (head, _) = read_head(&mut s, 32 << 10)?;
    let mut first = head.split_whitespace();
    let (method, target) = (first.next().unwrap_or("").to_string(), first.next().unwrap_or("").to_string());
    // (Some televisions ask with the whole address.)
    let path = Url::parse(&target).map(|u| u.path).unwrap_or(target);
    let h = head_lines(&head);
    let p: Vec<&str> = path.split('?').next().unwrap_or("").split('/').collect(); // ["", token, n, kind, which…]
    if p.len() < 5 || !same(p[1], &i.token) {
        return short(&mut s, "403 Forbidden", "", b"", false);
    }
    let is_head = method == "HEAD";
    match method.as_str() {
        "GET" | "HEAD" => {}
        "OPTIONS" => {
            let c = cors(&h);
            let more = if c.is_empty() { c } else { c + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Max-Age: 600\r\n" };
            return short(&mut s, "204 No Content", &more, b"", false);
        }
        _ => return short(&mut s, "405 Method Not Allowed", "", b"", false),
    }
    let (want, caption) = {
        let g = i.item.lock().unwrap();
        let it = g.as_ref().filter(|it| it.n.to_string() == p[2]);
        let caption = it.and_then(|it| it.shown.map(|k| format!("{}/{}/{}/s/{}.srt", i.at, i.token, it.n, k)));
        let w = it.and_then(|it| match p[3] {
            "v" => Some(Want::Media(it.up.clone(), it.mime.clone())),
            "u" => it.parts.get(p[4].parse::<usize>().ok()?).cloned().map(Want::Part),
            "s" => {
                let (k, ext) = p[4].split_once('.')?;
                let t = it.subs.get(k.parse::<usize>().ok()?)?;
                match ext {
                    "vtt" => Some(Want::Text(t.0.clone(), "text/vtt")),
                    "srt" => Some(Want::Text(t.1.clone(), "application/x-subrip")),
                    _ => None,
                }
            }
            _ => None,
        });
        (w, caption)
    };
    match want {
        None => short(&mut s, "404 Not Found", "", b"", is_head),
        Some(Want::Text(t, mime)) => short(&mut s, "200 OK", &format!("Content-Type: {}; charset=utf-8\r\nCache-Control: no-store\r\n{}", mime, cors(&h)), t.as_bytes(), is_head),
        Some(Want::Media(u, mime)) => {
            i.asked.store(true, Ordering::SeqCst);
            // (Samsung asks for the subtitle's address beside the video; none is named when none is shown.)
            let cap = if header(&h, "getCaptionInfo.sec").is_some() { caption.map(|c| format!("CaptionInfo.sec: {}\r\n", c)).unwrap_or_default() } else { String::new() };
            pass(i, &mut s, &u, Some(&mime), &h, is_head, &cap)
        }
        Some(Want::Part(u)) => pass(i, &mut s, &u, None, &h, is_head, ""),
    }
}

/// The loopback server's answer handed on, a playlist's addresses made ours on the way.
fn pass(i: &Inner, s: &mut TcpStream, up: &Url, mime: Option<&str>, h: &[(String, String)], is_head: bool, more: &str) -> io::Result<()> {
    let addr: SocketAddr = (Ipv4Addr::LOCALHOST, up.port).into();
    let mut u = match TcpStream::connect_timeout(&addr, Duration::from_secs(5)) {
        Ok(u) => u,
        Err(_) => return short(s, "502 Bad Gateway", "", b"", is_head),
    };
    let mut q = format!("{} {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n", if is_head { "HEAD" } else { "GET" }, up.path, up.port);
    if let Some(r) = header(h, "range").filter(|r| r.len() < 100 && r.starts_with("bytes=")) {
        q.push_str(&format!("Range: {}\r\n", r));
    }
    q.push_str("\r\n");
    u.write_all(q.as_bytes())?;
    u.set_read_timeout(Some(Duration::from_millis(1000)))?;
    let mut src = Patient { s: u, i, end: Duration::from_secs(120) };
    let (head, mut got) = match read_head(&mut src, 64 << 10) {
        Ok(x) => x,
        Err(_) => return short(s, "502 Bad Gateway", "", b"", is_head),
    };
    let status = head.lines().next().and_then(|l| l.split_once(' ')).map(|x| x.1.trim().to_string()).unwrap_or_default();
    let uh = head_lines(&head);
    let ok = status.starts_with('2');
    let ty = header(&uh, "content-type").unwrap_or("").to_string();
    let list = ok && (ty.to_ascii_lowercase().contains("mpegurl") || (mime == Some(HLS) && !ty.starts_with("video/")));
    if list {
        if is_head {
            return write_all(i, s, format!("HTTP/1.1 200 OK\r\nContent-Type: {}\r\n{}Cache-Control: no-store\r\nConnection: close\r\n\r\n", HLS, cors(h)).as_bytes());
        }
        let mut b = [0u8; 16384];
        loop {
            match src.read(&mut b) {
                Ok(0) | Err(_) => break,
                Ok(n) => got.extend_from_slice(&b[..n]),
            }
            if got.len() > LIST {
                return short(s, "502 Bad Gateway", "", b"", false);
            }
        }
        let body = rewrite(i, up, &String::from_utf8_lossy(&got));
        return short(s, "200 OK", &format!("Content-Type: {}\r\nCache-Control: no-store\r\n{}", HLS, cors(h)), body.as_bytes(), false);
    }
    let mut o = format!("HTTP/1.1 {}\r\n", if status.is_empty() { "502 Bad Gateway" } else { &status });
    for k in ["Content-Length", "Content-Range", "Accept-Ranges", "Transfer-Encoding", "Last-Modified"] {
        if let Some(v) = header(&uh, k) {
            o.push_str(&format!("{}: {}\r\n", k, v));
        }
    }
    let ty = match mime {
        Some(m) if ok => m.to_string(),
        _ => ty,
    };
    if !ty.is_empty() {
        o.push_str(&format!("Content-Type: {}\r\n", ty));
    }
    if mime.is_some() && ok {
        let mode = header(h, "transferMode.dlna.org").filter(|m| ["Streaming", "Interactive", "Background"].contains(m)).unwrap_or("Streaming");
        o.push_str(&format!("transferMode.dlna.org: {}\r\ncontentFeatures.dlna.org: {}\r\n{}", mode, FEATURES, more));
    }
    o.push_str(&cors(h));
    o.push_str("Connection: close\r\n\r\n");
    write_all(i, s, o.as_bytes())?;
    if is_head {
        return Ok(());
    }
    s.set_write_timeout(Some(Duration::from_millis(1000)))?;
    write_all(i, s, &got)?;
    let mut b = vec![0u8; 1 << 16];
    loop {
        match src.read(&mut b)? {
            0 => return s.flush(),
            n => write_all(i, s, &b[..n])?,
        }
    }
}

/// The loopback answer, waited for as long as a torrent needs — but not past the end of the casting.
struct Patient<'a> {
    s: TcpStream,
    i: &'a Inner,
    end: Duration,
}

impl Read for Patient<'_> {
    fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
        let from = Instant::now();
        loop {
            if self.i.gone.load(Ordering::SeqCst) {
                return Err(ErrorKind::ConnectionAborted.into());
            }
            match self.s.read(b) {
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) && from.elapsed() < self.end => {}
                r => return r,
            }
        }
    }
}

/// A paused television reads nothing for minutes: waited for, until the casting ends.
fn write_all(i: &Inner, s: &mut TcpStream, mut b: &[u8]) -> io::Result<()> {
    while !b.is_empty() {
        if i.gone.load(Ordering::SeqCst) {
            return Err(ErrorKind::ConnectionAborted.into());
        }
        match s.write(b) {
            Ok(0) => return Err(ErrorKind::WriteZero.into()),
            Ok(n) => b = &b[n..],
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => {}
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

fn rewrite(i: &Inner, base: &Url, text: &str) -> String {
    let mut g = i.item.lock().unwrap();
    let Some(it) = g.as_mut() else { return String::new() };
    let pre = format!("{}/{}/{}/u/", i.at, i.token, it.n);
    let mut give = |u: &str| -> String {
        let loops = |x: &Url| x.host == "127.0.0.1" || x.host == "localhost";
        // (An address that is not this device's own — the relay has already replaced those it serves — stays as it is.)
        let Some(t) = base.join(u).filter(|x| loops(x) && loops(base) && x.port == base.port) else { return u.to_string() };
        let key = t.text();
        let n = match it.ids.get(&key) {
            Some(n) => *n,
            None if it.parts.len() >= PARTS => return String::new(),
            None => {
                it.parts.push(t);
                it.ids.insert(key, it.parts.len() - 1);
                it.parts.len() - 1
            }
        };
        format!("{}{}", pre, n)
    };
    let mut o = String::with_capacity(text.len() + 256);
    for l in text.lines() {
        let t = l.trim();
        if t.is_empty() {
        } else if t.starts_with('#') {
            let mut r = l;
            while let Some(k) = r.find("URI=\"") {
                let (a, b) = r.split_at(k + 5);
                o.push_str(a);
                let e = b.find('"').unwrap_or(b.len());
                o.push_str(&give(&b[..e]));
                r = &b[e..];
            }
            o.push_str(r);
        } else {
            o.push_str(&give(t));
        }
        o.push('\n');
    }
    o
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufRead;

    /// A loopback server like the app's relay: a file with ranges, and a playlist.
    fn relay() -> u16 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for c in l.incoming().flatten() {
                std::thread::spawn(move || {
                    let mut c = c;
                    let (h, _) = read_head(&mut c, 9999).unwrap();
                    let path = h.split_whitespace().nth(1).unwrap().to_string();
                    let hs = head_lines(&h);
                    let (st, ty, more, body) = if path == "/r/t/v/list" {
                        ("200 OK", HLS, String::new(), format!("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"http://127.0.0.1:{0}/r/t/u/0\"\n#EXTINF:4,\nhttp://127.0.0.1:{0}/r/t/u/1\n#EXTINF:4,\nhttp://elsewhere.example/x.ts\n", port).into_bytes())
                    } else if path == "/r/t/u/1" {
                        ("200 OK", "video/mp2t", String::new(), b"part-one".to_vec())
                    } else if path == "/r/t/v/f" {
                        match header(&hs, "range") {
                            Some(r) => {
                                assert_eq!(r, "bytes=2-4");
                                ("206 Partial Content", "application/octet-stream", "Content-Range: bytes 2-4/10\r\n".to_string(), b"234".to_vec())
                            }
                            None => ("200 OK", "application/octet-stream", "Accept-Ranges: bytes\r\n".to_string(), b"0123456789".to_vec()),
                        }
                    } else {
                        ("404 Not Found", "text/plain", String::new(), Vec::new())
                    };
                    let _ = write!(c, "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n", st, ty, body.len(), more);
                    if !h.starts_with("HEAD") {
                        let _ = c.write_all(&body);
                    }
                });
            }
        });
        port
    }

    fn get(url: &str, more: &str) -> (String, String) {
        let u = Url::parse(url).unwrap();
        let mut c = TcpStream::connect((u.host.as_str(), u.port)).unwrap();
        write!(c, "GET {} HTTP/1.1\r\nHost: x\r\n{}\r\n", u.path, more).unwrap();
        let mut r = std::io::BufReader::new(c);
        let mut head = String::new();
        while r.read_line(&mut head).unwrap() > 2 {}
        let mut b = Vec::new();
        r.read_to_end(&mut b).unwrap();
        (head, String::from_utf8_lossy(&b).into_owned())
    }

    #[test]
    fn serves_only_what_is_cast() {
        let port = relay();
        let s = Server::open(Ipv4Addr::LOCALHOST, "0123456789abcdef".into()).unwrap();
        let up = |p: &str| Url::parse(&format!("http://127.0.0.1:{}{}", port, p)).unwrap();
        let g = s.offer(1, up("/r/t/v/f"), "حلقة 1.mkv", "video/x-matroska", vec![("WEBVTT\n".into(), "1\n".into()), ("WEBVTT\n".into(), "2\n".into())]);
        assert!(!s.asked());
        let (h, b) = get(&g.url, "");
        assert!(h.starts_with("HTTP/1.1 200") && h.contains("Content-Type: video/x-matroska\r\n") && h.contains("transferMode.dlna.org: Streaming"), "{}", h);
        assert_eq!(b, "0123456789");
        assert!(s.asked());
        let (h, b) = get(&g.url, "Range: bytes=2-4\r\ngetCaptionInfo.sec: 1\r\n");
        assert!(h.starts_with("HTTP/1.1 206") && h.contains("Content-Range: bytes 2-4/10"), "{}", h);
        assert_eq!(b, "234");
        // Samsung's question is answered with the subtitle shown, not the first of the list; with none when it is off.
        assert!(!h.contains("CaptionInfo.sec"), "{}", h);
        let caption = |sub| {
            s.shows(sub);
            let (h, _) = get(&g.url, "Range: bytes=2-4\r\ngetCaptionInfo.sec: 1\r\n");
            head_lines(&h).into_iter().find(|x| x.0 == "CaptionInfo.sec").map(|x| x.1)
        };
        assert_eq!(caption(Some(1)), Some(g.subs[1].1.clone()));
        assert_eq!(caption(None), None);
        assert_eq!(get(&g.subs[0].0, "").1, "WEBVTT\n");
        assert!(get(&g.subs[0].1, "").0.contains("application/x-subrip"));
        // A web page that has the address is let read it by its own name; one that guesses learns nothing.
        assert!(!get(&g.url, "").0.contains("Access-Control"));
        let (h, _) = get(&g.url, "Origin: https://www.gstatic.com\r\n");
        assert!(h.contains("Access-Control-Allow-Origin: https://www.gstatic.com\r\n") && !h.contains("Allow-Origin: *"), "{}", h);
        assert!(!get(&g.url.replace("0123456789abcdef", "0123456789abcdee"), "Origin: https://x.example\r\n").0.contains("Access-Control"));
        // A wrong word, another number, a part never named, a path into the loopback server.
        assert!(get(&g.url.replace("0123456789abcdef", "0123456789abcdee"), "").0.starts_with("HTTP/1.1 403"));
        assert!(get(&g.url.replace("/1/v/", "/2/v/"), "").0.starts_with("HTTP/1.1 404"));
        let base = g.url.split("/v/").next().unwrap().to_string();
        assert!(get(&format!("{}/u/0", base), "").0.starts_with("HTTP/1.1 404"));
        assert!(get(&format!("{}/x/../../r/t/v/f", base), "").0.starts_with("HTTP/1.1 404"));
        assert!(get(&format!("{}/s/9.vtt", base), "").0.starts_with("HTTP/1.1 404"));

        // A playlist: its parts become ours, another site's stays.
        let g2 = s.offer(2, up("/r/t/v/list"), "x.m3u8", HLS, vec![]);
        assert!(get(&g.url, "").0.starts_with("HTTP/1.1 404"), "the video before is no longer served");
        let (_, l) = get(&g2.url, "");
        assert!(!l.contains(&format!("127.0.0.1:{}", port)), "{}", l);
        assert!(l.contains("http://elsewhere.example/x.ts"));
        assert!(l.contains("URI=\"http://127.0.0.1:"));
        let part = l.lines().find(|x| x.ends_with("/u/1")).unwrap();
        assert_eq!(get(part, "").1, "part-one");

        // Closed at the end.
        let u = Url::parse(&g2.url).unwrap();
        drop(s);
        std::thread::sleep(Duration::from_millis(200));
        assert!(TcpStream::connect((u.host.as_str(), u.port)).is_err(), "the port is closed with the casting");
    }

    #[test]
    fn what_a_video_is() {
        let mut mkv = vec![0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x88];
        assert_eq!(sniff(&[&mkv[..], b"matroska"].concat()), Some("video/x-matroska"));
        mkv.extend_from_slice(b"webm");
        assert_eq!(sniff(&mkv), Some("video/webm"));
        assert_eq!(sniff(b"\0\0\0\x20ftypisom"), Some("video/mp4"));
        assert_eq!(sniff("\u{feff}#EXTM3U\n".as_bytes()), Some(HLS));
        let mut ts = vec![0u8; 400];
        ts[0] = 0x47;
        ts[188] = 0x47;
        assert_eq!(sniff(&ts), Some("video/mpeg"));
        for (b, w) in [(&b"ID3\x04"[..], "audio/mpeg"), (&[0xff, 0xfb, 0x90, 0][..], "audio/mpeg"), (&[0xff, 0xf1, 0x50, 0][..], "audio/aac"), (b"fLaC\0", "audio/flac"), (b"RIFF\0\0\0\0WAVEfmt ", "audio/wav"), (b"RIFF\0\0\0\0AVI LIST", "video/x-msvideo"), (b"OggS\0\x02..OpusHead", "audio/ogg"), (b"\0\0\0\x20ftypM4A ", "audio/mp4")] {
            assert_eq!(sniff(b), Some(w));
        }
        assert_eq!(sniff(b""), None);
        let port = relay();
        let at = |p: &str| Url::parse(&format!("http://127.0.0.1:{}{}", port, p)).unwrap();
        assert_eq!(kind_of(&at("/r/t/v/list"), &|| false), Ok(Some(HLS.to_string())));
        assert_eq!(kind_of(&at("/r/t/u/1"), &|| false), Ok(None));
        assert_eq!(kind_of(&at("/none"), &|| false), Err(()));
    }

    #[test]
    fn names() {
        assert_eq!(safe_name("a b/c?.mkv"), "a%20bc.mkv");
        assert_eq!(safe_name("  "), "video");
        assert!(same("ab", "ab") && !same("ab", "ac") && !same("ab", "abc"));
    }
}
