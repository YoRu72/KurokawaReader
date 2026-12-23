// Stage P7: the in-app browser (kt:browse; desktop/main.cjs's openBrowser) — a window of its own, adapted from the
// Reader's browser.rs with its lessons (apps/reader/desktop-tauri/PORTING.md, «The in-app browser»): its own profile
// on Windows and Linux (`<app local data>/browser`) kept alive by a hidden keeper window while the app runs; a site's
// new windows kept in this one; the channel that brings the page's answers back (kurokawa_shell::browserlogic — the
// Reader's, moved into the shared crate: https://kr-lane.invalid/<nonce>/… addresses refused by the navigation
// handler, one message at a time, each acknowledged; on a Mac in 24 KiB pieces); a Mac's cookies matched by RFC 6265's
// domain rule; on Linux only the keeper catches downloads (WebKitGTK's first handler decides).
//
// What it does, as Electron's: a magnet the page goes to or opens, and a file it downloads, go to the app (kt:browser
// {kind:'download', url, name, referer, ua, cookie}: the Add sheet), the web view's own download cancelled; «Grab»
// (the bar's button, Ctrl+G) runs main.cjs's GRAB_JS unchanged and hands {kind:'links', url, title, links, ua} to the
// app; back / forward / reload (Alt+← / Alt+→ / F5); the window titled «<page> — Kurokawa Tools». The browser's cookies
// of a site are put in the app's own jar when a download or a grab is handed over (Electron's one session).
//
// Tabs: each a window of its own at the same place, one of them shown; one not shown yet has no window. A private tab
// is the web view's own private mode: its cookies are its own, its pages are not in the history nor kept.
//
// What a page may do to the window is popguard.rs's `decide`: a window it opens, a jump to another site, another
// program's link are held, and a small box in the page (browsebar.js) says where it wants to go; the same site is
// never stopped. Three places ask: the page's script (the navigation API: what the page starts, with the user's tap
// and link), the new-window handler (kt_new_window: what a frame opens), and — on Windows, where the navigation
// handler hears the main frame alone — every address the window is about to go to (`gate`: a server's redirects, a
// frame sending the page away). A Mac's and WebKitGTK's handler hears every frame and cannot tell them apart: there
// the first two alone hold.
//
// What differs, said plainly: Electron's bar is the window's menu; here a small bar floats in a corner of the page (a
// closed shadow root), in the interface's words and colours (kt_browse's, kept by browserstore.rs). Electron also listed what the page
// loaded by the answers' content types (webRequest.onCompleted); here «Grab» has what GRAB_JS finds (elements, links,
// the page's resource timing — the media it loaded by address) and, the hybrid's (mediawatch.rs), what WebKitGTK saw
// on Linux and the header probe's answers for the page's other addresses everywhere.
// A site's own scripts can see the channel's token (it lives in their page), so they can send what the page sends —
// a title — and nothing else: the bar's commands carry a second token that lives only inside the bar's closure, and a
// grab's answer is taken only when asked for.
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use kurokawa_shell::browserlogic as logic;
use kurokawa_shell::net;

use crate::browserstore;
use crate::popguard::{self, Facts, Kind, Verdict};

const PREFIX: &str = "ktb-";

/// main.cjs's GRAB_JS, unchanged (an expression: the page's links and media).
const GRAB_JS: &str = include_str!("grab.js");

static SEQ: AtomicU64 = AtomicU64::new(1);

struct Win {
    label: String,
    nonce: String,
    /// The bar's own token (never on the page's window object).
    cmd: String,
    parts: Mutex<HashMap<String, logic::Assembly>>,
    /// The grab answers asked for.
    pending: Mutex<Vec<String>>,
    tab: String,
    private: bool,
    guard: Mutex<Guard>,
}

/// Who started the load under way.
#[derive(Clone, Copy, PartialEq, Default)]
enum Chain {
    #[default]
    None,
    /// The user or the app (typed, a bookmark, the box): it and every redirect of it go.
    App,
    /// A link let through: each redirect is looked at.
    Link,
}

/// What a page is known by, what it tried and what was let through.
#[derive(Default)]
struct Guard {
    page: String,
    chain: Chain,
    hop: String,
    since: Option<Instant>,
    /// One address let through (the page's own script goes there next), one pop-up window.
    grant: Option<String>,
    popup: Option<String>,
    visited: Vec<String>,
    refused: HashSet<String>,
    dropped: Vec<(String, String)>,
    ask: Option<Ask>,
}
#[derive(Clone)]
struct Ask {
    kind: Kind,
    to: String,
    /// A window with a size of its own was wanted (a sign-in's).
    popup: bool,
    more: u32,
}

impl Guard {
    fn begin(&mut self, chain: Chain, to: &str) {
        self.chain = chain;
        self.hop = to.to_string();
        self.since = Some(Instant::now());
    }
    /// The load under way: forgotten when it never came to a page (a file, a refusal).
    fn under_way(&self) -> Chain {
        if self.since.map(|t| t.elapsed() < Duration::from_secs(30)).unwrap_or(false) { self.chain } else { Chain::None }
    }
    fn count(&mut self, kind: &str, to: &str) {
        if self.dropped.len() < 200 {
            self.dropped.push((kind.to_string(), to.chars().take(2000).collect()));
        }
    }
}

struct Tab {
    id: String,
    private: bool,
    /// The tab whose page opened it: shown again when this one closes.
    opener: Option<String>,
    url: String,
    title: String,
    win: Option<Arc<Win>>,
}
struct Tabs {
    list: Vec<Tab>,
    active: String,
    /// The tabs left open last time were put back.
    back: bool,
}

impl Win {
    fn key(&self) -> String {
        format!("__kt{}", self.nonce)
    }
}

static TABS: Mutex<Tabs> = Mutex::new(Tabs { list: Vec::new(), active: String::new(), back: false });
/// One change of what is shown at a time (a window is made in between).
static SHOWING: Mutex<()> = Mutex::new(());
static KEEPER: Mutex<Option<String>> = Mutex::new(None);
static UA: Mutex<String> = Mutex::new(String::new());
/// (Self-test) what was handed to the app, last first.
static HANDED: Mutex<Vec<Value>> = Mutex::new(Vec::new());

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    match m.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    }
}

fn js_str(s: &str) -> String {
    Value::String(s.to_string()).to_string()
}

/// (Windows, Linux) the browser's own profile, apart from the app's page.
#[allow(dead_code)]
fn profile_dir(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join("browser"))
}

/// The keeper: on Windows WebView2 ends a profile's browser process (and its session cookies) with its last window;
/// on Linux it is the one window whose download handler WebKitGTK asks (see the Reader's PORTING.md, R4b).
const KEEPS_PROFILE: bool = cfg!(any(target_os = "windows", target_os = "linux"));

