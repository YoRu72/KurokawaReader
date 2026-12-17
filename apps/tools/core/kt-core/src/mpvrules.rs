// mpv inside the PC window (Windows, `--wid`): the rules with no window and no mpv in them, so they are tested here —
// the page's rectangle mapped onto the window's pixels, the commands and properties the page may use, the options
// mpv takes from the page at open, the user's own option lines, the event thread's throttling and error backoff, the
// network timeout by address, where libmpv-2.dll is looked for, a saved frame's name. The shell's mpvwin.rs puts them
// to work.
use std::path::{Path, PathBuf};

/// The page's video rectangle in CSS pixels, with the page's own size (`kt_mpv_rect`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MpvGeometry {
    pub css_left: f64,
    pub css_top: f64,
    pub css_width: f64,
    pub css_height: f64,
    pub css_view_w: f64,
    pub css_view_h: f64,
}

/// The same rectangle in the window's client pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NativeMpvRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The page's rectangle on a client area of `native_width` × `native_height`: scaled on each axis, an edge within 2 CSS
/// pixels of the page's edge snapped to it, clamped inside; the whole surface for anything not finite or empty.
pub fn map_css_geometry(css: &MpvGeometry, native_width: f64, native_height: f64) -> NativeMpvRect {
    let full_surface = NativeMpvRect { x: 0.0, y: 0.0, width: native_width, height: native_height };
    if !css.css_left.is_finite()
        || !css.css_top.is_finite()
        || !css.css_width.is_finite()
        || !css.css_height.is_finite()
        || !css.css_view_w.is_finite()
        || !css.css_view_h.is_finite()
        || css.css_width <= 0.0
        || css.css_height <= 0.0
        || css.css_view_w <= 0.0
        || css.css_view_h <= 0.0
    {
        return full_surface;
    }

    let scale_x = native_width / css.css_view_w;
    let scale_y = native_height / css.css_view_h;
    let mut x = css.css_left * scale_x;
    let mut y = css.css_top * scale_y;
    let mut width = css.css_width * scale_x;
    let mut height = css.css_height * scale_y;

    if css.css_left.abs() <= 2.0 {
        width += x;
        x = 0.0;
    }
    if css.css_top.abs() <= 2.0 {
        height += y;
        y = 0.0;
    }
    if css.css_left + css.css_width >= css.css_view_w - 2.0 {
        width = native_width - x;
    }
    if css.css_top + css.css_height >= css.css_view_h - 2.0 {
        height = native_height - y;
    }

    x = x.clamp(0.0, (native_width - 1.0).max(0.0));
    y = y.clamp(0.0, (native_height - 1.0).max(0.0));
    width = width.clamp(1.0, (native_width - x).max(1.0));
    height = height.clamp(1.0, (native_height - y).max(1.0));

    NativeMpvRect { x, y, width, height }
}

/// The rectangle in whole pixels (x, y, w, h), at least 1 × 1 — what SetWindowPos is given; the client area itself
/// when it has no size.
pub fn native_pixels(css: &MpvGeometry, client_w: i32, client_h: i32) -> (i32, i32, u32, u32) {
    if !(client_w > 0 && client_h > 0) {
        return (0, 0, client_w.max(1) as u32, client_h.max(1) as u32);
    }
    let n = map_css_geometry(css, client_w as f64, client_h as f64);
    (n.x.round() as i32, n.y.round() as i32, n.width.round().max(1.0) as u32, n.height.round().max(1.0) as u32)
}

/// One HTTP header as an item of mpv's `http-header-fields` list: a comma (Accept-Language has them) or a backslash
/// escaped, or mpv splits it into a second, broken header (HTTP 400).
pub fn mpv_header_field(name: &str, value: &str) -> String {
    format!("{name}: {value}").replace('\\', "\\\\").replace(',', "\\,")
}

/// The commands the page may send (`kt_mpv_command`); anything else is refused. `sub-add` is the page's own (a
/// subtitle file or `memory://` text, mpv.ts addSub); `sub-remove` takes the same one away before it is added again;
/// `audio-add` an audio file the reader picked for the video (audioExtras.ts), `audio-remove` takes it away.
pub const ALLOWED_COMMANDS: &[&str] = &["af", "vf", "seek", "stop", "frame-step", "frame-back-step", "loadfile", "ao-reload", "sub-add", "sub-remove", "audio-add", "audio-remove"];

pub fn command_allowed(head: &str) -> bool {
    ALLOWED_COMMANDS.contains(&head)
}

