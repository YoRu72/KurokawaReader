// What the video queue does when a job fails (kt-core videonext.rs has the table, the phone's KtEngine.java does the
// same): read the page again, a newer yt-dlp, the one that worked, a gentler pace, a shorter name, the video without
// its extras; wait for a connection; stop a site that asked to slow down until its time, then one alone; pause all
// while the disk is full. And the jobs that ran when the app was ended, gone on with when the setting says so.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Map, Value};

use kt_core::videonext::{self as vn, Tried};

use crate::vtjobs::{first_file, get, id_of, push, s_of, set_meta, Jobs};
use crate::vtools::{self, now_ms};
use crate::{filecmds, vtkeep};

/// The speed one video may take, bytes a second (0: none): the videos' own setting, and the limit over all downloads.
static LIMIT: AtomicU64 = AtomicU64::new(0);
static LIMIT_ALL: AtomicU64 = AtomicU64::new(0);
/// The self-test's own network, off (its made-up sites are nowhere to be reached).
pub static NET_DOWN: AtomicBool = AtomicBool::new(false);
static CONTINUED: AtomicBool = AtomicBool::new(false);
/// The room a full disk must have again before the jobs it stopped go on.
const ROOM: u64 = 200 * 1024 * 1024;

pub fn set_limits(all: u64) {
    LIMIT_ALL.store(all, Ordering::SeqCst);
}
/// kt:configure's part for videos: videoLimit, ytChannel, continueAfterKill.
pub fn configure(o: &Value) {
    if let Some(n) = o.get("videoLimit").and_then(|v| v.as_f64()) {
        LIMIT.store(n.max(0.0) as u64, Ordering::SeqCst);
    }
    if let Some(c) = o.get("ytChannel").and_then(|v| v.as_str()) {
        vtools::set_channel(c);
    }
    if let Some(on) = o.get("continueAfterKill").and_then(|v| v.as_bool()) {
        continue_all(on);
    }
}
/// The jobs the app's end cut, once a start: gone on with, or left paused and offered.
fn continue_all(on: bool) {
    if CONTINUED.swap(true, Ordering::SeqCst) || !on {
        return;
    }
    if let Some(j) = get() {
        let ids: Vec<String> = j.lock().tasks.iter().filter(|t| t.get("meta").and_then(|m| m.get("interrupted")).is_some() && s_of(t, "state").as_deref() == Some("paused")).map(|t| id_of(t).to_string()).collect();
        for id in ids {
            // (Not those an earlier Kurokawa Tools runs now.)
            if !crate::ownerlock::resume_refused(&id) {
                j.go(&id);
            }
        }
    }
}
/// (The self-test starts the list again as after the app was ended.)
pub fn forget_continued() {
    CONTINUED.store(false, Ordering::SeqCst);
}

