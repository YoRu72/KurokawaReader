// mpvwin.rs's Windows half: libmpv loaded at run time, the embedded child window, the event thread.
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use kt_core::mpvrules::{self as rules, EventErrorBackoff, Held, MpvGeometry, PropertyKind};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

/// mpv's window title (the child is found by it when its class has no name).
const TITLE: &str = "Kurokawa Tools";
/// The page's event.
const EVENT: &str = "kt:mpv";

// (The window: Windows — the shipped path, mpv's HWND child under WebView2; Linux — an internal test path only, mpv's
// X11 child of the app's window with vo=x11, nothing placed or made transparent.)
#[cfg(windows)]
#[path = "win.rs"]
mod wnd;
#[cfg(target_os = "linux")]
#[path = "x11.rs"]
mod wnd;
// (The music engine: a second, sound-only core — music.rs.)
#[path = "music.rs"]
pub mod music;
// (Picture in picture: mpv's window moved into a small floating one — pip.rs.)
#[path = "pip.rs"]
pub mod pip;
// (The screens, for the separate window — monitors.rs.)
#[path = "monitors.rs"]
pub mod monitors;
// (A frame of a file, with no window — still.rs —, and the app's background video, a core of its own — bg.rs.)
#[path = "still.rs"]
pub mod still;
#[path = "bg.rs"]
pub mod bg;
use wnd::{install_erase_guard, main_monitor, main_wid, monitor_hdr_active, place_separate, position_embedded_mpv_child, set_fullscreen_state, set_monitor_advanced_color, set_webview_transparent};

// ---------- libmpv, loaded at run time (client.h) ----------

type Handle = c_void;

#[repr(C)]
struct MpvEvent {
    event_id: c_int,
    error: c_int,
    reply_userdata: u64,
    data: *mut c_void,
}
#[repr(C)]
struct EventProperty {
    name: *const c_char,
    format: c_int,
    data: *mut c_void,
}
#[repr(C)]
struct EventLog {
    prefix: *const c_char,
    level: *const c_char,
    text: *const c_char,
    log_level: c_int,
}
#[repr(C)]
struct EventClientMessage {
    num_args: c_int,
    args: *const *const c_char,
}
#[repr(C)]
struct EventEndFile {
    reason: c_int,
    error: c_int,
}

const FORMAT_STRING: c_int = 1;
const FORMAT_OSD_STRING: c_int = 2;
const FORMAT_FLAG: c_int = 3;
const FORMAT_INT64: c_int = 4;
const FORMAT_DOUBLE: c_int = 5;

const EVENT_NONE: c_int = 0;
const EVENT_SHUTDOWN: c_int = 1;
const EVENT_LOG_MESSAGE: c_int = 2;
const EVENT_START_FILE: c_int = 6;
const EVENT_END_FILE: c_int = 7;
const EVENT_FILE_LOADED: c_int = 8;
const EVENT_CLIENT_MESSAGE: c_int = 16;
const EVENT_SEEK: c_int = 20;
const EVENT_PLAYBACK_RESTART: c_int = 21;
const EVENT_PROPERTY_CHANGE: c_int = 22;

const END_FILE_REASON_ERROR: c_int = 4;
const ERROR_LOADING_FAILED: c_int = -13;
const ERROR_NOTHING_TO_PLAY: c_int = -16;

struct Lib {
    path: PathBuf,
    create: unsafe extern "C" fn() -> *mut Handle,
    initialize: unsafe extern "C" fn(*mut Handle) -> c_int,
    terminate_destroy: unsafe extern "C" fn(*mut Handle),
    set_option: unsafe extern "C" fn(*mut Handle, *const c_char, c_int, *mut c_void) -> c_int,
    set_option_string: unsafe extern "C" fn(*mut Handle, *const c_char, *const c_char) -> c_int,
    set_property_string: unsafe extern "C" fn(*mut Handle, *const c_char, *const c_char) -> c_int,
    get_property_string: unsafe extern "C" fn(*mut Handle, *const c_char) -> *mut c_char,
    free: unsafe extern "C" fn(*mut c_void),
    command: unsafe extern "C" fn(*mut Handle, *mut *const c_char) -> c_int,
    observe_property: unsafe extern "C" fn(*mut Handle, u64, *const c_char, c_int) -> c_int,
    wait_event: unsafe extern "C" fn(*mut Handle, f64) -> *mut MpvEvent,
    request_log_messages: unsafe extern "C" fn(*mut Handle, *const c_char) -> c_int,
    error_string: unsafe extern "C" fn(c_int) -> *const c_char,
    client_api_version: unsafe extern "C" fn() -> u64,
}

/// The library once found (kept loaded for the program's life); looked for again while it is not.
static LIB: Mutex<Option<Arc<Lib>>> = Mutex::new(None);

#[cfg(windows)]
fn candidates(_app: &AppHandle) -> Vec<PathBuf> {
    let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
    rules::dll_candidates(exe.as_deref(), Some(crate::vtffmpeg::mpv_pack_dir().as_path()))
}
/// (Linux, the test path: the system's libmpv, by its soname.)
#[cfg(target_os = "linux")]
fn candidates(_app: &AppHandle) -> Vec<PathBuf> {
    vec![PathBuf::from("libmpv.so.2")]
}

fn load_lib(app: &AppHandle) -> Result<Arc<Lib>, String> {
    if let Ok(g) = LIB.lock() {
        if let Some(l) = g.as_ref() {
            return Ok(l.clone());
        }
    }
    let mut why = format!("{} not found", rules::DLL_NAME);
    let mut lib = None;
    for c in candidates(app) {
        if cfg!(windows) && !c.is_file() {
            continue;
        }
        match unsafe { open_lib(c) } {
            Ok(l) => {
                lib = Some(l);
                break;
            }
            Err(e) => why = e,
        }
    }
    let lib = lib.ok_or(why)?;
    let lib = Arc::new(lib);
    if let Ok(mut g) = LIB.lock() {
        *g = Some(lib.clone());
    }
    Ok(lib)
}

#[cfg(windows)]
unsafe fn open_lib(path: PathBuf) -> Result<Lib, String> {
    use windows::core::{HSTRING, PCSTR};
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH};
    let wide = HSTRING::from(path.as_os_str());
    // (Its own folder searched for what it needs, not the program's.)
    let module = LoadLibraryExW(&wide, None, LOAD_WITH_ALTERED_SEARCH_PATH).map_err(|e| format!("{}: {}", path.display(), e))?;
    build_lib(path, &|n: &CStr| GetProcAddress(module, PCSTR::from_raw(n.as_ptr() as *const u8)).map(|f| f as *mut c_void).unwrap_or(std::ptr::null_mut()))
}

/// (Linux, the internal test path.)
#[cfg(target_os = "linux")]
unsafe fn open_lib(path: PathBuf) -> Result<Lib, String> {
    let name = cstr(&path.to_string_lossy())?;
    let module = libc::dlopen(name.as_ptr(), libc::RTLD_NOW | libc::RTLD_LOCAL);
    if module.is_null() {
        let e = libc::dlerror();
        return Err(if e.is_null() { format!("{} not loaded", path.display()) } else { CStr::from_ptr(e).to_string_lossy().into_owned() });
    }
    build_lib(path, &|n: &CStr| libc::dlsym(module, n.as_ptr()))
}

