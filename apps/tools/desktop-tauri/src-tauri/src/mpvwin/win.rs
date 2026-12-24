// mpvwin.rs's window on Windows: mpv's child window of the main window (HWND) under WebView2, input passed through,
// WebView2's background made transparent while it plays, the main window's erase guard.
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicUsize, Ordering};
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

/// The monitor the main window is on (an HMONITOR as a number; 0 when there is none).
pub fn main_monitor(app: &AppHandle) -> isize {
    use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTONEAREST};
    match main_wid(app) {
        Some(h) => unsafe { MonitorFromWindow(windows::Win32::Foundation::HWND(h as *mut c_void), MONITOR_DEFAULTTONEAREST) }.0 as isize,
        None => 0,
    }
}

/// Whether Windows shows the monitor in HDR (its DXGI output in the PQ / BT.2020 colour space): found by its handle,
/// or — GDI's and DXGI's handles differ on several graphics cards — by the monitor's centre inside the output.
pub fn monitor_hdr_active(hmon_raw: isize) -> bool {
    use windows::core::Interface;
    use windows::Win32::Graphics::Dxgi::Common::DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, IDXGIOutput6, DXGI_ERROR_NOT_FOUND};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, HMONITOR, MONITORINFOEXW};
    let hmon = HMONITOR(hmon_raw as *mut c_void);
    let mut mi = MONITORINFOEXW::default();
    mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    let have_rect = hmon_raw != 0 && unsafe { GetMonitorInfoW(hmon, &mut mi.monitorInfo) }.as_bool();
    let mon_rect = mi.monitorInfo.rcMonitor;
    let factory: IDXGIFactory1 = match unsafe { CreateDXGIFactory1() } {
        Ok(f) => f,
        Err(_) => return false,
    };
    let mut adapter_idx = 0u32;
    loop {
        let adapter = match unsafe { factory.EnumAdapters1(adapter_idx) } {
            Ok(a) => a,
            Err(e) if e.code() == DXGI_ERROR_NOT_FOUND => break,
            Err(_) => break,
        };
        adapter_idx += 1;
        let mut output_idx = 0u32;
        loop {
            let output = match unsafe { adapter.EnumOutputs(output_idx) } {
                Ok(o) => o,
                Err(_) => break,
            };
            output_idx += 1;
            let output6: IDXGIOutput6 = match output.cast() {
                Ok(o) => o,
                Err(_) => continue,
            };
            let desc = match unsafe { output6.GetDesc1() } {
                Ok(d) => d,
                Err(_) => continue,
            };
            let monitor_matches = hmon_raw != 0 && desc.Monitor.0 as isize == hmon_raw;
            let rect_matches = have_rect && {
                let d = desc.DesktopCoordinates;
                let cx = (mon_rect.left + mon_rect.right) / 2;
                let cy = (mon_rect.top + mon_rect.bottom) / 2;
                cx >= d.left && cx < d.right && cy >= d.top && cy < d.bottom
            };
            if monitor_matches || rect_matches {
                return desc.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
            }
        }
    }
    false
}

