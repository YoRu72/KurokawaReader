//! What a finished file really is, from its first bytes (and, for a ZIP, from the names inside): a download whose name
//! says nothing — «.bin», no extension, a «.php» — or only «a ZIP» of something more (an APK, an e-book) is given its
//! right extension once it is here. The Electron shell's desktop/sniff.cjs ported (the same rules as the Android
//! engine's sniffExt / withSniffed), for the PC engine's «done» moment (desktop-tauri engine.rs, list()).
//! Std only; stands alone (`rustc --edition 2021 --test src/sniff.rs`).
//!
//! One difference on purpose: a file that begins as JSON («{» or «[») is never named for it — the JavaScript read it
//! as «json» and then refused to rename to it (a page or an answer in a file's place is told elsewhere); here it is
//! simply not a known kind. The outcome of `fix_name` is the same. And an ASS subtitle («[Script Info]») is found: the
//! JavaScript tried JSON on a leading «[» first and so never reached its rule.

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

fn starts(b: &[u8], p: &[u8]) -> bool { b.len() >= p.len() && &b[..p.len()] == p }
fn has(b: &[u8], p: &[u8]) -> bool { !p.is_empty() && b.len() >= p.len() && b.windows(p.len()).any(|w| w == p) }
fn digit(c: u8) -> bool { c.is_ascii_digit() }

/// The extension the first bytes (up to 4096 are read) say, or None when they say nothing known.
pub fn sniff_bytes(all: &[u8]) -> Option<&'static str> {
    if all.len() < 4 { return None; }
    let b = &all[..all.len().min(4096)];
    if starts(b, b"PK\x03\x04") || starts(b, b"PK\x05\x06") { return Some("zip"); }
    if starts(b, b"%PDF") { return Some("pdf"); }
    if starts(b, b"7z\xbc\xaf\x27\x1c") { return Some("7z"); }
    if starts(b, b"Rar!") { return Some("rar"); }
    if b[0] == 0x1f && b[1] == 0x8b { return Some("gz"); }
    if starts(b, b"\xfd7zXZ") { return Some("xz"); }
    if starts(b, b"BZh") { return Some("bz2"); }
    if b.len() >= 12 && &b[4..8] == b"ftyp" {
        let brand = &b[8..12];
        return Some(if starts(brand, b"M4A") { "m4a" } else if starts(brand, b"qt") { "mov" } else if starts(brand, b"hei") || starts(brand, b"mif1") { "heic" } else if starts(brand, b"avif") { "avif" } else if starts(brand, b"3gp") { "3gp" } else { "mp4" });
    }
    if b[..4] == [0x1a, 0x45, 0xdf, 0xa3] { return Some(if has(b, b"webm") { "webm" } else { "mkv" }); }
    if starts(b, b"OggS") { return Some(if has(b, b"OpusHead") { "opus" } else { "ogg" }); }
    if starts(b, b"fLaC") { return Some("flac"); }
    if starts(b, b"ID3") || (b[0] == 0xff && (b[1] & 0xe6) == 0xe2) { return Some("mp3"); }
    if b.len() >= 12 && starts(b, b"RIFF") {
        return match &b[8..12] { b"WAVE" => Some("wav"), b"AVI " => Some("avi"), b"WEBP" => Some("webp"), _ => None };
    }
    if starts(b, b"\x89PNG") { return Some("png"); }
    if b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff { return Some("jpg"); }
    if starts(b, b"GIF8") { return Some("gif"); }
    if starts(b, b"#EXTM3U") { return Some("m3u8"); }
    if starts(b, b"d8:announce") || starts(b, b"d13:announce") || (starts(b, b"d") && has(b, b"4:infod")) { return Some("torrent"); }
    if starts(b, b"MZ") { return Some("exe"); }
    if starts(b, b"\x7fELF") { return None; }
    // (A transport stream: a sync byte every 188.)
    if starts(b, b"G") && b.len() > 376 && b[188] == 0x47 && b[376] == 0x47 { return Some("ts"); }
    let lead = b.iter().position(|c| !c.is_ascii_whitespace()).unwrap_or(b.len());
    let low: Vec<u8> = b[lead..b.len().min(lead + 16)].to_ascii_lowercase();
    if starts(b, b"<!DOCTYPE html") || starts(b, b"<html") || starts(&low, b"<!doctype html") || starts(&low, b"<html") { return Some("html"); }
    // (An ASS subtitle begins with «[», as JSON may: told first — the JavaScript asked JSON first and so never found one.)
    if starts(b, b"[Script Info]") { return Some("ass"); }
    if starts(b, b"{") || starts(b, b"[") { return None; }
    if starts(b, b"<?xml") { return Some("xml"); }
    if starts(b, b"WEBVTT") { return Some("vtt"); }
    // («1», a line break, «00:00:01,000 -->»: a SubRip file.)
    {
        let r = if starts(b, b"1\r\n") { 3 } else if starts(b, b"1\n") { 2 } else { 0 };
        if r > 0 && b.len() >= r + 16 {
            let t = &b[r..r + 16];
            if digit(t[0]) && digit(t[1]) && t[2] == b':' && digit(t[3]) && digit(t[4]) && t[5] == b':' && digit(t[6]) && digit(t[7]) && t[8] == b',' && digit(t[9]) && digit(t[10]) && digit(t[11]) && &t[12..16] == b" -->" { return Some("srt"); }
        }
    }
    None
}