/* ---------- the page's scripts ---------- */

/// The channel's sender, by addresses only (the Reader's SENDER_JS «nav» way: a site's page gets no IPC here).
const SENDER_JS: &str = include_str!("browsesend.js");

/// Every page, before the site's own scripts: the bar and its panels, the box, new windows and jumps to another site
/// held, the title (with the browser's user agent) sent when it changes.
const INIT_JS: &str = include_str!("browsebar.js");

fn sender_call(win: &Win) -> String {
    let chunk = if cfg!(target_os = "macos") { logic::CHUNK_SMALL } else { logic::CHUNK };
    format!("{}({},{},{})", SENDER_JS.trim(), js_str(&win.key()), js_str(&win.nonce), chunk)
}

fn store<T>(app: &AppHandle, f: impl FnOnce(&mut browserstore::Store) -> T) -> T {
    browserstore::with(|| app.path().app_data_dir().ok().map(|d| d.join("browser.json")), f)
}

/// The bar's words and colours: what the page gave with kt_browse, else its older desktopPrefs labels, else English.
fn bar_words(app: &AppHandle) -> Value {
    let mut d = store(app, |s| s.dress());
    if !d["words"].is_object() {
        let w = |k: &str, en: &str| crate::desktop::label(k, en);
        d = json!({ "words": {
            "back": w("browserBack", "Back"), "forward": w("browserForward", "Forward"), "reload": w("browserReload", "Reload"),
            "address": w("browserAddress", "Address or search"), "grab": w("browserGrab", "Grab links"),
            "external": w("browserExternal", "Open in the system's browser"),
        } });
        d["rtl"] = json!(crate::desktop::label("rtl", "") == "1");
    }
    d["popups"] = json!(cfg!(kt_new_window));
    d
}

fn init_script(app: &AppHandle, win: &Win) -> String {
    INIT_JS.replacen("__S__", &sender_call(win), 1).replacen("__CMD__", &js_str(&win.cmd), 1).replacen("__C__", &bar_words(app).to_string(), 1)
}

/* ---------- the tabs ---------- */

fn current() -> Option<Arc<Win>> {
    let t = lock(&TABS);
    t.list.iter().find(|x| x.id == t.active).and_then(|x| x.win.clone())
}
fn set_tab(id: &str, f: impl FnOnce(&mut Tab)) {
    if let Some(t) = lock(&TABS).list.iter_mut().find(|x| x.id == id) {
        f(t);
    }
}

/// The bar told something (`run`: known there by the bar's own token).
fn tell(app: &AppHandle, win: &Win, o: Value) -> bool {
    eval_in(app, &win.label, &format!("(function(){{var S=window[{}];if(S)S.run({},{});}})();", js_str(&win.key()), js_str(&win.cmd), o))
}

/// What the bar of the shown tab draws: the tabs, the page's site and its choice, what was held.
fn tell_state(app: &AppHandle) {
    let win = match current() {
        Some(w) => w,
        None => return,
    };
    let tabs: Vec<Value> = {
        let t = lock(&TABS);
        t.list.iter().map(|x| json!({ "id": x.id, "title": x.title, "url": x.url, "private": x.private, "active": x.id == t.active })).collect()
    };
    let (page, dropped, drops) = {
        let g = lock(&win.guard);
        (g.page.clone(), g.dropped.len(), g.dropped.iter().rev().take(60).rev().map(|(k, u)| json!([k, u])).collect::<Vec<_>>())
    };
    let site = popguard::site_of_url(&page);
    let (rule, marked, ads) = store(app, |s| (s.rule(&site), s.marked(&page), s.adblock()));
    tell(app, &win, json!({ "op": "state", "tabs": tabs, "site": site, "rule": rule, "marked": marked, "adblock": ads, "dropped": dropped, "drops": drops, "private": win.private }));
}
fn tell_lists(app: &AppHandle, win: &Win) {
    let (b, h) = store(app, |s| (s.list("bookmarks"), s.list("history")));
    tell(app, win, json!({ "op": "state", "bookmarks": b, "history": h.into_iter().take(200).collect::<Vec<_>>() }));
}

/* ---------- what a page may do ---------- */

fn is_web(u: &str) -> bool {
    let l = u.get(..8).unwrap_or(u).to_ascii_lowercase();
    l.starts_with("http://") || l.starts_with("https://")
}
/// Links the web view reads itself (no other program's).
fn own_scheme(u: &str) -> bool {
    let s = u.split(':').next().unwrap_or("").to_ascii_lowercase();
    matches!(s.as_str(), "about" | "data" | "blob" | "javascript" | "edge" | "chrome-error" | "view-source")
}
/// Another program's link by its name: the app an Android link names, else the kind of link.
fn app_name(u: &str) -> String {
    for mark in [";package=", "?id=", "&id="] {
        if let Some((_, r)) = u.split_once(mark) {
            let n: String = r.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '_').collect();
            if !n.is_empty() {
                return n;
            }
        }
    }
    match u.split_once(':') {
        Some((s, _)) => format!("{}:", s),
        None => u.to_string(),
    }
}
/// The web address such a link offers when the app is not there.
fn fallback(u: &str) -> String {
    let raw = u.split_once("S.browser_fallback_url=").map(|(_, r)| r.split(';').next().unwrap_or("")).unwrap_or("");
    let mut out: Vec<u8> = Vec::new();
    let b = raw.as_bytes();
    let mut i = 0;
    while i < b.len() {
        match (b[i], raw.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(x)) => {
                out.push(x);
                i += 3;
            }
            (x, _) => {
                out.push(x);
                i += 1;
            }
        }
    }
    let f = String::from_utf8(out).unwrap_or_default();
    if is_web(&f) { f } else { String::new() }
}
fn target(u: &str) -> String {
    let s = popguard::site_of_url(u);
    if s.is_empty() { app_name(u) } else { s }
}

