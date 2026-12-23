// The manga engine's program (core/kt-manga, the «manga» pack) as this app runs it: its pack unpacked, its Java started
// with no window and nothing on a command line (what it needs to know is one line on its standard input, its answer — the
// port and the key — one line on its standard output), and ended with everything it started. It ends by itself when this
// app is gone: its standard input closes then. Nothing of Tauri here: manga.rs has the commands and the site's window.
// Tests: `cargo test mangarun`; with KT_MANGA_PACK=<the pack's .gz> also the real program.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::mpsc::RecvTimeoutError;
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::vtproc;

/// The folders of the pack; what else the pack's own folder holds is not the pack's.
const PARTS: [&str; 3] = ["runtime", "app", "licences"];
const ARGS: &str = "engine.args";
/// More than any pack is: a file that unpacks to this is not one.
const MOST: u64 = 600 * 1024 * 1024;

pub fn java(dir: &Path) -> PathBuf {
    dir.join("runtime").join("bin").join(if cfg!(windows) { "java.exe" } else { "java" })
}

/// Everything of the pack in `dir`, in bytes.
pub fn size(dir: &Path) -> u64 {
    fn walk(d: &Path) -> u64 {
        std::fs::read_dir(d).map(|l| l.flatten().map(|e| match e.metadata() {
            Ok(m) if m.is_dir() => walk(&e.path()),
            Ok(m) => m.len(),
            Err(_) => 0,
        }).sum()).unwrap_or(0)
    }
    PARTS.iter().map(|p| walk(&dir.join(p))).sum()
}

fn text(field: &[u8]) -> &str {
    let end = field.iter().position(|b| *b == 0).unwrap_or(field.len());
    std::str::from_utf8(&field[..end]).unwrap_or("")
}

/// The gzipped tar unpacked into `dir`, in the place of what was there. Plain files under the pack's own folders only
/// (scripts/mangapack.py writes nothing else).
pub fn unpack(gz: &Path, dir: &Path) -> Result<(), String> {
    let f = std::fs::File::open(gz).map_err(|e| e.to_string())?;
    let mut from = BufReader::with_capacity(256 * 1024, flate2::read::GzDecoder::new(BufReader::with_capacity(256 * 1024, f)));
    for p in PARTS {
        let old = dir.join(p);
        if old.exists() {
            std::fs::remove_dir_all(&old).map_err(|e| e.to_string())?;
        }
    }
    let bad = |why: &str| format!("manga pack: {}", why);
    let mut total = 0u64;
    let mut head = [0u8; 512];
    loop {
        from.read_exact(&mut head).map_err(|e| e.to_string())?;
        if head.iter().all(|b| *b == 0) {
            break;
        }
        let (name, prefix) = (text(&head[..100]), text(&head[345..500]));
        let name = if prefix.is_empty() { name.to_string() } else { format!("{}/{}", prefix, name) };
        let number = |r: std::ops::Range<usize>| u64::from_str_radix(text(&head[r]).trim(), 8).map_err(|_| bad("a number"));
        let (mode, len) = (number(100..108)?, number(124..136)?);
        let mut parts = name.split('/');
        let ours = name == ARGS || parts.next().is_some_and(|p| PARTS.contains(&p));
        if !matches!(head[156], b'0' | 0) || !ours || name.split('/').any(|p| p.is_empty() || p == "." || p == "..") || name.contains(['\\', ':']) {
            return Err(bad(&format!("«{}» does not belong in it", name)));
        }
        total += len;
        if total > MOST {
            return Err(bad("too large"));
        }
        let to = name.split('/').fold(dir.to_path_buf(), |d, p| d.join(p));
        std::fs::create_dir_all(to.parent().unwrap_or(dir)).map_err(|e| e.to_string())?;
        let mut out = std::fs::File::create(&to).map_err(|e| e.to_string())?;
        if std::io::copy(&mut (&mut from).take(len), &mut out).map_err(|e| e.to_string())? != len {
            return Err(bad("cut short"));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&to, std::fs::Permissions::from_mode(if mode & 0o100 != 0 { 0o755 } else { 0o644 })).map_err(|e| e.to_string())?;
        }
        let _ = mode;
        let pad = (512 - len % 512) % 512;
        std::io::copy(&mut (&mut from).take(pad), &mut std::io::sink()).map_err(|e| e.to_string())?;
    }
    if java(dir).is_file() && dir.join(ARGS).is_file() { Ok(()) } else { Err(bad("the program is not in it")) }
}

