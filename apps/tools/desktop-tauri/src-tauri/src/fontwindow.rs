// (FONTNET-G) The font window: a source's check page shown to the user in a window of its own, as kt:captureUrl's —
// its own profile (`<app local data>/fontcheck` on Windows and Linux; a Mac's WKWebView default store), the web view's
// own identity, no script of the app in it, ever, and nothing read from the page. The window itself carries on as a
// browser would: a download it starts (the user's, or the one the page side asked for with fontWindowGo) is caught by
// the web view's own download handler and saved into a private folder of the app (`<app cache>/fontwin/<id>/`, never
// the user's Downloads): at most 8 per window, 40 MB each; a finished file that is not a font or a zip by its first
// bytes, or too big, is deleted. fontWindowGo sends the window, as a plain top-level navigation, only to a host on the
// list the window was opened with (checked here too: fontwin.rs). The folder goes once the page side has read the
// files (fontWindowClear), and any left from a run before at the first window of the next.
//   kt:fontWindow({ id, url, title, hosts })  → { files: [{ path, name, bytes }] } once the user has closed it
//   kt:fontWindowFiles({ id })                → { open, files }   (the files kept so far)
//   kt:fontWindowGo({ id, url })              → true, or false for an address off the list (nothing done)
//   kt:fontWindowClear({ id })                → true            (the window's folder deleted)
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::fontwin;

const PREFIX: &str = "kt-site-font-";

struct FontWin {
    label: String,
    dir: PathBuf,
    hosts: Vec<String>,
    taken: AtomicUsize,
    files: Mutex<Vec<Value>>,
}

static WINS: Mutex<Option<HashMap<String, Arc<FontWin>>>> = Mutex::new(None);
static SWEPT: AtomicBool = AtomicBool::new(false);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    match m.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    }
}

fn base(app: &AppHandle) -> PathBuf {
    app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir().join("kurokawa-tools")).join("fontwin")
}

fn by_id(id: &str) -> Option<Arc<FontWin>> {
    lock(&WINS).as_ref().and_then(|m| m.get(id).cloned())
}

fn by_label(label: &str) -> Option<Arc<FontWin>> {
    lock(&WINS).as_ref().and_then(|m| m.values().find(|w| w.label == label).cloned())
}

fn str_of<'a>(o: &'a Value, k: &str) -> &'a str {
    o.get(k).and_then(|v| v.as_str()).unwrap_or("")
}

