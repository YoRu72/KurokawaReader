// Tools 0.24 (Capture, the editor's clips): the PC shell's clip job — burnplan.rs plans, this runs. One call,
// kt:burn({ id, input, out, a, b, segments?, join?, output, shape, cropPos, srcW, srcH, res, quality, mute, subs,
// softTrack?, softText?, copy, gifFps, gifWidth, assText?, assPath?, fonts?, fallbackFont?, fallbackFamily? }) → { code, log,
// encoder, args, out, cancelled, tried }:
// - burned-in subtitles: a working folder (<temp>/kt-burn-<id>) gets a fonts folder made of the video's own attached
//   fonts (dumped by the pack's ffmpeg), the fonts the page hands over (the user's library, a subtitle pack's) and the
//   app's default font (Uthman Taha Naskh); each font's family names are read (kt-core's fontnames); any line
//   whose font is not among them is given the default — Latin lines too (burnplan::ass_default_font); libass
//   draws the result with complex shaping;
// - the encoders: what `ffmpeg -encoders` lists, a hardware one kept only when it really encodes here (0.2 s of a test
//   picture; read once): tried in turn, best first (burnplan::encoder_order), until one works;
// - progress as kt:ffmpegProgress { id, time, size, speed, done } (the time counted across joined segments);
// - cancel: kt:burnCancel(id) — the run ended through ffmpeg's own kill path and no later attempt started;
// - the clip is written to «<out>.kt-part» and renamed into place at the end; the working folder is always removed;
//   a failure says ffmpeg's reason.
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter};

use kt_core::fontnames;

use crate::burnplan::{self as bp, Request};
use crate::vtools::blocking;
use crate::{vtffmpeg, vtproc};

static ENCODERS: Mutex<Option<Vec<String>>> = Mutex::new(None);
static CANCELLED: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());