/// The monitor put into or out of Windows' advanced colour (HDR) through DisplayConfig — the switch Windows' own
/// settings use.
pub fn set_monitor_advanced_color(hmon_raw: isize, enable: bool) -> bool {
    use windows::Win32::Devices::Display::{
        DisplayConfigGetDeviceInfo, DisplayConfigSetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
        DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE, DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
        QDC_ONLY_ACTIVE_PATHS,
    };
    use windows::Win32::Foundation::WIN32_ERROR;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, HMONITOR, MONITORINFOEXW};
    fn wide_to_string(raw: &[u16]) -> String {
        String::from_utf16_lossy(&raw.iter().take_while(|&&c| c != 0).copied().collect::<Vec<u16>>())
    }
    if hmon_raw == 0 {
        return false;
    }
    let mut mi = MONITORINFOEXW::default();
    mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    if !unsafe { GetMonitorInfoW(HMONITOR(hmon_raw as *mut c_void), &mut mi.monitorInfo) }.as_bool() {
        return false;
    }
    let device = wide_to_string(&mi.szDevice);
    if device.is_empty() {
        return false;
    }
    unsafe {
        let mut path_count = 0u32;
        let mut mode_count = 0u32;
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count) != WIN32_ERROR(0) || path_count == 0 || path_count > 64 {
            return false;
        }
        let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = Vec::new();
        paths.resize_with(path_count as usize, DISPLAYCONFIG_PATH_INFO::default);
        let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = Vec::new();
        modes.resize_with(mode_count.max(1) as usize, DISPLAYCONFIG_MODE_INFO::default);
        if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut path_count, paths.as_mut_ptr(), &mut mode_count, modes.as_mut_ptr(), None) != WIN32_ERROR(0) {
            return false;
        }
        for path in paths.iter().take(path_count as usize) {
            let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
            source.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            source.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
            source.header.adapterId = path.sourceInfo.adapterId;
            source.header.id = path.sourceInfo.id;
            if DisplayConfigGetDeviceInfo(&mut source.header) != 0 {
                continue;
            }
            if wide_to_string(&source.viewGdiDeviceName) != device {
                continue;
            }
            // (Bit 0 of the state union is advancedColorEnabled: 1 = HDR.)
            let mut set = DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE::default();
            set.header.r#type = DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE;
            set.header.size = std::mem::size_of::<DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE>() as u32;
            set.header.adapterId = path.targetInfo.adapterId;
            set.header.id = path.targetInfo.id;
            set.Anonymous.value = if enable { 1 } else { 0 };
            return DisplayConfigSetDeviceInfo(&set.header) == 0;
        }
    }
    false
}

/// The child's last placement forgotten (mpv closed).
pub fn reset_position() {
    PLACED_CHILD.store(0, Ordering::Relaxed);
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
        install_hold_hook();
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
/// The mpv child last placed on the page's rectangle, and the window it was placed in (0: none — closed, floating).
static PLACED_CHILD: AtomicIsize = AtomicIsize::new(0);
static PLACED_PARENT: AtomicIsize = AtomicIsize::new(0);
static HOLD_HOOK: AtomicBool = AtomicBool::new(false);
static HOLD_LOGGED: AtomicUsize = AtomicUsize::new(0);

/// Once, on the main window's thread: mpv's child held on the page's rectangle. mpv (w32_common.c resize_child_win)
/// answers every WM_WINDOWPOSCHANGED of its parent by sizing its child to the parent's whole client area at (0, 0) —
/// asynchronously (SWP_ASYNCWINDOWPOS, run by mpv's own thread whenever it next reads its queue), so it can land after
/// this shell's placement and after the page's own; a scaling change (several moves and sizes of the main window at
/// once) left the picture over the whole client area, the top bar included. Each move of that child is seen here and,
/// when it is not where it was placed, it is put back.
fn install_hold_hook() {
    use windows::Win32::UI::Accessibility::SetWinEventHook;
    use windows::Win32::UI::WindowsAndMessaging::{EVENT_OBJECT_LOCATIONCHANGE, WINEVENT_OUTOFCONTEXT};
    if HOLD_HOOK.swap(true, Ordering::SeqCst) {
        return;
    }
    let hook = unsafe { SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, None, Some(hold_hook_proc), std::process::id(), 0, WINEVENT_OUTOFCONTEXT) };
    let ok = !hook.0.is_null();
    if !ok {
        HOLD_HOOK.store(false, Ordering::SeqCst);
    }
    eprintln!("[kt::mpv] placement hold installed: {}", ok);
}