/// The functions looked up by name (`get`: the library's address for a name, null when it has none).
unsafe fn build_lib(path: PathBuf, get: &dyn Fn(&CStr) -> *mut c_void) -> Result<Lib, String> {
    macro_rules! sym {
        ($name:literal) => {{
            let p = get(CStr::from_bytes_with_nul(concat!($name, "\0").as_bytes()).unwrap());
            if p.is_null() {
                return Err(format!("{} has no {}", rules::DLL_NAME, $name));
            }
            std::mem::transmute::<*mut c_void, _>(p)
        }};
    }
    let lib = Lib {
        path,
        create: sym!("mpv_create"),
        initialize: sym!("mpv_initialize"),
        terminate_destroy: sym!("mpv_terminate_destroy"),
        set_option: sym!("mpv_set_option"),
        set_option_string: sym!("mpv_set_option_string"),
        set_property_string: sym!("mpv_set_property_string"),
        get_property_string: sym!("mpv_get_property_string"),
        free: sym!("mpv_free"),
        command: sym!("mpv_command"),
        observe_property: sym!("mpv_observe_property"),
        wait_event: sym!("mpv_wait_event"),
        request_log_messages: sym!("mpv_request_log_messages"),
        error_string: sym!("mpv_error_string"),
        client_api_version: sym!("mpv_client_api_version"),
    };
    // (libmpv-2: the client API's major version 2.)
    let v = (lib.client_api_version)();
    if v >> 16 != 2 {
        return Err(format!("{}: client API {}.{}, 2.x needed", rules::DLL_NAME, v >> 16, v & 0xffff));
    }
    Ok(lib)
}

fn cstr(s: &str) -> Result<CString, String> {
    CString::new(s).map_err(|e| format!("cstring: {}", e))
}

/// One mpv instance; terminated when the last holder lets it go (the session, the event thread).
struct Mpv {
    lib: Arc<Lib>,
    ctx: *mut Handle,
}
// (mpv's client API is thread-safe; mpv_wait_event is called from the event thread only.)
unsafe impl Send for Mpv {}
unsafe impl Sync for Mpv {}

impl Mpv {
    fn err(&self, rc: c_int) -> String {
        let s = unsafe { CStr::from_ptr((self.lib.error_string)(rc)) }.to_string_lossy().into_owned();
        format!("{} ({})", s, rc)
    }
    fn set_option(&self, k: &str, v: &str) -> Result<(), String> {
        let (k, v) = (cstr(k)?, cstr(v)?);
        let rc = unsafe { (self.lib.set_option_string)(self.ctx, k.as_ptr(), v.as_ptr()) };
        if rc < 0 { Err(self.err(rc)) } else { Ok(()) }
    }
    fn set_option_i64(&self, k: &str, mut v: i64) -> Result<(), String> {
        let k = cstr(k)?;
        let rc = unsafe { (self.lib.set_option)(self.ctx, k.as_ptr(), FORMAT_INT64, &mut v as *mut i64 as *mut c_void) };
        if rc < 0 { Err(self.err(rc)) } else { Ok(()) }
    }
    fn set_property(&self, k: &str, v: &str) -> Result<(), String> {
        let (k, v) = (cstr(k)?, cstr(v)?);
        let rc = unsafe { (self.lib.set_property_string)(self.ctx, k.as_ptr(), v.as_ptr()) };
        if rc < 0 { Err(self.err(rc)) } else { Ok(()) }
    }
    fn get_property(&self, k: &str) -> Result<String, String> {
        let k = cstr(k)?;
        let p = unsafe { (self.lib.get_property_string)(self.ctx, k.as_ptr()) };
        if p.is_null() {
            return Err("unavailable".into());
        }
        let s = unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned();
        unsafe { (self.lib.free)(p as *mut c_void) };
        Ok(s)
    }
    fn command(&self, argv: &[&str]) -> Result<(), String> {
        let cstrings = argv.iter().map(|s| cstr(s)).collect::<Result<Vec<_>, _>>()?;
        let mut ptrs: Vec<*const c_char> = cstrings.iter().map(|c| c.as_ptr()).collect();
        ptrs.push(std::ptr::null());
        let rc = unsafe { (self.lib.command)(self.ctx, ptrs.as_mut_ptr()) };
        if rc < 0 { Err(format!("mpv_command rc={}", rc)) } else { Ok(()) }
    }
}

impl Drop for Mpv {
    fn drop(&mut self) {
        unsafe { (self.lib.terminate_destroy)(self.ctx) };
    }
}

// ---------- the session ----------

struct Session {
    mpv: Arc<Mpv>,
    is_live: bool,
    /// The monitor mpv opened on, and whether Windows showed it in HDR then: a session that turned HDR on (the reader's
    /// «Turn on the display's HDR», or an mpv.conf script such as hdr-mode.lua) has it turned off again once mpv is gone.
    hdr_monitor: isize,
    hdr_baseline_on: bool,
    /// The reader asked for the display's HDR for an HDR video (never with HDR-to-SDR: the page sends it only then).
    hdr_display: bool,
    /// (Windows) mpv in a window of its own on a chosen screen, not inside the main window: nothing placed on the page's
    /// rectangle, no floating window.
    separate: bool,
    /// (Windows) mpv in a box of the page (Capture's editor): its window OVER the page on the box's place, the page left
    /// opaque (mpv_box).
    boxed: bool,
}

/// (Windows) After mpv quit: the monitor back to SDR when this session found it in SDR and it is HDR now — the
/// script's own switch back can be cut off while mpv's window goes. DisplayConfig can block for seconds: its own thread.
fn restore_display_sdr_if_flipped(s: &Session) {
    if s.hdr_baseline_on || s.hdr_monitor == 0 {
        return;
    }
    let mon = s.hdr_monitor;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(150));
        if monitor_hdr_active(mon) {
            let ok = set_monitor_advanced_color(mon, false);
            eprintln!("[kt::mpv] display back to SDR after quit: {}", ok);
        }
    });
}
struct State {
    session: Option<Session>,
    /// Properties the page set before mpv was made (it sets the sound right after asking to open): set once it is.
    early: Vec<(String, String)>,
}
static STATE: Mutex<State> = Mutex::new(State { session: None, early: Vec::new() });
/// Opens and closes one at a time.
fn lifecycle() -> &'static tauri::async_runtime::Mutex<()> {
    static L: OnceLock<tauri::async_runtime::Mutex<()>> = OnceLock::new();
    L.get_or_init(|| tauri::async_runtime::Mutex::new(()))
}
/// This session's number: an event thread of a session already gone says nothing to the page.
static GEN: AtomicU64 = AtomicU64::new(0);
/// The latest gamma change (the HDR colour space asserted once, after the last).
static REASSERT_GEN: AtomicU64 = AtomicU64::new(0);
/// How often the place reaches the page (ms).
static TIMEPOS_MS: AtomicU64 = AtomicU64::new(rules::TIMEPOS_EMIT_INTERVAL_MS);
/// The page's last rectangle.
static LAST_GEOM: Mutex<Option<MpvGeometry>> = Mutex::new(None);
/// (The separate window) its screen's rectangle, put again once the file is loaded: mpv fits its window to the video
/// then, within the work area.
static SEPARATE_RECT: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);
/// (A box of the page) its place, the part of it shown, its corners, whether it shows: the page's last word.
#[derive(Clone, Copy, Debug)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct BoxPlace {
    pub rect: MpvGeometry,
    pub clip: MpvGeometry,
    pub radius: f64,
    pub show: bool,
}
static BOX: Mutex<Option<BoxPlace>> = Mutex::new(None);

/// Whether an mpv plays now (pip.rs: nothing to move without one).
fn session_alive() -> Result<(), String> {
    session_mpv()?;
    if session_separate() {
        return Err("mpv plays in a window of its own".into());
    }
    Ok(())
}

