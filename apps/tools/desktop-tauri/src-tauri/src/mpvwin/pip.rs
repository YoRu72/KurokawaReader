// Picture in picture for PC mpv (Windows): mpv's video window moved out of the main window into a small frameless one,
// always on top of every program, bottom right of the main window's screen — the same mpv, so nothing is opened again,
// no seek, no pause. The floating window runs the page on #/mpvpip (src/views/mpvpip.ts): its own controls over the
// picture, drawn by its see-through WebView2 as the main window's are. Back (its button, Escape, its close, the player's
// own) moves the picture into the main window again, on the page's last rectangle. The page hears each change as the
// «kt:mpv» event { event: "pip", on }.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use super::wnd;

pub const LABEL: &str = "kt-mpvpip";
/// The floating window's width (logical); its height follows the picture's shape, within these.
const WIDTH: f64 = 480.0;
const MIN: (f64, f64) = (240.0, 135.0);
const MARGIN: f64 = 24.0;

/// Whether mpv's window is in the floating one now.
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// The floating window's page has loaded: WebView2 has finished making it, so the windows' thread is free again.
static PAGE_READY: AtomicBool = AtomicBool::new(false);
/// How long the floating window's page may take to load, and the windows' thread to make the move.
const READY_WAIT_MS: u64 = 15_000;
const MOVE_WAIT_MS: u64 = 10_000;
pub fn active() -> bool {
    ACTIVE.load(Ordering::SeqCst)
}

/// The floating window's size for a picture `w`×`h` (16:9 when unknown): WIDTH wide, as tall as the picture's shape
/// says, between MIN's height and its width.
pub fn size_for(w: f64, h: f64) -> (f64, f64) {
    let ratio = if w > 0.0 && h > 0.0 && w.is_finite() && h.is_finite() { h / w } else { 9.0 / 16.0 };
    (WIDTH, (WIDTH * ratio).round().clamp(MIN.1, WIDTH))
}

/// Where it goes in the work area (x, y, w, h — logical): its bottom-right corner, MARGIN from both edges, never off it.
pub fn corner(area: (f64, f64, f64, f64), w: f64, h: f64) -> (f64, f64) {
    let (ax, ay, aw, ah) = area;
    ((ax + aw - w - MARGIN).max(ax), (ay + ah - h - MARGIN).max(ay))
}

fn work_area(app: &AppHandle) -> (f64, f64, f64, f64) {
    app.get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .map(|m| {
            let s = m.scale_factor();
            let a = m.work_area();
            (a.position.x as f64 / s, a.position.y as f64 / s, a.size.width as f64 / s, a.size.height as f64 / s)
        })
        .unwrap_or((0.0, 0.0, 1920.0, 1040.0))
}

/// The floating window made (hidden) once; kept while mpv is in it, closed when it comes back.
fn ensure_window(app: &AppHandle, w: f64, h: f64, x: f64, y: f64) -> Result<tauri::WebviewWindow, String> {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.set_size(tauri::LogicalSize::new(w, h));
        let _ = win.set_position(tauri::LogicalPosition::new(x, y));
        return Ok(win);
    }
    let script = format!(
        "{}\n;try{{if(!String(location.hash).startsWith('#/mpvpip'))history.replaceState(null,'','#/mpvpip');}}catch(e){{}}",
        crate::desktop::WEB_SCRIPT.get().map(|s| s.as_str()).unwrap_or("")
    );
    // (Not owned by the main window: it stays above whatever program comes to the front, the main window minimised too.)
    let mut b = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("index.html".into()))
        .title("Kurokawa Tools")
        .inner_size(w, h)
        .min_inner_size(MIN.0, MIN.1)
        .position(x, y)
        .resizable(true)
        .always_on_top(true)
        .decorations(false)
        .skip_taskbar(true)
        .shadow(false)
        .visible(false)
        .disable_drag_drop_handler()
        .initialization_script(script.as_str())
        .on_page_load(|_, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                PAGE_READY.store(true, Ordering::SeqCst);
            }
        });
    PAGE_READY.store(false, Ordering::SeqCst);
    #[cfg(not(target_os = "macos"))]
    {
        b = b.transparent(true);
    }
    // (The same WebView2 arguments as the main window's, or WebView2 refuses a second window of the profile.)
    #[cfg(windows)]
    if let Some(args) = crate::main_browser_args() {
        b = b.additional_browser_args(&args);
    }
    b.build().map_err(|e| e.to_string())
}

