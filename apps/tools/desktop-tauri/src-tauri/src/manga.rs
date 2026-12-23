// The Manga section on a computer: its engine (mangarun.rs — a program of its own, in the «manga» pack) started and ended
// from the page, and the window in which a site's own page is shown when the site wants to see its reader, or when the
// reader wants to sign in there. The app shows that page and does nothing to it: no script is put into it, nothing on it
// is clicked, solved, hidden or timed. What is looked at from outside is whether the site let the reader through (the
// page's own answer, as the browser reports it) and the cookies the site gave them, which go to the engine: a pass is
// good for the same browser name only, so the window goes by the name the refused request had. A check that is sent like
// any other page says nothing by its answer: then the engine asks the site once more whether it is still there.
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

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
/// How often it has ended by itself lately.
static FALLS: Mutex<Falls> = Mutex::new(Falls(Vec::new()));
/// Ended on purpose: nothing starts it again but a question of the page.
static ENDED: AtomicBool = AtomicBool::new(false);

/// Everything the program keeps.
pub fn data() -> PathBuf {
    dirs().data.join("manga-engine")
}
/// What the page said when it started the program last: downloads go on by it before the page has asked anything.
fn asked() -> PathBuf {
    data().join("start.json")
}
pub fn may_go_on() -> bool {
    !ENDED.load(Ordering::SeqCst)
}

pub fn running() -> Option<Arc<Running>> {
    ENGINE.lock().ok()?.as_ref().filter(|r| r.alive()).cloned()
}

fn keep(to: &std::path::Path, o: &Value) {
    let mut o = o.clone();
    if let Some(m) = o.as_object_mut() {
        m.remove("again");
        m.remove("told");
    }
    let _ = std::fs::create_dir_all(to.parent().unwrap_or(to)).and_then(|_| std::fs::write(to, o.to_string()));
}

/// The running one, or started: by what the page says, or (None) by what it said the last time. «noPack»: its pack is not
/// here; «tooOften»: it has ended by itself over and over, and is left alone until the page says `again`.
pub fn open(o: Option<Value>) -> Result<Arc<Running>, String> {
    // (Held while it starts: two questions at once start one.)
    let mut g = ENGINE.lock().map_err(|_| "engine".to_string())?;
    if let Some(r) = g.as_ref().filter(|r| r.alive()) {
        // (The switch for adults may be another one now, and the next start may be without the page.)
        if let Some(o) = &o {
            keep(&asked(), o);
        }
        return Ok(r.clone());
    }
    let now = Instant::now();
    let mut falls = FALLS.lock().map_err(|_| "engine".to_string())?;
    // (One that was ended on purpose has been taken out: stop.)
    let fell = g.take().is_some();
    if fell {
        falls.add(now);
    }
    if installed().is_none() {
        return Err("noPack".to_string());
    }
    if o.as_ref().is_some_and(|o| o["again"] == true) {
        falls.0.clear();
    }
    if falls.often(now) {
        return Err("tooOften".to_string());
    }
    drop(falls);
    let o = match o {
        Some(o) => {
            keep(&asked(), &o);
            o
        }
        None => std::fs::read(asked()).ok().and_then(|b| serde_json::from_slice(&b).ok()).ok_or("engine: never started")?,
    };
    let said = |k: &str| o.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let vault = mangarun::vault(&data().join("vault"))?;
    let mut hello = mangarun::hello(&data(), &vault, said("ua"), said("version"), o["code"].as_u64().unwrap_or(0), o["adult"].as_bool());
    if fell {
        hello["fell"] = json!(true);
    }
    if let Some((at, user, password)) = crate::engine::doh_proxy() {
        hello["proxy"] = json!({ "at": at, "user": user, "password": password });
    }
    let r = Arc::new(mangarun::start(&pack_dir(), &hello, Duration::from_secs(90))?);
    *g = Some(r.clone());
    drop(g);
    ENDED.store(false, Ordering::SeqCst);
    crate::mangajobs::engine_here();
    Ok(r)
}

