// SVP (SmoothVideo Project) motion smoothing for the in-app mpv: an SVP 4 installed by the user is found (its svpflow
// VapourSynth plugins and VapourSynth's script library), SVP Manager started when it is needed, and a VapourSynth
// script written that mpv runs as its «vapoursynth» filter (the page adds vf=@kt-svp:vapoursynth=[…], hwdec=auto-copy,
// hr-seek-framedrop=no — src/player/svp.ts). Nothing of SVP is shipped.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

static LAST_LOAD: Mutex<Option<Result<(), String>>> = Mutex::new(None);

fn unsupported_reason() -> Option<String> {
    #[cfg(target_os = "linux")]
    if std::env::var_os("FLATPAK_ID").is_some() {
        return Some("Native SVP is not accessible from the Flatpak sandbox".to_string());
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    return Some("SVP integration is currently supported on Windows and Linux".to_string());
    #[allow(unreachable_code)]
    None
}

#[cfg(windows)]
fn svp_root() -> Option<PathBuf> {
    let mut candidates = vec![PathBuf::from("C:\\Program Files (x86)\\SVP 4"), PathBuf::from("C:\\Program Files\\SVP 4")];
    for env in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Ok(path) = std::env::var(env) {
            candidates.push(PathBuf::from(&path).join("SVP 4"));
            candidates.push(PathBuf::from(&path).join("Programs").join("SVP 4"));
        }
    }
    candidates.into_iter().find(|root| root.join("SVPManager.exe").exists())
}

#[cfg(target_os = "linux")]
fn executable_in_path(name: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|path| std::env::split_paths(&path).map(|dir| dir.join(name)).find(|c| c.is_file()))
}

#[cfg(target_os = "linux")]
fn svp_root() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    for env in ["KT_SVP_ROOT", "SVP_HOME"] {
        if let Some(path) = std::env::var_os(env) {
            candidates.push(PathBuf::from(path));
        }
    }
    if let Some(manager) = executable_in_path("SVPManager").or_else(|| executable_in_path("svpmanager")) {
        let manager = std::fs::canonicalize(&manager).unwrap_or(manager);
        if let Some(parent) = manager.parent() {
            candidates.push(parent.to_path_buf());
        }
    }
    if let Some(home) = std::env::var_os("HOME") {
        let home = PathBuf::from(home);
        candidates.push(home.join("SVP4"));
        candidates.push(home.join(".local/share/SVP4"));
    }
    candidates.push(PathBuf::from("/opt/svp"));
    candidates.push(PathBuf::from("/opt/svp4"));
    candidates
        .into_iter()
        .find(|root| root.join("SVPManager").is_file() || root.join("svpmanager").is_file() || svpflow_plugins(root).is_some())
}

#[cfg(not(any(windows, target_os = "linux")))]
fn svp_root() -> Option<PathBuf> {
    None
}

fn find_file(root: &Path, names: &[&str], depth: u32) -> Option<PathBuf> {
    if depth == 0 {
        return None;
    }
    let entries = std::fs::read_dir(root).ok()?;
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            subdirs.push(path);
        } else if path.file_name().is_some_and(|n| {
            let n = n.to_string_lossy();
            names.iter().any(|c| n.eq_ignore_ascii_case(c))
        }) {
            return Some(path);
        }
    }
    subdirs.into_iter().find_map(|dir| find_file(&dir, names, depth - 1))
}

#[cfg(windows)]
fn dir_has_python(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else { return false };
    entries.flatten().any(|e| {
        let n = e.file_name().to_string_lossy().to_ascii_lowercase();
        n.starts_with("python3") && n.ends_with(".dll")
    })
}

#[cfg(windows)]
fn collect_files(root: &Path, names: &[&str], depth: u32, output: &mut Vec<PathBuf>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(&path, names, depth - 1, output);
        } else if path.file_name().is_some_and(|n| {
            let n = n.to_string_lossy();
            names.iter().any(|c| n.eq_ignore_ascii_case(c))
        }) {
            output.push(path);
        }
    }
}

