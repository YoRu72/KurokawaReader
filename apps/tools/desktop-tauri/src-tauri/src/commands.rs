// desktop/main.cjs's `ipcMain.handle('kt:*')` channels as Tauri commands: kt:xyz → kt_xyz (stage 1: files, dialogs,
// clipboard, http, update check; stage 2: the download engine, engine.rs; stage P3's file functions and the Files
// page's jobs: filecmds.rs). Every command is async so it runs on the async runtime, never on the main thread (the
// blocking dialogs need that); the engine's work, which is synchronous, goes through spawn_blocking. Arguments come
// from bridge.js under the keys named here (p, ps, o, id, index, …). Since stage P3 the bodies of the shell's own
// channels are the shared crate's (kurokawa_shell: shell, files, hash, net — the same code the Reader runs); these are
// thin wrappers under Tools' names.
use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use kurokawa_shell::shell::{self, downloads_dir, home_dir, lossy, text_of};
use kurokawa_shell::{files, hash, net, util};

use crate::engine::{self, Engine};

/// Where downloads go when nothing else was chosen: <Downloads>/Kurokawa, as desktop/main.cjs gives aria2.
pub fn default_dir(app: &AppHandle) -> PathBuf {
    downloads_dir(app).join("Kurokawa")
}

/* ---------- the engine (engine.rs) ---------- */

/// The engine's work run off the async runtime: f(engine) → its result.
async fn with_engine<T, F>(f: F) -> Result<T, String>
where
    F: FnOnce(Arc<Engine>) -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    let e = match engine::get() {
        Some(e) => e,
        None => return Err("engine".to_string()),
    };
    let joined = tauri::async_runtime::spawn_blocking(move || f(e)).await;
    match joined {
        Ok(r) => r,
        Err(err) => Err(err.to_string()),
    }
}