unsafe extern "system" fn hold_hook_proc(
    _hook: windows::Win32::UI::Accessibility::HWINEVENTHOOK,
    event: u32,
    hwnd: windows::Win32::Foundation::HWND,
    idobject: i32,
    idchild: i32,
    _thread: u32,
    _time: u32,
) {
    use windows::Win32::UI::WindowsAndMessaging::{CHILDID_SELF, EVENT_OBJECT_LOCATIONCHANGE, OBJID_WINDOW};
    if event != EVENT_OBJECT_LOCATIONCHANGE || idobject != OBJID_WINDOW.0 || idchild != CHILDID_SELF as i32 || hwnd.0.is_null() {
        return;
    }
    let child = hwnd.0 as isize;
    if child != PLACED_CHILD.load(Ordering::Relaxed) {
        return;
    }
    hold_place(child);
}

/// The child put back on its last placement if something else (mpv) moved it — only while it is still in the window
/// it was placed in.
fn hold_place(child: isize) {
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::UI::WindowsAndMessaging::{GetParent, GetWindowRect, SetWindowPos, HWND_BOTTOM, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE};
    let Some((placed, x, y, w, h)) = POS_LAST_RECT.lock().ok().and_then(|g| *g) else {
        return;
    };
    let parent = PLACED_PARENT.load(Ordering::Relaxed);
    let target = HWND(child as *mut c_void);
    if placed != child || parent == 0 || unsafe { GetParent(target) }.map(|p| p.0 as isize).unwrap_or(0) != parent {
        return;
    }
    let mut r = RECT::default();
    if unsafe { GetWindowRect(target, &mut r) }.is_err() {
        return;
    }
    let mut origin = POINT { x: r.left, y: r.top };
    if !unsafe { ScreenToClient(HWND(parent as *mut c_void), &mut origin) }.as_bool() {
        return;
    }
    let now = (origin.x, origin.y, (r.right - r.left) as u32, (r.bottom - r.top) as u32);
    if now == (x, y, w, h) {
        return;
    }
    if HOLD_LOGGED.fetch_add(1, Ordering::Relaxed) < 40 {
        eprintln!("[kt::mpv] mpv moved its window to x={} y={} w={} h={}: put back on x={} y={} w={} h={}", now.0, now.1, now.2, now.3, x, y, w, h);
    }
    // (Queued to mpv's thread behind mpv's own move, never waiting on it here.)
    unsafe {
        let _ = SetWindowPos(target, Some(HWND_BOTTOM), x, y, w as i32, h as i32, SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
    }
}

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
    // (The background video's window — bg.rs — is never the player's.)
    let bg: Vec<isize> = state.all_classes.iter().filter(|(h, _, t)| super::bg::is_bg(*h, t)).map(|x| x.0).collect();
    state.mpv_hwnds.retain(|h| !bg.contains(h));
    (state.mpv_hwnds, state.all_classes)
}

/// Every mpv window inside `parent` — the background's too (bg.rs tells its own by the one that was not there before).
pub fn mpv_windows(parent: isize) -> Vec<isize> {
    find_mpv_children(parent).1.into_iter().filter(|(_, c, t)| c == "mpv" || c.starts_with("mpv ") || (c.is_empty() && t.starts_with(TITLE))).map(|x| x.0).collect()
}

