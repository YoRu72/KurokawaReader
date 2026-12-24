//! The app's own temporary files (PC): which names in the system's temp folder are ours, how much they take, and the
//! sweep — at start what is a day old, from Settings («Clear») what has sat idle a few minutes. std only:
//! `rustc --edition 2021 --test src/tempsweep.rs`.
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Left a day untouched: a crash's leftover, swept at start.
pub const ORPHAN_MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);
/// Untouched this long: not in use, cleared from Settings (a clip being made or an archive being viewed is kept).
pub const IDLE_AGE: Duration = Duration::from_secs(10 * 60);

/// Folders the app keeps several things in: their entries are swept one by one, the folder itself stays.
const CONTAINERS: [&str; 3] = ["kurokawa-clip", "kurokawa-archive-view", "kurokawa-rqbit"];
/// One job's folder or file each (a clip burnt, a GIF, a still, a frame, an OCR picture, a subtitle copy for a player).
const ITEM_PREFIXES: [&str; 6] = ["kt-burn-", "kt-gif-", "kt-still-", "kt-mpv-frame-", "kt-ocr-", "kt-sub-"];

/// A name in the temp folder that is the app's: a container, or one job's item.
pub fn is_app_temp(name: &str) -> bool {
    CONTAINERS.contains(&name) || ITEM_PREFIXES.iter().any(|p| name.starts_with(p) && name.len() > p.len())
}

/// Inside a container but never swept: mpv's fonts folder (kurokawa-clip/mpvfonts), which the bundled faces are
/// seeded into at start (fontseed.rs) and the page fills once a session (src/player/subFont.ts) — gone, mpv would
/// have none of them until the app is started again.
const KEPT: [(&str, &str); 1] = [("kurokawa-clip", "mpvfonts")];

/// What may be swept: each job item in `temp`, each entry of a container there, and each entry of the extra folders
/// (the font window's downloads, kept in the app's cache folder).
pub fn entries(temp: &Path, extra: &[PathBuf]) -> Vec<PathBuf> {
    entries_except(temp, extra, &[])
}

/// As `entries`, without the containers named in `busy` (one in use now: the stream engine's folder while it runs).
pub fn entries_except(temp: &Path, extra: &[PathBuf], busy: &[&str]) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(temp) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !is_app_temp(&name) {
                continue;
            }
            if CONTAINERS.contains(&name.as_str()) {
                if busy.contains(&name.as_str()) {
                    continue;
                }
                if let Ok(inner) = std::fs::read_dir(e.path()) {
                    out.extend(inner.flatten().filter(|x| !KEPT.iter().any(|(c, k)| *c == name && x.file_name().to_string_lossy() == *k)).map(|x| x.path()));
                }
            } else {
                out.push(e.path());
            }
        }
    }
    for d in extra {
        if let Ok(inner) = std::fs::read_dir(d) {
            out.extend(inner.flatten().map(|x| x.path()));
        }
    }
    out
}

/// A file's size, or a folder's in all (links not followed).
pub fn size_of(p: &Path) -> u64 {
    let Ok(m) = std::fs::symlink_metadata(p) else { return 0 };
    if !m.is_dir() {
        return m.len();
    }
    let Ok(rd) = std::fs::read_dir(p) else { return 0 };
    rd.flatten().map(|e| size_of(&e.path())).sum()
}

/// When anything inside was last written (a folder's own time does not move when a file deep in it grows).
pub fn newest(p: &Path) -> Option<SystemTime> {
    let m = std::fs::symlink_metadata(p).ok()?;
    let own = m.modified().ok();
    if !m.is_dir() {
        return own;
    }
    let mut best = own;
    if let Ok(rd) = std::fs::read_dir(p) {
        for e in rd.flatten() {
            if let Some(t) = newest(&e.path()) {
                if best.map(|b| t > b).unwrap_or(true) {
                    best = Some(t);
                }
            }
        }
    }
    best
}

/// One work folder of the page's own (a sub-folder of «kurokawa-clip», as kt:writeTempBytes makes them) removed at once,
/// whatever its age: the page says when it has done with it. Anything else — a file, a link, a folder elsewhere or
/// deeper — is refused, so a wrong path never costs a file of the person's.
pub fn drop_work(temp: &Path, dir: &Path) -> bool {
    let named = dir.file_name().map(|n| dir.parent() == Some(temp.join("kurokawa-clip").as_path()) && n != "fonts").unwrap_or(false);
    let real = std::fs::symlink_metadata(dir).map(|m| m.is_dir()).unwrap_or(false);
    named && real && std::fs::remove_dir_all(dir).is_ok()
}

/// The bytes all the entries take.
pub fn usage(list: &[PathBuf]) -> u64 {
    list.iter().map(|p| size_of(p)).sum()
}