/// JavaScript's truthiness of a value.
fn truthy_value(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|x| x != 0.0 && !x.is_nan()).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn id_text(id: &Value) -> String {
    match id {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn state_now() -> Value {
    match engine::get() {
        Some(e) => e.state(),
        None => {
            json!({ "available": false, "reason": "", "os": util::node_platform(), "arch": util::node_arch() })
        }
    }
}

/// kt:state: { available, reason, os, arch }.
#[tauri::command]
pub async fn kt_state() -> Result<Value, String> {
    Ok(state_now())
}

/// kt:engineRetry: aria2c started if it is not running («Try again»), then the state.
#[tauri::command]
pub async fn kt_engine_retry() -> Result<Value, String> {
    let _ = with_engine(|e| Ok(e.ensure())).await;
    Ok(state_now())
}

/// kt:list: the downloads (the last list while aria2c is down), then the video tasks (stage P5, main.cjs allTasks).
#[tauri::command]
pub async fn kt_list() -> Result<Value, String> {
    let aria = with_engine(|e| Ok(e.list().unwrap_or_else(|_| e.last()))).await.unwrap_or(Value::Array(Vec::new()));
    Ok(crate::vtjobs::merged(aria))
}

/// kt:add(o): a download; aria2c started first if it is not running. o.video: a video job run by yt-dlp (stage P5,
/// vtjobs.rs) — `{ ...o.video, url: o.source.url, dir: o.dir || the engine's folder, paused, meta }`, as main.cjs.
#[tauri::command]
pub async fn kt_add(app: AppHandle, o: Value) -> Result<Value, String> {
    if let Some(v) = o.get("video").filter(|v| truthy_value(v)) {
        let mut job = match v {
            Value::Object(m) => m.clone(),
            _ => serde_json::Map::new(),
        };
        let url = o.get("source").and_then(|s| s.get("url")).cloned().unwrap_or(Value::Null);
        job.insert("url".into(), url);
        let dir = match o.get("dir") {
            Some(d) if truthy_value(d) => d.clone(),
            _ => json!(lossy(&default_dir(&app))),
        };
        job.insert("dir".into(), dir);
        job.insert("paused".into(), o.get("paused").cloned().unwrap_or(Value::Null));
        job.insert("meta".into(), o.get("meta").cloned().unwrap_or(Value::Null));
        let job = Value::Object(job);
        return tauri::async_runtime::spawn_blocking(move || crate::vtjobs::add(&job)).await.map_err(|e| e.to_string())?;
    }
    with_engine(move |e| {
        e.ensure();
        e.add(&o)
    })
    .await
}

// (A video task's id — stage P5 — goes to its job, as main.cjs isVideoId.)
#[tauri::command]
pub async fn kt_pause(id: Value) -> Result<(), String> {
    let id = id_text(&id);
    if crate::vtjobs::has(&id) {
        return tauri::async_runtime::spawn_blocking(move || crate::vtjobs::pause(&id)).await.map_err(|e| e.to_string());
    }
    with_engine(move |e| e.pause(&id)).await
}

#[tauri::command]
pub async fn kt_resume(id: Value) -> Result<(), String> {
    let id = id_text(&id);
    // (Stage P9: a handed-over download the earlier Kurokawa Tools runs now is not resumed here — ownerlock.rs.)
    let id2 = id.clone();
    if tauri::async_runtime::spawn_blocking(move || crate::ownerlock::resume_refused(&id2)).await.unwrap_or(false) {
        return Err("kt-owner:held".to_string());
    }
    if crate::vtjobs::has(&id) {
        crate::vtjobs::resume(&id);
        return Ok(());
    }
    with_engine(move |e| e.resume(&id)).await
}

#[tauri::command]
pub async fn kt_remove(id: Value, del: bool) -> Result<(), String> {
    let id = id_text(&id);
    if crate::vtjobs::has(&id) {
        return tauri::async_runtime::spawn_blocking(move || crate::vtjobs::remove(&id, del)).await.map_err(|e| e.to_string());
    }
    with_engine(move |e| e.remove(&id, del)).await
}

/// kt:setFiles(id, priorities): which files of a torrent are fetched.
#[tauri::command]
pub async fn kt_set_files(id: Value, p: Value) -> Result<(), String> {
    let id = id_text(&id);
    let mut pr: Vec<i64> = Vec::new();
    if let Value::Array(xs) = &p {
        for x in xs.iter() {
            pr.push(x.as_i64().unwrap_or(0));
        }
    }
    with_engine(move |e| e.set_files(&id, &pr)).await
}

/// kt:setUrl(id, url) → the download's id (a new one when it had to be added again).
#[tauri::command]
pub async fn kt_set_url(id: Value, url: Value) -> Result<String, String> {
    let id = id_text(&id);
    let url = id_text(&url);
    with_engine(move |e| e.set_url(&id, &url)).await
}

/// kt:move(id, how): −2 first, −1 up, 1 down, 2 last in the queue.
#[tauri::command]
pub async fn kt_move(id: Value, how: Value) -> Result<(), String> {
    let id = id_text(&id);
    let how = how
        .as_i64()
        .or_else(|| how.as_f64().map(|f| f as i64))
        .unwrap_or(0);
    with_engine(move |e| e.move_task(&id, how)).await
}

/// kt:setLimits({ down, up }): bytes per second, 0 none.
#[tauri::command]
pub async fn kt_set_limits(l: Value) -> Result<(), String> {
    crate::vtnext::set_limits(l.get("down").and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0) as u64);
    with_engine(move |e| e.set_limits(&l)).await
}

/// kt:configure(o): the engine's settings (aria2-config.json), applied to the running aria2c where it can.
#[tauri::command]
pub async fn kt_configure(o: Value) -> Result<(), String> {
    // (The video jobs' own — how many at once, their speed, yt-dlp's releases, going on after the app was ended —:
    // theirs, not aria2's.)
    if let Some(n) = o.get("maxVideo").and_then(|v| v.as_f64()) {
        crate::vtjobs::set_max(n.max(1.0) as usize);
    }
    let o2 = o.clone();
    crate::vtools::blocking(move || crate::vtnext::configure(&o2)).await?;
    if o.as_object().map(|m| !m.is_empty() && m.keys().all(|k| ["maxVideo", "videoLimit", "ytChannel", "continueAfterKill"].contains(&k.as_str()))).unwrap_or(false) {
        return Ok(());
    }
    with_engine(move |e| e.configure(&o)).await
}

/// kt:torrentInfo(source): { name, infoHash, total, files }.
#[tauri::command]
pub async fn kt_torrent_info(s: Value) -> Result<Value, String> {
    with_engine(move |e| {
        e.ensure();
        e.torrent_info(&s)
    })
    .await
}

/// kt:rename({ id, name }) → the name given.
#[tauri::command]
pub async fn kt_rename(o: Value) -> Result<String, String> {
    let id = text_of(&o, "id");
    let name = text_of(&o, "name");
    with_engine(move |e| e.rename(&id, &name)).await
}

/* ---------- files ---------- */

#[tauri::command]
pub async fn kt_default_dir(app: AppHandle) -> Result<String, String> {
    Ok(lossy(&default_dir(&app)))
}

#[tauri::command]
pub async fn kt_roots(app: AppHandle) -> Result<Value, String> {
    let mut candidates: Vec<String> = vec![lossy(&default_dir(&app)), lossy(&downloads_dir(&app))];
    if let Ok(v) = app.path().video_dir() {
        candidates.push(lossy(&v));
    }
    candidates.push(lossy(&home_dir(&app)));
    let mut roots: Vec<String> = Vec::new();
    for c in candidates {
        if !c.is_empty() && !roots.contains(&c) {
            roots.push(c);
        }
    }
    Ok(json!({ "roots": roots }))
}

#[tauri::command]
pub async fn kt_list_dir(p: String) -> Result<Value, String> {
    Ok(shell::list_dir_value(&p))
}

#[tauri::command]
pub async fn kt_path_info(p: String) -> Result<Value, String> {
    Ok(shell::path_info_value(&p))
}

#[tauri::command]
pub async fn kt_exists(ps: Vec<String>) -> Result<Vec<bool>, String> {
    Ok(files::exists_all(&ps))
}

#[tauri::command]
pub async fn kt_siblings(p: String) -> Result<Vec<String>, String> {
    Ok(files::siblings(&p))
}

/// The file's bytes, handed to the page as an ArrayBuffer (not a JSON array of numbers).
#[tauri::command]
pub async fn kt_read_file(p: String) -> Result<tauri::ipc::Response, String> {
    shell::read_file_response(&p)
}

#[tauri::command]
pub async fn kt_write_text(o: Value) -> Result<Value, String> {
    files::write_text(&text_of(&o, "path"), &text_of(&o, "text")).map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn kt_write_temp(o: Value) -> Result<String, String> {
    let f = files::write_temp(&std::env::temp_dir(), &text_of(&o, "name"), &text_of(&o, "text"))
        .map_err(|e| e.to_string())?;
    Ok(lossy(&f))
}

#[tauri::command]
pub async fn kt_write_temp_bytes(o: Value) -> Result<String, String> {
    let bytes = util::b64_decode(&text_of(&o, "b64"));
    let f = files::write_temp_bytes(&std::env::temp_dir(), &text_of(&o, "sub"), &text_of(&o, "name"), &bytes)
        .map_err(|e| e.to_string())?;
    Ok(lossy(&f))
}

/// kt:writeBytes({ path, b64 }): the bytes written to the path, its folder made if missing (Capture's grid sheet: no
/// temporary file and no ffmpeg run to copy it into place).
#[tauri::command]
pub async fn kt_write_bytes(o: Value) -> Result<Value, String> {
    let p = text_of(&o, "path");
    if p.is_empty() {
        return Err("no path".to_string());
    }
    let bytes = util::b64_decode(&text_of(&o, "b64"));
    if let Some(d) = std::path::Path::new(&p).parent() {
        if !d.as_os_str().is_empty() {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
    }
    files::write_over(std::path::Path::new(&p), &bytes).map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true }))
}

