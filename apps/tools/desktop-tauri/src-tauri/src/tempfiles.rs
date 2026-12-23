// The app's own temporary files (Settings → Storage → Temporary files): their size, «Clear» (what has sat idle), and
// the sweep at start (what a crash left a day ago). Which names are ours and the sweep itself: kt-core's tempsweep.rs.
use std::path::PathBuf;
use std::time::SystemTime;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use kt_core::tempsweep;

fn extra_dirs(app: &AppHandle) -> Vec<PathBuf> {
    // (The font window's downloads, kept in the app's cache folder — fontwindow.rs base().)
    app.path().app_cache_dir().map(|d| vec![d.join("fontwin")]).unwrap_or_default()
}

/// The containers in use now: the stream engine's folder once it has started (its session and the torrents it writes).
fn busy() -> Vec<&'static str> {
    #[cfg(feature = "rqbit")]
    {
        if crate::stream_rqbit::started() {
            return vec!["kurokawa-rqbit"];
        }
    }
    Vec::new()
}

/// At start, in the background: what is a day old swept.
pub fn sweep_at_start(app: &AppHandle) {
    let extra = extra_dirs(app);
    let _ = std::thread::Builder::new().name("kt-temp-sweep".into()).spawn(move || {
        let list = tempsweep::entries(&std::env::temp_dir(), &extra);
        let (freed, n) = tempsweep::sweep(&list, SystemTime::now(), tempsweep::ORPHAN_MAX_AGE);
        if n > 0 {
            eprintln!("[kt::temp] {} leftovers swept, {} bytes", n, freed);
        }
    });
}

/// kt:tempUsage() → { bytes }.
#[tauri::command]
pub async fn kt_temp_usage(app: AppHandle) -> Result<Value, String> {
    let extra = extra_dirs(&app);
    let busy = busy();
    let bytes = tauri::async_runtime::spawn_blocking(move || tempsweep::usage(&tempsweep::entries_except(&std::env::temp_dir(), &extra, &busy)))
        .await
        .map_err(|e| e.to_string())?;
    Ok(json!({ "bytes": bytes }))
}

/// kt:tempDrop(dir) → { ok }: one work folder the page made (kt:writeTempBytes with `sub`) removed now that it is done
/// with — not through the bin, as kt:deletePath would.
#[tauri::command]
pub async fn kt_temp_drop(p: String) -> Result<Value, String> {
    let ok = tauri::async_runtime::spawn_blocking(move || tempsweep::drop_work(&std::env::temp_dir(), std::path::Path::new(&p))).await.map_err(|e| e.to_string())?;
    Ok(json!({ "ok": ok }))
}

/// kt:tempClear() → { freed, removed, left }: everything idle a few minutes removed; what is in use stays (`left`).
#[tauri::command]
pub async fn kt_temp_clear(app: AppHandle) -> Result<Value, String> {
    let extra = extra_dirs(&app);
    let busy = busy();
    let (freed, removed, left) = tauri::async_runtime::spawn_blocking(move || {
        let temp = std::env::temp_dir();
        let (freed, removed) = tempsweep::sweep(&tempsweep::entries_except(&temp, &extra, &busy), SystemTime::now(), tempsweep::IDLE_AGE);
        (freed, removed, tempsweep::usage(&tempsweep::entries_except(&temp, &extra, &busy)))
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(json!({ "freed": freed, "removed": removed, "left": left }))
}
