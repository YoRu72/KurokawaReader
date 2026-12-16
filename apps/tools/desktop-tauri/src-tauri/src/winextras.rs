// The main window's extras (Settings → Window, and the tray): kept on top of other windows; the page told when the
// window loses or gets back the focus or is minimised, with the person's «pause when…» switches, so the player pauses
// and plays on (src/player/winActivity.ts); the interface's graphics back end, read before the web view starts
// (Windows); the first window fitted to its screen and a saved place on no screen dropped; stremio: links opened by
// this app when the person asks for it; the memory the app's processes hold. Kept in <config>/window-extras.json —
// this shell's own file, so it is there before the page. The rules are winlogic.rs (std only).
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, OnceLock};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::winlogic as logic;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Prefs {
    pub on_top: bool,
    pub pause_min: bool,
    pub pause_unfocus: bool,
    pub gfx: String,
}

static PREFS: Mutex<Option<Prefs>> = Mutex::new(None);
/// The back end this run started with (a change waits for the next start).
static GFX_NOW: OnceLock<String> = OnceLock::new();
/// The config folder, once known.
static DIR: OnceLock<PathBuf> = OnceLock::new();

fn lock() -> MutexGuard<'static, Option<Prefs>> {
    PREFS.lock().unwrap_or_else(|p| p.into_inner())
}

fn file() -> Option<PathBuf> {
    DIR.get().map(|d| d.join("window-extras.json"))
}

fn parse(v: &Value) -> Prefs {
    let b = |k: &str| v.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    let gfx = v.get("gfx").and_then(|x| x.as_str()).filter(|g| logic::GFX_CHOICES.contains(g)).unwrap_or("auto").to_string();
    Prefs { on_top: b("onTop"), pause_min: b("pauseMin"), pause_unfocus: b("pauseUnfocus"), gfx }
}

fn to_json(p: &Prefs) -> Value {
    json!({ "onTop": p.on_top, "pauseMin": p.pause_min, "pauseUnfocus": p.pause_unfocus, "gfx": p.gfx })
}

/// The switches as they are (read from the file the first time).
pub fn prefs() -> Prefs {
    let mut g = lock();
    if let Some(p) = g.as_ref() {
        return p.clone();
    }
    let v = file().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str::<Value>(&t).ok()).unwrap_or_else(|| json!({}));
    let p = parse(&v);
    *g = Some(p.clone());
    p
}

fn save(p: &Prefs) {
    *lock() = Some(p.clone());
    if let Some(f) = file() {
        if let Some(d) = f.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(f, to_json(p).to_string());
    }
}

/// Before the main window is made: the folder known, and on Windows the graphics back end's flags put where WebView2
/// reads them (main.rs's main_browser_args then hands the same to every later window of the profile).
pub fn before_window(app: &AppHandle) {
    if let Ok(d) = app.path().app_config_dir() {
        let _ = DIR.set(d);
    }
    let p = prefs();
    let _ = GFX_NOW.set(p.gfx.clone());
    #[cfg(windows)]
    {
        const ENV: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
        let existing = std::env::var(ENV).unwrap_or_default();
        if let Some(m) = logic::merge_browser_args(&existing, &p.gfx) {
            eprintln!("[kt::window] graphics back end {} → {}", p.gfx, m);
            std::env::set_var(ENV, m);
        }
    }
}

/// After the main window is made: kept on top when chosen; the first window fitted to its screen, a saved place on no
/// screen dropped (the window then put on the main screen).
pub fn after_window(app: &AppHandle, first: bool) {
    let Some(w) = app.get_webview_window("main") else { return };
    if prefs().on_top {
        let _ = w.set_always_on_top(true);
    }
    if w.is_maximized().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { return };
    let win = logic::Rect { x: pos.x, y: pos.y, w: size.width as i32, h: size.height as i32 };
    let screens: Vec<logic::Rect> = w
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let a = m.work_area();
            logic::Rect { x: a.position.x, y: a.position.y, w: a.size.width as i32, h: a.size.height as i32 }
        })
        .collect();
    let off = !screens.is_empty() && !logic::on_some_screen(win, &screens);
    if !first && !off {
        return;
    }
    let Some(m) = (if off { w.primary_monitor().ok().flatten() } else { w.current_monitor().ok().flatten() }).or_else(|| w.primary_monitor().ok().flatten()) else { return };
    let a = m.work_area();
    let work = logic::Rect { x: a.position.x, y: a.position.y, w: a.size.width as i32, h: a.size.height as i32 };
    let r = logic::fit_first(work, win.w, win.h);
    if (r.w, r.h) != (win.w, win.h) {
        if let Ok(inner) = w.inner_size() {
            let (dw, dh) = (win.w - inner.width as i32, win.h - inner.height as i32);
            let _ = w.set_size(tauri::PhysicalSize::new((r.w - dw).max(1) as u32, (r.h - dh).max(1) as u32));
        }
    }
    let _ = w.set_position(tauri::PhysicalPosition::new(r.x, r.y));
}

