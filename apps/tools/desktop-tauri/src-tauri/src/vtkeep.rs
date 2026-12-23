// yt-dlp's versions side by side: <app data>/bin/yt-dlp-versions/<version>/yt-dlp(.exe), and «state.txt» beside them,
// which names the one in use, the last that worked and those marked bad (kt-core videokeep.rs decides; the phone's
// KtYtdlpKeep.java keeps the same). A new one gets a folder of its own, so a program that runs is never replaced — on
// Windows it cannot be —; its SHA-256 must be on the release's list (no line for it: refused), and it must answer
// `--version` before the state names it. The program an earlier version of the app kept (bin/yt-dlp(.exe) and its
// «.old» copies) is taken into the folders by a rename.
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use kt_core::videokeep::{self as vk, Keep};
use kt_core::videotools as vt;
use kurokawa_shell::util;

use crate::vtools::dirs;
use crate::{vtfetch, vtproc};

static KEEP: Mutex<Option<Keep>> = Mutex::new(None);
/// How long a program may take to answer `--version` (its first start unpacks it, and Windows looks through it).
const START: Duration = Duration::from_secs(45);

fn root() -> PathBuf {
    dirs().bin.join("yt-dlp-versions")
}
fn file() -> &'static str {
    vt::ytdlp_file(util::node_platform())
}
fn legacy() -> PathBuf {
    dirs().bin.join(file())
}
fn path_of(v: &str) -> PathBuf {
    root().join(v).join(file())
}
/// The state read once, changed under one lock, written when it changed.
fn with<T>(f: impl FnOnce(&mut Keep) -> T) -> T {
    let mut g = KEEP.lock().unwrap_or_else(|p| p.into_inner());
    let at = root().join("state.txt");
    let k = g.get_or_insert_with(|| std::fs::read_to_string(&at).map(|t| Keep::parse(&t)).unwrap_or_default());
    let was = k.text();
    let out = f(k);
    if k.text() != was {
        let _ = std::fs::create_dir_all(root());
        let tmp = root().join("state.txt.part");
        if std::fs::write(&tmp, k.text()).is_ok() {
            let _ = std::fs::rename(&tmp, &at);
        }
    }
    out
}
pub fn state() -> Keep {
    with(|k| k.clone())
}
/// The program in use, when it is one of the versions here.
pub fn current_path() -> Option<PathBuf> {
    let v = state().current;
    Some(path_of(&v)).filter(|p| !v.is_empty() && p.is_file())
}
/// The version whose folder `p` lies in.
pub fn version_at(p: &Path) -> Option<String> {
    let d = p.parent()?;
    let v = d.file_name()?.to_string_lossy().into_owned();
    if d.parent()? == root() && vk::is_version(&v) {
        Some(v)
    } else {
        None
    }
}
fn here() -> Vec<String> {
    std::fs::read_dir(root()).map(|rd| rd.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|v| vk::is_version(v) && path_of(v).is_file()).collect()).unwrap_or_default()
}
/// The versions «Go back» can go to, the next one first.
pub fn olds() -> Vec<String> {
    let mut k = state();
    let mut left = here();
    let mut out = Vec::new();
    while let Some(v) = k.back_to(&left) {
        left.retain(|x| *x != v);
        k.current = v.clone();
        out.push(v);
    }
    out
}
fn remove_version(v: &str) {
    if vk::is_version(v) {
        // (One that still runs stays until the next time: Windows refuses to delete it.)
        let _ = std::fs::remove_dir_all(root().join(v));
    }
}
fn sweep() {
    for v in state().sweep(&here()) {
        remove_version(&v);
    }
}

/// The checksums of files marked bad: what a release that could not be named (GitHub's API refused) is known by.
fn bad_sums() -> Vec<String> {
    std::fs::read_to_string(root().join("bad-sums.txt")).map(|t| t.lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect()).unwrap_or_default()
}
pub fn is_bad_sum(sha: &str) -> bool {
    bad_sums().iter().any(|b| b.eq_ignore_ascii_case(sha))
}
fn mark_sum(sha: &str) {
    let mut l = bad_sums();
    if !sha.is_empty() && !is_bad_sum(sha) {
        l.push(sha.to_ascii_lowercase());
        let from = l.len().saturating_sub(24);
        let _ = std::fs::create_dir_all(root());
        let _ = std::fs::write(root().join("bad-sums.txt"), l[from..].join("\n"));
    }
}
fn mark_file(v: &str) {
    if let Ok(sha) = vtfetch::sha256_file(&path_of(v)) {
        mark_sum(&sha);
    }
}

/// A program's `--version`: Ok(None) when it ran and did not answer, Err when it took too long (a slow computer, not a
/// broken program).
fn starts(p: &Path) -> Result<Option<String>, ()> {
    match vtproc::run(p, &["--version".to_string()], START, 1 << 16) {
        Ok(r) if r.timed_out => Err(()),
        Ok(r) => Ok(vt::version_answer(r.code, &String::from_utf8_lossy(&r.out))),
        Err(_) => Ok(None),
    }
}

