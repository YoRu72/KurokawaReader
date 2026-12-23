// «Share over Wi-Fi» of the computer (kt:shareWifi, kt:shareWifiStop, kt:shareWifiStatus): the files the app chose, on
// a page another device opens in its browser. The rules (addresses, page, names, ZIP) are sharelogic.rs's, the
// servers' frame lanshare.rs's; the phone's twin is KtShareServer.java.
//
// It listens on every interface at a free port and answers only under its random key (24 hex digits, compared in
// constant time). A shared file is resolved when shared and served only while it still resolves to the same real file
// (no link swapped in later). Files are taken in only while the app's switch is on, into one folder, each under a new
// name of its own. It goes on when its sheet is closed, and ends by «Stop», after half an hour in which nobody asked
// for anything, or with the app.
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::lanlogic as lan;
use crate::lanshare::{discard, lan_ip, lock, random_hex, read_head, reply, serve, Server};
use crate::sharelogic as logic;
use kurokawa_shell::archive;

/// The real path when shared, and the name with its folder («Show/01.mkv»).
type Item = (PathBuf, String);

struct Shared {
    files: Mutex<Arc<Vec<Item>>>,
    /// The paths the app asked for, to tell the sheet whether these are the ones shared.
    chosen: Mutex<Vec<String>>,
    key: String,
    page: String,
    units: Vec<String>,
    into: PathBuf,
    upload: AtomicBool,
    alive: AtomicBool,
    sent: AtomicU64,
    received: AtomicU64,
    got: AtomicU64,
    guests: Mutex<Vec<std::net::IpAddr>>,
    last: Mutex<Instant>,
}
impl Shared {
    fn list(&self) -> Arc<Vec<Item>> {
        lock(&self.files).clone()
    }
    fn touch(&self) {
        *lock(&self.last) = Instant::now();
    }
    fn on(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }
}

struct Share {
    server: Server,
    state: Arc<Shared>,
}
impl Drop for Share {
    fn drop(&mut self) {
        self.state.alive.store(false, Ordering::SeqCst);
    }
}

static SHARE: Mutex<Option<Share>> = Mutex::new(None);
/// The last share ended by itself (nobody asked for half an hour).
static ENDED_IDLE: AtomicBool = AtomicBool::new(false);

/// The file still the one shared: it resolves to the same real path and is a regular file.
fn still_there(p: &Path) -> Option<File> {
    let now = std::fs::canonicalize(p).ok()?;
    if now != p {
        return None;
    }
    let f = File::open(&now).ok()?;
    if !f.metadata().ok()?.is_file() {
        return None;
    }
    Some(f)
}

/// A file, or a folder's files with the folder's name in front (hidden ones and links left alone).
fn collect(real: &Path, label: &str, out: &mut Vec<Item>, depth: usize) {
    if out.len() >= logic::FILES_MAX || depth > 16 {
        return;
    }
    let m = match std::fs::metadata(real) {
        Ok(m) => m,
        Err(_) => return,
    };
    if m.is_file() {
        out.push((real.to_path_buf(), label.to_string()));
        return;
    }
    let mut kids: Vec<(String, PathBuf)> = std::fs::read_dir(real)
        .map(|rd| rd.flatten().filter(|e| e.file_type().map(|t| !t.is_symlink()).unwrap_or(false)).map(|e| (e.file_name().to_string_lossy().into_owned(), e.path())).filter(|k| !k.0.starts_with('.')).collect())
        .unwrap_or_default();
    kids.sort_by_key(|k| k.0.to_lowercase());
    for (name, p) in kids {
        collect(&p, &format!("{}/{}", label, name), out, depth + 1);
    }
}

fn no_store() -> (&'static str, String) {
    ("Cache-Control", "no-store".to_string())
}
/// The answer's head, and its body unless only the head was asked for.
fn answer(s: &mut TcpStream, only: bool, status: &str, h: &[(&str, String)], body: &[u8]) {
    let mut h = h.to_vec();
    h.push(("X-Content-Type-Options", "nosniff".to_string()));
    h.push(("Referrer-Policy", "no-referrer".to_string()));
    if only {
        h.push(("Content-Length", body.len().to_string()));
        let _ = s.write_all(lan::response_head(status, &h).as_bytes());
    } else {
        reply(s, status, &h, body);
    }
}

