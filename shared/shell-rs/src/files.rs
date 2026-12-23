// The file handlers of the Electron shells' main.cjs (Tools: kt:listDir, kt:pathInfo, kt:siblings, kt:writeText,
// kt:writeTemp…; the Reader: kr:file-size, kr:folder-read, kr:write-binary…), in plain std so they can be checked and
// tested alone: `rustc --edition 2021 --test files.rs`. (From Kurokawa Tools' src-tauri/src/files.rs, branch
// work-tauri; write_bytes, file_size and read_text added for the Reader.)
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub dir: bool,
    pub size: u64,
    pub mtime: f64,
}

pub struct PathInfo {
    pub dir: bool,
    pub size: u64,
    pub name: String,
    pub parent: String,
}

fn lossy(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

fn mtime_ms(md: &fs::Metadata) -> f64 {
    match md.modified() {
        Ok(t) => match t.duration_since(UNIX_EPOCH) {
            Ok(d) => d.as_secs_f64() * 1000.0,
            Err(_) => 0.0,
        },
        Err(_) => 0.0,
    }
}

/// kt:listDir: None when the folder cannot be read; entries that vanish meanwhile are left out. Links followed,
/// as Node's fs.stat does.
pub fn list_dir(p: &str) -> Option<Vec<DirEntry>> {
    let rd = fs::read_dir(p).ok()?;
    let mut out: Vec<DirEntry> = Vec::new();
    for item in rd {
        let item = match item {
            Ok(x) => x,
            Err(_) => continue,
        };
        let full = Path::new(p).join(item.file_name());
        let md = match fs::metadata(&full) {
            Ok(m) => m,
            Err(_) => continue,
        };
        out.push(DirEntry {
            name: item.file_name().to_string_lossy().into_owned(),
            path: lossy(&full),
            dir: md.is_dir(),
            size: if md.is_file() { md.len() } else { 0 },
            mtime: mtime_ms(&md),
        });
    }
    Some(out)
}

/// kt:pathInfo: None when nothing is there.
pub fn path_info(p: &str) -> Option<PathInfo> {
    let md = fs::metadata(p).ok()?;
    let path = Path::new(p);
    let name = match path.file_name() {
        Some(n) => n.to_string_lossy().into_owned(),
        None => String::new(),
    };
    let parent = match path.parent() {
        Some(x) if !x.as_os_str().is_empty() => lossy(x),
        Some(_) => ".".to_string(),
        None => p.to_string(),
    };
    Some(PathInfo {
        dir: md.is_dir(),
        size: md.len(),
        name,
        parent,
    })
}

/// kt:exists, one answer per path.
pub fn exists_all(ps: &[String]) -> Vec<bool> {
    ps.iter().map(|p| Path::new(p).exists()).collect()
}

/// A name without its last extension, lowercased (the `/\.[^.]+$/` of main.cjs: «.bashrc» → «», «a.» kept).
pub fn stem_lower(name: &str) -> String {
    let base = match name.rfind('.') {
        Some(i) if i + 1 < name.len() => &name[..i],
        _ => name,
    };
    base.to_lowercase()
}

/// Of the names in a folder, the ones that start with `file_name`'s stem (case aside), the file itself left out.
pub fn sibling_names(file_name: &str, names: &[String]) -> Vec<String> {
    let base = stem_lower(file_name);
    names
        .iter()
        .filter(|n| n.to_lowercase().starts_with(&base) && n.as_str() != file_name)
        .cloned()
        .collect()
}

/// kt:siblings: the files beside a video that share its name (subtitles, audio…), as full paths; [] on any error.
pub fn siblings(p: &str) -> Vec<String> {
    let path = Path::new(p);
    let dir: PathBuf = match path.parent() {
        Some(x) if !x.as_os_str().is_empty() => x.to_path_buf(),
        _ => PathBuf::from("."),
    };
    let file_name = match path.file_name() {
        Some(n) => n.to_string_lossy().into_owned(),
        None => return Vec::new(),
    };
    let rd = match fs::read_dir(&dir) {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };
    let mut names: Vec<String> = Vec::new();
    for item in rd {
        if let Ok(e) = item {
            names.push(e.file_name().to_string_lossy().into_owned());
        }
    }
    sibling_names(&file_name, &names)
        .into_iter()
        .map(|n| lossy(&dir.join(n)))
        .collect()
}

/// A name made safe for one folder: slashes and backslashes to «_».
pub fn sanitize_name(s: &str) -> String {
    s.replace('/', "_").replace('\\', "_")
}

/// kt:writeText: the folder made if missing, then the text written as UTF-8.
pub fn write_text(p: &str, text: &str) -> io::Result<()> {
    if let Some(parent) = Path::new(p).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    write_over(Path::new(p), text.as_bytes())
}

/// `bytes` as the whole of the file at `p`: written beside it and flushed to the disk, then renamed over it, so a save
/// cut short (no room, the app or the machine gone) leaves the old file or the new one, never half of either. Where the
/// folder takes no new file, or another program holds the old one so that it cannot be renamed over, it is written in
/// place — and if that fails too, the whole new text stays beside it under its passing name.
pub fn write_over(p: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::io::Write;
    // (A link: the file it points at is the one replaced, the link kept.)
    let real = match fs::symlink_metadata(p) {
        Ok(m) if m.file_type().is_symlink() => fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf()),
        _ => p.to_path_buf(),
    };
    let name = real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    // (A name takes 255 bytes at most: a long one gets a short passing name.)
    let short = if name.len() > 230 { format!("kt-{:x}", name.bytes().fold(5381u64, |h, b| h.wrapping_mul(33) ^ u64::from(b))) } else { name };
    let tmp = real.with_file_name(format!("{}.{}.ktpart", short, std::process::id()));
    let made = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.flush()?;
        f.sync_all()
    })();
    if let Err(e) = made {
        let _ = fs::remove_file(&tmp);
        // (Only a folder that takes no new file is a reason to write in place: a full disk is not.)
        return if e.kind() == io::ErrorKind::PermissionDenied { fs::write(&real, bytes) } else { Err(e) };
    }
    if let Ok(m) = fs::metadata(&real) {
        if m.is_dir() {
            let _ = fs::remove_file(&tmp);
            return Err(io::Error::new(io::ErrorKind::Other, "a folder has this name"));
        }
        #[cfg(unix)]
        let _ = fs::set_permissions(&tmp, m.permissions());
    }
    if fs::rename(&tmp, &real).is_ok() {
        return Ok(());
    }
    fs::write(&real, bytes).map_err(|e| io::Error::new(e.kind(), format!("{} (the new text is in {})", e, tmp.display())))?;
    let _ = fs::remove_file(&tmp);
    Ok(())
}