/// A finished download: kept when it is a font or a zip within the cap, else deleted.
fn finished(win: &FontWin, path: &std::path::Path) {
    if !path.starts_with(&win.dir) {
        return;
    }
    let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let mut first = [0u8; 16];
    let n = std::fs::File::open(path).and_then(|mut f| f.read(&mut first)).unwrap_or(0);
    match fontwin::keep_file(&first[..n], size) {
        Ok(_) => {
            let name = path.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
            // (The page sees the name without the window's number.)
            let shown = name.split_once('-').map(|(_, r)| r.to_string()).unwrap_or(name);
            lock(&win.files).push(json!({ "path": path.to_string_lossy(), "name": shown, "bytes": size }));
        }
        Err(_) => {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// The web view's own download handler (no script): every download of a font window saved in its folder.
#[cfg(kt_download_api)]
fn on_download(label: &str, event: tauri::webview::DownloadEvent<'_>) -> bool {
    // (Looked up by the asking window: on Linux the profile's first handler hears all its windows.)
    let win = match by_label(label) {
        Some(w) => w,
        None => return false,
    };
    match event {
        tauri::webview::DownloadEvent::Requested { url, destination } => {
            let n = win.taken.fetch_add(1, Ordering::SeqCst);
            if !fontwin::admit(n) {
                return false;
            }
            let from_dest = destination.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
            let raw = if from_dest.is_empty() { url.path().to_string() } else { from_dest };
            if std::fs::create_dir_all(&win.dir).is_err() {
                return false;
            }
            *destination = win.dir.join(fontwin::saved_name(n + 1, &raw));
            true
        }
        tauri::webview::DownloadEvent::Finished { path, success, .. } => {
            if let Some(p) = path {
                if success {
                    finished(&win, &p);
                } else {
                    let _ = std::fs::remove_file(&p);
                }
            }
            true
        }
        #[allow(unreachable_patterns)]
        _ => true,
    }
}

/// Folders left from a run before removed (once, at the first window).
fn sweep(app: &AppHandle) {
    if SWEPT.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = std::fs::remove_dir_all(base(app));
}

#[tauri::command]
pub async fn kt_font_window(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = str_of(&o, "id").to_string();
    let url = str_of(&o, "url").to_string();
    let title = str_of(&o, "title").to_string();
    let hosts: Vec<String> = o.get("hosts").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect()).unwrap_or_default();
    let hosts = fontwin::clean_hosts(&hosts);
    if !fontwin::id_ok(&id) || by_id(&id).is_some() {
        return Err("Bad id".to_string());
    }
    // (The first page is on the list too: the window never starts anywhere else.)
    if !fontwin::nav_allowed(&url, &hosts) {
        return Err("Bad address".to_string());
    }
    if !cfg!(kt_download_api) {
        return Err("noDownloads".to_string());
    }
    sweep(&app);
    let label = format!("{}{}", PREFIX, id);
    let win = Arc::new(FontWin { label: label.clone(), dir: base(&app).join(&id), hosts, taken: AtomicUsize::new(0), files: Mutex::new(Vec::new()) });
    lock(&WINS).get_or_insert_with(HashMap::new).insert(id.clone(), win.clone());
    let external = match url.parse() {
        Ok(u) => tauri::WebviewUrl::External(u),
        Err(_) => {
            lock(&WINS).as_mut().map(|m| m.remove(&id));
            return Err("Bad address".to_string());
        }
    };
    #[allow(unused_mut)]
    let mut b = tauri::WebviewWindowBuilder::new(&app, &label, external).title(&title).inner_size(560.0, 760.0);
    #[cfg(not(target_os = "macos"))]
    {
        if let Ok(d) = app.path().app_local_data_dir() {
            b = b.data_directory(d.join("fontcheck"));
        }
    }
    #[cfg(windows)]
    {
        b = b.zoom_hotkeys_enabled(true);
    }
    #[cfg(kt_download_api)]
    {
        b = b.on_download(|w, event| on_download(w.label(), event));
    }
    if let Err(e) = b.build() {
        lock(&WINS).as_mut().map(|m| m.remove(&id));
        return Err(e.to_string());
    }
    let a2 = app.clone();
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut gone = 0;
        loop {
            if a2.get_webview_window(&label).is_none() {
                gone += 1;
                if gone > 4 {
                    break;
                }
            } else {
                gone = 0;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        // (A download still finishing when the window closed: a moment for it.)
        std::thread::sleep(Duration::from_millis(300));
        json!({ "files": Value::Array(lock(&win.files).clone()) })
    })
    .await
    .map_err(|e| e.to_string());
    // (The entry stays for fontWindowClear, which deletes the folder once the page side has read the files.)
    out
}

#[tauri::command]
pub async fn kt_font_window_files(app: AppHandle, o: Value) -> Result<Value, String> {
    let win = by_id(str_of(&o, "id")).ok_or("no such window")?;
    let open = app.get_webview_window(&win.label).is_some();
    let files = lock(&win.files).clone();
    Ok(json!({ "open": open, "files": files }))
}

#[tauri::command]
pub async fn kt_font_window_go(app: AppHandle, o: Value) -> Result<Value, String> {
    let win = match by_id(str_of(&o, "id")) {
        Some(w) => w,
        None => return Ok(json!(false)),
    };
    let url = str_of(&o, "url");
    if !fontwin::nav_allowed(url, &win.hosts) {
        return Ok(json!(false));
    }
    let w = match app.get_webview_window(&win.label) {
        Some(w) => w,
        None => return Ok(json!(false)),
    };
    let u: tauri::Url = url.parse().map_err(|_| "Bad address".to_string())?;
    // (A plain top-level navigation, the web view's own: nothing evaluated in the page.)
    w.navigate(u).map_err(|e| e.to_string())?;
    Ok(json!(true))
}

#[tauri::command]
pub async fn kt_font_window_clear(app: AppHandle, o: Value) -> Result<Value, String> {
    let id = str_of(&o, "id").to_string();
    if !fontwin::id_ok(&id) {
        return Ok(json!(false));
    }
    if let Some(w) = by_id(&id) {
        if let Some(win) = app.get_webview_window(&w.label) {
            let _ = win.close();
        }
    }
    lock(&WINS).as_mut().map(|m| m.remove(&id));
    let _ = std::fs::remove_dir_all(base(&app).join(&id));
    Ok(json!(true))
}

/// (Self-test only.) { act: 'close', id } → the font window closed as the user would.
#[tauri::command]
pub async fn kt_selftest_fontwin(app: AppHandle, o: Value) -> Result<Value, String> {
    if !kurokawa_shell::selftest::active() {
        return Err("not a self-test run".to_string());
    }
    let w = by_id(str_of(&o, "id")).ok_or("no such window")?;
    match str_of(&o, "act") {
        "close" => {
            if let Some(x) = app.get_webview_window(&w.label) {
                let _ = x.close();
            }
            Ok(json!(true))
        }
        "dir" => Ok(json!(w.dir.to_string_lossy())),
        _ => Err("unknown act".to_string()),
    }
}
