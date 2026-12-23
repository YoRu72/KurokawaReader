// Stage P5: ffmpeg and its pack on the Tauri shell — desktop/ffmpeg.cjs and desktop/packs.cjs, channel for channel:
// kt:ffmpegAvailable, kt:ffmpeg (progress from `-progress pipe:1` as kt:ffmpegProgress, at most every 300 ms and at the
// end), kt:ffmpegCancel, kt:ffprobe, kt:packStatus, kt:packInstall (progress as kt:packProgress), kt:packCancel,
// kt:packRemove.
// - Which ffmpeg: the pack's (<app data>/packs/ffmpeg/ffmpeg[.exe]), else one on the PATH (on a Mac also Homebrew's,
//   which a program started from the Finder is not given on its PATH); with none, a run answers «pack:ffmpeg» so the
//   page offers the pack. (Electron's third place, ffmpeg-static inside a source checkout, has no counterpart.)
//   ffprobe: beside that ffmpeg, else the PATH's.
// - The pack: the gzipped program the page names (url, sha256, version — from this version's release), fetched with
//   resume (vtfetch.rs), its SHA-256 checked, unpacked beside a marker holding its version.
// - Cancel: ffmpeg asked to stop (SIGINT, so it closes its file), and 3 s later the whole tree ended (Windows: the tree
//   at once — it has no such signal). Electron killed the process alone.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter};

use kt_core::videotools as vt;
use kurokawa_shell::util;

use crate::vtools::{blocking, dirs};
use crate::{vtfetch, vtproc};

fn os() -> &'static str {
    util::node_platform()
}
fn lossy(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

pub fn pack_dir() -> PathBuf {
    dirs().packs.join("ffmpeg")
}
/// The pack's program (whether or not it is there).
pub fn pack_ffmpeg() -> PathBuf {
    pack_dir().join(vt::ffmpeg_file(os()))
}

/// ffmpeg.cjs binary().
pub fn binary() -> PathBuf {
    let p = pack_ffmpeg();
    // (A self-test run runs only the pack's stand-in, never an ffmpeg of the machine's.)
    if p.is_file() || crate::vtools::selftest_run() {
        return p;
    }
    if let Some(p) = vtproc::find_on_path("ffmpeg") {
        return p;
    }
    if cfg!(target_os = "macos") {
        for d in ["/opt/homebrew/bin", "/usr/local/bin"] {
            let p = Path::new(d).join("ffmpeg");
            if p.is_file() {
                return p;
            }
        }
    }
    PathBuf::from(vt::ffmpeg_file(os()))
}
/// ffmpeg.cjs probeBinary(): ffprobe beside ffmpeg, else the PATH's.
pub fn probe_binary() -> PathBuf {
    let b = binary();
    if let Some(d) = b.parent().filter(|d| !d.as_os_str().is_empty()) {
        let p = d.join(vt::ffprobe_file(os()));
        if p.is_file() {
            return p;
        }
    }
    if crate::vtools::selftest_run() {
        return pack_dir().join(vt::ffprobe_file(os()));
    }
    vtproc::find_on_path("ffprobe").unwrap_or_else(|| PathBuf::from(vt::ffprobe_file(os())))
}

/// ffmpeg.cjs available(): { ok, path, version } or { ok: false, why }.
pub fn available() -> Value {
    let b = binary();
    match vtproc::run(&b, &["-version".to_string()], Duration::from_secs(8), 1 << 20) {
        Ok(r) if r.code == Some(0) && !r.timed_out => {
            let out = String::from_utf8_lossy(&r.out).into_owned();
            json!({ "ok": true, "path": lossy(&b), "version": out.split('\n').next().unwrap_or("").trim_end_matches('\r') })
        }
        Ok(r) => json!({ "ok": false, "why": if r.timed_out { "timed out".to_string() } else { format!("Command failed: {} -version\n{}", lossy(&b), r.err.trim()) } }),
        Err(e) => json!({ "ok": false, "why": if e.starts_with("ENOENT") { format!("spawn {} ENOENT", lossy(&b)) } else { e } }),
    }
}

/* ---------- runs ---------- */

static JOBS: Mutex<Option<HashMap<String, u32>>> = Mutex::new(None);

fn jobs_put(id: &str, pid: Option<u32>) {
    if let Ok(mut g) = JOBS.lock() {
        let m = g.get_or_insert_with(HashMap::new);
        match pid {
            Some(p) => {
                m.insert(id.to_string(), p);
            }
            None => {
                m.remove(id);
            }
        }
    }
}
fn job_pid(id: &str) -> Option<u32> {
    JOBS.lock().ok().and_then(|g| g.as_ref().and_then(|m| m.get(id).copied()))
}

/// ffmpeg.cjs run(id, args, onProgress) → { code, log } (blocking).
pub fn run<F: FnMut(Value) + Send + 'static>(id: &str, args: &[String], mut on_progress: F) -> Value {
    let mut rd = vt::FfReader::default();
    let lines = vtproc::spawn_lines(&binary(), args, 200_000, move |l| {
        if let Some((p, done)) = rd.line(l) {
            let mut m = Map::new();
            if let Some(t) = p.time {
                m.insert("time".into(), json!(t));
            }
            if let Some(s) = p.size {
                m.insert("size".into(), json!(s));
            }
            if let Some(s) = p.speed {
                m.insert("speed".into(), json!(s));
            }
            m.insert("done".into(), json!(done));
            on_progress(Value::Object(m));
        }
    });
    let p = match lines {
        Ok(p) => p,
        Err(e) => return json!({ "code": 127, "log": if e.starts_with("ENOENT") { "pack:ffmpeg".to_string() } else { e } }),
    };
    jobs_put(id, Some(p.pid));
    // (A cancel that came while the program was being started — before its pid was known — ends it now: in run
    // 43559071568 the installed app's first cancel did not end the run, a second one 10 s later did.)
    if early_cancel_take(id) {
        cancel(id);
    }
    let (code, log) = p.wait();
    jobs_put(id, None);
    json!({ "code": code.unwrap_or(1), "log": log })
}