fn conn(st: &Arc<Shared>, s: &mut TcpStream) {
    let (head, extra) = match read_head(s) {
        Some(h) => h,
        None => return answer(s, false, "400 Bad Request", &[], b""),
    };
    let files = st.list();
    let only = head.method == "HEAD";
    let route = logic::route(&head.target, &st.key, files.len());
    if route == logic::Route::NotFound {
        return answer(s, only, "404 Not Found", &[], b"");
    }
    // (The open page asks every few seconds: that alone does not keep a share going.)
    if route != logic::Route::State {
        st.touch();
        if let Ok(a) = s.peer_addr() {
            let mut g = lock(&st.guests);
            if !g.contains(&a.ip()) && g.len() < 256 {
                g.push(a.ip());
            }
        }
    }
    if route == logic::Route::Upload {
        if head.method != "POST" {
            return answer(s, only, "405 Method Not Allowed", &[("Allow", "POST".to_string())], b"");
        }
        let status = match take(st, s, &head, &extra) {
            Ok(()) => return answer(s, false, "200 OK", &[("Content-Type", "application/json".to_string())], b"{\"ok\":true}"),
            Err("") => return,
            Err(e) => e,
        };
        discard(s, &head, extra.len());
        return answer(s, false, status, &[], b"");
    }
    if head.method != "GET" && !only {
        discard(s, &head, extra.len());
        return answer(s, false, "405 Method Not Allowed", &[("Allow", "GET, HEAD".to_string())], b"");
    }
    match route {
        logic::Route::Slash => answer(s, only, "302 Found", &[("Location", format!("/{}/", st.key))], b""),
        logic::Route::Page => {
            let list: Vec<(String, u64)> = files.iter().map(|(p, n)| (n.clone(), std::fs::metadata(p).map(|m| m.len()).unwrap_or(0))).collect();
            let html = logic::page(&st.page, &list, &st.units, st.upload.load(Ordering::SeqCst));
            let csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'";
            answer(s, only, "200 OK", &[("Content-Type", "text/html; charset=utf-8".to_string()), no_store(), ("Content-Security-Policy", csp.to_string())], html.as_bytes())
        }
        logic::Route::State => answer(s, only, "200 OK", &[("Content-Type", "application/json".to_string()), no_store()], json!({ "up": st.upload.load(Ordering::SeqCst), "n": files.len() }).to_string().as_bytes()),
        logic::Route::File(i) => send(st, s, &files[i], head.header("range"), only, false),
        logic::Route::View(i) => send(st, s, &files[i], head.header("range"), only, !logic::shown_as(&files[i].1).is_empty()),
        logic::Route::Zip => zip(st, s, &files, only),
        _ => answer(s, only, "404 Not Found", &[], b""),
    }
}

/// Exactly `left` bytes passed on, through `crc` when given; false: the other side left, the share ended, or the file
/// got shorter meanwhile (the connection then closes early: a broken download, never a short file).
fn pour(st: &Shared, f: &mut File, s: &mut TcpStream, mut left: u64, mut crc: Option<&mut u32>) -> bool {
    let mut buf = vec![0u8; 256 * 1024];
    while left > 0 {
        let want = left.min(buf.len() as u64) as usize;
        let n = match f.read(&mut buf[..want]) {
            Ok(0) | Err(_) => return false,
            Ok(n) => n,
        };
        if let Some(c) = crc.as_mut() {
            **c = archive::crc_update(**c, &buf[..n]);
        }
        if !st.on() || s.write_all(&buf[..n]).is_err() {
            return false;
        }
        st.sent.fetch_add(n as u64, Ordering::SeqCst);
        st.touch();
        left -= n as u64;
    }
    true
}

