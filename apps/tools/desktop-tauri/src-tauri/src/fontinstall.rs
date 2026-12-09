// (FONTNET-E) Fetched fonts installed for the current Windows account only — fontkeep.rs's rule and steps with the real
// parts: the per-user fonts folder (%LOCALAPPDATA%\Microsoft\Windows\Fonts), its key under HKCU (reg.exe), sha256,
// AddFontResourceW / RemoveFontResourceW and one WM_FONTCHANGE broadcast with a timeout. No administrator rights,
// nothing under HKLM or the Windows folder. The fonts this app installed are listed in <app data>/fonts-installed.txt;
// only those can be uninstalled.
//   kt:fontInstall({ files: [{ name, title, b64 }], test? })  → { state, files: [{ name, result, path, reason }] }
//   kt:fontUninstall({ paths?: [..], test? })                   → { state, files: [...] }   (no paths: all of ours)
//   kt:fontInstalled({ test? })                                 → { state, fonts: [{ value, path, sha256 }] }
// `test`: the self-test's variant — a folder under TEMP holding its own «Fonts» folder, its key as a file and its list;
// the system is not told. A `test` outside TEMP is refused.
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
#[allow(unused_imports)]
use tauri::{AppHandle, Manager};

use kurokawa_shell::shell::text_of;
use kurokawa_shell::util;

use crate::fontkeep::{self, FileReg, FontReg, Install, Outcome};

fn sha_hex(b: &[u8]) -> String {
    Sha256::digest(b).iter().map(|x| format!("{:02x}", x)).collect()
}

/// The real key, through reg.exe (HKCU only).
#[cfg(windows)]
struct WinReg;
#[cfg(windows)]
impl WinReg {
    fn run(args: &[String]) -> std::io::Result<std::process::Output> {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("reg").args(args).creation_flags(0x0800_0000).stdin(std::process::Stdio::null()).output()
    }
}
#[cfg(windows)]
impl FontReg for WinReg {
    fn get(&self, name: &str) -> Option<String> {
        let o = Self::run(&fontkeep::reg_query_args(name)).ok()?;
        if !o.status.success() {
            return None;
        }
        fontkeep::parse_reg_query(&String::from_utf8_lossy(&o.stdout), name)
    }
    fn set(&mut self, name: &str, data: &str) -> Result<(), String> {
        let o = Self::run(&fontkeep::reg_add_args(name, data)).map_err(|e| e.to_string())?;
        if o.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&o.stderr).trim().to_string()) }
    }
    fn del(&mut self, name: &str) -> Result<(), String> {
        let o = Self::run(&fontkeep::reg_delete_args(name)).map_err(|e| e.to_string())?;
        if o.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&o.stderr).trim().to_string()) }
    }
}

#[cfg(windows)]
mod win {
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    #[link(name = "gdi32")]
    extern "system" {
        fn AddFontResourceW(name: *const u16) -> i32;
        fn RemoveFontResourceW(name: *const u16) -> i32;
    }
    #[link(name = "user32")]
    extern "system" {
        fn SendMessageTimeoutW(hwnd: isize, msg: u32, wparam: usize, lparam: isize, flags: u32, timeout: u32, result: *mut usize) -> isize;
    }
    fn wide(p: &Path) -> Vec<u16> {
        p.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
    }
    pub fn added(p: &Path) {
        let w = wide(p);
        unsafe { AddFontResourceW(w.as_ptr()) };
    }
    pub fn removed(p: &Path) {
        let w = wide(p);
        unsafe { RemoveFontResourceW(w.as_ptr()) };
    }
    /// Every top window told the fonts changed (HWND_BROADCAST, WM_FONTCHANGE), a hung one waited on at most 2 s.
    pub fn broadcast() {
        const HWND_BROADCAST: isize = 0xffff;
        const WM_FONTCHANGE: u32 = 0x001D;
        const SMTO_ABORTIFHUNG: u32 = 0x0002;
        let mut r: usize = 0;
        unsafe { SendMessageTimeoutW(HWND_BROADCAST, WM_FONTCHANGE, 0, 0, SMTO_ABORTIFHUNG, 2000, &mut r) };
    }
}

/// The folder, the list and the key: the real ones (Windows only) or the self-test's under TEMP.
enum Place {
    Test { dir: PathBuf, list: PathBuf, reg: FileReg },
    #[cfg(windows)]
    Real { dir: PathBuf, list: PathBuf },
}