/// VSScript.dll in the SVP install: the one beside a python3*.dll first, then a 64-bit folder.
#[cfg(windows)]
fn vsscript_file(root: Option<&Path>) -> Option<PathBuf> {
    let root = root?;
    let mut candidates = Vec::new();
    collect_files(root, &["VSScript.dll"], 5, &mut candidates);
    candidates.sort_by_key(|p| {
        let parent = p.parent().unwrap_or(root);
        (!dir_has_python(parent), !parent.to_string_lossy().contains("64"))
    });
    candidates.into_iter().next()
}

#[cfg(target_os = "linux")]
fn vapoursynth_config_path() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))?;
    let path = base.join("vapoursynth/vapoursynth.toml");
    path.is_file().then_some(path)
}

#[cfg(target_os = "linux")]
fn configured_vsscript_file() -> Option<PathBuf> {
    let config = std::fs::read_to_string(vapoursynth_config_path()?).ok()?;
    config.lines().find_map(|line| {
        let key = line.split_once('=')?.0.trim();
        let path = key.strip_prefix('"')?.strip_suffix('"')?;
        let path = PathBuf::from(path.replace("\\\\", "\\"));
        path.is_file().then_some(path)
    })
}

#[cfg(target_os = "linux")]
fn vsscript_file(root: Option<&Path>) -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("VSSCRIPT_PATH").map(PathBuf::from) {
        if path.is_file() {
            return Some(path);
        }
    }
    if let Some(path) = configured_vsscript_file() {
        return Some(path);
    }
    for dir in ["/usr/lib", "/usr/lib64", "/usr/local/lib", "/usr/local/lib64"] {
        for name in ["libvapoursynth-script.so", "libvapoursynth-script.so.0"] {
            let path = Path::new(dir).join(name);
            if path.is_file() {
                return Some(path);
            }
        }
    }
    let names = ["libvsscript.so", "libvsscript.so.0", "libvapoursynth-script.so", "libvapoursynth-script.so.0"];
    find_file(Path::new("/usr/lib"), &names, 3)
        .or_else(|| find_file(Path::new("/usr/local/lib"), &names, 3))
        .or_else(|| root.and_then(|root| find_file(root, &names, 6)))
}

#[cfg(not(any(windows, target_os = "linux")))]
fn vsscript_file(_root: Option<&Path>) -> Option<PathBuf> {
    None
}

#[cfg(windows)]
fn svpflow_plugins(root: &Path) -> Option<(PathBuf, PathBuf)> {
    let flow1 = find_file(root, &["svpflow1_vs.dll", "svpflow1_vs64.dll"], 6)?;
    let flow2 = find_file(root, &["svpflow2_vs.dll", "svpflow2_vs64.dll"], 6)?;
    Some((flow1, flow2))
}

#[cfg(target_os = "linux")]
fn svpflow_plugins(root: &Path) -> Option<(PathBuf, PathBuf)> {
    let flow1 = find_file(root, &["libsvpflow1.so", "svpflow1.so", "libsvpflow1_vs64.so"], 6)?;
    let flow2 = find_file(root, &["libsvpflow2.so", "svpflow2.so", "libsvpflow2_vs64.so"], 6)?;
    Some((flow1, flow2))
}

#[cfg(not(any(windows, target_os = "linux")))]
fn svpflow_plugins(_root: &Path) -> Option<(PathBuf, PathBuf)> {
    None
}

/// Windows: VSScript.dll and what it needs (python3*.dll, vapoursynth.dll beside it) loaded into this process before
/// mpv asks for it, so mpv's «vapoursynth» filter finds it.
#[cfg(all(windows, feature = "mpv"))]
fn preload_vsscript_chain(file: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::LibraryLoader::{LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH};
    fn load(path: &Path) -> Result<(), u32> {
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        unsafe {
            LoadLibraryExW(PCWSTR(wide.as_ptr()), None, LOAD_WITH_ALTERED_SEARCH_PATH)
                .map(|_| ())
                .map_err(|e| (e.code().0 as u32) & 0xffff)
        }
    }
    let dir = file.parent().ok_or_else(|| "VSScript directory missing".to_string())?;
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let n = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if n.starts_with("python3") && n.ends_with(".dll") {
                let _ = load(&entry.path());
            }
        }
    }
    let _ = load(&dir.join("vapoursynth.dll"));
    load(file).map_err(|code| format!("VSScript.dll failed to load (0x{:x})", code))
}

