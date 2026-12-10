// mpvwin.rs's window on Windows: mpv's child window of the main window (HWND) under WebView2, input passed through,
// WebView2's background made transparent while it plays, the main window's erase guard.
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

use kt_core::mpvrules::{self as rules, MpvGeometry};
use tauri::{AppHandle, Manager};

use super::TITLE;

/// The main window's HWND — mpv's `wid`.
pub fn main_wid(app: &AppHandle) -> Option<isize> {
    let w = app.get_webview_window("main")?;
    let h = w.hwnd().ok()?;
    Some(h.0 as isize)
}

/// The child's last placement forgotten (mpv closed).
pub fn reset_position() {
    if let Ok(mut guard) = POS_LAST_RECT.lock() {
        *guard = None;
    }
    POS_LAST_COUNT.store(usize::MAX, Ordering::Relaxed);
}

/// WebView2's default background: fully transparent while mpv plays (the picture is under it), the window's own put
/// back after. (Needs wry's webview2-com and windows, one copy each — kt_wv2_single.)
pub fn set_webview_transparent(app: &AppHandle, on: bool) {
    #[cfg(kt_wv2_single)]
    {
        static SAVED: Mutex<Option<(u8, u8, u8, u8)>> = Mutex::new(None);
        let Some(window) = app.get_webview_window("main") else {
            eprintln!("[kt::mpv] transparent: main window missing");
            return;
        };
        let res = window.with_webview(move |webview| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Controller2, COREWEBVIEW2_COLOR};
            use windows::core::Interface;
            let controller = webview.controller();
            match controller.cast::<ICoreWebView2Controller2>() {
                Ok(controller2) => {
                    let mut saved = match SAVED.lock() {
                        Ok(g) => g,
                        Err(_) => return,
                    };
                    let color = if on {
                        if saved.is_none() {
                            let mut c = COREWEBVIEW2_COLOR { A: 255, R: 0, G: 0, B: 0 };
                            if controller2.DefaultBackgroundColor(&mut c).is_ok() {
                                *saved = Some((c.A, c.R, c.G, c.B));
                            }
                        }
                        COREWEBVIEW2_COLOR { A: 0, R: 0, G: 0, B: 0 }
                    } else {
                        match saved.take() {
                            Some((a, r, g, b)) => COREWEBVIEW2_COLOR { A: a, R: r, G: g, B: b },
                            None => return,
                        }
                    };
                    match controller2.SetDefaultBackgroundColor(color) {
                        Ok(()) => eprintln!("[kt::mpv] SetDefaultBackgroundColor OK (alpha={})", color.A),
                        Err(e) => eprintln!("[kt::mpv] SetDefaultBackgroundColor FAILED: {:?}", e),
                    }
                }
                Err(e) => eprintln!("[kt::mpv] cast to Controller2 FAILED: {:?}", e),
            }
        });
        if let Err(e) = res {
            eprintln!("[kt::mpv] with_webview FAILED: {:?}", e);
        }
    }
    #[cfg(not(kt_wv2_single))]
    {
        let _ = (app, on);
        eprintln!("[kt::mpv] WebView2's background left as it is: webview2-com / windows not one copy each");
    }
}

const ERASE_GUARD_SUBCLASS_ID: usize = 0x4B54_4547;
static MAIN_IN_SIZE_MOVE: AtomicBool = AtomicBool::new(false);
static ERASE_GUARD: AtomicBool = AtomicBool::new(false);
/// The window in full screen: the maximised clamp lifted (full screen covers the taskbar).
static FULLSCREEN: AtomicBool = AtomicBool::new(false);
pub fn set_fullscreen_state(on: bool) {
    FULLSCREEN.store(on, Ordering::Relaxed);
}

unsafe extern "system" fn erase_guard_subclass_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _id: usize,
    _data: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::Shell::DefSubclassProc;
    use windows::Win32::UI::WindowsAndMessaging::{WM_ENTERSIZEMOVE, WM_ERASEBKGND, WM_EXITSIZEMOVE, WM_NCDESTROY};
    if msg == WM_ENTERSIZEMOVE {
        MAIN_IN_SIZE_MOVE.store(true, Ordering::Relaxed);
    } else if msg == WM_EXITSIZEMOVE || msg == WM_NCDESTROY {
        MAIN_IN_SIZE_MOVE.store(false, Ordering::Relaxed);
    }
    // (Repeated erases suppressed only during an interactive move or resize, where WebView2 and mpv repaint on their
    // own; outside it the window paints its background as before.)
    if msg == WM_ERASEBKGND && MAIN_IN_SIZE_MOVE.load(Ordering::Relaxed) {
        return windows::Win32::Foundation::LRESULT(1);
    }
    let res = DefSubclassProc(hwnd, msg, wparam, lparam);
    // (The window without the system's frame, maximised: kept to the screen's work area, never over the taskbar —
    // lifted in full screen.)
    let clamp = !FULLSCREEN.load(Ordering::Relaxed);
    if msg == windows::Win32::UI::WindowsAndMessaging::WM_GETMINMAXINFO && clamp {
        use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetMonitorInfoW(monitor, &mut mi).as_bool() {
            let mmi = &mut *(lparam.0 as *mut windows::Win32::UI::WindowsAndMessaging::MINMAXINFO);
            mmi.ptMaxPosition.x = mi.rcWork.left - mi.rcMonitor.left;
            mmi.ptMaxPosition.y = mi.rcWork.top - mi.rcMonitor.top;
            mmi.ptMaxSize.x = mi.rcWork.right - mi.rcWork.left;
            mmi.ptMaxSize.y = mi.rcWork.bottom - mi.rcWork.top;
        }
    }
    if matches!(msg, windows::Win32::UI::WindowsAndMessaging::WM_NCPAINT | windows::Win32::UI::WindowsAndMessaging::WM_NCACTIVATE) && clamp {
        paint_taskbar_gap(hwnd);
    }
    res
}

