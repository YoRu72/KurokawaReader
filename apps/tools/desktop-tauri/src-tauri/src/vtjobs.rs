// Stage P5: the video jobs (desktop/ytdlp.cjs VideoJobs) — each a task like aria2's, of kind «video», run by yt-dlp
// with its progress read from the progress template (kt-core's LineReader), listed after aria2's downloads in kt:list
// and the kt:tasks event (main.cjs allTasks), kept in <app data>/video-jobs.json (one running when the app ended
// comes back paused). kt:add with `o.video`, and kt:pause / kt:resume / kt:remove / kt:open for a video task's id,
// come here (commands.rs). The page is told at most every 400 ms, and at once when the phase changes.
// Differences from Electron: pause and remove end yt-dlp's whole tree (its ffmpeg too), not yt-dlp alone. What happens
// when a job fails is vtnext.rs's.
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter};

use kt_core::videofiles as vf;
use kt_core::videonext as vn;
use kt_core::videotools as vt;

use crate::vtools::{self, now_ms};
use crate::{vtkeep, vtnext, vtproc};

pub struct Jobs {
    /// (None in the tests, which run without a window.)
    pub app: Option<AppHandle>,
    path: PathBuf,
    st: Mutex<State>,
}
#[derive(Default)]
pub struct State {
    /// The tasks in the order they were added.
    pub tasks: Vec<Value>,
    pub procs: HashMap<String, u32>,
    /// Resumed while its last run was still ending: started again once it has.
    pub again: HashSet<String>,
    /// The sites that asked to slow down, and when the queue is next looked at for them (vtnext.rs).
    pub gate: vn::Gate,
    pub wake_at: u64,
    /// The job that tries the last good yt-dlp in place of a newer one (vtkeep.rs suspect).
    pub trial: Option<String>,
}
/// The app is ending: a job whose program is ended with it is not one that failed.
static ENDING: AtomicBool = AtomicBool::new(false);

static JOBS: OnceLock<Arc<Jobs>> = OnceLock::new();
static SEQ: AtomicU64 = AtomicU64::new(0);
/// Between two subtitle languages: sites limit these first.
const SUBS_PAUSE_MS: u64 = 2500;
/// aria2's list as last pushed (main.cjs lastAria), so a video's change goes out with it.
static ARIA: Mutex<Option<Value>> = Mutex::new(None);
/// One push at a time: the list is read and sent under it, so an older list never overtakes a newer one.
static EMIT: Mutex<()> = Mutex::new(());
/// At most this many run at once (Settings → Downloads «Simultaneous video downloads», kt:configure maxVideo); the
/// rest wait «queued», oldest first (kt-core queue_pick).
static MAX: AtomicUsize = AtomicUsize::new(3);
pub fn set_max(n: usize) {
    MAX.store(n.clamp(1, 10), Ordering::SeqCst);
    if let Some(j) = get() {
        j.pump();
    }
}

/// The list as it was kept: a job that ran or waited when the app ended is paused and marked (`meta.interrupted`),
/// and goes on by itself when the setting says so (vtnext.rs continue_all).
fn kept(path: &Path) -> Vec<Value> {
    let mut xs = match std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
        Some(Value::Array(xs)) => xs,
        _ => return Vec::new(),
    };
    for x in &mut xs {
        if let Value::Object(m) = x {
            let s = m.get("state").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if s == "downloading" || s == "queued" || m.contains_key("heldBy") {
                m.insert("state".into(), json!("paused"));
                set_meta(m, "interrupted", Some(json!(true)));
            }
            for k in ["heldBy", "retryAt", "retryWhy"] {
                m.remove(k);
            }
            set_meta(m, "subsTrying", None);
        }
    }
    xs
}
/// The self-test's «the app was ended and started again»: every program ended, the list read back from the disk.
pub fn reopen() {
    if let Some(j) = get() {
        ENDING.store(true, Ordering::SeqCst);
        stop_all();
        let until = Instant::now() + Duration::from_secs(10);
        while !j.lock().procs.is_empty() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        let tasks = kept(&j.path);
        *j.lock() = State { tasks, ..State::default() };
        ENDING.store(false, Ordering::SeqCst);
        vtnext::forget_continued();
        push(&j.app);
    }
}