/// Windows: VSSCRIPT_PATH also in the C runtime's own copy of the environment (mpv reads it with getenv).
#[cfg(all(windows, feature = "mpv"))]
fn crt_set_vsscript_path(value: &str) {
    use windows::core::{s, PCWSTR};
    use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
    let entry: Vec<u16> = format!("VSSCRIPT_PATH={}", value).encode_utf16().chain(std::iter::once(0)).collect();
    for module in ["ucrtbase.dll\0", "msvcrt.dll\0"] {
        let module: Vec<u16> = module.encode_utf16().collect();
        unsafe {
            let Ok(handle) = GetModuleHandleW(PCWSTR(module.as_ptr())) else { continue };
            if let Some(proc) = GetProcAddress(handle, s!("_wputenv")) {
                let set_env: unsafe extern "C" fn(*const u16) -> i32 = std::mem::transmute(proc);
                let _ = set_env(entry.as_ptr());
            }
        }
    }
}

/// At start: VSSCRIPT_PATH set (and, on Windows, VapourSynth's libraries loaded) when SVP is installed.
pub fn prime_svp_env() {
    if unsupported_reason().is_some() {
        return;
    }
    let Some(root) = svp_root() else { return };
    #[cfg(target_os = "linux")]
    if vapoursynth_config_path().is_none() {
        if let Err(error) = configure_vapoursynth() {
            if let Ok(mut g) = LAST_LOAD.lock() {
                *g = Some(Err(error));
            }
            return;
        }
    }
    let Some(vsscript) = vsscript_file(Some(&root)) else { return };
    let vs = vsscript.to_string_lossy().into_owned();
    std::env::set_var("VSSCRIPT_PATH", &vs);
    #[cfg(windows)]
    {
        if let Some(dir) = vsscript.parent() {
            let dir = dir.to_string_lossy().into_owned();
            let current = std::env::var("PATH").unwrap_or_default();
            if !current.split(';').any(|e| e.eq_ignore_ascii_case(&dir)) {
                std::env::set_var("PATH", format!("{};{}", dir, current));
            }
        }
        #[cfg(feature = "mpv")]
        {
            let result = preload_vsscript_chain(&vsscript);
            crt_set_vsscript_path(&vs);
            if let Ok(mut g) = LAST_LOAD.lock() {
                *g = Some(result);
            }
        }
    }
}

#[cfg(target_os = "linux")]
fn configure_vapoursynth() -> Result<(), String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    if executable_in_path("vapoursynth").is_none() {
        return Ok(());
    }
    let mut child = Command::new("vapoursynth").arg("config").stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let started = Instant::now();
    let output = loop {
        match child.try_wait() {
            Ok(Some(_)) => break child.wait_with_output().map_err(|e| e.to_string())?,
            Ok(None) if started.elapsed() < Duration::from_secs(5) => std::thread::sleep(Duration::from_millis(10)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("command timed out".to_string());
            }
            Err(e) => return Err(e.to_string()),
        }
    };
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() || stdout.contains("Failed to") || stderr.contains("Failed to") {
        let detail = format!("{}{}", stdout, stderr).trim().to_string();
        return Err(if detail.is_empty() { "vapoursynth config failed".to_string() } else { format!("vapoursynth config failed: {}", detail) });
    }
    Ok(())
}

/// The status the settings row shows: { supported, reason, installed, ready, loadable, loadError, linux }.
pub fn status_now() -> Value {
    let linux = cfg!(target_os = "linux");
    if let Some(reason) = unsupported_reason() {
        return json!({ "supported": false, "reason": reason, "installed": false, "ready": false, "loadable": null, "loadError": null, "linux": linux });
    }
    let root = svp_root();
    let ready = root.as_ref().is_some_and(|r| svpflow_plugins(r).is_some() && vsscript_file(Some(r)).is_some());
    let (loadable, load_error) = match LAST_LOAD.lock().ok().and_then(|g| g.clone()) {
        Some(Ok(())) => (Some(true), None),
        Some(Err(m)) => (Some(false), Some(m)),
        None => (None, None),
    };
    json!({ "supported": true, "reason": null, "installed": root.is_some(), "ready": ready, "loadable": loadable, "loadError": load_error, "linux": linux })
}