/// The same folder under its short name, where Java's own starter cannot read the long one: it still goes by the old
/// code page, and a user's folder may have a name that is not in it.
#[cfg(windows)]
fn plain(p: &Path) -> PathBuf {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    #[link(name = "kernel32")]
    extern "system" {
        fn GetShortPathNameW(long: *const u16, short: *mut u16, room: u32) -> u32;
    }
    if p.to_str().is_some_and(|s| s.is_ascii()) {
        return p.to_path_buf();
    }
    let long: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut short = vec![0u16; 32768];
    let n = unsafe { GetShortPathNameW(long.as_ptr(), short.as_mut_ptr(), short.len() as u32) } as usize;
    if n == 0 || n >= short.len() { p.to_path_buf() } else { PathBuf::from(std::ffi::OsString::from_wide(&short[..n])) }
}
#[cfg(not(windows))]
fn plain(p: &Path) -> PathBuf {
    p.to_path_buf()
}

pub struct Running {
    pub port: u16,
    pub key: String,
    pid: u32,
    child: Mutex<Child>,
    stdin: Mutex<Option<ChildStdin>>,
}

/// The program started, `hello` said to it, and its answer read.
pub fn start(dir: &Path, hello: &Value, limit: Duration) -> Result<Running, String> {
    let home = plain(dir);
    let bin = java(&home);
    if !bin.is_file() {
        return Err("noPack".to_string());
    }
    let mut c = vtproc::command(&bin, &[format!("@{}", ARGS)]);
    c.current_dir(&home).stdin(Stdio::piped());
    // (Another Java's settings on this machine are not this one's.)
    for v in ["JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS", "CLASSPATH"] {
        c.env_remove(v);
    }
    let mut child = vtproc::spawn(&mut c).map_err(vtproc::spawn_error)?;
    let pid = child.id();
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    // (What it says on the side — a source's code may print — is read so that it never waits for a reader; the end of it
    // is told when the program does not start.)
    let said = Arc::new(Mutex::new(Vec::<u8>::new()));
    if let Some(mut e) = stderr {
        let said = said.clone();
        std::thread::spawn(move || {
            let mut part = [0u8; 4096];
            while let Ok(n) = e.read(&mut part) {
                if n == 0 {
                    break;
                }
                if let Ok(mut g) = said.lock() {
                    g.extend_from_slice(&part[..n]);
                    let over = g.len().saturating_sub(8 * 1024);
                    g.drain(..over);
                }
            }
        });
    }
    let (tell, hear) = mpsc::channel::<String>();
    if let Some(o) = stdout {
        std::thread::spawn(move || {
            let mut from = BufReader::new(o);
            let mut line = String::new();
            let _ = from.read_line(&mut line);
            let _ = tell.send(line);
            let _ = std::io::copy(&mut from, &mut std::io::sink());
        });
    }
    let mut stdin = stdin.ok_or("engine: no input")?;
    let spoke = writeln!(stdin, "{}", hello).and_then(|_| stdin.flush());
    let mut r = Running { port: 0, key: String::new(), pid, child: Mutex::new(child), stdin: Mutex::new(Some(stdin)) };
    let answer = if spoke.is_ok() { hear.recv_timeout(limit) } else { Err(RecvTimeoutError::Disconnected) };
    let v: Value = answer.ok().and_then(|l| serde_json::from_str(&l).ok()).unwrap_or(Value::Null);
    match (v["port"].as_u64().and_then(|p| u16::try_from(p).ok()), v["key"].as_str()) {
        (Some(port), Some(key)) if port > 0 && !key.is_empty() => {
            r.port = port;
            r.key = key.to_string();
            Ok(r)
        }
        _ => {
            r.stop(Duration::ZERO);
            std::thread::sleep(Duration::from_millis(50));
            let why = said.lock().map(|g| String::from_utf8_lossy(&g).trim().to_string()).unwrap_or_default();
            Err(format!("engine: {}", if why.is_empty() { "it did not answer" } else { &why }))
        }
    }
}

