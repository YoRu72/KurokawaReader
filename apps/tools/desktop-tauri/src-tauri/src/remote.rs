// The phone remote and the LAN finder (Settings → Controls & devices; the page's half is src/remote/): a small server on
// every interface (port 47914 when free) that serves the remote's page to a phone that scanned its code, hands it what
// plays now (the page pushes it here, kt_remote_push) and passes its commands to the page as «kt:remote» events; and a
// UDP answerer on port 47913 so the app on another phone or computer can find this one (kt_lan_find) and, once paired
// with a 6-digit code shown here, send it something to play. Plain std::net, on the Wi-Fi share's frame (lanshare.rs);
// the rules in remotelogic.rs (std only, tested alone). No WebSocket: the page asks for the state about once a second
// and posts each command, which a thread-per-connection server with a 30 s idle limit serves well.
//
// The key (remotelogic KEY_LEN hex digits) is kept in the app's data folder so the phone's bookmark keeps working; «New
// code» in Settings makes another, and every phone and device paired before has to pair again.
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::lanshare::{discard, lan_ip, lock, random_hex, read_head, reply, serve, Server};
use crate::remotelogic as logic;

struct Shared {
    app: AppHandle,
    key: Mutex<String>,
    page: Mutex<String>,
    state: Mutex<String>,
    /// When a phone last asked for the state (its «connected» in Settings).
    seen: Mutex<Option<Instant>>,
    pairing: Mutex<logic::Pairing>,
}

struct Remote {
    server: Server,
    shared: Arc<Shared>,
    answerer: Arc<AtomicBool>,
}

impl Drop for Remote {
    fn drop(&mut self) {
        self.answerer.store(true, Ordering::SeqCst);
    }
}

static REMOTE: Mutex<Option<Remote>> = Mutex::new(None);

fn data_file(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(name))
}

/// Written beside, flushed, then renamed: a crash leaves the old file or the new one.
fn write_file(p: &PathBuf, text: &str) {
    use std::io::Write;
    let tmp = p.with_extension("tmp");
    let ok = std::fs::File::create(&tmp).and_then(|mut f| {
        f.write_all(text.as_bytes())?;
        f.sync_all()
    });
    if ok.is_ok() {
        let _ = std::fs::rename(&tmp, p);
    }
}

/// The remote's key: the stored one, else a new one stored.
fn key_of(app: &AppHandle, fresh: bool) -> Result<String, String> {
    let p = data_file(app, "remote-key.txt");
    if !fresh {
        if let Some(k) = p.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).map(|s| s.trim().to_string()).filter(|k| logic::key_valid(k)) {
            return Ok(k);
        }
    }
    let k = random_hex(logic::KEY_LEN / 2)?;
    if let Some(p) = p.as_ref() {
        write_file(p, &k);
    }
    Ok(k)
}

/// This app's id on the network (kept, 16 hex digits) and the computer's name.
fn identity(app: &AppHandle) -> logic::Peer {
    let p = data_file(app, "lan-id.txt");
    let id = match p.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).map(|s| s.trim().to_string()).filter(|s| s.len() == 16 && s.bytes().all(|b| b.is_ascii_hexdigit())) {
        Some(id) => id,
        None => {
            let id = random_hex(8).unwrap_or_else(|_| format!("{:016x}", std::process::id() as u64 ^ 0x6b74_6c61_6e00_0000));
            if let Some(p) = p.as_ref() {
                write_file(p, &id);
            }
            id
        }
    };
    let raw = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok())
        .unwrap_or_default();
    let port = lock(&REMOTE).as_ref().map(|r| r.server.port).unwrap_or(0);
    logic::Peer { id, name: logic::device_name(&raw), plat: std::env::consts::OS.to_string(), ver: app.package_info().version.to_string(), port }
}

fn json_reply(s: &mut TcpStream, status: &str, v: &Value) {
    reply(s, status, &[("Content-Type", "application/json".to_string()), ("Cache-Control", "no-store".to_string())], v.to_string().as_bytes());
}