/// A page's try, decided; what is asked is shown in its box, what is dropped counted.
fn judge(app: &AppHandle, win: &Arc<Win>, kind: Kind, to: &str, tapped: bool, link: bool, popup: bool) -> Verdict {
    let to_site = popguard::site_of_url(to);
    let mut g = lock(&win.guard);
    let from = if kind == Kind::Hop { g.hop.clone() } else { g.page.clone() };
    let (rt, rf, list) = store(app, |s| (s.rule(&to_site), s.rule(&popguard::site_of_url(&from)), s.adblock()));
    let f = Facts { tapped, link, visited: g.visited.contains(&to_site), refused: g.refused.contains(&target(to)), rule_to: &rt, rule_from: &rf, list };
    let mut v = popguard::decide(kind, &from, to, f);
    if v == Verdict::Ask {
        match g.ask.as_mut() {
            Some(a) => {
                a.more += 1;
                v = Verdict::Drop;
            }
            None => g.ask = Some(Ask { kind, to: to.to_string(), popup, more: 0 }),
        }
    }
    if v == Verdict::Drop {
        g.count(if kind == Kind::Open { "open" } else { "leave" }, to);
    }
    drop(g);
    if v == Verdict::Ask || v == Verdict::Drop {
        let (app, win) = (app.clone(), win.clone());
        std::thread::spawn(move || {
            tell_ask(&app, &win);
            tell_state(&app);
        });
    }
    v
}
fn tell_ask(app: &AppHandle, win: &Win) {
    let (a, page) = {
        let g = lock(&win.guard);
        (g.ask.clone(), popguard::site_of_url(&g.page))
    };
    let ask = a.map(|a| {
        let host = popguard::host_of(&a.to);
        let kind = match a.kind {
            Kind::Open => "open",
            Kind::App => "app",
            _ => "leave",
        };
        json!({ "kind": kind, "to": a.to, "host": host, "site": popguard::site_of(&host), "app": app_name(&a.to), "back": !fallback(&a.to).is_empty(), "page": page, "more": a.more })
    });
    tell(app, win, json!({ "op": "ask", "ask": ask }));
}

/// The page's own script asks where it may go ({ kind, to, tap, link, popup }).
fn asked(app: &AppHandle, win: &Arc<Win>, o: &Value) {
    let to = o["to"].as_str().unwrap_or("").to_string();
    let b = |k: &str| o[k].as_bool().unwrap_or(false);
    let kind = match o["kind"].as_str() {
        Some("open") => Kind::Open,
        Some("app") => Kind::App,
        _ => Kind::Leave,
    };
    if to.is_empty() || (kind == Kind::App) == is_web(&to) {
        return;
    }
    match judge(app, win, kind, &to, b("tap"), b("link"), b("popup")) {
        Verdict::Go => let_go(app, win, &to, Chain::Link),
        Verdict::Tab => {
            let _ = open_tab(app, &to, win.private, Some(win.tab.clone()));
        }
        _ => {}
    }
}
fn let_go(app: &AppHandle, win: &Win, to: &str, chain: Chain) {
    {
        let mut g = lock(&win.guard);
        g.begin(chain, to);
        g.grant = Some(to.to_string());
    }
    tell(app, win, json!({ "op": "go", "url": to }));
}

/// The box answered: here, tab, app; block — that site never again; allow — this page's site need not ask; else not opened.
fn answered(app: &AppHandle, win: &Arc<Win>, how: &str) {
    let (a, page) = {
        let mut g = lock(&win.guard);
        match g.ask.take() {
            Some(a) => (a, popguard::site_of_url(&g.page)),
            None => return,
        }
    };
    let site = popguard::site_of_url(&a.to);
    let mut how = how;
    if how == "allow" && a.kind != Kind::App {
        store(app, |s| s.set_rule(&page, "allow"));
        how = if a.kind == Kind::Open { "tab" } else { "here" };
    }
    match how {
        "here" => {
            let to = if a.kind == Kind::App { fallback(&a.to) } else { a.to.clone() };
            if is_web(&to) {
                let_go(app, win, &to, Chain::App);
            }
        }
        // (A sign-in's window: the web view's own, so that it can answer the page that opened it.)
        "tab" if a.popup && cfg!(kt_new_window) => {
            lock(&win.guard).popup = Some(a.to.clone());
            tell(app, win, json!({ "op": "popup", "url": a.to }));
        }
        "tab" => {
            let _ = open_tab(app, &a.to, win.private, Some(win.tab.clone()));
        }
        "app" => open_app(app, win, &a.to),
        _ => {
            if how == "block" {
                store(app, |s| s.set_rule(if site.is_empty() { &page } else { &site }, "block"));
            }
            let mut g = lock(&win.guard);
            g.refused.insert(target(&a.to));
            g.count(if a.kind == Kind::Open { "open" } else { "leave" }, &a.to);
        }
    }
    tell_state(app);
}

/// Another program's link opened, the user having read it; never one that runs a command of the system's.
fn open_app(app: &AppHandle, win: &Win, u: &str) {
    let s = u.split(':').next().unwrap_or("").to_ascii_lowercase();
    let never = is_web(u) || own_scheme(u) || matches!(s.as_str(), "file" | "shell" | "vbscript" | "search" | "search-ms" | "ms-msdt" | "ms-officecmd" | "ms-appinstaller" | "ms-cxh" | "ms-cxh-full" | "intent");
    if never || kurokawa_shell::shell::open_external(app, u.to_string()).is_err() {
        tell(app, win, json!({ "op": "say", "word": "noApp", "en": "No app on this device opens this link" }));
    }
}

/// Every address the main frame is about to go to, where the web view tells it alone (Windows): whether it may.
fn gate(app: &AppHandle, win: &Arc<Win>, url: &str) -> bool {
    if own_scheme(url) {
        return true;
    }
    let (kind, let_in) = {
        let mut g = lock(&win.guard);
        if g.grant.as_deref() == Some(url) {
            g.grant = None;
            g.hop = url.to_string();
            return true;
        }
        match g.under_way() {
            Chain::App if is_web(url) => {
                g.hop = url.to_string();
                return true;
            }
            Chain::Link => (Kind::Hop, false),
            _ => (Kind::Leave, g.page.is_empty() || g.page.starts_with("about:")),
        }
    };
    if let_in {
        return true;
    }
    let kind = if is_web(url) { kind } else { Kind::App };
    let ok = judge(app, win, kind, url, false, false, false) == Verdict::Go;
    let mut g = lock(&win.guard);
    if ok {
        g.begin(Chain::Link, url);
    } else {
        g.chain = Chain::None;
    }
    ok
}

/// A page shown: its site remembered, what the last one tried forgotten.
fn arrived(app: &AppHandle, win: &Arc<Win>, url: &str) {
    if url.starts_with("about:") {
        return;
    }
    {
        let mut g = lock(&win.guard);
        if popguard::host_of(&g.page) != popguard::host_of(url) {
            g.refused.clear();
        }
        g.page = url.to_string();
        g.chain = Chain::None;
        g.grant = None;
        g.dropped.clear();
        g.ask = None;
        let s = popguard::site_of_url(url);
        if !s.is_empty() {
            g.visited.retain(|x| *x != s);
            g.visited.push(s);
            if g.visited.len() > 40 {
                g.visited.remove(0);
            }
        }
    }
    set_tab(&win.tab, |t| {
        t.url = url.to_string();
        t.title.clear();
    });
    let app = app.clone();
    std::thread::spawn(move || tell_state(&app));
}

