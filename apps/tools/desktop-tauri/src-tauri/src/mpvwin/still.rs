// One frame of a video file through libmpv, with no window (Windows: Files' thumbnails, Capture's clips, anime
// episodes, the background library's check) — the PC twin of Android's KtFiles.videoFrame, so the web view's <video>
// never has to decode a file the player plays. A short-lived core of its own (never the player's): `vo=image` writes
// the first frame shown after `start` as a JPEG, scaled within `px` by a lavfi filter, and quits. Without a given time:
// 10 % in, then a quarter, then the start; a frame that compresses to almost nothing (a fade, a black opening) is passed
// over for the next and kept only when none is better. Kept on disk (the app's cache «stills»), keyed by the file's path,
// its size and change time, `px` and the time (the oldest let go past 3000); at most two cores at once.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use super::{load_lib, Lib, Mpv, EVENT_END_FILE, EVENT_FILE_LOADED, EVENT_SHUTDOWN};

static BUSY: Mutex<usize> = Mutex::new(0);
static FREED: Condvar = Condvar::new();
const AT_ONCE: usize = 2;
/// A core's slot, given back when dropped.
struct Slot;
impl Slot {
    fn take() -> Slot {
        let mut n = BUSY.lock().unwrap_or_else(|e| e.into_inner());
        while *n >= AT_ONCE {
            n = FREED.wait(n).unwrap_or_else(|e| e.into_inner());
        }
        *n += 1;
        Slot
    }
}
impl Drop for Slot {
    fn drop(&mut self) {
        let mut n = BUSY.lock().unwrap_or_else(|e| e.into_inner());
        *n = n.saturating_sub(1);
        FREED.notify_one();
    }
}

/// A time mpv's `start` takes from the page: seconds, or a percentage of the length.
fn start_of(v: Option<&Value>) -> Option<String> {
    match v {
        Some(Value::Number(n)) => n.as_f64().filter(|t| t.is_finite() && *t >= 0.0).map(|t| format!("{:.3}", t)),
        Some(Value::String(s)) => {
            let p = s.strip_suffix('%')?;
            p.parse::<f64>().ok().filter(|x| (0.0..=100.0).contains(x)).map(|x| format!("{}%", x))
        }
        _ => None,
    }
}

/// The smallest JPEG (bytes) a frame with something in it makes at `px`.
fn flat_floor(px: u32) -> usize {
    1500 + (px as usize * px as usize) / 80
}

/// { path, px, at?, meta? } → { url, w?, h?, duration? }: the frame as a data URL (with `meta`: the video's size and
/// length, read while it was open — never cached).
pub async fn still(app: &AppHandle, o: &Value) -> Result<Value, String> {
    let path = o.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if path.is_empty() {
        return Err("no path".into());
    }
    let px = o.get("px").and_then(|v| v.as_u64()).unwrap_or(320).clamp(32, 1920) as u32;
    let at = start_of(o.get("at"));
    let meta = o.get("meta").and_then(|v| v.as_bool()).unwrap_or(false);
    let lib = load_lib(app)?;
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("stills");
    tauri::async_runtime::spawn_blocking(move || frame_of(&lib, Path::new(&path), px, at, meta, &cache)).await.map_err(|e| e.to_string())?
}