/// One file, or the part of it asked for; `show`: for the browser's own player or picture view.
fn send(st: &Shared, s: &mut TcpStream, item: &Item, range: Option<&str>, only: bool, show: bool) {
    let mut f = match still_there(&item.0) {
        Some(f) => f,
        None => return answer(s, only, "404 Not Found", &[], b""),
    };
    let name = item.1.rsplit('/').next().unwrap_or("");
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    let r = lan::range_of(range, size);
    let (a, b) = match r {
        Some(Err(())) => return answer(s, only, "416 Range Not Satisfiable", &[("Content-Range", format!("bytes */{}", size))], b""),
        Some(Ok(x)) => x,
        None => (0, size.saturating_sub(1)),
    };
    let len = if size == 0 { 0 } else { b - a + 1 };
    let mut h: Vec<(&str, String)> = vec![
        ("Content-Type", if show { logic::shown_type(name) } else { "application/octet-stream" }.to_string()),
        ("X-Content-Type-Options", "nosniff".to_string()),
        ("Accept-Ranges", "bytes".to_string()),
        ("Content-Length", len.to_string()),
        ("Content-Disposition", format!("{}; filename*=UTF-8''{}", if show { "inline" } else { "attachment" }, lan::pct_encode(name))),
    ];
    let status = if r.is_some() {
        h.push(("Content-Range", format!("bytes {}-{}/{}", a, b, size)));
        "206 Partial Content"
    } else {
        "200 OK"
    };
    if s.write_all(lan::response_head(status, &h).as_bytes()).is_err() || only || f.seek(SeekFrom::Start(a)).is_err() {
        return;
    }
    pour(st, &mut f, s, len, None);
}

/// All files as one ZIP, made while it is sent (sharelogic.rs); a file gone since is left out.
fn zip(st: &Shared, s: &mut TcpStream, files: &[Item], only: bool) {
    let off = crate::archives::local_offset();
    let there: Vec<(&Item, u64, u32)> = files
        .iter()
        .filter_map(|i| {
            let m = still_there(&i.0)?.metadata().ok()?;
            let t = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64).unwrap_or(0);
            Some((i, m.len(), logic::dos_time(t + off)))
        })
        .collect();
    if there.is_empty() {
        return answer(s, only, "404 Not Found", &[], b"");
    }
    let labels: Vec<String> = there.iter().map(|x| x.0 .1.clone()).collect();
    let sizes: Vec<(String, u64)> = there.iter().map(|x| (x.0 .1.clone(), x.1)).collect();
    let mut zs: Vec<logic::ZipFile> = logic::zip_names(&labels).into_iter().zip(there.iter()).map(|(name, x)| logic::ZipFile { name, size: x.1, when: x.2, crc: 0, at: 0 }).collect();
    let total = logic::zip_plan(&mut zs);
    let h = [("Content-Type", "application/zip".to_string()), ("Content-Length", total.to_string()), ("Content-Disposition", format!("attachment; filename*=UTF-8''{}", lan::pct_encode(&logic::zip_name(&sizes))))];
    if s.write_all(lan::response_head("200 OK", &h).as_bytes()).is_err() || only {
        return;
    }
    let mut end = 0u64;
    for (z, x) in zs.iter_mut().zip(there.iter()) {
        let mut f = match still_there(&x.0 .0) {
            Some(f) => f,
            None => return,
        };
        let mut crc = u32::MAX;
        let before = logic::zip_head(z);
        if s.write_all(&before).is_err() || !pour(st, &mut f, s, z.size, Some(&mut crc)) {
            return;
        }
        z.crc = !crc;
        let after = logic::zip_after(z);
        if s.write_all(&after).is_err() {
            return;
        }
        end = z.at + before.len() as u64 + z.size + after.len() as u64;
    }
    let list: Vec<u8> = zs.iter().flat_map(logic::zip_line).collect();
    let _ = s.write_all(&list);
    let _ = s.write_all(&logic::zip_end(zs.len() as u64, list.len() as u64, end));
}

/// A name of its own in the folder, made at once (an empty file), so that nothing there is ever written over.
fn reserve(dir: &Path, name: &str, end: &str) -> std::io::Result<(PathBuf, File)> {
    let mut last = std::io::Error::from(std::io::ErrorKind::AlreadyExists);
    for n in 1..10_000 {
        let p = dir.join(format!("{}{}", if n == 1 { name.to_string() } else { logic::numbered(name, n) }, end));
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&p) {
            Ok(f) => return Ok((p, f)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => last = e,
            // (Windows answers «access denied» for a folder of that name.)
            Err(_) if p.exists() => {}
            Err(e) => return Err(e),
        }
    }
    Err(last)
}

