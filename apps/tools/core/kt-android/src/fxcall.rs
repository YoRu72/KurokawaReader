//! The phone's file index (`fx.*` — kt-core's fileindex): one service for the whole app, kept here between calls. Java
//! (KtFileIndex.java) says where the index file is, which storages there are and what is left out of them; the questions
//! and answers are kt-core's `fileindex::ask`, the same as the computer's page gets. Nothing is watched: the storages
//! are walked when Files is opened after a while, and the places the app's own jobs touched when those end. No unsafe.

use crate::dispatch::{field, string};
use crate::fileindex::{ask, DirWalker, IdleWatcher, RootSpec, Service, ServiceOptions, StdFs};
use kt_core::vidjson::J;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

struct Open {
    file: PathBuf,
    svc: Arc<Service>,
}
static OPEN: Mutex<Option<Open>> = Mutex::new(None);
fn state() -> MutexGuard<'static, Option<Open>> {
    OPEN.lock().unwrap_or_else(|e| e.into_inner())
}

/// `roots`: [{ path, exclude: [full paths] }].
fn roots(a: &J) -> Result<Vec<RootSpec>, String> {
    field(a, "roots")?
        .as_arr()
        .ok_or("args: «roots» not a list")?
        .iter()
        .map(|r| {
            let exclude = r.get("exclude").and_then(|x| x.as_arr()).map(|v| v.iter().filter_map(|x| x.as_str().map(PathBuf::from)).collect()).unwrap_or_default();
            Ok(RootSpec { path: PathBuf::from(string(r, "path")?), exclude, exclude_names: Vec::new() })
        })
        .collect()
}

/// { file, roots, fresh, paused } → the status. The index opened (its saved file answers at once), or, open already,
/// made to agree with the storages there are now; a storage walked longer than `fresh` ms ago is walked again.
fn open(a: &J) -> Result<J, String> {
    let file = PathBuf::from(string(a, "file")?);
    let want = roots(a)?;
    let fresh = crate::dispatch::opt_int(a, "fresh")?.unwrap_or(-1);
    let paused = a.get("paused").is_some_and(|x| x.truthy());
    let mut g = state();
    if g.as_ref().is_some_and(|o| o.file != file) {
        *g = None;
    }
    let svc = match g.as_ref() {
        Some(o) => {
            let have: Vec<PathBuf> = o.svc.status().roots.into_iter().map(|r| r.path).collect();
            for p in have.iter().filter(|p| !want.iter().any(|w| &w.path == *p)) {
                o.svc.remove_root(p);
            }
            for w in want.into_iter().filter(|w| !have.contains(&w.path)) {
                let _ = o.svc.add_root(w); // (inside another storage: that one holds it)
            }
            o.svc.set_paused(paused);
            o.svc.refresh(fresh);
            o.svc.clone()
        }
        None => {
            let svc = Arc::new(Service::start_with(
                ServiceOptions {
                    file: Some(file.clone()),
                    roots: want,
                    source: Arc::new(DirWalker::new(StdFs)),
                    fs: Arc::new(StdFs),
                    watcher: Some(Box::new(IdleWatcher)),
                    poll_interval: Duration::from_secs(3600),
                    save_every: Duration::from_secs(20),
                    low_priority: true,
                },
                fresh,
            ));
            svc.set_paused(paused);
            *g = Some(Open { file, svc: svc.clone() });
            svc
        }
    };
    drop(g);
    ask::call(&svc, "status", a)
}

/// The index put away: saved, its threads ended, its memory given back (a phone short of memory). `fx.open` reads it again.
fn close() -> J {
    let was = state().take();
    J::Bool(was.is_some())
}

/// { file } the index closed, its file deleted and never written again.
fn forget(a: &J) -> Result<J, String> {
    let file = PathBuf::from(string(a, "file")?);
    let was = state().take();
    if let Some(o) = &was {
        o.svc.discard();
    }
    drop(was);
    let mut tmp = file.clone().into_os_string();
    tmp.push(".tmp");
    let _ = std::fs::remove_file(PathBuf::from(tmp));
    let _ = std::fs::remove_file(&file);
    Ok(J::Bool(!file.exists()))
}

