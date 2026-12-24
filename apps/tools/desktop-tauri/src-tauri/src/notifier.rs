// The hybrid's notifier (../../PORTING.md «Closed by the hybrid»): notices whose click and buttons work — one interface,
// `post(app, notices)` → Ok when the system shows them wired (a press then comes back through notices.rs `press`; a
// download's own click through `clicked`, which emits the same `kt:openTask` Electron's main.cjs sent, the main window
// brought to the front), Err(why) when this system cannot — notices.rs then shows the notification plugin's notice and
// keeps its stand-in (the window brought to the front within two minutes opens the download).
//
//  - Windows: a toast through Windows PowerShell's WinRT (std only — no crate), whose presses are «protocol» activations
//    of kurokawatools://note?id=<id>&act=<button>&k=<this program's secret>: Windows starts this program with that address, the single-instance plugin hands
//    it to the running one (desktop.rs queue → notices.rs `address`). Only where the kurokawatools: links open THIS program (the
//    installer registers them; a portable copy usually has none — then the plugin's way); the toast is shown under the
//    AppUserModelID app.kurokawa.tools, registered for this user under HKCU\Software\Classes\AppUserModelId when it is
//    not there yet (what lets an unpackaged program's toasts show at all, the installed one's shortcut aside).
//  - Linux: org.freedesktop.Notifications over D-Bus with a default action, its ActionInvoked waited for on a thread
//    (notify-rust — the notification plugin's own crate, the same version: build.rs finds its calls, kt_notify_wait).
//  - macOS: none — a notice's click reaches only a signed bundle with its own notification delegate; the stand-in.
//
// The original system, piece 1 (../../PORTING.md «The original Rust system — piece by piece»), behind the same
// `post` / `press`: Windows — a toast from Rust through WinRT (wintoast.rs, the `native-toast` feature), its click
// in-process; PowerShell's toast above stays the fallback, chosen per notice when the native call errs. macOS —
// UNUserNotificationCenter with a delegate (macnotice.rs, the `mac-unc` feature, off). Everywhere — a click that comes
// before the page listens (a cold start by the toast's address, a Mac's launch by its notice) is kept and handed to the
// page when it subscribes to kt:openTask (the bridge's onOpenTask asks kt_task_take): the download opens, which the
// hybrid did not do.
//
// rules: noticelogic.rs (the address, the toast's XML), gaplogic.rs (the registry's answer, the kept clicks).
use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::gaplogic as logic;
use crate::noticelogic::{self as notes, Notice};

/// The AppUserModelID notices are shown under (tauri.conf.json's identifier: the installer's shortcuts carry it).
#[allow(dead_code)]
const APP_ID: &str = "app.kurokawa.tools";

/// (Self-test) how the last notice went: "native", or why not.
static LAST: Mutex<String> = Mutex::new(String::new());

fn note(s: &str) {
    if let Ok(mut g) = LAST.lock() {
        *g = s.to_string();
    }
}

/// How the last notice was shown (the self-test's report).
pub fn last() -> String {
    LAST.lock().map(|g| g.clone()).unwrap_or_default()
}

static PENDING: Mutex<logic::Pending> = Mutex::new(logic::Pending::new());
static ONCE: Mutex<logic::ClickOnce> = Mutex::new(logic::ClickOnce::new());

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// A notice's click: the download opened (main.cjs's n.on('click'): the window shown and focused, kt:openTask sent) —
/// or, the page not listening yet, kept until it asks (kt_task_take). The same click twice (in-process and by its
/// address) opens once.
pub fn clicked(app: &AppHandle, id: &str) {
    if !logic::id_ok(id) {
        return;
    }
    if !ONCE.lock().map(|mut g| g.fresh(id, now_ms())).unwrap_or(true) {
        return;
    }
    crate::desktop::show_main(app);
    let now = match PENDING.lock() {
        Ok(mut g) => g.click(id),
        Err(p) => p.into_inner().click(id),
    };
    if now {
        let _ = app.emit("kt:openTask", id.to_string());
    }
}

/// (The bridge's onOpenTask, once the page subscribes) the clicks kept for it, once; from now on each goes out as the
/// event.
#[tauri::command]
pub async fn kt_task_take() -> Result<Value, String> {
    let ids = match PENDING.lock() {
        Ok(mut g) => g.take(),
        Err(p) => p.into_inner().take(),
    };
    Ok(json!(ids))
}

/// (Self-test) a click kept as at a cold start, before the page listened.
pub fn keep_cold(id: &str) {
    if let Ok(mut g) = PENDING.lock() {
        g.keep_cold(id);
    }
}

/// At start (setup): a portable copy's or bare program's AppUserModelID set (Windows, native-toast); a Mac's notice
/// delegate set (mac-unc).
pub fn at_start(app: &AppHandle) {
    #[cfg(all(windows, feature = "native-toast"))]
    {
        if matches!(crate::update::kind(), kt_core::updatelogic::Kind::Portable | kt_core::updatelogic::Kind::Bare) {
            let _ = crate::wintoast::set_process_app_id();
        }
    }
    #[cfg(all(target_os = "macos", feature = "mac-unc"))]
    crate::macnotice::init(app);
    let _ = app;
}