/// kt:mangaStart({ ua, version, code, adult, again?, told? }) → { port, key }; the running one's when there is one.
/// `told`: nothing is started, the switch for adults is only said, to the one that runs and for the next one.
#[tauri::command]
pub async fn kt_manga_start(o: Value) -> Result<Value, String> {
    if o["told"] == true {
        return blocking(move || {
            if asked().is_file() {
                keep(&asked(), &o);
            }
            if let Some(r) = running() {
                r.ask("/options", &json!({ "adult": o["adult"] }))?;
            }
            Ok(Value::Null)
        })
        .await?;
    }
    blocking(move || open(Some(o)).map(|r| json!({ "port": r.port, "key": r.key }))).await?
}

/// When it ended by itself. Three times in ten minutes is over and over: most likely an extension or the machine, and
/// another start would end the same way.
struct Falls(Vec<Instant>);
impl Falls {
    fn add(&mut self, now: Instant) {
        self.0.push(now);
    }
    fn often(&mut self, now: Instant) -> bool {
        self.0.retain(|t| now.duration_since(*t) < Duration::from_secs(600));
        self.0.len() >= 3
    }
}

/// Ended, with whatever it started. Before its pack is changed or removed, and when the app closes.
pub fn stop(wait: Duration) {
    ENDED.store(true, Ordering::SeqCst);
    let r = ENGINE.lock().ok().and_then(|mut g| g.take());
    if let Some(r) = r {
        r.stop(wait);
    }
}

/// The user's DNS choice is another one now: the program takes it at its start, and the page's next question starts it, or
/// what there is to download.
pub fn reach_changed() {
    if running().is_some() {
        stop(Duration::from_secs(2));
        ENDED.store(false, Ordering::SeqCst);
    }
}

/// kt:mangaStop({ wipe? }). `wipe`: everything it kept goes with it — extensions, what sites left, the reader's own
/// repositories —, but for the list of downloads, how it was started last (what is left of them needs it) and the
/// chapters themselves.
#[tauri::command]
pub async fn kt_manga_stop(o: Option<Value>) -> Result<(), String> {
    blocking(move || {
        stop(Duration::from_secs(3));
        if o.is_some_and(|o| o["wipe"] == true) { wipe(&data()) } else { Ok(()) }
    })
    .await?
}
fn wipe(data: &std::path::Path) -> Result<(), String> {
    let (inner, start) = (data.join("manga"), data.join("start.json"));
    let jobs = inner.join("jobs");
    let clear = |d: &std::path::Path, but: &[&std::path::Path]| -> std::io::Result<()> {
        if !d.is_dir() {
            return Ok(());
        }
        for e in std::fs::read_dir(d)? {
            let p = e?.path();
            if but.contains(&p.as_path()) {
                continue;
            }
            if p.is_dir() { std::fs::remove_dir_all(&p)? } else { std::fs::remove_file(&p)? }
        }
        Ok(())
    };
    clear(data, &[&inner, &start]).and_then(|_| clear(&inner, &[&jobs])).map_err(|e| e.to_string())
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
fn watch(w: &WebviewWindow, last: Arc<AtomicI32>, loads: Arc<AtomicU32>) -> bool {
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
            if status > 0 {
                loads.fetch_add(1, Ordering::SeqCst);
            }
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.add_NavigationCompleted(&handler, &mut token);
    })
    .is_ok()
}
#[cfg(not(all(windows, feature = "wv2", kt_wv2_single)))]
fn watch(_: &WebviewWindow, _: Arc<AtomicI32>, _: Arc<AtomicU32>) -> bool {
    false
}

/// As the engine takes it: a cookie the site gave to one host only goes without a domain, for written with one it would be
/// sent to every host below as well. (WebView2 tells the two apart; the crate that writes the line does not. One that is
/// good for a host below is the wide one.)
fn as_line(w: &WebviewWindow, c: &Cookie<'static>) -> (String, bool) {
    #[cfg(kt_cookie_read)]
    let wide = c.domain().and_then(|d| format!("https://a.{}{}", d.trim_start_matches('.'), c.path().unwrap_or("/")).parse().ok()).is_some_and(|u| w.cookies_for_url(u).unwrap_or_default().iter().any(|x| x.name() == c.name() && x.domain() == c.domain() && x.path() == c.path()));
    #[cfg(not(kt_cookie_read))]
    let wide = {
        let _ = w;
        true
    };
    let mut c = c.clone();
    if !wide {
        c.unset_domain();
    }
    (c.to_string(), wide)
}

