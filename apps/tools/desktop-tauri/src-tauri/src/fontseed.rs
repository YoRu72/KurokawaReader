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

#[cfg(test)]
mod tests {
    use super::*;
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