/// Properties the page may never set: scripts, input bindings, where screenshots are written, subtitle files.
pub fn property_blocked(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    const BLOCKED: &[&str] = &["script", "input-", "load-scripts", "ytdl-raw", "screenshot-directory", "screenshot-template", "sub-add"];
    BLOCKED.iter().any(|b| n.starts_with(b))
}

/// Every option the page may send when a file opens (src/player/mpvOptions.ts MPV_OPEN_OPTIONS — a test reads it and
/// compares), plus `vo`, which the shell sets itself after init. `start` and `paused` are per file and handled apart.
/// Anything else sent at open is dropped.
pub const OPEN_OPTIONS: &[&str] = &[
    "aid", "sid", "alang", "slang", "speed", "volume", "user-agent", "http-header-fields",
    "hwdec", "deband", "vf", "video-sync", "sub-ass-override", "blend-subtitles", "sub-ass-scale-with-window",
    "audio-channels", "volume-max",
    "cache", "cache-secs", "demuxer-readahead-secs", "demuxer-max-bytes", "demuxer-max-back-bytes", "cache-pause-initial", "cache-pause-wait",
    "sub-fonts-dir", "sub-font", "sub-ass-style-overrides", "sub-font-provider",
    "sub-use-margins", "sub-ass-force-margins", "sub-pos",
    "sub-fps",
    "sub-scale", "sub-color", "sub-border-color", "sub-border-size", "sub-back-color", "sub-border-style", "sub-shadow-offset", "sub-bold", "sub-italic", "secondary-sub-pos", "secondary-sub-scale", "sub-align-x", "sub-spacing", "sub-vsfilter-bidi-compat", "sub-codepage",
];

pub fn open_option_taken(name: &str) -> bool {
    name == "vo" || OPEN_OPTIONS.contains(&name)
}

/// How a property is observed. Node properties (track-list, chapter-list, audio-device-list) come as mpv's JSON text,
/// which the page parses (as on Android).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PropertyKind {
    Double,
    Flag,
    Int64,
    String,
}

/// The properties observed: the 21 of the desktop player this is ported from (ids 1–21), then the ones the page's
/// facade (mpv.ts) also reads.
pub const OBSERVED_PROPS: &[(&str, u64, PropertyKind)] = &[
    ("time-pos", 1, PropertyKind::Double),
    ("duration", 2, PropertyKind::Double),
    ("pause", 3, PropertyKind::Flag),
    ("eof-reached", 4, PropertyKind::Flag),
    ("track-list", 5, PropertyKind::String),
    ("volume", 6, PropertyKind::Double),
    ("mute", 7, PropertyKind::Flag),
    ("chapter-list", 8, PropertyKind::String),
    ("sub-delay", 9, PropertyKind::Double),
    ("audio-delay", 10, PropertyKind::Double),
    ("sub-text", 11, PropertyKind::String),
    ("sub-start", 12, PropertyKind::Double),
    ("af", 13, PropertyKind::String),
    ("dwidth", 14, PropertyKind::Int64),
    ("dheight", 15, PropertyKind::Int64),
    ("video-params/gamma", 16, PropertyKind::String),
    ("demuxer-cache-duration", 17, PropertyKind::Double),
    ("paused-for-cache", 18, PropertyKind::Flag),
    ("secondary-sub-text", 19, PropertyKind::String),
    ("path", 20, PropertyKind::String),
    ("audio-device-list", 21, PropertyKind::String),
    ("speed", 22, PropertyKind::Double),
    ("demuxer-cache-time", 23, PropertyKind::Double),
    ("video-params/w", 24, PropertyKind::Int64),
    ("video-params/h", 25, PropertyKind::Int64),
    ("hwdec-current", 26, PropertyKind::String),
    ("aid", 27, PropertyKind::String),
    ("sid", 28, PropertyKind::String),
    ("secondary-sid", 29, PropertyKind::String),
    ("seeking", 30, PropertyKind::Flag),
    ("core-idle", 31, PropertyKind::Flag),
];

/// The event thread's errors in a row before it gives up and tells the page the player failed.
pub const EVENT_MAX_CONSECUTIVE_ERRORS: u32 = 12;
/// How often the cache's length reaches the page (ms).
pub const CACHE_EMIT_INTERVAL_MS: u64 = 500;
/// How often the place reaches the page by default (ms); the page may change it (`kt_mpv_time_rate`).
pub const TIMEPOS_EMIT_INTERVAL_MS: u64 = 200;

/// The page's place rate kept within 100 ms – 2 s (as on Android).
pub fn time_rate_ms(ms: i64) -> u64 {
    ms.clamp(100, 2000) as u64
}