/// (bg.rs) A window put under the page on the page's rectangle (None: the whole client area), or hidden.
pub fn place_under(app: &AppHandle, hwnd: isize, css: Option<MpvGeometry>, show: bool) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, SetWindowPos, HWND_BOTTOM, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW};
    let Some(parent) = main_wid(app) else { return };
    let target = HWND(hwnd as *mut c_void);
    unsafe {
        if !show {
            let _ = SetWindowPos(target, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW);
            return;
        }
        let mut rc = RECT::default();
        let _ = GetClientRect(HWND(parent as *mut c_void), &mut rc);
        let (cw, ch) = (rc.right.max(1), rc.bottom.max(1));
        let (x, y, w, h) = match css {
            Some(g) => rules::native_pixels(&g, cw, ch),
            None => (0, 0, cw as u32, ch as u32),
        };
        let _ = SetWindowPos(target, Some(HWND_BOTTOM), x, y, w as i32, h as i32, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

/// (A box of the page — Capture's editor —) mpv's child OVER the page on the box's place, cut to its visible part and
/// its rounded corners; hidden when it does not show (a sheet over it, the box off the screen) or before the first word.
pub fn place_box(app: &AppHandle, b: Option<super::BoxPlace>) -> Result<(), String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
    use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, SetWindowPos, HWND_TOP, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW};
    let parent = main_wid(app).ok_or_else(|| "main window missing".to_string())?;
    let found = find_mpv_children(parent).0;
    let first = *found.first().ok_or_else(|| "Native video window is not ready".to_string())?;
    let target = HWND(first as *mut c_void);
    reset_position();
    let mut rc = RECT::default();
    let _ = unsafe { GetClientRect(HWND(parent as *mut c_void), &mut rc) };
    let (cw, ch) = (rc.right.max(1), rc.bottom.max(1));
    let shown = b.filter(|b| b.show && b.clip.css_width > 1.0 && b.clip.css_height > 1.0);
    unsafe {
        let Some(b) = shown else {
            let _ = SetWindowPos(target, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW);
            return Ok(());
        };
        let (x, y, w, h) = rules::native_pixels(&b.rect, cw, ch);
        let (cx, cy, cw2, ch2) = rules::native_pixels(&b.clip, cw, ch);
        let k = if b.rect.css_view_w > 0.0 { cw as f64 / b.rect.css_view_w } else { 1.0 };
        let r = (b.radius * k * 2.0).round() as i32;
        let (l, t) = (cx - x, cy - y);
        let rgn = CreateRoundRectRgn(l, t, l + cw2 as i32 + 1, t + ch2 as i32 + 1, r, r);
        SetWindowPos(target, Some(HWND_TOP), x, y, w as i32, h as i32, SWP_NOACTIVATE | SWP_SHOWWINDOW).map_err(|e| format!("SetWindowPos: {}", e))?;
        let _ = SetWindowRgn(target, Some(rgn), true);
    }
    Ok(())
}

/// The box's cut taken off mpv's child: whole again, as it goes back under the page.
pub fn clear_box(app: &AppHandle) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::SetWindowRgn;
    let Some(first) = main_wid(app).and_then(|p| find_mpv_children(p).0.first().copied()) else { return };
    reset_position();
    unsafe {
        let _ = SetWindowRgn(HWND(first as *mut c_void), None, true);
    }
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
    PLACED_PARENT.store(parent, Ordering::Relaxed);
    PLACED_CHILD.store(first, Ordering::Relaxed);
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

// ---------- picture in picture (pip.rs): mpv's child moved between the main window and the floating one ----------

/// A window's HWND by its label.
pub fn wid_of(app: &AppHandle, label: &str) -> Option<isize> {
    let w = app.get_webview_window(label)?;
    let h = w.hwnd().ok()?;
    Some(h.0 as isize)
}

/// mpv's child window(s) moved from `from` to `to` and made to fill it: mpv goes on decoding and drawing into the same
/// window — nothing reopened, no seek. The child keeps its see-through style and subclass, so the page over it gets
/// every click and key. → how many were moved (none: Err).
pub fn move_mpv_child(from: isize, to: isize) -> Result<usize, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::SetParent;
    let (found, _) = find_mpv_children(from);
    if found.is_empty() {
        return Err("Native video window is not ready".to_string());
    }
    for &child in &found {
        unsafe { SetParent(HWND(child as *mut c_void), Some(HWND(to as *mut c_void))) }.map_err(|e| format!("SetParent: {}", e))?;
        // (Said in the log: where the window is now — the floating window's check on a real Windows.)
        let now = unsafe { windows::Win32::UI::WindowsAndMessaging::GetParent(HWND(child as *mut c_void)) }.map(|h| h.0 as isize).unwrap_or(0);
        eprintln!("[kt::mpv] mpv window {:#x} moved {:#x} -> {:#x} (its parent now {:#x})", child, from, to, now);
        if now != to {
            return Err(format!("mpv's window stayed under {:#x}", now));
        }
    }
    // (The main window's last placement forgotten: back there, the rectangle is put again in full.)
    reset_position();
    fill_with_mpv(to);
    Ok(found.len())
}

