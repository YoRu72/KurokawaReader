// Stage P5: yt-dlp and gallery-dl on the Tauri shell — desktop/ytdlp.cjs and desktop/gallerydl.cjs, channel for
// channel (kt:videoInfo, kt:videoReady, kt:videoVersion, kt:videoUpdate, kt:videoRollback, kt:videoBinary,
// kt:isVideoHost, kt:galleryList, kt:galleryReady), with kt-core's videotools.rs / vidjson.rs deciding.
// - The programs: fetched from their GitHub releases into <app data>/bin (yt-dlp checked against SHA2-256SUMS,
//   gallery-dl against the release's digest), resumed when a connection drops (vtfetch.rs); yt-dlp's versions lie side
//   by side, a new one started once before it is used (vtkeep.rs), stable or nightly by the setting. A program of the
//   user's own choosing (Settings → Video → path) runs instead when it exists.
// - Running: an argument list, never a shell; stdin closed; no window; the whole tree ended on cancel (vtproc.rs).
// - yt-dlp's JavaScript runtime: Electron gave its own Node; this shell has none, so the first of deno / node / bun on
//   the PATH is named (--js-runtimes), only to a yt-dlp that knows the option.
// The video jobs are vtjobs.rs; ffmpeg and the packs vtffmpeg.rs; the self-test's side vtselftest.rs.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use kt_core::videokeep as vk;
use kt_core::videotools as vt;
use kt_core::vidjson;
use kt_core::vidslim;
use kurokawa_shell::util;

use crate::{vtfetch, vtkeep, vtproc};

/// Where the programs and the jobs' list live: <app data>/bin and <app data> — in a self-test run a folder of its own
/// in the temp folder, so a developer's own yt-dlp is never touched.
pub struct Dirs {
    pub bin: PathBuf,
    pub data: PathBuf,
    pub packs: PathBuf,
}
static DIRS: OnceLock<Dirs> = OnceLock::new();

/// The release addresses (the self-test points them at its loopback server).
#[derive(Clone)]
pub struct Urls {
    /// yt-dlp's «latest/download» folder (SHA2-256SUMS and the program beside it).
    pub yt_dl: String,
    /// yt-dlp's newest release (its tag).
    pub yt_api: String,
    /// The same two of its nightly builds.
    pub nightly_dl: String,
    pub nightly_api: String,
    /// gallery-dl's newest release (its assets).
    pub gdl_api: String,
}
static URLS: Mutex<Option<Urls>> = Mutex::new(None);

fn real_urls() -> Urls {
    Urls {
        yt_dl: "https://github.com/yt-dlp/yt-dlp/releases/latest/download".to_string(),
        yt_api: "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest".to_string(),
        nightly_dl: "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download".to_string(),
        nightly_api: "https://api.github.com/repos/yt-dlp/yt-dlp-nightly-builds/releases/latest".to_string(),
        gdl_api: "https://api.github.com/repos/mikf/gallery-dl/releases/latest".to_string(),
    }
}
pub fn urls() -> Urls {
    match URLS.lock().ok().and_then(|g| g.clone()) {
        Some(u) => u,
        // (A self-test run never reaches GitHub, even before its own server is set up.)
        None if selftest_run() => {
            let none = || "http://127.0.0.1:9/none".to_string();
            Urls { yt_dl: none(), yt_api: none(), nightly_dl: none(), nightly_api: none(), gdl_api: none() }
        }
        None => real_urls(),
    }
}
pub fn set_urls(u: Urls) {
    if let Ok(mut g) = URLS.lock() {
        *g = Some(u);
    }
}

/// Whether this run is the self-test (KT_SELFTEST set).
pub fn selftest_run() -> bool {
    kurokawa_shell::selftest::out_path("KT").is_some()
}

/// Called once at start (main.rs setup).
pub fn init(app: &AppHandle) {
    let data = if selftest_run() {
        // (The stand-ins answer only to programs this run starts — vtfake.rs.)
        vtproc::FAKE_ENV.store(true, Ordering::SeqCst);
        std::env::temp_dir().join(format!("kt-selftest-vt-{}", std::process::id()))
    } else {
        app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("kurokawa-tools"))
    };
    let _ = DIRS.set(Dirs { bin: data.join("bin"), packs: data.join("packs"), data });
    crate::vtjobs::init(app);
}

pub fn dirs() -> &'static Dirs {
    DIRS.get_or_init(|| {
        let data = std::env::temp_dir().join("kurokawa-tools");
        Dirs { bin: data.join("bin"), packs: data.join("packs"), data }
    })
}