/// The program an earlier version of the app kept, and its older copies, taken into the folders (blocking).
pub fn adopt() {
    let old = legacy();
    if !old.is_file() {
        return;
    }
    if let Ok(rd) = std::fs::read_dir(&dirs().bin) {
        for e in rd.flatten() {
            if let Some(v) = vt::old_version(&e.file_name().to_string_lossy()) {
                if !vk::is_version(&v) || path_of(&v).exists() || std::fs::create_dir_all(root().join(&v)).is_err() || std::fs::rename(e.path(), path_of(&v)).is_err() {
                    let _ = std::fs::remove_file(e.path());
                }
            }
        }
    }
    match starts(&old) {
        Ok(Some(v)) if vk::is_version(&v) => {
            if path_of(&v).exists() {
                let _ = std::fs::remove_file(&old);
            } else if std::fs::create_dir_all(root().join(&v)).is_err() || std::fs::rename(&old, path_of(&v)).is_err() {
                return;
            }
            with(|k| {
                if k.current.is_empty() {
                    k.placed(&v);
                    k.works(&v);
                }
            });
        }
        // (It ran and said nothing of use: broken. One that took too long stays as it is.)
        Ok(_) => {
            let _ = std::fs::remove_file(&old);
        }
        Err(()) => {}
    }
}

/// A fetched file put in place: its checksum compared with the release's, started once, given its own folder, and only
/// then the one in use → its version. `tag`: the release's name, when known. One that does not start is taken away and
/// marked, unless the one before does not start either (then it is the computer, not the release).
pub fn place(part: &Path, want: &str, got: &str, tag: &str) -> Result<String, String> {
    if !want.trim().eq_ignore_ascii_case(got.trim()) {
        let _ = std::fs::remove_file(part);
        return Err("yt-dlp: checksum mismatch".to_string());
    }
    let new = root().join(".new");
    let _ = std::fs::remove_dir_all(&new);
    std::fs::create_dir_all(&new).map_err(|e| format!("yt-dlp: {}", e))?;
    let f = new.join(file());
    std::fs::rename(part, &f).map_err(|e| {
        let _ = std::fs::remove_file(part);
        format!("yt-dlp: {}", e)
    })?;
    let _ = vtproc::make_executable(&f);
    let v = match starts(&f) {
        Ok(Some(v)) if vk::is_version(&v) => v,
        _ => {
            let _ = std::fs::remove_dir_all(&new);
            let cur = state().current;
            if !cur.is_empty() && matches!(starts(&path_of(&cur)), Ok(Some(_))) {
                mark_sum(want);
                if vk::is_version(tag) {
                    with(|k| k.broken(tag));
                }
            }
            return Err(if cur.is_empty() { "kt-video:broken:yt-dlp".to_string() } else { format!("kt-video:rolledback:yt-dlp:{}", cur) });
        }
    };
    if state().bad.contains(&v) {
        let _ = std::fs::remove_dir_all(&new);
        mark_sum(want);
        return Ok(state().current);
    }
    if path_of(&v).is_file() {
        // (The same version here already, perhaps running: that one it is.)
        let _ = std::fs::remove_dir_all(&new);
    } else {
        let _ = std::fs::remove_dir_all(root().join(&v));
        std::fs::rename(&new, root().join(&v)).map_err(|e| format!("yt-dlp: {}", e))?;
    }
    with(|k| k.placed(&v));
    let _ = std::fs::remove_file(legacy());
    sweep();
    Ok(v)
}

/// «Go back»: the version before the one in use, which no update brings again.
pub fn go_back() -> Result<String, String> {
    let was = state().current;
    let to = with(|k| k.go_back(&here())).ok_or_else(|| "nothing to roll back to".to_string())?;
    mark_file(&was);
    Ok(to)
}
/// A download ended well with `v`.
pub fn works(v: &str) {
    with(|k| k.works(v));
}
pub fn can_back() -> bool {
    let k = state();
    k.can_back() && path_of(&k.good).is_file()
}
/// `v` did not start: gone, and marked → whether another runs now.
pub fn broken(v: &str) -> bool {
    mark_file(v);
    let to = with(|k| k.broken(v));
    remove_version(v);
    !to.is_empty()
}
/// The one in use set aside for the last good one → whether it was.
pub fn suspect() -> bool {
    with(|k| k.suspect()).is_some()
}
/// How the download it was set aside for ended (KtYtdlpKeep verdict): well → the newer one is bad.
pub fn verdict(ok: bool) {
    let t = state().trial;
    with(|k| k.verdict(ok));
    if ok && !t.is_empty() {
        mark_file(&t);
    }
}