#[cfg(windows)]
fn manager_executable(root: &Path) -> Option<PathBuf> {
    let path = root.join("SVPManager.exe");
    path.is_file().then_some(path)
}

#[cfg(target_os = "linux")]
fn manager_executable(root: &Path) -> Option<PathBuf> {
    for name in ["SVPManager", "svpmanager"] {
        let path = root.join(name);
        if path.is_file() {
            return Some(path);
        }
    }
    executable_in_path("SVPManager").or_else(|| executable_in_path("svpmanager"))
}

#[cfg(not(any(windows, target_os = "linux")))]
fn manager_executable(_root: &Path) -> Option<PathBuf> {
    None
}

/// Whether SVP Manager runs (Windows: the system's task list; Linux: /proc).
#[cfg(windows)]
fn manager_running() -> bool {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("tasklist")
        .args(["/FI", "IMAGENAME eq SVPManager.exe", "/NH", "/FO", "CSV"])
        .creation_flags(0x0800_0000)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_ascii_lowercase().contains("svpmanager.exe"))
        .unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn manager_running() -> bool {
    let Ok(processes) = std::fs::read_dir("/proc") else { return false };
    processes.flatten().any(|p| {
        p.file_name().to_string_lossy().parse::<u32>().is_ok()
            && std::fs::read_to_string(p.path().join("comm")).is_ok_and(|n| n.trim().eq_ignore_ascii_case("SVPManager"))
    })
}

#[cfg(not(any(windows, target_os = "linux")))]
fn manager_running() -> bool {
    false
}

fn launch_manager() -> Result<(), String> {
    let root = svp_root().ok_or_else(|| "SVP Manager is not installed".to_string())?;
    let exe = manager_executable(&root).ok_or_else(|| "SVP Manager executable was not found".to_string())?;
    std::process::Command::new(&exe).current_dir(&root).spawn().map_err(|e| format!("launch SVP Manager: {}", e))?;
    Ok(())
}

const VPY_TEMPLATE: &str = r#"import vapoursynth as vs
from fractions import Fraction
core = vs.core

if not hasattr(core, "svp1"):
    core.std.LoadPlugin(__FLOW1__)
if not hasattr(core, "svp2"):
    core.std.LoadPlugin(__FLOW2__)

clip = video_in
_f = clip.format
if _f is None or _f.color_family != vs.YUV or _f.bits_per_sample != 8 or _f.subsampling_w != 1 or _f.subsampling_h != 1:
    clip = core.resize.Bicubic(clip, format=vs.YUV420P8, dither_type="error_diffusion")
src = container_fps if container_fps and container_fps > 1 else 23.976

target = __TARGET__
if target == -1:
    target = src * 2
elif target <= 0:
    target = display_fps if display_fps and display_fps > src else src * 2
if target < src:
    target = src

fr = Fraction(target / src).limit_denominator(1000)
num, den = fr.numerator, fr.denominator

sup = core.svp1.Super(clip, "{gpu:1}")
vec = core.svp1.Analyse(sup["clip"], sup["data"], clip, "{}")
smooth = core.svp2.SmoothFps(clip, sup["clip"], sup["data"], vec["clip"], vec["data"],
    "{rate:{num:%d,den:%d},algo:13,mask:{cover:80}}" % (num, den), src=clip, fps=src)
smooth = core.std.AssumeFPS(smooth, fpsnum=int(round(src * num / den * 1000)), fpsden=1000)
smooth.set_output()
"#;

/// The frame-rate choice as the script's target: double → −1, 48 / 60 as they are, the display's → 0.
pub fn target_value(target: &str) -> &'static str {
    match target {
        "double" => "-1",
        "48" => "48",
        "60" => "60",
        _ => "0",
    }
}

