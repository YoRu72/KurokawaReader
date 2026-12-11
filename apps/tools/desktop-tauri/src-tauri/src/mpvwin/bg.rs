// The app's background video on Windows (Settings → Appearance → a video of the reader's own): a second core of its
// own, never the player's — muted, looped, its child window of the main window put under the page on the background's
// rectangle (the page clear there: html.kt-mpv-bg), as the player's is. It is hidden while the player's own embedded
// mpv plays (the player covers the page then, and its window must be the one under it), shown again after. The player's
// window search (win.rs find_mpv_children) passes this window over: it is known by its HWND, and by its title.
// The page sends the fit and the place as mpv's own options (an allow-list), its rectangle, pause and speed; it asks
// for a frame now and then (the scrim's contrast is measured on it).
use std::sync::atomic::{AtomicIsize, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use kt_core::mpvrules::MpvGeometry;
use serde_json::Value;
use tauri::AppHandle;

use super::{load_lib, main_wid, wnd, Mpv, EVENT_END_FILE, EVENT_SHUTDOWN};

/// Its window's title (win.rs knows it by it, as by its HWND).
pub const BG_TITLE: &str = "Kurokawa Tools background";
/// What the page may set on it.
const SETTABLE: &[&str] = &["pause", "speed", "panscan", "keepaspect", "video-align-x", "video-align-y", "video-unscaled", "video-zoom", "vf", "background-color"];

struct Bg {
    mpv: Arc<Mpv>,
    geom: Option<MpvGeometry>,
}
static BG: Mutex<Option<Bg>> = Mutex::new(None);
/// Its window (0: not found yet).
static HWND: AtomicIsize = AtomicIsize::new(0);
static GEN: AtomicU64 = AtomicU64::new(0);

/// Whether a background video is open.
pub fn active() -> bool {
    BG.lock().map(|g| g.is_some()).unwrap_or(false)
}
/// Whether `hwnd` (with its title) is the background's window.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn is_bg(hwnd: isize, title: &str) -> bool {
    title == BG_TITLE || (hwnd != 0 && HWND.load(Ordering::Relaxed) == hwnd)
}