/// kt:saveBytes({ dir, name, b64 }): the bytes written to <download folder>/dir/name, its folders made → { path }. The
/// path is kept inside the download folder (kt_core::savebytes::confine).
#[tauri::command]
pub async fn kt_save_bytes(app: AppHandle, o: Value) -> Result<Value, String> {
    let f = kt_core::savebytes::confine(&default_dir(&app), &text_of(&o, "dir"), &text_of(&o, "name"))?;
    let bytes = util::b64_decode(&text_of(&o, "b64"));
    if bytes.is_empty() {
        return Err("no bytes".to_string());
    }
    if let Some(d) = f.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    files::write_over(&f, &bytes).map_err(|e| e.to_string())?;
    Ok(json!({ "path": lossy(&f) }))
}

/// kt:revealPath(p): the file shown in its folder, selected where this build's opener can.
#[tauri::command]
pub async fn kt_reveal_path(app: AppHandle, p: String) -> Result<(), String> {
    crate::filecmds::reveal(&app, &p)
}

#[tauri::command]
pub async fn kt_remove_file(p: String) -> Result<Value, String> {
    files::remove_file(&p);
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn kt_hash_file(p: String) -> Result<Value, String> {
    let joined = tauri::async_runtime::spawn_blocking(move || hash::hash_file(&p)).await;
    let h = match joined {
        Ok(r) => r?,
        Err(e) => return Err(e.to_string()),
    };
    Ok(json!({ "md5": h.md5, "sha1": h.sha1, "sha256": h.sha256, "size": h.size }))
}

/* ---------- opening things ---------- */

#[tauri::command]
pub async fn kt_open_path(app: AppHandle, p: String) -> Result<(), String> {
    shell::open_path(&app, p)
}

#[tauri::command]
pub async fn kt_open_external(app: AppHandle, u: String) -> Result<(), String> {
    shell::open_external(&app, u)
}

/// kt:open(id, fileIndex): a task's file opened with its program, or shown in its folder (fileIndex −1, or a file
/// that cannot be opened) — chosen there where this build's opener can (filecmds::reveal).
#[tauri::command]
pub async fn kt_open(app: AppHandle, id: Value, index: Option<i64>) -> Result<(), String> {
    let idt = id_text(&id);
    let i = index.unwrap_or(0);
    let p = if crate::vtjobs::has(&idt) { crate::vtjobs::file_of(&idt) } else { with_engine(move |e| e.file_of(&idt, i)).await? };
    if index == Some(-1) || (index.is_none() && p.is_empty()) {
        return crate::filecmds::reveal(&app, &p);
    }
    match shell::open_path(&app, p.clone()) {
        Ok(()) => Ok(()),
        Err(_) => crate::filecmds::reveal(&app, &p),
    }
}

/* ---------- dialogs ---------- */

#[tauri::command]
pub async fn kt_pick_dir(app: AppHandle) -> Result<Option<String>, String> {
    shell::pick_dir(&app)
}

/// kt:pickFile({ multiple?, filters?: [{ name, extensions }] }) → the paths, or null when cancelled.
#[tauri::command]
pub async fn kt_pick_file(app: AppHandle, o: Value) -> Result<Option<Vec<String>>, String> {
    shell::pick_files(&app, &o)
}

/// kt:saveText({ name, text }): a save dialog in Downloads; the text written where chosen → { path | null }.
#[tauri::command]
pub async fn kt_save_text(app: AppHandle, o: Value) -> Result<Value, String> {
    shell::save_text(&app, &o)
}

/// → { text, unclean }: the last run's panic report (once) and whether it ended without a normal exit — kt-core crashlog.rs.
#[tauri::command]
pub async fn kt_last_crash() -> Result<Value, String> {
    let p = kt_core::crashlog::take();
    Ok(serde_json::json!({ "text": p.text, "unclean": p.unclean }))
}

/* ---------- clipboard ---------- */

#[tauri::command]
pub async fn kt_clipboard_text(app: AppHandle) -> Result<String, String> {
    Ok(shell::clipboard_text(&app))
}

/// A file put on the clipboard as a file (copyfile.rs): the system's own tool, on a blocking thread.
#[tauri::command]
pub async fn kt_copy_file(p: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || crate::copyfile::copy(&p)).await.map_err(|e| e.to_string())?
}