/// Whether mpv plays in a window of its own now (the separate window).
fn session_separate() -> bool {
    STATE.lock().ok().and_then(|g| g.session.as_ref().map(|s| s.separate)).unwrap_or(false)
}
/// Whether mpv plays in a box of the page now.
fn session_boxed() -> bool {
    STATE.lock().ok().and_then(|g| g.session.as_ref().map(|s| s.boxed)).unwrap_or(false)
}
/// Whether the player's own mpv plays under the page now (not in a box, nor in a window of its own).
pub fn player_embedded() -> bool {
    STATE.lock().ok().and_then(|g| g.session.as_ref().map(|s| !s.boxed && !s.separate)).unwrap_or(false)
}
/// WebView2's background see-through while a picture is under the page — the player's, or the background video's.
pub fn see_through(app: &AppHandle) {
    set_webview_transparent(app, player_embedded() || bg::active());
}

/// mpv's child put again on the page's last rectangle (back from the floating window).
fn place_again(app: &AppHandle) {
    let geom = LAST_GEOM.lock().ok().and_then(|g| *g);
    let _ = position_embedded_mpv_child(app, geom);
}

fn session_mpv() -> Result<(Arc<Mpv>, bool), String> {
    let g = STATE.lock().map_err(|_| "mpv state")?;
    let s = g.session.as_ref().ok_or_else(|| "mpv not started".to_string())?;
    Ok((s.mpv.clone(), s.is_live))
}

pub fn available(app: &AppHandle) -> Value {
    match load_lib(app) {
        Ok(l) => json!({ "available": true, "path": l.path.to_string_lossy() }),
        Err(e) => json!({ "available": false, "reason": e }),
    }
}

fn s_of<'a>(o: &'a Value, k: &str) -> &'a str {
    o.get(k).and_then(|v| v.as_str()).unwrap_or("")
}
fn b_of(o: &Value, k: &str) -> bool {
    o.get(k).and_then(|v| v.as_bool()).unwrap_or(false)
}

fn value_to_arg(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Bool(b) => if *b { "yes".into() } else { "no".into() },
        Value::Number(n) => n.to_string(),
        Value::Null => String::new(),
        _ => v.to_string(),
    }
}

/// What the page sent at open, read leniently.
struct OpenArgs {
    url: String,
    options: Vec<(String, String)>,
    is_live: bool,
    full_download: bool,
    high_bitrate: bool,
    headers: Vec<(String, String)>,
    extra: String,
    subtitles: Vec<String>,
    hdr_to_sdr: bool,
    rtx_hdr: bool,
    rtx_vsr: bool,
    d3d11_flip: bool,
    hdr_display: bool,
    shaders: Vec<String>,
    cache_dir: String,
    /// (Windows) mpv in a window of its own, on the screen kept by this id ('' : the main window's).
    separate: bool,
    monitor: String,
    /// (Windows) in a box of the page (the option «box»).
    boxed: bool,
}

fn open_args(o: &Value) -> OpenArgs {
    let list = |k: &str| -> Vec<String> { o.get(k).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect()).unwrap_or_default() };
    let mut options = Vec::new();
    if let Some(m) = o.get("options").and_then(|v| v.as_object()) {
        for (k, v) in m {
            options.push((k.clone(), value_to_arg(v)));
        }
    }
    let mut headers = Vec::new();
    if let Some(m) = o.get("headers").and_then(|v| v.as_object()) {
        for (k, v) in m {
            if let Some(s) = v.as_str() {
                headers.push((k.clone(), s.to_string()));
            }
        }
    }
    OpenArgs {
        url: s_of(o, "url").to_string(),
        options,
        is_live: b_of(o, "live"),
        full_download: b_of(o, "fullDownload"),
        high_bitrate: b_of(o, "highBitrate"),
        headers,
        extra: s_of(o, "extra").to_string(),
        subtitles: list("subtitles"),
        hdr_to_sdr: b_of(o, "hdrToSdr"),
        rtx_hdr: b_of(o, "rtxHdr"),
        rtx_vsr: b_of(o, "rtxVsr"),
        d3d11_flip: b_of(o, "d3d11Flip"),
        hdr_display: cfg!(windows) && b_of(o, "hdrDisplay"),
        shaders: list("shaders"),
        cache_dir: s_of(o, "cacheDir").to_string(),
        separate: cfg!(windows) && b_of(o, "separate"),
        monitor: s_of(o, "monitor").to_string(),
        boxed: cfg!(windows) && o.get("options").and_then(|m| m.get("box")).map(|v| v.as_bool() == Some(true) || v.as_str() == Some("yes")).unwrap_or(false),
    }
}

/// The options set before mpv initializes (its window is made during init, so `wid` must be there already).
/// Where mpv's video goes: inside the main window (its HWND, mpv's `wid`), or a window of its own on a screen.
enum Host {
    Embedded(isize),
    Separate { screen: Option<monitors::Monitor>, input_conf: Option<PathBuf> },
}

/// The separate window's keys (mpv's own input.conf; its built-in bindings stay off): Space, the arrows, M; Escape, Q and
/// the window's close are «back» — a message the page hears ({ event: "window", closed }), never mpv quitting by itself.
const SEPARATE_KEYS: &str = "SPACE cycle pause\nLEFT seek -5\nRIGHT seek 5\nUP add volume 5\nDOWN add volume -5\nm cycle mute\nESC script-message kt-window close\nq script-message kt-window close\nCLOSE_WIN script-message kt-window close\n";