impl Running {
    pub fn alive(&self) -> bool {
        self.child.lock().map(|mut c| matches!(c.try_wait(), Ok(None))).unwrap_or(false)
    }

    /// Told that nobody needs it any more, waited for a moment, then ended with whatever it started.
    pub fn stop(&self, wait: Duration) {
        if let Ok(mut s) = self.stdin.lock() {
            s.take();
        }
        let until = Instant::now() + wait;
        while self.alive() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(20));
        }
        if self.alive() {
            vtproc::kill_tree(self.pid);
        }
        if let Ok(mut c) = self.child.lock() {
            let _ = c.wait();
        }
        vtproc::forget_job(self.pid);
    }

    /// One question from here instead of the page: (status, answer).
    pub fn ask(&self, path: &str, body: &Value) -> Result<(u16, String), String> {
        let at = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        let mut s = TcpStream::connect_timeout(&at, Duration::from_secs(5)).map_err(|e| e.to_string())?;
        s.set_read_timeout(Some(Duration::from_secs(60))).map_err(|e| e.to_string())?;
        let body = body.to_string();
        write!(s, "POST {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nX-Key: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", path, self.port, self.key, body.len(), body).map_err(|e| e.to_string())?;
        let mut all = Vec::new();
        s.read_to_end(&mut all).map_err(|e| e.to_string())?;
        let all = String::from_utf8_lossy(&all);
        let (head, body) = all.split_once("\r\n\r\n").ok_or("engine: half an answer")?;
        let status = head.split(' ').nth(1).and_then(|s| s.parse().ok()).ok_or("engine: no status")?;
        Ok((status, body.to_string()))
    }
}
impl Drop for Running {
    fn drop(&mut self) {
        // (Nothing is left to end where it was stopped before.)
        if self.stdin.lock().map(|s| s.is_some()).unwrap_or(false) {
            self.stop(Duration::ZERO);
        }
    }
}

/* ---------- the key its files are covered with ---------- */

/// 32 bytes kept for this user, made at the first start. On Windows the file is covered by the system for the user's own
/// sign-in; elsewhere only the user can read it.
pub fn vault(file: &Path) -> Result<[u8; 32], String> {
    if let Some(k) = std::fs::read(file).ok().and_then(|b| cover::open(&b)).and_then(|b| <[u8; 32]>::try_from(b.as_slice()).ok()) {
        return Ok(k);
    }
    let mut k = [0u8; 32];
    cover::random(&mut k)?;
    let hidden = cover::close(&k).ok_or("the system did not cover the key")?;
    if let Some(d) = file.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let part = file.with_extension("part");
    let _ = std::fs::remove_file(&part);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o.open(&part).and_then(|mut f| f.write_all(&hidden)).and_then(|_| std::fs::rename(&part, file)).map_err(|e| e.to_string())?;
    Ok(k)
}