/* ---------- network ---------- */

#[tauri::command]
pub async fn kt_http(o: Value) -> Result<Value, String> {
    let no_redirect = o.get("noRedirect").and_then(|v| v.as_bool()).unwrap_or(false);
    let max = o.get("maxBytes").and_then(|v| v.as_f64()).filter(|m| *m > 0.0).map(|m| m as usize);
    if !no_redirect && max.is_none() {
        return net::http(&o).await;
    }
    http_checked(&o, no_redirect, max).await
}

/// The torrent network check's UDP half (netcheck.rs): a UDP tracker's connect and the DHT routers' find_node, on a
/// blocking thread (std sockets, a few seconds at most). The HTTPS half is the page's own, through kt_http.
#[tauri::command]
pub async fn kt_net_check() -> Result<Value, String> {
    let (udp, dht) = tauri::async_runtime::spawn_blocking(crate::netcheck::run).await.map_err(|e| e.to_string())?;
    Ok(json!({ "udp": { "ok": udp.ok, "host": udp.host }, "dht": { "ok": dht.ok, "host": dht.host, "nodes": dht.nodes } }))
}

/// kt:http with the plugin proxy's limits: `noRedirect` — a 3xx handed back as it is (the page checks each hop's host
/// itself before asking for the next); `maxBytes` — the body read only that far, the rest never downloaded
/// (`truncated` says so).
async fn http_checked(o: &Value, no_redirect: bool, max: Option<usize>) -> Result<Value, String> {
    let url = text_of(o, "url");
    let m = text_of(o, "method");
    let m = if m.is_empty() { "GET".to_string() } else { m.to_uppercase() };
    let method = reqwest::Method::from_bytes(m.as_bytes()).map_err(|e| e.to_string())?;
    // (`isolated`: a plugin's request — no cookie of the app's sent or kept.)
    let isolated = o.get("isolated").and_then(|v| v.as_bool()).unwrap_or(false);
    let client = if no_redirect && isolated {
        net::client_isolated_no_redirect()?
    } else if no_redirect {
        net::client_no_redirect()?
    } else {
        net::client()?
    };
    let mut rb = client.request(method, url.as_str());
    if let Some(ms) = o.get("timeoutMs").and_then(|v| v.as_f64()).filter(|m| *m > 0.0) {
        rb = rb.timeout(std::time::Duration::from_millis(ms.min(600_000.0) as u64));
    }
    if let Some(Value::Object(h)) = o.get("headers") {
        for (k, v) in h.iter() {
            let val = match v {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            rb = rb.header(k.as_str(), val.as_str());
        }
    }
    let body = text_of(o, "body");
    if !body.is_empty() {
        if o.get("bodyBase64").and_then(|v| v.as_bool()).unwrap_or(false) {
            rb = rb.body(util::b64_decode(&body));
        } else {
            rb = rb.body(body);
        }
    }
    let mut resp = rb.send().await.map_err(|e| e.to_string())?;
    let status: u16 = resp.status().as_u16();
    let final_url: String = resp.url().to_string();
    let mut headers = serde_json::Map::new();
    for (k, v) in resp.headers().iter() {
        let key = k.as_str().to_ascii_lowercase();
        let val = String::from_utf8_lossy(v.as_bytes()).into_owned();
        let joined = match headers.get(&key) {
            Some(Value::String(prev)) => format!("{}, {}", prev, val),
            _ => val,
        };
        headers.insert(key, Value::String(joined));
    }
    let cap = max.unwrap_or(usize::MAX);
    let mut bytes: Vec<u8> = Vec::new();
    let mut truncated = false;
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        let room = cap - bytes.len();
        if chunk.len() > room {
            bytes.extend_from_slice(&chunk[..room]);
            truncated = true;
            break;
        }
        bytes.extend_from_slice(&chunk);
    }
    let binary = o.get("binary").and_then(|v| v.as_bool()).unwrap_or(false);
    let body = if binary { util::b64_encode(&bytes) } else { String::from_utf8_lossy(&bytes).into_owned() };
    Ok(json!({ "status": status, "url": final_url, "headers": Value::Object(headers), "body": body, "truncated": truncated }))
}