/// A body read whole (at most BODY_MAX; a chunked one refused).
fn body_of(s: &mut TcpStream, head: &crate::lanlogic::Head, mut body: Vec<u8>) -> Option<Vec<u8>> {
    if head.header("transfer-encoding").is_some() {
        json_reply(s, "411 Length Required", &json!({ "error": "length" }));
        return None;
    }
    let want: usize = head.header("content-length").and_then(|v| v.trim().parse().ok()).unwrap_or(0);
    if want > logic::BODY_MAX || body.len() > logic::BODY_MAX {
        discard(s, head, body.len());
        json_reply(s, "413 Payload Too Large", &json!({ "error": "size" }));
        return None;
    }
    while body.len() < want {
        let mut chunk = vec![0u8; (want - body.len()).min(16 * 1024)];
        match s.read(&mut chunk) {
            Ok(0) | Err(_) => return None,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
        }
    }
    body.truncate(want);
    Some(body)
}

fn conn(sh: &Arc<Shared>, s: &mut TcpStream) {
    let (head, extra) = match read_head(s) {
        Some(h) => h,
        None => {
            reply(s, "400 Bad Request", &[], b"");
            return;
        }
    };
    let r = logic::route(&head.method, &head.target);
    if r == logic::Route::NotFound {
        discard(s, &head, extra.len());
        reply(s, "404 Not Found", &[], b"");
        return;
    }
    if logic::needs_key(r) {
        let key = lock(&sh.key).clone();
        if !logic::key_ok(&logic::key_of(&head.target, head.header("x-kt-key")), &key) {
            discard(s, &head, extra.len());
            json_reply(s, "401 Unauthorized", &json!({ "error": "key" }));
            return;
        }
    }
    match r {
        logic::Route::Page => {
            let page = lock(&sh.page).clone();
            let h = [
                ("Content-Type", "text/html; charset=utf-8".to_string()),
                ("Cache-Control", "no-store".to_string()),
                ("Referrer-Policy", "no-referrer".to_string()),
                ("X-Content-Type-Options", "nosniff".to_string()),
            ];
            reply(s, "200 OK", &h, if head.method == "HEAD" { b"" } else { page.as_bytes() });
        }
        logic::Route::State => {
            *lock(&sh.seen) = Some(Instant::now());
            let st = lock(&sh.state).clone();
            reply(s, "200 OK", &[("Content-Type", "application/json".to_string()), ("Cache-Control", "no-store".to_string())], st.as_bytes());
        }
        logic::Route::Hello => {
            let me = identity(&sh.app);
            json_reply(s, "200 OK", &json!({ "app": "kurokawa-tools", "id": me.id, "name": me.name, "plat": me.plat, "ver": me.ver, "remote": true }));
        }
        logic::Route::Cmd => {
            let Some(body) = body_of(s, &head, extra) else { return };
            let v: Value = match serde_json::from_slice(&body) {
                Ok(v) => v,
                Err(_) => return json_reply(s, "400 Bad Request", &json!({ "error": "json" })),
            };
            let action = v.get("action").and_then(|a| a.as_str()).unwrap_or("");
            if !logic::action_ok(action) {
                return json_reply(s, "400 Bad Request", &json!({ "error": "action" }));
            }
            *lock(&sh.seen) = Some(Instant::now());
            if action != "ping" {
                let _ = sh.app.emit("kt:remote", v);
            }
            json_reply(s, "200 OK", &json!({ "ok": true }));
        }
        logic::Route::Pair => {
            let Some(body) = body_of(s, &head, extra) else { return };
            let v: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            let now = Instant::now();
            match v.get("step").and_then(|x| x.as_str()) {
                Some("begin") => {
                    let peer = v.get("peer").and_then(|p| p.as_str()).unwrap_or("");
                    let code = logic::pair_code(&random_hex(4).ok().and_then(|h| (0..4).map(|i| u8::from_str_radix(&h[i * 2..i * 2 + 2], 16).ok()).collect::<Option<Vec<u8>>>()).unwrap_or_default());
                    let a = lock(&sh.pairing).begin(now, code.clone(), peer);
                    if a == logic::PairAnswer::Ok {
                        let who = lock(&sh.pairing).peer.clone();
                        let _ = sh.app.emit("kt:remotePair", json!({ "code": code, "peer": who, "secs": logic::PAIR_SECS }));
                        json_reply(s, "200 OK", &json!({ "ok": true, "secs": logic::PAIR_SECS }))
                    } else {
                        json_reply(s, "200 OK", &json!({ "ok": false, "code": "busy" }))
                    }
                }
                Some("code") => {
                    let given = v.get("code").and_then(|c| c.as_str()).unwrap_or("");
                    let a = lock(&sh.pairing).submit(now, given);
                    match a {
                        logic::PairAnswer::Ok => {
                            let _ = sh.app.emit("kt:remotePair", json!({ "done": true, "ok": true }));
                            let me = identity(&sh.app);
                            let key = lock(&sh.key).clone();
                            json_reply(s, "200 OK", &json!({ "ok": true, "key": key, "id": me.id, "name": me.name }))
                        }
                        logic::PairAnswer::Locked | logic::PairAnswer::NoCode => {
                            let _ = sh.app.emit("kt:remotePair", json!({ "done": true, "ok": false }));
                            let why = if a == logic::PairAnswer::Locked { "locked" } else { "expired" };
                            json_reply(s, "200 OK", &json!({ "ok": false, "code": why }))
                        }
                        _ => json_reply(s, "200 OK", &json!({ "ok": false, "code": "wrong" })),
                    }
                }
                _ => json_reply(s, "400 Bad Request", &json!({ "error": "step" })),
            }
        }
        logic::Route::NotFound => {}
    }
}

