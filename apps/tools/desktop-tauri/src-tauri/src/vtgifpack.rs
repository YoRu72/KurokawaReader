// Tools 0.24 (Capture): GIFs by the High-quality GIF add-on — a SEPARATE program from its own pack (the «gif» pack,
// vtffmpeg.rs pack_gif; built from its own source by .github/workflows/pack-gif.yml), run here as a child process:
// never linked into this shell, nothing of it compiled in. Two stages, planned by burnplan.rs (pack_*; the page's
// twin is src/capture/clipPlan.ts):
//   stage 1 — FRAMES: ffmpeg (the ffmpeg pack's) writes the frames as numbered PNG files into a work folder of their
//             own (the built-in encoder's stage-1 plan — vtgif.rs frames_of_video / frames_of_stills: subtitles drawn
//             in, the shape cut out, at the GIF's rate and width — with its tail made PNG files). Files cannot be
//             «a few at a time», so the run is bounded by the disk: the space free where the work folder is is
//             checked against the need first, and the run refused with a clear reason when it does not fit;
//   stage 2 — GIF: the add-on's program run on those files (burnplan::pack_args — the one flag table), in the work
//             folder, writing the GIF straight to `out`.
// kt:gifAddon({ id, kind: "video" | "stills" | "frames", …kt:gif's or kt:gifStills's fields, estimate? }) →
//   { code, log, out, encoder: "addon", frames, bytes, cancelled } (estimate: { code, bytes });
//   «pack:gif» (code 127) when the add-on is not here; «space:<need>:<free>» and «frames:<n>:<max>» when refused;
// - progress as kt:ffmpegProgress { id, time, stage } — seconds of the GIF made: stage 1 from ffmpeg's progress lines
//   (the first half), stage 2 from the program's own «n / m» lines when it prints any (the second half), else by stage;
// - cancel: kt:gifAddonCancel(id) — the running child's whole tree ended (ffmpeg's or the program's);
// - the work folder is removed after every run, done, failed or cancelled (burnplan::pack_cleanup); a GIF left
//   unfinished is removed too.
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::burnplan::{self as bp};
use crate::vtburn::{flag, num, reason, text};
use crate::vtools::blocking;
use crate::{filecmds, vtffmpeg, vtgif, vtproc};

static CANCELLED: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());
static RUNNING: Mutex<Vec<(String, u32)>> = Mutex::new(Vec::new());

fn cancelled(id: &str) -> bool {
    let mut g = match CANCELLED.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    g.retain(|(_, at)| at.elapsed() < Duration::from_secs(3600));
    g.iter().any(|(x, _)| x == id)
}
fn forget_cancel(id: &str) {
    if let Ok(mut g) = CANCELLED.lock() {
        g.retain(|(x, _)| x != id);
    }
}
/// kt:gifAddonCancel(id): whichever child runs for it is ended with its tree.
pub fn cancel(id: &str) {
    if let Ok(mut g) = CANCELLED.lock() {
        g.push((id.to_string(), Instant::now()));
    }
    let pids: Vec<u32> = RUNNING.lock().map(|g| g.iter().filter(|(x, _)| x == id).map(|(_, p)| *p).collect()).unwrap_or_default();
    for p in pids {
        vtproc::kill_tree(p);
    }
    // (Its fonts being dumped or a stage-1 plan's ffmpeg: those ended too.)
    vtgif::cancel(id);
}
fn lossy(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}
fn cancelled_reply() -> Value {
    json!({ "code": 255, "cancelled": true, "log": "cancelled" })
}

/// Whether the add-on's program is here, and its version.
pub fn status() -> Value {
    match vtffmpeg::gif_installed() {
        Some(v) => json!({ "ok": true, "version": v, "path": lossy(&vtffmpeg::pack_gif()) }),
        None => json!({ "ok": false, "why": "pack:gif" }),
    }
}

/// The run's settings for the program (the same fields as the built-in encoder's).
fn ask_of(o: &Value, fps: f64, w: u32, out: &str) -> bp::PackAsk {
    let pct = |k: &str| o.get(k).and_then(|v| v.as_f64()).filter(|x| x.is_finite()).map(|x| x.clamp(0.0, 100.0) as u8);
    bp::PackAsk {
        fps: fps.round().max(1.0) as u32,
        width: w,
        quality: { let q = text(o, "quality"); if q.is_empty() { "balanced".to_string() } else { q } },
        motion: pct("motion"),
        lossy: pct("lossy"),
        fast: flag(o, "fast"),
        loops: o.get("loop").and_then(|v| v.as_i64()).unwrap_or(0),
        out: out.to_string(),
    }
}

