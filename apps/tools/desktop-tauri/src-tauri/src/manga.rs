// The Manga section on a computer: its engine (mangarun.rs — a program of its own, in the «manga» pack) started and ended
// from the page, and the window in which a site's own page is shown when the site wants to see its reader, or when the
// reader wants to sign in there. The app shows that page and does nothing to it: no script is put into it, nothing on it
// is clicked, solved, hidden or timed. What is looked at from outside is whether the site let the reader through (the
// page's own answer, as the browser reports it) and the cookies the site gave them, which go to the engine: a pass is
// good for the same browser name only, so the window goes by the name the refused request had.
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::webview::Cookie;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::mangarun::{self, Running};
use crate::vtools::{blocking, dirs};

/// The pack's folder is this name in the packs' folder.
pub const PACK: &str = "manga";
const PREFIX: &str = "kt-manga-";

pub fn pack_dir() -> PathBuf {
    dirs().packs.join(PACK)
}
pub fn installed() -> Option<String> {
    if !mangarun::java(&pack_dir()).is_file() {
        return None;
    }
    std::fs::read_to_string(pack_dir().join(kt_core::videotools::PACK_MARKER)).ok().map(|t| t.trim().to_string())
}

/* ---------- the program ---------- */

static ENGINE: Mutex<Option<Arc<Running>>> = Mutex::new(None);

fn running() -> Option<Arc<Running>> {
    ENGINE.lock().ok()?.as_ref().filter(|r| r.alive()).cloned()
}

/// kt:mangaStart({ ua, version, code, adult }) → { port, key }; the running one's when there is one. «noPack»: its pack is
/// not here.
#[tauri::command]
pub async fn kt_manga_start(o: Value) -> Result<Value, String> {
    let said = |k: &str| o.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let (ua, version) = (said("ua"), said("version"));
    let (code, adult) = (o.get("code").and_then(|v| v.as_u64()).unwrap_or(0), o.get("adult").and_then(|v| v.as_bool()));
    blocking(move || {
        // (Held while it starts: two questions at once start one.)
        let mut g = ENGINE.lock().map_err(|_| "engine".to_string())?;
        if g.as_ref().is_none_or(|r| !r.alive()) {
            *g = None;
            if installed().is_none() {
                return Err("noPack".to_string());
            }
            let data = dirs().data.join("manga-engine");
            let vault = mangarun::vault(&data.join("vault"))?;
            let mut hello = mangarun::hello(&data, &vault, &ua, &version, code, adult);
            if let Some((at, user, password)) = crate::engine::doh_proxy() {
                hello["proxy"] = json!({ "at": at, "user": user, "password": password });
            }
            let r = mangarun::start(&pack_dir(), &hello, Duration::from_secs(90))?;
            *g = Some(Arc::new(r));
        }
        let r = g.as_ref().ok_or("engine")?;
        Ok(json!({ "port": r.port, "key": r.key }))
    })
    .await?
}

/// Ended, with whatever it started. Before its pack is changed or removed, and when the app closes.
pub fn stop(wait: Duration) {
    let r = ENGINE.lock().ok().and_then(|mut g| g.take());
    if let Some(r) = r {
        r.stop(wait);
    }
}

/// The user's DNS choice is another one now: the program takes it at its start, and the page's next question starts it.
pub fn reach_changed() {
    stop(Duration::from_secs(2));
}

/// kt:mangaStop.
#[tauri::command]
pub async fn kt_manga_stop() -> Result<(), String> {
    blocking(|| stop(Duration::from_secs(3))).await
}

/* ---------- a site's page ---------- */

static SEQ: AtomicU64 = AtomicU64::new(1);
/// The window that is open (one at a time), and whether the page was asked to take it away.
static OPEN: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

fn host(url: &str) -> String {
    url.parse::<tauri::Url>().ok().and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_string())).unwrap_or_default()
}

/// Under the strip the app draws along its own top edge (`top`, in the screen's own pixels: the page may be zoomed), in the middle of the app's window.
fn place(main: &WebviewWindow, top: f64) -> Option<(f64, f64, f64, f64)> {
    let k = main.scale_factor().ok()?;
    let (at, size) = (main.inner_position().ok()?.to_logical::<f64>(k), main.inner_size().ok()?.to_logical::<f64>(k));
    let top = top / k;
    let (w, h) = ((size.width - 48.0).clamp(420.0, 980.0), (size.height - top - 56.0).clamp(420.0, 900.0));
    Some((at.x + (size.width - w) / 2.0, at.y + top, w, h))
}

/// The cookies the site has given this window, those of `url` and those of the page it shows now.
fn cookies(w: &WebviewWindow, url: &str) -> Vec<Cookie<'static>> {
    #[cfg(kt_cookie_read)]
    {
        let mut from = vec![url.to_string()];
        if let Ok(u) = w.url() {
            from.push(u.to_string());
        }
        let mut out: Vec<Cookie<'static>> = Vec::new();
        for u in from.iter().filter(|u| host(u) == host(url)).filter_map(|u| u.parse().ok()) {
            for c in w.cookies_for_url(u).unwrap_or_default() {
                if !out.iter().any(|x| x.name() == c.name() && x.domain() == c.domain() && x.path() == c.path()) {
                    out.push(c);
                }
            }
        }
        return out;
    }
    #[cfg(not(kt_cookie_read))]
    {
        let _ = (w, url);
        Vec::new()
    }
}