/// { w, h } (the picture's size, for the window's shape) → mpv's window in the floating one.
pub async fn enter(app: &AppHandle, o: &Value) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("Windows only".into());
    }
    if active() {
        if let Some(win) = app.get_webview_window(LABEL) {
            let _ = win.set_focus();
        }
        return Ok(());
    }
    super::session_alive()?;
    let main = wnd::wid_of(app, "main").ok_or("main window missing")?;
    let f = |k: &str| o.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let (w, h) = size_for(f("w"), f("h"));
    let (x, y) = corner(work_area(app), w, h);
    let win = ensure_window(app, w, h, x, y)?;
    wnd::webview_clear(app, LABEL);
    let host = wnd::wid_of(app, LABEL).ok_or("floating window missing")?;
    // (WebView2 makes the new window's web view on the windows' own thread, which can hold that thread for seconds:
    // the move waits until the floating page has loaded, so it is not queued behind that.)
    let t0 = std::time::Instant::now();
    let ready = tauri::async_runtime::spawn_blocking(|| {
        let t = std::time::Instant::now();
        while !PAGE_READY.load(Ordering::SeqCst) && t.elapsed().as_millis() < READY_WAIT_MS as u128 {
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        PAGE_READY.load(Ordering::SeqCst)
    })
    .await
    .unwrap_or(false);
    if !ready {
        let _ = win.close();
        eprintln!("[kt::mpv] pip refused: the floating page did not load in {} ms", READY_WAIT_MS);
        return Err("the floating window did not load".into());
    }
    // (Active first: the page's rectangle and the main window's moves leave mpv's window alone from now on. The move
    // made on the windows' own thread, where the main window and the floating one were made.)
    ACTIVE.store(true, Ordering::SeqCst);
    let _ = win.show();
    // (Who has the move: 0 not done yet, 1 given up — the thread then leaves mpv's window where it is —, 2 moved,
    // 3 failed. A late answer never takes the window after this side gave up, nor is a done move left unanswered.)
    let state = Arc::new(Mutex::new(0u8));
    let st = state.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    let ran = app.run_on_main_thread(move || {
        let mut g = match st.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        if *g == 1 {
            return;
        }
        let r = wnd::move_mpv_child(main, host);
        *g = if r.is_ok() { 2 } else { 3 };
        let _ = tx.send(r);
    });
    let moved = match ran {
        Ok(()) => {
            let waited = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_millis(MOVE_WAIT_MS))).await;
            match waited {
                Ok(Ok(r)) => r.map(|_| ()),
                _ => {
                    // (No answer in time: given up unless the move got done meanwhile.)
                    let mut g = state.lock().map_err(|_| "pip state".to_string())?;
                    match *g {
                        2 => Ok(()),
                        0 => {
                            *g = 1;
                            Err("the window thread did not answer".to_string())
                        }
                        _ => Err("the move failed".to_string()),
                    }
                }
            }
        }
        Err(e) => Err(e.to_string()),
    };
    if let Err(e) = moved {
        ACTIVE.store(false, Ordering::SeqCst);
        // (Whatever happened, mpv's window is put back under the main window before the floating one goes.)
        let _ = wnd::move_mpv_child(host, main);
        let _ = win.close();
        super::place_again(app);
        eprintln!("[kt::mpv] pip refused after {} ms: {}", t0.elapsed().as_millis(), e);
        return Err(e);
    }
    // (The page's own size settles after it is shown: the picture fitted to it again a moment later.)
    refit_soon(app.clone());
    eprintln!("[kt::mpv] pip on ({}x{}, window {:#x}, shown {}, {} ms)", w, h, host, win.is_visible().unwrap_or(false), t0.elapsed().as_millis());
    let _ = app.emit(super::EVENT, json!({ "event": "pip", "on": true }));
    Ok(())
}

