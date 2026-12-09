// mpvwin.rs's window on Linux — an INTERNAL TEST PATH only (Linux is never shipped): mpv's `wid` is the app window's
// X11 window and vo=x11 draws into a child of it (shown under Xvfb, where the GL outputs give black pictures). Nothing
// is placed, layered or made transparent: the picture fills the window. Not under Wayland (no X11 window).
use kt_core::mpvrules::MpvGeometry;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use tauri::{AppHandle, Manager};

/// The main window's X11 window id — mpv's `wid`.
pub fn main_wid(app: &AppHandle) -> Option<isize> {
    let w = app.get_webview_window("main")?;
    let h = w.window_handle().ok()?;
    match h.as_raw() {
        RawWindowHandle::Xlib(x) => Some(x.window as isize),
        RawWindowHandle::Xcb(x) => Some(x.window.get() as isize),
        _ => None,
    }
}

pub fn reset_position() {}

pub fn set_webview_transparent(_app: &AppHandle, _on: bool) {}

pub fn install_erase_guard(_app: &AppHandle) {}

pub fn position_embedded_mpv_child(_app: &AppHandle, _css: Option<MpvGeometry>) -> Result<(), String> {
    Ok(())
}
