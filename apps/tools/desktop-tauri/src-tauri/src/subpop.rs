// The player's subtitles in a window of their own (the page's «Pop out subtitles»): a small frameless window, always on
// top, under the main window (above it when there is no room), that shows the line playing now — the page pushes each
// line (kt_subpop_push) and the window listens for kt:subpopCue. It runs the same page on #/subpop (src/views/subpop.ts).
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

pub const LABEL: &str = "kt-subpop";
const SMALL: (f64, f64) = (468.0, 168.0);
const LARGE: (f64, f64) = (720.0, 260.0);

/// Where the window goes: centred under `anchor` (x, y, w, h — logical), 12 apart; above it when the work area `area`
/// has no room below, else inside the anchor's bottom; always kept on the work area.
pub fn place(anchor: (f64, f64, f64, f64), area: Option<(f64, f64, f64, f64)>, w: f64, h: f64) -> (f64, f64) {
    let gap = 12.0;
    let (px, py, pw, ph) = anchor;
    let mut x = px + (pw - w) / 2.0;
    let mut y = py + ph + gap;
    if let Some((ax, ay, aw, ah)) = area {
        if y + h > ay + ah {
            let above = py - h - gap;
            y = if above >= ay { above } else { (py + ph - h - gap).max(ay) };
        }
        x = x.max(ax).min((ax + aw - w).max(ax));
        y = y.max(ay).min((ay + ah - h).max(ay));
    }
    (x, y)
}

fn anchor_rect(anchor: &tauri::Window) -> Option<((f64, f64, f64, f64), Option<(f64, f64, f64, f64)>)> {
    let scale = anchor.scale_factor().unwrap_or(1.0);
    let size = anchor.outer_size().ok()?.to_logical::<f64>(scale);
    let pos = anchor.outer_position().ok()?.to_logical::<f64>(scale);
    let area = anchor.current_monitor().ok().flatten().map(|m| {
        let s = m.scale_factor();
        let a = m.work_area();
        (a.position.x as f64 / s, a.position.y as f64 / s, a.size.width as f64 / s, a.size.height as f64 / s)
    });
    Some(((pos.x, pos.y, size.width, size.height), area))
}

pub fn is_open(app: &AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some()
}

/// kt_subpop_open → true: the window made (or shown again when it is there).
#[tauri::command]
pub async fn kt_subpop_open(app: AppHandle, window: tauri::Window) -> Result<bool, String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        return Ok(true);
    }
    // (Under the window that asked — the player's.)
    let (w, h) = SMALL;
    let (x, y) = anchor_rect(&window).map(|(a, area)| place(a, area, w, h)).unwrap_or((100.0, 100.0));
    let script = format!(
        "{}\n;try{{if(!String(location.hash).startsWith('#/subpop'))history.replaceState(null,'','#/subpop');}}catch(e){{}}",
        crate::desktop::WEB_SCRIPT.get().map(|s| s.as_str()).unwrap_or("")
    );
    let mut b = tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::App("index.html".into()))
        .title("Kurokawa Tools \u{2014} subtitles")
        .inner_size(w, h)
        .min_inner_size(280.0, 108.0)
        .position(x, y)
        .resizable(true)
        .always_on_top(true)
        .decorations(false)
        .skip_taskbar(true)
        .shadow(false)
        .focused(false)
        .disable_drag_drop_handler()
        .initialization_script(script.as_str());
    #[cfg(not(target_os = "macos"))]
    {
        b = b.transparent(true);
    }
    b.build().map(|_| true).map_err(|e| e.to_string())
}

/// kt_subpop_close: the window closed; every page told (kt:subpopClosed).
#[tauri::command]
pub async fn kt_subpop_close(app: AppHandle) -> bool {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
    let _ = app.emit("kt:subpopClosed", ());
    true
}

/// kt_subpop_push({ text, lang, paused }): the line now, to the window (nothing when it is closed).
#[tauri::command]
pub async fn kt_subpop_push(app: AppHandle, cue: Value) -> bool {
    if !is_open(&app) {
        return false;
    }
    let _ = app.emit_to(LABEL, "kt:subpopCue", cue);
    true
}

#[tauri::command]
pub async fn kt_subpop_is_open(app: AppHandle) -> bool {
    is_open(&app)
}

/// kt_subpop_ready: the window is listening — the player pushes its line again (kt:subpopReady).
#[tauri::command]
pub async fn kt_subpop_ready(app: AppHandle) -> bool {
    let _ = app.emit("kt:subpopReady", ());
    true
}

/// kt_subpop_size({ big }): the window at its large or small size.
#[tauri::command]
pub async fn kt_subpop_size(app: AppHandle, o: Value) -> bool {
    let big = o.get("big").and_then(|v| v.as_bool()).unwrap_or(false);
    let (w, h) = if big { LARGE } else { SMALL };
    app.get_webview_window(LABEL).map(|win| win.set_size(tauri::LogicalSize::new(w, h)).is_ok()).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::place;
    #[test]
    fn under_above_inside() {
        let area = Some((0.0, 0.0, 1920.0, 1040.0));
        assert_eq!(place((460.0, 100.0, 1000.0, 600.0), area, 468.0, 168.0), (726.0, 712.0));
        assert_eq!(place((460.0, 300.0, 1000.0, 700.0), area, 468.0, 168.0), (726.0, 120.0));
        assert_eq!(place((0.0, 0.0, 1920.0, 1040.0), area, 468.0, 168.0), (726.0, 860.0));
        assert_eq!(place((1800.0, 100.0, 400.0, 300.0), area, 468.0, 168.0), (1452.0, 412.0));
    }
}
