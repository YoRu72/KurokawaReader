// mpv inside the main window on Windows (and, as an internal test path only, on Linux under X11 — mpvwin/x11.rs) — the PC twin of the Android engine (KtMpv.java), with the same page surface
// (src/player/mpv.ts's Plug: open, command, set, get, close, time rate, shot, and the «kt:mpv» event), plus the video
// rectangle the page reports (kt_mpv_rect).
//
// How it is embedded: mpv is made with `wid` = the main window's HWND before it initializes, so its video output makes
// a child window of class «mpv» inside ours. That child is pushed to HWND_BOTTOM, under WebView2's window, and sized to
// the page's video rectangle; it gets WS_EX_TRANSPARENT and a subclass answering HTTRANSPARENT, so every click and key
// reaches the page. While mpv plays, WebView2's default background is made fully transparent (put back when it
// closes) and the page makes itself see-through (html.kt-mpv-on), so the picture shows under the controls;
// WM_ERASEBKGND is swallowed on the main window during a move or resize, or the window flashes its brush over both.
//
// libmpv-2.dll is loaded at run time (LoadLibraryExW / GetProcAddress), never linked: the program starts without it, and
// the page then keeps its own <video>. It is looked for beside the program, then in the app's data folder's `mpv`.
// One mpv per file: an open quits the last one first; a lifecycle lock keeps an open and a close from crossing.
// The rules without a window (the rectangle's maths, the allow-lists, the option lines, the throttling) are kt-core's
// mpvrules.rs.
// Two other places for the picture (Windows): picture in picture — the same child moved into a small floating window
// and back (mpvwin/pip.rs) —, and the separate window — mpv opened without `wid`, in its own frameless window set to a
// chosen screen's real pixels (mpvwin/monitors.rs), the page its remote.
use serde_json::Value;
use tauri::AppHandle;

#[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
mod imp;

/// Whether mpv can play here: { available, path?, reason? }.
#[tauri::command]
pub async fn kt_mpv_available(app: AppHandle) -> Value {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::available(&app)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = app;
        serde_json::json!({ "available": false, "reason": "Windows only" })
    }
}

/// { url, options: { name: value }, live?, fullDownload?, highBitrate?, headers?, extra?, subtitles?, hdrToSdr?,
/// rtxHdr?, rtxVsr?, d3d11Flip?, shaders?, separate?, monitor? } — a file played in the window (separate: in mpv's own
/// window on the screen kept as `monitor`, Windows), the last one quit first.
#[tauri::command]
pub async fn kt_mpv_open(app: AppHandle, o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::open(app, o).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Err("mpv: Windows only".into())
    }
}

/// { args: [name, ...] } — one of the allowed commands.
#[tauri::command]
pub async fn kt_mpv_command(o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::command(&o)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = o;
        Err("mpv not started".into())
    }
}

/// { name, value } — a property set (kept until mpv is made when it is not yet).
#[tauri::command]
pub async fn kt_mpv_set(o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::set(&o)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = o;
        Err("mpv not started".into())
    }
}

/// { name } → { value: text | null }.
#[tauri::command]
pub async fn kt_mpv_get(o: Value) -> Value {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::get(&o)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = o;
        serde_json::json!({ "value": null })
    }
}

/// Playing stopped: mpv quit, the window's background and the page's rectangle forgotten.
#[tauri::command]
pub async fn kt_mpv_close(app: AppHandle) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::close(&app).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = app;
        Ok(())
    }
}

/// { ms } — how often the place reaches the page (100 ms – 2 s).
#[tauri::command]
pub async fn kt_mpv_time_rate(o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::time_rate(&o);
    }
    let _ = o;
    Ok(())
}

/// { name, subs } → { name, path, mime }: the frame on screen saved to Pictures\Kurokawa.
#[tauri::command]
pub async fn kt_mpv_shot(app: AppHandle, o: Value) -> Result<Value, String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::shot(&app, &o).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Err("mpv not started".into())
    }
}

/// → { text }: the end of mpv's log (mpv.log in the app's data folder, its last 256 KB), for the reader to copy.
#[tauri::command]
pub async fn kt_mpv_log(app: AppHandle) -> Result<Value, String> {
    use tauri::Manager;
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join("mpv.log");
    let bytes = std::fs::read(&path).unwrap_or_default();
    let from = bytes.len().saturating_sub(256 * 1024);
    Ok(serde_json::json!({ "text": String::from_utf8_lossy(&bytes[from..]), "path": path.to_string_lossy() }))
}

/// → { devices: [{ name, description }] }: the sound outputs mpv sees — the playing mpv's, else a short-lived one's.
#[tauri::command]
pub async fn kt_mpv_audio_devices(app: AppHandle) -> Result<Value, String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::audio_devices(&app).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = app;
        Ok(serde_json::json!({ "devices": [] }))
    }
}

/// { subs, format } → { url }: the frame on screen as a data URL (not saved anywhere).
#[tauri::command]
pub async fn kt_mpv_frame(o: Value) -> Result<Value, String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::frame(&o).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = o;
        Err("mpv not started".into())
    }
}