/// Errors in a row from mpv's event queue: 40 ms, doubling to 1 s, until EVENT_MAX_CONSECUTIVE_ERRORS.
#[derive(Default, Debug)]
pub struct EventErrorBackoff {
    pub consecutive: u32,
}

impl EventErrorBackoff {
    pub fn reset(&mut self) {
        self.consecutive = 0;
    }

    /// The wait before the next poll, or None: give up.
    pub fn next_delay_ms(&mut self) -> Option<u64> {
        self.consecutive = self.consecutive.saturating_add(1);
        if self.consecutive >= EVENT_MAX_CONSECUTIVE_ERRORS {
            return None;
        }
        let shift = self.consecutive.saturating_sub(1).min(5);
        Some((40_u64 << shift).min(1_000))
    }
}

pub fn record_event_poll_success(backoff: &mut EventErrorBackoff) {
    backoff.reset();
}

/// A property sent at most once per interval: a value inside the interval is held, not dropped (a paused seek or a
/// frame step sends no later one to replace it), and sent once the interval is up.
#[derive(Debug)]
pub struct Held<T> {
    pub last: Option<u64>,
    pub pending: Option<T>,
}

impl<T> Default for Held<T> {
    fn default() -> Self {
        Held { last: None, pending: None }
    }
}

impl<T> Held<T> {
    /// A new value at `now` (ms): Some to send now, None when it is held.
    pub fn offer(&mut self, now: u64, interval: u64, v: T) -> Option<T> {
        if self.last.is_some_and(|t| now.saturating_sub(t) < interval) {
            self.pending = Some(v);
            return None;
        }
        self.last = Some(now);
        self.pending = None;
        Some(v)
    }

    /// The held value, once its interval is up.
    pub fn due(&mut self, now: u64, interval: u64) -> Option<T> {
        if self.pending.is_some() && self.last.is_none_or(|t| now.saturating_sub(t) >= interval) {
            self.last = Some(now);
            return self.pending.take();
        }
        None
    }

    /// The held value at once (the file ended).
    pub fn flush(&mut self) -> Option<T> {
        self.pending.take()
    }
}

/// The user's own option lines («key=value», «key value», a bare key meaning yes, «--» allowed; blanks, «#» and «//»
/// comments skipped), in order.
pub fn parse_extra_option_lines(raw: &str) -> Vec<(String, String)> {
    let mut options = Vec::new();
    for line in raw.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with("//") {
            continue;
        }
        let (key, value) = if let Some((k, v)) = line.split_once('=') {
            (k.trim(), v.trim())
        } else if let Some((k, v)) = line.split_once(char::is_whitespace) {
            (k.trim(), v.trim())
        } else {
            (line, "yes")
        };
        let key = key.trim_start_matches("--").trim();
        if key.is_empty() {
            continue;
        }
        options.push((key.to_string(), value.to_string()));
    }
    options
}

/// Option lines that only work before mpv initializes: scripts and their options.
pub const EXTRA_INIT_ONLY_KEYS: &[&str] = &["scripts", "script-opts", "load-scripts", "load-script"];

pub fn is_init_only_key(key: &str) -> bool {
    EXTRA_INIT_ONLY_KEYS.iter().any(|k| k.eq_ignore_ascii_case(key))
}

/// The lines split into (before init, after init), each in order; `load-script` folded into `scripts`.
pub fn split_extra_option_pairs(raw: &str) -> (Vec<(String, String)>, Vec<(String, String)>) {
    let mut init_only = Vec::new();
    let mut rest = Vec::new();
    for (key, value) in parse_extra_option_lines(raw) {
        if is_init_only_key(&key) {
            let key = key.to_ascii_lowercase();
            let key = if key == "load-script" { "scripts".to_string() } else { key };
            init_only.push((key, value));
        } else {
            rest.push((key, value));
        }
    }
    (init_only, rest)
}

/// The before-init lines as single options: `scripts` joined with «;» on Windows («:» elsewhere), empty ones dropped;
/// `script-opts` with «,»; `load-scripts` the last non-empty value.
pub fn join_init_only_pairs(pairs: &[(String, String)]) -> Vec<(String, String)> {
    let mut scripts: Vec<String> = Vec::new();
    let mut script_opts: Vec<String> = Vec::new();
    let mut load_scripts: Option<String> = None;
    for (key, value) in pairs {
        match key.as_str() {
            "scripts" => {
                if !value.is_empty() {
                    scripts.push(value.clone());
                }
            }
            "script-opts" => {
                if !value.is_empty() {
                    script_opts.push(value.clone());
                }
            }
            "load-scripts" => {
                if !value.is_empty() {
                    load_scripts = Some(value.clone());
                }
            }
            _ => {}
        }
    }
    let mut out = Vec::new();
    if !scripts.is_empty() {
        let sep = if cfg!(windows) { ";" } else { ":" };
        out.push(("scripts".to_string(), scripts.join(sep)));
    }
    if !script_opts.is_empty() {
        out.push(("script-opts".to_string(), script_opts.join(",")));
    }
    if let Some(v) = load_scripts {
        out.push(("load-scripts".to_string(), v));
    }
    out
}