/// A file sent back: refused unless the switch is on; written beside its place and put there when it is whole. The
/// error: the status to answer, or nothing when there is nobody left to answer.
fn take(st: &Shared, s: &mut TcpStream, head: &lan::Head, extra: &[u8]) -> Result<(), &'static str> {
    if !st.upload.load(Ordering::SeqCst) {
        return Err("403 Forbidden");
    }
    let len: u64 = match head.header("content-length").and_then(|v| v.trim().parse().ok()) {
        Some(n) if head.header("transfer-encoding").is_none() => n,
        _ => return Err("411 Length Required"),
    };
    const DISK: &str = "507 Insufficient Storage";
    std::fs::create_dir_all(&st.into).map_err(|_| DISK)?;
    if crate::filecmds::free_space(&st.into).saturating_sub(logic::KEEP_FREE) < len {
        return Err(DISK);
    }
    if head.header("expect").map(|v| v.trim().eq_ignore_ascii_case("100-continue")).unwrap_or(false) {
        let _ = s.write_all(b"HTTP/1.1 100 Continue\r\n\r\n");
    }
    let name = logic::kept_name(&logic::query(&head.target, "name").unwrap_or_default());
    let (part, f) = reserve(&st.into, &name, kt_core::archsafe::TEMP_SUFFIX).map_err(|_| DISK)?;
    let whole = fill(st, s, f, extra, len).and_then(|_| {
        let (to, own) = reserve(&st.into, &name, "").map_err(|_| DISK)?;
        drop(own);
        std::fs::rename(&part, &to).map_err(|_| {
            let _ = std::fs::remove_file(&to);
            DISK
        })
    });
    if whole.is_err() {
        let _ = std::fs::remove_file(&part);
    } else {
        st.got.fetch_add(1, Ordering::SeqCst);
    }
    whole
}
fn fill(st: &Shared, s: &mut TcpStream, mut f: File, extra: &[u8], len: u64) -> Result<(), &'static str> {
    let first = &extra[..(extra.len() as u64).min(len) as usize];
    f.write_all(first).map_err(|_| "507 Insufficient Storage")?;
    st.received.fetch_add(first.len() as u64, Ordering::SeqCst);
    let mut left = len - first.len() as u64;
    let mut buf = vec![0u8; 256 * 1024];
    while left > 0 {
        let want = left.min(buf.len() as u64) as usize;
        let n = match s.read(&mut buf[..want]) {
            Ok(0) | Err(_) => return Err(""),
            Ok(n) => n,
        };
        if !st.on() {
            return Err("");
        }
        f.write_all(&buf[..n]).map_err(|_| "507 Insufficient Storage")?;
        st.received.fetch_add(n as u64, Ordering::SeqCst);
        st.touch();
        left -= n as u64;
    }
    f.flush().map_err(|_| "507 Insufficient Storage")
}

/* ---------- the commands ---------- */

fn strings(o: &Value, k: &str) -> Option<Vec<String>> {
    Some(o.get(k)?.as_array()?.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect())
}

fn status() -> Value {
    let g = lock(&SHARE);
    match g.as_ref() {
        Some(sh) => {
            let st = &sh.state;
            let files = st.list();
            let n = |a: &AtomicU64| a.load(Ordering::SeqCst);
            json!({
                "running": true, "idle": false, "url": lan_ip().map(|ip| format!("http://{}:{}/{}/", ip, sh.server.port, st.key)),
                "sent": n(&st.sent), "hits": lock(&st.guests).len(), "received": n(&st.received), "got": n(&st.got),
                "files": files.len(), "bytes": files.iter().map(|f| std::fs::metadata(&f.0).map(|m| m.len()).unwrap_or(0)).sum::<u64>(),
                "upload": st.upload.load(Ordering::SeqCst), "into": st.into.to_string_lossy(), "chosen": *lock(&st.chosen),
            })
        }
        None => json!({ "running": false, "idle": ENDED_IDLE.load(Ordering::SeqCst), "url": Value::Null, "sent": 0, "hits": 0, "received": 0, "got": 0, "files": 0, "bytes": 0, "upload": false, "into": "", "chosen": [] }),
    }
}

/// Ends the share when nobody asked for anything for half an hour, unless it ended before.
fn watch(st: Arc<Shared>) {
    while st.on() {
        std::thread::sleep(Duration::from_secs(5));
        if st.on() && lock(&st.last).elapsed() > Duration::from_secs(logic::IDLE_STOP_SECS) {
            let mut g = lock(&SHARE);
            if g.as_ref().map(|s| Arc::ptr_eq(&s.state, &st)).unwrap_or(false) {
                *g = None;
                ENDED_IDLE.store(true, Ordering::SeqCst);
            }
            return;
        }
    }
}