fn apply_pre_init(mpv: &Mpv, args: &OpenArgs, host: &Host) -> Result<(), String> {
    // (Best-effort: a build without an optional property — `osc` without Lua — still starts.)
    let set = |k: &str, v: &str| {
        if let Err(e) = mpv.set_option(k, v) {
            eprintln!("[kt::mpv] pre-init skip {}={}: {}", k, v, e);
        }
    };
    // (Scripts and their options only take effect before init: taken out of the user's lines here.)
    let (init_only_pairs, _rest) = rules::split_extra_option_pairs(&args.extra);
    let joined_init_only = rules::join_init_only_pairs(&init_only_pairs);
    set("title", TITLE);
    set("audio-client-name", TITLE);
    set("terminal", "no");
    set("msg-level", "all=warn,vo=v,d3d11=v,gpu=v,win32=v");
    let is_live = args.is_live;
    set("ytdl", if is_live { "yes" } else { "no" });
    let mut user_agent = "VLC/3.0.20 LibVLC/3.0.20".to_string();
    let mut header_fields: Vec<String> = Vec::new();
    for (k, v) in &args.headers {
        if k.eq_ignore_ascii_case("user-agent") {
            user_agent = v.clone();
        } else {
            header_fields.push(rules::mpv_header_field(k, v));
        }
    }
    set("user-agent", &user_agent);
    if !header_fields.is_empty() {
        set("http-header-fields", &header_fields.join(","));
    }
    // (RTX Video HDR and Super Resolution both need native D3D11 frames for mpv's d3d11vpp filter.)
    let rtx = cfg!(windows) && args.rtx_hdr;
    let rtx_vsr = cfg!(windows) && args.rtx_vsr;
    let rtx_video = rtx || rtx_vsr;
    set("hwdec", if rtx_video { "d3d11va" } else { "auto-safe" });
    set("force-window", "immediate");
    set("input-default-bindings", "no");
    set("input-media-keys", "no");
    set("input-cursor", "no");
    // (`osc` is mpv's optional on-screen-controller script; a build without it has no such option. The page draws its
    // own controls either way.)
    set("osc", "no");
    set("osd-level", "0");
    set("cursor-autohide", "200");
    set("volume-max", "600");
    // (mpv's own auto-detection: a file that reads as UTF-8 stays UTF-8, any other is guessed — a fixed utf-8 made
    // an Arabic Windows-1256 file garbage. The page's «Encoding» choice comes after this as an open option and live,
    // as on the phone; without a «+» it still leaves a UTF-8 file as it is.)
    set("sub-codepage", "auto");
    let _ = mpv.set_option("background-color", "#000000");
    let _ = mpv.set_option("background", "color");
    let _ = mpv.set_option("media-controls", "no");

    // (Linux test path: the output named before init — with force-window=immediate mpv_initialize otherwise probes
    // its own list, and under Xvfb's software GL lands on the SDL output, whose second start in one process never
    // returns.)
    #[cfg(target_os = "linux")]
    set("vo", "x11");
    match host {
        Host::Embedded(hwnd) => mpv.set_option_i64("wid", *hwnd as i64).map_err(|e| format!("set wid={}: {}", hwnd, e))?,
        // (A window of its own, made while mpv initializes (force-window=immediate): its screen named before — mpv's
        // `screen` counts as EnumDisplayMonitors does —, no frame, and mpv's own scaling of the size off so the screen's
        // real pixels are taken as they are (at 225 % a 3840×2160 screen otherwise became a 3648×2052 window); its
        // shape not snapped back to the video's. The exact rectangle is put once the window is there: place_separate.)
        Host::Separate { screen, input_conf } => {
            set("border", "no");
            set("hidpi-window-scale", "no");
            set("keepaspect-window", "no");
            set("auto-window-resize", "no");
            if let Some(m) = screen {
                set("screen", &m.index.to_string());
                set("fs-screen", &m.index.to_string());
                set("geometry", &format!("{}x{}", m.rect.2, m.rect.3));
            }
            if let Some(p) = input_conf {
                set("input-conf", &p.to_string_lossy());
            }
            set("input-vo-keyboard", "yes");
        }
    }
    if cfg!(windows) && args.d3d11_flip && args.hdr_to_sdr {
        set("d3d11-flip", "no");
    }

    let opt = |k: &str, v: &str| {
        let _ = mpv.set_option(k, v);
    };
    if rtx {
        opt("gpu-api", "d3d11");
        opt("target-colorspace-hint", "yes");
        opt("target-peak", "10000");
    } else if args.hdr_to_sdr {
        opt("tone-mapping", "spline");
        opt("gamut-mapping-mode", "perceptual");
        opt("hdr-compute-peak", "yes");
        opt("hdr-contrast-recovery", "0.30");
        opt("hdr-peak-percentile", "99.995");
        opt("dither-depth", "auto");
        opt("target-trc", "bt.1886");
        opt("target-prim", "bt.709");
        #[cfg(windows)]
        opt("target-colorspace-hint", "yes");
        // (VSR still needs the D3D11 backend while HDR is tone-mapped to SDR.)
        #[cfg(windows)]
        if rtx_vsr {
            opt("gpu-api", "d3d11");
        }
    } else {
        #[cfg(windows)]
        {
            opt("target-colorspace-hint", "yes");
            opt("gpu-api", "d3d11");
        }
    }

    let cleaned: Vec<String> = args.shaders.iter().filter(|s| !s.is_empty()).map(|s| s.replace('\\', "/")).collect();
    if !cleaned.is_empty() {
        opt("glsl-shaders", &cleaned.join(";"));
    }

    // (Where it starts: the page's «start».)
    if let Some((_, v)) = args.options.iter().find(|(k, _)| k == "start") {
        if v.parse::<f64>().map(|s| s > 0.0).unwrap_or(false) {
            set("start", v);
        }
    }
    for (key, value) in &joined_init_only {
        set(key, value);
    }
    Ok(())
}

fn apply_extra_mpv_options(mpv: &Mpv, raw: &str) {
    for (key, value) in rules::parse_extra_option_lines(raw) {
        if rules::is_init_only_key(&key) {
            eprintln!("[kt::mpv] extra option {}={} skipped (init-only)", key, value);
            continue;
        }
        match mpv.set_property(&key, value.as_str()) {
            Ok(()) => eprintln!("[kt::mpv] extra option set {}={}", key, value),
            Err(e) => eprintln!("[kt::mpv] extra option {}={} rejected: {}", key, value, e),
        }
    }
}

