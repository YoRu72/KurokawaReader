// The one that sends the app's notices on a computer. The page decides about new chapters, episodes and the rest and
// hands them over (kt_note_show); downloads that ended while its window is not in front are told from here, in the page's
// words, those of a few seconds together. What is pressed goes to the page (kt:note), or waits until it listens.
// Also the clock of the checks: while the app sits in the tray, and after the computer slept, the page is told to look
// (kt:shell «look») — a hidden page's own timers may stand still.
//
// Rules: noticelogic.rs. How each system shows one: notifier.rs.
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::noticelogic::{self as logic, End, Notice, Words};

struct S {
    words: Value,
    key: String,
    /// Pressed before the page listened.
    kept: Vec<Value>,
    listening: bool,
    failing: logic::Failing,
    ended: Vec<End>,
    waiting: bool,
    /// Those shown and not taken away, as far as this run knows.
    stand: HashSet<String>,
}
static S: Mutex<Option<S>> = Mutex::new(None);
fn with<T>(f: impl FnOnce(&mut S) -> T) -> T {
    let mut g = S.lock().unwrap_or_else(|p| p.into_inner());
    f(g.get_or_insert_with(|| S { words: Value::Null, key: crate::lanshare::random_hex(12).unwrap_or_default(), kept: Vec::new(), listening: false, failing: logic::Failing::default(), ended: Vec::new(), waiting: false, stand: HashSet::new() }))
}
fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
fn text(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

/// The secret in the notices' addresses: this program's own and kept, for a notice pressed after a restart.
pub fn key() -> String {
    with(|s| s.key.clone())
}

pub fn at_start(app: &AppHandle) {
    if let Ok(dir) = app.path().app_data_dir() {
        let f = dir.join("notice-key");
        match std::fs::read_to_string(&f).map(|k| k.trim().to_string()) {
            Ok(k) if k.len() >= 16 && k.bytes().all(|b| b.is_ascii_hexdigit()) => with(|s| s.key = k),
            _ => {
                let _ = std::fs::create_dir_all(&dir);
                let _ = std::fs::write(&f, key());
            }
        }
    }
    if let Some(d) = pictures(app) {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            if e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|a| a.as_secs() > 7 * 86400).unwrap_or(false) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let app = app.clone();
    let _ = std::thread::Builder::new().name("kt-look".into()).spawn(move || {
        let (mut last, mut n) = (now_ms(), 0u32);
        loop {
            std::thread::sleep(Duration::from_secs(60));
            let now = now_ms();
            let woke = logic::slept(last, now);
            if woke {
                // (The network is up again a little later.)
                std::thread::sleep(Duration::from_secs(20));
            }
            last = now_ms();
            n += 1;
            if woke || n >= 30 {
                n = 0;
                let _ = app.emit("kt:shell", json!({ "what": "look", "why": if woke { "wake" } else { "timer" } }));
            }
        }
    });
}

/* ---------- what the page hands over ---------- */

fn pictures(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_cache_dir().ok().map(|d| d.join("notices"))
}
/// The page's small picture as a file a toast can show → its address.
fn picture(app: &AppHandle, id: &str, data: &str) -> String {
    let (b, dir) = match (logic::picture(data), pictures(app)) {
        (Some(b), Some(d)) => (b, d),
        _ => return String::new(),
    };
    let f = dir.join(format!("{}.jpg", logic::tag_of(id)));
    if std::fs::create_dir_all(&dir).is_err() || std::fs::write(&f, b).is_err() {
        return String::new();
    }
    tauri::Url::from_file_path(&f).map(|u| u.to_string()).unwrap_or_default()
}
/// The page's batch (src/notify/teller.ts Batch) as notices.
fn batch(app: &AppHandle, b: &Value) -> Vec<Notice> {
    let on = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    let (names, rtl) = with(|s| (s.words.get("names").cloned().unwrap_or(Value::Null), on(&s.words, "rtl")));
    let sum = b.get("sum").filter(|x| x.is_object());
    let one = |n: &Value, still: bool| Notice {
        id: text(n, "id"),
        title: text(n, "title"),
        body: text(n, "text"),
        lines: n.get("lines").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect()).unwrap_or_default(),
        header: text(&names, &text(n, "kind")),
        pic: picture(app, &text(n, "id"), &text(n, "pic")),
        acts: n.get("acts").and_then(|x| x.as_array()).map(|a| a.iter().map(|x| (text(x, "id"), text(x, "label"))).filter(|(i, l)| logic::ACTS.contains(&i.as_str()) && !l.is_empty()).collect()).unwrap_or_default(),
        silent: on(b, "silent"),
        still,
        rtl,
    };
    let mut out: Vec<Notice> = b.get("notes").and_then(|x| x.as_array()).map(|a| a.iter().take(12).map(|n| one(n, sum.is_some() || !on(b, "ring") || !on(n, "ring"))).collect()).unwrap_or_default();
    if let Some(s) = sum {
        out.push(one(s, !on(b, "ring")));
    }
    out.retain(|n| logic::note_ok(&n.id) && !n.title.is_empty());
    out
}
/// Shown the system's own way, else the plugin's (no buttons, no click: the window's next focus stands in for a
/// download's).
fn put(app: &AppHandle, l: Vec<Notice>) {
    if l.is_empty() {
        return;
    }
    with(|s| s.stand.extend(l.iter().map(|n| n.id.clone())));
    if crate::notifier::post(app, &l).is_ok() {
        return;
    }
    use tauri_plugin_notification::NotificationExt;
    for n in logic::for_plain(l) {
        let shown = app.notification().builder().title(&n.title).body(logic::body_of(&n)).show().is_ok();
        if let (true, Some(id)) = (shown, n.id.strip_prefix("task.")) {
            crate::desktop::notice_told(id);
        }
    }
}