pub fn make_script(flow1: &Path, flow2: &Path, target: &str) -> Result<String, String> {
    let f1 = serde_json::to_string(&flow1.to_string_lossy()).map_err(|e| e.to_string())?;
    let f2 = serde_json::to_string(&flow2.to_string_lossy()).map_err(|e| e.to_string())?;
    Ok(VPY_TEMPLATE.replace("__FLOW1__", &f1).replace("__FLOW2__", &f2).replace("__TARGET__", target_value(target)))
}

fn apply_now(app: &AppHandle, target: &str) -> Result<String, String> {
    if let Some(reason) = unsupported_reason() {
        return Err(reason);
    }
    let root = svp_root().ok_or_else(|| "SVP is not installed".to_string())?;
    let (flow1, flow2) = svpflow_plugins(&root).ok_or_else(|| "svpflow plugins were not found in the SVP install".to_string())?;
    vsscript_file(Some(&root)).ok_or_else(|| "VapourSynth script library was not found".to_string())?;
    #[cfg(target_os = "linux")]
    if std::env::var_os("VSSCRIPT_PATH").is_none() {
        return Err("Restart the app after installing SVP or VapourSynth".to_string());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("svp");
    std::fs::create_dir_all(&dir).map_err(|e| format!("create dir: {}", e))?;
    let vpy = dir.join("svp.vpy");
    std::fs::write(&vpy, make_script(&flow1, &flow2, target)?).map_err(|e| format!("write vpy: {}", e))?;
    Ok(vpy.to_string_lossy().into_owned())
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// kt_svp_status → the status (status_now).
#[tauri::command]
pub async fn kt_svp_status() -> Value {
    tauri::async_runtime::spawn_blocking(status_now)
        .await
        .unwrap_or_else(|_| json!({ "supported": false, "reason": "SVP status check failed", "installed": false, "ready": false }))
}

/// kt_svp_launch: SVP Manager started.
#[tauri::command]
pub async fn kt_svp_launch() -> Result<bool, String> {
    blocking(|| {
        if let Some(reason) = unsupported_reason() {
            return Err(reason);
        }
        launch_manager().map(|_| true)
    })
    .await
}

/// kt_svp_ensure_running → true when SVP Manager had to be started (it is needed while smoothing).
#[tauri::command]
pub async fn kt_svp_ensure_running() -> Result<bool, String> {
    blocking(|| {
        if let Some(reason) = unsupported_reason() {
            return Err(reason);
        }
        if manager_running() {
            return Ok(false);
        }
        let Some(root) = svp_root() else { return Ok(false) };
        if manager_executable(&root).is_none() {
            return Ok(false);
        }
        launch_manager()?;
        Ok(true)
    })
    .await
}

/// kt_svp_apply({ target: "double" | "48" | "60" | "display" }) → the VapourSynth script's path, written for that rate.
#[tauri::command]
pub async fn kt_svp_apply(app: AppHandle, o: Value) -> Result<String, String> {
    let target = o.get("target").and_then(|v| v.as_str()).unwrap_or("double").to_string();
    blocking(move || apply_now(&app, &target)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn script_uses_exact_native_plugin_paths() {
        let s = make_script(Path::new("/opt/svp/plugins/libsvpflow1.so"), Path::new("/opt/svp/plugins/libsvpflow2.so"), "60").unwrap();
        assert!(s.contains("if not hasattr(core, \"svp1\")"));
        assert!(s.contains("core.std.LoadPlugin(\"/opt/svp/plugins/libsvpflow1.so\")"));
        assert!(s.contains("core.std.LoadPlugin(\"/opt/svp/plugins/libsvpflow2.so\")"));
        assert!(s.contains("target = 60"));
        assert!(!s.contains(".dll"));
    }
    #[test]
    fn target_modes_are_mapped() {
        assert_eq!(target_value("double"), "-1");
        assert_eq!(target_value("48"), "48");
        assert_eq!(target_value("60"), "60");
        assert_eq!(target_value("display"), "0");
    }
    #[test]
    fn status_has_its_fields() {
        let s = status_now();
        for k in ["supported", "installed", "ready", "linux"] {
            assert!(s.get(k).is_some(), "{k}");
        }
    }
}