static EARLY_CANCEL: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());
/// A cancel noted for a run whose pid is not known yet (kept 5 s: a cancel of a run already ended must not stop a later one of the same id) → taken once.
fn early_cancel_take(id: &str) -> bool {
    let mut g = match EARLY_CANCEL.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    g.retain(|(_, at)| at.elapsed() < Duration::from_secs(5));
    let had = g.iter().any(|(x, _)| x == id);
    g.retain(|(x, _)| x != id);
    had
}

/// ffmpeg.cjs cancel(id).
pub fn cancel(id: &str) {
    if job_pid(id).is_none() {
        if let Ok(mut g) = EARLY_CANCEL.lock() {
            g.push((id.to_string(), Instant::now()));
        }
        // (Started meanwhile: ended now.)
        if job_pid(id).is_some() && early_cancel_take(id) {
            cancel(id);
        }
        return;
    }
    if let Some(pid) = job_pid(id) {
        vtproc::interrupt(pid);
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(3));
            vtproc::kill_tree(pid);
        });
    }
}

/// ffmpeg.cjs probe(file): ffprobe's JSON (streams, format, chapters), or null.
pub fn probe(file: &str) -> Value {
    let args: Vec<String> = ["-v", "error", "-show_streams", "-show_format", "-show_chapters", "-of", "json", file].iter().map(|s| s.to_string()).collect();
    match vtproc::run(&probe_binary(), &args, Duration::from_secs(120), 20 << 20) {
        Ok(r) if r.code == Some(0) && !r.timed_out => serde_json::from_slice(&r.out).unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

/* ---------- the pack ---------- */

static PACK_JOBS: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);

fn marker() -> PathBuf {
    pack_dir().join(vt::PACK_MARKER)
}
/// packs.cjs installed('ffmpeg'): the marker's version when the program is there.
pub fn installed() -> Option<String> {
    if !pack_ffmpeg().exists() {
        return None;
    }
    std::fs::read_to_string(marker()).ok().map(|t| t.trim().to_string())
}
/// The «deno» pack's program (yt-dlp's JavaScript runtime — the Tauri shell's own pack), whether or not it is there.
pub fn pack_deno() -> PathBuf {
    dirs().packs.join(vt::DENO_PACK).join(vt::deno_file(os()))
}
/// The «deno» pack's version when its program is there.
pub fn deno_installed() -> Option<String> {
    if !pack_deno().exists() {
        return None;
    }
    std::fs::read_to_string(dirs().packs.join(vt::DENO_PACK).join(vt::PACK_MARKER)).ok().map(|t| t.trim().to_string())
}
/// The «gif» pack — the High-quality GIF add-on: a separate program (its own source, licence and SOURCE.txt in the
/// release; pack-gif.yml builds it), run by vtgifpack.rs, never linked into this shell —, whether or not it is there.
pub const GIF_PACK: &str = "gif";
pub fn pack_gif() -> PathBuf {
    dirs().packs.join(GIF_PACK).join(if cfg!(windows) { "gif-encoder.exe" } else { "gif-encoder" })
}
/// The «gif» pack's version when its program is there.
pub fn gif_installed() -> Option<String> {
    if !pack_gif().is_file() {
        return None;
    }
    std::fs::read_to_string(dirs().packs.join(GIF_PACK).join(vt::PACK_MARKER)).ok().map(|t| t.trim().to_string())
}
/// The «mpv» pack — libmpv-2.dll, the in-app player's mpv (mpvwin.rs loads it from here): beside the program (mpv/) in a
/// portable copy or where the installer put it, else in the packs folder (an older copy, or the DLL deleted: mended there).
pub fn mpv_pack_dir() -> PathBuf {
    let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let beside = !crate::vtools::selftest_run()
        && exe.as_ref().is_some_and(|d| d.join(kt_core::mpvrules::PORTABLE_MARKER).is_file() || d.join("mpv").join(kt_core::mpvrules::DLL_NAME).is_file());
    kt_core::mpvrules::mpv_pack_dir(exe.as_deref(), &dirs().packs, beside)
}
fn pack_mpv() -> PathBuf {
    mpv_pack_dir().join(kt_core::mpvrules::DLL_NAME)
}
/// The «mpv» pack's version when its library is there.
pub fn mpv_installed() -> Option<String> {
    if !pack_mpv().is_file() {
        return None;
    }
    std::fs::read_to_string(mpv_pack_dir().join(vt::PACK_MARKER)).ok().map(|t| t.trim().to_string())
}
/// The «shaders» pack — mpv's GLSL shaders (desktop/shaders-pack.cjs): one gzipped JSON, unpacked into its folder.
pub fn shaders_pack_dir() -> PathBuf {
    dirs().packs.join("shaders")
}
fn pack_shaders() -> PathBuf {
    shaders_pack_dir().join("shaders.json")
}
pub fn shaders_installed() -> Option<String> {
    if !pack_shaders().is_file() {
        return None;
    }
    std::fs::read_to_string(shaders_pack_dir().join(vt::PACK_MARKER)).ok().map(|t| t.trim().to_string())
}
/// The pack's JSON ({ files: { name: text } }) written out as files beside it; a name with a path in it is refused.
fn unpack_shaders(json_path: &Path) -> Result<(), String> {
    let v: Value = serde_json::from_slice(&std::fs::read(json_path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let files = v.get("files").and_then(|f| f.as_object()).ok_or("shaders: no files")?;
    let dir = json_path.parent().ok_or("shaders: no folder")?;
    for (name, text) in files {
        if !kt_core::mpvrules::shader_name_ok(name) {
            return Err(format!("shaders: bad name {}", name));
        }
        std::fs::write(dir.join(name), text.as_str().unwrap_or_default()).map_err(|e| e.to_string())?;
    }
    Ok(())
}
/// packs.cjs status() (+ the «deno», «gif» and «mpv» packs, which only this shell has).
pub fn status() -> Value {
    let v = installed();
    let size = if v.is_some() { std::fs::metadata(pack_ffmpeg()).map(|m| m.len()).unwrap_or(0) } else { 0 };
    let dv = deno_installed();
    let dsize = if dv.is_some() { std::fs::metadata(pack_deno()).map(|m| m.len()).unwrap_or(0) } else { 0 };
    let gv = gif_installed();
    let gsize = if gv.is_some() { std::fs::metadata(pack_gif()).map(|m| m.len()).unwrap_or(0) } else { 0 };
    let mv = mpv_installed();
    let msize = if mv.is_some() { std::fs::metadata(pack_mpv()).map(|m| m.len()).unwrap_or(0) } else { 0 };
    let sv = shaders_installed();
    let ssize = if sv.is_some() { std::fs::metadata(pack_shaders()).map(|m| m.len()).unwrap_or(0) } else { 0 };
    let av = crate::manga::installed();
    let asize = if av.is_some() { crate::mangarun::size(&crate::manga::pack_dir()) } else { 0 };
    json!({ "ffmpeg": { "version": v, "size": size }, "python": { "version": null, "size": 0 }, "deno": { "version": dv, "size": dsize }, "gif": { "version": gv, "size": gsize }, "mpv": { "version": mv, "size": msize }, "shaders": { "version": sv, "size": ssize, "dir": lossy(&shaders_pack_dir()) }, "manga": { "version": av, "size": asize }, "platform": util::node_platform(), "arch": util::node_arch() })
}

fn text(o: &Value, k: &str) -> String {
    match o.get(k) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(v) => v.to_string(),
    }
}

/// packs.cjs install({ name, url, sha256, version }, onProgress).
pub async fn install(app: &AppHandle, o: &Value) -> Result<(), String> {
    let name = text(o, "name");
    // (ffmpeg as packs.cjs; «deno», yt-dlp's JavaScript runtime, this shell's own — the same fetch, SHA-256 and marker.)
    let (d, dest) = match name.as_str() {
        "ffmpeg" => (pack_dir(), pack_ffmpeg()),
        "deno" => (dirs().packs.join(vt::DENO_PACK), pack_deno()),
        // (The High-quality GIF add-on: the gzipped program alone, as deno's — the same fetch, SHA-256 and marker.)
        GIF_PACK => (dirs().packs.join(GIF_PACK), pack_gif()),
        // (The in-app player's mpv: libmpv-2.dll gzipped, as deno's — the same fetch with resume, SHA-256 and marker.)
        "mpv" => (mpv_pack_dir(), pack_mpv()),
        // (mpv's shaders: one gzipped JSON — the same fetch and SHA-256 —, then written out as files.)
        "shaders" => (shaders_pack_dir(), pack_shaders()),
        // (The manga engine: a gzipped tar of its own folders — the same fetch and SHA-256 —, unpacked by mangarun.rs.)
        crate::manga::PACK => (crate::manga::pack_dir(), crate::manga::pack_dir().join("pack.tar")),
        _ => return Err(format!("pack {}", name)),
    };
    let url = text(o, "url");
    // (A self-test run fetches packs from its loopback server only — never the release's real ffmpeg: in run
    // 43545725648 the page's first-start helper did, and the pack's row found it already there.)
    if crate::vtools::selftest_run() && !url.starts_with("http://127.0.0.1:") {
        return Err("selftest: no network".to_string());
    }
    let sha = text(o, "sha256").to_ascii_lowercase();
    let version = text(o, "version");
    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut g) = PACK_JOBS.lock() {
        g.get_or_insert_with(HashMap::new).insert(name.clone(), flag.clone());
    }
    let tmp = d.join("download.gz");
    let mark = d.join(vt::PACK_MARKER);
    // (A fetch that failed or was cancelled leaves its file to be resumed by the next Download; any other end removes it.)
    let mut keep = true;
    let r = async {
        std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        let mut last = Instant::now() - Duration::from_secs(1);
        let app2 = app.clone();
        let n2 = name.clone();
        let got = vtfetch::fetch(&url, &tmp, &flag, move |done, total| {
            if last.elapsed() >= Duration::from_millis(250) {
                last = Instant::now();
                let _ = app2.emit("kt:packProgress", json!({ "name": n2, "done": done, "total": total }));
            }
        })
        .await?;
        keep = false;
        let _ = app.emit("kt:packProgress", json!({ "name": name, "done": got.size, "total": got.size }));
        if flag.load(Ordering::SeqCst) {
            return Err("cancelled".to_string());
        }
        if !sha.is_empty() && got.sha256 != sha {
            return Err("checksum".to_string());
        }
        let dest = dest.clone();
        let mark = mark.clone();
        let tmp2 = tmp.clone();
        let ver = if version.is_empty() { "1".to_string() } else { version.clone() };
        let many = name == crate::manga::PACK;
        blocking(move || -> Result<(), String> {
            if many {
                // (Not here until all of it is: the marker goes first and comes last. The running one holds its files.)
                let _ = std::fs::remove_file(&mark);
                crate::manga::stop(Duration::from_secs(3));
                crate::mangarun::unpack(&tmp2, dest.parent().unwrap_or(&dest))?;
                return std::fs::write(&mark, ver).map_err(|e| e.to_string());
            }
            let part = PathBuf::from(format!("{}.part", lossy(&dest)));
            let f = std::fs::File::open(&tmp2).map_err(|e| e.to_string())?;
            let mut gz = flate2::read::GzDecoder::new(std::io::BufReader::new(f));
            let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;
            if let Err(e) = std::io::copy(&mut gz, &mut out) {
                drop(out);
                let _ = std::fs::remove_file(&part);
                return Err(e.to_string());
            }
            drop(out);
            vtproc::make_executable(&part).map_err(|e| e.to_string())?;
            std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
            if dest.file_name().is_some_and(|n| n == "shaders.json") {
                unpack_shaders(&dest)?;
            }
            std::fs::write(&mark, ver).map_err(|e| e.to_string())?;
            Ok(())
        })
        .await??;
        Ok(())
    }
    .await;
    if let Ok(mut g) = PACK_JOBS.lock() {
        if let Some(m) = g.as_mut() {
            m.remove(&name);
        }
    }
    if !keep {
        let _ = std::fs::remove_file(&tmp);
    }
    r
}

/// packs.cjs cancel(name).
pub fn pack_cancel(name: &str) {
    if let Ok(g) = PACK_JOBS.lock() {
        if let Some(f) = g.as_ref().and_then(|m| m.get(name)) {
            f.store(true, Ordering::SeqCst);
        }
    }
}

/* ---------- the commands ---------- */

/// kt:ffmpegAvailable → { ok, path, version } | { ok: false, why }.
#[tauri::command]
pub async fn kt_ffmpeg_available() -> Result<Value, String> {
    blocking(available).await
}

/// kt:ffmpeg({ id, args }) → { code, log }; kt:ffmpegProgress { id, time, size, speed, done } meanwhile.
#[tauri::command]
pub async fn kt_ffmpeg(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = text(&o, "id");
    let args: Vec<String> = match o.get("args") {
        Some(Value::Array(xs)) => xs.iter().map(|x| match x {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        }).collect(),
        _ => Vec::new(),
    };
    let id2 = id.clone();
    blocking(move || {
        let mut last = Instant::now() - Duration::from_secs(1);
        run(&id, &args, move |p| {
            let done = p.get("done").and_then(|d| d.as_bool()).unwrap_or(false);
            if last.elapsed() < Duration::from_millis(300) && !done {
                return;
            }
            last = Instant::now();
            let mut m = Map::new();
            m.insert("id".into(), json!(id2));
            if let Value::Object(x) = p {
                m.extend(x);
            }
            let _ = app.emit("kt:ffmpegProgress", Value::Object(m));
        })
    })
    .await
}

/// kt:ffmpegCancel(id).
#[tauri::command]
pub async fn kt_ffmpeg_cancel(id: String) -> Result<(), String> {
    blocking(move || cancel(&id)).await
}

/// kt:ffprobe(p) → ffprobe's JSON, or null.
#[tauri::command]
pub async fn kt_ffprobe(p: String) -> Result<Value, String> {
    blocking(move || probe(&p)).await
}

/// kt:packStatus → { ffmpeg: { version, size }, python: { version: null, size: 0 }, platform, arch }.
#[tauri::command]
pub async fn kt_pack_status() -> Result<Value, String> {
    Ok(status())
}

/// kt:packInstall({ name, url, sha256, version }); kt:packProgress { name, done, total } meanwhile.
#[tauri::command]
pub async fn kt_pack_install(app: AppHandle, o: Value) -> Result<(), String> {
    install(&app, &o).await
}

/// kt:packCancel(name).
#[tauri::command]
pub async fn kt_pack_cancel(n: String) -> Result<(), String> {
    pack_cancel(&n);
    Ok(())
}

/// kt:packRemove(name).
#[tauri::command]
pub async fn kt_pack_remove(n: String) -> Result<(), String> {
    let d = if n == "mpv" { mpv_pack_dir() } else { dirs().packs.join(&n) };
    // (Only a pack's own folder: a name with a separator or «..» is no pack.)
    if n.is_empty() || n.contains(['/', '\\']) || n.contains("..") {
        return Ok(());
    }
    let _ = blocking(move || {
        if n == crate::manga::PACK {
            crate::manga::stop(Duration::from_secs(3));
        }
        std::fs::remove_dir_all(&d)
    })
    .await;
    Ok(())
}