pub async fn open(app: AppHandle, o: Value) -> Result<(), String> {
    let _lifecycle = lifecycle().lock().await;
    // (A video starts: the music engine's queue paused.)
    music::pause_for_video();
    let args = open_args(&o);
    if args.url.is_empty() {
        return Err("no address".into());
    }
    let lib = load_lib(&app)?;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    // (The last one quit and let go first: its event thread ends on its shutdown.)
    let prev = STATE.lock().ok().and_then(|mut g| g.session.take());
    if let Some(prev) = prev {
        // (Its window out of the floating one first: that window closes, and a window closed with mpv's in it ends mpv's.)
        let _ = pip::exit(&app, false, "the next file");
        let _ = prev.mpv.command(&["quit"]);
        restore_display_sdr_if_flipped(&prev);
        drop(prev);
    }
    // (The separate window's screen: the one the reader chose, else the main window's. HDR follows the screen the
    // picture is on — the separate window's, or the main window's.)
    let screen = if args.separate { monitors::target(&args.monitor, main_wid(&app)) } else { None };
    let hdr_monitor = match &screen {
        Some(m) => m.hmon,
        None => main_monitor(&app),
    };
    let hdr_baseline_on = monitor_hdr_active(hdr_monitor);
    let playback_cache = if args.is_live {
        None
    } else {
        // (The reader's own folder when chosen — never falling back to the system drive when it is not there —, else the
        // app's cache; a chosen one swept of what an earlier session left, as the app's is at start.)
        let base = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        let custom = !args.cache_dir.trim().is_empty();
        let dir = rules::playback_cache_dir(&base, Some(&args.cache_dir))?;
        rules::prepare_playback_cache(&dir)?;
        if custom {
            let _ = rules::sweep_mpv_cache_at(&dir, std::time::SystemTime::now());
        }
        Some(dir)
    };
    let host = if args.separate {
        let input_conf = app.path().app_data_dir().ok().and_then(|d| {
            let _ = std::fs::create_dir_all(&d);
            let p = d.join("mpv-window-input.conf");
            std::fs::write(&p, SEPARATE_KEYS).ok().map(|_| p)
        });
        eprintln!("[kt::mpv] start source_kind={} separate screen={:?}", rules::source_kind(&args.url), screen.as_ref().map(|m| (m.index, &m.device, m.rect, m.scale)));
        Host::Separate { screen: screen.clone(), input_conf }
    } else {
        let hwnd = main_wid(&app).ok_or("main window missing")?;
        eprintln!("[kt::mpv] start source_kind={} hwnd={:#x}", rules::source_kind(&args.url), hwnd);
        Host::Embedded(hwnd)
    };
    install_erase_guard(&app);

    let ctx = unsafe { (lib.create)() };
    if ctx.is_null() {
        return Err("mpv init: mpv_create failed".into());
    }
    let mpv = Mpv { lib: lib.clone(), ctx };
    apply_pre_init(&mpv, &args, &host)?;
    let rc = unsafe { (lib.initialize)(ctx) };
    if rc < 0 {
        let msg = format!("mpv init: {}", mpv.err(rc));
        eprintln!("[kt::mpv] init error: {}", msg);
        return Err(msg);
    }

    if let Some(dir) = &playback_cache {
        let path = dir.to_str().ok_or("Playback cache folder is not valid UTF-8")?;
        // (The option was renamed in mpv 0.41: both names.)
        mpv.set_property("demuxer-cache-dir", path)
            .or_else(|_| mpv.set_property("cache-dir", path))
            .map_err(|e| format!("Cannot configure playback cache folder: {e}"))?;
    }
    {
        let level = CString::new("warn").unwrap();
        unsafe { (lib.request_log_messages)(ctx, level.as_ptr()) };
    }
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&dir);
        let _ = mpv.set_property("log-file", dir.join("mpv.log").to_string_lossy().as_ref());
    }
    // (The renderer: the page's choice — the decoder settings' «newer renderer» — else gpu-next. Linux, the internal
    // test path: x11 always — the only output shown inside the app's window under Xvfb's software GL.)
    #[cfg(windows)]
    let vo = args.options.iter().find(|(k, _)| k == "vo").map(|(_, v)| v.clone()).filter(|v| !v.is_empty()).unwrap_or_else(|| "gpu-next".into());
    #[cfg(target_os = "linux")]
    let vo = "x11".to_string();
    if let Err(e) = mpv.set_property("vo", &vo) {
        eprintln!("[kt::mpv] vo set FAILED: {}", e);
    }

    let is_live = args.is_live;
    if is_live {
        let _ = mpv.set_property("cache", "yes");
        let _ = mpv.set_property("cache-secs", "30");
        let _ = mpv.set_property("cache-pause", "yes");
        let _ = mpv.set_property("cache-pause-initial", "no");
        let _ = mpv.set_property("demuxer-max-bytes", "64MiB");
        let _ = mpv.set_property("demuxer-max-back-bytes", "16MiB");
        let _ = mpv.set_property("demuxer-readahead-secs", "20");
        let _ = mpv.set_property("network-timeout", "60");
        let _ = mpv.set_property("stream-lavf-o", "reconnect=1,reconnect_delay_max=5,reconnect_on_network_error=1");
        let _ = mpv.set_property("demuxer-lavf-o", "http_seekable=0,http_persistent=0");
        let _ = mpv.set_property("stream-buffer-size", "16MiB");
    } else {
        let full_dl = args.full_download;
        let high_bitrate = args.high_bitrate;
        let _ = mpv.set_property("cache", "yes");
        let _ = mpv.set_property("cache-secs", if full_dl { "100000" } else if high_bitrate { "45" } else { "30" });
        let _ = mpv.set_property("cache-pause", "yes");
        let _ = mpv.set_property("cache-pause-initial", "no");
        let _ = mpv.set_property("cache-pause-wait", if full_dl { "10" } else if high_bitrate { "2" } else { "1" });
        let _ = mpv.set_property("demuxer-max-bytes", if full_dl { "48GiB" } else if high_bitrate { "256MiB" } else { "128MiB" });
        let _ = mpv.set_property("demuxer-max-back-bytes", if full_dl { "48GiB" } else if high_bitrate { "64MiB" } else { "32MiB" });
        let _ = mpv.set_property("demuxer-readahead-secs", if full_dl { "100000" } else if high_bitrate { "45" } else { "30" });
        let _ = mpv.set_property("cache-on-disk", "yes");
        let _ = mpv.set_property("network-timeout", rules::network_timeout_for(&args.url));
        // (No reconnect_streamed: on AES-128 HLS every segment ends in a normal EOF that ffmpeg then retries from 0,
        // gets an empty body and backs off 1/3/7 s.)
        let reconnect_opts = "reconnect=1,reconnect_on_network_error=1,reconnect_on_http_error=429,reconnect_delay_max=10,reconnect_delay_total_max=60";
        match mpv.set_property("stream-lavf-o", reconnect_opts) {
            Ok(()) => eprintln!("[kt::mpv] stream-lavf-o set {}", reconnect_opts),
            Err(e) => eprintln!("[kt::mpv] stream-lavf-o rejected: {}", e),
        }
        let _ = mpv.set_property("stream-buffer-size", if high_bitrate { "32MiB" } else { "16MiB" });
    }
    // (Subtitles beside a local file found by mpv — «all»: every one in its folder, a different name too. The page picks
    // the tracks itself — its languages —, so both slots start empty: mpv's own first pick never shows before it.)
    let _ = mpv.set_property("sub-auto", "all");
    let _ = mpv.set_property("sid", "no");
    let _ = mpv.set_property("secondary-sid", "no");
    // (Fonts as Harbor: libass reads the fonts folder the page sends — its own font set, the default family — and the
    // video's attachments first, then the system's for a font a styled subtitle names that neither has; the page's
    // «sub-font-provider» comes last and is «none» when the reader turned «Never use system fonts» on. Sizes as
    // Harbor: a plain line's base size 32 (of 720; the reader's size is sub-scale) and its bottom margin 12.)
    let _ = mpv.set_property("sub-font-provider", "auto");
    let _ = mpv.set_property("sub-font-size", "32");
    let _ = mpv.set_property("sub-margin-y", "12");
    // (A plain line sized by the picture, not the window: a tall narrow window would draw it several times too big.)
    let _ = mpv.set_property("sub-scale-with-window", "no");
    // (mpv 0.41 renamed «sub-ass-shaper» «sub-shaper»; an older libmpv takes only the old name.)
    if mpv.set_property("sub-shaper", "complex").is_err() {
        let _ = mpv.set_property("sub-ass-shaper", "complex");
    }
    let _ = mpv.set_property("embeddedfonts", "yes");

    if !args.extra.is_empty() {
        apply_extra_mpv_options(&mpv, &args.extra);
    }

    if is_live {
        for (k, v) in [
            ("scale", "bilinear"),
            ("dscale", "bilinear"),
            ("cscale", "bilinear"),
            ("dither", "no"),
            ("deband", "no"),
            ("correct-downscaling", "no"),
            ("linear-downscaling", "no"),
            ("sigmoid-upscaling", "no"),
            ("hdr-compute-peak", "no"),
            ("interpolation", "no"),
        ] {
            let _ = mpv.set_property(k, v);
        }
    }

    // (The page's options for this file — the list it may send, src/player/mpvOptions.ts — last, so they win.)
    for (k, v) in &args.options {
        if k == "vo" || !rules::open_option_taken(k) {
            continue;
        }
        if let Err(e) = mpv.set_property(k, v) {
            eprintln!("[kt::mpv] open option {}={} rejected: {}", k, v, e);
        }
    }
    let paused = args.options.iter().any(|(k, v)| k == "paused" && v == "yes");
    let _ = mpv.set_property("pause", if paused { "yes" } else { "no" });

    let mpv_arc = Arc::new(mpv);
    for (name, id, kind) in rules::OBSERVED_PROPS {
        let n = cstr(name)?;
        let f = match kind {
            PropertyKind::Double => FORMAT_DOUBLE,
            PropertyKind::Flag => FORMAT_FLAG,
            PropertyKind::Int64 => FORMAT_INT64,
            PropertyKind::String => FORMAT_STRING,
        };
        let rc = unsafe { (lib.observe_property)(ctx, *id, n.as_ptr(), f) };
        if rc < 0 {
            eprintln!("[kt::mpv] observe {} failed: {}", name, mpv_arc.err(rc));
        }
    }
    spawn_event_loop(app.clone(), mpv_arc.clone(), gen);

    // (Set by the page before mpv was there, then the session kept — before the file loads.)
    {
        let mut g = STATE.lock().map_err(|_| "mpv state")?;
        for (k, v) in g.early.drain(..) {
            let _ = mpv_arc.set_property(&k, &v);
        }
        g.session = Some(Session { mpv: mpv_arc.clone(), is_live, hdr_monitor, hdr_baseline_on, hdr_display: args.hdr_display, separate: args.separate, boxed: args.boxed });
    }
    if let Ok(mut g) = BOX.lock() {
        *g = None;
    }
    if let Ok(mut g) = SEPARATE_RECT.lock() {
        *g = if args.separate { screen.as_ref().map(|m| m.rect) } else { None };
    }
    if args.separate {
        // (Its own window: the page stays as it is — a remote —, the window put on its screen's whole rectangle.)
        place_separate_when_ready(gen, screen.map(|m| m.rect));
    } else {
        // (Under the page: the page see-through, the background video's window hidden meanwhile. In a box: over it.)
        see_through(&app);
        bg::place(&app);
        // (The child window comes from mpv's video thread soon after init: put under the page and on the page's rectangle
        // as soon as it is there.)
        place_when_ready(app.clone(), gen);
    }

    eprintln!("[kt::mpv] loadfile source_kind={}", rules::source_kind(&args.url));
    mpv_arc.command(&["loadfile", &args.url, "replace"]).map_err(|e| {
        eprintln!("[kt::mpv] loadfile FAILED: {}", e);
        format!("loadfile: {}", e)
    })?;
    // (`loadfile replace` clears tracks added before it: sidecars given with the open go after.)
    for subtitle in &args.subtitles {
        let url = subtitle.replace('\\', "/");
        if let Err(error) = mpv_arc.command(&["sub-add", &url, "auto"]) {
            eprintln!("[kt::mpv] sub-add failed: {}", error);
        }
    }
    Ok(())
}