/// At exit: this run's toasts left in the Action Center re-posted to start this program, or removed (Windows,
/// native-toast — wintoast.rs at_exit).
pub fn at_exit() {
    #[cfg(all(windows, feature = "native-toast"))]
    crate::wintoast::at_exit(APP_ID, link_ours());
}

/// What this build has natively (the self-test's report).
pub fn built() -> Value {
    json!({ "winrt": cfg!(all(windows, feature = "native-toast")), "macUnc": cfg!(all(target_os = "macos", feature = "mac-unc")) })
}

/// Notices with their click and their buttons wired, where this system can (blocking: call it off the main thread) →
/// Ok, or Err(why) and nothing shown. (Who sends them, and when: notices.rs.)
pub fn post(app: &AppHandle, l: &[Notice]) -> Result<(), String> {
    if l.is_empty() {
        return Ok(());
    }
    let r = post_here(app, l);
    match &r {
        Ok(how) => note(&format!("native: {}", how)),
        Err(e) => note(e),
    }
    r.map(|_| ())
}

/// Taken away again: read, played, looked at in the app (`task.*`: all of that kind).
pub fn gone(ids: &[String]) {
    if !ids.is_empty() {
        gone_here(ids);
    }
}

/// (Self-test) one download's notice.
pub fn show(app: &AppHandle, id: &str, title: &str, body: &str) -> Result<(), String> {
    if !logic::id_ok(id) {
        return Err("not a download's id".to_string());
    }
    post(app, &[Notice { id: format!("{}.{}", notes::TASK, id), title: title.to_string(), body: body.to_string(), ..Notice::default() }])
}

#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

/// (Windows) whether the kurokawatools: links open this program (the installer's registration).
#[cfg(windows)]
fn link_ours() -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    let exe = match std::env::current_exe() {
        Ok(e) => e,
        Err(_) => return false,
    };
    Command::new("reg")
        .args(["query", r"HKCU\Software\Classes\kurokawatools\shell\open\command", "/ve"])
        .stdin(Stdio::null())
        .creation_flags(NO_WINDOW)
        .output()
        .map(|out| logic::reg_runs(&String::from_utf8_lossy(&out.stdout), &exe.to_string_lossy()))
        .unwrap_or(false)
}