/// kt:removeFile: gone if it was there; an error is not one.
pub fn remove_file(p: &str) {
    let _ = fs::remove_file(p);
}

/// kt:writeTemp: <temp>/kurokawa-clip/<name> (its fonts/ folder made too, as main.cjs does).
pub fn write_temp(temp: &Path, name: &str, text: &str) -> io::Result<PathBuf> {
    let dir = temp.join("kurokawa-clip");
    fs::create_dir_all(dir.join("fonts"))?;
    let f = dir.join(sanitize_name(name));
    fs::write(&f, text.as_bytes())?;
    Ok(f)
}

/// kt:writeTempBytes: <temp>/kurokawa-clip[/<sub>]/<name>.
pub fn write_temp_bytes(temp: &Path, sub: &str, name: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    let mut dir = temp.join("kurokawa-clip");
    if !sub.is_empty() {
        dir = dir.join(sanitize_name(sub));
    }
    fs::create_dir_all(&dir)?;
    let f = dir.join(sanitize_name(name));
    fs::write(&f, bytes)?;
    Ok(f)
}

/// The Reader's kr:write-binary: the bytes written, or added at the end (`append`) — the file made if missing, its
/// folder not (as Node's writeFile / appendFile).
pub fn write_bytes(p: &str, bytes: &[u8], append: bool) -> io::Result<()> {
    if append {
        use std::io::Write;
        let mut f = fs::OpenOptions::new().create(true).append(true).open(p)?;
        f.write_all(bytes)?;
        f.flush()
    } else {
        fs::write(p, bytes)
    }
}

/// The Reader's kr:file-size: the size in bytes, -1 when nothing is there (links followed, as Node's stat).
pub fn file_size(p: &str) -> i64 {
    match fs::metadata(p) {
        Ok(md) => md.len() as i64,
        Err(_) => -1,
    }
}