fn os() -> &'static str {
    util::node_platform()
}
pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
fn lossy(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// Blocking work off the async runtime.
pub async fn blocking<T: Send + 'static, F: FnOnce() -> T + Send + 'static>(f: F) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

/* ---------- yt-dlp: where it is, its version ---------- */

static CUSTOM: Mutex<String> = Mutex::new(String::new());
static VER_CACHE: Mutex<Option<(String, Option<String>)>> = Mutex::new(None);

/// The app's own yt-dlp: the version in use, else where an earlier version of the app kept its one.
pub fn managed_path() -> PathBuf {
    vtkeep::current_path().unwrap_or_else(|| dirs().bin.join(vt::ytdlp_file(os())))
}
pub fn bin_path() -> PathBuf {
    let c = CUSTOM.lock().map(|g| g.clone()).unwrap_or_default();
    if c.is_empty() {
        managed_path()
    } else {
        PathBuf::from(c)
    }
}
pub fn is_managed() -> bool {
    CUSTOM.lock().map(|g| g.is_empty()).unwrap_or(true)
}
/// ytdlp.cjs setCustomPath: the user's own program when it exists, else the managed one again.
fn set_custom_path(p: &str) -> bool {
    let keep = if !p.is_empty() && Path::new(p).exists() { p.to_string() } else { String::new() };
    let on = !keep.is_empty();
    if let Ok(mut g) = CUSTOM.lock() {
        *g = keep;
    }
    forget_version();
    on
}
pub fn have_binary() -> bool {
    bin_path().exists()
}
fn forget_version() {
    if let Ok(mut g) = VER_CACHE.lock() {
        *g = None;
    }
}

/// A program's `--version` (10 s at most), None when it fails.
pub fn version_of(bin: &Path, limit: Duration) -> Option<String> {
    let r = vtproc::run(bin, &["--version".to_string()], limit, 1 << 16).ok()?;
    if r.timed_out {
        return None;
    }
    vt::version_answer(r.code, &String::from_utf8_lossy(&r.out))
}
/// The version, asked once per file (keyed by its path, size and time).
pub fn version() -> Option<String> {
    let bin = bin_path();
    if let Some(v) = vtkeep::version_at(&bin) {
        return Some(v);
    }
    let st = std::fs::metadata(&bin).ok()?;
    let mt = st.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
    let key = format!("{}|{}|{}", lossy(&bin), st.len(), mt);
    if let Ok(g) = VER_CACHE.lock() {
        if let Some((k, v)) = g.as_ref() {
            if *k == key {
                return v.clone();
            }
        }
    }
    let v = version_of(&bin, Duration::from_secs(10));
    if let Ok(mut g) = VER_CACHE.lock() {
        *g = Some((key, v.clone()));
    }
    v
}

fn stamp_path() -> PathBuf {
    dirs().bin.join("yt-dlp.stamp.json")
}
fn read_stamp() -> Option<serde_json::Map<String, Value>> {
    let t = std::fs::read_to_string(stamp_path()).ok()?;
    match serde_json::from_str::<Value>(&t).ok()? {
        Value::Object(m) => Some(m),
        _ => None,
    }
}
fn write_stamp(m: serde_json::Map<String, Value>) {
    let _ = std::fs::write(stamp_path(), Value::Object(m).to_string());
}

/* ---------- fetching a program ---------- */

/// One fetch at a time per program; a second caller waits for the first and takes what it left.
struct Flight(&'static AtomicBool);
impl Flight {
    async fn take(flag: &'static AtomicBool) -> Option<Flight> {
        if !flag.swap(true, Ordering::SeqCst) {
            return Some(Flight(flag));
        }
        let until = Instant::now() + Duration::from_secs(600);
        while flag.load(Ordering::SeqCst) && Instant::now() < until {
            let _ = blocking(|| std::thread::sleep(Duration::from_millis(150))).await;
        }
        None
    }
}
impl Drop for Flight {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}
static FETCH_YT: AtomicBool = AtomicBool::new(false);
static FETCH_GDL: AtomicBool = AtomicBool::new(false);

/// What a fetch tells as it goes: (got, total).
pub type Progress = Box<dyn FnMut(u64, u64) + Send>;

/// The fetched `part` put in place as `target` through kt-core's Swap: checksum, renamed in place, asked its version;
/// one that does not answer taken away (gallery-dl; yt-dlp's versions are vtkeep.rs's).
fn swap_in(tool: &str, part: &Path, target: &Path, want: Option<&str>, got_sha: &str) -> Result<String, String> {
    let s = vt::Swap::Fetched.verified(want, got_sha);
    if let vt::Swap::Refused(_) = s {
        let _ = std::fs::remove_file(part);
        return Err(s.error(tool).unwrap_or_default());
    }
    let s = s.old_kept(None);
    let _ = vtproc::make_executable(part);
    std::fs::rename(part, target).map_err(|e| {
        let _ = std::fs::remove_file(part);
        format!("{}: {}", tool, e)
    })?;
    let _ = vtproc::make_executable(target);
    let s = s.placed();
    // (Asked as execFile would; a release's first start may unpack itself, so it is given longer than a version
    // check.)
    let ans = vtproc::run(target, &["--version".to_string()], Duration::from_secs(45), 1 << 16).ok();
    let (code, out) = match ans {
        Some(r) if !r.timed_out => (r.code, String::from_utf8_lossy(&r.out).into_owned()),
        _ => (None, String::new()),
    };
    let s = s.checked(code, &out);
    match &s {
        vt::Swap::Done { version } => Ok(version.clone()),
        vt::Swap::RolledBack { .. } => {
            let _ = std::fs::remove_file(target);
            Err(s.error(tool).unwrap_or_default())
        }
        _ => Err(s.error(tool).unwrap_or_default()),
    }
}

/// «auto», «stable» or «nightly» (Settings → Video, kt:configure ytChannel).
static CHANNEL: Mutex<&'static str> = Mutex::new("auto");
pub fn set_channel(c: &str) {
    if let Ok(mut g) = CHANNEL.lock() {
        *g = match c {
            "stable" => "stable",
            "nightly" => "nightly",
            _ => "auto",
        };
    }
}
fn channel() -> &'static str {
    CHANNEL.lock().map(|g| *g).unwrap_or("auto")
}
/// A release whose version could not be asked (GitHub's API refused), but whose file is another than the one here:
/// newer than any, and its version read once it is fetched.
const UNNAMED: &str = "9999.12.31";

/// A release's program for this system fetched, checked and put in place beside the others (vtkeep.rs) → its version.
/// `tag`: the release's version when known.
pub async fn fetch_ytdlp(dl: &str, tag: &str, mut progress: Option<Progress>) -> Result<String, String> {
    let _flight = match Flight::take(&FETCH_YT).await {
        Some(f) => f,
        None => {
            return blocking(version).await?.ok_or_else(|| "yt-dlp: not installed".to_string());
        }
    };
    let asset = vt::ytdlp_asset(os(), util::node_arch());
    std::fs::create_dir_all(&dirs().bin).map_err(|e| e.to_string())?;
    let sums = vtfetch::text(&format!("{}/SHA2-256SUMS", dl), None).await.map_err(|e| format!("yt-dlp: {}", e))?;
    let want = vt::sum_for(&sums, asset).ok_or_else(|| "yt-dlp: no checksum in the release".to_string())?;
    let url = format!("{}/{}", dl, asset);
    let part = dirs().bin.join(format!("{}.part", vt::ytdlp_file(os())));
    let never = AtomicBool::new(false);
    let got = vtfetch::fetch(&url, &part, &never, |g, t| {
        if let Some(p) = progress.as_mut() {
            p(g, t);
        }
    })
    .await
    .map_err(|e| format!("yt-dlp: {}", e))?;
    let (part2, sha, tag2) = (got.path.clone(), got.sha256.clone(), tag.to_string());
    let placed = blocking(move || vtkeep::place(&part2, &want, &sha, &tag2)).await?;
    forget_version();
    let v = placed?;
    let mut st = serde_json::Map::new();
    st.insert("at".into(), json!(now_ms()));
    st.insert("url".into(), json!(url));
    st.insert("checked".into(), json!(now_ms()));
    write_stamp(st);
    Ok(v)
}
async fn fetch_first(progress: Option<Progress>) -> Result<String, String> {
    let u = urls();
    fetch_ytdlp(if channel() == "nightly" { &u.nightly_dl } else { &u.yt_dl }, "", progress).await
}

/// ytdlp.cjs ensure: fetched when missing; a managed one older than the oldest allowed replaced (offline: it runs).
pub async fn ensure(progress: Option<Progress>) -> Result<PathBuf, String> {
    if is_managed() {
        blocking(vtkeep::adopt).await?;
    }
    if !have_binary() {
        fetch_first(progress).await?;
    } else if is_managed() {
        let v = blocking(version).await?;
        if v.map(|v| vt::older_than(&v, vt::MIN_VERSION)).unwrap_or(true) {
            let _ = fetch_first(progress).await;
        }
    }
    Ok(bin_path())
}

/// The newest release's tag (yt-dlp prints the same string for --version).
async fn latest_tag(api: &str) -> Result<String, String> {
    let t = vtfetch::text(api, Some("application/vnd.github+json")).await?;
    let v: Value = serde_json::from_str(&t).map_err(|e| e.to_string())?;
    let tag = v.get("tag_name").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
    if vk::is_version(&tag) {
        Ok(tag)
    } else {
        Err("yt-dlp: the release has no version".to_string())
    }
}
/// The newest version of a release: its tag, or — GitHub's API answers 60 questions an hour for everyone behind one
/// address, the release's files have no such limit — told by its file's checksum: the one here, one marked bad («»), or
/// another (UNNAMED).
async fn newest(api: &str, dl: &str, have: &str) -> Result<String, String> {
    let e = match latest_tag(api).await {
        Ok(t) => return Ok(t),
        Err(e) => e,
    };
    let sums = vtfetch::text(&format!("{}/SHA2-256SUMS", dl), None).await.map_err(|_| e)?;
    let want = vt::sum_for(&sums, vt::ytdlp_asset(os(), util::node_arch())).ok_or("yt-dlp: no checksum in the release")?;
    if vtkeep::is_bad_sum(&want) {
        return Ok(String::new());
    }
    let sha = blocking(|| vtfetch::sha256_file(&managed_path())).await?.unwrap_or_default();
    Ok(if want.eq_ignore_ascii_case(&sha) { have.to_string() } else { UNNAMED.to_string() })
}

/// The release to run looked for and put in place → { version, latest, updated }. `force`: asked by the person or by a
/// failed download, not only once a day; `changed`: that download failed the way it does when a site has changed (a
/// nightly may be taken). A version marked bad is never taken, whoever asks (kt-core videokeep choose).
pub async fn update(force: bool, changed: bool) -> Result<Value, String> {
    if is_managed() {
        blocking(vtkeep::adopt).await?;
    }
    if !have_binary() {
        let v = fetch_first(None).await?;
        return Ok(json!({ "version": v, "latest": v, "updated": true }));
    }
    let have = blocking(version).await?;
    let checked = read_stamp().and_then(|s| s.get("checked").and_then(|x| x.as_u64()));
    if !is_managed() || !vt::update_check_due(checked, now_ms(), force) {
        return Ok(json!({ "version": have, "updated": false }));
    }
    let (u, ch, h, bad) = (urls(), channel(), have.clone().unwrap_or_default(), vtkeep::state().bad);
    let stable = newest(&u.yt_api, &u.yt_dl, &h).await?;
    let nightly = if vk::asks_nightly(ch, &h, &stable, changed, &bad) { newest(&u.nightly_api, &u.nightly_dl, &h).await.unwrap_or_default() } else { String::new() };
    let pick = vk::choose(ch, &h, &stable, &nightly, changed, &bad).map(|p| p.to_string());
    if let Some(p) = &pick {
        fetch_ytdlp(if *p == nightly && nightly != stable { &u.nightly_dl } else { &u.yt_dl }, if p == UNNAMED { "" } else { p }, None).await?;
    }
    let mut st = read_stamp().unwrap_or_default();
    st.insert("checked".into(), json!(now_ms()));
    write_stamp(st);
    let v = blocking(version).await?;
    let latest = pick.filter(|p| p != UNNAMED).or_else(|| v.clone());
    Ok(json!({ "version": v, "latest": latest, "updated": v != have }))
}

/// ytdlp.cjs maybeUpdate: quietly, 15 s after start and every 6 h (offline: next time).
pub fn schedule_updates() {
    if selftest_run() {
        return;
    }
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(15));
        loop {
            if have_binary() {
                let _ = tauri::async_runtime::block_on(update(false, false));
            }
            std::thread::sleep(Duration::from_secs(6 * 3600));
        }
    });
}

