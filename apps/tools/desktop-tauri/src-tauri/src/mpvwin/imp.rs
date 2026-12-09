// mpvwin.rs's Windows half: libmpv loaded at run time, the embedded child window, the event thread.
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use kt_core::mpvrules::{self as rules, EventErrorBackoff, Held, MpvGeometry, PropertyKind};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

/// mpv's window title (the child is found by it when its class has no name).
const TITLE: &str = "Kurokawa Tools";
/// The page's event.
const EVENT: &str = "kt:mpv";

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

fn candidates(app: &AppHandle) -> Vec<PathBuf> {
    let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let data = app.path().app_data_dir().ok();
    rules::dll_candidates(exe.as_deref(), data.as_deref())
}

fn load_lib(app: &AppHandle) -> Result<Arc<Lib>, String> {
    if let Ok(g) = LIB.lock() {
        if let Some(l) = g.as_ref() {
            return Ok(l.clone());
        }
    }
    let found = candidates(app).into_iter().find(|p| p.is_file()).ok_or_else(|| format!("{} not found", rules::DLL_NAME))?;
    let lib = unsafe { open_lib(found)? };
    let lib = Arc::new(lib);
    if let Ok(mut g) = LIB.lock() {
        *g = Some(lib.clone());
    }
    Ok(lib)
}