/// An address on this computer or the local network (the app's own stream server among them).
pub fn is_local_network_url(url: &str) -> bool {
    let rest = match url.split_once("://") {
        Some((_, r)) => r,
        None => return false,
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = match authority.rsplit_once(':') {
        Some((h, p)) if !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()) => h,
        _ => authority,
    };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    if host.eq_ignore_ascii_case("localhost") || host == "::1" {
        return true;
    }
    if host.starts_with("127.") || host.starts_with("10.") || host.starts_with("192.168.") {
        return true;
    }
    match host.strip_prefix("172.").and_then(|r| r.split_once('.')) {
        Some((second, _)) => matches!(second.parse::<u8>(), Ok(n) if (16..=31).contains(&n)),
        None => false,
    }
}

/// mpv's network-timeout: 10 minutes for a local server (a torrent's piece may take that long), else a minute.
pub fn network_timeout_for(url: &str) -> &'static str {
    if is_local_network_url(url) {
        "600"
    } else {
        "60"
    }
}

/// What kind of source, for the log (never the address itself).
pub fn source_kind(url: &str) -> &'static str {
    if is_local_network_url(url) {
        "local-http"
    } else if url.starts_with("https://") {
        "https"
    } else if url.starts_with("http://") {
        "http"
    } else if url.starts_with("file://") || !url.contains("://") {
        "local-file"
    } else {
        "other"
    }
}

/// The library's file name.
pub const DLL_NAME: &str = "libmpv-2.dll";

/// Beside a portable copy's program: the file that says it is one (the release's portable zip carries it).
pub const PORTABLE_MARKER: &str = "KurokawaTools.portable";

/// The mpv pack's folder: beside the program (`mpv`) in a portable copy or where the installer put it (`beside`), else
/// in the packs folder.
pub fn mpv_pack_dir(exe_dir: Option<&Path>, packs_dir: &Path, beside: bool) -> PathBuf {
    match exe_dir {
        Some(d) if beside => d.join("mpv"),
        _ => packs_dir.join("mpv"),
    }
}

/// Where libmpv-2.dll is looked for, in order: beside the program, then the mpv pack's folder.
pub fn dll_candidates(exe_dir: Option<&Path>, pack_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(d) = exe_dir {
        out.push(d.join(DLL_NAME));
    }
    if let Some(d) = pack_dir {
        out.push(d.join(DLL_NAME));
    }
    out
}

/// A saved frame's file name (KtMpv.java's rule): the characters a file name cannot hold made spaces, «frame.png»
/// when nothing is left, «.png» added unless it is a PNG or JPEG already. The name and whether it is a JPEG.
pub fn shot_name(name: &str) -> (String, bool) {
    let mut clean = String::new();
    let mut gap = false;
    for c in name.chars() {
        if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || (c as u32) < 0x20 {
            if !gap {
                clean.push(' ');
            }
            gap = true;
        } else {
            clean.push(c);
            gap = false;
        }
    }
    let mut clean = clean.trim().to_string();
    if clean.is_empty() {
        clean = "frame.png".into();
    }
    let low = clean.to_lowercase();
    let jpg = low.ends_with(".jpg") || low.ends_with(".jpeg");
    if !jpg && !low.ends_with(".png") {
        clean.push_str(".png");
    }
    (clean, jpg)
}

/// A free name in a folder: «a.png», then «a (1).png», «a (2).png»… (`exists` says whether a name is taken).
pub fn free_name(clean: &str, exists: impl Fn(&str) -> bool) -> String {
    if !exists(clean) {
        return clean.to_string();
    }
    let (stem, ext) = match clean.rfind('.') {
        Some(i) if i > 0 => (&clean[..i], &clean[i..]),
        _ => (clean, ""),
    };
    let mut i = 1;
    loop {
        let n = format!("{stem} ({i}){ext}");
        if !exists(&n) {
            return n;
        }
        i += 1;
    }
}