/// (Windows) this user's registration of the AppUserModelID, once a run and only when missing: its name in the notice.
#[cfg(windows)]
fn ensure_app_id() {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    static DONE: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    DONE.get_or_init(|| {
        let key = format!(r"HKCU\Software\Classes\AppUserModelId\{}", APP_ID);
        let known = Command::new("reg").args(["query", key.as_str(), "/v", "DisplayName"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(NO_WINDOW).status().map(|s| s.success()).unwrap_or(false);
        if !known {
            let _ = Command::new("reg")
                .args(["add", key.as_str(), "/v", "DisplayName", "/t", "REG_SZ", "/d", "Kurokawa Tools", "/f"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(NO_WINDOW)
                .status();
        }
    });
}

#[cfg(windows)]
fn post_here(app: &AppHandle, l: &[Notice]) -> Result<&'static str, String> {
    ensure_app_id();
    // (The original system first: WinRT from Rust, its click in-process — any portable copy too.)
    #[cfg(feature = "native-toast")]
    let native_err = match crate::wintoast::show(app, APP_ID, l) {
        Ok(()) => return Ok("a toast from Rust (WinRT), its click in-process"),
        Err(e) => e,
    };
    #[cfg(not(feature = "native-toast"))]
    let native_err = String::new();
    let _ = app;
    // (Their click and buttons are addresses Windows starts this program with: only where those open this program.)
    if !link_ours() {
        return Err(format!("{}kurokawatools: links do not open this program (a portable copy?)", if native_err.is_empty() { String::new() } else { format!("{}; ", native_err) }));
    }
    let key = crate::notices::key();
    let mut env: Vec<(String, String)> = vec![("KT_TOAST_N".to_string(), l.len().to_string())];
    for (i, n) in l.iter().enumerate() {
        env.push((format!("KT_TOAST_XML{}", i), notes::toast_xml(n, &key, &logic::xml_escape, true)));
        env.push((format!("KT_TOAST_TAG{}", i), format!("{}|{}|{}", notes::group_of(&n.id), notes::tag_of(&n.id), if n.still { "1" } else { "0" })));
    }
    match powershell(env) {
        Ok(()) => Ok("PowerShell's toast, its click by the kurokawatools: address"),
        Err(e) if native_err.is_empty() => Err(e),
        Err(e) => Err(format!("{}; PowerShell: {}", native_err, e)),
    }
}

#[cfg(windows)]
fn gone_here(ids: &[String]) {
    #[cfg(feature = "native-toast")]
    if crate::wintoast::gone(APP_ID, ids).is_ok() {
        return;
    }
    let _ = powershell(vec![("KT_TOAST_GONE".to_string(), ids.iter().map(|x| notes::gone_of(x)).collect::<Vec<_>>().join(";"))]);
}

/// (Windows, the hybrid's way — the fallback) toasts through Windows PowerShell's WinRT, their click a protocol
/// activation of the notice's address.
#[cfg(windows)]
fn powershell(env: Vec<(String, String)>) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    let ps = std::env::var_os("SystemRoot")
        .map(|r| std::path::PathBuf::from(r).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe"))
        .filter(|p| p.is_file())
        .unwrap_or_else(|| std::path::PathBuf::from("powershell.exe"));
    let mut child = Command::new(ps)
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", notes::TOASTS_PS])
        .envs(env)
        .env("KT_TOAST_APP", APP_ID)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(NO_WINDOW)
        .spawn()
        .map_err(|e| e.to_string())?;
    let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
    loop {
        match child.try_wait() {
            Ok(Some(st)) => {
                return match st.code() {
                    Some(0) => Ok(()),
                    Some(3) => Err("this app's notices are off in the system's settings".to_string()),
                    c => Err(format!("the toast was not shown (PowerShell {:?})", c)),
                };
            }
            Ok(None) if std::time::Instant::now() < until => std::thread::sleep(std::time::Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("PowerShell did not answer".to_string());
            }
        }
    }
}

/// Linux notices waiting for their click.
#[cfg(all(target_os = "linux", kt_notify_wait))]
static WAITING: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// (Linux) the system's number of each notice shown, so that its next one takes its place.
#[cfg(all(target_os = "linux", kt_notify_wait))]
static NUMBERS: Mutex<Vec<(String, u32)>> = Mutex::new(Vec::new());

#[cfg(all(target_os = "linux", kt_notify_wait))]
fn post_here(app: &AppHandle, l: &[Notice]) -> Result<&'static str, String> {
    for n in notes::for_plain(l.to_vec()) {
        post_one(app, n)?;
    }
    Ok("a D-Bus notice with its default action")
}

#[cfg(all(target_os = "linux", kt_notify_wait))]
fn post_one(app: &AppHandle, x: Notice) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    if WAITING.load(Ordering::SeqCst) >= logic::MAX_WAITING {
        return Err("too many notices waiting for a click".to_string());
    }
    let label = crate::desktop::label("noticeOpen", "Open");
    let app = app.clone();
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    WAITING.fetch_add(1, Ordering::SeqCst);
    let spawned = std::thread::Builder::new().name("kt-notice".into()).spawn(move || {
        let mut n = notify_rust::Notification::new();
        n.appname("Kurokawa Tools");
        n.summary(&x.title);
        n.body(&notes::body_of(&x));
        n.action("default", &label);
        for (id, text) in x.acts.iter().take(3) {
            n.action(id, text);
        }
        if let Some(old) = NUMBERS.lock().ok().and_then(|g| g.iter().find(|(id, _)| *id == x.id).map(|(_, k)| *k)) {
            n.id(old);
        }
        match n.show() {
            Ok(h) => {
                if let Ok(mut g) = NUMBERS.lock() {
                    g.retain(|(id, _)| *id != x.id);
                    g.push((x.id.clone(), h.id()));
                    let over = g.len().saturating_sub(64);
                    g.drain(..over);
                }
                let _ = tx.send(Ok(()));
                h.wait_for_action(move |a: &str| {
                    if logic::clicked(a) {
                        crate::notices::press(&app, &x.id, "open");
                    } else if x.acts.iter().any(|(id, _)| id == a) {
                        crate::notices::press(&app, &x.id, a);
                    }
                });
            }
            Err(e) => {
                let _ = tx.send(Err(e.to_string()));
            }
        }
        WAITING.fetch_sub(1, Ordering::SeqCst);
    });
    if let Err(e) = spawned {
        WAITING.fetch_sub(1, Ordering::SeqCst);
        return Err(e.to_string());
    }
    match rx.recv_timeout(std::time::Duration::from_secs(10)) {
        Ok(r) => r,
        Err(_) => Err("no notification server answered".to_string()),
    }
}

#[cfg(all(target_os = "linux", not(kt_notify_wait)))]
fn post_here(_app: &AppHandle, _l: &[Notice]) -> Result<&'static str, String> {
    Err("notify-rust's calls not found in this build (kt_notify_wait)".to_string())
}

#[cfg(all(target_os = "macos", feature = "mac-unc"))]
fn post_here(_app: &AppHandle, l: &[Notice]) -> Result<&'static str, String> {
    for n in notes::for_plain(l.to_vec()) {
        crate::macnotice::show(&notes::link(&n.id, "open", &crate::notices::key()), &n.title, &notes::body_of(&n))?;
    }
    Ok("UNUserNotificationCenter, its click by our delegate")
}

#[cfg(not(any(windows, target_os = "linux", all(target_os = "macos", feature = "mac-unc"))))]
fn post_here(_app: &AppHandle, _l: &[Notice]) -> Result<&'static str, String> {
    Err("macOS: a notice's click reaches only a signed app's own delegate — the window's next focus stands in".to_string())
}

/// (Elsewhere a notice leaves by itself; the plugin's own has no way to be taken back.)
#[cfg(not(windows))]
fn gone_here(_ids: &[String]) {}