pub fn init(app: &AppHandle) {
    let path = vtools::dirs().data.join("video-jobs.json");
    let st = State { tasks: kept(&path), ..State::default() };
    let _ = JOBS.set(Arc::new(Jobs { app: Some(app.clone()), path, st: Mutex::new(st) }));
    // (Off the start: a folder on a drive that sleeps would hold it up.)
    std::thread::spawn(find_moved);
}
/// The videos an earlier version saved in their list's folder and named without it: found again (kt-core moved_to).
fn find_moved() {
    let j = match get() {
        Some(j) => j,
        None => return,
    };
    let mut any = false;
    for t in list() {
        let (dir, name) = (s_of(&t, "dir").unwrap_or_default(), first_file(&t));
        if dir.is_empty() || name.is_empty() || s_of(&t, "state").as_deref() != Some("done") {
            continue;
        }
        let args = job_meta(t.get("meta").unwrap_or(&Value::Null)).args.unwrap_or_default();
        let base = PathBuf::from(&dir);
        let dirs = || std::fs::read_dir(&base).map(|rd| rd.flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
        if let Some(p) = vf::moved_to(&name, &args, &|x| base.join(x).is_file(), &dirs) {
            any |= j.edit(id_of(&t), |m| set_path(m, &p));
        }
    }
    if any {
        j.save();
        push(&j.app);
    }
}
/// A task's file, relative to its folder («» when not known yet).
pub fn first_file(t: &Value) -> String {
    t.get("files").and_then(|f| f.get(0)).and_then(|f| f.get("path").or_else(|| f.get("name"))).and_then(|p| p.as_str()).unwrap_or("").to_string()
}
fn set_path(m: &mut Map<String, Value>, p: &str) {
    if let Some(Value::Object(f)) = m.get_mut("files").and_then(|f| f.get_mut(0)) {
        f.insert("path".into(), json!(p));
    }
}
/// A list of names in a task's meta.
fn names_in(meta: Option<&Value>, k: &str) -> Vec<String> {
    meta.and_then(|m| m.get(k)).and_then(|v| v.as_array()).map(|xs| xs.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect()).unwrap_or_default()
}
fn folder_names(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir).map(|rd| rd.flatten().filter(|e| !e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default()
}

pub fn get() -> Option<Arc<Jobs>> {
    JOBS.get().cloned()
}

pub fn id_of(t: &Value) -> &str {
    t.get("id").and_then(|v| v.as_str()).unwrap_or("")
}

/// Whether `id` is a video task (main.cjs isVideoId).
pub fn has(id: &str) -> bool {
    id.starts_with('v') && get().map(|j| j.lock().tasks.iter().any(|t| id_of(t) == id)).unwrap_or(false)
}

/// The video tasks.
pub fn list() -> Vec<Value> {
    get().map(|j| j.lock().tasks.clone()).unwrap_or_default()
}

/// aria2's list followed by the video tasks (main.cjs allTasks).
pub fn merged(aria: Value) -> Value {
    let mut all = match aria {
        Value::Array(xs) => xs,
        _ => Vec::new(),
    };
    all.extend(list());
    Value::Array(all)
}

/// The engine's push (engine.rs): aria2's list kept, and sent with the video tasks.
pub fn emit_tasks(app: &AppHandle, aria: Value) {
    let _g = EMIT.lock();
    if let Ok(mut a) = ARIA.lock() {
        *a = Some(aria.clone());
    }
    let all = merged(aria);
    let _ = app.emit("kt:tasks", all.clone());
    // (Stage P6: the taskbar, keep-awake, when done, the tray, notices — main.cjs's onDesktopTasks, given allTasks().
    // Under EMIT, as push_now's, so the two never reach it out of order.)
    crate::desktop::on_tasks(app, &all);
}

/// A video task changed: the whole list sent.
/// The video jobs' pushes: a transition (a phase, a state, an error, a file's name, a queue place) goes out at once;
/// progress numbers at most four times a second, merged (kt-core PushGate) — five jobs each telling every 400 ms sent
/// the whole list up to a dozen times a second, and no phase is ever lost to the merging.
static GATE: Mutex<vt::PushGate> = Mutex::new(vt::PushGate { last_ms: None, pending: false });
const EVERY_MS: u64 = 250;
fn gate() -> std::sync::MutexGuard<'static, vt::PushGate> {
    match GATE.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    }
}
/// A transition: sent now.
pub fn push(app: &Option<AppHandle>) {
    let _ = gate().offer(true, now_ms(), EVERY_MS);
    push_now(app);
}
/// Progress only: sent now, or merged into one push a moment later.
pub fn push_progress(app: &Option<AppHandle>) {
    let action = gate().offer(false, now_ms(), EVERY_MS);
    match action {
        vt::PushAction::Now => push_now(app),
        vt::PushAction::Merged => {}
        vt::PushAction::After(ms) => {
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(ms));
                if gate().fire(now_ms()) {
                    push_now(&app);
                }
            });
        }
    }
}
fn push_now(app: &Option<AppHandle>) {
    let Some(app) = app else { return };
    let _g = EMIT.lock();
    let aria = ARIA.lock().ok().and_then(|a| a.clone()).unwrap_or(Value::Array(Vec::new()));
    let all = merged(aria);
    let _ = app.emit("kt:tasks", all.clone());
    // (A video job alone moving — aria2's list unchanged, or aria2 down — still keeps the computer awake, moves the
    // taskbar, ends in «when all done» and its notice; the engine's pass calls this only when aria2's list changes.)
    crate::desktop::on_tasks(app, &all);
}

fn set(m: &mut Map<String, Value>, k: &str, v: Option<Value>) {
    match v {
        Some(Value::Null) | None => {
            m.remove(k);
        }
        Some(x) => {
            m.insert(k.to_string(), x);
        }
    }
}
pub fn s_of(o: &Value, k: &str) -> Option<String> {
    match o.get(k) {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(Value::Bool(b)) => Some(b.to_string()),
        _ => None,
    }
}
fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|x| x != 0.0 && !x.is_nan()).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}
fn num(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(0.0),
        Some(Value::Bool(true)) => 1.0,
        _ => 0.0,
    }
}

/// A task's settings for kt-core's argument lists (ytdlp.cjs reads `t.meta`).
fn job_meta(m: &Value) -> vt::JobMeta {
    let args = match m.get("args") {
        Some(Value::Array(xs)) => Some(xs.iter().map(|x| match x {
            Value::String(s) => s.clone(),
            // (A non-string in the list: vetArgs refuses the list — a NUL makes kt-core refuse it too.)
            _ => "\0".to_string(),
        }).collect()),
        _ => None,
    };
    let headers = match m.get("headers") {
        Some(Value::Object(h)) => h.iter().map(|(k, v)| (k.clone(), match v {
            Value::String(s) => s.clone(),
            Value::Null => String::new(),
            other => other.to_string(),
        })).collect(),
        _ => Vec::new(),
    };
    vt::JobMeta {
        args,
        audio_only: truthy(m.get("audioOnly")),
        format: s_of(m, "format"),
        container: s_of(m, "container"),
        subs: s_of(m, "subs"),
        bilingual: truthy(m.get("bilingual")),
        embed_thumb: truthy(m.get("embedThumb")),
        info_json: truthy(m.get("infoJson")),
        comments: truthy(m.get("comments")),
        live_chat: truthy(m.get("liveChat")),
        cover: truthy(m.get("cover")),
        embed_meta: m.get("embedMeta") != Some(&Value::Bool(false)),
        sponsor_mode: s_of(m, "sponsorMode"),
        sponsorblock: truthy(m.get("sponsorblock")),
        sponsor_cats: s_of(m, "sponsorCats"),
        cookies_from_browser: s_of(m, "cookiesFromBrowser"),
        chapters: truthy(m.get("chapters")),
        section: s_of(m, "section"),
        chapter_match: s_of(m, "chapterMatch"),
        split_chapters: truthy(m.get("splitChapters")),
        headers,
        out_name: s_of(m, "outName"),
        template: s_of(m, "template"),
        playlist_index: s_of(m, "playlistIndex"),
    }
}

