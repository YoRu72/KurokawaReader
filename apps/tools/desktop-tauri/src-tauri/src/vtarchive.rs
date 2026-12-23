// The archive of the videos downloaded (kt-core videoarchive.rs): a file beside the jobs' list, written by the shell the
// moment a video is there, so it is right with the page closed and after a restart. And the subtitles asked for a video
// that is finished (vtjobs.rs).
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use kt_core::videoarchive as va;
use serde_json::{json, Value};

static ONE: Mutex<()> = Mutex::new(());
fn file() -> PathBuf {
    crate::vtools::dirs().data.join("video-archive.txt")
}
fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
fn all() -> Vec<va::Entry> {
    va::read(&std::fs::read_to_string(file()).unwrap_or_default())
}
/// Written whole beside it, then put in its place.
fn put(xs: &[va::Entry]) -> Result<(), String> {
    let (f, t) = (file(), file().with_extension("new"));
    std::fs::write(&t, va::write(xs)).and_then(|_| std::fs::rename(&t, &f)).map_err(|e| e.to_string())
}
pub fn finished(key: &str, title: &str) {
    let _g = ONE.lock();
    if let Some(l) = va::line(key, now(), title) {
        let _ = std::fs::OpenOptions::new().create(true).append(true).open(file()).and_then(|mut f| f.write_all(l.as_bytes()));
    }
}
fn strings(o: &Value, k: &str) -> Vec<String> {
    o.get(k).and_then(|x| x.as_array()).map(|xs| xs.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect()).unwrap_or_default()
}
/// kt:videoArchive { op: 'list' | 'add' | 'remove' | 'clear', keys?, items?: [[key, at, title]] } → { items: [[key, at, title]] }.
#[tauri::command]
pub async fn kt_video_archive(o: Value) -> Result<Value, String> {
    crate::vtools::blocking(move || {
        let _g = ONE.lock();
        let mut xs = all();
        match o.get("op").and_then(|x| x.as_str()).unwrap_or("list") {
            "add" => {
                let more = o.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                let s = |v: Option<&Value>| v.and_then(|x| x.as_str()).unwrap_or("").to_string();
                xs.extend(more.iter().map(|e| va::Entry { key: s(e.get(0)), at: e.get(1).and_then(|n| n.as_f64()).map(|n| n as u64).unwrap_or_else(now), title: s(e.get(2)) }));
                xs = va::read(&va::write(&xs));
                put(&xs)?;
            }
            "remove" => {
                let gone: std::collections::HashSet<String> = strings(&o, "keys").into_iter().collect();
                xs.retain(|e| !gone.contains(&e.key));
                put(&xs)?;
            }
            "clear" => {
                xs.clear();
                put(&xs)?;
            }
            _ => {}
        }
        Ok(json!({ "items": xs.iter().map(|e| json!([e.key, e.at, e.title])).collect::<Vec<_>>() }))
    })
    .await?
}
/// kt:videoSubs { id, langs, args } → { ok }.
#[tauri::command]
pub async fn kt_video_subs(o: Value) -> Result<Value, String> {
    let id = o.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
    Ok(json!({ "ok": crate::vtjobs::subs(&id, strings(&o, "langs"), o.get("args").cloned()) }))
}