#[cfg(not(windows))]
mod cover {
    use std::io::Read;
    pub fn random(to: &mut [u8]) -> Result<(), String> {
        std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(to)).map_err(|e| e.to_string())
    }
    pub fn close(b: &[u8]) -> Option<Vec<u8>> {
        Some(b.to_vec())
    }
    pub fn open(b: &[u8]) -> Option<Vec<u8>> {
        Some(b.to_vec())
    }
}
#[cfg(windows)]
mod cover {
    use std::ffi::c_void;
    #[repr(C)]
    struct Blob {
        len: u32,
        data: *mut u8,
    }
    type Turn = unsafe extern "system" fn(*const Blob, *mut c_void, *const Blob, *mut c_void, *mut c_void, u32, *mut Blob) -> i32;
    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(a: *const Blob, name: *mut c_void, more: *const Blob, x: *mut c_void, ask: *mut c_void, flags: u32, out: *mut Blob) -> i32;
        fn CryptUnprotectData(a: *const Blob, name: *mut c_void, more: *const Blob, x: *mut c_void, ask: *mut c_void, flags: u32, out: *mut Blob) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(p: *mut c_void) -> *mut c_void;
    }
    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptGenRandom(alg: *mut c_void, to: *mut u8, len: u32, flags: u32) -> i32;
    }
    /// The system asks nobody anything.
    const NO_WINDOW: u32 = 1;
    fn turn(how: Turn, b: &[u8]) -> Option<Vec<u8>> {
        let from = Blob { len: b.len() as u32, data: b.as_ptr() as *mut u8 };
        let mut out = Blob { len: 0, data: std::ptr::null_mut() };
        let none = std::ptr::null_mut();
        unsafe {
            if how(&from, none, std::ptr::null(), none, none, NO_WINDOW, &mut out) == 0 || out.data.is_null() {
                return None;
            }
            let v = std::slice::from_raw_parts(out.data, out.len as usize).to_vec();
            LocalFree(out.data as *mut c_void);
            Some(v)
        }
    }
    pub fn close(b: &[u8]) -> Option<Vec<u8>> {
        turn(CryptProtectData, b)
    }
    pub fn open(b: &[u8]) -> Option<Vec<u8>> {
        turn(CryptUnprotectData, b)
    }
    pub fn random(to: &mut [u8]) -> Result<(), String> {
        // (2: the system's own generator.)
        if unsafe { BCryptGenRandom(std::ptr::null_mut(), to.as_mut_ptr(), to.len() as u32, 2) } == 0 { Ok(()) } else { Err("no random numbers".to_string()) }
    }
}