/// (Maximised, with an auto-hidden taskbar) the one pixel the window keeps free at the bottom for the taskbar: the
/// page cannot paint it, so it is painted black here — its hit testing, the client area and the restored frame as
/// they were.
unsafe fn paint_taskbar_gap(hwnd: windows::Win32::Foundation::HWND) {
    use windows::Win32::Foundation::{POINT, RECT};
    use windows::Win32::Graphics::Gdi::{ClientToScreen, FillRect, GetMonitorInfoW, GetStockObject, GetWindowDC, MonitorFromWindow, ReleaseDC, BLACK_BRUSH, HBRUSH, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowRect, IsZoomed};
    if !IsZoomed(hwnd).as_bool() {
        return;
    }
    let mut client = RECT::default();
    let mut outer = RECT::default();
    let mut origin = POINT::default();
    let mut monitor = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    if GetClientRect(hwnd, &mut client).is_err() || GetWindowRect(hwnd, &mut outer).is_err() || !ClientToScreen(hwnd, &mut origin).as_bool() || !GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut monitor).as_bool() {
        return;
    }
    let work = monitor.rcWork;
    if origin.x != work.left || origin.y != work.top || origin.x + client.right != work.right || origin.y + client.bottom != work.bottom - 1 || outer.left > work.left || outer.right < work.right || outer.top > work.bottom - 1 || outer.bottom < work.bottom {
        return;
    }
    let dc = GetWindowDC(Some(hwnd));
    if dc.0.is_null() {
        return;
    }
    let strip = RECT { left: work.left - outer.left, right: work.right - outer.left, top: work.bottom - 1 - outer.top, bottom: work.bottom - outer.top };
    let brush = HBRUSH(GetStockObject(BLACK_BRUSH).0);
    let _ = FillRect(dc, &strip, brush);
    let _ = ReleaseDC(Some(hwnd), dc);
}

/// Once: the erase guard on the main window — on its own thread, the only one that may subclass it.
pub fn install_erase_guard(app: &AppHandle) {
    if ERASE_GUARD.swap(true, Ordering::SeqCst) {
        return;
    }
    let Some(window) = app.get_webview_window("main") else {
        ERASE_GUARD.store(false, Ordering::SeqCst);
        return;
    };
    let w2 = window.clone();
    let res = window.run_on_main_thread(move || {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::Shell::SetWindowSubclass;
        let Ok(h) = w2.hwnd() else {
            ERASE_GUARD.store(false, Ordering::SeqCst);
            return;
        };
        let hwnd = HWND(h.0 as *mut c_void);
        let ok = unsafe { SetWindowSubclass(hwnd, Some(erase_guard_subclass_proc), ERASE_GUARD_SUBCLASS_ID, 0) }.as_bool();
        if !ok {
            ERASE_GUARD.store(false, Ordering::SeqCst);
        }
        eprintln!("[kt::mpv] erase guard installed: {}", ok);
    });
    if res.is_err() {
        ERASE_GUARD.store(false, Ordering::SeqCst);
    }
}

const MPV_SUBCLASS_ID: usize = 0x4B54_4D56;