fn frame_of(lib: &Arc<Lib>, path: &Path, px: u32, at: Option<String>, meta: bool, cache: &Path) -> Result<Value, String> {
    let md = std::fs::metadata(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    let mtime = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
    let key = format!("{:x}", Sha256::digest(format!("{}|{}|{}|{}|{}", path.display(), md.len(), mtime, px, at.as_deref().unwrap_or("auto")).as_bytes()));
    let kept = cache.join(format!("{}.jpg", key));
    if !meta {
        if let Ok(b) = std::fs::read(&kept) {
            if !b.is_empty() {
                return Ok(json!({ "url": url_of(&b) }));
            }
        }
    }
    let _slot = Slot::take();
    let tries: Vec<String> = match at {
        Some(t) => vec![t],
        None => vec!["10%".into(), "25%".into(), "0".into()],
    };
    let mut best: Option<(Vec<u8>, Value)> = None;
    let mut why = String::from("no frame");
    for t in &tries {
        match grab(lib, path, px, t, meta) {
            Ok((b, m)) => {
                let good = b.len() >= flat_floor(px);
                if best.as_ref().map(|(x, _)| b.len() > x.len()).unwrap_or(true) {
                    best = Some((b, m));
                }
                if good {
                    break;
                }
            }
            Err(e) => why = e,
        }
    }
    let (bytes, m) = best.ok_or(why)?;
    if std::fs::create_dir_all(cache).is_ok() {
        let _ = std::fs::write(&kept, &bytes);
        static WRITES: AtomicU64 = AtomicU64::new(0);
        if WRITES.fetch_add(1, Ordering::Relaxed) % 100 == 99 {
            sweep(cache, KEEP);
        }
    }
    let mut out = json!({ "url": url_of(&bytes) });
    if let (Some(o), Some(m)) = (out.as_object_mut(), m.as_object()) {
        for (k, v) in m {
            o.insert(k.clone(), v.clone());
        }
    }
    Ok(out)
}

/// At most this many stills kept: past it, the oldest go.
const KEEP: usize = 3000;
fn sweep(cache: &Path, keep: usize) {
    let Ok(rd) = std::fs::read_dir(cache) else { return };
    let mut all: Vec<(std::time::SystemTime, PathBuf)> = rd.flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
    if all.len() <= keep {
        return;
    }
    all.sort();
    let drop = all.len() - keep * 2 / 3;
    for (_, p) in all.into_iter().take(drop) {
        let _ = std::fs::remove_file(p);
    }
}

fn url_of(b: &[u8]) -> String {
    format!("data:image/jpeg;base64,{}", kurokawa_shell::util::b64_encode(b))
}

/// One core: the file opened at `start`, its first frame written into a folder of its own, read back.
fn grab(lib: &Arc<Lib>, path: &Path, px: u32, start: &str, meta: bool) -> Result<(Vec<u8>, Value), String> {
    static N: AtomicU64 = AtomicU64::new(0);
    let dir: PathBuf = std::env::temp_dir().join(format!("kt-still-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {}", dir.display(), e))?;
    let res = (|| {
        let ctx = unsafe { (lib.create)() };
        if ctx.is_null() {
            return Err("mpv_create failed".to_string());
        }
        let mpv = Mpv { lib: lib.clone(), ctx };
        let scale = format!("lavfi=[scale='min({px},iw)':'min({px},ih)':force_original_aspect_ratio=decrease]");
        let out = dir.to_string_lossy().into_owned();
        for (k, v) in [
            ("config", "no"),
            ("terminal", "no"),
            ("msg-level", "all=error"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("osc", "no"),
            ("input-default-bindings", "no"),
            ("media-controls", "no"),
            ("vo", "image"),
            ("vo-image-format", "jpg"),
            ("vo-image-jpeg-quality", "82"),
            ("vo-image-outdir", out.as_str()),
            ("frames", "1"),
            ("audio", "no"),
            ("sid", "no"),
            ("sub-auto", "no"),
            ("audio-display", "no"),
            ("hwdec", "no"),
            ("hr-seek", "yes"),
            ("start", start),
            ("vf", scale.as_str()),
        ] {
            if let Err(e) = mpv.set_option(k, v) {
                eprintln!("[kt::still] option {}={} not taken: {}", k, v, e);
            }
        }
        let rc = unsafe { (lib.initialize)(ctx) };
        if rc < 0 {
            return Err(format!("mpv init: {}", mpv.err(rc)));
        }
        let file = path.to_string_lossy().into_owned();
        mpv.command(&["loadfile", &file, "replace"])?;
        let mut info = json!({});
        let until = Instant::now() + Duration::from_secs(20);
        while Instant::now() < until {
            let ev = unsafe { (lib.wait_event)(ctx, 0.25) };
            if ev.is_null() {
                continue;
            }
            let id = unsafe { (*ev).event_id };
            if id == EVENT_FILE_LOADED && meta {
                let num = |n: &str| mpv.get_property(n).ok().and_then(|s| s.parse::<f64>().ok());
                info = json!({ "w": num("width"), "h": num("height"), "duration": num("duration") });
            }
            if id == EVENT_END_FILE || id == EVENT_SHUTDOWN {
                break;
            }
        }
        drop(mpv);
        let mut files: Vec<PathBuf> = std::fs::read_dir(&dir).map_err(|e| e.to_string())?.filter_map(|e| e.ok().map(|e| e.path())).collect();
        files.sort();
        let first = files.into_iter().next().ok_or_else(|| "mpv wrote no frame".to_string())?;
        let b = std::fs::read(&first).map_err(|e| e.to_string())?;
        if b.is_empty() {
            return Err("mpv wrote an empty frame".into());
        }
        Ok((b, info))
    })();
    let _ = std::fs::remove_dir_all(&dir);
    res
}

/// { id, ext, size, offset?, b64?, drop? } → { path, have }: a background video's copy on disk for mpv (the library keeps
/// it in the web view's storage): `b64` written at `offset` (0 starts it afresh); `have` once the file is `size` long;
/// `drop`: the copy removed (its entry deleted).
pub fn bg_file(app: &AppHandle, o: &Value) -> Result<Value, String> {
    let id = o.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let ext = o.get("ext").and_then(|v| v.as_str()).unwrap_or("mp4");
    if id.is_empty() || id.len() > 40 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') || ext.len() > 5 || !ext.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("bad name".into());
    }
    let size = o.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("bgvideo");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if o.get("drop").and_then(|v| v.as_bool()).unwrap_or(false) {
        for e in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            if e.path().file_stem().map(|s| s == id).unwrap_or(false) {
                let _ = std::fs::remove_file(e.path());
            }
        }
        return Ok(json!({ "have": false }));
    }
    let file = dir.join(format!("{}.{}", id, ext));
    if let Some(b64) = o.get("b64").and_then(|v| v.as_str()) {
        use std::io::{Seek, SeekFrom, Write};
        let offset = o.get("offset").and_then(|v| v.as_u64()).unwrap_or(0);
        let bytes = kurokawa_shell::util::b64_decode(b64);
        let mut f = std::fs::OpenOptions::new().create(true).write(true).truncate(offset == 0).open(&file).map_err(|e| e.to_string())?;
        f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
        f.write_all(&bytes).map_err(|e| e.to_string())?;
    }
    let have = size > 0 && std::fs::metadata(&file).map(|m| m.len() == size).unwrap_or(false);
    Ok(json!({ "path": file.to_string_lossy(), "have": have }))
}