/// Whether what the site refused is answered now, with the cookies of its window: one request of the engine's.
fn again(url: &str, lines: &[(String, bool)]) -> bool {
    let list: Vec<&String> = lines.iter().map(|l| &l.0).collect();
    let said = running().and_then(|e| e.ask("/again", &json!({ "url": url, "cookies": list })).ok()).filter(|a| a.0 == 200);
    said.and_then(|a| serde_json::from_str::<Value>(&a.1).ok()).and_then(|v| v.get("open").and_then(|x| x.as_bool())).unwrap_or(false)
}

/// kt:mangaPage({ url, ua, line, waits, sure, passes, top }) → { passed, on? } once the window is closed. `waits`: the
/// site refused and wants to see its reader; the window goes away by itself when the site has let them through (`sure`,
/// `passes`: how that is known, mangarun.rs `through`). Otherwise the reader opened it (to sign in, to say their age) and
/// closes it. `on`: the domains of the pass as the site gave it (`.site.example`; without the dot: that host only). Only
/// cookies are kept, and only by the engine: the window's own store ends with it.
#[tauri::command]
pub async fn kt_manga_page(app: AppHandle, o: Value) -> Result<Value, String> {
    let said = |k: &str| o.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let (url, ua, line) = (said("url"), said("ua"), said("line"));
    let sure = o.get("sure").and_then(|v| v.as_bool()).unwrap_or(true);
    let passes: Vec<String> = o.get("passes").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|p| p.as_str()).map(|p| p.to_string()).collect()).unwrap_or_else(|| vec!["cf_clearance".to_string()]);
    let (waits, top) = (o.get("waits").and_then(|v| v.as_bool()).unwrap_or(false), o.get("top").and_then(|v| v.as_f64()).unwrap_or(0.0));
    let address = url.parse::<tauri::Url>().ok().filter(|u| matches!(u.scheme(), "https" | "http") && u.host_str().is_some()).ok_or("Bad address")?;
    close_page(&app);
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
    // (Small pictures to pick are made larger as in any browser. Only where that needs no script in the page.)
    #[cfg(windows)]
    {
        b = b.zoom_hotkeys_enabled(true);
    }
    b = match app.get_webview_window("main") {
        Some(main) => {
            let (x, y, w, h) = place(&main, top).unwrap_or((80.0, 80.0, 720.0, 720.0));
            b.position(x, y).inner_size(w, h).parent(&main).map_err(|e| e.to_string())?
        }
        None => b.inner_size(720.0, 720.0),
    };
    let w = b.build().map_err(|e| e.to_string())?;
    let (last, loads, closing, away) = (Arc::new(AtomicI32::new(0)), Arc::new(AtomicU32::new(0)), Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    if let Ok(mut g) = OPEN.lock() {
        *g = Some((label.clone(), away.clone()));
    }
    // (Closing waits for the cookies to be read; asked twice, it closes at once.
    // It is gone from the screen at once, also while the engine is still asking the site.)
    let c2 = closing.clone();
    let (a2, l2) = (app.clone(), label.clone());
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = e {
            if !c2.swap(true, Ordering::SeqCst) {
                api.prevent_close();
                if let Some(w) = a2.get_webview_window(&l2) {
                    let _ = w.hide();
                }
            }
        }
    });
    let watched = watch(&w, last.clone(), loads.clone());
    w.navigate(address).map_err(|e| e.to_string())?;
    blocking(move || {
        let pass = |c: &Cookie<'static>| mangarun::is_pass(c.name(), &passes);
        let had = cookies(&w, &url).iter().any(pass);
        let mut shown = host(&url);
        // (`asked`: how often the engine has asked the site, and after which page it did so last.)
        let (mut turn, mut asked, mut after) = (0u32, 0u32, 1u32);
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
            let fresh = |every: u32| turn % every == 0 && !had && cookies(&w, &url).iter().any(pass);
            let seen = loads.load(Ordering::SeqCst);
            let how = match (watched, host(&url) == shown) {
                (true, true) => mangarun::through(status, sure, !sure && waits && fresh(4), if seen > after { seen } else { 1 }, asked),
                (true, false) => mangarun::Through::No,
                _ if fresh(4) => mangarun::Through::Yes,
                _ => mangarun::Through::No,
            };
            if waits && !leaving && how == mangarun::Through::Ask {
                (asked, after) = (asked + 1, seen);
            }
            if leaving || (waits && how != mangarun::Through::No) {
                let got: Vec<(Cookie<'static>, (String, bool))> = cookies(&w, &url).into_iter().map(|c| (c.clone(), as_line(&w, &c))).collect();
                let lines: Vec<(String, bool)> = got.iter().map(|g| g.1.clone()).collect();
                if leaving {
                    // (Closed by the reader: gone from the screen at once, whatever is still to be asked.)
                    let _ = w.hide();
                }
                let named = got.iter().any(|g| pass(&g.0));
                let through = how == mangarun::Through::Yes || named || (waits && !sure && status != 0 && mangarun::let_in(status) && again(&url, &lines));
                if through || leaving {
                    break (through, got);
                }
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
                let list: Vec<&String> = got.iter().map(|g| &g.1 .0).collect();
                e.ask("/cookies", &json!({ "url": url, "cookies": list }))?;
            }
        }
        // (Of the pass only: one for the whole domain opens every host of it, one for a host that host.)
        let on: Vec<String> = got.iter().filter(|g| pass(&g.0)).filter_map(|g| g.0.domain().map(|d| (d.trim_start_matches('.').to_string(), g.1 .1))).filter(|(d, wide)| if *wide { host(&url) == *d || host(&url).ends_with(&format!(".{}", d)) } else { true }).map(|(d, wide)| if wide { format!(".{}", d) } else { d }).collect();
        let mut v = json!({ "passed": passed });
        if !on.is_empty() {
            v["on"] = json!(on);
        }
        Ok(v)
    })
    .await?
}