/// What a run is given besides the page's list: the steps tried before, and the speed allowed (one piece at a time
/// then: each piece's connection would take the whole of it).
pub fn extra_args(meta: &Value) -> Vec<String> {
    let (a, b) = (LIMIT.load(Ordering::SeqCst), LIMIT_ALL.load(Ordering::SeqCst));
    let lim = if a == 0 { b } else if b == 0 { a } else { a.min(b) };
    let mut out: Vec<String> = Vec::new();
    if lim > 0 {
        out.extend(["--limit-rate".to_string(), lim.to_string(), "-N".into(), "1".into()]);
    }
    out.extend(s_of(meta, "stepArgs").unwrap_or_default().split_whitespace().map(|x| x.to_string()));
    out
}
/// The person asks again: everything may be tried anew.
fn forget_tried(m: &mut Map<String, Value>) {
    for k in ["tried", "stepArgs", "healed", "wentBack", "noInfo", "interrupted"] {
        set_meta(m, k, None);
    }
}
fn tried_of(t: &Value) -> Tried {
    Tried::parse(&t.get("meta").and_then(|m| s_of(m, "tried")).unwrap_or_default())
}
pub fn site_of(t: &Value) -> String {
    vn::site_of(t.get("source").and_then(|s| s.get("url")).and_then(|u| u.as_str()).unwrap_or(""))
}
fn waits(m: &mut Map<String, Value>, why: Option<(&str, u64)>) {
    match why {
        Some((w, at)) => {
            m.insert("retryWhy".into(), json!(w));
            m.insert("retryAt".into(), json!(at));
        }
        None => {
            m.remove("retryWhy");
            m.remove("retryAt");
        }
    }
}
/// Whether the site can be reached: its name found and a connection made.
fn reachable(url: &str) -> bool {
    use std::net::ToSocketAddrs;
    if vtools::selftest_run() {
        return !NET_DOWN.load(Ordering::SeqCst);
    }
    let host = url.split("://").nth(1).unwrap_or(url).split(['/', '?', '#']).next().unwrap_or("").rsplit('@').next().unwrap_or("").to_string();
    let at = if host.contains(':') { host } else { format!("{}:443", host) };
    at.to_socket_addrs().map(|a| a.into_iter().take(4).any(|x| std::net::TcpStream::connect_timeout(&x, Duration::from_secs(4)).is_ok())).unwrap_or(false)
}

/// aria2's running downloads paused → their ids.
fn pause_engine() -> Vec<String> {
    let Some(e) = crate::engine::get().filter(|e| e.available()) else { return Vec::new() };
    let list = e.list().unwrap_or_else(|_| e.last());
    let moving = |t: &Value| matches!(s_of(t, "state").as_deref(), Some("downloading") | Some("queued"));
    list.as_array().into_iter().flatten().filter(|t| moving(t)).map(|t| id_of(t).to_string()).filter(|id| e.pause(id).is_ok()).collect()
}

/// What a job's run ended with, for the table.
pub struct Fault {
    pub err: String,
    /// The yt-dlp it ran with (None: the user's own).
    pub ran: Option<String>,
    pub started: u64,
    /// The page read before was used, not asked again.
    pub saved: bool,
}