/// mpv's playback cache folder: the app's cache `mpv-cache`, or «kurokawa-playback-cache» inside the reader's own folder
/// (an absolute path only).
pub fn playback_cache_dir(default_base: &Path, custom_base: Option<&str>) -> Result<PathBuf, String> {
    match custom_base.map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => {
            let base = Path::new(custom);
            if !base.is_absolute() {
                return Err("Playback cache folder must be an absolute path".into());
            }
            Ok(base.join("kurokawa-playback-cache"))
        }
        None => Ok(default_base.join("mpv-cache")),
    }
}
/// The folder made and a file written and removed in it: a drive that is not there fails here, never sending a large
/// file back to the system drive.
pub fn prepare_playback_cache(dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Cannot create playback cache folder: {e}"))?;
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let probe = dir.join(format!(".kt-write-check-{}-{}", std::process::id(), nanos));
    let file = std::fs::OpenOptions::new().write(true).create_new(true).open(&probe).map_err(|e| format!("Cannot write to playback cache folder: {e}"))?;
    drop(file);
    std::fs::remove_file(probe).map_err(|e| format!("Cannot clean up playback cache write check: {e}"))?;
    Ok(())
}

/// A shader file's name from the shaders pack: a plain file name (letters, digits, «._-+»), .glsl or .hook, no folder.
pub fn shader_name_ok(name: &str) -> bool {
    !name.is_empty() && name.len() <= 96 && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c)) && (name.ends_with(".glsl") || name.ends_with(".hook"))
}

/// How old a file or folder in mpv's playback cache may get before it is swept away (mpv leaves a session's cache
/// behind when it is killed).
pub const MPV_CACHE_MAX_AGE: std::time::Duration = std::time::Duration::from_secs(6 * 60 * 60);

fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else { return 0 };
    entries.flatten().map(|e| match e.metadata() { Ok(m) if m.is_dir() => dir_size(&e.path()), Ok(m) => m.len(), Err(_) => 0 }).sum()
}
/// Everything in mpv's cache folder older than MPV_CACHE_MAX_AGE removed; the bytes freed.
pub fn sweep_mpv_cache_at(dir: &Path, now: std::time::SystemTime) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let mut freed = 0_u64;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        let age = meta.modified().ok().and_then(|m| now.duration_since(m).ok()).unwrap_or_default();
        if age < MPV_CACHE_MAX_AGE {
            continue;
        }
        let size = if meta.is_dir() { dir_size(&path) } else { meta.len() };
        let removed = if meta.is_dir() { std::fs::remove_dir_all(&path).is_ok() } else { std::fs::remove_file(&path).is_ok() };
        if removed {
            freed += size;
        }
    }
    freed
}

#[cfg(test)]
mod tests {
    #[test]
    fn playback_cache_folder() {
        let base = std::env::temp_dir();
        for custom in [None, Some(""), Some("   ")] {
            assert_eq!(super::playback_cache_dir(&base, custom).unwrap(), base.join("mpv-cache"));
        }
        let custom = std::env::temp_dir().join("custom-cache-root");
        assert_eq!(super::playback_cache_dir(Path::new("unused"), custom.to_str()).unwrap(), custom.join("kurokawa-playback-cache"));
        assert!(super::playback_cache_dir(Path::new("unused"), Some("relative-folder")).is_err());
        let file = std::env::temp_dir().join(format!("kt-cache-test-{}", std::process::id()));
        std::fs::write(&file, "keep").unwrap();
        let dir = super::playback_cache_dir(Path::new("unused"), file.to_str()).unwrap();
        assert!(super::prepare_playback_cache(&dir).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "keep");
        std::fs::remove_file(file).unwrap();
    }
    #[test]
    fn shader_names() {
        for n in ["FSR.glsl", "ravu-lite-r3.hook", "FSRCNNX_x2_16-0-4-1.glsl"] { assert!(super::shader_name_ok(n), "{n}"); }
        for n in ["../x.glsl", "a/b.glsl", "x.exe", ".glsl", "a\\b.hook", ""] { assert!(!super::shader_name_ok(n), "{n}"); }
    }
    #[test]
    fn mpv_cache_sweep_takes_only_old_entries() {
        use std::time::{Duration, SystemTime};
        let root = std::env::temp_dir().join(format!("kt-mpv-cache-{}-{}", std::process::id(), SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos()));
        let session = root.join("session-a");
        std::fs::create_dir_all(&session).unwrap();
        std::fs::write(session.join("chunk"), b"0123456789").unwrap();
        std::fs::write(root.join("loose.cache"), b"abcd").unwrap();
        assert_eq!(super::sweep_mpv_cache_at(&root, SystemTime::now()), 0);
        assert!(session.join("chunk").exists() && root.join("loose.cache").exists());
        let later = SystemTime::now() + super::MPV_CACHE_MAX_AGE + Duration::from_secs(1);
        assert_eq!(super::sweep_mpv_cache_at(&root, later), 14);
        assert!(!session.exists() && !root.join("loose.cache").exists() && root.exists());
        assert_eq!(super::sweep_mpv_cache_at(&root.join("missing"), later), 0);
        std::fs::remove_dir_all(root).unwrap();
    }

