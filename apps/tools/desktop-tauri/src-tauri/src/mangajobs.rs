// Chapters downloaded for the Manga section on a computer (src/manga/jobsNative.ts; the same names on Android:
// KtMangaJobs.java). The queue itself is the engine's (core/kt-manga, jobs/Jobs.kt): on the disk, page by page, packed as
// CBZ. Here is what the app adds: the page's calls handed on, the engine started again while something is left to do, and
// what changes told to the page (kt:mangaJob). Nothing is downloaded by this file.
// Tests: `cargo test mangajobs`.
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Duration;

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter};

use crate::mangarun::Running;
use crate::vtools::blocking;
use crate::{commands, manga};

const JOB: &str = "kt:mangaJob";
/// As many jobs as one question to the engine holds.
const PART: usize = 100;

static APP: OnceLock<AppHandle> = OnceLock::new();

fn dir() -> PathBuf {
    manga::data().join("manga").join("jobs")
}
/// Something would go on by itself: the engine keeps this file for as long as that is so.
fn unfinished(d: &Path) -> bool {
    d.join("unfinished").is_file()
}

/* ---------- what the page asks ---------- */

/// One question; an answer that is a fault is one here too, by what the engine says of it.
fn ask(r: &Running, path: &str, body: &Value) -> Result<Value, String> {
    let (status, text) = r.ask(path, body)?;
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status < 400 {
        return Ok(v);
    }
    Err(v["error"]["message"].as_str().map(str::to_string).unwrap_or_else(|| format!("HTTP {}", status)))
}

/// What is added, in parts: the engine takes no question of any length. `root`: where files go when no folder was chosen.
fn parts(o: &Value, root: &str) -> Vec<Value> {
    let none = Vec::new();
    let jobs = o["jobs"].as_array().unwrap_or(&none);
    let mut out: Vec<Value> = if jobs.is_empty() { vec![json!({ "jobs": [] })] } else { jobs.chunks(PART).map(|c| json!({ "jobs": c })).collect() };
    if let Some(m) = o["options"].as_object() {
        let mut m = m.clone();
        if m.get("root").and_then(|r| r.as_str()).unwrap_or("").is_empty() {
            m.insert("root".to_string(), json!(root));
        }
        out[0]["options"] = Value::Object(m);
    }
    if o["order"].is_array() {
        let last = out.len() - 1;
        out[last]["order"] = o["order"].clone();
    }
    out
}

/// kt:mangaJobAdd({ jobs?, order?, options? }).
#[tauri::command]
pub async fn kt_manga_job_add(app: AppHandle, o: Value) -> Result<(), String> {
    let root = commands::default_dir(&app).to_string_lossy().into_owned();
    blocking(move || {
        let r = manga::open(None)?;
        for p in parts(&o, &root) {
            ask(&r, "/jobs/add", &p)?;
        }
        watch();
        Ok(())
    })
    .await?
}

async fn tell(o: Value, what: &'static str) -> Result<(), String> {
    blocking(move || {
        if !o["ids"].as_array().is_some_and(|l| !l.is_empty()) {
            return Ok(());
        }
        // (Without the engine's pack only the files are here: what is to go can still go.)
        if manga::installed().is_none() {
            return match what {
                "remove" => {
                    remove_by_hand(&dir(), &o["ids"]);
                    if let Some(app) = APP.get() {
                        let _ = app.emit(JOB, json!({ "jobs": [], "gone": o["ids"] }));
                    }
                    Ok(())
                }
                "resume" => Err("noPack".to_string()),
                _ => Ok(()),
            };
        }
        ask(&*manga::open(None)?, &format!("/jobs/{}", what), &json!({ "ids": o["ids"] }))?;
        watch();
        Ok(())
    })
    .await?
}
/// kt:mangaJobPause({ ids }), kt:mangaJobResume({ ids }), kt:mangaJobRemove({ ids }).
#[tauri::command]
pub async fn kt_manga_job_pause(o: Value) -> Result<(), String> {
    tell(o, "pause").await
}
#[tauri::command]
pub async fn kt_manga_job_resume(o: Value) -> Result<(), String> {
    tell(o, "resume").await
}
#[tauri::command]
pub async fn kt_manga_job_remove(o: Value) -> Result<(), String> {
    tell(o, "remove").await
}