impl Jobs {
    /// Started without waiting for it.
    pub fn go(self: &Arc<Self>, id: &str) {
        let (j, id) = (self.clone(), id.to_string());
        tauri::async_runtime::spawn(async move { j.start(&id).await });
    }
    /// A run ended in a fault: what is next is found out without waiting for it.
    pub fn faulted(self: &Arc<Self>, id: &str, f: Fault) {
        tauri::async_runtime::spawn(self.clone().after_fault(id.to_string(), f));
    }
    fn wanted(&self, id: &str) -> bool {
        self.task(id).and_then(|t| s_of(&t, "state")).as_deref() == Some("downloading")
    }
    /// «Try again» or «Resume» by the person: tried anew, the site asked at once, a full disk looked at again.
    pub fn asked(self: &Arc<Self>, id: &str) {
        let Some(t) = self.task(id) else { return };
        self.edit(id, forget_tried);
        self.lock().gate.now(&site_of(&t));
        if s_of(&t, "heldBy").as_deref() == Some("space") && filecmds::free_space(Path::new(&s_of(&t, "dir").unwrap_or_default())) > ROOM {
            self.room_again();
        }
    }
    /// Whether its site lets `id` start now; else it waits «queued», with the time it is tried again.
    pub fn site_lets(self: &Arc<Self>, id: &str) -> bool {
        let Some(t) = self.task(id) else { return true };
        let at = self.lock().gate.ask(&site_of(&t), id, now_ms());
        match at {
            None => {
                self.edit(id, |m| waits(m, None));
                true
            }
            Some(at) => {
                self.edit(id, |m| {
                    m.insert("state".into(), json!("queued"));
                    m.insert("downSpeed".into(), json!(0));
                    waits(m, if at > 0 { Some(("limited", at)) } else { None });
                });
                if at > 0 {
                    self.wake(at);
                }
                false
            }
        }
    }
    /// The queue looked at again at `at`, once whoever asks.
    fn wake(self: &Arc<Self>, at: u64) {
        {
            let mut g = self.lock();
            if g.wake_at > now_ms() && g.wake_at <= at {
                return;
            }
            g.wake_at = at;
        }
        let j = self.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(at.saturating_sub(now_ms()) + 500));
            j.pump();
        });
    }
    /// `id` got something from its site: the others of a site that was paused go on.
    pub fn got_through(self: &Arc<Self>, id: &str, site: &str) {
        let opened = self.lock().gate.through(site, id, now_ms());
        if opened {
            for t in self.lock().tasks.iter_mut() {
                if s_of(t, "state").as_deref() == Some("queued") && site_of(t) == site {
                    if let Value::Object(m) = t {
                        waits(m, None);
                    }
                }
            }
            self.pump();
        }
    }
    fn fail(self: &Arc<Self>, id: &str, err: &str) {
        self.lock().gate.ended(id);
        self.edit(id, |m| {
            m.insert("state".into(), json!("failed"));
            m.insert("error".into(), json!(err));
            m.insert("downSpeed".into(), json!(0));
            waits(m, None);
        });
        self.save();
        push(&self.app);
        self.pump();
    }

    /// A run failed while it was still wanted: the next step of the table. The first reason met is what is told in the
    /// end (`meta.firstError`), not that of the last thing tried.
    async fn after_fault(self: Arc<Self>, id: String, f: Fault) {
        let Some(t) = self.task(&id) else { return };
        let (kind, site) = (vn::kind(&f.err), site_of(&t));
        let mut tried = tried_of(&t);
        let first = t.get("meta").and_then(|m| s_of(m, "firstError")).unwrap_or_else(|| f.err.clone());
        let no_retry = t.get("meta").and_then(|m| m.get("noRetry")).and_then(|v| v.as_bool()).unwrap_or(false);
        tried.saved = f.saved;
        tried.can_update = vtools::is_managed();
        loop {
            tried.can_back = vtools::is_managed() && vtools::blocking(vtkeep::can_back).await.unwrap_or(false);
            let step = vn::next(kind, &tried);
            let mut keep_first = Some(first.clone());
            let mut healed: Option<(&str, String)> = None;
            let mut at: Option<(&str, u64)> = None;
            match step {
                "read" => tried.read = true,
                "slower" => tried.slower = true,
                "short" => tried.short = true,
                "plain" => tried.plain = true,
                "update" => {
                    tried.update = true;
                    self.edit(&id, |m| {
                        m.insert("detail".into(), json!("yt-dlp update"));
                    });
                    push(&self.app);
                    // (Another job brought the newer one while this one still ran with the old: that is the update.)
                    let mut now = vtkeep::state().current;
                    if now.is_empty() || f.ran.as_deref().map(|r| !kt_core::videokeep::older(r, &now)).unwrap_or(true) {
                        now = match vtools::update(true, kind == "changed").await {
                            Ok(v) => s_of(&v, "version").unwrap_or_default(),
                            Err(_) => String::new(),
                        };
                    }
                    if now.is_empty() || f.ran.as_deref() == Some(now.as_str()) {
                        continue;
                    }
                    healed = Some(("healed", now));
                    keep_first = None;
                }
                "back" => {
                    tried.back = true;
                    let ran = f.ran.clone().unwrap_or_default();
                    let went = if kind == "engine" {
                        vtools::blocking(move || vtkeep::broken(&ran)).await.unwrap_or(false)
                    } else {
                        vtools::blocking(vtkeep::suspect).await.unwrap_or(false)
                    };
                    if !went {
                        continue;
                    }
                    if kind != "engine" {
                        self.lock().trial = Some(id.clone());
                    }
                    healed = Some(("wentBack", vtkeep::state().current));
                    keep_first = None;
                }
                "wait" if !no_retry => {
                    let url = t.get("source").and_then(|s| s.get("url")).and_then(|u| u.as_str()).unwrap_or("").to_string();
                    if !self.wait_net(&id, &url, &mut tried).await {
                        return;
                    }
                }
                "pause" if !no_retry => {
                    tried.limited += 1;
                    let until = self.lock().gate.limited(&site, &id, f.started, now_ms(), &f.err);
                    at = Some(("limited", until));
                }
                "disk" => {
                    self.no_room(&id);
                    return;
                }
                _ => {
                    // (The extras failed twice, but the video itself is whole: kept.)
                    if kind == "after" && self.keep_whole(&id) {
                        return;
                    }
                    let told = if kind == "person" || kind == "never" { &f.err } else { &first };
                    self.edit(&id, |m| set_meta(m, "firstError", None));
                    self.fail(&id, told);
                    return;
                }
            }
            if !self.wanted(&id) {
                return;
            }
            let more = vn::step_args(step, &f.err).join(" ");
            self.edit(&id, |m| {
                if step == "read" {
                    set_meta(m, "noInfo", Some(json!(true)));
                }
                if !more.is_empty() {
                    let was = m.get("meta").and_then(|x| s_of(x, "stepArgs")).unwrap_or_default();
                    set_meta(m, "stepArgs", Some(json!(format!("{} {}", was, more).trim())));
                }
                if let Some((k, v)) = &healed {
                    set_meta(m, k, Some(json!(v)));
                }
                set_meta(m, "firstError", keep_first.map(|e| json!(e)).filter(|_| at.is_none() && step != "wait"));
                set_meta(m, "tried", Some(json!(tried.text())).filter(|_| !tried.text().is_empty()));
            });
            if let Some((why, until)) = at {
                for o in self.lock().tasks.iter_mut() {
                    if (id_of(o) == id || s_of(o, "state").as_deref() == Some("queued")) && site_of(o) == site {
                        if let Value::Object(m) = o {
                            m.insert("state".into(), json!("queued"));
                            m.insert("downSpeed".into(), json!(0));
                            waits(m, Some((why, until)));
                        }
                    }
                }
                self.wake(until);
                self.save();
                push(&self.app);
                self.pump();
                return;
            }
            self.save();
            self.start(&id).await;
            return;
        }
    }

    /// The connection lost: waited for, its place in the queue kept → whether the job is still wanted. While the site
    /// cannot be reached nothing is counted; reached and cut again, after a while longer each time.
    async fn wait_net(self: &Arc<Self>, id: &str, url: &str, tried: &mut Tried) -> bool {
        self.lock().procs.insert(id.to_string(), 0);
        let (j, id2, url2, n) = (self.clone(), id.to_string(), url.to_string(), tried.net);
        let counted = vtools::blocking(move || {
            let here = reachable(&url2);
            let until = now_ms() + if here { vn::net_wait_ms(n) } else { vn::net_wait_ms(5) };
            j.edit(&id2, |m| {
                m.insert("downSpeed".into(), json!(0));
                waits(m, Some((if here { "net" } else { "offline" }, until)));
            });
            push(&j.app);
            // (Tried anyway every five minutes: behind a proxy the site is never reached from here.)
            let mut look = now_ms() + 5_000;
            while now_ms() < until && j.wanted(&id2) {
                std::thread::sleep(Duration::from_millis(250));
                if !here && now_ms() > look {
                    if reachable(&url2) {
                        break;
                    }
                    look = now_ms() + 5_000;
                }
            }
            here
        })
        .await
        .unwrap_or(true);
        if counted {
            tried.net += 1;
        }
        self.lock().procs.remove(id);
        self.edit(id, |m| waits(m, None));
        // (Paused meanwhile, and perhaps resumed.)
        if self.lock().again.remove(id) {
            self.go(id);
            return false;
        }
        let on = self.wanted(id);
        if !on {
            self.pump();
        }
        on
    }

    /// The disk is full: every download waits, and goes on by itself once there is room for the one that met it.
    fn no_room(self: &Arc<Self>, id: &str) {
        let Some(t) = self.task(id) else { return };
        let dir = PathBuf::from(s_of(&t, "dir").unwrap_or_default());
        let left = |k: &str| t.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0) as u64;
        let need = ROOM.max(left("total").saturating_sub(left("done")) + ROOM / 4);
        let ids: Vec<String> = self.lock().tasks.iter().filter(|o| id_of(o) == id || matches!(s_of(o, "state").as_deref(), Some("downloading") | Some("queued"))).map(|o| id_of(o).to_string()).collect();
        for o in &ids {
            self.edit(o, |m| {
                m.insert("state".into(), json!("paused"));
                m.insert("heldBy".into(), json!("space"));
                m.insert("downSpeed".into(), json!(0));
                waits(m, None);
            });
            self.stop_proc(o);
            self.lock().gate.ended(o);
        }
        self.save();
        push(&self.app);
        let (j, id) = (self.clone(), id.to_string());
        std::thread::spawn(move || {
            let held = pause_engine();
            while j.task(&id).and_then(|t| s_of(&t, "heldBy")).as_deref() == Some("space") {
                std::thread::sleep(Duration::from_secs(if vtools::selftest_run() { 1 } else { 15 }));
                if filecmds::free_space(&dir) > need {
                    j.room_again();
                }
            }
            if let Some(e) = crate::engine::get() {
                for id in held {
                    let _ = e.resume(&id);
                }
            }
        });
    }
    fn room_again(self: &Arc<Self>) {
        let ids: Vec<String> = self.lock().tasks.iter().filter(|t| s_of(t, "heldBy").as_deref() == Some("space")).map(|t| id_of(t).to_string()).collect();
        for id in &ids {
            self.edit(id, |m| {
                m.remove("heldBy");
                m.insert("state".into(), json!("queued"));
            });
        }
        self.pump();
    }
    /// The extras failed, the video is whole on the disk: the job is done, and says what it lacks.
    fn keep_whole(self: &Arc<Self>, id: &str) -> bool {
        let Some(t) = self.task(id) else { return false };
        let p = Path::new(&s_of(&t, "dir").unwrap_or_default()).join(first_file(&t));
        let size = std::fs::metadata(&p).ok().filter(|m| m.is_file()).map(|m| m.len()).unwrap_or(0);
        if size == 0 || first_file(&t).is_empty() || PathBuf::from(format!("{}.part", p.to_string_lossy())).exists() {
            return false;
        }
        self.edit(id, |m| {
            m.insert("state".into(), json!("done"));
            m.insert("total".into(), json!(size));
            m.insert("done".into(), json!(size));
            m.insert("downSpeed".into(), json!(0));
            m.insert("doneAt".into(), json!(now_ms()));
            forget_tried(m);
            set_meta(m, "firstError", None);
            set_meta(m, "extrasMissed", Some(json!(true)));
        });
        self.lock().gate.ended(id);
        self.save();
        push(&self.app);
        self.pump();
        true
    }
    /// A job ended well: its yt-dlp works, its site lets the others go on, nothing tried is kept.
    pub fn ended_well(self: &Arc<Self>, id: &str, ran: Option<&str>) {
        if let Some(v) = ran {
            vtkeep::works(v);
        }
        let Some(t) = self.task(id) else { return };
        self.got_through(id, &site_of(&t));
        let plain = tried_of(&t).plain;
        self.edit(id, |m| {
            for k in ["tried", "stepArgs", "firstError", "interrupted"] {
                set_meta(m, k, None);
            }
            set_meta(m, "extrasMissed", if plain { Some(json!(true)) } else { None });
        });
    }
}