/// The Reader's kr:folder-read: the file as text (bad UTF-8 replaced, as Node's 'utf8' reading does), None when it
/// cannot be read.
pub fn read_text(p: &str) -> Option<String> {
    match fs::read(p) {
        Ok(b) => Some(String::from_utf8_lossy(&b).into_owned()),
        Err(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_save_never_loses_the_file() {
        let d = scratch("save");
        let f = d.join("ملاحظات.txt");
        let p = f.to_str().unwrap().to_string();
        write_text(&p, "one").unwrap();
        write_text(&p, "الثانية").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "الثانية");
        assert_eq!(fs::read_dir(&d).unwrap().count(), 1, "nothing left beside it");
        // A name as long as names get.
        let l = d.join(format!("{}.txt", "ن".repeat(124)));
        write_over(&l, b"OLD").unwrap();
        write_over(&l, b"NEW").unwrap();
        assert_eq!(fs::read(&l).unwrap(), b"NEW");
        // A folder of that name: refused, untouched.
        fs::create_dir_all(d.join("dir/in")).unwrap();
        assert!(write_over(&d.join("dir"), b"x").is_err());
        assert!(d.join("dir/in").is_dir());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            // Its rights are kept, and a link stays a link.
            fs::set_permissions(&f, fs::Permissions::from_mode(0o600)).unwrap();
            let ln = d.join("link.txt");
            std::os::unix::fs::symlink(&f, &ln).unwrap();
            write_over(&ln, b"through").unwrap();
            assert_eq!(fs::read(&f).unwrap(), b"through");
            assert!(fs::symlink_metadata(&ln).unwrap().file_type().is_symlink());
            assert_eq!(fs::metadata(&f).unwrap().permissions().mode() & 0o777, 0o600);
        }
        assert_eq!(fs::read_dir(&d).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().ends_with(".ktpart")).count(), 0);
        let _ = fs::remove_dir_all(&d);
    }

    fn scratch(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kt-files-test-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn stems() {
        assert_eq!(stem_lower("Show EP01.mkv"), "show ep01");
        assert_eq!(stem_lower(".bashrc"), "");
        assert_eq!(stem_lower("a."), "a.");
        assert_eq!(stem_lower("noext"), "noext");
    }

    #[test]
    fn sibling_filter() {
        let names: Vec<String> = ["Ep01.mkv", "ep01.ar.ass", "EP01.en.srt", "Ep02.mkv", "ep01"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(
            sibling_names("Ep01.mkv", &names),
            vec!["ep01.ar.ass", "EP01.en.srt", "ep01"]
        );
    }

    #[test]
    fn on_disk() {
        let d = scratch("disk");
        let video = d.join("Ep01.mkv");
        fs::write(&video, b"x").unwrap();
        fs::write(d.join("Ep01.ar.ass"), b"yy").unwrap();
        fs::create_dir_all(d.join("sub")).unwrap();
        let mut found = siblings(video.to_str().unwrap());
        found.sort();
        assert_eq!(
            found,
            vec![d.join("Ep01.ar.ass").to_string_lossy().into_owned()]
        );
        let mut ls = list_dir(d.to_str().unwrap()).unwrap();
        ls.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(ls.len(), 3);
        assert_eq!(ls[1].name, "Ep01.mkv");
        assert_eq!(ls[1].size, 1);
        assert!(ls[2].dir && ls[2].size == 0);
        assert!(ls[1].mtime > 1.0e12);
        assert!(list_dir(d.join("nope").to_str().unwrap()).is_none());
        let info = path_info(video.to_str().unwrap()).unwrap();
        assert_eq!(info.name, "Ep01.mkv");
        assert_eq!(info.parent, d.to_string_lossy());
        assert!(!info.dir);
        assert!(path_info(d.join("nope").to_str().unwrap()).is_none());
        let deep = d.join("a").join("b").join("c.txt");
        write_text(deep.to_str().unwrap(), "مرحبا").unwrap();
        assert_eq!(fs::read_to_string(&deep).unwrap(), "مرحبا");
        let ex = exists_all(&[
            deep.to_string_lossy().into_owned(),
            d.join("nope").to_string_lossy().into_owned(),
        ]);
        assert_eq!(ex, vec![true, false]);
        remove_file(deep.to_str().unwrap());
        remove_file(deep.to_str().unwrap());
        assert!(!deep.exists());
        let t = write_temp(&d, "x/y.ass", "t").unwrap();
        assert_eq!(t, d.join("kurokawa-clip").join("x_y.ass"));
        assert!(d.join("kurokawa-clip").join("fonts").is_dir());
        let b = write_temp_bytes(&d, "f/s", "a.ttf", &[1, 2, 3]).unwrap();
        assert_eq!(b, d.join("kurokawa-clip").join("f_s").join("a.ttf"));
        assert_eq!(fs::read(&b).unwrap(), vec![1, 2, 3]);
        let w = d.join("w.bin");
        let ws = w.to_str().unwrap();
        assert_eq!(file_size(ws), -1);
        assert_eq!(read_text(ws), None);
        write_bytes(ws, b"ab", false).unwrap();
        write_bytes(ws, &[0xd9, 0x86], true).unwrap();
        assert_eq!(file_size(ws), 4);
        assert_eq!(read_text(ws).as_deref(), Some("ab\u{646}"));
        write_bytes(ws, b"z", false).unwrap();
        assert_eq!(read_text(ws).as_deref(), Some("z"));
        write_bytes(ws, &[0xff], true).unwrap();
        assert_eq!(read_text(ws).as_deref(), Some("z\u{fffd}"));
        assert!(write_bytes(d.join("no").join("x").to_str().unwrap(), b"x", false).is_err());
        let _ = fs::remove_dir_all(&d);
    }
}