/// Each entry untouched for at least `min_age` removed; (bytes freed, entries removed). One in use elsewhere (a
/// locked file on Windows) stays, and is counted as not freed.
pub fn sweep(list: &[PathBuf], now: SystemTime, min_age: Duration) -> (u64, usize) {
    let mut freed = 0_u64;
    let mut n = 0_usize;
    for p in list {
        let age = newest(p).and_then(|t| now.duration_since(t).ok()).unwrap_or_default();
        if age < min_age {
            continue;
        }
        let size = size_of(p);
        let is_dir = std::fs::symlink_metadata(p).map(|m| m.is_dir()).unwrap_or(false);
        let gone = if is_dir { std::fs::remove_dir_all(p).is_ok() } else { std::fs::remove_file(p).is_ok() };
        if gone {
            freed += size;
            n += 1;
        }
    }
    (freed, n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_work_folder_dropped_and_nothing_else() {
        let r = root("drop");
        let clip = r.join("kurokawa-clip");
        for d in ["gif-1", "gif-2/deep", "fonts"] {
            std::fs::create_dir_all(clip.join(d)).unwrap();
        }
        std::fs::write(clip.join("gif-1").join("p.jpg"), b"1").unwrap();
        std::fs::write(clip.join("a.txt"), b"1").unwrap();
        std::fs::create_dir_all(r.join("mine")).unwrap();
        assert!(drop_work(&r, &clip.join("gif-1")) && !clip.join("gif-1").exists());
        for no in [clip.join("gif-2").join("deep"), clip.join("fonts"), clip.join("a.txt"), clip.join(".."), clip.join("..").join("mine"), r.join("mine"), clip.clone(), r.clone(), clip.join("gone")] {
            assert!(!drop_work(&r, &no), "{}", no.display());
        }
        assert!(r.join("mine").exists() && clip.join("gif-2").join("deep").exists() && clip.join("a.txt").exists());
        let _ = std::fs::remove_dir_all(&r);
    }

    fn root(tag: &str) -> PathBuf {
        let r = std::env::temp_dir().join(format!(
            "tempsweep-test-{}-{}-{}",
            tag,
            std::process::id(),
            SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos()
        ));
        std::fs::create_dir_all(&r).unwrap();
        r
    }

    #[test]
    fn names_are_only_the_apps() {
        for n in ["kurokawa-clip", "kurokawa-archive-view", "kurokawa-rqbit", "kt-burn-abc", "kt-gif-1", "kt-still-1-2", "kt-mpv-frame-3-4.png", "kt-ocr-5-6.png", "kt-sub-x.srt"] {
            assert!(is_app_temp(n), "{n}");
        }
        for n in ["kt-burn-", "kurokawa-tools", "kt-selftest-vt-1", "kt-trash-9", "kt-fontkeep-test-1", "Harbor-1-updater-x", "clip", "kurokawa-clipper"] {
            assert!(!is_app_temp(n), "{n}");
        }
    }

    #[test]
    fn entries_open_containers_and_skip_strangers() {
        let r = root("entries");
        std::fs::create_dir_all(r.join("kurokawa-clip").join("fonts")).unwrap();
        std::fs::create_dir_all(r.join("kurokawa-clip").join("mpvfonts")).unwrap();
        std::fs::write(r.join("kurokawa-clip").join("mpvfonts").join("kt-uthman.ttf"), b"1234567").unwrap();
        std::fs::create_dir_all(r.join("kurokawa-rqbit").join("session")).unwrap();
        std::fs::write(r.join("kurokawa-clip").join("a.ass"), b"12345").unwrap();
        std::fs::create_dir_all(r.join("kt-burn-job")).unwrap();
        std::fs::write(r.join("kt-burn-job").join("seg.mp4"), b"123").unwrap();
        std::fs::write(r.join("someone-else.tmp"), b"x").unwrap();
        let extra = r.join("fontwin");
        std::fs::create_dir_all(extra.join("w1")).unwrap();
        std::fs::write(extra.join("w1").join("f.ttf"), b"12").unwrap();
        let mut got: Vec<String> = entries(&r, &[extra.clone(), r.join("missing")]).iter().map(|p| p.strip_prefix(&r).unwrap().to_string_lossy().replace('\\', "/")).collect();
        got.sort();
        assert_eq!(got, vec!["fontwin/w1", "kt-burn-job", "kurokawa-clip/a.ass", "kurokawa-clip/fonts", "kurokawa-rqbit/session"]);
        assert_eq!(usage(&entries(&r, &[extra.clone()])), 10);
        // (The stream engine's folder left alone while it runs; mpv's fonts never listed.)
        assert!(!entries_except(&r, &[extra], &["kurokawa-rqbit"]).iter().any(|p| p.starts_with(r.join("kurokawa-rqbit"))));
        std::fs::remove_dir_all(r).unwrap();
    }

    #[test]
    fn sweep_takes_only_what_has_sat_long_enough_and_keeps_containers() {
        let r = root("sweep");
        std::fs::create_dir_all(r.join("kurokawa-archive-view").join("book")).unwrap();
        std::fs::write(r.join("kurokawa-archive-view").join("book").join("p1.jpg"), b"0123456789").unwrap();
        std::fs::write(r.join("kt-ocr-1-1.png"), b"abcd").unwrap();
        let list = entries(&r, &[]);
        assert_eq!(sweep(&list, SystemTime::now(), IDLE_AGE), (0, 0));
        assert!(r.join("kt-ocr-1-1.png").exists());
        let later = SystemTime::now() + ORPHAN_MAX_AGE + Duration::from_secs(1);
        assert_eq!(sweep(&list, later, ORPHAN_MAX_AGE), (14, 2));
        assert!(r.join("kurokawa-archive-view").is_dir());
        assert!(!r.join("kurokawa-archive-view").join("book").exists() && !r.join("kt-ocr-1-1.png").exists());
        assert_eq!(usage(&entries(&r, &[])), 0);
        std::fs::remove_dir_all(r).unwrap();
    }

    #[test]
    fn a_folder_counts_as_new_while_a_file_in_it_is() {
        let r = root("newest");
        let d = r.join("kt-gif-a");
        std::fs::create_dir_all(d.join("deep")).unwrap();
        std::fs::write(d.join("deep").join("frame.png"), b"1").unwrap();
        let t = newest(&d).unwrap();
        assert!(SystemTime::now().duration_since(t).unwrap_or_default() < Duration::from_secs(60));
        assert_eq!(newest(&r.join("missing")), None);
        std::fs::remove_dir_all(r).unwrap();
    }
}