/// { path, options } — the file played as the background (the last one let go first).
pub async fn open(app: AppHandle, o: Value) -> Result<(), String> {
    let path = o.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if path.is_empty() {
        return Err("no path".into());
    }
    close(&app);
    let lib = load_lib(&app)?;
    let parent = main_wid(&app).ok_or("main window missing")?;
    let before = wnd::mpv_windows(parent);
    let ctx = unsafe { (lib.create)() };
    if ctx.is_null() {
        return Err("mpv_create failed".into());
    }
    let mpv = Mpv { lib: lib.clone(), ctx };
    for (k, v) in [
        ("config", "no"),
        ("terminal", "no"),
        ("msg-level", "all=error"),
        ("load-scripts", "no"),
        ("ytdl", "no"),
        ("osc", "no"),
        ("osd-level", "0"),
        ("input-default-bindings", "no"),
        ("input-cursor", "no"),
        ("input-vo-keyboard", "no"),
        ("media-controls", "no"),
        ("title", BG_TITLE),
        ("audio", "no"),
        ("sid", "no"),
        ("sub-auto", "no"),
        ("loop-file", "inf"),
        ("hwdec", "auto-safe"),
        ("vo", "gpu-next"),
        ("keep-open", "yes"),
        ("background", "color"),
    ] {
        let _ = mpv.set_option(k, v);
    }
    #[cfg(windows)]
    let _ = mpv.set_option("gpu-api", "d3d11");
    mpv.set_option_i64("wid", parent as i64)?;
    if let Some(m) = o.get("options").and_then(|v| v.as_object()) {
        for (k, v) in m {
            if SETTABLE.contains(&k.as_str()) {
                let _ = mpv.set_option(k, &super::value_to_arg(v));
            }
        }
    }
    let rc = unsafe { (lib.initialize)(ctx) };
    if rc < 0 {
        return Err(format!("mpv init: {}", mpv.err(rc)));
    }
    let mpv = Arc::new(mpv);
    mpv.command(&["loadfile", &path, "replace"])?;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    HWND.store(0, Ordering::Relaxed);
    if let Ok(mut g) = BG.lock() {
        *g = Some(Bg { mpv: mpv.clone(), geom: None });
    }
    super::see_through(&app);
    drain(mpv);
    // (Its window comes from mpv's video thread once the first frame is there: the one that was not there before.)
    std::thread::spawn(move || {
        for _ in 0..100 {
            if GEN.load(Ordering::SeqCst) != gen {
                return;
            }
            if let Some(h) = wnd::mpv_windows(parent).into_iter().find(|h| !before.contains(h)) {
                HWND.store(h, Ordering::Relaxed);
                place(&app);
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        eprintln!("[kt::mpvbg] its window was not found");
    });
    Ok(())
}

/// Its events read (mpv's queue never fills), an end with an error said in the log; done at its shutdown.
fn drain(mpv: Arc<Mpv>) {
    std::thread::spawn(move || loop {
        let ev = unsafe { (mpv.lib.wait_event)(mpv.ctx, 1.0) };
        if ev.is_null() {
            continue;
        }
        let (id, err) = unsafe { ((*ev).event_id, (*ev).error) };
        if id == EVENT_SHUTDOWN {
            return;
        }
        if id == EVENT_END_FILE && err < 0 {
            eprintln!("[kt::mpvbg] the file ended with an error: {}", mpv.err(err));
        }
    });
}

/// { name, value } — one of SETTABLE.
pub fn set(o: &Value) -> Result<(), String> {
    let name = o.get("name").and_then(|v| v.as_str()).unwrap_or("");
    if !SETTABLE.contains(&name) {
        return Err(format!("not settable: {}", name));
    }
    let value = o.get("value").map(super::value_to_arg).unwrap_or_default();
    let mpv = BG.lock().ok().and_then(|g| g.as_ref().map(|b| b.mpv.clone())).ok_or("no background video")?;
    mpv.set_property(name, &value)
}

/// The background's rectangle on the page (as kt_mpv_rect's).
pub fn rect(app: &AppHandle, o: &Value) -> Result<(), String> {
    let f = |k: &str| o.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let geom = MpvGeometry { css_left: f("cssLeft"), css_top: f("cssTop"), css_width: f("cssWidth"), css_height: f("cssHeight"), css_view_w: f("cssViewW"), css_view_h: f("cssViewH") };
    if let Ok(mut g) = BG.lock() {
        match g.as_mut() {
            Some(b) => b.geom = Some(geom),
            None => return Err("no background video".into()),
        }
    }
    place(app);
    Ok(())
}

/// Its window put on its rectangle under the page — hidden while the player's own embedded mpv plays.
pub fn place(app: &AppHandle) {
    let h = HWND.load(Ordering::Relaxed);
    if h == 0 {
        return;
    }
    let geom = BG.lock().ok().and_then(|g| g.as_ref().and_then(|b| b.geom));
    let show = !super::player_embedded();
    wnd::place_under(app, h, geom, show);
}

/// { format } → { url }: the frame on screen (for the scrim's measure).
pub async fn frame(o: &Value) -> Result<Value, String> {
    let mpv = BG.lock().ok().and_then(|g| g.as_ref().map(|b| b.mpv.clone())).ok_or("no background video")?;
    super::frame_from(mpv, o).await
}

/// Let go (its window goes with mpv).
pub fn close(app: &AppHandle) {
    GEN.fetch_add(1, Ordering::SeqCst);
    let b = BG.lock().ok().and_then(|mut g| g.take());
    HWND.store(0, Ordering::Relaxed);
    if let Some(b) = b {
        let _ = b.mpv.command(&["quit"]);
        drop(b);
        super::see_through(app);
    }
}