/// mpv's child under `host`'s page, over its whole client area (the floating window, after a move or a resize).
pub fn fill_with_mpv(host: isize) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{RedrawWindow, RDW_ALLCHILDREN, RDW_INVALIDATE, RDW_UPDATENOW};
    use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, SetWindowPos, HWND_BOTTOM, SWP_NOACTIVATE, SWP_SHOWWINDOW};
    let host_hwnd = HWND(host as *mut c_void);
    let mut rc = RECT::default();
    let ok = unsafe { GetClientRect(host_hwnd, &mut rc) }.is_ok();
    let (w, h) = if ok && rc.right > 0 && rc.bottom > 0 { (rc.right, rc.bottom) } else { (1, 1) };
    for child in find_mpv_children(host).0 {
        let target = HWND(child as *mut c_void);
        unsafe {
            let _ = SetWindowPos(target, Some(HWND_BOTTOM), 0, 0, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            let _ = RedrawWindow(Some(target), None, None, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN);
        }
    }
}

/// A window's WebView2 made fully see-through (the floating window: mpv's picture under its controls).
pub fn webview_clear(app: &AppHandle, label: &str) {
    #[cfg(kt_wv2_single)]
    {
        let Some(window) = app.get_webview_window(label) else {
            return;
        };
        let res = window.with_webview(|webview| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Controller2, COREWEBVIEW2_COLOR};
            use windows::core::Interface;
            if let Ok(controller2) = webview.controller().cast::<ICoreWebView2Controller2>() {
                if let Err(e) = controller2.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 0, R: 0, G: 0, B: 0 }) {
                    eprintln!("[kt::mpv] pip background FAILED: {:?}", e);
                }
            }
        });
        if let Err(e) = res {
            eprintln!("[kt::mpv] pip with_webview FAILED: {:?}", e);
        }
    }
    #[cfg(not(kt_wv2_single))]
    {
        let _ = (app, label);
    }
}

// ---------- the separate window (imp.rs Host::Separate): mpv's own top-level window on a chosen screen ----------

/// mpv's own top-level window (class «mpv», this process's), when it is there.
fn separate_window() -> Option<isize> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, GetWindowThreadProcessId};
    struct Find {
        pid: u32,
        found: Option<isize>,
    }
    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let f = &mut *(lparam.0 as *mut Find);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid != f.pid {
            return BOOL(1);
        }
        let mut buf = [0u16; 256];
        let n = GetClassNameW(hwnd, &mut buf);
        let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        if class == "mpv" || class.starts_with("mpv ") {
            f.found = Some(hwnd.0 as isize);
            return BOOL(0);
        }
        BOOL(1)
    }
    let mut f = Find { pid: std::process::id(), found: None };
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&mut f as *mut Find as isize));
    }
    f.found
}

/// The separate window on `rect` (x, y, w, h — the screen's real pixels; None: where it is) and, with `front`, to the
/// front so its keys reach it. Set directly rather than through mpv's `geometry`, which keeps a frameless window inside
/// the work area and to the video's shape. → its HWND (none yet: Err).
pub fn place_separate(rect: Option<(i32, i32, i32, i32)>, front: bool) -> Result<isize, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, SetWindowPos, HWND_TOP, SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW};
    let h = separate_window().ok_or_else(|| "mpv's window is not there yet".to_string())?;
    let target = HWND(h as *mut c_void);
    unsafe {
        match rect {
            Some((x, y, w, hh)) if w > 0 && hh > 0 => SetWindowPos(target, Some(HWND_TOP), x, y, w, hh, SWP_FRAMECHANGED | SWP_SHOWWINDOW),
            _ => SetWindowPos(target, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW),
        }
        .map_err(|e| format!("SetWindowPos: {}", e))?;
        if front {
            let _ = SetForegroundWindow(target);
        }
    }
    Ok(h)
}