/// One child run to its end: its lines (stdout and stderr, split at \n and \r) given to `on_line`, its pid kept for
/// cancel; the last 64 KB of what it said returned with its exit.
fn run_child<F: FnMut(&str) + Send + 'static>(id: &str, mut cmd: std::process::Command, on_line: F) -> Result<(bool, String), Value> {
    cmd.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).stdin(std::process::Stdio::null());
    let mut child = match vtproc::spawn(&mut cmd) {
        Ok(c) => c,
        Err(e) => return Err(json!({ "code": 127, "log": vtproc::spawn_error(e) })),
    };
    let pid = child.id();
    if let Ok(mut g) = RUNNING.lock() {
        g.push((id.to_string(), pid));
    }
    let keep = Arc::new(Mutex::new(Vec::<u8>::new()));
    let sink = Arc::new(Mutex::new(on_line));
    let mut threads = Vec::new();
    let readers: Vec<Box<dyn Read + Send>> = [child.stdout.take().map(|x| Box::new(x) as Box<dyn Read + Send>), child.stderr.take().map(|x| Box::new(x) as Box<dyn Read + Send>)].into_iter().flatten().collect();
    for mut r in readers {
        let keep = keep.clone();
        let sink = sink.clone();
        threads.push(std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            let mut line: Vec<u8> = Vec::new();
            loop {
                match r.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if let Ok(mut k) = keep.lock() {
                            k.extend_from_slice(&buf[..n]);
                            if k.len() > 65536 {
                                let cut = k.len() - 65536;
                                k.drain(..cut);
                            }
                        }
                        for &b in &buf[..n] {
                            if b == b'\n' || b == b'\r' {
                                if !line.is_empty() {
                                    let s = String::from_utf8_lossy(&line).into_owned();
                                    if let Ok(mut f) = sink.lock() {
                                        (*f)(&s);
                                    }
                                    line.clear();
                                }
                            } else if line.len() < 4096 {
                                line.push(b);
                            }
                        }
                    }
                }
            }
        }));
    }
    let status = child.wait().ok();
    for t in threads {
        let _ = t.join();
    }
    vtproc::forget_job(pid);
    if let Ok(mut g) = RUNNING.lock() {
        g.retain(|(x, p)| !(x == id && *p == pid));
    }
    let log = keep.lock().map(|k| String::from_utf8_lossy(&k).into_owned()).unwrap_or_default();
    Ok((status.map(|s| s.success()).unwrap_or(false), log))
}

/// The frame files stage 1 wrote, in order.
fn frame_files(work: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(work)
        .map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with("frame") && n.ends_with(".png")).collect())
        .unwrap_or_default();
    v.sort();
    v
}