    use super::*;

    #[test]
    fn mpv_geometry_maps_a_zoomed_full_viewport_to_the_full_native_surface() {
        let css = MpvGeometry { css_left: 0.0, css_top: 0.0, css_width: 1221.428571, css_height: 742.857143, css_view_w: 1221.428571, css_view_h: 742.857143 };
        assert_eq!(map_css_geometry(&css, 1710.0, 1040.0), NativeMpvRect { x: 0.0, y: 0.0, width: 1710.0, height: 1040.0 });
    }

    #[test]
    fn mpv_geometry_scales_partial_rectangles_on_each_axis() {
        let css = MpvGeometry { css_left: 10.0, css_top: 20.0, css_width: 500.0, css_height: 300.0, css_view_w: 1000.0, css_view_h: 800.0 };
        assert_eq!(map_css_geometry(&css, 2000.0, 1200.0), NativeMpvRect { x: 20.0, y: 30.0, width: 1000.0, height: 450.0 });
    }

    #[test]
    fn mpv_geometry_falls_back_to_the_native_surface_for_invalid_viewports() {
        let css = MpvGeometry { css_left: 40.0, css_top: 30.0, css_width: 500.0, css_height: 300.0, css_view_w: 0.0, css_view_h: f64::NAN };
        assert_eq!(map_css_geometry(&css, 1920.0, 1080.0), NativeMpvRect { x: 0.0, y: 0.0, width: 1920.0, height: 1080.0 });
    }

    #[test]
    fn native_pixels_round_and_survive_an_empty_client_area() {
        let css = MpvGeometry { css_left: 100.0, css_top: 50.0, css_width: 400.0, css_height: 225.0, css_view_w: 1000.0, css_view_h: 700.0 };
        // (150 % scale: 1500 × 1050 client pixels.)
        assert_eq!(native_pixels(&css, 1500, 1050), (150, 75, 600, 338));
        assert_eq!(native_pixels(&css, 0, 0), (0, 0, 1, 1));
    }

    #[test]
    fn http_headers_preserve_commas_and_backslashes_in_mpv_string_lists() {
        assert_eq!(mpv_header_field("Accept-Language", "en-US,en;q=0.9"), "Accept-Language: en-US\\,en;q=0.9");
        assert_eq!(mpv_header_field("X-Path", r"one\two,three"), r"X-Path: one\\two\,three");
        assert_eq!(mpv_header_field("Accept", "*/*"), "Accept: */*");
    }

    #[test]
    fn event_error_backoff_grows_caps_and_resets() {
        let mut backoff = EventErrorBackoff::default();
        assert_eq!(backoff.next_delay_ms(), Some(40));
        assert_eq!(backoff.next_delay_ms(), Some(80));
        assert_eq!(backoff.next_delay_ms(), Some(160));
        backoff.reset();
        assert_eq!(backoff.next_delay_ms(), Some(40));
        for _ in 1..EVENT_MAX_CONSECUTIVE_ERRORS {
            let _ = backoff.next_delay_ms();
        }
        assert_eq!(backoff.next_delay_ms(), None);
    }

    #[test]
    fn successful_empty_poll_resets_consecutive_errors() {
        let mut backoff = EventErrorBackoff::default();
        assert_eq!(backoff.next_delay_ms(), Some(40));
        record_event_poll_success(&mut backoff);
        assert_eq!(backoff.next_delay_ms(), Some(40));
    }

    #[test]
    fn held_values_are_sent_late_never_dropped() {
        let mut h: Held<f64> = Held::default();
        assert_eq!(h.offer(0, 200, 1.0), Some(1.0));
        assert_eq!(h.offer(50, 200, 2.0), None);
        assert_eq!(h.offer(90, 200, 3.0), None);
        assert_eq!(h.due(150, 200), None, "not yet");
        assert_eq!(h.due(200, 200), Some(3.0), "the latest held value, once the interval is up");
        assert_eq!(h.due(500, 200), None, "sent once");
        assert_eq!(h.offer(250, 200, 4.0), None);
        assert_eq!(h.flush(), Some(4.0), "the file's end sends it at once");
        assert_eq!(h.offer(1000, 200, 5.0), Some(5.0));
    }