/// Answers the finders' probes on the UDP port until stopped (none when another app has the port).
fn start_answerer(app: AppHandle, stop: Arc<AtomicBool>) {
    let _ = std::thread::Builder::new().name("kt-lan-answer".into()).spawn(move || {
        // (Turned off and on again quickly, the last answerer holds the port up to half a second more: asked again.)
        let mut sock = None;
        for _ in 0..8 {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            if let Ok(s) = UdpSocket::bind(("0.0.0.0", logic::DISCOVER_PORT)) {
                sock = Some(s);
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        let Some(sock) = sock else { return };
        let _ = sock.set_read_timeout(Some(Duration::from_millis(500)));
        let mut buf = [0u8; 64];
        while !stop.load(Ordering::SeqCst) {
            if let Ok((n, from)) = sock.recv_from(&mut buf) {
                if logic::is_probe(&buf[..n]) {
                    let me = identity(&app);
                    let _ = sock.send_to(logic::answer(&me).as_bytes(), from);
                }
            }
        }
    });
}

fn url_of(port: u16, key: &str) -> Value {
    match lan_ip() {
        Some(ip) => json!(format!("http://{}:{}/?k={}", ip, port, key)),
        None => Value::Null,
    }
}

fn status() -> Value {
    let g = lock(&REMOTE);
    match g.as_ref() {
        Some(r) => {
            let key = lock(&r.shared.key).clone();
            let seen = lock(&r.shared.seen).map(|t| t.elapsed() < Duration::from_secs(5)).unwrap_or(false);
            json!({ "on": true, "port": r.server.port, "url": url_of(r.server.port, &key), "phone": seen, "pairing": lock(&r.shared.pairing).waiting(Instant::now()) })
        }
        None => json!({ "on": false, "url": Value::Null, "phone": false }),
    }
}

/// kt:remote(o): { on: true, page } starts it (or gives it the page again) → its status { on, port, url, phone };
/// { on: false } stops it; { rekey: true } makes a new key (every phone and device pairs again); else → its status.
#[tauri::command]
pub async fn kt_remote(app: AppHandle, o: Value) -> Result<Value, String> {
    if o.get("rekey").and_then(|v| v.as_bool()) == Some(true) {
        let k = key_of(&app, true)?;
        if let Some(r) = lock(&REMOTE).as_ref() {
            *lock(&r.shared.key) = k;
        }
        return Ok(status());
    }
    match o.get("on").and_then(|v| v.as_bool()) {
        Some(true) => {
            let page = o.get("page").and_then(|p| p.as_str()).unwrap_or("").to_string();
            let running = match lock(&REMOTE).as_ref() {
                Some(r) => {
                    if !page.is_empty() {
                        *lock(&r.shared.page) = page.clone();
                    }
                    true
                }
                None => false,
            };
            if running {
                return Ok(status());
            }
            let key = key_of(&app, false)?;
            let listener = TcpListener::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), logic::REMOTE_PORT)).or_else(|_| TcpListener::bind(("0.0.0.0", 0))).map_err(|e| e.to_string())?;
            let shared = Arc::new(Shared {
                app: app.clone(),
                key: Mutex::new(key),
                page: Mutex::new(page),
                state: Mutex::new(r#"{"idle":true}"#.to_string()),
                seen: Mutex::new(None),
                pairing: Mutex::new(logic::Pairing::default()),
            });
            let sh2 = shared.clone();
            let server = serve(listener, Arc::new(move |s| conn(&sh2, s)))?;
            let answerer = Arc::new(AtomicBool::new(false));
            *lock(&REMOTE) = Some(Remote { server, shared, answerer: answerer.clone() });
            start_answerer(app.clone(), answerer);
            Ok(status())
        }
        Some(false) => {
            *lock(&REMOTE) = None;
            Ok(status())
        }
        None => Ok(status()),
    }
}

