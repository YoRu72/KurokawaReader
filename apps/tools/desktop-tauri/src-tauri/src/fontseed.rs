// The subtitle faces bundled with the program (resources/fonts/: Fredoka, Vazirmatn, Noto Sans JP — fetched at build
// time by scripts/fetch-fonts.mjs) put in mpv's fonts folder at start: the folder the page writes its own fonts to
// (src/player/subFont.ts, kurokawa-clip/mpvfonts under the temporary folder), each as «kt-<name>». A file already there
// with the same size is left; nothing is done when the program carries none.
use std::path::{Path, PathBuf};
use tauri::Manager;

fn is_font_file(p: &Path) -> bool {
    let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
    matches!(ext.as_str(), "otf" | "ttf" | "ttc")
}

/// mpv's fonts folder as the page names it (files.rs write_temp_bytes with sub «mpvfonts»).
pub fn mpv_fonts_dir() -> PathBuf {
    std::env::temp_dir().join("kurokawa-clip").join("mpvfonts")
}

/// Every font of `src` copied into `dest` as «kt-<name>» (when missing or of another size); how many were copied.
pub fn seed(src: &Path, dest: &Path) -> usize {
    let Ok(rd) = std::fs::read_dir(src) else { return 0 };
    if std::fs::create_dir_all(dest).is_err() {
        return 0;
    }
    let mut n = 0;
    for entry in rd.flatten() {
        let from = entry.path();
        if !is_font_file(&from) {
            continue;
        }
        let Some(name) = from.file_name().and_then(|x| x.to_str()) else { continue };
        let to = dest.join(format!("kt-{name}"));
        let same = std::fs::metadata(&to).ok().zip(entry.metadata().ok()).is_some_and(|(a, b)| a.len() == b.len());
        if same {
            continue;
        }
        match std::fs::copy(&from, &to) {
            Ok(_) => n += 1,
            Err(e) => eprintln!("[kt::fonts] could not put {name} in mpv's fonts folder: {e}"),
        }
    }
    n
}

/// At start, in the background: the program's resources/fonts/ (or a fonts/ beside it) into mpv's fonts folder.
pub fn seed_at_start(app: &tauri::AppHandle) {
    let mut cands: Vec<PathBuf> = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        cands.push(res.join("fonts"));
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.to_path_buf())) {
        cands.push(dir.join("fonts"));
    }
    let Some(src) = cands.into_iter().find(|d| d.is_dir()) else { return };
    std::thread::spawn(move || {
        let n = seed(&src, &mpv_fonts_dir());
        if n > 0 {
            eprintln!("[kt::fonts] {n} bundled subtitle fonts put in mpv's fonts folder");
        }
    });
}

/// A font taken out of the app (src/player/fonts.ts removeFont): its copy «kt-<name>» in `dest` removed. Refused — Err —
/// for a name with a path separator, «..» or a NUL, and for a font the program carries (`carried`: resources/fonts,
/// seeded above; the page's own uthman / latin). Only a file directly in `dest`. Ok(true) when a file went.
pub fn remove_copy(dest: &Path, carried: &[PathBuf], name: &str) -> Result<bool, String> {
    if name.is_empty() || name.contains(['/', '\\', '\0']) || name.contains("..") {
        return Err("bad name".into());
    }
    let low = name.to_ascii_lowercase();
    let theirs = |d: &PathBuf| {
        std::fs::read_dir(d).map(|rd| rd.flatten().any(|e| e.file_name().to_string_lossy().to_ascii_lowercase() == low)).unwrap_or(false)
    };
    if low == "uthman.ttf" || low == "latin.ttf" || carried.iter().any(theirs) {
        return Err("a font of the program's".into());
    }
    let f = dest.join(format!("kt-{name}"));
    if f.parent() != Some(dest) || !f.is_file() {
        return Ok(false);
    }
    std::fs::remove_file(&f).map(|_| true).map_err(|e| e.to_string())
}

/// The folders the program's own fonts are seeded from (seed_at_start).
fn carried_dirs(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        v.push(res.join("fonts"));
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.to_path_buf())) {
        v.push(dir.join("fonts"));
    }
    v
}

/// kt:mpvFontRemove(name) → { removed }.
#[tauri::command]
pub async fn kt_mpv_font_remove(app: tauri::AppHandle, name: String) -> Result<serde_json::Value, String> {
    let removed = remove_copy(&mpv_fonts_dir(), &carried_dirs(&app), &name)?;
    Ok(serde_json::json!({ "removed": removed }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn removes_only_its_own_copy() {
        let base = std::env::temp_dir().join(format!("kt-fontrm-{}", std::process::id()));
        let (src, dest) = (base.join("src"), base.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dest).unwrap();
        std::fs::write(src.join("Fredoka-Variable.ttf"), b"font").unwrap();
        for n in ["kt-Mine.ttf", "kt-Fredoka-Variable.ttf", "kt-uthman.ttf", "Mine.ttf"] {
            std::fs::write(dest.join(n), b"x").unwrap();
        }
        let carried = vec![src.clone()];
        assert_eq!(remove_copy(&dest, &carried, "Mine.ttf"), Ok(true));
        assert!(!dest.join("kt-Mine.ttf").exists() && dest.join("Mine.ttf").is_file());
        assert_eq!(remove_copy(&dest, &carried, "Mine.ttf"), Ok(false));
        assert!(remove_copy(&dest, &carried, "fredoka-variable.ttf").is_err());
        assert!(remove_copy(&dest, &carried, "uthman.ttf").is_err());
        assert!(remove_copy(&dest, &carried, "../x.ttf").is_err());
        assert!(remove_copy(&dest, &carried, "a/b.ttf").is_err());
        assert!(remove_copy(&dest, &carried, "a\\b.ttf").is_err());
        assert!(dest.join("kt-Fredoka-Variable.ttf").is_file() && dest.join("kt-uthman.ttf").is_file());
        let _ = std::fs::remove_dir_all(&base);
    }
    #[test]
    fn seeds_fonts_only_once() {
        let base = std::env::temp_dir().join(format!("kt-fontseed-{}", std::process::id()));
        let (src, dest) = (base.join("src"), base.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join("Fredoka-Variable.ttf"), b"font").unwrap();
        std::fs::write(src.join("README.txt"), b"not a font").unwrap();
        assert_eq!(seed(&src, &dest), 1);
        assert!(dest.join("kt-Fredoka-Variable.ttf").is_file());
        assert!(!dest.join("kt-README.txt").exists());
        assert_eq!(seed(&src, &dest), 0);
        let _ = std::fs::remove_dir_all(&base);
    }
}