pub async fn close(app: &AppHandle) -> Result<(), String> {
    let _lifecycle = lifecycle().lock().await;
    GEN.fetch_add(1, Ordering::SeqCst);
    let session = STATE.lock().ok().and_then(|mut g| {
        g.early.clear();
        g.session.take()
    });
    if let Some(session) = session {
        let _ = pip::exit(app, false, "mpv closed");
        let _ = session.mpv.command(&["quit"]);
        restore_display_sdr_if_flipped(&session);
        drop(session);
    }
    wnd::reset_position();
    if let Ok(mut g) = LAST_GEOM.lock() {
        *g = None;
    }
    if let Ok(mut g) = SEPARATE_RECT.lock() {
        *g = None;
    }
    if let Ok(mut g) = BOX.lock() {
        *g = None;
    }
    see_through(app);
    bg::place(app);
    Ok(())
}

pub fn command(o: &Value) -> Result<(), String> {
    let cmd: Vec<Value> = o.get("args").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let (mpv, is_live) = session_mpv()?;
    if cmd.is_empty() {
        return Err("empty command".into());
    }
    let head = cmd[0].as_str().ok_or_else(|| "first arg must be string".to_string())?;
    if !rules::command_allowed(head) {
        return Err(format!("mpv command not allowed: {}", head));
    }
    let tail: Vec<String> = cmd[1..].iter().map(value_to_arg).collect();
    if head == "loadfile" && !is_live {
        if let Some(url) = tail.first() {
            let _ = mpv.set_property("network-timeout", rules::network_timeout_for(url));
        }
    }
    let mut argv: Vec<&str> = Vec::with_capacity(tail.len() + 1);
    argv.push(head);
    for s in &tail {
        argv.push(s.as_str());
    }
    mpv.command(&argv)
}

pub fn set(o: &Value) -> Result<(), String> {
    let name = s_of(o, "name").to_string();
    if rules::property_blocked(&name) {
        return Err(format!("mpv property not allowed: {}", name));
    }
    let value = o.get("value").map(value_to_arg).unwrap_or_default();
    let mut g = STATE.lock().map_err(|_| "mpv state")?;
    match g.session.as_ref() {
        Some(s) => s.mpv.set_property(&name, &value).map_err(|e| format!("set {}: {}", name, e)),
        None => {
            g.early.retain(|(k, _)| *k != name);
            g.early.push((name, value));
            Ok(())
        }
    }
}

pub fn get(o: &Value) -> Value {
    let v = session_mpv().ok().and_then(|(m, _)| m.get_property(s_of(o, "name")).ok());
    json!({ "value": v })
}

/// The sound outputs (without «auto»): the playing mpv's list, else one from an mpv made for the question and let go.
pub async fn audio_devices(app: &AppHandle) -> Result<Value, String> {
    let text = match session_mpv() {
        Ok((m, _)) => m.get_property("audio-device-list").ok(),
        Err(_) => None,
    };
    let text = match text {
        Some(t) => t,
        None => {
            let _lifecycle = lifecycle().lock().await;
            let lib = load_lib(app)?;
            let ctx = unsafe { (lib.create)() };
            if ctx.is_null() {
                return Err("mpv init: mpv_create failed".into());
            }
            let mpv = Mpv { lib: lib.clone(), ctx };
            let _ = mpv.set_option("media-controls", "no");
            let _ = mpv.set_option("audio-client-name", TITLE);
            let rc = unsafe { (lib.initialize)(ctx) };
            if rc < 0 {
                return Err(format!("mpv init: {}", mpv.err(rc)));
            }
            mpv.get_property("audio-device-list").unwrap_or_default()
        }
    };
    let list: Vec<Value> = serde_json::from_str::<Value>(&text).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default();
    let devices: Vec<Value> = list
        .iter()
        .filter_map(|d| {
            let name = d.get("name").and_then(|v| v.as_str()).unwrap_or("");
            if name.is_empty() || name == "auto" {
                return None;
            }
            Some(json!({ "name": name, "description": d.get("description").and_then(|v| v.as_str()).unwrap_or("") }))
        })
        .collect();
    Ok(json!({ "devices": devices }))
}

pub fn time_rate(o: &Value) {
    let ms = o.get("ms").and_then(|v| v.as_i64()).unwrap_or(rules::TIMEPOS_EMIT_INTERVAL_MS as i64);
    TIMEPOS_MS.store(rules::time_rate_ms(ms), Ordering::Relaxed);
}

pub async fn shot(app: &AppHandle, o: &Value) -> Result<Value, String> {
    let (mpv, _) = session_mpv()?;
    let (clean, jpg) = rules::shot_name(s_of(o, "name"));
    // (No Pictures folder known — a Linux home without XDG folders —: the home's «Pictures».)
    let dir = app.path().picture_dir().or_else(|_| app.path().home_dir().map(|h| h.join("Pictures"))).map_err(|e| e.to_string())?.join("Kurokawa");
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot make {}: {}", dir.display(), e))?;
    let name = rules::free_name(&clean, |n| dir.join(n).exists());
    let target = dir.join(&name);
    let path = target.to_string_lossy().into_owned();
    let _ = mpv.set_property("screenshot-format", if jpg { "jpg" } else { "png" });
    let _ = mpv.set_property("screenshot-png-compression", "3");
    let _ = mpv.set_property("screenshot-sw", "yes");
    let what = if b_of(o, "subs") { "subtitles" } else { "video" };
    mpv.command(&["screenshot-to-file", path.as_str(), what]).map_err(|e| format!("screenshot-to-file: {}", e))?;
    // (mpv writes the file on its own thread: waited for, up to 3 s, off the async runtime.)
    let mime = if jpg { "image/jpeg" } else { "image/png" };
    let done = tauri::async_runtime::spawn_blocking(move || {
        let mut waited = 0u64;
        while waited < 3000 {
            if std::fs::metadata(&target).map(|m| m.len() > 0).unwrap_or(false) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(40));
            waited += 40;
        }
        false
    })
    .await
    .unwrap_or(false);
    if done {
        Ok(json!({ "name": name, "path": path, "mime": mime }))
    } else {
        Err("screenshot did not finish writing".to_string())
    }
}