#[tauri::command]
pub async fn kt_note_show(app: AppHandle, b: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let l = batch(&app, &b);
        put(&app, l)
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn kt_note_gone(ids: Value) -> Result<(), String> {
    let l: Vec<String> = ids.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect()).unwrap_or_default();
    // (A whole kind: asked for at every visit of the list of downloads, so only when something of it stands.)
    let l = with(|s| {
        let l: Vec<String> = l.into_iter().filter(|x| x.strip_suffix('*').map(|k| s.stand.iter().any(|y| y.starts_with(k))).unwrap_or_else(|| logic::note_ok(x))).collect();
        s.stand.retain(|y| !l.iter().any(|x| x == y || x.strip_suffix('*').map(|k| y.starts_with(k)).unwrap_or(false)));
        l
    });
    tauri::async_runtime::spawn_blocking(move || crate::notifier::gone(&l)).await.map_err(|e| e.to_string())
}
/// The words and the choices, in the page's language.
#[tauri::command]
pub async fn kt_note_words(o: Value) -> Result<(), String> {
    with(|s| s.words = o);
    Ok(())
}
/// What was pressed before the page listened; from now on each press goes out as the event.
#[tauri::command]
pub async fn kt_note_take() -> Result<Value, String> {
    Ok(with(|s| {
        s.listening = true;
        json!(std::mem::take(&mut s.kept))
    }))
}

/* ---------- pressed ---------- */

pub fn press(app: &AppHandle, id: &str, act: &str) {
    if !logic::note_ok(id) || !logic::ACTS.contains(&act) {
        return;
    }
    with(|s| s.stand.remove(id));
    // (A download itself: as before, by its own event.)
    if let (Some(t), "open") = (id.strip_prefix("task.").filter(|t| !t.starts_with("sum-")), act) {
        return crate::notifier::clicked(app, t);
    }
    if !logic::in_place(id, act) {
        crate::desktop::show_main(app);
    }
    let x = json!({ "id": id, "act": act, "at": now_ms() });
    let now = with(|s| {
        if !s.listening {
            s.kept.push(x.clone());
            let over = s.kept.len().saturating_sub(16);
            s.kept.drain(..over);
        }
        s.listening
    });
    if now {
        let _ = app.emit("kt:note", x);
    }
}
/// An address the system hands over → whether it was a notice's (pressed, or refused: never a link for the page).
pub fn address(app: &AppHandle, a: &str) -> bool {
    if !logic::is_link(a) {
        return false;
    }
    if let Some((id, act)) = logic::pressed(a, &key()) {
        press(app, &id, &act);
    }
    true
}
/// A second launch that only pressed a button whose work needs no window.
pub fn in_place(args: &[String]) -> bool {
    let k = key();
    !args.is_empty() && args.iter().all(|a| logic::pressed(a, &k).map(|(id, act)| logic::in_place(&id, &act)).unwrap_or(false))
}

