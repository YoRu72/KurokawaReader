// The screens, for PC mpv's separate window (Windows): each one's name as Windows' own Settings shows it (DisplayConfig's
// friendly name, else EnumDisplayDevices' when it is not the generic «Generic PnP Monitor»), its place and size in real
// pixels, its work area, its scaling — in EnumDisplayMonitors' order, which is the order mpv's `screen` counts. A choice
// is kept by its id (the monitor's PnP id, else its GDI device name) and found again by it, then by the device name, else
// nothing (the main window's screen is used).
use serde_json::{json, Value};

/// A screen as the page lists it and the open finds it.
#[derive(Debug, Clone, PartialEq)]
pub struct Monitor {
    /// The id kept in the reader's settings: the PnP id when the driver gives one, else the GDI device name.
    pub id: String,
    /// The GDI device name (\\.\DISPLAY1).
    pub device: String,
    pub name: String,
    pub primary: bool,
    /// mpv's `screen` (EnumDisplayMonitors' order, from 0).
    pub index: i32,
    /// The HMONITOR (for HDR).
    pub hmon: isize,
    /// The whole screen and its work area (real pixels, the virtual desktop's coordinates).
    pub rect: (i32, i32, i32, i32),
    pub work: (i32, i32, i32, i32),
    /// Windows' scaling for it (1.0 = 100 %).
    pub scale: f64,
}

impl Monitor {
    pub fn to_json(&self) -> Value {
        json!({ "id": self.id, "device": self.device, "name": self.name, "primary": self.primary, "x": self.rect.0, "y": self.rect.1, "width": self.rect.2, "height": self.rect.3, "scale": self.scale })
    }
}

/// The id kept for a screen: its PnP id, else its device name.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn id_of(device_id: &str, device: &str) -> String {
    if device_id.is_empty() { device.to_string() } else { device_id.to_string() }
}

/// The screen a kept id stands for now: by id; two identical screens (one PnP id) told apart by the primary, then the
/// order; else by the device name the id may be; none when it is gone.
pub fn pick<'a>(list: &'a [Monitor], id: &str) -> Option<&'a Monitor> {
    if id.is_empty() {
        return None;
    }
    let same: Vec<&Monitor> = list.iter().filter(|m| m.id == id).collect();
    if let Some(m) = same.iter().find(|m| m.primary).or(same.first()) {
        return Some(m);
    }
    list.iter().find(|m| m.device == id)
}

/// A name that says nothing of the model (the EDID never reached the driver: a KVM, a dock, a virtual display).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn is_generic(name: &str) -> bool {
    let l = name.trim().to_ascii_lowercase();
    l.is_empty() || l == "generic pnp monitor" || l == "generic monitor" || l == "generic non-pnp monitor"
}