/// { cssLeft, cssTop, cssWidth, cssHeight, cssViewW, cssViewH } — the page's video rectangle.
#[tauri::command]
pub async fn kt_mpv_rect(app: AppHandle, o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::rect(&app, &o)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Ok(())
    }
}

/// (A box of the page — Capture's editor —) { left, top, width, height, clipLeft, clipTop, clipWidth, clipHeight,
/// radius, show, cssViewW, cssViewH }: mpv's window over the page there (mpvwin/win.rs place_box).
#[tauri::command]
pub async fn kt_mpv_box(app: AppHandle, o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::mpv_box(&app, &o)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Ok(())
    }
}

/// { path, px, at?, meta? } → { url, w?, h?, duration? }: one frame of a video file, with no window (mpvwin/still.rs).
#[tauri::command]
pub async fn kt_mpv_still(app: AppHandle, o: Value) -> Result<Value, String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::still::still(&app, &o).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Err("mpv: Windows only".into())
    }
}

/// The app's background video (mpvwin/bg.rs): { op: open | set | rect | frame | close | file, ... } → per op.
#[tauri::command]
pub async fn kt_mpv_bg(app: AppHandle, o: Value) -> Result<Value, String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        use imp::{bg, still};
        match o.get("op").and_then(|v| v.as_str()).unwrap_or("") {
            "open" => bg::open(app, o).await.map(|_| Value::Null),
            "set" => bg::set(&o).map(|_| Value::Null),
            "rect" => bg::rect(&app, &o).map(|_| Value::Null),
            "frame" => bg::frame(&o).await,
            "close" => {
                bg::close(&app);
                Ok(Value::Null)
            }
            "file" => still::bg_file(&app, &o),
            op => Err(format!("unknown op {}", op)),
        }
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Err("mpv: Windows only".into())
    }
}

/// { w, h } (the picture's size) — picture in picture: mpv's window moved into a small floating window, on top of every
/// program (mpvwin/pip.rs); the page told { event: "pip", on: true }.
#[tauri::command]
pub async fn kt_mpv_pip_enter(app: AppHandle, o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::pip::enter(&app, &o).await
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Err("mpv: Windows only".into())
    }
}

/// { show, why? } — the picture back in the main window, the floating one closed (`show`: the main window to the front).
#[tauri::command]
pub async fn kt_mpv_pip_exit(app: AppHandle, o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::pip::exit(&app, o.get("show").and_then(|v| v.as_bool()).unwrap_or(false), o.get("why").and_then(|v| v.as_str()).unwrap_or("the page"))
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Ok(())
    }
}

/// → whether the floating window is full screen now (it was toggled).
#[tauri::command]
pub async fn kt_mpv_pip_fullscreen(app: AppHandle) -> Result<bool, String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::pip::fullscreen(&app)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = app;
        Err("mpv: Windows only".into())
    }
}

/// → [{ id, device, name, primary, x, y, width, height, scale }]: the screens for the separate window (Windows; none
/// elsewhere), in the order mpv counts them.
#[tauri::command]
pub async fn kt_mpv_monitors() -> Value {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::monitor_list()
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        serde_json::json!([])
    }
}

/// The separate window (mpv's own, on its screen) brought to the front.
#[tauri::command]
pub async fn kt_mpv_window_front() -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::window_front()
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        Err("mpv: Windows only".into())
    }
}

/// The main window moved, was resized, changed screens (its scale) or came back to the front: mpv's child put again on
/// the page's last rectangle at once, and the page told («geom») so it sends its rectangle anew.
/// At start (Windows): the main window kept to the work area when maximised without the system's frame, and the
/// taskbar's one-pixel gap painted.
pub fn at_start(app: &AppHandle) {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    imp::at_start(app);
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    let _ = app;
}

pub fn on_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        use tauri::Manager;
        if window.label() == imp::pip::LABEL {
            imp::pip::on_event(window, event);
            return;
        }
        if window.label() == "main" && matches!(event, tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. } | tauri::WindowEvent::Focused(true)) {
            imp::window_changed(window.app_handle());
        }
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (window, event);
    }
}

/// The music engine (imp.rs → music.rs): kt_music_play({ urls, index?, volume?, replayGain?, ceiling?, exclusive?,
/// device? }) — a queue in its own sound-only mpv; kt_music_command({ op, … }); kt_music_stop. Events: kt:music.
#[tauri::command]
pub async fn kt_music_play(app: AppHandle, o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        tauri::async_runtime::spawn_blocking(move || imp::music::play(&app, &o)).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = (app, o);
        Err("mpv: Windows only".into())
    }
}
#[tauri::command]
pub async fn kt_music_command(o: Value) -> Result<(), String> {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    {
        imp::music::command(&o)
    }
    #[cfg(not(all(any(windows, target_os = "linux"), feature = "mpv")))]
    {
        let _ = o;
        Err("mpv: Windows only".into())
    }
}
#[tauri::command]
pub async fn kt_music_stop() -> bool {
    #[cfg(all(any(windows, target_os = "linux"), feature = "mpv"))]
    imp::music::stop();
    true
}