/// kt:remotePush({ state }) — what plays now, as the page's JSON text, for the phone's next ask.
#[tauri::command]
pub async fn kt_remote_push(o: Value) -> Result<(), String> {
    let st = o.get("state").and_then(|v| v.as_str()).unwrap_or("");
    if st.len() > logic::STATE_MAX {
        return Err("state too large".into());
    }
    if let Some(r) = lock(&REMOTE).as_ref() {
        *lock(&r.shared.state) = if st.is_empty() { r#"{"idle":true}"#.to_string() } else { st.to_string() };
    }
    Ok(())
}

/// kt:lanIdentity() → { id, name, plat, ver } of this app.
#[tauri::command]
pub async fn kt_lan_identity(app: AppHandle) -> Result<Value, String> {
    let me = identity(&app);
    Ok(json!({ "id": me.id, "name": me.name, "plat": me.plat, "ver": me.ver }))
}

/// kt:lanFind({ ms }) → [{ id, name, plat, ver, host, port }]: the apps that answer a probe on this network within
/// `ms` (400–5000) — this one left out.
#[tauri::command]
pub async fn kt_lan_find(app: AppHandle, o: Value) -> Result<Value, String> {
    let ms = o.get("ms").and_then(|v| v.as_u64()).unwrap_or(1500).clamp(400, 5000);
    let me = identity(&app).id;
    let found = tauri::async_runtime::spawn_blocking(move || -> Vec<Value> {
        let sock = match UdpSocket::bind(("0.0.0.0", 0)) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        let _ = sock.set_broadcast(true);
        let _ = sock.set_read_timeout(Some(Duration::from_millis(150)));
        let mut targets: Vec<SocketAddr> = vec![SocketAddr::from((Ipv4Addr::BROADCAST, logic::DISCOVER_PORT)), SocketAddr::from((Ipv4Addr::LOCALHOST, logic::DISCOVER_PORT))];
        if let Some(ip) = lan_ip() {
            let o = ip.octets();
            targets.push(SocketAddr::from((Ipv4Addr::new(o[0], o[1], o[2], 255), logic::DISCOVER_PORT)));
        }
        let deadline = Instant::now() + Duration::from_millis(ms);
        let mut next_probe = Instant::now();
        let mut out: Vec<Value> = Vec::new();
        let mut buf = [0u8; 2048];
        while Instant::now() < deadline {
            // (Asked three times over the window: a probe can be lost on Wi-Fi.)
            if Instant::now() >= next_probe {
                for t in targets.iter() {
                    let _ = sock.send_to(logic::PROBE, t);
                }
                next_probe = Instant::now() + Duration::from_millis(ms / 3 + 1);
            }
            if let Ok((n, from)) = sock.recv_from(&mut buf) {
                if let (Some(p), IpAddr::V4(host)) = (logic::parse_answer(&buf[..n]), from.ip()) {
                    if p.id == me || out.iter().any(|x| x.get("id").and_then(|i| i.as_str()) == Some(p.id.as_str())) {
                        continue;
                    }
                    out.push(json!({ "id": p.id, "name": p.name, "plat": p.plat, "ver": p.ver, "host": host.to_string(), "port": p.port }));
                }
            }
        }
        out
    })
    .await
    .unwrap_or_default();
    Ok(Value::Array(found))
}