/* ---------- to the app ---------- */

/// main.cjs's toApp: the page told (kt:browser), the main window brought back.
fn to_app(app: &AppHandle, o: Value) {
    {
        let mut h = lock(&HANDED);
        h.insert(0, o.clone());
        h.truncate(20);
    }
    let _ = app.emit("kt:browser", o);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// A window of the browser's own store (no private tab's): the shown tab's, any tab's, the keeper.
fn store_label() -> Option<String> {
    let open = {
        let t = lock(&TABS);
        t.list.iter().filter(|x| !x.private).max_by_key(|x| x.id == t.active).and_then(|x| x.win.as_ref().map(|w| w.label.clone()))
    };
    open.or_else(|| lock(&KEEPER).clone())
}

/// The browser's cookies of the site of `url` as a Cookie header, also put in the app's own jar (Electron's one
/// session; a private tab's not). Called off the main thread (WebView2 deadlocks a cookie call made on it). "" where
/// Tauri lists none.
fn site_cookies(app: &AppHandle, from: Option<&Win>, url: &str) -> String {
    #[cfg(kt_cookie_read)]
    {
        let host = match logic::host_of(url) {
            Some(h) => h,
            None => return String::new(),
        };
        let secure = url.starts_with("https:");
        let private = from.map(|w| w.private).unwrap_or(false);
        let label = from.map(|w| w.label.clone()).or_else(store_label);
        let w = match label.and_then(|l| app.get_webview_window(&l)) {
            Some(w) => w,
            None => return String::new(),
        };
        // (A Mac: every cookie, matched here — WKWebView's own match is exact, see the Reader's R4b.)
        #[cfg(all(target_os = "macos", kt_cookie_all))]
        let listed = w.cookies().ok().map(|l| l.into_iter().filter(|c| logic::cookie_for_host(&host, c.domain().unwrap_or(""))).collect::<Vec<_>>());
        #[cfg(not(all(target_os = "macos", kt_cookie_all)))]
        let listed = match url.parse() {
            Ok(u) => w.cookies_for_url(u).ok(),
            Err(_) => None,
        };
        let mut pairs: Vec<String> = Vec::new();
        for c in listed.unwrap_or_default().iter() {
            pairs.push(format!("{}={}", c.name(), c.value()));
            if !private {
                let _ = net::put_cookie(&c.to_string(), &host, secure);
            }
        }
        return pairs.join("; ");
    }
    #[cfg(not(kt_cookie_read))]
    {
        let _ = (app, from, url);
        String::new()
    }
}

/// The browser's cookies of the site of `url`, each with what yt-dlp's cookie file keeps (vtools.rs writes them for a
/// sign-in kept per site). Off the main thread. None where this build cannot read the store (kt_cookie_read unset) —
/// the sign-in then is not kept and yt-dlp runs as before. The expiry is not read (0: yt-dlp keeps such a cookie).
pub fn cookie_list(app: &AppHandle, url: &str) -> Vec<kt_core::videotools::NsCookie> {
    #[cfg(kt_cookie_read)]
    {
        let host = match logic::host_of(url) {
            Some(h) => h,
            None => return Vec::new(),
        };
        let label = store_label();
        let w = match label.and_then(|l| app.get_webview_window(&l)) {
            Some(w) => w,
            None => return Vec::new(),
        };
        #[cfg(all(target_os = "macos", kt_cookie_all))]
        let listed = w.cookies().ok().map(|l| l.into_iter().filter(|c| logic::cookie_for_host(&host, c.domain().unwrap_or(""))).collect::<Vec<_>>());
        #[cfg(not(all(target_os = "macos", kt_cookie_all)))]
        let listed = match url.parse() {
            Ok(u) => w.cookies_for_url(u).ok(),
            Err(_) => None,
        };
        return listed
            .unwrap_or_default()
            .iter()
            .map(|c| kt_core::videotools::NsCookie {
                domain: c.domain().map(|d| d.to_string()).unwrap_or_else(|| host.clone()),
                path: c.path().unwrap_or("/").to_string(),
                secure: c.secure().unwrap_or(false),
                http_only: c.http_only().unwrap_or(false),
                expires: 0,
                name: c.name().to_string(),
                value: c.value().to_string(),
            })
            .collect();
    }
    #[cfg(not(kt_cookie_read))]
    {
        let _ = (app, url);
        Vec::new()
    }
}

fn current_url(app: &AppHandle) -> String {
    current().and_then(|w| app.get_webview_window(&w.label)).and_then(|w| w.url().ok()).map(|u| u.to_string()).unwrap_or_default()
}

/// A download or a magnet handed to the app (off the main thread: the cookies are asked of the web view).
fn hand_download(app: &AppHandle, win: Option<Arc<Win>>, url: String, name: String) {
    let app = app.clone();
    std::thread::spawn(move || {
        let win = win.or_else(current);
        let referer = win.as_ref().map(|w| lock(&w.guard).page.clone()).filter(|p| !p.is_empty()).unwrap_or_else(|| current_url(&app));
        if let Some(w) = &win {
            lock(&w.guard).chain = Chain::None;
        }
        let mut o = json!({ "kind": "download", "url": url });
        if !url.to_ascii_lowercase().starts_with("magnet:") {
            if !name.is_empty() {
                o["name"] = json!(name);
            }
            if !referer.is_empty() {
                o["referer"] = json!(referer);
            }
            let ua = lock(&UA).clone();
            if !ua.is_empty() {
                o["ua"] = json!(ua);
            }
            let c = site_cookies(&app, win.as_deref(), &url);
            if !c.is_empty() {
                o["cookie"] = json!(c);
            }
        }
        to_app(&app, o);
    });
}

/* ---------- the channel's Rust side ---------- */

fn eval_in(app: &AppHandle, label: &str, js: &str) -> bool {
    match app.get_webview_window(label) {
        Some(w) => w.eval(js).is_ok(),
        None => false,
    }
}

/// A whole message from the page.
fn handle(app: &AppHandle, win: &Arc<Win>, rid: &str, meta: Value, body: Vec<u8>) {
    match rid.chars().next() {
        Some('t') => {
            if let Some(ua) = meta.get("ua").and_then(|v| v.as_str()) {
                *lock(&UA) = ua.chars().take(400).collect();
            }
            if let Some(t) = meta.get("title").and_then(|v| v.as_str()) {
                let t: String = t.chars().take(200).collect();
                let (app, win) = (app.clone(), win.clone());
                std::thread::spawn(move || {
                    if let Some(w) = app.get_webview_window(&win.label) {
                        let _ = w.set_title(&format!("{} — Kurokawa Tools", t));
                        // (The address is the window's own, not the page's word for it.)
                        let url = w.url().map(|u| u.to_string()).unwrap_or_default();
                        if is_web(&url) {
                            lock(&win.guard).page = url.clone();
                            set_tab(&win.tab, |x| {
                                x.url = url.clone();
                                x.title = t.clone();
                            });
                            if !win.private {
                                let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
                                store(&app, |s| s.visited(&url, &t, at));
                            }
                        }
                    }
                    tell_state(&app);
                });
            }
        }
        Some('c') => {
            if meta.get("k").and_then(|v| v.as_str()) != Some(win.cmd.as_str()) {
                return;
            }
            let (app, win) = (app.clone(), win.clone());
            std::thread::spawn(move || command(&app, &win, &meta));
        }
        Some('g') => {
            {
                let mut p = lock(&win.pending);
                if !p.iter().any(|x| x == rid) {
                    return;
                }
                p.retain(|x| x != rid);
            }
            let page: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            if !page.is_object() {
                return;
            }
            if let Some(ua) = page.get("ua").and_then(|v| v.as_str()) {
                *lock(&UA) = ua.chars().take(400).collect();
            }
            let (app, win) = (app.clone(), win.clone());
            std::thread::spawn(move || {
                let url = page.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let _ = site_cookies(&app, Some(&win), &url);
                let mut o = page;
                // (The hybrid: media the server named only by its content type — what the web view saw, then the header
                // probe of the page's other addresses; mediawatch.rs. Its list `cand` is taken off here.)
                let ua = lock(&UA).clone();
                crate::mediawatch::complete(&mut o, &ua, &|u: &str| site_cookies(&app, Some(&win), u));
                o["kind"] = json!("links");
                to_app(&app, o);
            });
        }
        _ => {}
    }
}

/// The bar's commands ({ act, … }: browsebar.js `cmd`). Off the main thread: some make a window.
fn command(app: &AppHandle, win: &Arc<Win>, o: &Value) {
    let s = |k: &str| o[k].as_str().unwrap_or("").to_string();
    let on = o["on"].as_bool().unwrap_or(false);
    match o["act"].as_str().unwrap_or("") {
        "grab" => {
            let rid = format!("g{}", SEQ.fetch_add(1, Ordering::SeqCst));
            {
                let mut p = lock(&win.pending);
                p.push(rid.clone());
                let n = p.len();
                if n > 8 {
                    p.drain(0..n - 8);
                }
            }
            let js = format!(
                "(function(){{var S=window[{}];if(!S)return;try{{var r={};r.ua=navigator.userAgent;r.cand={};S.send({},{{kind:'grab'}},new TextEncoder().encode(JSON.stringify(r)));}}catch(e){{}}}})();",
                js_str(&win.key()),
                GRAB_JS.trim(),
                crate::mediawatch::CAND_JS,
                js_str(&rid)
            );
            eval_in(app, &win.label, &js);
        }
        "copy" => {
            use tauri_plugin_clipboard_manager::ClipboardExt;
            let u = if s("url").is_empty() { current_url(app) } else { s("url") };
            if !u.is_empty() {
                let _ = app.clipboard().write_text(u);
            }
        }
        "nav" => asked(app, win, o),
        "answer" => answered(app, win, &s("how")),
        "drop" => {
            lock(&win.guard).count(&s("kind"), &s("to"));
            tell_state(app);
        }
        "go" if s("url").get(..7).map(|x| x.eq_ignore_ascii_case("magnet:")).unwrap_or(false) => hand_download(app, Some(win.clone()), s("url"), String::new()),
        "go" => {
            if is_web(&s("url")) {
                let_go(app, win, &s("url"), Chain::App);
            }
        }
        // (The user's own new tab — the middle button, one of the blocked opened after all —: a site blocked stays so.)
        "tab" => {
            let site = popguard::site_of_url(&s("url"));
            if is_web(&s("url")) && store(app, |x| x.rule(&site)) != "block" {
                let _ = open_tab(app, &s("url"), win.private, Some(win.tab.clone()));
            }
        }
        "new" => {
            let _ = open_tab(app, HOME, o["private"].as_bool().unwrap_or(false), None);
        }
        "show" => {
            let _ = show(app, &s("id"));
        }
        "close" => close_tab(app, if s("id").is_empty() { &win.tab } else { o["id"].as_str().unwrap_or("") }),
        "next" => {
            let id = {
                let t = lock(&TABS);
                let n = t.list.len() as i64;
                let i = t.list.iter().position(|x| x.id == t.active).unwrap_or(0) as i64;
                t.list.get((i + o["d"].as_i64().unwrap_or(1)).rem_euclid(n.max(1)) as usize).map(|x| x.id.clone())
            };
            if let Some(id) = id {
                let _ = show(app, &id);
            }
        }
        "mark" => {
            let u = lock(&win.guard).page.clone();
            let title = lock(&TABS).list.iter().find(|x| x.id == win.tab).map(|x| x.title.clone()).unwrap_or_default();
            if is_web(&u) {
                store(app, |x| x.mark(&u, &title, on));
            }
            tell_state(app);
        }
        "unmark" | "forget" | "clearHistory" | "lists" => {
            store(app, |x| match o["act"].as_str() {
                Some("unmark") => x.mark(&s("url"), "", false),
                Some("forget") => x.forget(&s("url")),
                Some("clearHistory") => x.clear_history(),
                _ => {}
            });
            tell_lists(app, win);
            tell_state(app);
        }
        "rule" => {
            store(app, |x| x.set_rule(&s("site"), &s("rule")));
            tell_state(app);
        }
        "adblock" => {
            store(app, |x| x.set_adblock(on));
            tell_state(app);
        }
        "sites" => to_app(app, json!({ "kind": "sites" })),
        "external" => {
            let u = current_url(app);
            if is_web(&u) {
                let _ = kurokawa_shell::shell::open_external(app, u);
            }
        }
        _ => {}
    }
}

/// Each address the browser window is about to go to: a magnet → the app (the page stays); the channel's → read,
/// refused; else `gate` where this handler hears the main frame alone (Windows).
fn on_nav(app: &AppHandle, win: &Arc<Win>, url: &str) -> bool {
    if url.len() >= 7 && url[..7].eq_ignore_ascii_case("magnet:") {
        hand_download(app, Some(win.clone()), url.to_string(), String::new());
        return false;
    }
    match logic::parse_reply(url, &win.nonce) {
        logic::Reply::Other => !cfg!(target_os = "windows") || gate(app, win, url),
        logic::Reply::Refused => false,
        logic::Reply::Message(m) => {
            let id = format!("{}/{}", m.rid, m.part);
            let rid = m.rid.clone();
            // (Unasked messages are one piece; a grab's answer only when asked for.)
            let wanted = match rid.chars().next() {
                Some('t') | Some('c') => m.total == 1,
                Some('g') => lock(&win.pending).iter().any(|x| *x == rid),
                _ => false,
            };
            if wanted {
                let whole = {
                    let mut g = lock(&win.parts);
                    if g.len() > 16 && !g.contains_key(&rid) {
                        g.clear();
                    }
                    let a = g.entry(rid.clone()).or_default();
                    a.add(m);
                    if a.complete() {
                        g.remove(&rid).map(|a| a.take())
                    } else {
                        None
                    }
                };
                if let Some((head, body)) = whole {
                    let meta: Value = serde_json::from_slice(&head).unwrap_or(Value::Null);
                    handle(app, win, &rid, meta, body);
                }
            }
            let (app, label) = (app.clone(), win.label.clone());
            let js = format!("(function(){{var a=window[{}];if(a)a.ack({});}})();", js_str(&win.key()), js_str(&id));
            std::thread::spawn(move || {
                eval_in(&app, &label, &js);
            });
            false
        }
    }
}

/* ---------- downloads ---------- */

/// A download the page starts: handed to the app (its name, the page, the browser's identity and the site's cookies),
/// the web view's own cancelled — as main.cjs's will-download.
#[cfg(kt_download_api)]
fn on_download(app: &AppHandle, win: Option<&Arc<Win>>, event: tauri::webview::DownloadEvent<'_>) -> bool {
    match event {
        tauri::webview::DownloadEvent::Requested { url, destination, .. } => {
            let s = url.as_str().to_string();
            if s.starts_with("http://") || s.starts_with("https://") {
                let name: String = destination.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                hand_download(app, win.cloned(), s, name);
                return false;
            }
            // (blob: / data: downloads: the web view's own way.)
            true
        }
        #[allow(unreachable_patterns)]
        _ => true,
    }
}

/* ---------- the windows ---------- */

const HOME: &str = "https://duckduckgo.com/";

fn new_win(tab: &str, private: bool) -> Arc<Win> {
    Arc::new(Win {
        label: format!("{}browse-{}", PREFIX, SEQ.fetch_add(1, Ordering::SeqCst)),
        nonce: logic::nonce(),
        cmd: logic::nonce(),
        parts: Mutex::new(HashMap::new()),
        pending: Mutex::new(Vec::new()),
        tab: tab.to_string(),
        private,
        guard: Mutex::new(Guard::default()),
    })
}

/// (Windows, Linux) the hidden window that keeps the profile open and, on Linux, catches the downloads.
fn keep_profile(app: &AppHandle) {
    if !KEEPS_PROFILE {
        return;
    }
    if let Some(l) = lock(&KEEPER).clone() {
        if app.get_webview_window(&l).is_some() {
            return;
        }
    }
    let label = format!("{}keep-{}", PREFIX, SEQ.fetch_add(1, Ordering::SeqCst));
    let url = match "about:blank".parse() {
        Ok(u) => tauri::WebviewUrl::External(u),
        Err(_) => return,
    };
    #[allow(unused_mut)]
    let mut b = tauri::WebviewWindowBuilder::new(app, label.clone(), url).title("Kurokawa Tools").inner_size(200.0, 200.0).visible(false).skip_taskbar(true);
    #[cfg(not(target_os = "macos"))]
    {
        if let Some(d) = profile_dir(app) {
            b = b.data_directory(d);
        }
    }
    #[cfg(all(kt_download_api, target_os = "linux"))]
    {
        let dl_app = app.clone();
        b = b.on_download(move |_w, event| on_download(&dl_app, None, event));
    }
    if b.build().is_ok() {
        *lock(&KEEPER) = Some(label);
    }
}

/// Where the shown tab's window stands: the next one takes its place.
struct Place {
    pos: Option<tauri::PhysicalPosition<i32>>,
    size: Option<tauri::PhysicalSize<u32>>,
    max: bool,
}
static PLACE: Mutex<Option<Place>> = Mutex::new(None);

/// main.cjs's openBrowser: `url` in a tab of its own (the one that has it already shown); none given, the browser as it
/// was left. Off the main thread: windows are made here.
pub fn open(app: &AppHandle, url: &str) -> Result<(), String> {
    restore(app);
    let u = if logic::origin_of(url).is_some() { url.to_string() } else { String::new() };
    let there = {
        let t = lock(&TABS);
        t.list.iter().find(|x| if u.is_empty() { x.id == t.active } else { x.url == u && !x.private }).map(|x| x.id.clone())
    };
    match there {
        Some(id) => show(app, &id),
        None => open_tab(app, if u.is_empty() { HOME } else { &u }, false, None),
    }
}

/// The tabs left open last time, put back once: none has a window until it is shown.
fn restore(app: &AppHandle) {
    let (l, at) = store(app, |s| (s.list("tabs"), s.active_tab()));
    let mut t = lock(&TABS);
    if t.back {
        return;
    }
    t.back = true;
    for x in l {
        let url = x["url"].as_str().unwrap_or("").to_string();
        if is_web(&url) {
            t.list.push(Tab { id: format!("t{}", SEQ.fetch_add(1, Ordering::SeqCst)), private: false, opener: None, url, title: x["title"].as_str().unwrap_or("").to_string(), win: None });
        }
    }
    if let Some(x) = t.list.get(at).or_else(|| t.list.first()) {
        let id = x.id.clone();
        t.active = id;
    }
}
fn keep_tabs(app: &AppHandle) {
    let (l, at) = {
        let t = lock(&TABS);
        let l: Vec<&Tab> = t.list.iter().filter(|x| !x.private && is_web(&x.url)).collect();
        (l.iter().map(|x| json!({ "url": x.url, "title": x.title })).collect::<Vec<_>>(), l.iter().position(|x| x.id == t.active).unwrap_or(0))
    };
    store(app, |s| s.keep_tabs(l, at));
}

fn open_tab(app: &AppHandle, url: &str, private: bool, opener: Option<String>) -> Result<(), String> {
    if url.parse::<tauri::Url>().is_err() || !is_web(url) {
        return Err("Bad address".to_string());
    }
    let id = format!("t{}", SEQ.fetch_add(1, Ordering::SeqCst));
    {
        let mut t = lock(&TABS);
        let at = t.list.iter().position(|x| x.id == t.active).map(|i| i + 1).unwrap_or(t.list.len());
        t.list.insert(at, Tab { id: id.clone(), private, opener, url: url.to_string(), title: String::new(), win: None });
    }
    show(app, &id)
}

/// A tab brought to the front: its window made when it has none, in the place of the one shown before.
fn show(app: &AppHandle, id: &str) -> Result<(), String> {
    let _one = lock(&SHOWING);
    let old = current();
    if let Some(w) = old.as_ref().and_then(|o| app.get_webview_window(&o.label)) {
        let max = w.is_maximized().unwrap_or(false);
        *lock(&PLACE) = Some(Place { pos: w.outer_position().ok(), size: w.inner_size().ok(), max });
    }
    let (win, url, private) = {
        let t = lock(&TABS);
        match t.list.iter().find(|x| x.id == id) {
            Some(x) => (x.win.clone().filter(|w| app.get_webview_window(&w.label).is_some()), x.url.clone(), x.private),
            None => return Err("no such tab".to_string()),
        }
    };
    let win = match win {
        Some(w) => w,
        None => {
            let w = make(app, id, &url, private)?;
            set_tab(id, |t| t.win = Some(w.clone()));
            w
        }
    };
    lock(&TABS).active = id.to_string();
    if let Some(w) = app.get_webview_window(&win.label) {
        let same = old.as_ref().map(|o| o.label == win.label).unwrap_or(false);
        if !same {
            if let Some(p) = lock(&PLACE).as_ref() {
                if !p.max {
                    if let Some(s) = p.size {
                        let _ = w.set_size(s);
                    }
                    if let Some(x) = p.pos {
                        let _ = w.set_position(x);
                    }
                }
            }
        }
        let _ = w.unminimize();
        let _ = w.show();
        if !same && lock(&PLACE).as_ref().map(|p| p.max).unwrap_or(false) {
            let _ = w.maximize();
        }
        let _ = w.set_focus();
        if !same {
            if let Some(o) = old.and_then(|o| app.get_webview_window(&o.label)) {
                let _ = o.hide();
            }
        }
    }
    tell_state(app);
    keep_tabs(app);
    Ok(())
}

fn close_tab(app: &AppHandle, id: &str) {
    let (gone, next) = {
        let mut t = lock(&TABS);
        let i = match t.list.iter().position(|x| x.id == id) {
            Some(i) => i,
            None => return,
        };
        let x = t.list.remove(i);
        let was = t.active == x.id;
        let back = x.opener.clone().filter(|o| t.list.iter().any(|y| y.id == *o));
        let next = if was { back.or_else(|| t.list.get(i.min(t.list.len().saturating_sub(1))).map(|y| y.id.clone())) } else { None };
        (x, next)
    };
    let w = gone.win.and_then(|w| app.get_webview_window(&w.label));
    if let (Some(w), true) = (&w, next.is_some()) {
        *lock(&PLACE) = Some(Place { pos: w.outer_position().ok(), size: w.inner_size().ok(), max: w.is_maximized().unwrap_or(false) });
    }
    if let Some(n) = next {
        let _ = show(app, &n);
    }
    if let Some(w) = w {
        let _ = w.destroy();
    }
    keep_tabs(app);
    tell_state(app);
}

/// The browser's window closed: every tab's with it; the tabs themselves kept for the next time, but the private ones.
fn leave(app: &AppHandle) {
    let gone: Vec<Arc<Win>> = {
        let mut t = lock(&TABS);
        let l = t.list.iter_mut().filter_map(|x| x.win.take()).collect();
        t.list.retain(|x| !x.private);
        l
    };
    keep_tabs(app);
    for w in gone {
        if let Some(w) = app.get_webview_window(&w.label) {
            let _ = w.destroy();
        }
    }
}

/// A tab's window, not shown yet.
fn make(app: &AppHandle, tab: &str, url: &str, private: bool) -> Result<Arc<Win>, String> {
    keep_profile(app);
    let win = new_win(tab, private);
    lock(&win.guard).begin(Chain::App, url);
    // (Where the web view's own answers are watched, the window opens blank and goes to the page once the watch is on:
    // a page that loads before it would have its media unseen — mediawatch.rs. location.replace: no blank in its history.)
    let watched = crate::mediawatch::watch_built();
    let first = if watched { "about:blank" } else { url };
    let external = match first.parse() {
        Ok(x) => tauri::WebviewUrl::External(x),
        Err(_) => return Err("Bad address".to_string()),
    };
    let (nav_app, nav_win) = (app.clone(), win.clone());
    let (at_app, at_win) = (app.clone(), win.clone());
    #[allow(unused_mut)]
    let mut b = tauri::WebviewWindowBuilder::new(app, win.label.clone(), external)
        .title("Kurokawa Tools")
        .inner_size(1100.0, 800.0)
        .visible(false)
        .incognito(private)
        .initialization_script(init_script(app, &win).as_str())
        .on_page_load(move |_w, p| {
            if matches!(p.event(), tauri::webview::PageLoadEvent::Started) {
                arrived(&at_app, &at_win, p.url().as_str());
            }
        })
        .on_navigation(move |x| on_nav(&nav_app, &nav_win, x.as_str()));
    #[cfg(not(target_os = "macos"))]
    {
        if let Some(d) = profile_dir(app) {
            b = b.data_directory(d);
        }
    }
    // (A window a page or one of its frames opens past the page's script: held as well.)
    #[cfg(kt_new_window)]
    {
        let (new_app, new_win) = (app.clone(), win.clone());
        b = b.on_new_window(move |u, f| if new_window(&new_app, &new_win, u.as_str(), f.size().is_some()) { tauri::webview::NewWindowResponse::Allow } else { tauri::webview::NewWindowResponse::Deny });
    }
    #[cfg(kt_download_api)]
    {
        // (Linux: the keeper alone, unless there is none; a private tab's store is its own, and so its downloads.)
        let keeper_up = lock(&KEEPER).clone().map(|l| app.get_webview_window(&l).is_some()).unwrap_or(false);
        if !cfg!(target_os = "linux") || !keeper_up || private {
            let (dl_app, dl_win) = (app.clone(), win.clone());
            b = b.on_download(move |_w, event| on_download(&dl_app, Some(&dl_win), event));
        }
    }
    b.build().map_err(|e| e.to_string())?;
    // (The hybrid: its answers' content types watched where the web view tells them — mediawatch.rs.)
    crate::mediawatch::attach(app, &win.label);
    if watched {
        if let Some(w) = app.get_webview_window(&win.label) {
            let _ = w.eval(&format!("location.replace({});", js_str(url)));
        }
    }
    Ok(win)
}

/// A new window asked of the web view itself: true — its own pop-up (a sign-in of a site allowed, or let through in the
/// box; the page's own site's) —, else not opened there: in a tab, or asked about.
#[cfg(kt_new_window)]
fn new_window(app: &AppHandle, win: &Arc<Win>, to: &str, sized: bool) -> bool {
    if to.get(..7).map(|x| x.eq_ignore_ascii_case("magnet:")).unwrap_or(false) {
        hand_download(app, Some(win.clone()), to.to_string(), String::new());
        return false;
    }
    let granted = {
        let mut g = lock(&win.guard);
        g.popup.take().map(|p| p == to).unwrap_or(false)
    };
    if granted {
        return true;
    }
    if !is_web(to) {
        // (An empty window a page fills itself: only where its site is allowed.)
        let site = popguard::site_of_url(&lock(&win.guard).page);
        return own_scheme(to) && !to.starts_with("javascript:") && store(app, |s| s.rule(&site)) == "allow";
    }
    // (The web view does not say whether a tap asked for it: the first is asked about, one closed before is not again.)
    let tapped = !lock(&win.guard).refused.contains(&target(to));
    match judge(app, win, Kind::Open, to, tapped, false, sized) {
        Verdict::Tab | Verdict::Go if sized => true,
        Verdict::Tab | Verdict::Go => {
            let (app, to, private, tab) = (app.clone(), to.to_string(), win.private, win.tab.clone());
            std::thread::spawn(move || {
                let _ = open_tab(&app, &to, private, Some(tab));
            });
            false
        }
        _ => false,
    }
}

/* ---------- the hybrid's (cookiecarry.rs, the self-test) ---------- */

/// The window whose web view holds the browser's cookie store: the keeper (made when missing) on Windows and Linux —
/// the browser's own profile —; a Mac's browser shares the app's store: the main window.
pub fn store_window(app: &AppHandle) -> Option<String> {
    if !KEEPS_PROFILE {
        return app.get_webview_window("main").map(|_| "main".to_string());
    }
    keep_profile(app);
    lock(&KEEPER).clone().filter(|l| app.get_webview_window(l).is_some())
}

/// The browser's cookies of the site of `url` as a Cookie header ("" where Tauri lists none). Off the main thread.
pub fn cookie_header(app: &AppHandle, url: &str) -> String {
    site_cookies(app, None, url)
}

/// kt:browse({ url, words, look }) → true. (On a thread of its own: windows are made and waited for.)
#[tauri::command]
pub async fn kt_browse(app: AppHandle, o: Value) -> Result<bool, String> {
    let url = o.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
    store(&app, |s| s.keep_dress(&o["words"], &o["look"]));
    tauri::async_runtime::spawn_blocking(move || open(&app, &url)).await.map_err(|e| e.to_string())??;
    Ok(true)
}

/// kt:browserData({ op, … }) → what the browser keeps, after (browserstore.rs `op`).
#[tauri::command]
pub async fn kt_browser_data(app: AppHandle, o: Value) -> Result<Value, String> {
    let r = store(&app, |s| s.op(&o));
    tell_state(&app);
    Ok(r)
}

/// The windows' events: the browser's window closed by the user → every tab's; the main window gone → the browser and
/// its keeper closed (they would keep the app running unseen).
pub fn on_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    let label = window.label();
    match event {
        tauri::WindowEvent::CloseRequested { .. } if label.starts_with(PREFIX) && current().map(|w| w.label == label).unwrap_or(false) => {
            let app = window.app_handle().clone();
            std::thread::spawn(move || leave(&app));
        }
        tauri::WindowEvent::Destroyed if label.starts_with(PREFIX) => {
            for t in lock(&TABS).list.iter_mut() {
                if t.win.as_ref().map(|w| w.label == label).unwrap_or(false) {
                    t.win = None;
                }
            }
        }
        tauri::WindowEvent::Destroyed if label == "main" => {
            keep_tabs(window.app_handle());
            for (l, w) in window.app_handle().webview_windows() {
                if l.starts_with(PREFIX) {
                    let _ = w.destroy();
                }
            }
        }
        _ => {}
    }
}