pub(crate) fn text(o: &Value, k: &str) -> String {
    match o.get(k) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(v) => v.to_string(),
    }
}
pub(crate) fn num(o: &Value, k: &str, d: f64) -> f64 {
    o.get(k).and_then(|v| v.as_f64()).filter(|x| x.is_finite()).unwrap_or(d)
}
pub(crate) fn flag(o: &Value, k: &str) -> bool {
    o.get(k).and_then(|v| v.as_bool()).unwrap_or(false)
}
fn or(s: String, d: &str) -> String {
    if s.is_empty() { d.to_string() } else { s }
}
fn lossy(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}
pub(crate) fn strings(o: &Value, k: &str) -> Vec<String> {
    match o.get(k) {
        Some(Value::Array(xs)) => xs.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn request(o: &Value) -> Request {
    Request {
        input: text(o, "input"),
        out: text(o, "out"),
        a: num(o, "a", 0.0),
        b: num(o, "b", 0.0),
        output: bp::output_of(&text(o, "output")),
        shape: or(text(o, "shape"), "original"),
        crop_pos: num(o, "cropPos", 0.5),
        src_w: num(o, "srcW", 0.0).max(0.0) as u32,
        src_h: num(o, "srcH", 0.0).max(0.0) as u32,
        res: or(text(o, "res"), "keep"),
        quality: or(text(o, "quality"), "balanced"),
        mute: flag(o, "mute"),
        subs: bp::subs_of(&text(o, "subs")),
        ass: None,
        fonts_dir: None,
        soft_track: o.get("softTrack").and_then(|v| v.as_u64()).map(|n| n as u32),
        soft_text: o.get("softText").and_then(|v| v.as_bool()),
        copy: flag(o, "copy"),
        gif_fps: num(o, "gifFps", 12.0).max(1.0) as u32,
        gif_width: num(o, "gifWidth", 480.0).max(16.0) as u32,
    }
}

/// The encoders this computer's ffmpeg can really use (a hardware one tried on a test picture), read once.
pub fn encoders() -> Vec<String> {
    if let Some(v) = ENCODERS.lock().ok().and_then(|g| g.clone()) {
        return v;
    }
    let b = vtffmpeg::binary();
    let listed = match vtproc::run(&b, &["-hide_banner".to_string(), "-encoders".to_string()], Duration::from_secs(20), 4 << 20) {
        Ok(r) if r.code == Some(0) && !r.timed_out => bp::parse_encoders(&String::from_utf8_lossy(&r.out)),
        _ => Vec::new(),
    };
    let mut ok: Vec<String> = Vec::new();
    for e in listed.iter() {
        if !bp::PC_ENCODERS.contains(&e.as_str()) {
            continue;
        }
        if bp::is_hardware(e) {
            let args: Vec<String> = ["-hide_banner", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=320x180:r=25:d=0.2", "-frames:v", "4", "-vf", if e == "h264_nvenc" { "format=yuv420p" } else { "format=nv12" }, "-c:v", e.as_str(), "-f", "null", "-"].iter().map(|s| s.to_string()).collect();
            match vtproc::run(&b, &args, Duration::from_secs(20), 1 << 20) {
                Ok(r) if r.code == Some(0) && !r.timed_out => ok.push(e.clone()),
                _ => {}
            }
        } else {
            ok.push(e.clone());
        }
    }
    // (Nothing read — no ffmpeg yet —: not kept, so the next call asks again once the pack is there.)
    if !ok.is_empty() {
        if let Ok(mut g) = ENCODERS.lock() {
            *g = Some(ok.clone());
        }
    }
    ok
}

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
/// kt:burnCancel(id): the running attempt ended, none after it started.
pub fn cancel(id: &str) {
    if let Ok(mut g) = CANCELLED.lock() {
        g.push((id.to_string(), Instant::now()));
    }
    vtffmpeg::cancel(id);
}

pub(crate) fn safe_name(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' || c == ' ' { c } else { '_' }).collect();
    let t = t.trim().trim_matches('.').to_string();
    if t.is_empty() { "font".to_string() } else { t }
}

/// The fonts folder for libass: the video's attachments, the fonts handed over and the fallback; their families.
pub(crate) fn fonts_folder(id: &str, input: &str, dir: &Path, fonts: &[String], fallback: &str, family: &str) -> Vec<String> {
    let _ = std::fs::create_dir_all(dir);
    // The video's own fonts.
    let probe = vtffmpeg::probe(input);
    let mut args: Vec<String> = ["-y", "-hide_banner", "-nostdin", "-v", "error"].iter().map(|s| s.to_string()).collect();
    let mut n = 0;
    if let Some(Value::Array(st)) = probe.get("streams") {
        for s in st.iter() {
            if s.get("codec_type").and_then(|v| v.as_str()) != Some("attachment") {
                continue;
            }
            let idx = match s.get("index").and_then(|v| v.as_u64()) {
                Some(i) => i,
                None => continue,
            };
            let name = s.get("tags").and_then(|t| t.get("filename")).and_then(|v| v.as_str()).unwrap_or("");
            let mime = s.get("tags").and_then(|t| t.get("mimetype")).and_then(|v| v.as_str()).unwrap_or("");
            let lname = name.to_ascii_lowercase();
            let is_font = mime.contains("font") || mime.contains("truetype") || mime.contains("opentype") || [".ttf", ".otf", ".ttc", ".woff", ".woff2"].iter().any(|e| lname.ends_with(e));
            if !is_font || n >= 120 {
                continue;
            }
            args.push(format!("-dump_attachment:{}", idx));
            args.push(lossy(&dir.join(safe_name(if name.is_empty() { "font.ttf" } else { name }))));
            n += 1;
        }
    }
    if n > 0 {
        args.push("-i".into());
        args.push(input.to_string());
        // (ffmpeg says «no output file» after dumping them: the fonts are there all the same.)
        let _ = vtffmpeg::run(&format!("{}-fonts", id), &args, |_| {});
    }
    // The fonts handed over, then the fallback.
    for f in fonts.iter() {
        let p = Path::new(f);
        if let Some(nm) = p.file_name() {
            let _ = std::fs::copy(p, dir.join(safe_name(&nm.to_string_lossy())));
        }
    }
    let mut have: Vec<String> = Vec::new();
    if !fallback.is_empty() {
        let ext = Path::new(fallback).extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_else(|| "ttf".into());
        if std::fs::copy(fallback, dir.join(format!("KT-Fallback.{}", ext))).is_ok() {
            have.push(family.to_string());
        }
    }
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if let Ok(mut f) = std::fs::File::open(&p) {
                let fams = fontnames::families(&mut f);
                if fams.is_empty() {
                    have.push(fontnames::name_from_file(&e.file_name().to_string_lossy()));
                }
                have.extend(fams);
            }
        }
    }
    have
}

/// The family the page chose for missing fonts (its file sent as fallbackFont: the user's subtitle font, the
/// placeholder, the app's own — never a system font); the app's Uthman when none was named.
pub(crate) fn fallback_family(o: &Value) -> String {
    let f = text(o, "fallbackFamily");
    let f = f.trim();
    if f.is_empty() || f.len() > 128 || f.chars().any(|c| c.is_control() || c == ',' || c == '{' || c == '}' || c == '\\') {
        bp::FALLBACK_FAMILY.to_string()
    } else {
        f.to_string()
    }
}

/// ffmpeg's reason in its log: its error lines, not the progress lines.
pub(crate) fn reason(log: &str) -> String {
    let lines: Vec<&str> = log.lines().map(|l| l.trim()).filter(|l| !l.is_empty() && !l.contains('=') || l.contains("rror")).collect();
    let bad: Vec<&str> = lines.iter().copied().filter(|l| {
        let x = l.to_ascii_lowercase();
        ["error", "invalid", "not supported", "unsupported", "unknown", "failed", "could not", "cannot", "no such", "unable", "incompatible"].iter().any(|k| x.contains(k))
    }).collect();
    let pick = if bad.is_empty() { lines } else { bad };
    let n = pick.len();
    let s = pick[n.saturating_sub(2)..].join(" — ");
    s.chars().take(300).collect()
}

/// A run that did not make the clip: cancelled, or ffmpeg's reason.
fn failed(id: &str, log: &str, tried: Vec<String>) -> Value {
    let c = cancelled(id);
    let code: i64 = if c { 255 } else { 1 };
    let why = if c { "cancelled".to_string() } else { reason(log) };
    json!({ "code": code, "cancelled": c, "log": why, "tried": tried })
}

/// One clip made (several segments joined, when asked).
pub fn burn(app: &AppHandle, id: &str, o: &Value) -> Value {
    forget_cancel(id);
    let work = std::env::temp_dir().join(format!("kt-burn-{}", safe_name(id)));
    let _ = std::fs::remove_dir_all(&work);
    if let Err(e) = std::fs::create_dir_all(&work) {
        return json!({ "code": 1, "log": e.to_string() });
    }
    let r = burn_in(app, id, o, &work);
    let _ = std::fs::remove_dir_all(&work);
    forget_cancel(id);
    r
}

fn burn_in(app: &AppHandle, id: &str, o: &Value, work: &Path) -> Value {
    let mut q = request(o);
    let final_out = q.out.clone();
    let part = format!("{}.kt-part", final_out);
    // The subtitles to burn in, their fonts beside them.
    if q.subs == bp::Subs::Burn {
        let mut ass = text(o, "assText");
        if ass.is_empty() {
            let p = text(o, "assPath");
            if !p.is_empty() {
                ass = std::fs::read(&p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
            }
        }
        if ass.is_empty() {
            return json!({ "code": 1, "log": "no subtitle to burn in" });
        }
        let fd = work.join("fonts");
        let family = fallback_family(o);
        let have = fonts_folder(id, &q.input, &fd, &strings(o, "fonts"), &text(o, "fallbackFont"), &family);
        let (fixed, changed) = bp::ass_default_font(&ass, &have, &family);
        let ap = work.join("clip.ass");
        if let Err(e) = std::fs::write(&ap, fixed) {
            return json!({ "code": 1, "log": e.to_string() });
        }
        q.ass = Some(lossy(&ap));
        q.fonts_dir = Some(lossy(&fd));
        let _ = app.emit("kt:burnFonts", json!({ "id": id, "replaced": changed }));
    }
    // The segments: one, or several joined (each made alike, then put together without re-encoding).
    let mut segs: Vec<(f64, f64)> = Vec::new();
    if let Some(Value::Array(xs)) = o.get("segments") {
        for x in xs.iter() {
            let a = num(x, "a", f64::NAN);
            let b = num(x, "b", f64::NAN);
            if a.is_finite() && b.is_finite() && b > a {
                segs.push((a, b));
            }
        }
    }
    let join = flag(o, "join") && segs.len() > 1 && q.output != bp::Output::Gif;
    if !join {
        segs = vec![(q.a, q.b)];
    }
    let avail = if q.copy || q.output == bp::Output::Gif { Vec::new() } else { encoders() };
    let ext = match q.output {
        bp::Output::Mkv => "mkv",
        bp::Output::Gif => "gif",
        bp::Output::Mp4 => "mp4",
    };
    let mut tried: Vec<String> = Vec::new();
    let mut used = String::new();
    let mut used_args: Vec<String> = Vec::new();
    let mut parts: Vec<String> = Vec::new();
    let mut offset = 0.0f64;
    let mut log = String::new();
    for (k, (a, b)) in segs.iter().enumerate() {
        let mut one = q.clone();
        one.a = *a;
        one.b = *b;
        one.out = if join { lossy(&work.join(format!("part-{:03}.{}", k, ext))) } else { part.clone() };
        let mut attempts = bp::clip_attempts(&one, Some(avail.as_slice()), false);
        // (Joined: the encoder that worked for the first part makes the others too, so they join without re-encoding.)
        if !used.is_empty() && join {
            attempts.retain(|(e, _)| *e == used);
        }
        let mut done = false;
        for (enc, args) in attempts {
            if cancelled(id) {
                break;
            }
            tried.push(enc.clone());
            let app2 = app.clone();
            let id2 = id.to_string();
            let off = offset;
            let mut last = Instant::now() - Duration::from_secs(1);
            let r = vtffmpeg::run(id, &args, move |p| {
                let fin = p.get("done").and_then(|d| d.as_bool()).unwrap_or(false);
                if last.elapsed() < Duration::from_millis(300) && !fin {
                    return;
                }
                last = Instant::now();
                let mut m = Map::new();
                m.insert("id".into(), json!(id2));
                if let Value::Object(x) = p {
                    m.extend(x);
                }
                if let Some(t) = m.get("time").and_then(|t| t.as_f64()) {
                    m.insert("time".into(), json!(t + off));
                }
                m.insert("done".into(), json!(false));
                let _ = app2.emit("kt:ffmpegProgress", Value::Object(m));
            });
            let code = r.get("code").and_then(|c| c.as_i64()).unwrap_or(1);
            log = text(&r, "log");
            if code == 0 {
                used = enc;
                used_args = args;
                done = true;
                break;
            }
            let _ = std::fs::remove_file(&one.out);
        }
        if !done {
            let _ = std::fs::remove_file(&part);
            return failed(id, &log, tried);
        }
        parts.push(one.out.clone());
        offset += b - a;
    }
    if join {
        let list = work.join("parts.txt");
        if let Err(e) = std::fs::write(&list, bp::concat_list(&parts)) {
            return json!({ "code": 1, "log": e.to_string() });
        }
        let args = bp::concat_args(&lossy(&list), &part, &q.output);
        let r = vtffmpeg::run(id, &args, |_| {});
        if r.get("code").and_then(|c| c.as_i64()).unwrap_or(1) != 0 || cancelled(id) {
            let _ = std::fs::remove_file(&part);
            return failed(id, &text(&r, "log"), tried);
        }
    }
    // Into place (never over a file that is there: the page chose a free name).
    let dest = PathBuf::from(&final_out);
    if dest.exists() {
        let _ = std::fs::remove_file(&part);
        return json!({ "code": 1, "log": format!("{} exists", final_out) });
    }
    if let Err(e) = std::fs::rename(&part, &dest) {
        let _ = std::fs::remove_file(&part);
        return json!({ "code": 1, "log": e.to_string() });
    }
    let _ = app.emit("kt:ffmpegProgress", json!({ "id": id, "time": offset, "done": true }));
    json!({ "code": 0, "log": "", "encoder": used, "args": used_args, "out": final_out, "cancelled": false, "tried": tried })
}

/* ---------- the commands ---------- */

/// kt:burn(o) → { code, log, encoder, args, out, cancelled, tried }; kt:ffmpegProgress { id, time, … } meanwhile.
#[tauri::command]
pub async fn kt_burn(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = text(&o, "id");
    blocking(move || burn(&app, &id, &o)).await
}

/// kt:burnCancel(id).
#[tauri::command]
pub async fn kt_burn_cancel(id: String) -> Result<(), String> {
    blocking(move || cancel(&id)).await
}

/// kt:burnEncoders → the encoders this computer can use, best first (as the clips try them).
#[tauri::command]
pub async fn kt_burn_encoders() -> Result<Value, String> {
    blocking(|| {
        let av = encoders();
        let order = bp::encoder_order(Some(av.as_slice()), false);
        json!({ "listed": av, "order": order })
    })
    .await
}