/* ---------- downloads that ended ---------- */

/// Each list of downloads, with those desktop.rs saw finishing in it: (id, name, size).
pub fn tasks(app: &AppHandle, tasks: &Value, done: &[(String, String, String)]) {
    let mark = |x: &Value, k: &str| x.get("meta").and_then(|m| m.get(k)).and_then(|n| n.as_bool()).unwrap_or(false);
    let list: Vec<(String, String, String, String, bool)> = tasks
        .as_array()
        .map(|a| a.iter().map(|x| (text(x, "id"), text(x, "name"), text(x, "state"), text(x, "error").lines().next().unwrap_or("").chars().take(120).collect(), mark(x, "streamMade") || mark(x, "prefetched"))).collect())
        .unwrap_or_default();
    let mut l: Vec<End> = done.iter().map(|(id, name, size)| End { id: id.clone(), name: name.clone(), ok: true, why: size.clone() }).collect();
    l.extend(with(|s| s.failing.step(&list)));
    // (In front of the person the page says it; a kind that is switched off is not said.)
    let off = with(|s| s.words.get("off").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect::<Vec<_>>()).unwrap_or_default());
    let here = logic::Here { front: app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false), busy: false, looking: false, access: true, daily: false };
    l.retain(|x| {
        let kind = if x.ok { "done" } else { "failed" };
        logic::where_to(kind, &here, off.iter().any(|k| k == kind), false) == "system"
    });
    if l.is_empty() {
        return;
    }
    let begin = with(|s| {
        s.ended.extend(l);
        !std::mem::replace(&mut s.waiting, true)
    });
    if !begin {
        return;
    }
    let app = app.clone();
    let _ = std::thread::Builder::new().name("kt-notify".into()).spawn(move || {
        // (Shorter than the three seconds after which «quit when all is done» ends the program.)
        std::thread::sleep(Duration::from_secs(2));
        // (Nothing over a film: until its full screen ends.)
        while app.get_webview_window("main").and_then(|w| w.is_fullscreen().ok()).unwrap_or(false) {
            std::thread::sleep(Duration::from_secs(5));
        }
        let (l, w) = with(|s| {
            s.waiting = false;
            (std::mem::take(&mut s.ended), words(&s.words))
        });
        put(&app, logic::ended(&l, &w));
    });
}
fn words(v: &Value) -> Words {
    let (w, n) = (v.get("words").cloned().unwrap_or(Value::Null), v.get("names").cloned().unwrap_or(Value::Null));
    let say = |o: &Value, k: &str, en: &str| Some(text(o, k)).filter(|s| !s.is_empty()).unwrap_or_else(|| en.to_string());
    let on = |k: &str| v.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    let q = v.get("quiet").cloned().unwrap_or(Value::Null);
    let num = |k: &str| q.get(k).and_then(|x| x.as_u64()).unwrap_or(0) as u32;
    // (The page says how far its clock is from the world's.)
    let minute = ((now_ms() / 60_000) as i64 + v.get("tz").and_then(|x| x.as_i64()).unwrap_or(0)).rem_euclid(1440) as u32;
    Words {
        done_one: say(&w, "doneOne", "Download finished"),
        done_n: say(&w, "doneN", "Finished downloads: {n}"),
        fail_one: say(&w, "failOne", "Download failed"),
        fail_n: say(&w, "failN", "Failed downloads: {n}"),
        more: say(&w, "more", "and {n} more"),
        folder: say(&w, "folder", "Open folder"),
        again: say(&w, "again", "Retry"),
        names: (say(&n, "done", "Finished downloads"), say(&n, "failed", "Failed downloads")),
        hide: on("hide"),
        silent: logic::is_quiet(q.get("on").and_then(|x| x.as_bool()).unwrap_or(false), num("from"), num("to"), minute),
        rtl: on("rtl"),
    }
}