/// { subs, format } → { url }: the frame on screen as a data URL, for the page to draw on (a frame saved with the
/// subtitles the page draws itself). Written to a temporary file by mpv in software, read back, removed.
pub async fn frame(o: &Value) -> Result<Value, String> {
    let (mpv, _) = session_mpv()?;
    frame_from(mpv, o).await
}
/// The same from a given core (the background video's too).
async fn frame_from(mpv: Arc<Mpv>, o: &Value) -> Result<Value, String> {
    static N: AtomicU64 = AtomicU64::new(0);
    let jpg = s_of(o, "format") == "jpg";
    let ext = if jpg { "jpg" } else { "png" };
    let temp = std::env::temp_dir().join(format!("kt-mpv-frame-{}-{}.{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed), ext));
    let path = temp.to_string_lossy().into_owned();
    let _ = mpv.set_property("screenshot-format", ext);
    let _ = mpv.set_property("screenshot-jpeg-quality", "92");
    let _ = mpv.set_property("screenshot-png-compression", "3");
    let _ = mpv.set_property("screenshot-high-bit-depth", "no");
    let _ = mpv.set_property("screenshot-sw", "yes");
    let what = if b_of(o, "subs") { "subtitles" } else { "video" };
    mpv.command(&["screenshot-to-file", path.as_str(), what]).map_err(|e| format!("screenshot-to-file: {}", e))?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let mut waited = 0u64;
        while waited < 3000 {
            if std::fs::metadata(&temp).map(|m| m.len() > 0).unwrap_or(false) {
                // (Written in one go by mpv's thread: a moment more so the last bytes are there.)
                std::thread::sleep(Duration::from_millis(40));
                let b = std::fs::read(&temp).unwrap_or_default();
                let _ = std::fs::remove_file(&temp);
                return b;
            }
            std::thread::sleep(Duration::from_millis(40));
            waited += 40;
        }
        Vec::new()
    })
    .await
    .unwrap_or_default();
    if bytes.is_empty() {
        return Err("screenshot did not finish writing".to_string());
    }
    let mime = if jpg { "image/jpeg" } else { "image/png" };
    Ok(json!({ "url": format!("data:{};base64,{}", mime, kurokawa_shell::util::b64_encode(&bytes)) }))
}

pub fn rect(app: &AppHandle, o: &Value) -> Result<(), String> {
    let f = |k: &str| o.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let geom = MpvGeometry { css_left: f("cssLeft"), css_top: f("cssTop"), css_width: f("cssWidth"), css_height: f("cssHeight"), css_view_w: f("cssViewW"), css_view_h: f("cssViewH") };
    if let Ok(mut g) = LAST_GEOM.lock() {
        *g = Some(geom);
    }
    // (In the floating window the page's rectangle is kept for the way back; a window of its own has none, a box its own.)
    if session_mpv().is_err() || pip::active() || session_separate() || session_boxed() {
        return Ok(());
    }
    position_embedded_mpv_child(app, Some(geom))
}

/// (A box of the page) { left, top, width, height, clipLeft, clipTop, clipWidth, clipHeight, radius, show, cssViewW,
/// cssViewH } — CSS pixels (mpvBox.ts): mpv's window over the page there, only its visible part, hidden when not shown.
pub fn mpv_box(app: &AppHandle, o: &Value) -> Result<(), String> {
    let f = |k: &str| o.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let (vw, vh) = (f("cssViewW"), f("cssViewH"));
    let g = |l: &str, t: &str, w: &str, h: &str| MpvGeometry { css_left: f(l), css_top: f(t), css_width: f(w), css_height: f(h), css_view_w: vw, css_view_h: vh };
    let place = BoxPlace { rect: g("left", "top", "width", "height"), clip: g("clipLeft", "clipTop", "clipWidth", "clipHeight"), radius: f("radius").max(0.0), show: b_of(o, "show") };
    if let Ok(mut b) = BOX.lock() {
        *b = Some(place);
    }
    // (The player's own picture taken to the window's corner while the app is browsed, and back under the page.)
    if let Some(corner) = o.get("corner").and_then(|v| v.as_bool()) {
        let changed = STATE.lock().ok().and_then(|mut g| g.session.as_mut().filter(|s| !s.separate).map(|s| std::mem::replace(&mut s.boxed, corner) != corner)).unwrap_or(false);
        if changed {
            see_through(app);
            if !corner {
                wnd::clear_box(app);
                return position_embedded_mpv_child(app, LAST_GEOM.lock().ok().and_then(|g| *g));
            }
        }
    }
    if !session_boxed() {
        return Ok(());
    }
    place_box(app)
}
fn place_box(app: &AppHandle) -> Result<(), String> {
    let b = BOX.lock().ok().and_then(|g| *g);
    wnd::place_box(app, b)
}

/// The window changed (moved, resized, another screen's scale, back to the front) while mpv plays: the child put again
/// on the page's last rectangle now, and the page asked for its rectangle anew (its size in CSS pixels may have changed).
/// At start: the main window's guard (erases during a move or resize, the maximised clamp and the taskbar gap).
pub fn at_start(app: &AppHandle) {
    install_erase_guard(app);
}

pub fn window_changed(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        set_fullscreen_state(w.is_fullscreen().unwrap_or(false));
    }
    bg::place(app);
    if session_mpv().is_err() || session_separate() {
        return;
    }
    if session_boxed() {
        let _ = place_box(app);
        let _ = app.emit(EVENT, json!({ "event": "geom" }));
        return;
    }
    // (In the floating window: mpv may have sized its window to the main one again — fitted to the floating one.)
    if pip::active() {
        pip::fit(app);
        return;
    }
    let geom = LAST_GEOM.lock().ok().and_then(|g| *g);
    let _ = position_embedded_mpv_child(app, geom);
    let _ = app.emit(EVENT, json!({ "event": "geom" }));
}