unsafe extern "system" fn mpv_subclass_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _id: usize,
    _data: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::UI::Shell::DefSubclassProc;
    use windows::Win32::UI::WindowsAndMessaging::{HTTRANSPARENT, WM_APPCOMMAND, WM_NCHITTEST};
    if msg == WM_NCHITTEST {
        return LRESULT(HTTRANSPARENT as isize);
    }
    if msg == WM_APPCOMMAND {
        return LRESULT(1);
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

static POS_LAST_COUNT: AtomicUsize = AtomicUsize::new(usize::MAX);
static POS_LAST_RECT: Mutex<Option<(isize, i32, i32, u32, u32)>> = Mutex::new(None);

/// mpv's child window(s) of the main window: class «mpv» (or «mpv …»), or no class and mpv's title.
fn find_mpv_children(parent: isize) -> (Vec<isize>, Vec<(isize, String, String)>) {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetClassNameW, GetWindowTextW};

    struct EnumState {
        mpv_hwnds: Vec<isize>,
        all_classes: Vec<(isize, String, String)>,
    }
    let mut state = EnumState { mpv_hwnds: Vec::new(), all_classes: Vec::new() };
    let state_ptr = &mut state as *mut EnumState;

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let mut class_buf = [0u16; 256];
        let class_len = GetClassNameW(hwnd, &mut class_buf);
        let class_name = String::from_utf16_lossy(&class_buf[..class_len.max(0) as usize]);
        let mut title_buf = [0u16; 256];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let title = String::from_utf16_lossy(&title_buf[..title_len.max(0) as usize]);
        let s = lparam.0 as *mut EnumState;
        (*s).all_classes.push((hwnd.0 as isize, class_name.clone(), title.clone()));
        let is_mpv = class_name == "mpv" || class_name.starts_with("mpv ") || (class_name.is_empty() && title.starts_with(TITLE));
        if is_mpv {
            (*s).mpv_hwnds.push(hwnd.0 as isize);
        }
        BOOL(1)
    }

    unsafe {
        let _ = EnumChildWindows(Some(HWND(parent as *mut c_void)), Some(enum_proc), LPARAM(state_ptr as isize));
    }
    (state.mpv_hwnds, state.all_classes)
}

/// mpv's child under the page, on the page's rectangle (None: the whole client area), see-through to input.
pub fn position_embedded_mpv_child(app: &AppHandle, css: Option<MpvGeometry>) -> Result<(), String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{RedrawWindow, RDW_ALLCHILDREN, RDW_INVALIDATE, RDW_UPDATENOW};
    use windows::Win32::UI::Shell::SetWindowSubclass;
    use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, HWND_BOTTOM, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_EX_TRANSPARENT};

    let parent = main_wid(app).ok_or_else(|| "main window missing".to_string())?;
    let parent_hwnd = HWND(parent as *mut c_void);

    let (x, y, w, h) = {
        let mut rc = RECT::default();
        let ok = unsafe { GetClientRect(parent_hwnd, &mut rc).is_ok() };
        let (cw, ch) = (rc.right, rc.bottom);
        if !(ok && cw > 0 && ch > 0) {
            (0i32, 0i32, cw.max(1) as u32, ch.max(1) as u32)
        } else {
            match css {
                Some(g) => rules::native_pixels(&g, cw, ch),
                None => (0, 0, cw as u32, ch as u32),
            }
        }
    };

    let (found, all_classes) = find_mpv_children(parent);
    let prev_count = POS_LAST_COUNT.swap(found.len(), Ordering::Relaxed);
    if prev_count != found.len() {
        eprintln!("[kt::mpv] enumerated {} children of main hwnd:", all_classes.len());
        for (hw, cls, title) in &all_classes {
            eprintln!("  hwnd={:#x} class={:?} title={:?}", hw, cls, title);
        }
        eprintln!("[kt::mpv] mpv child matches found: {} (was {})", found.len(), prev_count);
        eprintln!("[kt::mpv] requested rect x={} y={} w={} h={}", x, y, w, h);
    }
    // (A silent no-op here looks just like a video playing hidden: say when there was nothing to place.)
    if found.is_empty() {
        eprintln!("[kt::mpv] no mpv child window to position");
        return Err("Native video window is not ready".to_string());
    }
    let first = found[0];
    for &leftover in found.iter().skip(1) {
        unsafe {
            let _ = SetWindowPos(HWND(leftover as *mut c_void), Some(HWND_BOTTOM), -32000, -32000, 1, 1, SWP_NOACTIVATE | SWP_HIDEWINDOW);
        }
    }
    let new_rect = (first, x, y, w, h);
    let prev_rect = match POS_LAST_RECT.lock() {
        Ok(mut guard) => {
            let prev = *guard;
            *guard = Some(new_rect);
            prev
        }
        Err(_) => None,
    };
    let first_position = prev_rect.map(|r| r.0) != Some(first);
    let target = HWND(first as *mut c_void);
    unsafe {
        if first_position {
            let cur_ex = GetWindowLongW(target, GWL_EXSTYLE);
            let want_ex = cur_ex | WS_EX_TRANSPARENT.0 as i32;
            if cur_ex != want_ex {
                SetWindowLongW(target, GWL_EXSTYLE, want_ex);
            }
            let _ = SetWindowSubclass(target, Some(mpv_subclass_proc), MPV_SUBCLASS_ID, 0);
        }
        // (mpv can resize its child to the parent during a window resize: the rectangle is put again even when it is
        // the same as last time.)
        let _ = SetWindowPos(target, Some(HWND_BOTTOM), x, y, w as i32, h as i32, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        let _ = RedrawWindow(Some(target), None, None, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN);
    }
    Ok(())
}