#[cfg(windows)]
mod imp {
    use super::{id_of, is_generic, Monitor};
    use std::ffi::c_void;
    use windows::core::{BOOL, PCWSTR};
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{EnumDisplayDevicesW, EnumDisplayMonitors, GetMonitorInfoW, MonitorFromWindow, DISPLAY_DEVICEW, DISPLAY_DEVICE_ATTACHED_TO_DESKTOP, HDC, HMONITOR, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

    fn wide(raw: &[u16]) -> String {
        String::from_utf16_lossy(&raw.iter().take_while(|&&c| c != 0).copied().collect::<Vec<u16>>())
    }

    /// The model's name and the id for a device name: DisplayConfig's name first (EnumDisplayDevices' is often the
    /// generic one), the PnP id first for the id.
    fn name_and_id(device: &str) -> (String, String) {
        let (enum_name, enum_id) = enum_device(device);
        let (dc_name, dc_path) = display_config(device);
        let name = [dc_name, enum_name].into_iter().map(|n| n.trim().to_string()).find(|n| !is_generic(n)).unwrap_or_default();
        (name, if enum_id.is_empty() { dc_path } else { enum_id })
    }

    /// EnumDisplayDevicesW on the adapter's device name: its monitors (from index 1) — name and PnP id.
    fn enum_device(device: &str) -> (String, String) {
        let dev: Vec<u16> = device.encode_utf16().chain(std::iter::once(0)).collect();
        let (mut name, mut id) = (String::new(), String::new());
        for index in 1..8u32 {
            match read_device(index, &dev) {
                Some((n, i, true)) => {
                    if id.is_empty() {
                        id = i;
                    }
                    if name.is_empty() && !is_generic(&n) {
                        name = n;
                    }
                    if !name.is_empty() && !id.is_empty() {
                        break;
                    }
                }
                Some(_) => continue,
                None => break,
            }
        }
        if let Some((n, i, _)) = read_device(0, &dev) {
            if id.is_empty() {
                id = i;
            }
            if name.is_empty() && !is_generic(&n) {
                name = n;
            }
        }
        (name, id)
    }

    fn read_device(index: u32, dev: &[u16]) -> Option<(String, String, bool)> {
        let mut dd = DISPLAY_DEVICEW { cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() };
        if !unsafe { EnumDisplayDevicesW(PCWSTR(dev.as_ptr()), index, &mut dd, 0) }.as_bool() {
            return None;
        }
        let attached = dd.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP == DISPLAY_DEVICE_ATTACHED_TO_DESKTOP;
        Some((wide(&dd.DeviceString), wide(&dd.DeviceID), attached))
    }

    /// DisplayConfig's friendly name and device path for the screen whose source is `device`.
    fn display_config(device: &str) -> (String, String) {
        use windows::Win32::Devices::Display::{
            DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, DISPLAYCONFIG_MODE_INFO,
            DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME, DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ONLY_ACTIVE_PATHS,
        };
        use windows::Win32::Foundation::WIN32_ERROR;
        let (mut paths_n, mut modes_n) = (0u32, 0u32);
        if unsafe { GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut paths_n, &mut modes_n) } != WIN32_ERROR(0) || paths_n == 0 || paths_n > 64 {
            return (String::new(), String::new());
        }
        let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = Vec::new();
        paths.resize_with(paths_n as usize, DISPLAYCONFIG_PATH_INFO::default);
        let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = Vec::new();
        modes.resize_with(modes_n.max(1) as usize, DISPLAYCONFIG_MODE_INFO::default);
        if unsafe { QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut paths_n, paths.as_mut_ptr(), &mut modes_n, modes.as_mut_ptr(), None) } != WIN32_ERROR(0) {
            return (String::new(), String::new());
        }
        for path in paths.iter().take(paths_n as usize) {
            let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
            source.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            source.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
            source.header.adapterId = path.sourceInfo.adapterId;
            source.header.id = path.sourceInfo.id;
            if unsafe { DisplayConfigGetDeviceInfo(&mut source.header) } != 0 || wide(&source.viewGdiDeviceName) != device {
                continue;
            }
            let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
            target.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
            target.header.size = std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
            target.header.adapterId = path.targetInfo.adapterId;
            target.header.id = path.targetInfo.id;
            if unsafe { DisplayConfigGetDeviceInfo(&mut target.header) } != 0 {
                continue;
            }
            return (wide(&target.monitorFriendlyDeviceName), wide(&target.monitorDevicePath));
        }
        (String::new(), String::new())
    }

    fn scale_of(hmon: HMONITOR) -> f64 {
        let (mut x, mut y) = (0u32, 0u32);
        if unsafe { GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut x, &mut y) }.is_ok() && x > 0 {
            return x as f64 / 96.0;
        }
        1.0
    }

    unsafe extern "system" fn collect(hmon: HMONITOR, _hdc: HDC, _rc: *mut RECT, lparam: LPARAM) -> BOOL {
        let out = &mut *(lparam.0 as *mut Vec<Monitor>);
        let index = out.len() as i32;
        let mut mi = MONITORINFOEXW::default();
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        // (One that cannot be read still takes its place in the order: mpv counts it.)
        let (device, r, w, primary) = if GetMonitorInfoW(hmon, &mut mi.monitorInfo).as_bool() {
            (wide(&mi.szDevice), mi.monitorInfo.rcMonitor, mi.monitorInfo.rcWork, mi.monitorInfo.dwFlags & 1 != 0)
        } else {
            (String::new(), RECT::default(), RECT::default(), false)
        };
        let (name, device_id) = if device.is_empty() { (String::new(), String::new()) } else { name_and_id(&device) };
        out.push(Monitor {
            id: id_of(&device_id, &device),
            device,
            name,
            primary,
            index,
            hmon: hmon.0 as isize,
            rect: (r.left, r.top, (r.right - r.left).max(0), (r.bottom - r.top).max(0)),
            work: (w.left, w.top, (w.right - w.left).max(0), (w.bottom - w.top).max(0)),
            scale: scale_of(hmon),
        });
        BOOL(1)
    }

    /// Every screen, in mpv's `screen` order.
    pub fn list() -> Vec<Monitor> {
        let mut out: Vec<Monitor> = Vec::new();
        let _ = unsafe { EnumDisplayMonitors(None, None, Some(collect), LPARAM(&mut out as *mut Vec<Monitor> as isize)) };
        out.retain(|m| !m.device.is_empty() || m.rect.2 > 0);
        out
    }

    /// The screen a window is on.
    pub fn of_window(hwnd: isize) -> Option<Monitor> {
        let hmon = unsafe { MonitorFromWindow(HWND(hwnd as *mut c_void), MONITOR_DEFAULTTONEAREST) };
        if hmon.is_invalid() {
            return None;
        }
        list().into_iter().find(|m| m.hmon == hmon.0 as isize)
    }
}