fn apply_on_top(app: &AppHandle, on: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(on);
    }
}

/// The tray's switches: one flipped, saved, applied; the page told (Settings redraws its switches).
pub fn toggle(app: &AppHandle, which: &str) {
    let mut p = prefs();
    match which {
        "onTop" => p.on_top = !p.on_top,
        "pauseMin" => p.pause_min = !p.pause_min,
        "pauseUnfocus" => p.pause_unfocus = !p.pause_unfocus,
        _ => return,
    }
    save(&p);
    apply_on_top(app, p.on_top);
    crate::desktop::tray_menu_again(app);
    let _ = app.emit("kt:winPrefs", out(&p));
}

fn out(p: &Prefs) -> Value {
    let mut v = to_json(p);
    v["gfxNow"] = json!(GFX_NOW.get().cloned().unwrap_or_else(|| "auto".into()));
    v["gfxCan"] = json!(cfg!(windows));
    v
}

/// kt:winPrefs: `{}` → the switches; any of onTop, pauseMin, pauseUnfocus (bool), gfx (a choice) → set, saved, applied.
#[tauri::command]
pub async fn kt_win_prefs(app: AppHandle, o: Value) -> Result<Value, String> {
    let mut p = prefs();
    let mut changed = false;
    let mut set = |k: &str, slot: &mut bool| {
        if let Some(b) = o.get(k).and_then(|x| x.as_bool()) {
            *slot = b;
            changed = true;
        }
    };
    set("onTop", &mut p.on_top);
    set("pauseMin", &mut p.pause_min);
    set("pauseUnfocus", &mut p.pause_unfocus);
    if let Some(g) = o.get("gfx").and_then(|x| x.as_str()) {
        if !logic::GFX_CHOICES.contains(&g) {
            return Err(format!("unknown graphics back end {g}"));
        }
        p.gfx = g.to_string();
        changed = true;
    }
    if changed {
        save(&p);
        let a2 = app.clone();
        let top = p.on_top;
        let _ = app.run_on_main_thread(move || {
            apply_on_top(&a2, top);
            crate::desktop::tray_menu_again(&a2);
        });
    }
    Ok(out(&p))
}

/// The main window's focus and minimised state (the page's player pauses and plays on by them). A focus lost to a
/// window of this app's own — mpv's picture is a child of ours — is not a loss: looked at again a moment later.
pub fn on_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if window.label() != "main" {
        return;
    }
    let tauri::WindowEvent::Focused(focused) = event else { return };
    let app = window.app_handle().clone();
    let tell = move |focused: bool, minimized: bool| {
        let p = prefs();
        let _ = app.emit("kt:windowActivity", json!({ "focused": focused, "minimized": minimized, "pauseMin": p.pause_min, "pauseUnfocus": p.pause_unfocus }));
    };
    if *focused {
        if prefs().on_top {
            let _ = window.set_always_on_top(true);
        }
        tell(true, false);
        return;
    }
    let w = window.clone();
    let _ = std::thread::Builder::new().name("kt-win-focus".into()).spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(150));
        if w.is_focused().unwrap_or(false) {
            return;
        }
        let minimized = w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true);
        tell(false, minimized);
    });
}

/* ---------- stremio: links ---------- */

const SCHEMES: [&str; 1] = ["stremio"];

#[cfg(target_os = "linux")]
fn our_entries() -> Vec<String> {
    let Ok(exe) = std::env::current_exe() else { return Vec::new() };
    let name = exe.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mut dirs: Vec<PathBuf> = vec![PathBuf::from("/usr/share/applications"), PathBuf::from("/usr/local/share/applications")];
    if let Some(h) = std::env::var_os("HOME") {
        dirs.insert(0, PathBuf::from(h).join(".local/share/applications"));
    }
    dirs.iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|rd| rd.flatten())
        .filter_map(|e| {
            let p = e.path();
            let f = p.file_name()?.to_string_lossy().into_owned();
            if !f.ends_with(".desktop") {
                return None;
            }
            let t = std::fs::read_to_string(&p).ok()?;
            if crate::desklogic::desktop_entry_runs(&t, &name) {
                Some(f)
            } else {
                None
            }
        })
        .collect()
}

fn scheme_state(scheme: &str) -> (bool, bool) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
        let key = format!("HKCU\\Software\\Classes\\{scheme}\\shell\\open\\command");
        let o = std::process::Command::new("reg").args(["query", key.as_str(), "/ve"]).creation_flags(0x0800_0000).output();
        let on = o.map(|o| o.status.success() && logic::reg_names_exe(&String::from_utf8_lossy(&o.stdout), &exe)).unwrap_or(false);
        return (true, on);
    }
    #[cfg(target_os = "linux")]
    {
        let entries = our_entries();
        if entries.is_empty() {
            return (false, false);
        }
        let o = std::process::Command::new("xdg-mime").args(["query", "default", &format!("x-scheme-handler/{scheme}")]).output();
        let on = o.map(|o| logic::xdg_answer_is_ours(&String::from_utf8_lossy(&o.stdout), &entries)).unwrap_or(false);
        return (true, on);
    }
    #[allow(unreachable_code)]
    {
        let _ = scheme;
        (false, false)
    }
}