/// A ZIP's kind from its entry names: an APK, an app bundle, an e-book, an Office file, comics, or a ZIP.
/// `epub_mime`: its first entry «mimetype» says «application/epub+zip».
pub fn zip_kind(names: &[String], epub_mime: bool) -> &'static str {
    let (mut manifest, mut dex, mut apks, mut xapk, mut apkm, mut word, mut xl, mut ppt, mut cbz, mut files) = (false, false, false, false, false, false, false, false, true, 0usize);
    const PICS: [&str; 9] = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".xml", ".txt", ".json"];
    for nm in names {
        let low = nm.to_lowercase();
        if nm == "AndroidManifest.xml" { manifest = true; } else if nm == "classes.dex" || nm == "resources.arsc" { dex = true; }
        else if low.ends_with(".apk") { apks = true; } else if nm == "manifest.json" { xapk = true; } else if nm == "info.json" { apkm = true; }
        else if nm.starts_with("word/") { word = true; } else if nm.starts_with("xl/") { xl = true; } else if nm.starts_with("ppt/") { ppt = true; }
        if !nm.ends_with('/') { files += 1; if !PICS.iter().any(|e| low.ends_with(e)) { cbz = false; } }
    }
    if manifest && dex { return "apk"; }
    if apks { return if xapk { "xapk" } else if apkm { "apkm" } else { "apks" }; }
    if epub_mime { return "epub"; }
    if names.iter().any(|n| n == "mimetype") && names.iter().any(|n| n.starts_with("OEBPS/") || n.ends_with(".opf")) { return "epub"; }
    if word { return "docx"; }
    if xl { return "xlsx"; }
    if ppt { return "pptx"; }
    if cbz && files > 2 { return "cbz"; }
    "zip"
}

fn u16le(b: &[u8], i: usize) -> Option<u64> { b.get(i..i + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as u64) }
fn u32le(b: &[u8], i: usize) -> Option<u64> { b.get(i..i + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]) as u64) }
fn u64le(b: &[u8], i: usize) -> Option<u64> { b.get(i..i + 8).map(|x| { let mut a = [0u8; 8]; a.copy_from_slice(x); u64::from_le_bytes(a) }) }
fn read_at(f: &mut File, at: u64, len: usize) -> std::io::Result<Vec<u8>> {
    f.seek(SeekFrom::Start(at))?; let mut v = Vec::with_capacity(len); f.take(len as u64).read_to_end(&mut v)?; Ok(v)
}