fn place(app: &AppHandle, o: &Value) -> Result<Place, String> {
    let test = text_of(o, "test");
    if !test.is_empty() {
        let t = PathBuf::from(&test);
        let tmp = std::env::temp_dir();
        let tmp = tmp.canonicalize().unwrap_or(tmp);
        std::fs::create_dir_all(&t).map_err(|e| e.to_string())?;
        let tc = t.canonicalize().map_err(|e| e.to_string())?;
        if !tc.starts_with(&tmp) || tc == tmp {
            return Err("test: a folder under TEMP wanted".to_string());
        }
        return Ok(Place::Test { dir: tc.join("Fonts"), list: tc.join("installed.txt"), reg: FileReg::open(tc.join("reg.txt")) });
    }
    #[cfg(windows)]
    {
        let local = std::env::var("LOCALAPPDATA").map_err(|_| "LOCALAPPDATA unknown".to_string())?;
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        return Ok(Place::Real { dir: Path::new(&local).join("Microsoft").join("Windows").join("Fonts"), list: data.join("fonts-installed.txt") });
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("windowsOnly".to_string())
    }
}

fn outcomes(v: Vec<Outcome>) -> Value {
    Value::Array(v.into_iter().map(|x| json!({ "name": x.name, "result": x.result, "path": x.path, "reason": x.reason })).collect())
}

fn none(_: &Path) {}

/// kt:fontInstall — see the head of this file.
#[tauri::command]
pub async fn kt_font_install(app: AppHandle, o: Value) -> Result<Value, String> {
    let files: Vec<(String, String, Vec<u8>)> = match o.get("files") {
        Some(Value::Array(xs)) => xs.iter().map(|x| (text_of(x, "name"), text_of(x, "title"), util::b64_decode(&text_of(x, "b64")))).collect(),
        _ => Vec::new(),
    };
    if files.iter().any(|f| f.2.len() > 40 << 20) {
        return Err("size".to_string());
    }
    let pl = place(&app, &o)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<Value, String> {
        match pl {
            Place::Test { dir, list, mut reg } => {
                let ins = Install { dir: &dir, list: &list, hash: &sha_hex, added: &none, removed: &none };
                Ok(json!({ "state": "ok", "dir": dir.to_string_lossy(), "files": outcomes(ins.install(&files, &mut reg)) }))
            }
            #[cfg(windows)]
            Place::Real { dir, list } => {
                let ins = Install { dir: &dir, list: &list, hash: &sha_hex, added: &win::added, removed: &win::removed };
                let r = ins.install(&files, &mut WinReg);
                if r.iter().any(|x| x.result == "installed") {
                    win::broadcast();
                }
                Ok(json!({ "state": "ok", "files": outcomes(r) }))
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// kt:fontUninstall — only the fonts this app installed.
#[tauri::command]
pub async fn kt_font_uninstall(app: AppHandle, o: Value) -> Result<Value, String> {
    let paths: Vec<String> = match o.get("paths") {
        Some(Value::Array(xs)) => xs.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect(),
        _ => Vec::new(),
    };
    let pl = place(&app, &o)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<Value, String> {
        match pl {
            Place::Test { dir, list, mut reg } => {
                let ins = Install { dir: &dir, list: &list, hash: &sha_hex, added: &none, removed: &none };
                Ok(json!({ "state": "ok", "files": outcomes(ins.uninstall(&paths, &mut reg)) }))
            }
            #[cfg(windows)]
            Place::Real { dir, list } => {
                let ins = Install { dir: &dir, list: &list, hash: &sha_hex, added: &win::added, removed: &win::removed };
                let r = ins.uninstall(&paths, &mut WinReg);
                if r.iter().any(|x| x.result == "removed") {
                    win::broadcast();
                }
                Ok(json!({ "state": "ok", "files": outcomes(r) }))
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// kt:fontInstalled — the fonts this app installed that are still there.
#[tauri::command]
pub async fn kt_font_installed(app: AppHandle, o: Value) -> Result<Value, String> {
    let pl = place(&app, &o)?;
    let (dir, list) = match &pl {
        Place::Test { dir, list, .. } => (dir.clone(), list.clone()),
        #[cfg(windows)]
        Place::Real { dir, list } => (dir.clone(), list.clone()),
    };
    let ins = Install { dir: &dir, list: &list, hash: &sha_hex, added: &none, removed: &none };
    Ok(json!({ "state": "ok", "fonts": ins.installed().into_iter().map(|m| json!({ "value": m.value, "path": m.path, "sha256": m.sha })).collect::<Vec<_>>() }))
}
