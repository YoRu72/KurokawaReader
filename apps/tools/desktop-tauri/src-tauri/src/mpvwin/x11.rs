// mpvwin.rs's window on Linux — an INTERNAL TEST PATH only (Linux is never shipped): mpv's `wid` is the app window's
// X11 window and vo=x11 draws into a child of it (shown under Xvfb, where the GL outputs give black pictures). WebKitGTK
// cannot be put above a child X window nor made see-through over it, so the picture is not under the page as on
// Windows: the child is only moved and sized to the page's video rectangle (libX11 loaded at run time), so what lies
// outside it — the player's bars, its panels — stays visible and usable. Not under Wayland (no X11 window).
use std::ffi::{c_char, c_int, c_uint, c_ulong, c_void, CStr};
use std::sync::OnceLock;

use kt_core::mpvrules::{self as rules, MpvGeometry};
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
pub fn set_fullscreen_state(_on: bool) {}
pub fn main_monitor(_app: &AppHandle) -> isize {
    0
}
pub fn monitor_hdr_active(_hmon: isize) -> bool {
    false
}
pub fn set_monitor_advanced_color(_hmon: isize, _enable: bool) -> bool {
    false
}

/// XWindowAttributes up to the fields read (x, y, width, height); the rest kept as room for the library to fill.
#[repr(C)]
struct WinAttrs {
    x: c_int,
    y: c_int,
    width: c_int,
    height: c_int,
    _rest: [u8; 256],
}

struct X11 {
    query_tree: unsafe extern "C" fn(*mut c_void, c_ulong, *mut c_ulong, *mut c_ulong, *mut *mut c_ulong, *mut c_uint) -> c_int,
    get_attrs: unsafe extern "C" fn(*mut c_void, c_ulong, *mut WinAttrs) -> c_int,
    move_resize: unsafe extern "C" fn(*mut c_void, c_ulong, c_int, c_int, c_uint, c_uint) -> c_int,
    flush: unsafe extern "C" fn(*mut c_void) -> c_int,
    free: unsafe extern "C" fn(*mut c_void) -> c_int,
    display: usize,
}
unsafe impl Send for X11 {}
unsafe impl Sync for X11 {}

/// libX11 and a display connection of our own, once.
fn x11() -> Option<&'static X11> {
    static X: OnceLock<Option<X11>> = OnceLock::new();
    X.get_or_init(|| unsafe {
        let lib = libc::dlopen(c"libX11.so.6".as_ptr(), libc::RTLD_NOW | libc::RTLD_LOCAL);
        if lib.is_null() {
            return None;
        }
        let sym = |n: &CStr| libc::dlsym(lib, n.as_ptr());
        let names = [c"XOpenDisplay", c"XQueryTree", c"XGetWindowAttributes", c"XMoveResizeWindow", c"XFlush", c"XFree"];
        let p: Vec<*mut c_void> = names.iter().map(|n| sym(n)).collect();
        if p.iter().any(|x| x.is_null()) {
            return None;
        }
        let open_display: unsafe extern "C" fn(*const c_char) -> *mut c_void = std::mem::transmute(p[0]);
        let display = open_display(std::ptr::null());
        if display.is_null() {
            return None;
        }
        Some(X11 {
            query_tree: std::mem::transmute(p[1]),
            get_attrs: std::mem::transmute(p[2]),
            move_resize: std::mem::transmute(p[3]),
            flush: std::mem::transmute(p[4]),
            free: std::mem::transmute(p[5]),
            display: display as usize,
        })
    })
    .as_ref()
}

/// mpv's child of the app's window moved and sized to the page's rectangle (None: the whole window) — and again a
/// little later: an embedded mpv window follows its parent's size by itself after each change of the parent.
pub fn position_embedded_mpv_child(app: &AppHandle, css: Option<MpvGeometry>) -> Result<(), String> {
    place(app, css)?;
    let app = app.clone();
    std::thread::spawn(move || {
        for ms in [120u64, 400, 1000] {
            std::thread::sleep(std::time::Duration::from_millis(ms));
            let _ = place(&app, css);
        }
    });
    Ok(())
}

fn place(app: &AppHandle, css: Option<MpvGeometry>) -> Result<(), String> {
    let parent = main_wid(app).ok_or_else(|| "main window missing".to_string())? as c_ulong;
    let x = x11().ok_or_else(|| "libX11 not loaded".to_string())?;
    let d = x.display as *mut c_void;
    unsafe {
        let mut pa: WinAttrs = std::mem::zeroed();
        if (x.get_attrs)(d, parent, &mut pa) == 0 {
            return Err("parent attributes".into());
        }
        let (mut root, mut par, mut kids, mut n): (c_ulong, c_ulong, *mut c_ulong, c_uint) = (0, 0, std::ptr::null_mut(), 0);
        if (x.query_tree)(d, parent, &mut root, &mut par, &mut kids, &mut n) == 0 || kids.is_null() || n == 0 {
            if !kids.is_null() {
                (x.free)(kids as *mut c_void);
            }
            return Err("Native video window is not ready".into());
        }
        let (px, py, w, h) = match css {
            Some(g) => rules::native_pixels(&g, pa.width, pa.height),
            None => (0, 0, pa.width.max(1) as u32, pa.height.max(1) as u32),
        };
        // (mpv's window is the newest child: the last in stacking order.)
        let child = *kids.add(n as usize - 1);
        (x.free)(kids as *mut c_void);
        (x.move_resize)(d, child, px, py, w, h);
        (x.flush)(d);
    }
    Ok(())
}

// (Picture in picture is Windows's: pip.rs refuses before these are reached.)
/// (Windows only: the background video and a box of the page.)
pub fn mpv_windows(_parent: isize) -> Vec<isize> {
    Vec::new()
}
pub fn place_under(_app: &AppHandle, _hwnd: isize, _css: Option<MpvGeometry>, _show: bool) {}
pub fn place_box(_app: &AppHandle, _b: Option<super::BoxPlace>) -> Result<(), String> {
    Ok(())
}
pub fn clear_box(_app: &AppHandle) {}
pub fn wid_of(_app: &AppHandle, _label: &str) -> Option<isize> {
    None
}
pub fn move_mpv_child(_from: isize, _to: isize) -> Result<usize, String> {
    Err("Windows only".into())
}
pub fn fill_with_mpv(_host: isize) {}
pub fn webview_clear(_app: &AppHandle, _label: &str) {}
/// (The separate window is Windows's: the open never asks for it here.)
pub fn place_separate(_rect: Option<(i32, i32, i32, i32)>, _front: bool) -> Result<isize, String> {
    Err("Windows only".into())
}