pub fn base64(b: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    b.chunks(3).map(|c| {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        (0..4).map(|i| if i <= c.len() { A[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' }).collect::<String>()
    }).collect()
}

/// What the program is told at its start.
pub fn hello(data: &Path, vault: &[u8; 32], ua: &str, version: &str, code: u64, adult: Option<bool>) -> Value {
    let mut v = json!({ "data": data, "cache": data.join("cache"), "ua": ua, "version": version, "code": code, "vault": base64(vault) });
    if let Some(a) = adult {
        v["adult"] = json!(a);
    }
    v
}

/* ---------- what a site's window says about the reader having been let through ---------- */

/// Whether the page that loaded last is the site's own and not its check: a check is served with a refusal (403, 429, 503);
/// a page that is not there is an answer of the site all the same. 0: nothing has loaded yet.
pub fn let_in(status: i32) -> bool {
    (200..300).contains(&status) || status == 404
}
/// The cookie by which a site knows a reader who has passed its check. `passes`: how those of the check that stands there
/// begin, as the engine says (site-checks.json); a check without a cookie of a known name has none.
pub fn is_pass(name: &str, passes: &[String]) -> bool {
    let n = name.to_ascii_lowercase();
    passes.iter().any(|p| !p.is_empty() && n.starts_with(p.as_str()))
}

/// How it stands with a site's window, looked at from outside.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Through {
    No,
    Yes,
    /// Nothing outside tells: the engine asks the site once whether it answers now.
    Ask,
}
/// `sure`: the check was sent as a refusal, so that a page that loads as it should is the site's own. A check that is sent
/// like any other page (a proof of work with 200, a picture with 202) is over when its own cookie is there, or when the
/// site, asked again after a further page (`loads`; `asked`: how often already), answers.
pub fn through(status: i32, sure: bool, new_pass: bool, loads: u32, asked: u32) -> Through {
    if !let_in(status) {
        Through::No
    } else if sure || new_pass {
        Through::Yes
    } else if loads > 1 && asked < 3 {
        Through::Ask
    } else {
        Through::No
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kt-mangarun-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn tar_gz(files: &[(&str, &[u8], u32, u8)], to: &Path) {
        let mut out = flate2::write::GzEncoder::new(std::fs::File::create(to).unwrap(), flate2::Compression::fast());
        for (name, body, mode, kind) in files {
            let mut h = [0u8; 512];
            h[..name.len()].copy_from_slice(name.as_bytes());
            h[100..107].copy_from_slice(format!("{:07o}", mode).as_bytes());
            h[124..135].copy_from_slice(format!("{:011o}", body.len()).as_bytes());
            h[156] = *kind;
            out.write_all(&h).unwrap();
            out.write_all(body).unwrap();
            out.write_all(&vec![0u8; (512 - body.len() % 512) % 512]).unwrap();
        }
        out.write_all(&[0u8; 1024]).unwrap();
        out.finish().unwrap();
    }

    #[test]
    fn unpacks_its_own_files_only() {
        let d = dir("unpack");
        let (gz, to) = (d.join("p.gz"), d.join("pack"));
        std::fs::create_dir_all(to.join("runtime")).unwrap();
        std::fs::write(to.join("runtime/old"), "old").unwrap();
        std::fs::write(to.join("kept"), "kept").unwrap();
        let program = if cfg!(windows) { "runtime/bin/java.exe" } else { "runtime/bin/java" };
        let whole: Vec<(&str, &[u8], u32, u8)> = vec![(program, b"program", 0o755, b'0'), ("app/a.jar", &[7u8; 700], 0o644, b'0'), (ARGS, b"-cp", 0o644, b'0')];
        tar_gz(&whole, &gz);
        unpack(&gz, &to).unwrap();
        assert!(!to.join("runtime/old").exists() && to.join("kept").exists());
        assert_eq!(std::fs::read(to.join("app/a.jar")).unwrap().len(), 700);
        assert_eq!(size(&to), 707);
        for (name, kind) in [("../x", b'0'), ("runtime/../../x", b'0'), ("/etc/x", b'0'), ("other/x", b'0'), ("runtime/c:x", b'0'), ("runtime/link", b'2')] {
            let mut f = whole.clone();
            f.push((name, b"x", 0o644, kind));
            tar_gz(&f, &gz);
            assert!(unpack(&gz, &to).is_err(), "{}", name);
        }
        tar_gz(&whole[1..], &gz);
        assert!(unpack(&gz, &to).is_err(), "without its program");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn the_key_is_kept() {
        let d = dir("vault");
        let f = d.join("in/key");
        let a = vault(&f).unwrap();
        assert_ne!(a, [0u8; 32]);
        assert_eq!(a, vault(&f).unwrap());
        std::fs::write(&f, b"spoilt").unwrap();
        assert_ne!(a, vault(&f).unwrap());
        assert_eq!((base64(b"any"), base64(b"a"), base64(b"ab")), ("YW55".into(), "YQ==".into(), "YWI=".into()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn let_in_or_not() {
        assert!(let_in(200) && let_in(404) && !let_in(403) && !let_in(503) && !let_in(0) && !let_in(429));
        let p = vec!["cf_clearance".to_string(), "techaro.lol-anubis-auth".to_string()];
        assert!(is_pass("cf_clearance", &p) && is_pass("Techaro.lol-anubis-auth-for-x", &p) && !is_pass("techaro.lol-anubis-cookie-verification", &p) && !is_pass("session", &p));
        assert!(!is_pass("cf_clearance", &[]) && !is_pass("session", &[String::new()]));
    }

    #[test]
    fn a_check_that_looks_like_a_page_is_not_taken_for_the_site() {
        // Sent as a refusal: the first page that loads as it should.
        assert_eq!([through(403, true, false, 1, 0), through(200, true, false, 2, 0), through(404, true, false, 2, 0)], [Through::No, Through::Yes, Through::Yes]);
        // Sent with 200: it loads as it should itself. Its cookie, or the site's word after a further page.
        assert_eq!([through(200, false, false, 1, 0), through(200, false, true, 1, 0), through(200, false, false, 2, 0)], [Through::No, Through::Yes, Through::Ask]);
        // Asked three times at most, and never while a refusal stands there.
        assert_eq!([through(200, false, false, 9, 3), through(403, false, true, 2, 0), through(0, false, false, 0, 0)], [Through::No, Through::No, Through::No]);
    }

    /// A program that stands in for the engine (a shell script in the place of java).
    #[cfg(unix)]
    fn stand_in(name: &str, script: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let d = dir(name);
        std::fs::create_dir_all(d.join("runtime/bin")).unwrap();
        std::fs::write(java(&d), format!("#!/bin/sh\n{}", script)).unwrap();
        std::fs::set_permissions(java(&d), std::fs::Permissions::from_mode(0o755)).unwrap();
        d
    }

    #[cfg(unix)]
    #[test]
    fn started_told_and_ended() {
        let d = stand_in("run", "read l; echo \"$l\" > heard; echo '{\"port\":4321,\"key\":\"k\"}'; sleep 60 & echo $! > grandchild; cat > /dev/null; wait");
        let r = start(&d, &json!({ "ua": "W/1" }), Duration::from_secs(20)).unwrap();
        assert_eq!((r.port, r.key.as_str()), (4321, "k"));
        assert_eq!(std::fs::read_to_string(d.join("heard")).unwrap().trim(), "{\"ua\":\"W/1\"}");
        assert!(r.alive());
        while std::fs::read_to_string(d.join("grandchild")).map(|t| t.trim().is_empty()).unwrap_or(true) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let below: u32 = std::fs::read_to_string(d.join("grandchild")).unwrap().trim().parse().unwrap();
        r.stop(Duration::from_millis(200));
        assert!(!r.alive());
        let until = Instant::now() + Duration::from_secs(10);
        while vtproc::alive(below) && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(!vtproc::alive(below), "what it had started is ended too");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[cfg(unix)]
    #[test]
    fn a_start_that_fails_says_why() {
        let d = stand_in("fail", "echo 'no room' >&2; exit 3");
        assert_eq!(start(&d, &json!({}), Duration::from_secs(20)).err().unwrap(), "engine: no room");
        assert_eq!(start(&d.join("none"), &json!({}), Duration::from_secs(1)).err().unwrap(), "noPack");
        let quiet = stand_in("quiet", "read l; sleep 60");
        let begun = Instant::now();
        assert!(start(&quiet, &json!({}), Duration::from_millis(500)).is_err());
        assert!(begun.elapsed() < Duration::from_secs(20));
        let _ = std::fs::remove_dir_all(&d);
        let _ = std::fs::remove_dir_all(&quiet);
    }

    #[test]
    fn the_real_program() {
        let Some(gz) = std::env::var_os("KT_MANGA_PACK") else { return };
        let d = dir("real");
        let pack = d.join("pack");
        std::fs::create_dir_all(&pack).unwrap();
        unpack(Path::new(&gz), &pack).unwrap();
        let k = vault(&d.join("key")).unwrap();
        let mut h = hello(&d.join("data"), &k, "W/1", "0.28.0", 28, Some(false));
        h["repos"] = json!([]);
        let r = start(&pack, &h, Duration::from_secs(120)).unwrap();
        assert_eq!(r.ask("/sources", &json!({})).unwrap().0, 200);
        let (status, _) = r.ask("/cookies", &json!({ "url": "https://site.example/", "cookies": ["cf_clearance=1; Domain=site.example; Path=/; Secure; HttpOnly"] })).unwrap();
        assert_eq!(status, 200);
        // (What a site left is on the disk covered: neither its name nor its value can be read.)
        fn holds(d: &Path, what: &[u8]) -> bool {
            std::fs::read_dir(d).unwrap().flatten().any(|e| if e.path().is_dir() { holds(&e.path(), what) } else { std::fs::read(e.path()).unwrap_or_default().windows(what.len()).any(|w| w == what) })
        }
        r.stop(Duration::from_secs(10));
        assert!(!r.alive() && !holds(&d.join("data"), b"cf_clearance"));
        let _ = std::fs::remove_dir_all(&d);
    }
}