/// The names inside a ZIP on disk: its central directory read from the end (a ZIP64 one read as far as it goes; at
/// most 8 MiB of it). Empty when it is no ZIP it can read.
pub fn zip_names(file: &Path) -> Vec<String> { zip_names_io(file).unwrap_or_default() }
fn zip_names_io(file: &Path) -> std::io::Result<Vec<String>> {
    let mut f = File::open(file)?; let size = f.metadata()?.len();
    if size < 22 { return Ok(Vec::new()); }
    let tail_len = size.min(65557 + 22); let tail = read_at(&mut f, size - tail_len, tail_len as usize)?;
    let mut eocd: Option<usize> = None;
    let mut i = tail.len().saturating_sub(22) as isize;
    while i >= 0 { if u32le(&tail, i as usize) == Some(0x0605_4b50) { eocd = Some(i as usize); break; } i -= 1; }
    let Some(e) = eocd else { return Ok(Vec::new()) };
    let (mut count, mut cd_size, mut cd_off) = (u16le(&tail, e + 10).unwrap_or(0), u32le(&tail, e + 12).unwrap_or(0), u32le(&tail, e + 16).unwrap_or(0));
    if (cd_off == 0xffff_ffff || count == 0xffff) && e >= 20 && u32le(&tail, e - 20) == Some(0x0706_4b50) {
        if let Some(z64) = u64le(&tail, e - 12) {
            let zb = read_at(&mut f, z64, 56)?;
            if zb.len() == 56 { count = u64le(&zb, 32).unwrap_or(0); cd_size = u64le(&zb, 40).unwrap_or(0); cd_off = u64le(&zb, 48).unwrap_or(0); }
        }
    }
    let cd = read_at(&mut f, cd_off, cd_size.min(8 << 20) as usize)?;
    let mut names = Vec::new(); let mut p = 0usize;
    while p + 46 <= cd.len() && (names.len() as u64) < count && u32le(&cd, p) == Some(0x0201_4b50) {
        let (n, m, k) = (u16le(&cd, p + 28).unwrap_or(0) as usize, u16le(&cd, p + 30).unwrap_or(0) as usize, u16le(&cd, p + 32).unwrap_or(0) as usize);
        let end = (p + 46 + n).min(cd.len()); names.push(String::from_utf8_lossy(&cd[p + 46..end]).into_owned()); p += 46 + n + m + k;
    }
    Ok(names)
}

/// What the finished file at `file` really is: its extension, or None.
pub fn sniff_file(file: &Path) -> Option<&'static str> {
    let mut f = File::open(file).ok()?; let mut b = Vec::with_capacity(4096); (&mut f).take(4096).read_to_end(&mut b).ok()?;
    let ext = sniff_bytes(&b)?;
    if ext != "zip" { return Some(ext); }
    let names = zip_names(file);
    // (An e-book says so in its first entry, «mimetype», stored as it is.)
    let mut epub = false;
    if names.iter().any(|n| n == "mimetype") && b.len() >= 30 {
        let (n, e) = (u16le(&b, 26).unwrap_or(0), u16le(&b, 28).unwrap_or(0));
        if let Ok(m) = read_at(&mut f, 30 + n + e, 40) { epub = starts(&m, b"application/epub+zip"); }
    }
    Some(zip_kind(&names, epub))
}

/// The name with the sniffed extension when its own says nothing («.bin», none, «.php»…) or only «a ZIP» of what is
/// more (an APK, an e-book); None: keep the name.
pub fn with_sniffed(name: &str, ext: &str) -> Option<String> {
    if name.is_empty() || ext.is_empty() { return None; }
    let low = name.to_lowercase();
    if low.ends_with(&format!(".{ext}")) { return None; }
    let dot = name.rfind('.').filter(|&d| d > 0);
    let cur = dot.map(|d| name[d + 1..].to_lowercase()).unwrap_or_default();
    const JUNK: [&str; 13] = ["bin", "dat", "tmp", "file", "download", "dl", "php", "asp", "aspx", "jsp", "cgi", "octet-stream", "unknown"];
    let junk = JUNK.contains(&cur.as_str());
    let plain = !cur.is_empty() && cur.len() <= 5 && cur.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
    let weak = junk || cur.is_empty() || !plain || cur.bytes().all(|c| c.is_ascii_digit());
    let zip_of = cur == "zip" && ext != "zip" && ext != "cbz";
    if !weak && !zip_of { return None; }
    // (A page or an answer in a file's place: told elsewhere, never named for it.)
    if ext == "html" || ext == "json" || ext == "xml" { return None; }
    let stem = match dot { Some(d) if junk || zip_of => &name[..d], _ => name };
    Some(format!("{stem}.{ext}"))
}