/// kt:mangaJobList() → { jobs }: from the engine when it runs or has something to do, else from the files. Nothing is
/// started only to look.
#[tauri::command]
pub async fn kt_manga_job_list() -> Result<Value, String> {
    blocking(|| {
        let r = manga::running().or_else(|| if unfinished(&dir()) { manga::open(None).ok() } else { None });
        let said = r.and_then(|r| ask(&r, "/jobs/list", &json!({})).ok()).filter(|v| v["jobs"].is_array());
        watch();
        Ok(said.unwrap_or_else(|| json!({ "jobs": kept(&dir()) })))
    })
    .await?
}

/* ---------- its files, when it is not running ---------- */

fn read(f: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(f).ok()?).ok()
}
/// <the job's key>.json, each of them.
fn files(d: &Path) -> Vec<(String, PathBuf)> {
    let mut out: Vec<(String, PathBuf)> = std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).filter_map(|p| {
        let k = p.file_name()?.to_str()?.strip_suffix(".json")?.to_string();
        (k.len() == 20 && k.bytes().all(|b| b.is_ascii_hexdigit())).then_some((k, p))
    }).collect();
    out.sort();
    out
}
/// The jobs as the engine left them, the waiting ones in the order they run.
fn kept(d: &Path) -> Vec<Value> {
    let order: Vec<String> = read(&d.join("order.json")).and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
    let at = |k: &str| order.iter().position(|o| o == k).unwrap_or(usize::MAX);
    let mut l = files(d);
    l.sort_by_key(|(k, _)| at(k));
    l.iter().filter_map(|(_, p)| read(p)).filter(|j| j["id"].is_string()).map(|mut j| {
        if j["stage"] == "downloading" {
            j["stage"] = json!("waiting");
        }
        j
    }).collect()
}
fn remove_by_hand(d: &Path, ids: &Value) {
    let gone: HashSet<&str> = ids.as_array().into_iter().flatten().filter_map(|v| v.as_str()).collect();
    for (k, p) in files(d) {
        let Some(j) = read(&p).filter(|j| j["id"].as_str().is_some_and(|i| gone.contains(i))) else { continue };
        if let Some(f) = j["file"].as_str().filter(|f| f.ends_with(".cbz")).map(PathBuf::from) {
            // (Not another file put under that name since.)
            let made = std::fs::metadata(&f).is_ok_and(|m| Some(m.len()) == j["bytes"].as_u64());
            // (Its folder too when that was the last one in it: a folder that is not empty stays.)
            if made && std::fs::remove_file(&f).is_ok() {
                let _ = f.parent().map(std::fs::remove_dir);
            }
        }
        let _ = std::fs::remove_dir_all(d.join("pages").join(&k));
        let _ = std::fs::remove_file(&p);
    }
}

/* ---------- going on, and telling the page ---------- */

/// The app was opened: what was left goes on, once the app itself is ready.
pub fn at_start(app: &AppHandle) {
    let _ = APP.set(app.clone());
    if unfinished(&dir()) {
        later(Duration::from_secs(10));
    }
}
/// Its engine was started, by whoever needed it: it takes up what it had as soon as somebody asks for it.
pub fn engine_here() {
    if unfinished(&dir()) {
        watch();
    }
}
/// (Unless the engine was ended on purpose, or ends over and over: manga.rs.)
pub fn later(wait: Duration) {
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        if unfinished(&dir()) && manga::running().is_none() && manga::may_go_on() {
            if let Err(e) = manga::open(None) {
                eprintln!("manga: downloads not taken up: {}", e);
            }
        }
    });
}