/// The child placed (under the page, on the page's last rectangle, or the whole client area before one came; a box's
/// hidden until its place comes), tried every 10 ms for up to 3 s while mpv's video thread makes it — soon, as mpv makes
/// it over the whole window.
fn place_when_ready(app: AppHandle, gen: u64) {
    std::thread::spawn(move || {
        for _ in 0..300 {
            if GEN.load(Ordering::SeqCst) != gen {
                return;
            }
            let placed = if session_boxed() { place_box(&app) } else { position_embedded_mpv_child(&app, LAST_GEOM.lock().ok().and_then(|g| *g)) };
            if placed.is_ok() {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    });
}

/// The separate window put on its screen's whole rectangle (real pixels) and brought to the front, tried every 50 ms
/// for up to 3 s while mpv's video thread makes it. Without a screen (none found) mpv's own placement stays.
fn place_separate_when_ready(gen: u64, rect: Option<(i32, i32, i32, i32)>) {
    std::thread::spawn(move || {
        for _ in 0..60 {
            if GEN.load(Ordering::SeqCst) != gen {
                return;
            }
            if let Ok(h) = place_separate(rect, true) {
                eprintln!("[kt::mpv] separate window {:#x} on {:?}", h, rect);
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        eprintln!("[kt::mpv] separate window not found to place");
    });
}

/// (Windows) The separate window brought to the front.
pub fn window_front() -> Result<(), String> {
    if !session_separate() {
        return Err("mpv is not in a window of its own".into());
    }
    place_separate(None, true).map(|_| ())
}

/// The screens for the separate window: [{ id, device, name, primary, x, y, width, height, scale }].
pub fn monitor_list() -> Value {
    Value::Array(monitors::list().iter().map(|m| m.to_json()).collect())
}

// ---------- the event thread ----------

fn ms_since(t0: Instant) -> u64 {
    t0.elapsed().as_millis() as u64
}

fn spawn_event_loop(app: AppHandle, mpv_keepalive: Arc<Mpv>, gen: u64) {
    std::thread::spawn(move || {
        let t0 = Instant::now();
        let emit = |p: Value| {
            if GEN.load(Ordering::SeqCst) == gen {
                let _ = app.emit(EVENT, p);
            }
        };
        let mut error_backoff = EventErrorBackoff::default();
        // (The place and the cache's length: at most once per interval, a value inside it held — a paused seek or a
        // frame step sends no later one to replace it.)
        let mut timepos: Held<Value> = Held::default();
        let mut cache: Held<Value> = Held::default();
        let mut cache_time: Held<Value> = Held::default();
        let ctx = mpv_keepalive.ctx;
        let lib = mpv_keepalive.lib.clone();
        loop {
            let every = TIMEPOS_MS.load(Ordering::Relaxed);
            let now = ms_since(t0);
            if let Some(p) = timepos.due(now, every) {
                emit(p);
            }
            if let Some(p) = cache.due(now, rules::CACHE_EMIT_INTERVAL_MS) {
                emit(p);
            }
            if let Some(p) = cache_time.due(now, rules::CACHE_EMIT_INTERVAL_MS) {
                emit(p);
            }
            let ev = unsafe { (lib.wait_event)(ctx, if timepos.pending.is_some() { 0.2 } else { 0.5 }) };
            if ev.is_null() {
                rules::record_event_poll_success(&mut error_backoff);
                continue;
            }
            let ev = unsafe { &*ev };
            if ev.event_id == EVENT_NONE {
                rules::record_event_poll_success(&mut error_backoff);
                continue;
            }
            if ev.error < 0 {
                let delay = error_backoff.next_delay_ms();
                if error_backoff.consecutive == 1 || error_backoff.consecutive.is_power_of_two() {
                    eprintln!("[kt::mpv] event error (consecutive={}): {}", error_backoff.consecutive, mpv_keepalive.err(ev.error));
                }
                if ev.error == ERROR_LOADING_FAILED || ev.error == ERROR_NOTHING_TO_PLAY {
                    emit(json!({ "event": "end", "reason": "error" }));
                    emit(json!({ "error": mpv_keepalive.err(ev.error) }));
                }
                match delay {
                    Some(ms) => {
                        std::thread::sleep(Duration::from_millis(ms));
                        continue;
                    }
                    None => {
                        emit(json!({ "error": "persistent-event-errors" }));
                        break;
                    }
                }
            }
            rules::record_event_poll_success(&mut error_backoff);
            match ev.event_id {
                EVENT_SHUTDOWN => break,
                EVENT_PROPERTY_CHANGE => {
                    let p = unsafe { &*(ev.data as *const EventProperty) };
                    let name = unsafe { CStr::from_ptr(p.name) }.to_string_lossy().into_owned();
                    let value = unsafe { property_value(p) };
                    let payload = json!({ "prop": name, "value": value });
                    let now = ms_since(t0);
                    // (Windows HDR: after the picture's gamma changes, 250 ms later, when the source is PQ / HLG — the
                    // display switched to HDR first when the reader asked for it (DisplayConfig, up to 3 s to land; back
                    // to SDR once mpv is gone, restore_display_sdr_if_flipped) —, then the colour space asserted again,
                    // target-peak to 10000 and back, when the monitor shows HDR; a newer change makes the older one moot.)
                    if name == "video-params/gamma" {
                        let g = REASSERT_GEN.fetch_add(1, Ordering::Relaxed) + 1;
                        let m2 = mpv_keepalive.clone();
                        let (mon, want_hdr) = STATE.lock().ok().and_then(|s| s.session.as_ref().map(|x| (x.hdr_monitor, x.hdr_display))).unwrap_or((0, false));
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(250));
                            if REASSERT_GEN.load(Ordering::Relaxed) != g {
                                return;
                            }
                            let gamma = m2.get_property("video-params/gamma").unwrap_or_default();
                            if (gamma == "pq" || gamma == "hlg") && want_hdr && mon != 0 && !monitor_hdr_active(mon) {
                                let ok = set_monitor_advanced_color(mon, true);
                                eprintln!("[kt::mpv] display to HDR for an HDR video: {}", ok);
                                for _ in 0..30 {
                                    if !ok || monitor_hdr_active(mon) || REASSERT_GEN.load(Ordering::Relaxed) != g {
                                        break;
                                    }
                                    std::thread::sleep(std::time::Duration::from_millis(100));
                                }
                            }
                            if (gamma == "pq" || gamma == "hlg") && monitor_hdr_active(mon) {
                                let _ = m2.set_property("target-peak", "10000");
                                std::thread::sleep(std::time::Duration::from_millis(60));
                                let _ = m2.set_property("target-peak", "auto");
                            }
                        });
                    }
                    let sent = match name.as_str() {
                        "time-pos" => timepos.offer(now, TIMEPOS_MS.load(Ordering::Relaxed), payload),
                        "demuxer-cache-duration" => cache.offer(now, rules::CACHE_EMIT_INTERVAL_MS, payload),
                        "demuxer-cache-time" => cache_time.offer(now, rules::CACHE_EMIT_INTERVAL_MS, payload),
                        _ => Some(payload),
                    };
                    if let Some(p) = sent {
                        emit(p);
                    }
                }
                EVENT_END_FILE => {
                    for h in [&mut cache, &mut cache_time, &mut timepos] {
                        if let Some(p) = h.flush() {
                            emit(p);
                        }
                    }
                    let ef = unsafe { &*(ev.data as *const EventEndFile) };
                    let reason = match ef.reason {
                        0 => "eof",
                        2 => "stop",
                        3 => "quit",
                        4 => "error",
                        5 => "redirect",
                        _ => "unknown",
                    };
                    eprintln!("[kt::mpv] end-file reason={}", reason);
                    emit(json!({ "event": "end", "reason": reason }));
                    if ef.reason == END_FILE_REASON_ERROR {
                        emit(json!({ "error": mpv_keepalive.err(ef.error) }));
                    }
                }
                EVENT_FILE_LOADED => {
                    emit(json!({ "event": "loaded" }));
                    // (The separate window: on its screen's whole rectangle again, after mpv fitted it to the video.)
                    if let Some(r) = SEPARATE_RECT.lock().ok().and_then(|g| *g) {
                        let g0 = gen;
                        std::thread::spawn(move || {
                            for ms in [0u64, 200, 800] {
                                std::thread::sleep(Duration::from_millis(ms));
                                if GEN.load(Ordering::SeqCst) != g0 {
                                    return;
                                }
                                let _ = place_separate(Some(r), false);
                            }
                        });
                    }
                }
                // (The separate window's Escape, Q or close — its input.conf: SEPARATE_KEYS.)
                EVENT_CLIENT_MESSAGE => {
                    let m = unsafe { &*(ev.data as *const EventClientMessage) };
                    let args: Vec<String> = (0..m.num_args.max(0) as usize)
                        .map(|i| unsafe { *m.args.add(i) })
                        .map(|p| if p.is_null() { String::new() } else { unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned() })
                        .collect();
                    if args.first().map(|a| a == "kt-window").unwrap_or(false) && args.get(1).map(|a| a == "close").unwrap_or(false) {
                        emit(json!({ "event": "window", "closed": true }));
                    }
                }
                EVENT_PLAYBACK_RESTART => emit(json!({ "event": "restart" })),
                EVENT_SEEK => emit(json!({ "event": "seek" })),
                EVENT_START_FILE => emit(json!({ "event": "start" })),
                EVENT_LOG_MESSAGE => {
                    let l = unsafe { &*(ev.data as *const EventLog) };
                    let s = |p: *const c_char| if p.is_null() { String::new() } else { unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned() };
                    emit(json!({ "log": format!("{}: {}", s(l.prefix), s(l.text).trim()), "level": s(l.level) }));
                }
                _ => {}
            }
        }
        drop(mpv_keepalive);
    });
}

unsafe fn property_value(p: &EventProperty) -> Value {
    if p.data.is_null() {
        return Value::Null;
    }
    match p.format {
        FORMAT_STRING | FORMAT_OSD_STRING => {
            let s = *(p.data as *const *const c_char);
            if s.is_null() { Value::Null } else { Value::String(CStr::from_ptr(s).to_string_lossy().into_owned()) }
        }
        FORMAT_FLAG => Value::Bool(*(p.data as *const c_int) != 0),
        FORMAT_INT64 => json!(*(p.data as *const i64)),
        FORMAT_DOUBLE => {
            let d = *(p.data as *const f64);
            if d.is_finite() { json!(d) } else { Value::Null }
        }
        _ => Value::Null,
    }
}