/// (Windows) The status each page of this window was answered with, from WebView2 itself.
#[cfg(all(windows, feature = "wv2", kt_wv2_single))]
fn watch(w: &WebviewWindow, last: Arc<AtomicI32>) -> bool {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationCompletedEventArgs2;
    use windows::core::Interface;
    w.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        let handler = webview2_com::NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            let mut status = 0i32;
            if let Some(a) = args.and_then(|a| a.cast::<ICoreWebView2NavigationCompletedEventArgs2>().ok()) {
                let _ = a.HttpStatusCode(&mut status);
            }
            last.store(status, Ordering::SeqCst);
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.add_NavigationCompleted(&handler, &mut token);
    })
    .is_ok()
}
#[cfg(not(all(windows, feature = "wv2", kt_wv2_single)))]
fn watch(_: &WebviewWindow, _: Arc<AtomicI32>) -> bool {
    false
}

/// kt:mangaPage({ url, ua, line, waits, top }) → { passed, on? } once the window is closed. `waits`: the site refused and
/// wants to see its reader; the window goes away by itself when the site has let them through. Otherwise the reader
/// opened it (to sign in, to say their age) and closes it. `on`: the domain of the pass, when the site gave it to more
/// than the one host. Only cookies are kept, and only by the engine: the window's own store ends with it.
#[tauri::command]
pub async fn kt_manga_page(app: AppHandle, o: Value) -> Result<Value, String> {
    let said = |k: &str| o.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let (url, ua, line) = (said("url"), said("ua"), said("line"));
    let (waits, top) = (o.get("waits").and_then(|v| v.as_bool()).unwrap_or(false), o.get("top").and_then(|v| v.as_f64()).unwrap_or(0.0));
    let address = url.parse::<tauri::Url>().ok().filter(|u| matches!(u.scheme(), "https" | "http") && u.host_str().is_some()).ok_or("Bad address")?;
    close_page();
    let label = format!("{}{}", PREFIX, SEQ.fetch_add(1, Ordering::SeqCst));
    let title = move |at: &str| if line.is_empty() { at.to_string() } else { format!("{} — {}", at, line) };
    // (Blank first: the site's page is opened once its answers are watched.)
    let mut b = WebviewWindowBuilder::new(&app, label.clone(), WebviewUrl::External("about:blank".parse().map_err(|_| "Bad address")?))
        .title(title(&host(&url)))
        .incognito(true)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny);
    if !ua.is_empty() {
        b = b.user_agent(&ua);
    }
    b = match app.get_webview_window("main") {
        Some(main) => {
            let (x, y, w, h) = place(&main, top).unwrap_or((80.0, 80.0, 720.0, 720.0));
            b.position(x, y).inner_size(w, h).parent(&main).map_err(|e| e.to_string())?
        }
        None => b.inner_size(720.0, 720.0),
    };
    let w = b.build().map_err(|e| e.to_string())?;
    let (last, closing, away) = (Arc::new(AtomicI32::new(0)), Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    if let Ok(mut g) = OPEN.lock() {
        *g = Some((label.clone(), away.clone()));
    }
    // (Closing waits for the cookies to be read; asked twice, it closes at once.)
    let c2 = closing.clone();
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = e {
            if !c2.swap(true, Ordering::SeqCst) {
                api.prevent_close();
            }
        }
    });
    let watched = watch(&w, last.clone());
    w.navigate(address).map_err(|e| e.to_string())?;
    blocking(move || {
        let had = cookies(&w, &url).iter().any(|c| mangarun::is_pass(c.name()));
        let mut shown = host(&url);
        let mut turn = 0u32;
        let (passed, got) = loop {
            std::thread::sleep(Duration::from_millis(250));
            turn += 1;
            if app.get_webview_window(&label).is_none() {
                // (Gone without having asked: the app's own window was closed.)
                break (false, Vec::new());
            }
            // (Whose page this is stays readable, also when it leads somewhere else.)
            if let Some(h) = w.url().ok().map(|u| host(u.as_str())).filter(|h| !h.is_empty() && *h != shown) {
                let _ = w.set_title(&title(&h));
                shown = h;
            }
            let leaving = closing.load(Ordering::SeqCst) || away.load(Ordering::SeqCst);
            let status = last.load(Ordering::SeqCst);
            // (Where the browser does not tell a page's status, the pass itself is looked for, once a second.)
            let through = if watched { mangarun::let_in(status) && host(&url) == shown } else { turn % 4 == 0 && !had && cookies(&w, &url).iter().any(|c| mangarun::is_pass(c.name())) };
            if leaving || (waits && through) {
                let got = cookies(&w, &url);
                break (through || got.iter().any(|c| mangarun::is_pass(c.name())), got);
            }
        };
        let _ = w.destroy();
        if let Ok(mut g) = OPEN.lock() {
            if g.as_ref().is_some_and(|x| x.0 == label) {
                *g = None;
            }
        }
        // (A check that was not passed leaves nothing worth keeping; a page the reader opened may have signed them in.)
        if passed || (!waits && !got.is_empty()) {
            if let Some(e) = running() {
                let list: Vec<String> = got.iter().map(|c| c.to_string()).collect();
                e.ask("/cookies", &json!({ "url": url, "cookies": list }))?;
            }
        }
        let on: Vec<String> = got.iter().filter(|c| mangarun::is_pass(c.name())).filter_map(|c| c.domain()).filter(|d| *d != host(&url) && host(&url).ends_with(&format!(".{}", d))).map(|d| format!(".{}", d)).collect();
        let mut v = json!({ "passed": passed });
        if !on.is_empty() {
            v["on"] = json!(on);
        }
        Ok(v)
    })
    .await?
}

fn close_page() {
    if let Ok(g) = OPEN.lock() {
        if let Some((_, away)) = g.as_ref() {
            away.store(true, Ordering::SeqCst);
        }
    }
}

/// kt:mangaPageClose: the window is taken away; kt:mangaPage then answers.
#[tauri::command]
pub async fn kt_manga_page_close() -> Result<(), String> {
    close_page();
    Ok(())
}