/* ---------- the self-test ---------- */

/// (Self-test only.) { act }: 'list' → the browser's windows (label, visible, address, the shown tab's), 'state' → its
/// tabs, the box open in the shown one, what was held; 'eval' { js } → run in the
/// browser window (as the user's click would); 'cmd' { act } → a bar command, as its button; 'handed' → what was handed
/// to the app, last first; 'cookies' { url } → the site's cookies as the browser lists them ("" where it cannot);
/// 'close' → the browser window closed as the user would.
#[tauri::command]
pub async fn kt_selftest_browse(app: AppHandle, o: Value) -> Result<Value, String> {
    if !kurokawa_shell::selftest::active() {
        return Err("not a self-test run".to_string());
    }
    let win = current();
    match o.get("act").and_then(|v| v.as_str()).unwrap_or("") {
        "state" => {
            let tabs: Vec<Value> = lock(&TABS).list.iter().map(|t| json!({ "url": t.url, "title": t.title, "private": t.private })).collect();
            // (One lock, taken once: a second in the same expression would wait for the first for ever.)
            let (ask, dropped) = win.map(|w| { let g = lock(&w.guard); (g.ask.as_ref().map(|a| a.to.clone()), g.dropped.len()) }).unwrap_or((None, 0));
            Ok(json!({ "tabs": tabs, "ask": ask, "dropped": dropped, "newWindow": cfg!(kt_new_window) }))
        }
        "list" => Ok(Value::Array(
            app.webview_windows()
                .into_iter()
                .filter(|(l, _)| l.starts_with(PREFIX))
                .map(|(l, w)| json!({ "label": l, "active": win.as_ref().map(|x| x.label == l).unwrap_or(false), "visible": w.is_visible().unwrap_or(false), "url": w.url().map(|u| u.to_string()).unwrap_or_default() }))
                .collect(),
        )),
        "eval" => {
            let w = win.ok_or("no browser window")?;
            let js = o.get("js").and_then(|v| v.as_str()).unwrap_or("");
            Ok(json!(eval_in(&app, &w.label, js)))
        }
        "cmd" => {
            let w = win.ok_or("no browser window")?;
            let act = if o["cmd"].is_object() { o["cmd"].clone() } else { json!({ "act": o["cmd"] }) };
            let a2 = app.clone();
            tauri::async_runtime::spawn_blocking(move || command(&a2, &w, &act)).await.map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "handed" => Ok(Value::Array(lock(&HANDED).clone())),
        "cookies" => {
            let url = o.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let a2 = app.clone();
            let c = tauri::async_runtime::spawn_blocking(move || site_cookies(&a2, None, &url)).await.map_err(|e| e.to_string())?;
            Ok(json!({ "cookie": c, "api": cfg!(kt_cookie_read), "download": cfg!(kt_download_api) }))
        }
        "close" => {
            if let Some(w) = win.and_then(|w| app.get_webview_window(&w.label)) {
                let _ = w.close();
            }
            Ok(json!(true))
        }
        _ => Err("unknown act".to_string()),
    }
}