fn scheme_set(scheme: &str, on: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let lines = if on { logic::scheme_reg_args(scheme, &exe.to_string_lossy()) } else { vec![logic::scheme_unreg_args(scheme)] };
        for a in lines {
            let st = std::process::Command::new("reg").args(&a).creation_flags(0x0800_0000).status().map_err(|e| e.to_string())?;
            if !st.success() && on {
                return Err(format!("reg {}", a.join(" ")));
            }
        }
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let entries = our_entries();
        let Some(e) = entries.first() else { return Err("no desktop entry runs this program".into()) };
        let mime = format!("x-scheme-handler/{scheme}");
        if on {
            let st = std::process::Command::new("xdg-mime").args(["default", e.as_str(), mime.as_str()]).status().map_err(|e| e.to_string())?;
            if !st.success() {
                return Err("xdg-mime default".into());
            }
        } else if let Some(h) = std::env::var_os("HOME") {
            // (xdg-mime has no «forget»: this program's line taken out of the person's own list, the system's choice left.)
            let f = PathBuf::from(h).join(".config/mimeapps.list");
            if let Ok(t) = std::fs::read_to_string(&f) {
                let kept: Vec<&str> = t.lines().filter(|l| !(l.starts_with(&format!("{mime}=")) && entries.iter().any(|e| l.contains(e.as_str())))).collect();
                let _ = std::fs::write(&f, kept.join("\n") + "\n");
            }
        }
        return Ok(());
    }
    #[allow(unreachable_code)]
    {
        let _ = (scheme, on);
        Err("not on this system".into())
    }
}

/// kt:scheme: `{ scheme: "stremio" }` → { can, on }; with `on` → set, then the same.
#[tauri::command]
pub async fn kt_scheme(o: Value) -> Result<Value, String> {
    let scheme = o.get("scheme").and_then(|x| x.as_str()).unwrap_or("");
    if !SCHEMES.contains(&scheme) {
        return Err(format!("not a scheme this app offers: {scheme}"));
    }
    if let Some(on) = o.get("on").and_then(|x| x.as_bool()) {
        scheme_set(scheme, on)?;
    }
    let (can, on) = scheme_state(scheme);
    Ok(json!({ "can": can, "on": on }))
}

/* ---------- the memory the app holds ---------- */

#[cfg(all(windows, feature = "deskplay"))]
fn processes() -> Vec<logic::Proc> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let mut out = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        while ok {
            out.push(logic::Proc { pid: e.th32ProcessID, ppid: e.th32ParentProcessID, bytes: 0 });
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
        // (The working set read only for this program's own tree — the rest of the system is never opened.)
        let me = std::process::id();
        let mine: Vec<u32> = {
            let mut seen = vec![me];
            let mut i = 0;
            while i < seen.len() {
                let p = seen[i];
                for c in out.iter().filter(|c| c.ppid == p && c.pid != p) {
                    if !seen.contains(&c.pid) {
                        seen.push(c.pid);
                    }
                }
                i += 1;
            }
            seen
        };
        for p in out.iter_mut().filter(|p| mine.contains(&p.pid)) {
            if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, p.pid) {
                let mut c = PROCESS_MEMORY_COUNTERS { cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32, ..Default::default() };
                if GetProcessMemoryInfo(h, &mut c, c.cb).is_ok() {
                    p.bytes = c.WorkingSetSize as u64;
                }
                let _ = CloseHandle(h);
            }
        }
    }
    out
}

#[cfg(all(windows, not(feature = "deskplay")))]
fn processes() -> Vec<logic::Proc> {
    Vec::new()
}

#[cfg(not(windows))]
fn processes() -> Vec<logic::Proc> {
    match std::process::Command::new("ps").args(["-A", "-o", "pid=", "-o", "ppid=", "-o", "rss="]).output() {
        Ok(o) => logic::parse_ps(&String::from_utf8_lossy(&o.stdout)),
        Err(_) => Vec::new(),
    }
}

/// kt:procMemory → { bytes, count }: this program and every process it started (the web view's, mpv's, aria2's…).
/// (WebView2's own processes are children of its browser process, which this program starts: in the tree. WebKitGTK's
/// too. A Mac's WebKit processes belong to the system and are not counted.)
#[tauri::command]
pub async fn kt_proc_memory() -> Result<Value, String> {
    let list = tauri::async_runtime::spawn_blocking(processes).await.map_err(|e| e.to_string())?;
    let (bytes, count) = logic::tree_sum(&list, std::process::id());
    Ok(json!({ "bytes": bytes, "count": count }))
}