unsafe fn open_lib(path: PathBuf) -> Result<Lib, String> {
    use windows::core::{HSTRING, PCSTR};
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH};
    let wide = HSTRING::from(path.as_os_str());
    // (Its own folder searched for what it needs, not the program's.)
    let module = LoadLibraryExW(&wide, None, LOAD_WITH_ALTERED_SEARCH_PATH).map_err(|e| format!("{}: {}", path.display(), e))?;
    macro_rules! sym {
        ($name:literal) => {{
            let f = GetProcAddress(module, PCSTR::from_raw(concat!($name, "\0").as_ptr())).ok_or_else(|| format!("{} has no {}", rules::DLL_NAME, $name))?;
            std::mem::transmute::<unsafe extern "system" fn() -> isize, _>(f)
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
/// How often the place reaches the page (ms).
static TIMEPOS_MS: AtomicU64 = AtomicU64::new(rules::TIMEPOS_EMIT_INTERVAL_MS);
/// The page's last rectangle.
static LAST_GEOM: Mutex<Option<MpvGeometry>> = Mutex::new(None);

fn session_mpv() -> Result<(Arc<Mpv>, bool), String> {
    let g = STATE.lock().map_err(|_| "mpv state")?;
    let s = g.session.as_ref().ok_or_else(|| "mpv not started".to_string())?;
    Ok((s.mpv.clone(), s.is_live))
}

fn main_hwnd(app: &AppHandle) -> Option<isize> {
    let w = app.get_webview_window("main")?;
    let h = w.hwnd().ok()?;
    Some(h.0 as isize)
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
    shaders: Vec<String>,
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
        shaders: list("shaders"),
    }
}

/// The options set before mpv initializes (its window is made during init, so `wid` must be there already).
fn apply_pre_init(mpv: &Mpv, args: &OpenArgs, hwnd: isize) -> Result<(), String> {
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
    let rtx = args.rtx_hdr;
    let rtx_vsr = args.rtx_vsr;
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
    set("sub-codepage", "utf-8");
    let _ = mpv.set_option("background-color", "#000000");
    let _ = mpv.set_option("background", "color");
    let _ = mpv.set_option("media-controls", "no");

    mpv.set_option_i64("wid", hwnd as i64).map_err(|e| format!("set wid={}: {}", hwnd, e))?;
    if args.d3d11_flip && args.hdr_to_sdr {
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
        opt("target-colorspace-hint", "yes");
        // (VSR still needs the D3D11 backend while HDR is tone-mapped to SDR.)
        if rtx_vsr {
            opt("gpu-api", "d3d11");
        }
    } else {
        opt("target-colorspace-hint", "yes");
        opt("gpu-api", "d3d11");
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
    let args = open_args(&o);
    if args.url.is_empty() {
        return Err("no address".into());
    }
    let lib = load_lib(&app)?;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    // (The last one quit and let go first: its event thread ends on its shutdown.)
    let prev = STATE.lock().ok().and_then(|mut g| g.session.take());
    if let Some(prev) = prev {
        let _ = prev.mpv.command(&["quit"]);
        drop(prev);
    }
    let playback_cache = if args.is_live {
        None
    } else {
        let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("mpv-cache");
        std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create playback cache folder: {e}"))?;
        Some(dir)
    };
    let hwnd = main_hwnd(&app).ok_or("main window missing")?;
    eprintln!("[kt::mpv] start source_kind={} hwnd={:#x}", rules::source_kind(&args.url), hwnd);
    install_erase_guard(&app);

    let ctx = unsafe { (lib.create)() };
    if ctx.is_null() {
        return Err("mpv init: mpv_create failed".into());
    }
    let mpv = Mpv { lib: lib.clone(), ctx };
    apply_pre_init(&mpv, &args, hwnd)?;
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
    // (The renderer: the page's choice — the decoder settings' «newer renderer» — else gpu-next.)
    let vo = args.options.iter().find(|(k, _)| k == "vo").map(|(_, v)| v.clone()).filter(|v| !v.is_empty()).unwrap_or_else(|| "gpu-next".into());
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
    // (Subtitles beside a local file found by mpv. The page picks the tracks itself — its languages, «sid» — and mpv
    // draws the subtitles it selects, as on the phone; so neither slot is emptied nor mpv's subtitles hidden here.)
    let _ = mpv.set_property("sub-auto", "all");
    let _ = mpv.set_property("sub-font-provider", "auto");
    let _ = mpv.set_property("sub-font", "sans-serif");
    let _ = mpv.set_property("sub-ass-shaper", "complex");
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
        g.session = Some(Session { mpv: mpv_arc.clone(), is_live });
    }
    set_webview_transparent(&app, true);
    // (The child window comes from mpv's video thread soon after init: put under the page and on the page's rectangle
    // as soon as it is there.)
    place_when_ready(app.clone(), gen);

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
        let _ = session.mpv.command(&["quit"]);
        drop(session);
    }
    if let Ok(mut guard) = POS_LAST_RECT.lock() {
        *guard = None;
    }
    POS_LAST_COUNT.store(usize::MAX, Ordering::Relaxed);
    if let Ok(mut g) = LAST_GEOM.lock() {
        *g = None;
    }
    set_webview_transparent(app, false);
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

pub fn time_rate(o: &Value) {
    let ms = o.get("ms").and_then(|v| v.as_i64()).unwrap_or(rules::TIMEPOS_EMIT_INTERVAL_MS as i64);
    TIMEPOS_MS.store(rules::time_rate_ms(ms), Ordering::Relaxed);
}

pub async fn shot(app: &AppHandle, o: &Value) -> Result<Value, String> {
    let (mpv, _) = session_mpv()?;
    let (clean, jpg) = rules::shot_name(s_of(o, "name"));
    let dir = app.path().picture_dir().map_err(|e| e.to_string())?.join("Kurokawa");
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

pub fn rect(app: &AppHandle, o: &Value) -> Result<(), String> {
    let f = |k: &str| o.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let geom = MpvGeometry { css_left: f("cssLeft"), css_top: f("cssTop"), css_width: f("cssWidth"), css_height: f("cssHeight"), css_view_w: f("cssViewW"), css_view_h: f("cssViewH") };
    if let Ok(mut g) = LAST_GEOM.lock() {
        *g = Some(geom);
    }
    if session_mpv().is_err() {
        return Ok(());
    }
    position_embedded_mpv_child(app, Some(geom))
}

/// The child placed (under the page, on the page's last rectangle, or the whole client area before one came), tried
/// every 50 ms for up to 3 s while mpv's video thread makes it.
fn place_when_ready(app: AppHandle, gen: u64) {
    std::thread::spawn(move || {
        for _ in 0..60 {
            if GEN.load(Ordering::SeqCst) != gen {
                return;
            }
            let geom = LAST_GEOM.lock().ok().and_then(|g| *g);
            if position_embedded_mpv_child(&app, geom).is_ok() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    });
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
                EVENT_FILE_LOADED => emit(json!({ "event": "loaded" })),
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

// ---------- the window ----------

/// WebView2's default background: fully transparent while mpv plays (the picture is under it), the window's own put
/// back after. (Needs wry's webview2-com and windows, one copy each — kt_wv2_single.)
fn set_webview_transparent(app: &AppHandle, on: bool) {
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
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

/// Once: the erase guard on the main window — on its own thread, the only one that may subclass it.
fn install_erase_guard(app: &AppHandle) {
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
fn position_embedded_mpv_child(app: &AppHandle, css: Option<MpvGeometry>) -> Result<(), String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{RedrawWindow, RDW_ALLCHILDREN, RDW_INVALIDATE, RDW_UPDATENOW};
    use windows::Win32::UI::Shell::SetWindowSubclass;
    use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, HWND_BOTTOM, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_EX_TRANSPARENT};

    let parent = main_hwnd(app).ok_or_else(|| "main window missing".to_string())?;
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