    #[test]
    fn time_rate_is_kept_within_bounds() {
        assert_eq!(time_rate_ms(10), 100);
        assert_eq!(time_rate_ms(200), 200);
        assert_eq!(time_rate_ms(99_999), 2000);
    }

    #[test]
    fn commands_and_properties_are_limited() {
        for c in ["seek", "frame-step", "frame-back-step", "sub-add", "sub-remove", "audio-add", "audio-remove", "af", "vf", "stop", "loadfile", "ao-reload"] {
            assert!(command_allowed(c), "{c}");
        }
        for c in ["run", "load-script", "screenshot-to-file", "quit", "subprocess", "script-message", "keypress"] {
            assert!(!command_allowed(c), "{c}");
        }
        for p in ["scripts", "Script-Opts", "input-conf", "load-scripts", "ytdl-raw-options", "screenshot-directory", "screenshot-template", "sub-add"] {
            assert!(property_blocked(p), "{p}");
        }
        for p in ["volume", "af", "sub-delay", "vo", "hwdec", "pause", "sid"] {
            assert!(!property_blocked(p), "{p}");
        }
    }

    #[test]
    fn open_options_are_the_pages() {
        // (The page's own list, src/player/mpvOptions.ts MPV_OPEN_OPTIONS: every name there taken here, nothing more.)
        let ts = include_str!("../../../src/player/mpvOptions.ts").replace("\r\n", "\n");
        let start = ts.find("export const MPV_OPEN_OPTIONS").expect("MPV_OPEN_OPTIONS in mpvOptions.ts");
        let body = &ts[start..];
        let body = &body[body.find('{').unwrap() + 1..body.find("\n};").unwrap()];
        let mut names: Vec<String> = Vec::new();
        for line in body.lines() {
            let line = line.trim();
            if line.starts_with("//") {
                continue;
            }
            for part in line.split(',') {
                if let Some((k, _)) = part.split_once(':') {
                    let k = k.trim().trim_matches('\'');
                    if !k.is_empty() {
                        names.push(k.to_string());
                    }
                }
            }
        }
        let mine: Vec<String> = OPEN_OPTIONS.iter().map(|s| s.to_string()).collect();
        assert_eq!(names, mine);
        assert!(open_option_taken("vo") && open_option_taken("video-sync") && !open_option_taken("start") && !open_option_taken("scripts"));
    }

    #[test]
    fn observed_properties_are_unique_and_cover_the_page() {
        let mut names: Vec<&str> = OBSERVED_PROPS.iter().map(|p| p.0).collect();
        let mut ids: Vec<u64> = OBSERVED_PROPS.iter().map(|p| p.1).collect();
        names.sort();
        names.dedup();
        ids.sort();
        ids.dedup();
        assert_eq!(names.len(), OBSERVED_PROPS.len());
        assert_eq!(ids.len(), OBSERVED_PROPS.len());
        // (Every property the page's facade reads — its «case '…'» in onEv — is observed.)
        let ts = include_str!("../../../src/player/mpv.ts").replace("\r\n", "\n");
        let on = &ts[ts.find("const onEv").unwrap()..ts.find("void Promise.resolve(p.addListener").unwrap()];
        let mut n = 0;
        for part in on.split("case '").skip(1) {
            let prop = &part[..part.find('\'').unwrap()];
            assert!(OBSERVED_PROPS.iter().any(|p| p.0 == prop), "{prop} is read by the page but not observed");
            n += 1;
        }
        assert!(n >= 10, "the page's properties were found ({n})");
    }

    #[test]
    fn local_addresses_get_the_long_timeout() {
        assert_eq!(network_timeout_for("http://127.0.0.1:8977/stream/a"), "600");
        assert_eq!(network_timeout_for("http://[::1]:80/x"), "600");
        assert_eq!(network_timeout_for("http://172.20.1.1/x"), "600");
        assert_eq!(network_timeout_for("http://172.40.1.1/x"), "60");
        assert_eq!(network_timeout_for("https://cdn.example.org/a.m3u8"), "60");
        assert_eq!(network_timeout_for("C:\\v\\a.mkv"), "60");
        assert_eq!(source_kind("C:\\v\\a.mkv"), "local-file");
        assert_eq!(source_kind("http://localhost:1/a"), "local-http");
        assert_eq!(source_kind("https://x.org/a"), "https");
    }