#[cfg(windows)]
pub use imp::{list, of_window};
/// (Linux, the internal test path: no screens to choose — the separate window is Windows's.)
#[cfg(not(windows))]
pub fn list() -> Vec<Monitor> {
    Vec::new()
}
#[cfg(not(windows))]
pub fn of_window(_hwnd: isize) -> Option<Monitor> {
    None
}

/// The screen the separate window goes on: the one kept (`id`), else the main window's, else the primary.
pub fn target(id: &str, main_hwnd: Option<isize>) -> Option<Monitor> {
    let all = list();
    if let Some(m) = pick(&all, id) {
        return Some(m.clone());
    }
    main_hwnd.and_then(of_window).or_else(|| all.iter().find(|m| m.primary).cloned()).or_else(|| all.first().cloned())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn m(id: &str, device: &str, primary: bool, index: i32) -> Monitor {
        Monitor { id: id.into(), device: device.into(), name: String::new(), primary, index, hmon: index as isize + 1, rect: (0, 0, 1920, 1080), work: (0, 0, 1920, 1040), scale: 1.0 }
    }
    #[test]
    fn ids_and_picks() {
        assert_eq!(id_of("", r"\\.\DISPLAY2"), r"\\.\DISPLAY2");
        assert_eq!(id_of(r"MONITOR\DEL42A3\{x}", r"\\.\DISPLAY2"), r"MONITOR\DEL42A3\{x}");
        let l = vec![m("A", r"\\.\DISPLAY1", false, 0), m("B", r"\\.\DISPLAY2", true, 1), m("B", r"\\.\DISPLAY3", false, 2)];
        assert_eq!(pick(&l, "A").map(|x| x.index), Some(0));
        assert_eq!(pick(&l, "B").map(|x| x.index), Some(1));
        assert_eq!(pick(&l, r"\\.\DISPLAY3").map(|x| x.index), Some(2));
        assert_eq!(pick(&l, "gone"), None);
        assert_eq!(pick(&l, ""), None);
        assert!(is_generic(" Generic PnP Monitor "));
        assert!(!is_generic("DELL U2723QE"));
    }
}