/* ---------- running yt-dlp ---------- */

static JS_OK: AtomicBool = AtomicBool::new(true);
/// yt-dlp was seen without its JavaScript runtime in this run (kt:videoJsRuntime says so after a failed look).
static JS_SEEN_MISSING: AtomicBool = AtomicBool::new(false);
static JS_RUNTIME: OnceLock<Option<(String, String)>> = OnceLock::new();

/// ytdlp.cjs checkJs: whether the program knows --js-runtimes.
pub fn check_js() {
    let v = version();
    JS_OK.store(vt::js_ok(v.as_deref()), Ordering::SeqCst);
}
/// The JavaScript runtime yt-dlp is told of: the «deno» pack's when it is there (its folder also put first on the
/// programs' PATH), else the first of deno / node / bun on the PATH that yt-dlp takes (looked for once) — in a self-test run only the
/// pack's, never the runner's own node.
fn js_runtime() -> Option<(String, String)> {
    let deno = crate::vtffmpeg::pack_deno();
    if deno.exists() {
        if let Ok(mut g) = vtproc::PATH_FRONT.lock() {
            *g = deno.parent().map(|p| p.to_path_buf());
        }
        return Some((vt::DENO_PACK.to_string(), lossy(&deno)));
    }
    if let Ok(mut g) = vtproc::PATH_FRONT.lock() {
        *g = None;
    }
    if selftest_run() {
        return None;
    }
    JS_RUNTIME
        .get_or_init(|| {
            for n in vt::JS_RUNTIMES.iter() {
                if let Some(p) = vtproc::find_on_path(n) {
                    let out = vtproc::run(&p, &["--version".to_string()], Duration::from_secs(10), 1 << 14).ok().filter(|r| !r.timed_out && r.code == Some(0));
                    if out.map(|r| vt::js_runtime_ok(n, &String::from_utf8_lossy(&r.out))).unwrap_or(false) {
                        return Some((n.to_string(), lossy(&p)));
                    }
                }
            }
            None
        })
        .clone()
}
/// kt:videoJsRuntime (this shell's own) → { missing, pack: "deno", installed, runtime }: whether yt-dlp (a release
/// that knows --js-runtimes) has no JavaScript runtime here.
pub fn js_runtime_state() -> Value {
    check_js();
    let rt = js_runtime();
    json!({ "missing": rt.is_none() && JS_OK.load(Ordering::SeqCst), "pack": vt::DENO_PACK, "installed": crate::vtffmpeg::deno_installed(), "runtime": rt.map(|(n, _)| n) })
}
fn js_args() -> Vec<String> {
    if !JS_OK.load(Ordering::SeqCst) {
        return Vec::new();
    }
    // (The version is not asked again: check_js has just decided.)
    let rt = js_runtime();
    vt::js_args(None, rt.as_ref().map(|(n, p)| (n.as_str(), p.as_str())))
}
/// ytdlp.cjs common(): what every job is given besides the page's list.
pub fn common_args() -> Vec<String> {
    let mut a = vec!["--no-warnings".to_string(), "--no-playlist-reverse".to_string()];
    a.extend(js_args());
    let ff = crate::vtffmpeg::pack_ffmpeg();
    if ff.exists() {
        a.push("--ffmpeg-location".into());
        a.push(lossy(&ff));
    }
    a
}