fn run_in(app: &AppHandle, id: &str, o: &Value, work: &Path) -> Value {
    let bin = vtffmpeg::pack_gif();
    if !bin.is_file() {
        return json!({ "code": 127, "log": "pack:gif" });
    }
    let estimate = flag(o, "estimate");
    let ready = text(o, "kind") == "frames";
    let stills = text(o, "kind") == "stills";
    let plan = if ready { vtgif::frames_ready(o) } else if stills { vtgif::frames_of_stills(o, work) } else { vtgif::frames_of_video(app, id, o, work, estimate) };
    let (fr, out) = match plan {
        Ok(x) => x,
        Err(v) => return v,
    };
    if cancelled(id) {
        return cancelled_reply();
    }
    // (Bounded by the disk: the frames as files need room; refused before anything is written when it does not fit.)
    let n = bp::pack_frame_count(fr.len, fr.fps.round().max(1.0) as u32);
    if n > bp::PACK_MAX_FRAMES + 1 {
        return json!({ "code": 1, "log": format!("frames:{}:{}", n, bp::PACK_MAX_FRAMES) });
    }
    let need = bp::pack_disk_need(fr.w, fr.h, n);
    let free = filecmds::free_space(work);
    if !bp::pack_fits(free, need) {
        return json!({ "code": 1, "log": format!("space:{}:{}", need, free) });
    }
    let full = if stills || ready { fr.len } else { (num(o, "b", 0.0) - num(o, "a", 0.0)).max(0.04) };
    let len = fr.len.max(0.04);
    // Stage 1: the frames as numbered PNG files.
    let args = bp::pack_png_args(&fr.args, &lossy(work));
    let app1 = app.clone();
    let id1 = id.to_string();
    let quiet = estimate;
    let mut last = Instant::now() - Duration::from_secs(1);
    let (ok1, log1) = match run_child(id, vtproc::command(&vtffmpeg::binary(), &args), move |l| {
        if let Some(v) = l.strip_prefix("out_time_us=").or_else(|| l.strip_prefix("out_time_ms=")) {
            if let Ok(us) = v.trim().parse::<f64>() {
                if !quiet && last.elapsed() >= Duration::from_millis(300) {
                    last = Instant::now();
                    let t = (us / 1e6).clamp(0.0, len);
                    let _ = app1.emit("kt:ffmpegProgress", json!({ "id": id1, "time": full * 0.5 * t / len, "stage": "frames", "done": false }));
                }
            }
        }
    }) {
        Ok(x) => x,
        Err(v) => {
            let m = text(&v, "log");
            return if m.starts_with("ENOENT") { json!({ "code": 127, "log": "pack:ffmpeg" }) } else { v };
        }
    };
    if cancelled(id) {
        return cancelled_reply();
    }
    let frames = frame_files(work);
    if !ok1 || frames.is_empty() {
        let r = reason(&log1);
        return json!({ "code": 1, "cancelled": false, "log": if r.is_empty() { "no frame decoded".to_string() } else { r } });
    }
    // Stage 2: the add-on's program on those files, in the work folder.
    let target: PathBuf = if estimate { work.join("sample.gif") } else { PathBuf::from(&out) };
    let ask = ask_of(o, fr.fps, fr.w, &lossy(&target));
    let mut cmd = vtproc::command(&bin, &bp::pack_args(&ask, &frames));
    cmd.current_dir(work);
    let app2 = app.clone();
    let id2 = id.to_string();
    let mut last2 = Instant::now() - Duration::from_secs(1);
    let _ = app.emit("kt:ffmpegProgress", json!({ "id": id, "time": full * 0.5, "stage": "gif", "done": false }));
    let (ok2, log2) = match run_child(id, cmd, move |l| {
        if quiet || last2.elapsed() < Duration::from_millis(300) {
            return;
        }
        if let Some((a, b)) = bp::pack_progress(l) {
            last2 = Instant::now();
            let _ = app2.emit("kt:ffmpegProgress", json!({ "id": id2, "time": full * (0.5 + 0.5 * a as f64 / b as f64), "stage": "gif", "done": false }));
        }
    }) {
        Ok(x) => x,
        Err(v) => return json!({ "code": 127, "log": format!("pack:gif {}", text(&v, "log")) }),
    };
    let bytes = std::fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
    if cancelled(id) || !ok2 || bytes == 0 {
        let _ = std::fs::remove_file(&target);
        if cancelled(id) {
            return cancelled_reply();
        }
        let tail: String = log2.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("the add-on failed").chars().take(300).collect();
        return json!({ "code": 1, "cancelled": false, "log": tail });
    }
    if estimate {
        return json!({ "code": 0, "bytes": (bytes as f64 * full / len).round() as u64, "sample": bytes, "frames": frames.len() });
    }
    let _ = app.emit("kt:ffmpegProgress", json!({ "id": id, "time": full, "stage": "gif", "done": true }));
    json!({ "code": 0, "log": "", "out": out, "encoder": "addon", "frames": frames.len(), "bytes": bytes, "cancelled": false })
}

/// One GIF made (or measured) by the add-on; the work folder always removed afterwards.
pub fn gif_addon(app: &AppHandle, id: &str, o: &Value) -> Value {
    forget_cancel(id);
    let temp = lossy(&std::env::temp_dir());
    let work = PathBuf::from(bp::pack_work_dir(&temp, id));
    let _ = std::fs::remove_dir_all(&work);
    if let Err(e) = std::fs::create_dir_all(&work) {
        return json!({ "code": 1, "log": e.to_string() });
    }
    let r = run_in(app, id, o, &work);
    for p in bp::pack_cleanup(&lossy(&work), &text(o, "out")) {
        let _ = std::fs::remove_dir_all(&p);
    }
    forget_cancel(id);
    r
}

/* ---------- the commands ---------- */

/// kt:gifAddon(o) → { code, log, out, encoder, frames, bytes, cancelled }; kt:ffmpegProgress meanwhile.
#[tauri::command]
pub async fn kt_gif_addon(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = text(&o, "id");
    blocking(move || gif_addon(&app, &id, &o)).await
}

/// kt:gifAddonCancel(id).
#[tauri::command]
pub async fn kt_gif_addon_cancel(id: String) -> Result<(), String> {
    blocking(move || cancel(&id)).await
}

/// kt:gifAddonStatus → { ok, version, path } | { ok: false, why: "pack:gif" }.
#[tauri::command]
pub async fn kt_gif_addon_status() -> Result<Value, String> {
    blocking(status).await
}