/// mpv's window back in the main window (on the page's last rectangle), the floating one closed; `show`: the main window
/// brought to the front too. `why`: who asked (for the log).
pub fn exit(app: &AppHandle, show: bool, why: &str) -> Result<(), String> {
    if !ACTIVE.swap(false, Ordering::SeqCst) {
        return Ok(());
    }
    let moved = match (wnd::wid_of(app, LABEL), wnd::wid_of(app, "main")) {
        (Some(host), Some(main)) => wnd::move_mpv_child(host, main).map(|_| ()),
        _ => Err("window missing".to_string()),
    };
    if let Err(e) = &moved {
        eprintln!("[kt::mpv] pip back: {}", e);
    }
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.close();
    }
    super::place_again(app);
    if show {
        if let Some(m) = app.get_webview_window("main") {
            let _ = m.show();
            let _ = m.unminimize();
            let _ = m.set_focus();
        }
    }
    let _ = app.emit(super::EVENT, json!({ "event": "pip", "on": false }));
    let _ = app.emit(super::EVENT, json!({ "event": "geom" }));
    eprintln!("[kt::mpv] pip off ({})", why);
    moved
}

/// The floating window full screen, or back to its size.
pub fn fullscreen(app: &AppHandle) -> Result<bool, String> {
    let win = app.get_webview_window(LABEL).ok_or("floating window missing")?;
    let on = !win.is_fullscreen().unwrap_or(false);
    win.set_fullscreen(on).map_err(|e| e.to_string())?;
    refit_soon(app.clone());
    Ok(on)
}

/// The picture fitted to the floating window again (it moved, was resized, changed screens).
pub fn fit(app: &AppHandle) {
    if !active() {
        return;
    }
    if let Some(host) = wnd::wid_of(app, LABEL) {
        wnd::fill_with_mpv(host);
    }
}

/// (mpv sizes its window to the window it was made in after a change there: fitted again a little later as well.)
fn refit_soon(app: AppHandle) {
    std::thread::spawn(move || {
        for ms in [60u64, 250, 800] {
            std::thread::sleep(std::time::Duration::from_millis(ms));
            fit(&app);
        }
    });
}

/// The floating window's own events: its close (Alt+F4) is «back», never the picture's end — mpv's window is moved out
/// before it goes; a move or a resize fits the picture again.
pub fn on_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    let app = window.app_handle();
    match event {
        tauri::WindowEvent::CloseRequested { api, .. } if active() => {
            api.prevent_close();
            let _ = exit(app, false, "its window closed");
        }
        tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) | tauri::WindowEvent::ScaleFactorChanged { .. } => fit(app),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::{corner, size_for};
    #[test]
    fn shape_and_corner() {
        assert_eq!(size_for(1920.0, 1080.0), (480.0, 270.0));
        assert_eq!(size_for(0.0, 0.0), (480.0, 270.0));
        assert_eq!(size_for(1920.0, 800.0), (480.0, 200.0));
        assert_eq!(size_for(4000.0, 1000.0), (480.0, 135.0));
        assert_eq!(size_for(1080.0, 1920.0), (480.0, 480.0));
        assert_eq!(corner((0.0, 0.0, 1920.0, 1040.0), 480.0, 270.0), (1416.0, 746.0));
        assert_eq!(corner((1920.0, 0.0, 1280.0, 680.0), 480.0, 270.0), (2696.0, 386.0));
        assert_eq!(corner((0.0, 0.0, 300.0, 200.0), 480.0, 270.0), (0.0, 0.0));
    }
}