/// ytdlp.cjs add(o): o is `{ ...o.video, url, dir, paused, meta }` (main.cjs kt:add).
pub fn add(o: &Value) -> Result<Value, String> {
    let j = get().ok_or_else(|| "video jobs not ready".to_string())?;
    // (ytdlp.cjs: «v» + the time in base 36 + four random characters; here a counter mixed in, so two added in the
    // same millisecond differ.)
    let seq = SEQ.fetch_add(1, Ordering::SeqCst);
    let mix = (now_ms() ^ seq.wrapping_mul(0x9E37_79B9) ^ (std::process::id() as u64) << 20).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 40;
    let tail = radix36(mix + 36u64.pow(4));
    let id = format!("v{}{}", radix36(now_ms()), &tail[tail.len() - 4..]);
    let url = s_of(o, "url").unwrap_or_default();
    let mut meta = match o.get("meta") {
        Some(Value::Object(m)) => m.clone(),
        _ => Map::new(),
    };
    // (The keys ytdlp.cjs writes after `...o.meta`: each replaces the page's own, an undefined one removes it.)
    let pick = |k: &str| o.get(k).cloned();
    set(&mut meta, "kind", Some(json!("video")));
    set(&mut meta, "site", pick("site"));
    set(&mut meta, "quality", pick("label"));
    set(&mut meta, "format", pick("format"));
    set(&mut meta, "audioOnly", Some(json!(truthy(o.get("audioOnly")))));
    for k in ["container", "headers", "outName", "subs", "embedThumb", "embedMeta", "sponsorblock"] {
        set(&mut meta, k, pick(k));
    }
    set(&mut meta, "args", match o.get("args") {
        Some(a @ Value::Array(_)) => Some(a.clone()),
        _ => None,
    });
    set(&mut meta, "expect", if truthy(o.get("expect")) { pick("expect") } else { None });
    for k in ["audioFmt", "playlistIndex"] {
        set(&mut meta, k, pick(k));
    }
    set(&mut meta, "cookiesFromBrowser", if truthy(o.get("cookies")) { pick("cookies") } else { pick("cookiesFromBrowser") });
    for k in ["chapters", "template", "section"] {
        set(&mut meta, k, pick(k));
    }
    // (Its name in the archive of what was downloaded; the subtitles to fetch once the video is there, and the list they are asked with.)
    for k in ["vkey", "subsLater", "subsArgs"] {
        set(&mut meta, k, pick(k));
    }
    // (A page this shell read moments ago, by its id — never a path from the page.)
    set(&mut meta, "infoId", s_of(o, "infoId").filter(|i| vt::info_id_ok(i)).map(Value::String));
    let name = match o.get("title") {
        Some(t) if truthy(Some(t)) => t.clone(),
        _ => json!(url),
    };
    let mut t = json!({ "id": id, "kind": "video", "name": name, "source": { "url": url }, "state": "queued", "done": 0, "total": 0,
        "downSpeed": 0, "upSpeed": 0, "files": [], "addedAt": now_ms(), "meta": Value::Object(meta), "engine": "native" });
    if let (Value::Object(m), Some(d)) = (&mut t, o.get("dir").filter(|d| !d.is_null())) {
        m.insert("dir".into(), d.clone());
    }
    {
        let mut g = j.lock();
        g.tasks.push(t.clone());
    }
    j.save();
    push(&j.app);
    if !truthy(o.get("paused")) {
        j.go(&id);
    }
    Ok(t)
}