fn close_page(app: &AppHandle) {
    let label = OPEN.lock().ok().and_then(|g| {
        g.as_ref().map(|(label, away)| {
            away.store(true, Ordering::SeqCst);
            label.clone()
        })
    });
    if let Some(w) = label.and_then(|l| app.get_webview_window(&l)) {
        let _ = w.hide();
    }
}

/// kt:mangaPageClose: the window is taken away; kt:mangaPage then answers.
#[tauri::command]
pub async fn kt_manga_page_close(app: AppHandle) -> Result<(), String> {
    close_page(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn started_next_as_it_was_told_last() {
        let d = std::env::temp_dir().join(format!("kt-manga-told-{}", std::process::id()));
        let to = d.join("engine").join("start.json");
        keep(&to, &json!({ "ua": "W/1", "adult": true, "again": true }));
        keep(&to, &json!({ "ua": "W/1", "adult": false, "told": true }));
        let kept: Value = serde_json::from_slice(&std::fs::read(&to).unwrap()).unwrap();
        assert_eq!(kept, json!({ "ua": "W/1", "adult": false }));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn left_alone_after_three_falls() {
        let t = Instant::now();
        let mut f = Falls(Vec::new());
        f.add(t);
        f.add(t + Duration::from_secs(60));
        assert!(!f.often(t + Duration::from_secs(61)));
        f.add(t + Duration::from_secs(120));
        assert!(f.often(t + Duration::from_secs(121)));
        assert!(!f.often(t + Duration::from_secs(630)), "the first is long ago");
    }

    #[test]
    fn all_wiped_but_the_downloads() {
        let d = std::env::temp_dir().join(format!("kt-manga-wipe-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        wipe(&d).unwrap();
        for f in ["vault", "start.json", "cache/x", "manga/ext/a.apk", "manga/marks.json", "manga/jobs/order.json"] {
            std::fs::create_dir_all(d.join(f).parent().unwrap()).unwrap();
            std::fs::write(d.join(f), "x").unwrap();
        }
        wipe(&d).unwrap();
        assert!(d.join("manga/jobs/order.json").is_file() && d.join("start.json").is_file());
        assert!(!d.join("vault").exists() && !d.join("cache").exists() && !d.join("manga/ext").exists() && !d.join("manga/marks.json").exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