/// A finished download renamed to what it is, when its name says nothing; the new path (« (2)», « (3)»… when the
/// name is taken), or None when it keeps its name or could not be renamed.
pub fn fix_name(file: &Path) -> Option<PathBuf> {
    let ext = sniff_file(file)?;
    let nm = with_sniffed(&file.file_name()?.to_string_lossy(), ext)?;
    let dir = file.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut to = dir.join(&nm);
    let stem = to.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let dot_ext = to.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let mut i = 2;
    while to.exists() { to = dir.join(format!("{stem} ({i}){dot_ext}")); i += 1; }
    fs::rename(file, &to).ok()?;
    Some(to)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn pad(mut v: Vec<u8>) -> Vec<u8> { v.resize(v.len().max(64), b' '); v }
    fn tmp(tag: &str) -> PathBuf { let d = std::env::temp_dir().join(format!("kt-sniff-{tag}-{}", std::process::id())); let _ = fs::remove_dir_all(&d); fs::create_dir_all(&d).unwrap(); d }
    /// A stored ZIP: (name, data) entries, each a local header and data, then the central directory and its end.
    fn zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let (mut out, mut cd) = (Vec::new(), Vec::new());
        for (n, d) in entries {
            let off = out.len() as u32;
            out.extend_from_slice(&0x0403_4b50u32.to_le_bytes()); out.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0]); out.extend_from_slice(&[0; 4]);
            out.extend_from_slice(&(d.len() as u32).to_le_bytes()); out.extend_from_slice(&(d.len() as u32).to_le_bytes());
            out.extend_from_slice(&(n.len() as u16).to_le_bytes()); out.extend_from_slice(&0u16.to_le_bytes()); out.extend_from_slice(n.as_bytes()); out.extend_from_slice(d);
            cd.extend_from_slice(&0x0201_4b50u32.to_le_bytes()); cd.extend_from_slice(&[20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]); cd.extend_from_slice(&[0; 4]);
            cd.extend_from_slice(&(d.len() as u32).to_le_bytes()); cd.extend_from_slice(&(d.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(n.len() as u16).to_le_bytes()); cd.extend_from_slice(&[0; 4]); cd.extend_from_slice(&[0; 2]); cd.extend_from_slice(&[0; 2]); cd.extend_from_slice(&[0; 4]);
            cd.extend_from_slice(&off.to_le_bytes()); cd.extend_from_slice(n.as_bytes());
        }
        let cd_off = out.len() as u32; let cd_len = cd.len() as u32; out.extend_from_slice(&cd);
        out.extend_from_slice(&0x0605_4b50u32.to_le_bytes()); out.extend_from_slice(&[0; 4]);
        out.extend_from_slice(&(entries.len() as u16).to_le_bytes()); out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        out.extend_from_slice(&cd_len.to_le_bytes()); out.extend_from_slice(&cd_off.to_le_bytes()); out.extend_from_slice(&0u16.to_le_bytes());
        out
    }

    #[test]
    fn signatures() {
        let cases: Vec<(Vec<u8>, Option<&str>)> = vec![
            (pad(b"%PDF-1.7".to_vec()), Some("pdf")), (pad(b"7z\xbc\xaf\x27\x1c\x00".to_vec()), Some("7z")), (pad(b"Rar!\x1a\x07".to_vec()), Some("rar")),
            (pad(vec![0x1f, 0x8b, 8, 0]), Some("gz")), (pad(b"\xfd7zXZ\x00".to_vec()), Some("xz")), (pad(b"BZh91AY".to_vec()), Some("bz2")),
            (pad(b"\0\0\0\x20ftypisom".to_vec()), Some("mp4")), (pad(b"\0\0\0\x20ftypM4A ".to_vec()), Some("m4a")), (pad(b"\0\0\0\x14ftypqt  ".to_vec()), Some("mov")),
            (pad(b"\0\0\0\x18ftypheic".to_vec()), Some("heic")), (pad(b"\0\0\0\x18ftypavif".to_vec()), Some("avif")), (pad(b"\0\0\0\x18ftyp3gp4".to_vec()), Some("3gp")),
            (pad(b"\x1a\x45\xdf\xa3....webm".to_vec()), Some("webm")), (pad(b"\x1a\x45\xdf\xa3....matroska".to_vec()), Some("mkv")),
            (pad(b"OggS....OpusHead".to_vec()), Some("opus")), (pad(b"OggS....vorbis".to_vec()), Some("ogg")), (pad(b"fLaC".to_vec()), Some("flac")),
            (pad(b"ID3\x04".to_vec()), Some("mp3")), (pad(vec![0xff, 0xfb, 0x90, 0x64]), Some("mp3")),
            (pad(b"RIFF....WAVEfmt ".to_vec()), Some("wav")), (pad(b"RIFF....AVI LIST".to_vec()), Some("avi")), (pad(b"RIFF....WEBPVP8 ".to_vec()), Some("webp")), (pad(b"RIFF....ABCD".to_vec()), None),
            (pad(b"\x89PNG\r\n".to_vec()), Some("png")), (pad(vec![0xff, 0xd8, 0xff, 0xe0]), Some("jpg")), (pad(b"GIF89a".to_vec()), Some("gif")),
            (pad(b"#EXTM3U\n".to_vec()), Some("m3u8")), (pad(b"d8:announce35:udp".to_vec()), Some("torrent")), (pad(b"d7:comment4:infod".to_vec()), Some("torrent")),
            (pad(b"MZ\x90\x00".to_vec()), Some("exe")), (pad(b"\x7fELF\x02".to_vec()), None),
            (pad(b"<!DOCTYPE html><html>".to_vec()), Some("html")), (pad(b"  \n<!doctype HTML>".to_vec()), Some("html")), (pad(b"<html lang=en>".to_vec()), Some("html")),
            (pad(b"{\"a\":1}".to_vec()), None), (pad(b"<?xml version".to_vec()), Some("xml")), (pad(b"WEBVTT\n\n".to_vec()), Some("vtt")),
            (pad(b"1\r\n00:00:01,000 --> 00:00:02,000\r\nHi".to_vec()), Some("srt")), (pad(b"1\n00:00:01,000 --> 00:00:02,000\nHi".to_vec()), Some("srt")), (pad(b"1\n00:00:01.000 --> 00".to_vec()), None),
            (pad(b"[Script Info]\n".to_vec()), Some("ass")), (pad(b"PK\x03\x04".to_vec()), Some("zip")), (b"PK".to_vec(), None), (pad(b"hello there".to_vec()), None),
        ];
        for (b, want) in cases { assert_eq!(sniff_bytes(&b), want, "{:?}", String::from_utf8_lossy(&b[..b.len().min(24)])); }
        let mut ts = vec![0u8; 400]; ts[0] = 0x47; ts[188] = 0x47; ts[376] = 0x47; assert_eq!(sniff_bytes(&ts), Some("ts"));
        ts[376] = 0; assert_eq!(sniff_bytes(&ts), None);
    }

    #[test]
    fn zip_kinds() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(zip_kind(&s(&["AndroidManifest.xml", "classes.dex", "res/a.png"]), false), "apk");
        assert_eq!(zip_kind(&s(&["base.apk", "split_config.apk", "manifest.json"]), false), "xapk");
        assert_eq!(zip_kind(&s(&["base.apk", "info.json"]), false), "apkm");
        assert_eq!(zip_kind(&s(&["base.apk", "toc.pb"]), false), "apks");
        assert_eq!(zip_kind(&s(&["mimetype", "OEBPS/content.opf"]), false), "epub");
        assert_eq!(zip_kind(&s(&["a.txt"]), true), "epub");
        assert_eq!(zip_kind(&s(&["word/document.xml", "[Content_Types].xml"]), false), "docx");
        assert_eq!(zip_kind(&s(&["xl/workbook.xml"]), false), "xlsx");
        assert_eq!(zip_kind(&s(&["ppt/presentation.xml"]), false), "pptx");
        assert_eq!(zip_kind(&s(&["01.JPG", "02.png", "03.webp", "ComicInfo.xml"]), false), "cbz");
        assert_eq!(zip_kind(&s(&["01.jpg", "02.png"]), false), "zip");
        assert_eq!(zip_kind(&s(&["dir/", "a.jpg", "b.jpg", "c.exe"]), false), "zip");
    }

    #[test]
    fn names_and_epub_from_disk() {
        let d = tmp("zip");
        let p = d.join("book.bin"); fs::write(&p, zip(&[("mimetype", b"application/epub+zip"), ("META-INF/container.xml", b"<x/>")])).unwrap();
        assert_eq!(zip_names(&p), vec!["mimetype".to_string(), "META-INF/container.xml".to_string()]);
        assert_eq!(sniff_file(&p), Some("epub"));
        let a = d.join("app.zip"); fs::write(&a, zip(&[("AndroidManifest.xml", b"x"), ("classes.dex", b"y")])).unwrap();
        assert_eq!(sniff_file(&a), Some("apk"));
        let z = d.join("plain.bin"); fs::write(&z, zip(&[("a.txt", b"hi")])).unwrap();
        assert_eq!(sniff_file(&z), Some("zip"));
        let bad = d.join("cut.zip"); fs::write(&bad, b"PK\x03\x04 and then nothing").unwrap();
        assert!(zip_names(&bad).is_empty()); assert_eq!(sniff_file(&bad), Some("zip"));
        assert_eq!(sniff_file(&d.join("missing")), None);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn names_told() {
        assert_eq!(with_sniffed("video.bin", "mp4").as_deref(), Some("video.mp4"));
        assert_eq!(with_sniffed("download.php", "pdf").as_deref(), Some("download.pdf"));
        assert_eq!(with_sniffed("file", "zip").as_deref(), Some("file.zip"));
        assert_eq!(with_sniffed("Report", "pdf").as_deref(), Some("Report.pdf"));
        assert_eq!(with_sniffed("track.12345", "mp3").as_deref(), Some("track.12345.mp3"));
        assert_eq!(with_sniffed("name.with spaces", "png").as_deref(), Some("name.with spaces.png"));
        assert_eq!(with_sniffed("game.zip", "apk").as_deref(), Some("game.apk"));
        assert_eq!(with_sniffed("comics.zip", "cbz"), None);
        assert_eq!(with_sniffed("Movie.MP4", "mp4"), None);
        assert_eq!(with_sniffed("song.flac", "mp3"), None);
        assert_eq!(with_sniffed("page.php", "html"), None);
        assert_eq!(with_sniffed("x.bin", "json"), None);
        assert_eq!(with_sniffed("", "pdf"), None);
        assert_eq!(with_sniffed(".bin", "pdf").as_deref(), Some(".bin.pdf"));
        assert_eq!(with_sniffed("Ünïcode.DAT", "png").as_deref(), Some("Ünïcode.png"));
    }

    #[test]
    fn renamed_on_disk() {
        let d = tmp("fix");
        let p = d.join("clip.bin"); File::create(&p).unwrap().write_all(&pad(b"\0\0\0\x20ftypisom".to_vec())).unwrap();
        assert_eq!(fix_name(&p), Some(d.join("clip.mp4"))); assert!(d.join("clip.mp4").exists() && !p.exists());
        let q = d.join("clip.dat"); fs::write(&q, pad(b"\0\0\0\x20ftypisom".to_vec())).unwrap();
        assert_eq!(fix_name(&q), Some(d.join("clip (2).mp4")));
        let r = d.join("notes.txt"); fs::write(&r, pad(b"%PDF-1.4".to_vec())).unwrap();
        assert_eq!(fix_name(&r), None); assert!(r.exists());
        let u = d.join("unknown.bin"); fs::write(&u, pad(b"nothing known".to_vec())).unwrap();
        assert_eq!(fix_name(&u), None);
        let _ = fs::remove_dir_all(&d);
    }
}