fn text_of(o: &Value, k: &str) -> String {
    match o.get(k) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(v) => v.to_string(),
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

/* ---------- a sign-in kept per site, a read page reused (ytdlp.cjs; kt-core decides) ---------- */

fn cookie_dir() -> PathBuf {
    dirs().data.join("video-cookies")
}
fn info_dir() -> PathBuf {
    dirs().data.join("video-info")
}
/// The kept sign-in of a link's site, when there is one.
pub fn cookie_file_for(url: &str) -> Option<PathBuf> {
    let name = vt::cookie_file_name(&vt::cookie_site(url)?)?;
    let f = cookie_dir().join(name);
    if f.is_file() {
        Some(f)
    } else {
        None
    }
}
/// A file only this user may read (0600 where the system has modes; Windows keeps it in the user's own folder).
fn write_private(f: &Path, text: &[u8]) -> std::io::Result<()> {
    if let Some(d) = f.parent() {
        std::fs::create_dir_all(d)?;
    }
    let tmp = f.with_extension("part");
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut o = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&tmp)?;
        o.write_all(text)?;
    }
    #[cfg(not(unix))]
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, f)
}
/// The in-app browser's cookies of `url`'s site written to the app's own file for it → { site, count }. Values are
/// never logged nor answered. Without the cookie-reading API in this build (browser.rs), none: count 0.
pub fn save_cookies(app: &AppHandle, url: &str) -> Result<Value, String> {
    let site = vt::cookie_site(url).ok_or_else(|| "not a site".to_string())?;
    let name = vt::cookie_file_name(&site).ok_or_else(|| "not a site".to_string())?;
    let mut list = crate::browser::cookie_list(app, url);
    list.extend(crate::browser::cookie_list(app, &format!("https://{}/", site)));
    list.extend(crate::browser::cookie_list(app, &format!("https://www.{}/", site)));
    let text = vt::netscape_file(&site, &list);
    let count = vt::netscape_count(&text);
    if count > 0 {
        write_private(&cookie_dir().join(name), text.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(json!({ "site": site, "count": count }))
}
/// The sites with a kept sign-in → [{ site, count, at }].
pub fn list_cookies() -> Value {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(cookie_dir()) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if let Some(site) = n.strip_suffix(".txt") {
                let count = std::fs::read_to_string(e.path()).map(|t| vt::netscape_count(&t)).unwrap_or(0);
                let at = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
                out.push(json!({ "site": site, "count": count, "at": at }));
            }
        }
    }
    Value::Array(out)
}
/// A kept sign-in removed: overwritten first, then deleted.
pub fn remove_cookies(site: &str) -> bool {
    let name = match vt::cookie_file_name(site) {
        Some(n) => n,
        None => return false,
    };
    let f = cookie_dir().join(name);
    if !f.is_file() {
        return false;
    }
    if let Ok(m) = std::fs::metadata(&f) {
        let _ = std::fs::write(&f, vec![0u8; m.len() as usize]);
    }
    std::fs::remove_file(&f).is_ok()
}
/// A page read moments ago, by the id this shell gave it: its file when still fresh.
pub fn fresh_info(id: &str) -> Option<PathBuf> {
    if !vt::info_id_ok(id) {
        return None;
    }
    let f = info_dir().join(format!("{}.json", id));
    let age = std::fs::metadata(&f).ok()?.modified().ok()?.elapsed().ok()?.as_millis() as u64;
    if vt::info_fresh(age) {
        Some(f)
    } else {
        None
    }
}
fn tidy_info() {
    if let Ok(rd) = std::fs::read_dir(info_dir()) {
        for e in rd.flatten() {
            let old = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).map(|d| d.as_millis() as u64 > vt::INFO_FRESH_MS * 2).unwrap_or(false);
            if old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

/// kt:videoInfo(o) → ytdlp.cjs info: `-J` (90 s at most), made small (vidslim.rs) and shaped by the page, as on the
/// phone; one video's answer kept a few minutes (its id handed back as `infoId`) so the download that follows reads it
/// instead of asking the site again. `items`: so much of a list («1:100»). Answered as JSON text, read by bridge.js: an
/// object of serde_json's sorts its names, and the languages are shown in the order yt-dlp gives them. `upcoming`: when
/// it begins is all that is asked (not kept: a download needs the page as it is then).
pub async fn info(o: Value) -> Result<String, String> {
    ensure(None).await?;
    blocking(check_js).await?;
    let url = text_of(&o, "url");
    let cookies = text_of(&o, "cookiesFromBrowser");
    let playlist = truthy(o.get("playlist"));
    let url2 = url.clone();
    let items = text_of(&o, "items");
    let upcoming = truthy(o.get("upcoming"));
    if url.starts_with('-') {
        return Err("ERROR: not a link".into());
    }
    let kept = cookie_file_for(&url);
    let kept2 = kept.clone();
    let cookies2 = cookies.clone();
    let (ran, have_rt) = blocking(move || {
        let js = js_args();
        let base = vt::info_args(&url2, playlist, Some(cookies2.as_str()).filter(|c| !c.is_empty()), &js, Some(items.as_str()), upcoming);
        let ck = kept2.as_ref().map(|p| lossy(p));
        let args = vt::with_shell_inputs(&base, ck.as_deref(), None);
        vtproc::run(&bin_path(), &args, Duration::from_secs(90), 64 << 20).map(|r| (r, !js.is_empty()))
    })
    .await??;
    // (No JavaScript runtime: said by yt-dlp, or none given for YouTube — the page offers the «deno» pack once.)
    let js_missing = vt::js_missing(&ran.err, have_rt, JS_OK.load(Ordering::SeqCst), &url);
    if js_missing {
        JS_SEEN_MISSING.store(true, Ordering::SeqCst);
    }
    if ran.code != Some(0) || ran.timed_out {
        let why = if ran.timed_out { "timed out".to_string() } else { format!("yt-dlp exited with {}", ran.code.map(|c| c.to_string()).unwrap_or_else(|| "a signal".into())) };
        return Err(vt::last_line(&ran.err, &why));
    }
    let text = String::from_utf8_lossy(&ran.out).into_owned();
    let j = vidjson::parse(&text).map_err(|e| format!("yt-dlp: unreadable answer ({})", e))?;
    let mut v = vidslim::slim(&j);
    let is_video = v.get("_type").and_then(|k| k.as_str()) != Some("playlist");
    if let vidjson::J::Obj(o) = &mut v {
        if js_missing {
            o.push(("jsRuntime".into(), vidjson::J::s("missing")));
        }
        if is_video && !upcoming {
            let id = vt::info_id(&url, false, if kept.is_some() { "kept" } else { cookies.as_str() });
            if write_private(&info_dir().join(format!("{}.json", id)), text.as_bytes()).is_ok() {
                o.push(("infoId".into(), vidjson::J::s(&id)));
            }
            tidy_info();
        }
    }
    Ok(v.to_json())
}

/* ---------- gallery-dl ---------- */

pub fn gallery_path() -> PathBuf {
    dirs().bin.join(vt::gallery_file(os()))
}

/// gallerydl.cjs fetchBinary: the release's standalone program (its digest checked when published), put in place and
/// asked its version (one that does not answer is removed).
async fn fetch_gallery() -> Result<PathBuf, String> {
    let _flight = match Flight::take(&FETCH_GDL).await {
        Some(f) => f,
        None => return if gallery_path().exists() { Ok(gallery_path()) } else { Err("gallery-dl: not installed".to_string()) },
    };
    std::fs::create_dir_all(&dirs().bin).map_err(|e| e.to_string())?;
    let asset = vt::gallery_asset(os()).ok_or_else(|| "gallery-dl: no binary for this platform".to_string())?;
    let t = vtfetch::text(&urls().gdl_api, Some("application/vnd.github+json")).await.map_err(|e| format!("gallery-dl: {}", e))?;
    let rel: Value = serde_json::from_str(&t).map_err(|e| format!("gallery-dl: {}", e))?;
    let a = rel
        .get("assets")
        .and_then(|x| x.as_array())
        .and_then(|xs| xs.iter().find(|x| x.get("name").and_then(|n| n.as_str()) == Some(asset)))
        .cloned()
        .ok_or_else(|| "gallery-dl: no binary for this platform".to_string())?;
    let want = a.get("digest").and_then(|d| d.as_str()).and_then(vt::digest_hex);
    let url = a.get("browser_download_url").and_then(|u| u.as_str()).unwrap_or("").to_string();
    let part = PathBuf::from(format!("{}.part", lossy(&gallery_path())));
    let never = AtomicBool::new(false);
    let got = vtfetch::fetch(&url, &part, &never, |_, _| {}).await.map_err(|e| format!("gallery-dl: {}", e))?;
    let target = gallery_path();
    let p2 = got.path.clone();
    let sha = got.sha256.clone();
    blocking(move || swap_in("gallery-dl", &p2, &target, want.as_deref(), &sha)).await??;
    Ok(gallery_path())
}

/// kt:galleryList(o) → { title, items } (gallerydl.cjs list: `-j --no-download`, 120 s at most).
pub async fn gallery_list(o: Value) -> Result<Value, String> {
    if !gallery_path().exists() {
        fetch_gallery().await?;
    }
    let url = text_of(&o, "url");
    let cookies = text_of(&o, "cookies");
    let range = text_of(&o, "range");
    let ran = blocking(move || {
        let mut args: Vec<String> = vec!["-j".into(), "--no-download".into()];
        if !cookies.is_empty() {
            args.push("--cookies".into());
            args.push(cookies);
        }
        if !range.is_empty() {
            args.push("--range".into());
            args.push(range);
        }
        args.push(url);
        vtproc::run(&gallery_path(), &args, Duration::from_secs(120), 64 << 20)
    })
    .await??;
    let out = String::from_utf8_lossy(&ran.out).into_owned();
    let failed = ran.code != Some(0) || ran.timed_out;
    if failed && out.is_empty() {
        let why = if ran.timed_out { "timed out".to_string() } else { format!("gallery-dl exited with {}", ran.code.map(|c| c.to_string()).unwrap_or_else(|| "a signal".into())) };
        return Err(vt::gallery_error(&ran.err, &why));
    }
    let j = vidjson::gallery_items(&out)?;
    serde_json::from_str(&j.to_json()).map_err(|e| e.to_string())
}

/* ---------- the commands ---------- */

/// kt:videoInfo(o).
#[tauri::command]
pub async fn kt_video_info(o: Value) -> Result<String, String> {
    info(o).await
}

/// kt:videoCookies({ op }) — 'save' { url } → { site, count }; 'list' → [{ site, count, at }]; 'remove' { site } →
/// { removed }; 'site' { url } → { site, kept }. A sign-in kept per site for yt-dlp (never a cookie's value answered).
#[tauri::command]
pub async fn kt_video_cookies(app: AppHandle, o: Value) -> Result<Value, String> {
    let op = text_of(&o, "op");
    match op.as_str() {
        "list" => blocking(list_cookies).await,
        "remove" => {
            let site = text_of(&o, "site");
            let r = blocking(move || remove_cookies(&site)).await?;
            Ok(json!({ "removed": r }))
        }
        "save" => {
            let url = text_of(&o, "url");
            // (Off the main thread: WebView2 deadlocks a cookie call made on it.)
            blocking(move || save_cookies(&app, &url)).await?
        }
        "site" => {
            let url = text_of(&o, "url");
            Ok(json!({ "site": vt::cookie_site(&url), "kept": cookie_file_for(&url).is_some() }))
        }
        _ => Err("unknown".to_string()),
    }
}

/// kt:videoJsRuntime (the Tauri shell's own; the page feature-detects it) → { missing, seen, pack, installed, runtime }.
#[tauri::command]
pub async fn kt_video_js_runtime() -> Result<Value, String> {
    let mut v = blocking(js_runtime_state).await?;
    if let Some(o) = v.as_object_mut() {
        o.insert("seen".into(), json!(JS_SEEN_MISSING.load(Ordering::SeqCst)));
    }
    Ok(v)
}

/// kt:videoReady → { ok, version } or { ok: false, why }; the fetch's progress as kt:update-progress (what: yt-dlp).
#[tauri::command]
pub async fn kt_video_ready(app: AppHandle) -> Result<Value, String> {
    let mut last = Instant::now() - Duration::from_secs(1);
    let tell: Progress = Box::new(move |got, total| {
        if last.elapsed() < Duration::from_millis(200) && got < total {
            return;
        }
        last = Instant::now();
        let pct = if total > 0 { ((got as f64 / total as f64) * 100.0).round() as u64 } else { 0 };
        let _ = app.emit("kt:update-progress", json!({ "pct": pct, "got": got, "total": total, "what": "yt-dlp" }));
    });
    match ensure(Some(tell)).await {
        Ok(_) => Ok(json!({ "ok": true, "version": blocking(version).await? })),
        Err(e) => Ok(json!({ "ok": false, "why": e })),
    }
}

/// kt:videoVersion → { version, ready, date, nightly, channel, checked, back }: «back» the version «Go back» goes to
/// (null: none), «date» the day it was made — for the app's own yt-dlp.
#[tauri::command]
pub async fn kt_video_version() -> Result<Value, String> {
    let ready = have_binary();
    let v = if ready { blocking(version).await? } else { None };
    let mut o = json!({ "version": v, "ready": ready, "channel": channel(), "date": v.as_deref().and_then(vk::date_of), "nightly": v.as_deref().map(vk::is_nightly) });
    if ready && is_managed() {
        o["checked"] = json!(read_stamp().and_then(|s| s.get("checked").and_then(|x| x.as_u64())));
        o["back"] = json!(blocking(vtkeep::olds).await?.first());
    }
    Ok(o)
}

/// kt:videoUpdate({ changed }) → { version, latest, updated } (looked for now).
#[tauri::command]
pub async fn kt_video_update(o: Option<Value>) -> Result<Value, String> {
    update(true, truthy(o.as_ref().and_then(|o| o.get("changed")))).await
}

/// kt:videoRollback → { version }.
#[tauri::command]
pub async fn kt_video_rollback() -> Result<Value, String> {
    let v = blocking(vtkeep::go_back).await??;
    forget_version();
    Ok(json!({ "version": v }))
}

/// kt:videoBinary(o) → { path, managed, olds, min }; o.path (a string) chooses the user's own program ('' none).
#[tauri::command]
pub async fn kt_video_binary(o: Value) -> Result<Value, String> {
    if let Some(Value::String(p)) = o.get("path") {
        set_custom_path(p);
    }
    let olds = blocking(vtkeep::olds).await?;
    Ok(json!({ "path": lossy(&bin_path()), "managed": is_managed(), "olds": olds, "min": vt::MIN_VERSION }))
}

/// kt:isVideoHost(u): a site yt-dlp is always asked about.
#[tauri::command]
pub async fn kt_is_video_host(u: String) -> Result<bool, String> {
    Ok(vt::is_video_host(&u))
}

/// kt:galleryList(o) → { title, items }.
#[tauri::command]
pub async fn kt_gallery_list(o: Value) -> Result<Value, String> {
    gallery_list(o).await
}

/// kt:galleryReady → { ready, version }.
#[tauri::command]
pub async fn kt_gallery_ready() -> Result<Value, String> {
    let ready = gallery_path().exists();
    let v = if ready { blocking(|| version_of(&gallery_path(), Duration::from_secs(10))).await? } else { None };
    Ok(json!({ "ready": ready, "version": v }))
}