fn radix36(mut n: u64) -> String {
    const D: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    loop {
        out.push(D[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

impl Jobs {
    pub fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        match self.st.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        }
    }
    pub fn save(&self) {
        let text = Value::Array(self.lock().tasks.clone()).to_string();
        let _ = std::fs::create_dir_all(self.path.parent().unwrap_or(Path::new(".")));
        let _ = std::fs::write(&self.path, text);
    }
    /// A task changed in place (`f` on its object); false when it is gone.
    pub fn edit<F: FnOnce(&mut Map<String, Value>)>(&self, id: &str, f: F) -> bool {
        let mut g = self.lock();
        match g.tasks.iter_mut().find(|t| id_of(t) == id) {
            Some(Value::Object(m)) => {
                f(m);
                true
            }
            _ => false,
        }
    }
    pub fn task(&self, id: &str) -> Option<Value> {
        self.lock().tasks.iter().find(|t| id_of(t) == id).cloned()
    }

    /// The waiting ones started while there is room, in the order they were added.
    pub fn pump(self: &Arc<Self>) {
        let pairs: Vec<(String, String)> = {
            let g = self.lock();
            // (One whose site is paused does not stand in the way of the others.)
            let state = |t: &Value| match id_of(t) {
                id if g.procs.contains_key(id) => "downloading".to_string(),
                id if !g.gate.open(&vtnext::site_of(t), id, now_ms()) => "limited".to_string(),
                _ => s_of(t, "state").unwrap_or_default(),
            };
            g.tasks.iter().map(|t| (id_of(t).to_string(), state(t))).collect()
        };
        for id in vt::queue_pick(&pairs, MAX.load(Ordering::SeqCst)) {
            self.go(&id);
        }
    }

    /// ytdlp.cjs start(id).
    pub async fn start(self: &Arc<Self>, id: &str) {
        {
            let mut g = self.lock();
            if g.procs.contains_key(id) {
                // (Paused and resumed at once: started again when the run that is ending has ended.)
                if g.tasks.iter().any(|t| id_of(t) == id && s_of(t, "state").as_deref() == Some("paused")) {
                    g.again.insert(id.to_string());
                }
                return;
            }
            // (No room: it waits its turn — «queued», its place shown in the list — and starts when one ends.)
            if g.procs.len() >= MAX.load(Ordering::SeqCst) {
                drop(g);
                self.edit(id, |m| {
                    m.insert("state".into(), json!("queued"));
                    m.insert("downSpeed".into(), json!(0));
                });
                self.save();
                push(&self.app);
                return;
            }
            // (Marked running at once, so a second start does not begin while this one fetches yt-dlp.)
            g.procs.insert(id.to_string(), 0);
        }
        if !self.site_lets(id) {
            self.lock().procs.remove(id);
            self.save();
            push(&self.app);
            return;
        }
        let ok = self.edit(id, |m| {
            m.insert("state".into(), json!("downloading"));
            m.remove("error");
            m.remove("heldBy");
        });
        if !ok {
            self.lock().procs.remove(id);
            return;
        }
        self.save();
        push(&self.app);
        if let Err(e) = vtools::ensure(None).await {
            self.lock().procs.remove(id);
            self.faulted(id, vtnext::Fault { err: e, ran: None, started: now_ms(), saved: false });
            return;
        }
        let me = self.clone();
        let id2 = id.to_string();
        let _ = vtools::blocking(move || me.run(&id2)).await;
    }

    /// The job run to its end (blocking).
    fn run(self: &Arc<Self>, id: &str) {
        // (A live stream taken up again would write over what it had: that is made a video instead — vtlive.rs.)
        if self.live_kept(id) {
            self.live_done(id);
            return;
        }
        vtools::check_js();
        let t = match self.task(id) {
            Some(t) => t,
            None => {
                self.lock().procs.remove(id);
                return;
            }
        };
        let meta = t.get("meta").cloned().unwrap_or(json!({}));
        let jm = job_meta(&meta);
        let dir = s_of(&t, "dir").unwrap_or_default();
        let url = t.get("source").and_then(|s| s.get("url")).and_then(|u| u.as_str()).unwrap_or("").to_string();
        let sep = if cfg!(windows) { '\\' } else { '/' };
        let args = match vt::job_args(&jm, &dir, &url, &vtools::common_args(), sep) {
            Ok(a) => a,
            Err(e) => {
                self.lock().procs.remove(id);
                self.edit(id, |m| {
                    m.insert("state".into(), json!("failed"));
                    m.insert("error".into(), json!(e));
                });
                push(&self.app);
                self.save();
                self.pump();
                return;
            }
        };
        // (What was tried before adds, and the speed allowed: before the address, which is the last.)
        let mut args = args;
        for a in vtnext::extra_args(&meta) {
            args.insert(args.len() - 1, a);
        }
        // (The shell's own inputs: the site's kept sign-in, and the page read moments ago for the chooser — the site
        // not asked again; kt-core with_shell_inputs.)
        let info_file = if truthy(meta.get("noInfo")) { None } else { s_of(&meta, "infoId").and_then(|i| vtools::fresh_info(&i)) };
        let cookie_file = vtools::cookie_file_for(&url);
        let args = vt::with_shell_inputs(&args, cookie_file.as_ref().map(|p| p.to_string_lossy().into_owned()).as_deref(), info_file.as_ref().map(|p| p.to_string_lossy().into_owned()).as_deref());
        let phase = meta.get("phase").and_then(|p| p.as_str()).map(|s| s.to_string());
        let audio_fmt = s_of(&meta, "audioFmt").unwrap_or_default();
        let mut rd = vt::LineReader::new(jm.audio_only, &audio_fmt, num(meta.get("expect")).max(0.0) as u64, phase, &dir, cfg!(windows));
        // (Parts and files a run before this one finished — paused and taken up again — stay known.)
        rd.p.parts = names_in(Some(&meta), "parts");
        rd.p.made = names_in(Some(&meta), "made");
        let me = self.clone();
        let idl = id.to_string();
        let mut last = Instant::now() - Duration::from_secs(1);
        let mut seen_bytes = false;
        let mut through = false;
        let site = vn::site_of(&url);
        let bin = vtools::bin_path();
        let ran = vtkeep::version_at(&bin).filter(|_| vtools::is_managed());
        let started = now_ms();
        let spawned = vtproc::spawn_lines(&bin, &args, 20_000, move |l| {
            let force = rd.line(l);
            if l.starts_with("KT|") {
                seen_bytes = true;
            }
            let p = rd.p.clone();
            if !through && p.done > 0 && p.speed > 0.0 {
                through = true;
                me.got_through(&idl, &site);
            }
            let changed = me.edit(&idl, |m| apply(m, &p, seen_bytes));
            // (A phase change at once, always; progress through the gate.)
            if changed && force {
                last = Instant::now();
                push(&me.app);
            } else if changed && last.elapsed() > Duration::from_millis(400) {
                last = Instant::now();
                push_progress(&me.app);
            }
        });
        let lines = match spawned {
            Ok(p) => p,
            // (It did not start: with the app's own, the one that worked before is gone back to.)
            Err(e) => {
                self.lock().procs.remove(id);
                self.faulted(id, vtnext::Fault { err: if ran.is_some() { "kt-video:nostart:yt-dlp".to_string() } else { e }, ran, started, saved: false });
                return;
            }
        };
        self.lock().procs.insert(id.to_string(), lines.pid);
        self.live_watch(id);
        // (Paused or removed while it started: ended now.)
        let st = self.task(id).and_then(|t| s_of(&t, "state"));
        if st.as_deref() != Some("downloading") {
            vtproc::kill_tree(lines.pid);
        }
        let (code, err) = lines.wait();
        if ENDING.load(Ordering::SeqCst) {
            self.lock().procs.remove(id);
            return;
        }
        let trial = {
            let mut g = self.lock();
            let mine = g.trial.as_deref() == Some(id);
            if mine {
                g.trial = None;
            }
            g.procs.remove(id);
            mine
        };
        if trial {
            vtkeep::verdict(code == Some(0));
        }
        // (Its place kept while what a live stream left is put together.)
        self.lock().procs.insert(id.to_string(), 0);
        if code != Some(0) && self.live_kept(id) {
            self.live_done(id);
            return;
        }
        self.lock().procs.remove(id);
        if self.lock().again.remove(id) {
            self.go(id);
            return;
        }
        // (A failure, while the job is still wanted: the next step — vtnext.rs.)
        if code == Some(0) {
            self.ended_well(id, ran.as_deref().filter(|_| !trial));
        } else if self.task(id).and_then(|t| s_of(&t, "state")).as_deref() == Some("downloading") {
            self.faulted(id, vtnext::Fault { err: vt::job_error(&err, code), ran, started, saved: info_file.is_some() });
            return;
        }
        let mut bilingual: Option<(PathBuf, String)> = None;
        let mut later = false;
        let mut got: Option<(String, String)> = None;
        self.edit(id, |m| {
            let s = m.get("state").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if s == "paused" || s == "removed" || code != Some(0) {
                return;
            }
            let f = first_file(&Value::Object(m.clone()));
            if f.is_empty() {
                m.insert("state".into(), json!("failed"));
                m.insert("error".into(), json!("yt-dlp made no file"));
                m.insert("downSpeed".into(), json!(0));
            } else {
                m.insert("state".into(), json!("done"));
                // (What is on the disk: sizes told before are the streams', often a guess.)
                let whole = names_in(m.get("meta"), "made").len() > 1;
                let size = std::fs::metadata(Path::new(&dir).join(&f)).map(|x| x.len()).unwrap_or(0);
                if size > 0 {
                    if let Some(Value::Object(o)) = m.get_mut("files").and_then(|x| x.get_mut(0)) {
                        o.insert("size".into(), json!(size));
                        o.insert("done".into(), json!(size));
                    }
                    if !whole {
                        m.insert("total".into(), json!(size));
                    }
                }
                let total = num(m.get("total"));
                if total > 0.0 {
                    m.insert("done".into(), json!(total as u64));
                }
                m.insert("doneAt".into(), json!(now_ms()));
                m.insert("downSpeed".into(), json!(0));
                got = s_of(&meta, "vkey").map(|k| (k, s_of(&Value::Object(m.clone()), "name").unwrap_or_default()));
                // (Subtitles beside the video come after it, one by one: a site that refuses them no longer holds the video up.)
                let langs = names_in(m.get("meta"), "subsLater");
                if !langs.is_empty() {
                    set_meta(m, "subsLater", None);
                    set_meta(m, "subsMissed", Some(json!(langs)));
                    later = true;
                }
                if let Some(pair) = meta.get("bilingual").filter(|b| truthy(Some(b))) {
                    let pair = match pair {
                        Value::String(s) => s.clone(),
                        other => other.to_string(),
                    };
                    bilingual = Some((Path::new(&dir).join(&f), pair));
                }
            }
        });
        if let Some((out, pair)) = bilingual {
            let _ = merge_bilingual(&out, &pair);
        }
        if let Some((k, title)) = got {
            crate::vtarchive::finished(&k, &title);
        }
        self.save();
        push(&self.app);
        self.pump();
        if later {
            let (me, id2) = (self.clone(), id.to_string());
            tauri::async_runtime::spawn(async move { me.subs_again(&id2).await });
        }
    }

    fn live_done(self: &Arc<Self>, id: &str) {
        {
            let mut g = self.lock();
            g.procs.remove(id);
            g.again.remove(id);
            g.gate.ended(id);
        }
        self.save();
        push(&self.app);
        self.pump();
    }

    /// The subtitles a site refused a finished video, asked for once more — they alone, beside it; the video is not
    /// touched and stays «done» whatever comes of it (kt-core subs_job). One language at a time with a breath between them;
    /// a site that says «too many» is asked no more, the rest stay to be asked for later. `meta.subsTrying` while it runs.
    async fn subs_again(self: &Arc<Self>, id: &str) {
        let t = match self.task(id) {
            Some(t) => t,
            None => return,
        };
        let meta = t.get("meta").cloned().unwrap_or(json!({}));
        let (langs, main, dir) = (names_in(Some(&meta), "subsMissed"), first_file(&t), s_of(&t, "dir").unwrap_or_default());
        {
            let mut g = self.lock();
            if langs.is_empty() || main.is_empty() || dir.is_empty() || g.procs.contains_key(id) {
                return;
            }
            g.procs.insert(id.to_string(), 0);
        }
        self.edit(id, |m| set_meta(m, "subsTrying", Some(json!(true))));
        push(&self.app);
        let url = t.get("source").and_then(|s| s.get("url")).and_then(|u| u.as_str()).unwrap_or("").to_string();
        let mut left = langs.clone();
        if vtools::ensure(None).await.is_ok() {
            let (me, id2) = (self.clone(), id.to_string());
            left = vtools::blocking(move || {
                vtools::check_js();
                let mut how = job_meta(&meta);
                if let Some(own) = job_meta(&json!({ "args": meta.get("subsArgs") })).args.filter(|a| vt::vet_args(a).is_some()) {
                    how.args = Some(own);
                }
                let out = Path::new(&dir).join(&main);
                let folder = out.parent().unwrap_or(Path::new(&dir)).to_path_buf();
                let stem = vf::stem(vf::split_rel(&main).1).to_string();
                for (i, l) in langs.iter().enumerate() {
                    if i > 0 {
                        std::thread::sleep(Duration::from_millis(SUBS_PAUSE_MS));
                    }
                    let one = [l.clone()];
                    let base = vt::subs_job(&how, &dir, &url, &vtools::common_args(), &one, &main);
                    let ck = vtools::cookie_file_for(&url).map(|p| p.to_string_lossy().into_owned());
                    let args = vt::with_shell_inputs(&base, ck.as_deref(), None);
                    let mut said = String::new();
                    if let Ok(run) = vtproc::spawn_lines(&vtools::bin_path(), &args, 20_000, |_| {}) {
                        me.lock().procs.insert(id2.clone(), run.pid);
                        if me.task(&id2).is_none() {
                            vtproc::kill_tree(run.pid);
                        }
                        said = run.wait().1;
                    }
                    if me.task(&id2).is_none() {
                        break;
                    }
                    let srt = folder.join(format!("{}.{}.srt", stem, l));
                    if let Some(t) = std::fs::read_to_string(&srt).ok().and_then(|t| kt_core::captions::clean_srt(&t)) {
                        let _ = std::fs::write(&srt, t);
                    }
                    if said.contains("429") || said.contains("Too Many Requests") {
                        break;
                    }
                }
                let left = vf::subs_absent(&stem, &langs, &folder_names(&folder));
                if let Some(pair) = s_of(&meta, "bilingual").filter(|p| left.is_empty() && p.contains(',')) {
                    let _ = merge_bilingual(&out, &pair);
                }
                left
            })
            .await
            .unwrap_or(left);
        }
        self.lock().procs.remove(id);
        self.edit(id, |m| {
            set_meta(m, "subsTrying", None);
            set_meta(m, "subsMissed", if left.is_empty() { None } else { Some(json!(left)) });
        });
        self.save();
        push(&self.app);
        self.pump();
    }

    pub fn stop_proc(&self, id: &str) {
        let pid = self.lock().procs.get(id).copied().unwrap_or(0);
        if pid > 0 {
            vtproc::kill_tree(pid);
        }
    }
}

pub fn set_meta(m: &mut Map<String, Value>, k: &str, v: Option<Value>) {
    if let Some(Value::Object(meta)) = m.get_mut("meta") {
        set(meta, k, v);
    }
}

/// What the reader knows, put on the task (ytdlp.cjs lineReader's writes to `t`).
fn apply(m: &mut Map<String, Value>, p: &vt::Progress, seen_bytes: bool) {
    // (A stream on the air: its size is read from its files, vtlive.rs.)
    let live = m.get("meta").and_then(|x| s_of(x, "live")).map(|l| !l.is_empty()).unwrap_or(false);
    if seen_bytes && !live {
        m.insert("done".into(), json!(p.done));
        m.insert("total".into(), json!(p.total));
        m.insert("downSpeed".into(), json!(p.speed));
        set(m, "eta", p.eta.map(|e| json!(e)));
    }
    if let Some(Value::Object(meta)) = m.get_mut("meta") {
        set(meta, "phase", p.phase.clone().map(Value::String));
        match p.frag {
            Some((i, n)) => {
                meta.insert("frag".into(), json!(i));
                meta.insert("frags".into(), json!(n));
            }
            None => {
                meta.remove("frag");
                meta.remove("frags");
            }
        }
        // (What it left on the disk, for the day it is deleted: the parts it was split into, a whole list's files.)
        set(meta, "parts", if p.parts.is_empty() { None } else { Some(json!(p.parts)) });
        set(meta, "made", if p.made.len() < 2 { None } else { Some(json!(p.made)) });
        // (One video's: a whole list's last line would speak for its last video alone.)
        if let Some(l) = &p.subs_missed {
            set(meta, "subsMissed", if l.is_empty() || p.made.len() > 1 { None } else { Some(json!(l)) });
        }
    }
    if let Some(f) = &p.file {
        let total = m.get("total").cloned().unwrap_or(json!(0));
        let done = if p.file_whole { total.clone() } else { m.get("done").cloned().unwrap_or(json!(0)) };
        m.insert("files".into(), json!([{ "index": 0, "path": f, "size": total, "done": done, "priority": 1 }]));
        if let Some(n) = p.name.as_ref().filter(|n| !n.is_empty()) {
            m.insert("name".into(), json!(n));
        }
    }
    if let Some(d) = &p.detail {
        m.insert("detail".into(), json!(d));
    }
}

/// ytdlp.cjs bilingual(out, pair): the two languages' .srt beside the video merged cue by cue into «stem.la-lb.srt».
fn merge_bilingual(out: &Path, pair: &str) -> Option<()> {
    let mut it = pair.split(',');
    let (la, lb) = (it.next()?.to_string(), it.next()?.to_string());
    if la.is_empty() || lb.is_empty() {
        return None;
    }
    let dir = out.parent()?;
    let name = out.file_name()?.to_string_lossy().into_owned();
    let stem = match name.rfind('.') {
        Some(i) if i > 0 => name[..i].to_string(),
        _ => name.clone(),
    };
    let names: Vec<String> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    let find = |lang: &str| names.iter().find(|n| vt::srt_of_lang(n, &stem, lang)).cloned();
    let (fa, fb) = (find(&la)?, find(&lb)?);
    let ta = std::fs::read_to_string(dir.join(fa)).ok()?;
    let tb = std::fs::read_to_string(dir.join(fb)).ok()?;
    let text = vt::merge_srt(&ta, &tb)?;
    std::fs::write(dir.join(format!("{}.{}-{}.srt", stem, la, lb)), text).ok()
}

/* ---------- what commands.rs routes here ---------- */

/// ytdlp.cjs pause(id).
pub fn pause(id: &str) {
    if let Some(j) = get() {
        j.edit(id, |m| {
            m.insert("state".into(), json!("paused"));
            m.insert("downSpeed".into(), json!(0));
            for k in ["heldBy", "retryAt", "retryWhy"] {
                m.remove(k);
            }
            set_meta(m, "interrupted", None);
        });
        {
            let mut g = j.lock();
            g.again.remove(id);
            g.gate.ended(id);
        }
        j.stop_proc(id);
        j.save();
        push(&j.app);
        // (One waiting — not started yet — paused: its place given to the next.)
        j.pump();
    }
}

/// ytdlp.cjs resume(id). A finished one that missed subtitles: they alone, again.
pub fn resume(id: &str) {
    if let Some(j) = get() {
        if let Some(t) = j.task(id) {
            if s_of(&t, "state").as_deref() == Some("done") && !names_in(t.get("meta"), "subsMissed").is_empty() {
                let id2 = id.to_string();
                tauri::async_runtime::spawn(async move { j.subs_again(&id2).await });
            } else {
                j.asked(id);
                j.go(id);
            }
        }
    }
}

/// Subtitles for a finished video, chosen now: `langs`, asked for with `args` (the page's list, vetted when it is run).
pub fn subs(id: &str, langs: Vec<String>, args: Option<Value>) -> bool {
    let j = match get() {
        Some(j) => j,
        None => return false,
    };
    let langs: Vec<String> = langs.into_iter().filter(|l| !l.is_empty() && l.len() <= 40 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).take(12).collect();
    let done = j.task(id).map(|t| s_of(&t, "state").as_deref() == Some("done")).unwrap_or(false);
    if !done || langs.is_empty() || j.lock().procs.contains_key(id) {
        return false;
    }
    j.edit(id, |m| {
        set_meta(m, "subsMissed", Some(json!(langs)));
        set_meta(m, "subsArgs", args.filter(|a| a.is_array()));
    });
    let id2 = id.to_string();
    tauri::async_runtime::spawn(async move { j.subs_again(&id2).await });
    true
}

/// ytdlp.cjs remove(id, deleteFiles): its own files removed too when asked — the video, what it left beside it, the parts
/// it was split into — and its list's folder once that is empty (kt-core plan_delete); never another's that is named alike.
pub fn remove(id: &str, delete_files: bool) {
    let j = match get() {
        Some(j) => j,
        None => return,
    };
    let t = match j.task(id) {
        Some(t) => t,
        None => return,
    };
    j.edit(id, |m| {
        m.insert("state".into(), json!("removed"));
    });
    j.stop_proc(id);
    {
        let mut g = j.lock();
        g.tasks.retain(|x| id_of(x) != id);
        g.again.remove(id);
        g.gate.ended(id);
    }
    let dir = s_of(&t, "dir").unwrap_or_default();
    let first = first_file(&t);
    if delete_files && !dir.is_empty() && !first.is_empty() {
        delete_own(&t, &dir, first, &j.lock().tasks.clone());
    }
    j.save();
    push(&j.app);
    j.pump();
}

fn delete_own(t: &Value, dir: &str, first: String, rest: &[Value]) {
    let whole = s_of(t, "state").as_deref() == Some("done");
    let mut mains = names_in(t.get("meta"), "made");
    if !mains.contains(&first) {
        mains.push(first);
    }
    // (Every other download's files that lie in this folder, wherever its own begins. One that failed has none to lose.)
    let mut others: Vec<String> = Vec::new();
    for o in rest.iter().filter(|o| s_of(o, "state").as_deref() != Some("failed")) {
        let d = s_of(o, "dir").unwrap_or_default();
        let mut fs = names_in(o.get("meta"), "made");
        fs.extend(names_in(o.get("meta"), "parts"));
        fs.push(first_file(o));
        others.extend(fs.iter().filter(|f| !f.is_empty()).filter_map(|f| vf::inside(dir, &Path::new(&d).join(f).to_string_lossy(), cfg!(windows))));
    }
    let base = Path::new(dir);
    let gone = vf::plan_delete(&mains, whole, &names_in(t.get("meta"), "parts"), &others, &|d| folder_names(&base.join(d)));
    let mut folders: Vec<&str> = Vec::new();
    for f in &gone {
        let _ = std::fs::remove_file(base.join(f));
        let d = vf::split_rel(f).0;
        if !d.is_empty() && !folders.contains(&d) {
            folders.push(d);
        }
    }
    for d in folders {
        // (Refused by the system while anything is left in it.)
        let _ = std::fs::remove_dir(base.join(d));
    }
}

/// ytdlp.cjs fileOf(id): the file, else the folder.
pub fn file_of(id: &str) -> String {
    let t = match get().and_then(|j| j.task(id)) {
        Some(t) => t,
        None => return String::new(),
    };
    let dir = s_of(&t, "dir").unwrap_or_default();
    match first_file(&t) {
        // (In the system's own separators: Explorer does not select «D:\\Videos\\List/T.mp4».)
        f if !f.is_empty() => Path::new(&dir).join(f).components().collect::<PathBuf>().to_string_lossy().into_owned(),
        _ => dir,
    }
}

/// The app ends: every job's tree ended (ytdlp.cjs stop).
pub fn stop_all() {
    ENDING.store(true, Ordering::SeqCst);
    if let Some(j) = get() {
        let pids: Vec<u32> = j.lock().procs.values().copied().filter(|p| *p > 0).collect();
        for p in pids {
            vtproc::kill_tree(p);
        }
    }
}

/// The queue run for real, with stand-in programs (vtfake.rs) and no window: the test's own executable, copied under
/// yt-dlp's name, answers before the test runner does.
#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[link_section = ".init_array"]
    #[used]
    static STAND_IN: extern "C" fn() = {
        extern "C" fn first() {
            if let Some(code) = crate::vtfake::maybe_run() {
                std::process::exit(code);
            }
        }
        first
    };

    fn op(o: Value) -> Value {
        tauri::async_runtime::block_on(crate::vtselftest::kt_selftest_vt(o)).unwrap()
    }
    fn update(changed: bool) -> Result<String, String> {
        tauri::async_runtime::block_on(vtools::update(true, changed)).map(|v| s_of(&v, "version").unwrap_or_default())
    }
    fn job(word: &str) -> String {
        let dir = vtools::dirs().data.join("videos").join(word);
        id_of(&add(&json!({ "url": format!("https://{}.test/watch?v={}", word, word), "dir": dir.to_string_lossy(), "title": word, "args": ["-f", "b"] })).unwrap()).to_string()
    }
    fn until(id: &str, what: &str, f: impl Fn(&Value) -> bool) -> Value {
        let end = Instant::now() + Duration::from_secs(60);
        loop {
            let t = get().unwrap().task(id).unwrap_or(Value::Null);
            if f(&t) {
                return t;
            }
            assert!(Instant::now() < end, "{}: {}", what, t);
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    fn st(t: &Value) -> String {
        s_of(t, "state").unwrap_or_default()
    }
    fn meta(t: &Value, k: &str) -> Value {
        t["meta"][k].clone()
    }
    fn done(id: &str) -> Value {
        let t = until(id, "the end", |t| st(t) == "done" || st(t) == "failed");
        assert_eq!(st(&t), "done", "{}", t);
        t
    }

    #[test]
    fn a_queue_that_survives_trouble() {
        // (Its own folder and the stand-ins, as the self-test's run has them.)
        std::env::set_var("KT_SELFTEST", std::env::temp_dir().join("kt-queue-test.json"));
        vtproc::FAKE_ENV.store(true, Ordering::SeqCst);
        let data = vtools::dirs().data.clone();
        assert!(data.starts_with(std::env::temp_dir()));
        let _ = std::fs::remove_dir_all(&data);
        let _ = JOBS.set(Arc::new(Jobs { app: None, path: data.join("video-jobs.json"), st: Mutex::new(State::default()) }));
        op(json!({ "op": "setup" }));

        // Fetched when first needed; a good one, then a newer, then one without a checksum, one that does not start.
        done(&job("plain"));
        let first = "2025.11.20";
        assert_eq!(vtkeep::state().good, first);
        op(json!({ "op": "serve", "version": "2025.12.01" }));
        assert_eq!(update(false).unwrap(), "2025.12.01");
        op(json!({ "op": "serve", "version": "2025.12.02", "noSum": true }));
        assert_eq!(update(false).unwrap_err(), "yt-dlp: no checksum in the release");
        op(json!({ "op": "serve", "version": "2025.12.03", "badSum": true }));
        assert_eq!(update(false).unwrap_err(), "yt-dlp: checksum mismatch");
        op(json!({ "op": "serve", "version": "2025.12.04", "mode": "broken" }));
        assert_eq!(update(false).unwrap_err(), "kt-video:rolledback:yt-dlp:2025.12.01");
        assert_eq!(update(false).unwrap(), "2025.12.01");
        // Gone back by hand: that one is not taken again.
        op(json!({ "op": "serve", "version": "2025.12.01" }));
        assert_eq!(vtkeep::olds(), vec![first.to_string()]);
        assert_eq!(vtkeep::go_back().unwrap(), first);
        assert_eq!(update(true).unwrap(), first);
        // One that starts and reads no site: the last good one is gone back to by itself.
        op(json!({ "op": "serve", "version": "2026.01.10", "mode": "stale" }));
        assert_eq!(update(false).unwrap(), "2026.01.10");
        let t = done(&job("plain"));
        assert_eq!((meta(&t, "wentBack"), meta(&t, "tried")), (json!(first), Value::Null));
        assert_eq!((vtkeep::state().current.as_str(), vtkeep::state().bad.contains(&"2026.01.10".to_string())), (first, true));
        assert_eq!(update(true).unwrap(), first);
        // A nightly for a fault of the site's only, a stable one again as soon as it is newer.
        op(json!({ "op": "serve", "version": first }));
        op(json!({ "op": "serve", "version": "2026.01.12.101010", "nightly": true }));
        assert_eq!(update(false).unwrap(), first);
        assert_eq!(update(true).unwrap(), "2026.01.12.101010");
        op(json!({ "op": "serve", "version": "2026.01.20" }));
        assert_eq!(update(false).unwrap(), "2026.01.20");

        // An expired address; a cut connection; no network at all.
        assert_eq!(meta(&done(&job("expired")), "tried"), Value::Null);
        let id = job("cutoff");
        until(&id, "the wait", |t| s_of(t, "retryWhy").as_deref() == Some("net"));
        assert!(done(&id).get("retryAt").is_none());
        op(json!({ "op": "net", "down": true }));
        let _ = std::fs::remove_file(data.join("videos/cutoff/kt-fake-cutoff.txt"));
        let id = job("cutoff");
        until(&id, "offline", |t| s_of(t, "retryWhy").as_deref() == Some("offline"));
        op(json!({ "op": "net", "down": false }));
        done(&id);

        // A site that asks to slow down: its others wait, another site's go on, one is tried alone, then all.
        set_max(1);
        let a = job("limit");
        let t = until(&a, "the pause", |t| st(t) == "queued" && s_of(t, "retryWhy").as_deref() == Some("limited"));
        assert!(t["retryAt"].as_u64().unwrap() > now_ms() + 30_000);
        let (b, c, d) = (job("limit"), job("plain"), job("plain"));
        done(&c);
        done(&d);
        assert_eq!(st(&until(&b, "waits", |t| s_of(t, "retryWhy").as_deref() == Some("limited"))), "queued");
        resume(&a);
        done(&a);
        done(&b);

        // A stream on the air that broke off, one stopped by hand, one that gave nothing: what came is a file, done.
        let live = |run: &str| {
            let dir = vtools::dirs().data.join("videos").join(run);
            id_of(&add(&json!({ "url": format!("https://onair.test/watch?v=live0000001&run={}", run), "dir": dir.to_string_lossy(), "title": run, "args": ["-f", "b"], "meta": { "live": "now" } })).unwrap()).to_string()
        };
        let kept = |t: &Value, run: &str| {
            let f = vtools::dirs().data.join("videos").join(run).join(first_file(t));
            assert!(f.is_file() && !first_file(t).ends_with(".part"), "{}", t);
            assert_eq!(meta(t, "live"), Value::Null);
        };
        let t = done(&live("live-start"));
        kept(&t, "live-start");
        assert_eq!(meta(&t, "liveCut"), json!(true));
        let id = live("live-now");
        until(&id, "its size", |t| t["done"].as_u64().unwrap_or(0) > 0);
        pause(&id);
        let t = done(&id);
        kept(&t, "live-now");
        assert_eq!(meta(&t, "livePart"), json!(true));
        let id = live("live-nothing");
        assert_eq!(st(&until(&id, "nothing", |t| st(t) != "queued" && st(t) != "downloading")), "failed");

        // The app ended while one ran and one waited: both offered, or gone on with.
        let a = job("killed");
        let b = job("plain");
        until(&a, "running", |t| t["done"].as_u64().unwrap_or(0) > 10_000);
        reopen();
        for id in [&a, &b] {
            let t = until(id, "offered", |t| st(t) == "paused");
            assert_eq!(meta(&t, "interrupted"), json!(true));
        }
        vtnext::configure(&json!({ "continueAfterKill": true }));
        done(&a);
        assert_eq!(meta(&done(&b), "interrupted"), Value::Null);

        // A site that wants a person is never asked twice; paused and resumed at once, it goes on.
        let id = job("fail");
        assert_eq!(st(&until(&id, "failed", |t| st(t) != "queued" && st(t) != "downloading")), "failed");
        let _ = std::fs::remove_file(data.join("videos/killed/kt-fake-killed.txt"));
        let id = job("killed");
        until(&id, "running", |t| t["done"].as_u64().unwrap_or(0) > 10_000);
        pause(&id);
        resume(&id);
        done(&id);
        stop_all();
        let _ = std::fs::remove_dir_all(&data);
    }
}