/// kt:setDoh({ provider, allowSystem }) → { provider, allowSystem, on }: DNS over HTTPS for the app's own requests and
/// aria2's (0.21 P9: dohtools.rs — kt-core's dohchain; «off», «auto», a provider's id, or the user's own address).
/// As Electron, the page sets it again at each start. (What the page's web view fetches itself keeps the system's
/// DNS: ../PORTING.md.)
#[tauri::command]
pub async fn kt_set_doh(o: Value) -> Result<Value, String> {
    let p = text_of(&o, "provider");
    let p = if p.is_empty() { "off".to_string() } else { p };
    let allow = o.get("allowSystem").and_then(|v| v.as_bool()).unwrap_or(false);
    Ok(tauri::async_runtime::spawn_blocking(move || crate::dohtools::apply(&p, allow)).await.map_err(|e| e.to_string())?)
}

/// kt:dohProbe() → the status (kt:dohStatus) with { ok, resolver, ms } or { ok: false, why }: every resolver asked a
/// known name at once, each one's time and health kept — «auto» then asks the quickest healthy one first.
#[tauri::command]
pub async fn kt_doh_probe() -> Result<Value, String> {
    Ok(crate::dohtools::probe(true).await)
}

/// kt:dohStatus() → the resolvers and their health, the order, the counters, the proxy aria2 uses.
#[tauri::command]
pub async fn kt_doh_status() -> Result<Value, String> {
    Ok(crate::dohtools::status())
}

/// kt:dohUsed({ hosts }) → { on, hosts: { host: { via, at } } }: what answered each name (the details pages' line).
#[tauri::command]
pub async fn kt_doh_used(o: Value) -> Result<Value, String> {
    let hosts: Vec<String> = o.get("hosts").and_then(|h| h.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).take(64).collect()).unwrap_or_default();
    Ok(crate::dohtools::used(&hosts))
}

/// kt:checkUpdate: the newest tools-v* release (they are all pre-releases) newer than this one.
#[tauri::command]
pub async fn kt_check_update(app: AppHandle, o: Value) -> Result<Value, String> {
    let _ = o;
    let current = app.package_info().version.to_string();
    net::check_update(&current).await
}
