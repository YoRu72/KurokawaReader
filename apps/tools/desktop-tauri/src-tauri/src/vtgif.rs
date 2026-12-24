// Tools 0.24 (Capture): the PC shell's GIFs made by the app's own encoder (kt-core's gifenc.rs), in two stages:
//   stage 1 — FRAMES: ffmpeg (the pack's) turns the source into frames, raw RGBA on its stdout, one frame read at a
//             time (never the whole clip in memory, nothing written to disk): a video's range (frames_of_video), or
//             still pictures in order (frames_of_stills);
//   stage 2 — GIF: those frames converted by gifenc.rs (encode_frames).
// kt:gif({ id, input, out, a, b, shape, cropPos, srcW, srcH, gifFps, gifWidth, quality, motion?, lossy?, fast?, loop,
// subs, assText?, assPath?, fonts?, fallbackFont?, estimate? }) → { code, log, out, encoder, frames, bytes, cancelled };
// kt:gif({ id, kind: "frames", args, w, h, fps, out, quality, motion?, lossy?, fast?, loop }) → the same, from a list of the
//   page's own planning (the GIF section, src/gif/plan.ts): ffmpeg's arguments ending in raw RGBA on its stdout;
// kt:gifStills({ id, files, out, fps, maxWidth, quality, motion?, lossy?, fast?, loop }) → the same, from pictures:
// - ffmpeg (the pack's) decodes the segment — the subtitles drawn in by libass with complex shaping, their fonts
//   folder made as the clips' is (vtburn.rs: the video's attachments, the fonts handed over, the Arabic fallback, and
//   Arabic text in a missing font given the fallback), the shape cut out, at the GIF's rate and size
//   (burnplan::gif_frames_args) — to raw RGBA on its stdout, read here frame by frame into the encoder: nothing as
//   large as the raw frames is ever written;
// - quality «small» / «balanced» / «best» (colours, dithering) with motion quality and lossy LZW 0–100 (each the
//   quality's own when not given) and «fast»; loop (0 for ever, -1 once, n more times);
// - progress as kt:ffmpegProgress { id, time } (seconds of the GIF made), done at the end;
// - cancel: kt:gifCancel(id) — the encoder stops at the next frame and ffmpeg's tree is ended; the file is removed;
// - estimate: true → the first 1.5 s made in the working folder and measured: { code, bytes } for the whole segment.
use std::io::{BufReader, BufWriter, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use kt_core::gifenc;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::burnplan::{self as bp};
use crate::vtburn::{fallback_family, flag, fonts_folder, num, reason, request, safe_name, strings, text};
use crate::vtools::blocking;
use crate::{vtffmpeg, vtproc};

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
/// kt:gifCancel(id).
pub fn cancel(id: &str) {
    if let Ok(mut g) = CANCELLED.lock() {
        g.push((id.to_string(), Instant::now()));
    }
    let pid = RUNNING.lock().ok().and_then(|g| g.iter().find(|(x, _)| x == id).map(|(_, p)| *p));
    if let Some(pid) = pid {
        vtproc::kill_tree(pid);
    }
    // (Its fonts being dumped: that run ended too.)
    vtffmpeg::cancel(&format!("{}-fonts", id));
}
fn lossy(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// The source's picture size, when the page did not know it.
fn probe_size(input: &str) -> (u32, u32) {
    let p = vtffmpeg::probe(input);
    if let Some(Value::Array(st)) = p.get("streams") {
        for s in st.iter() {
            if s.get("codec_type").and_then(|v| v.as_str()) == Some("video") {
                let w = s.get("width").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                let h = s.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                if w > 0 && h > 0 {
                    return (w, h);
                }
            }
        }
    }
    (0, 0)
}

/// One GIF made (or measured).
pub fn gif(app: &AppHandle, id: &str, o: &Value) -> Value {
    forget_cancel(id);
    let work = std::env::temp_dir().join(format!("kt-gif-{}", safe_name(id)));
    let _ = std::fs::remove_dir_all(&work);
    if let Err(e) = std::fs::create_dir_all(&work) {
        return json!({ "code": 1, "log": e.to_string() });
    }
    let r = gif_in(app, id, o, &work);
    let _ = std::fs::remove_dir_all(&work);
    forget_cancel(id);
    r
}

/// The encoder's options from a request.
pub(crate) fn options(o: &Value) -> gifenc::Options {
    let pct = |k: &str| o.get(k).and_then(|v| v.as_f64()).filter(|x| x.is_finite()).map(|x| x.clamp(0.0, 100.0) as u8);
    gifenc::Options {
        quality: gifenc::Quality::parse(&text(o, "quality")),
        loops: match o.get("loop").and_then(|v| v.as_i64()) {
            Some(n) if n < 0 => None,
            Some(n) => Some(n.min(65535) as u16),
            None => Some(0),
        },
        motion: pct("motion"),
        lossy: pct("lossy"),
        fast: flag(o, "fast"),
    }
}

/// Stage 1's work, ready to run: ffmpeg's arguments (frames on stdout), the frames' size and rate, the length in s.
/// (Also the High-quality GIF add-on's stage 1 — vtgifpack.rs —, with the tail made numbered PNG files.)
pub(crate) struct Frames {
    pub(crate) args: Vec<String>,
    pub(crate) w: u32,
    pub(crate) h: u32,
    pub(crate) fps: f64,
    pub(crate) len: f64,
}

/// Stage 1 for a video's range: the subtitles' fonts folder made (when they are drawn in), the plan.
pub(crate) fn frames_of_video(app: &AppHandle, id: &str, o: &Value, work: &Path, estimate: bool) -> Result<(Frames, String), Value> {
    let mut q = request(o);
    q.output = bp::Output::Gif;
    if q.src_w == 0 || q.src_h == 0 {
        let (w, h) = probe_size(&q.input);
        q.src_w = w;
        q.src_h = h;
    }
    let (w, h) = bp::gif_frame_size(&q);
    if w == 0 || h == 0 || w > 4096 || h > 4096 {
        return Err(json!({ "code": 1, "log": "the picture's size is not known" }));
    }
    if q.subs == bp::Subs::Burn {
        let mut ass = text(o, "assText");
        if ass.is_empty() {
            let p = text(o, "assPath");
            if !p.is_empty() {
                ass = std::fs::read(&p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
            }
        }
        if ass.is_empty() {
            return Err(json!({ "code": 1, "log": "no subtitle to burn in" }));
        }
        // (A fonts folder the page already made — the engine's subPlan — is used as it is.)
        let given_dir = text(o, "fontsDir");
        if !given_dir.is_empty() && text(o, "assText").is_empty() {
            q.ass = Some(text(o, "assPath"));
            q.fonts_dir = Some(given_dir);
        } else {
            let fd = work.join("fonts");
            let family = fallback_family(o);
            let have = fonts_folder(id, &q.input, &fd, &strings(o, "fonts"), &text(o, "fallbackFont"), &family);
            let (fixed, changed) = bp::ass_default_font(&ass, &have, &family);
            let ap = work.join("clip.ass");
            if let Err(e) = std::fs::write(&ap, fixed) {
                return Err(json!({ "code": 1, "log": e.to_string() }));
            }
            q.ass = Some(lossy(&ap));
            q.fonts_dir = Some(lossy(&fd));
            let _ = app.emit("kt:burnFonts", json!({ "id": id, "replaced": changed }));
        }
        if cancelled(id) {
            return Err(json!({ "code": 255, "cancelled": true, "log": "cancelled" }));
        }
    }
    let full = (q.b - q.a).max(0.04);
    if estimate {
        q.b = q.a + full.min(1.5);
    }
    let len = (q.b - q.a).max(0.04);
    Ok((Frames { args: bp::gif_frames_args(&q, "pipe:1"), w, h, fps: q.gif_fps.max(1) as f64, len }, q.out.clone()))
}

/// Stage 1 for still pictures in order (the gallery's «frames → GIF»).
pub(crate) fn frames_of_stills(o: &Value, work: &Path) -> Result<(Frames, String), Value> {
    let files = strings(o, "files");
    if files.is_empty() {
        return Err(json!({ "code": 1, "log": "no pictures" }));
    }
    let fps = num(o, "fps", 10.0).clamp(1.0, 50.0) as u32;
    let (fw, fh) = probe_size(&files[0]);
    let (w, h) = bp::images_size(fw, fh, num(o, "maxWidth", 480.0).max(16.0) as u32);
    if w == 0 || w > 4096 || h > 4096 {
        return Err(json!({ "code": 1, "log": "the first picture could not be read" }));
    }
    let list = work.join("stills.txt");
    if let Err(e) = std::fs::write(&list, bp::images_list(&files, fps)) {
        return Err(json!({ "code": 1, "log": e.to_string() }));
    }
    let len = files.len() as f64 / fps as f64;
    Ok((Frames { args: bp::images_frames_args(&lossy(&list), fps, w, h), w, h, fps: fps as f64, len }, text(o, "out")))
}

/// Stage 2: ffmpeg run on stage 1's plan, its frames read one by one into the encoder, the GIF written to `out`.
fn encode_frames(app: &AppHandle, id: &str, fr: &Frames, opt: gifenc::Options, out: &Path, quiet: bool) -> Result<gifenc::Stats, Value> {
    let mut child = match vtproc::spawn(&mut vtproc::command(&vtffmpeg::binary(), &fr.args)) {
        Ok(c) => c,
        Err(e) => {
            let m = vtproc::spawn_error(e);
            return Err(json!({ "code": 127, "log": if m.starts_with("ENOENT") { "pack:ffmpeg".to_string() } else { m } }));
        }
    };
    let pid = child.id();
    if let Ok(mut g) = RUNNING.lock() {
        g.push((id.to_string(), pid));
    }
    // (stderr read on the side, its last 64 KB kept: ffmpeg's reason when it fails.)
    let err_thread = child.stderr.take().map(|mut se| {
        std::thread::spawn(move || {
            let mut keep: Vec<u8> = Vec::new();
            let mut buf = [0u8; 8192];
            loop {
                match se.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        keep.extend_from_slice(&buf[..n]);
                        if keep.len() > 65536 {
                            let cut = keep.len() - 65536;
                            keep.drain(..cut);
                        }
                    }
                }
            }
            String::from_utf8_lossy(&keep).into_owned()
        })
    });
    let fps = fr.fps;
    let result = match (child.stdout.take(), std::fs::File::create(out)) {
        (Some(so), Ok(f)) => {
            let app2 = app.clone();
            let id2 = id.to_string();
            let mut last = Instant::now() - Duration::from_secs(1);
            gifenc::encode_raw(BufReader::with_capacity(1 << 20, so), BufWriter::with_capacity(1 << 18, f), fr.w as u16, fr.h as u16, fps, opt, move |n| {
                if !quiet && last.elapsed() >= Duration::from_millis(300) {
                    last = Instant::now();
                    let _ = app2.emit("kt:ffmpegProgress", json!({ "id": id2, "time": n as f64 / fps, "done": false }));
                }
                !cancelled(&id2)
            })
            .map(|(_, st)| st)
        }
        (_, Err(e)) => Err(e),
        (None, _) => Err(std::io::Error::new(std::io::ErrorKind::Other, "no stdout")),
    };
    if result.is_err() {
        vtproc::kill_tree(pid);
    }
    let status = child.wait().ok();
    vtproc::forget_job(pid);
    if let Ok(mut g) = RUNNING.lock() {
        g.retain(|(x, _)| x != id);
    }
    let log = err_thread.and_then(|t| t.join().ok()).unwrap_or_default();
    let ok_exit = status.map(|s| s.success()).unwrap_or(false);
    match result {
        Ok(st) if ok_exit && st.frames_in > 0 && !cancelled(id) => Ok(st),
        other => {
            let _ = std::fs::remove_file(out);
            if cancelled(id) {
                return Err(json!({ "code": 255, "cancelled": true, "log": "cancelled" }));
            }
            let r = reason(&log);
            let why = match other {
                Ok(st) if st.frames_in == 0 && r.is_empty() => "no frame decoded".to_string(),
                Err(e) if r.is_empty() => e.to_string(),
                _ => r,
            };
            Err(json!({ "code": 1, "cancelled": false, "log": why }))
        }
    }
}

/// Stage 1 planned by the page (kind «frames»): its list as given — as kt:ffmpeg takes one —, but only one whose
/// frames come here as raw RGBA, of a size and rate the encoder takes.
pub(crate) fn frames_ready(o: &Value) -> Result<(Frames, String), Value> {
    let bad = |m: &str| Err(json!({ "code": 1, "log": m }));
    let args = strings(o, "args");
    let (w, h, fps) = (num(o, "w", 0.0), num(o, "h", 0.0), num(o, "fps", 0.0));
    if args.last().map(|x| x != "pipe:1").unwrap_or(true) || !args.iter().any(|x| x == "rawvideo") || !args.iter().any(|x| x == "rgba") {
        return bad("args");
    }
    if !(1.0..=4096.0).contains(&w) || !(1.0..=4096.0).contains(&h) || !(1.0..=100.0).contains(&fps) {
        return bad("the picture's size is not known");
    }
    let out = text(o, "out");
    if out.is_empty() {
        return bad("no file to write");
    }
    Ok((Frames { args, w: w as u32, h: h as u32, fps, len: num(o, "len", 0.0).max(0.04) }, out))
}

fn gif_in(app: &AppHandle, id: &str, o: &Value, work: &Path) -> Value {
    if text(o, "kind") == "frames" {
        let (fr, out) = match frames_ready(o) {
            Ok(x) => x,
            Err(v) => return v,
        };
        return match encode_frames(app, id, &fr, options(o), Path::new(&out), false) {
            Ok(st) => {
                let _ = app.emit("kt:ffmpegProgress", json!({ "id": id, "time": fr.len, "done": true }));
                json!({ "code": 0, "log": "", "out": out, "encoder": "kt-gif", "frames": st.frames_out, "bytes": st.bytes, "cancelled": false })
            }
            Err(v) => v,
        };
    }
    let estimate = flag(o, "estimate");
    let (fr, out) = match frames_of_video(app, id, o, work, estimate) {
        Ok(x) => x,
        Err(v) => return v,
    };
    let full = (num(o, "b", 0.0) - num(o, "a", 0.0)).max(0.04);
    let path: PathBuf = if estimate { work.join("sample.gif") } else { PathBuf::from(&out) };
    match encode_frames(app, id, &fr, options(o), &path, estimate) {
        Ok(st) if estimate => json!({ "code": 0, "bytes": (st.bytes as f64 * full / fr.len).round() as u64, "sample": st.bytes, "frames": st.frames_in }),
        Ok(st) => {
            let _ = app.emit("kt:ffmpegProgress", json!({ "id": id, "time": full, "done": true }));
            json!({ "code": 0, "log": "", "out": out, "encoder": "kt-gif", "frames": st.frames_out, "bytes": st.bytes, "palettes": st.local_palettes, "cancelled": false })
        }
        Err(v) => v,
    }
}

/// Pictures (stills, an «All frames» batch) made into one GIF.
pub fn gif_stills(app: &AppHandle, id: &str, o: &Value) -> Value {
    forget_cancel(id);
    let work = std::env::temp_dir().join(format!("kt-gif-{}", safe_name(id)));
    let _ = std::fs::remove_dir_all(&work);
    if let Err(e) = std::fs::create_dir_all(&work) {
        return json!({ "code": 1, "log": e.to_string() });
    }
    let r = match frames_of_stills(o, &work) {
        Err(v) => v,
        Ok((fr, out)) => match encode_frames(app, id, &fr, options(o), Path::new(&out), false) {
            Ok(st) => {
                let _ = app.emit("kt:ffmpegProgress", json!({ "id": id, "time": fr.len, "done": true }));
                json!({ "code": 0, "log": "", "out": out, "encoder": "kt-gif", "frames": st.frames_out, "bytes": st.bytes, "cancelled": false })
            }
            Err(v) => v,
        },
    };
    let _ = std::fs::remove_dir_all(&work);
    forget_cancel(id);
    r
}

/* ---------- the commands ---------- */

/// kt:gif(o) → { code, log, out, encoder, frames, bytes, cancelled } (estimate: { code, bytes }); kt:ffmpegProgress meanwhile.
#[tauri::command]
pub async fn kt_gif(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = text(&o, "id");
    blocking(move || gif(&app, &id, &o)).await
}

/// kt:gifStills(o) → { code, log, out, encoder, frames, bytes, cancelled }; kt:ffmpegProgress meanwhile.
#[tauri::command]
pub async fn kt_gif_stills(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = text(&o, "id");
    blocking(move || gif_stills(&app, &id, &o)).await
}

/// kt:gifCancel(id) (either kind).
#[tauri::command]
pub async fn kt_gif_cancel(id: String) -> Result<(), String> {
    blocking(move || cancel(&id)).await
}