fn ask(o: Value, own_dir: PathBuf) -> Result<Value, String> {
    let paths = match strings(&o, "paths") {
        Some(p) => p,
        None => {
            if let Some(sh) = lock(&SHARE).as_ref() {
                sh.state.upload.store(o.get("upload").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::SeqCst);
            }
            return Ok(status());
        }
    };
    let names = strings(&o, "names").unwrap_or_default();
    let mut files: Vec<Item> = Vec::new();
    let mut own: Vec<String> = Vec::new();
    for (i, p) in paths.iter().enumerate() {
        let real = match std::fs::canonicalize(p) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let name = names.get(i).filter(|n| !n.is_empty()).cloned().unwrap_or_else(|| Path::new(p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
        let before = files.len();
        collect(&real, &name.replace('/', "_"), &mut files, 0);
        if files.len() > before {
            own.push(p.clone());
        }
    }
    if files.is_empty() {
        return Err("no files".to_string());
    }
    if o.get("add").and_then(|v| v.as_bool()) == Some(true) {
        if let Some(sh) = lock(&SHARE).as_ref() {
            let mut g = lock(&sh.state.files);
            let mut all: Vec<Item> = g.as_ref().clone();
            all.extend(files);
            all.truncate(logic::FILES_MAX);
            *g = Arc::new(all);
            lock(&sh.state.chosen).extend(own);
            sh.state.touch();
            drop(g);
        } else {
            return Err("ended".to_string());
        }
        return Ok(status());
    }
    let into = o.get("into").and_then(|v| v.as_str()).map(PathBuf::from).filter(|p| p.is_absolute() && std::fs::create_dir_all(p).is_ok()).unwrap_or(own_dir);
    let state = Arc::new(Shared {
        files: Mutex::new(Arc::new(files)),
        chosen: Mutex::new(own),
        key: random_hex(12)?,
        page: o.get("page").and_then(|v| v.as_str()).filter(|p| !p.is_empty()).unwrap_or(logic::PLAIN).to_string(),
        units: strings(&o, "units").unwrap_or_default(),
        into,
        upload: AtomicBool::new(false),
        alive: AtomicBool::new(true),
        sent: AtomicU64::new(0),
        received: AtomicU64::new(0),
        got: AtomicU64::new(0),
        guests: Mutex::new(Vec::new()),
        last: Mutex::new(Instant::now()),
    });
    let listener = TcpListener::bind(("0.0.0.0", 0)).map_err(|e| e.to_string())?;
    let st = state.clone();
    let server = serve(listener, Arc::new(move |s| conn(&st, s)))?;
    let st = state.clone();
    ENDED_IDLE.store(false, Ordering::SeqCst);
    *lock(&SHARE) = Some(Share { server, state });
    std::thread::Builder::new().name("kt-share-idle".into()).spawn(move || watch(st)).map_err(|e| e.to_string())?;
    Ok(status())
}

/// The page's one call. With `paths` (and `names`, `page`, `units`, `into`): a new share of them, or, with `add`, more
/// in the running one. With `upload` alone: the running share's switch. → how it stands (status).
#[tauri::command]
pub async fn kt_share_wifi(app: AppHandle, o: Value) -> Result<Value, String> {
    let dir = crate::commands::default_dir(&app);
    tauri::async_runtime::spawn_blocking(move || ask(o, dir)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn kt_share_wifi_stop() -> Result<(), String> {
    *lock(&SHARE) = None;
    Ok(())
}

/// → { running, idle, url, sent, hits, received, got, files, bytes, upload, into, chosen }.
#[tauri::command]
pub async fn kt_share_wifi_status() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(status).await.map_err(|e| e.to_string())
}

/// (Self-test only.) The share's port and key, to reach it from loopback.
pub(crate) fn selftest() -> Value {
    lock(&SHARE).as_ref().map(|s| json!({ "port": s.server.port, "key": s.state.key })).unwrap_or(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One request by hand → (status, head, body).
    fn http(port: u16, req: &str, body: &[u8]) -> (u16, String, Vec<u8>) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(8))).unwrap();
        s.write_all(req.as_bytes()).unwrap();
        let _ = s.write_all(body);
        let mut all = Vec::new();
        let _ = s.read_to_end(&mut all);
        let i = lan::head_end(&all).unwrap_or(all.len());
        let head = String::from_utf8_lossy(&all[..i]).into_owned();
        (head.split(' ').nth(1).and_then(|x| x.parse().ok()).unwrap_or(0), head, all[i..].to_vec())
    }

    #[test]
    fn a_share_from_start_to_stop() {
        let d = std::fs::canonicalize(std::env::temp_dir()).unwrap().join(format!("kt-send-{}", random_hex(4).unwrap()));
        std::fs::create_dir_all(d.join("S/sub")).unwrap();
        for (n, t) in [("S/1.mp4", "0123456789"), ("S/sub/ن «٢».mkv", "second"), ("S/.hidden", "no"), ("a & 'c'.txt", "text")] {
            std::fs::write(d.join(n), t).unwrap();
        }
        let got = d.join("got");
        let p = |n: &str| d.join(n).to_string_lossy().into_owned();
        let r = ask(json!({ "paths": [p("S"), p("a & 'c'.txt"), p("missing")], "names": ["S", "", ""], "into": got.to_string_lossy() }), d.clone()).unwrap();
        assert_eq!((r["running"].as_bool(), r["files"].as_u64(), r["bytes"].as_u64(), r["upload"].as_bool(), r["chosen"].as_array().map(|a| a.len())), (Some(true), Some(3), Some(20), Some(false), Some(2)));
        let (port, k) = (selftest()["port"].as_u64().unwrap() as u16, selftest()["key"].as_str().unwrap().to_string());
        let get = |path: &str, more: &str| http(port, &format!("GET /{}{} HTTP/1.1\r\nHost: x\r\n{}\r\n", k, path, more), b"");
        let page = get("/", "");
        assert!(page.0 == 200 && String::from_utf8_lossy(&page.2).contains("a &amp; &#39;c&#39;.txt") && page.1.contains("default-src 'none'"));
        assert_eq!((http(port, "GET /000000/ HTTP/1.1\r\n\r\n", b"").0, get("/d/9/x", "").0, get("", "").0, get("/d/0/%2e%2e/x", "").0), (404, 404, 302, 404));
        let part = get("/v/0/1.mp4", "Range: bytes=2-4\r\n");
        assert!(part.0 == 206 && part.2 == b"234" && part.1.contains("Content-Type: video/mp4") && part.1.contains("inline"), "{}", part.1);
        assert!(get("/v/2/x", "").1.contains("attachment"));
        let z = get("/z/S.zip", "");
        assert!(z.1.contains(&format!("Content-Length: {}\r\n", z.2.len())), "{}", z.1);
        let zf = d.join("all.zip");
        std::fs::write(&zf, &z.2).unwrap();
        if let Ok(o) = std::process::Command::new("python3").args(["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),ascii(sorted(z.namelist())))"]).arg(&zf).output() {
            assert_eq!(String::from_utf8_lossy(&o.stdout).trim(), "None [\"S/1.mp4\", 'S/sub/\\u0646 \\xab\\u0662\\xbb.mkv', \"a & 'c'.txt\"]".replace("\"S/1.mp4\"", "'S/1.mp4'"));
        }
        let post = |name: &str| http(port, &format!("POST /{}/u?name={} HTTP/1.1\r\nContent-Length: 5\r\n\r\n", k, name), b"hello").0;
        assert_eq!(post("a.txt"), 403);
        assert_eq!(std::fs::read_dir(&got).map(|d| d.count()).unwrap_or(0), 0);
        assert_eq!(ask(json!({ "upload": true }), d.clone()).unwrap()["upload"], json!(true));
        assert_eq!((post("..%2F..%2Fup.txt"), post("up.txt"), post("..")), (200, 200, 200));
        let mut l: Vec<String> = std::fs::read_dir(&got).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        l.sort();
        assert_eq!(l, ["file", "up (2).txt", "up.txt"]);
        assert_eq!(http(port, &format!("POST /{}/u?name=x HTTP/1.1\r\n\r\n", k), b"").0, 411);
        assert_eq!(http(port, &format!("POST /{}/d/0/x HTTP/1.1\r\nContent-Length: 5\r\n\r\n", k), b"hello").0, 405);
        assert_eq!(ask(json!({ "paths": [p("a & 'c'.txt")], "add": true }), d.clone()).unwrap()["files"], json!(4));
        let s = status();
        assert_eq!((s["got"].as_u64(), s["received"].as_u64(), s["hits"].as_u64()), (Some(3), Some(15), Some(1)));
        *lock(&SHARE) = None;
        std::thread::sleep(Duration::from_millis(200));
        assert!(TcpStream::connect(("127.0.0.1", port)).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