pub fn call(m: &str, a: &J) -> Result<J, String> {
    match m {
        "fx.open" => open(a),
        "fx.forget" => forget(a),
        "fx.close" => Ok(close()),
        _ => {
            let what = m.strip_prefix("fx.").unwrap_or(m);
            // (Taken out of the lock: a search may run while another call opens or closes the index.)
            let svc = state().as_ref().map(|o| o.svc.clone());
            match svc {
                Some(s) => ask::call(&s, what, a),
                None if ask::ASKS.contains(&what) => Ok(J::Obj(vec![("open".to_string(), J::Bool(false))])),
                None => Err(format!("no such method: {}", m)),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kt_core::vidjson::parse;

    #[test]
    fn opens_answers_and_forgets() {
        let t = std::env::temp_dir().join(format!("kt-fx-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&t);
        for (p, n) in [("card/Download/Film.mkv", 900), ("card/Android/data/other/secret.bin", 50), ("card/Android/media/chat/voice.opus", 70)] {
            let f = t.join(p);
            std::fs::create_dir_all(f.parent().unwrap()).unwrap();
            std::fs::write(f, vec![0u8; n]).unwrap();
        }
        let q = |p: &str| J::s(&t.join(p).to_string_lossy()).to_json();
        let ask = |m: &str, a: String| call(m, &parse(&a).unwrap()).unwrap().to_json();
        assert_eq!(ask("fx.search", r#"{"text":"film"}"#.into()), r#"{"open":false}"#);
        let opened = format!(r#"{{"file":{},"roots":[{{"path":{},"exclude":[{}]}}],"fresh":600000}}"#, q("private/files.idx"), q("card"), q("card/Android/data"));
        assert!(ask("fx.open", opened.clone()).starts_with(r#"{"open":true"#));
        let t0 = std::time::Instant::now();
        while !ask("fx.status", "{}".into()).contains(r#""busy":false,"paused":false,"ready":true"#) {
            assert!(t0.elapsed().as_secs() < 20);
            std::thread::sleep(Duration::from_millis(20));
        }
        let sum = ask("fx.summary", format!(r#"{{"path":{}}}"#, q("card")));
        assert!(sum.contains(r#""total":970,"files":2"#), "Android/media counted, Android/data not: {sum}");
        assert!(ask("fx.search", r#"{"text":"secret"}"#.into()).starts_with(r#"{"total":0"#));
        assert!(ask("fx.search", r#"{"text":"FILM"}"#.into()).starts_with(r#"{"total":1"#));
        // Opened again (the same storages): nothing is walked anew within `fresh`.
        assert!(ask("fx.open", opened.clone()).contains(r#""busy":false"#));
        assert!(call("fx.nothing", &parse("{}").unwrap()).is_err());
        // Put away for its memory, and read back from its file without a walk.
        assert_eq!(ask("fx.close", "{}".into()), "true");
        assert_eq!(ask("fx.status", "{}".into()), r#"{"open":false}"#);
        assert!(ask("fx.open", opened).contains(r#""busy":false,"paused":false,"ready":true,"entries":6"#));
        // A folder on the screen that another app wrote into: seen when its sizes are asked for.
        std::fs::write(t.join("card/Download/new.zip"), vec![0u8; 30]).unwrap();
        let sizes = || ask("fx.sizes", format!(r#"{{"dir":{}}}"#, q("card/Download")));
        while !sizes().contains(r#""sure":true,"total":{"size":930,"files":2,"folders":0}"#) {
            assert!(t0.elapsed().as_secs() < 20, "{}", sizes());
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(ask("fx.forget", format!(r#"{{"file":{}}}"#, q("private/files.idx"))), "true");
        assert!(!t.join("private/files.idx").exists());
        assert_eq!(ask("fx.status", "{}".into()), r#"{"open":false}"#);
        let _ = std::fs::remove_dir_all(&t);
    }
}
