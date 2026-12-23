// A live download that ends before its stream does — «Stop and keep», the connection gone, the app closed in the middle —:
// yt-dlp cannot take it up again (started anew it writes over what it had), so what arrived is made a video that plays
// (kt-core videolive.rs has the rules, the phone's KtEngine.java does the same). `meta.live` ('now' or 'start') marks such
// a download; `meta.livePart`: stopped by hand, `meta.liveCut`: cut off.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};

use kt_core::videofiles as vf;
use kt_core::videolive as vl;

use crate::vtjobs::{first_file, push, push_progress, s_of, set_meta, Jobs};
use crate::vtools::now_ms;
use crate::{vtffmpeg, vtproc};

pub fn is_live(t: &Value) -> bool {
    t.get("meta").and_then(|m| s_of(m, "live")).map(|l| !l.is_empty()).unwrap_or(false)
}
/// What it left, and the folder it stands in. None: no live download, or nothing arrived.
fn left(t: &Value) -> Option<(PathBuf, String, vl::Kept)> {
    if !is_live(t) {
        return None;
    }
    let own = first_file(t);
    let dir = s_of(t, "dir").filter(|d| !d.is_empty())?;
    let folder = vf::split_rel(&own).0.to_string();
    let at = Path::new(&dir).join(&folder);
    let there: Vec<(String, u64)> = std::fs::read_dir(&at).ok()?.flatten().filter_map(|e| e.metadata().ok().filter(|m| m.is_file()).map(|m| (e.file_name().to_string_lossy().into_owned(), m.len()))).collect();
    vl::kept(&own, &there).map(|k| (at, folder, k))
}
/// (Windows holds a file a moment longer than the program that wrote it.)
fn clear(p: &Path) {
    for _ in 0..20 {
        if std::fs::remove_file(p).is_ok() || !p.exists() {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
fn join(at: &Path, k: &vl::Kept, audio: bool) -> Option<String> {
    let inputs: Vec<String> = k.inputs.iter().map(|n| at.join(n).to_string_lossy().into_owned()).collect();
    for kind in vl::kinds(audio) {
        let name = format!("{}.{}", k.stem, kind);
        let out = at.join(&name);
        // (Copied, not encoded: hours of a stream take as long as writing its size once.)
        let ran = vtproc::run(&vtffmpeg::binary(), &vl::join_args(&inputs, audio, kind, &out.to_string_lossy()), Duration::from_secs(3600), 1 << 16);
        if matches!(&ran, Ok(r) if r.code == Some(0)) && std::fs::metadata(&out).map(|m| m.len() > 0).unwrap_or(false) {
            for n in k.inputs.iter().chain(&k.leftovers) {
                clear(&at.join(n));
            }
            return Some(name);
        }
        clear(&out);
    }
    // (No ffmpeg, or one that cannot: as it is — a stream's own file plays too — rather than nothing.)
    let name = format!("{}.ts", k.stem);
    std::fs::rename(at.join(&k.inputs[0]), at.join(&name)).ok().map(|_| name)
}

impl Jobs {
    /// What a stream on the air has come to, read from its files: yt-dlp says no size of one, and its picture and sound
    /// come side by side.
    pub fn live_watch(self: &Arc<Self>, id: &str) {
        if self.task(id).map(|t| !is_live(&t)).unwrap_or(true) {
            return;
        }
        let (me, id) = (self.clone(), id.to_string());
        std::thread::spawn(move || {
            let mut was = 0;
            loop {
                std::thread::sleep(Duration::from_secs(2));
                let Some(t) = me.task(&id).filter(|t| s_of(t, "state").as_deref() == Some("downloading")) else { return };
                if me.lock().procs.get(&id).copied().unwrap_or(0) == 0 {
                    return;
                }
                let Some((at, _, k)) = left(&t) else { continue };
                let sum: u64 = k.inputs.iter().filter_map(|n| std::fs::metadata(at.join(n)).ok()).map(|m| m.len()).sum();
                me.edit(&id, |m| {
                    m.insert("done".into(), json!(sum));
                    m.insert("total".into(), json!(0));
                    m.insert("downSpeed".into(), json!(sum.saturating_sub(was) / 2));
                });
                was = sum;
                push_progress(&me.app);
            }
        });
    }
    /// Whether `id` was such a download, and is a video now. (Blocking: a run's own thread.)
    pub fn live_kept(self: &Arc<Self>, id: &str) -> bool {
        let Some(t) = self.task(id) else { return false };
        let Some((at, folder, k)) = left(&t) else { return false };
        let by_hand = s_of(&t, "state").as_deref() == Some("paused");
        self.edit(id, |m| {
            m.insert("state".into(), json!("downloading"));
            m.insert("downSpeed".into(), json!(0));
            for x in ["heldBy", "retryAt", "retryWhy", "error", "eta"] {
                m.remove(x);
            }
            for x in ["frag", "frags", "interrupted", "tried", "stepArgs"] {
                set_meta(m, x, None);
            }
            set_meta(m, "phase", Some(json!("merge")));
        });
        push(&self.app);
        let audio = t.get("meta").and_then(|m| m.get("audioOnly")).and_then(|v| v.as_bool()).unwrap_or(false);
        let Some(name) = join(&at, &k, audio) else {
            self.edit(id, |m| {
                m.insert("state".into(), json!("paused"));
                set_meta(m, "phase", None);
            });
            return false;
        };
        let size = std::fs::metadata(at.join(&name)).map(|m| m.len()).unwrap_or(0);
        let path = if folder.is_empty() { name.clone() } else { format!("{folder}/{name}") };
        self.edit(id, |m| {
            m.insert("state".into(), json!("done"));
            m.insert("files".into(), json!([{ "index": 0, "path": path, "size": size, "done": size, "priority": 1 }]));
            m.insert("name".into(), json!(vf::stem(&name)));
            m.insert("total".into(), json!(size));
            m.insert("done".into(), json!(size));
            m.insert("doneAt".into(), json!(now_ms()));
            for x in ["phase", "live", "parts", "made"] {
                set_meta(m, x, None);
            }
            set_meta(m, if by_hand { "livePart" } else { "liveCut" }, Some(json!(true)));
        });
        true
    }
}