static WATCHED: AtomicBool = AtomicBool::new(false);
/// What changes, told to the page: the engine is asked with a question it answers when there is something to say, or
/// after a while. One such thread, for as long as the engine lives.
fn watch() {
    let Some(app) = APP.get() else { return };
    if WATCHED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        while let Some(r) = manga::running() {
            // (Another engine counts anew, and what it did before we listened is told as well.)
            let mut since = 0;
            while let Ok(v) = ask(&r, "/jobs/watch", &json!({ "since": since })) {
                since = v["seq"].as_i64().unwrap_or(since);
                if let Some(e) = event(v) {
                    let _ = app.emit(JOB, e);
                }
            }
            if r.alive() {
                std::thread::sleep(Duration::from_secs(1));
            }
        }
        WATCHED.store(false, Ordering::SeqCst);
        // (It ended by itself in the middle of something, or was ended for a moment: started again a little later.)
        if unfinished(&dir()) {
            later(Duration::from_secs(5));
        }
    });
}
/// The page's event out of an answer; nothing changed: none.
fn event(v: Value) -> Option<Value> {
    let Value::Object(m) = v else { return None };
    let mut out: Map<String, Value> = m.into_iter().filter(|(k, v)| (k == "jobs" || k == "gone") && v.as_array().is_some_and(|l| !l.is_empty())).collect();
    if out.is_empty() {
        return None;
    }
    out.entry("jobs").or_insert_with(|| json!([]));
    Some(Value::Object(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn added_in_parts() {
        let jobs: Vec<Value> = (0..250).map(|i| json!({ "id": format!("j{}", i) })).collect();
        let p = parts(&json!({ "jobs": jobs, "order": ["j1"], "options": { "atOnce": 2, "root": "" } }), "/d");
        assert_eq!(p.iter().map(|x| x["jobs"].as_array().unwrap().len()).collect::<Vec<_>>(), [100, 100, 50]);
        assert_eq!((&p[0]["options"]["root"], p[1].get("options"), p[0].get("order"), &p[2]["order"][0]), (&json!("/d"), None, None, &json!("j1")));
        let p = parts(&json!({ "options": { "root": "/mine" } }), "/d");
        assert_eq!((p.len(), &p[0]["options"]["root"], &p[0]["jobs"]), (1, &json!("/mine"), &json!([])));
    }

    #[test]
    fn told_only_what_changed() {
        assert_eq!(event(json!({ "seq": 4, "jobs": [], "gone": [] })), None);
        assert_eq!(event(json!({ "seq": 4, "jobs": [{ "id": "a" }] })), Some(json!({ "jobs": [{ "id": "a" }] })));
        assert_eq!(event(json!({ "seq": 4, "gone": ["a"] })), Some(json!({ "jobs": [], "gone": ["a"] })));
    }

    #[test]
    fn its_files_without_the_engine() {
        let d = std::env::temp_dir().join(format!("kt-mangajobs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let (a, b, book) = ("a".repeat(20), "b".repeat(20), d.join("Manga").join("One"));
        std::fs::create_dir_all(d.join("pages").join(&b)).unwrap();
        std::fs::create_dir_all(&book).unwrap();
        std::fs::write(book.join("1.cbz"), "x").unwrap();
        std::fs::write(d.join(format!("{}.json", a)), json!({ "id": "one", "stage": "ready", "bytes": 1, "file": book.join("1.cbz") }).to_string()).unwrap();
        std::fs::write(d.join(format!("{}.json", b)), json!({ "id": "two", "stage": "downloading" }).to_string()).unwrap();
        std::fs::write(d.join("order.json"), json!([b, a]).to_string()).unwrap();
        std::fs::write(d.join("options.json"), "{}").unwrap();
        let l = kept(&d);
        assert_eq!(l.iter().map(|j| (j["id"].as_str().unwrap(), j["stage"].as_str().unwrap())).collect::<Vec<_>>(), [("two", "waiting"), ("one", "ready")]);
        remove_by_hand(&d, &json!(["one", "two"]));
        assert!(kept(&d).is_empty() && !book.exists() && !d.join("pages").join(&b).exists() && d.join("options.json").exists());
        assert!(!unfinished(&d));
        // Another file under that name is its reader's.
        std::fs::create_dir_all(&book).unwrap();
        std::fs::write(book.join("1.cbz"), "theirs").unwrap();
        std::fs::write(d.join(format!("{}.json", a)), json!({ "id": "one", "stage": "ready", "bytes": 1, "file": book.join("1.cbz") }).to_string()).unwrap();
        remove_by_hand(&d, &json!(["one"]));
        assert!(kept(&d).is_empty() && book.join("1.cbz").exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
