// Discord's «Watching …» while a video plays (Settings → Window → Discord; off until the person enters their own
// Discord application's ID — the app ships none). Discord's desktop program listens on a local pipe (Windows:
// \\.\pipe\discord-ipc-N; Linux and a Mac: a socket discord-ipc-N in the runtime or temporary folder); each message is
// a frame (winlogic.rs frame: opcode, length, JSON). One thread of its own: it connects when there is something to
// show, sends the latest activity when it changed, clears it when the player closes, and tries again later (2 s
// doubling up to a minute) when Discord is not running. Nothing leaves the computer from here — Discord itself shows it.
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::Duration;

use serde_json::{json, Value};

use crate::winlogic as logic;

#[derive(Clone, Debug, Default, PartialEq)]
struct Want {
    app_id: String,
    presence: Option<logic::Presence>,
}

static WANT: Mutex<Option<Want>> = Mutex::new(None);
static WAKE: Condvar = Condvar::new();
static GEN: AtomicU64 = AtomicU64::new(0);
static STARTED: OnceLock<()> = OnceLock::new();
static STATUS: Mutex<String> = Mutex::new(String::new());

fn status(s: &str) {
    *STATUS.lock().unwrap_or_else(|p| p.into_inner()) = s.to_string();
}

trait Pipe: Read + Write + Send {}
impl<T: Read + Write + Send> Pipe for T {}

fn connect() -> Option<Box<dyn Pipe>> {
    for i in 0..10 {
        #[cfg(windows)]
        {
            if let Ok(f) = std::fs::OpenOptions::new().read(true).write(true).open(format!("\\\\.\\pipe\\discord-ipc-{i}")) {
                return Some(Box::new(f));
            }
        }
        #[cfg(unix)]
        {
            let mut dirs: Vec<std::path::PathBuf> = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"].iter().filter_map(|k| std::env::var_os(k)).map(std::path::PathBuf::from).collect();
            dirs.push(std::path::PathBuf::from("/tmp"));
            for d in dirs {
                // (Flatpak and Snap copies of Discord put theirs one folder down.)
                for sub in ["", "app/com.discordapp.Discord", "snap.discord"] {
                    let p = d.join(sub).join(format!("discord-ipc-{i}"));
                    if let Ok(s) = std::os::unix::net::UnixStream::connect(&p) {
                        let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
                        return Some(Box::new(s));
                    }
                }
            }
        }
    }
    None
}

fn send(p: &mut Box<dyn Pipe>, op: u32, json: &str) -> std::io::Result<String> {
    p.write_all(&logic::frame(op, json))?;
    p.flush()?;
    let mut h = [0u8; 8];
    p.read_exact(&mut h)?;
    let (_, len) = logic::frame_header(&h);
    if len > 1 << 20 {
        return Err(std::io::Error::other("frame too long"));
    }
    let mut body = vec![0u8; len as usize];
    p.read_exact(&mut body)?;
    Ok(String::from_utf8_lossy(&body).into_owned())
}

fn run() {
    let pid = std::process::id();
    let mut pipe: Option<(Box<dyn Pipe>, String)> = None;
    let mut sent_gen = u64::MAX;
    let mut fails = 0u32;
    let mut nonce = 0u64;
    loop {
        let want = {
            let g = WANT.lock().unwrap_or_else(|p| p.into_inner());
            let (g, _) = WAKE.wait_timeout_while(g, Duration::from_secs(15), |_| GEN.load(Ordering::SeqCst) == sent_gen).unwrap_or_else(|p| p.into_inner());
            g.clone()
        };
        let gen = GEN.load(Ordering::SeqCst);
        if gen == sent_gen {
            continue;
        }
        let Some(want) = want.filter(|w| logic::valid_app_id(&w.app_id)) else {
            // (Off, or no ID: the activity cleared and the pipe let go.)
            if let Some((mut p, _)) = pipe.take() {
                nonce += 1;
                let _ = send(&mut p, 1, &logic::clear_json(pid, nonce));
            }
            sent_gen = gen;
            status("off");
            continue;
        };
        if pipe.as_ref().map(|(_, id)| id != &want.app_id).unwrap_or(false) {
            pipe = None;
        }
        if pipe.is_none() {
            if want.presence.is_none() {
                sent_gen = gen;
                continue;
            }
            match connect() {
                Some(mut p) => match send(&mut p, 0, &logic::handshake_json(&want.app_id)) {
                    Ok(r) if r.contains("\"READY\"") => {
                        pipe = Some((p, want.app_id.clone()));
                        fails = 0;
                    }
                    Ok(r) => {
                        status(&format!("refused: {}", r.chars().take(160).collect::<String>()));
                        fails += 1;
                        std::thread::sleep(Duration::from_millis(logic::backoff_ms(fails)));
                        continue;
                    }
                    Err(e) => {
                        status(&format!("no answer: {e}"));
                        fails += 1;
                        std::thread::sleep(Duration::from_millis(logic::backoff_ms(fails)));
                        continue;
                    }
                },
                None => {
                    status("Discord is not running");
                    fails += 1;
                    std::thread::sleep(Duration::from_millis(logic::backoff_ms(fails)));
                    continue;
                }
            }
        }
        let Some((p, _)) = pipe.as_mut() else { continue };
        nonce += 1;
        let msg = match &want.presence {
            Some(pr) => logic::activity_json(pid, pr, nonce),
            None => logic::clear_json(pid, nonce),
        };
        match send(p, 1, &msg) {
            Ok(r) if r.contains("\"ERROR\"") => {
                status(&format!("refused: {}", r.chars().take(160).collect::<String>()));
                sent_gen = gen;
            }
            Ok(_) => {
                status(if want.presence.is_some() { "shown" } else { "connected" });
                sent_gen = gen;
            }
            Err(e) => {
                status(&format!("lost: {e}"));
                pipe = None;
                fails += 1;
                std::thread::sleep(Duration::from_millis(logic::backoff_ms(fails)));
            }
        }
    }
}

/// kt:discord: `{ appId, presence?: { details, state, image, paused, start, end } | null }` → { status }. An empty or
/// malformed ID turns it off.
#[tauri::command]
pub async fn kt_discord(o: Value) -> Result<Value, String> {
    if o.get("appId").is_some() {
        let app_id = o.get("appId").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
        let presence = o.get("presence").filter(|p| p.is_object()).map(|p| {
            let s = |k: &str| p.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let n = |k: &str| p.get(k).and_then(|x| x.as_f64()).filter(|x| x.is_finite() && *x > 0.0).map(|x| x as u64);
            logic::Presence { details: s("details"), state: s("state"), image: s("image"), paused: p.get("paused").and_then(|x| x.as_bool()).unwrap_or(false), start: n("start"), end: n("end") }
        });
        let next = Want { app_id, presence };
        let mut g = WANT.lock().unwrap_or_else(|p| p.into_inner());
        if g.as_ref() != Some(&next) {
            *g = Some(next);
            GEN.fetch_add(1, Ordering::SeqCst);
            WAKE.notify_all();
        }
        drop(g);
        STARTED.get_or_init(|| {
            let _ = std::thread::Builder::new().name("kt-discord".into()).spawn(run);
        });
    }
    let s = STATUS.lock().unwrap_or_else(|p| p.into_inner()).clone();
    Ok(json!({ "status": if s.is_empty() { "off".to_string() } else { s } }))
}