    #[test]
    fn the_dll_is_looked_for_beside_the_program_then_in_the_pack_folder() {
        let c = dll_candidates(Some(Path::new("/p")), Some(Path::new("/d/packs/mpv")));
        assert_eq!(c, vec![PathBuf::from("/p/libmpv-2.dll"), PathBuf::from("/d/packs/mpv/libmpv-2.dll")]);
        assert_eq!(dll_candidates(None, None), Vec::<PathBuf>::new());
    }

    #[test]
    fn the_mpv_pack_lives_beside_a_portable_copy_else_in_the_packs_folder() {
        let (exe, packs) = (Path::new("/p"), Path::new("/d/packs"));
        assert_eq!(mpv_pack_dir(Some(exe), packs, true), PathBuf::from("/p/mpv"));
        assert_eq!(mpv_pack_dir(Some(exe), packs, false), PathBuf::from("/d/packs/mpv"));
        assert_eq!(mpv_pack_dir(None, packs, true), PathBuf::from("/d/packs/mpv"));
    }

    #[test]
    fn shot_names_are_clean_and_free() {
        assert_eq!(shot_name("a/b:c*?.png"), ("a b c .png".to_string(), false));
        assert_eq!(shot_name(""), ("frame.png".to_string(), false));
        assert_eq!(shot_name("Show 01 12.5s"), ("Show 01 12.5s.png".to_string(), false));
        assert_eq!(shot_name("x.JPG"), ("x.JPG".to_string(), true));
        let taken = ["a.png", "a (1).png"];
        assert_eq!(free_name("a.png", |n| taken.contains(&n)), "a (2).png");
        assert_eq!(free_name("b.png", |n| taken.contains(&n)), "b.png");
    }

    #[test]
    fn parses_option_lines() {
        let p = |s: &str| parse_extra_option_lines(s);
        let kv = |k: &str, v: &str| (k.to_string(), v.to_string());
        assert_eq!(p("hwdec=auto"), vec![kv("hwdec", "auto")]);
        assert_eq!(p("hwdec auto"), vec![kv("hwdec", "auto")]);
        assert_eq!(p("keep-open"), vec![kv("keep-open", "yes")]);
        assert_eq!(p("--hwdec=auto"), vec![kv("hwdec", "auto")]);
        assert_eq!(p("\n  \n# comment\n// also comment\nhwdec=auto\n"), vec![kv("hwdec", "auto")]);
        assert_eq!(p("  hwdec  =  auto  "), vec![kv("hwdec", "auto")]);
        assert_eq!(p("--=auto\n=auto\n  =  "), Vec::new());
        assert_eq!(p("hwdec=auto\nvolume=50\nhwdec=no"), vec![kv("hwdec", "auto"), kv("volume", "50"), kv("hwdec", "no")]);
    }

    #[test]
    fn init_only_lines_are_split_and_joined() {
        let kv = |k: &str, v: &str| (k.to_string(), v.to_string());
        let (init_only, rest) = split_extra_option_pairs("scripts=C:\\s\\a.lua\nscript-opts=a=1\nvo=gpu\nload-scripts=yes\n");
        assert_eq!(init_only, vec![kv("scripts", "C:\\s\\a.lua"), kv("script-opts", "a=1"), kv("load-scripts", "yes")]);
        assert_eq!(rest, vec![kv("vo", "gpu")]);
        let (init_only, rest) = split_extra_option_pairs("Scripts=a.lua\nLOAD-SCRIPT=b.lua\nload-script=c.lua\nscale=bilinear\n");
        assert_eq!(init_only, vec![kv("scripts", "a.lua"), kv("scripts", "b.lua"), kv("scripts", "c.lua")]);
        assert_eq!(rest, vec![kv("scale", "bilinear")]);
        let (init_only, _) = split_extra_option_pairs("scripts=a.lua\nscripts=\nload-script=b.lua\n");
        let sep = if cfg!(windows) { ";" } else { ":" };
        assert_eq!(join_init_only_pairs(&init_only), vec![("scripts".to_string(), format!("a.lua{}b.lua", sep))]);
        let (init_only, _) = split_extra_option_pairs("script-opts=a=1\nscript-opts=b=2\n");
        assert_eq!(join_init_only_pairs(&init_only), vec![kv("script-opts", "a=1,b=2")]);
        let (init_only, _) = split_extra_option_pairs("load-scripts=yes\nload-scripts=\nload-scripts=no\n");
        assert_eq!(join_init_only_pairs(&init_only), vec![kv("load-scripts", "no")]);
    }
}
