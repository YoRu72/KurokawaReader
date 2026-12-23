//! What a video download leaves on the disk: yt-dlp's file names as the app keeps them (relative to the download
//! folder, so one saved in its list's own folder is found, opened and deleted there), which files belong to a video
//! (deleting one never takes another's), the subtitles a site refused, and the run that fetches only those.
//! The phone's KtVideoFiles.java follows the same rules, tests/native/video.sh the same cases. Pure, std only.

/// `file` (what yt-dlp says) relative to `dir`, with «/»; None for one outside it, or a name alone.
/// `fold`: the letters' case does not count (Windows).
pub fn inside(dir: &str, file: &str, fold: bool) -> Option<String> {
    let f = file.trim().replace('\\', "/");
    // (On Windows a long path may come with «\\?\» before it.)
    let bare = f.strip_prefix("//?/").unwrap_or(&f).to_string();
    let d = dir.trim().replace('\\', "/");
    let d = d.strip_prefix("//?/").unwrap_or(&d).trim_end_matches('/').to_string();
    if d.is_empty() || bare.len() <= d.len() + 1 || !bare.is_char_boundary(d.len()) {
        return None;
    }
    let (head, rest) = bare.split_at(d.len());
    let same = if fold { head.to_lowercase() == d.to_lowercase() } else { head == d };
    let rel = rest.trim_start_matches('/');
    if !same || !rest.starts_with('/') || rel.is_empty() || rel.split('/').any(|p| p == ".." || p == ".") {
        return None;
    }
    Some(rel.to_string())
}
/// The same, and for one outside it its name alone.
pub fn rel_name(dir: &str, file: &str, fold: bool) -> String {
    inside(dir, file, fold).unwrap_or_else(|| file.trim().rsplit(['/', '\\']).next().unwrap_or("").to_string())
}
/// («List/03 - T.mp4» → "List", "03 - T.mp4"; "" when it is in the download folder itself.)
pub fn split_rel(rel: &str) -> (&str, &str) {
    match rel.rfind('/') {
        Some(i) => (&rel[..i], &rel[i + 1..]),
        None => ("", rel),
    }
}
/// A name without its last ending.
pub fn stem(name: &str) -> &str {
    match name.rfind('.') {
        Some(i) if i > 0 => &name[..i],
        _ => name,
    }
}

const MEDIA: &[&str] = &["mp4", "mkv", "webm", "m4v", "mov", "flv", "avi", "3gp", "ts", "m4a", "mp3", "opus", "ogg", "oga", "flac", "wav", "aac", "mka", "mhtml"];
const SUBS: &[&str] = &["srt", "vtt", "ass", "ssa", "ttml", "lrc", "srv1", "srv2", "srv3", "json3"];
const PICTURES: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "avif"];

/// A subtitle's language as yt-dlp writes it into the name: en, zh-Hans, en-US, en-j3PyPqV-e1s, and the app's own «en-ar».
fn language(s: &str) -> bool {
    let mut it = s.splitn(2, ['-', '_']);
    let first = it.next().unwrap_or("");
    (2..=3).contains(&first.len()) && first.chars().all(|c| c.is_ascii_alphabetic()) && it.next().map(|r| !r.is_empty() && r.len() <= 30 && r.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).unwrap_or(true)
}
/// What yt-dlp puts between the name and the ending of a stream it will join: f137, f616-drc, fhls-1080.
fn stream_tag(s: &str) -> bool {
    let r = match s.strip_prefix('f') {
        Some(r) => r,
        None => return false,
    };
    (r.starts_with(|c: char| c.is_ascii_digit()) || r.starts_with("hls") || r.starts_with("dash") || r.starts_with("http")) && r.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}
/// The marks of an unfinished file taken off (small letters): .part, .part-Frag12, .part-Frag12.part, .ytdl, .temp, .aria2.
fn unfinished(s: &str) -> &str {
    let mut t = s;
    loop {
        let before = t;
        for e in [".part", ".ytdl", ".temp", ".aria2"] {
            t = t.strip_suffix(e).unwrap_or(t);
        }
        if let Some(i) = t.rfind("-frag") {
            if t.len() > i + 5 && t[i + 5..].chars().all(|c| c.is_ascii_digit()) {
                t = &t[..i];
            }
        }
        if t == before {
            return t;
        }
    }
}
/// Whether `name` is a file the video whose name is `st` left: its streams and pieces, its subtitles by language, its
/// cover, its facts (yt-dlp's and the app's, src/downloads/sidecars.ts). A name that only begins alike — «Talk 1» and «Talk 10», «Talk.part2» — is another file.
pub fn own_file(st: &str, name: &str) -> bool {
    let rest = match name.strip_prefix(st).and_then(|r| r.strip_prefix('.')) {
        Some(r) if !st.is_empty() && !r.is_empty() => r.to_ascii_lowercase(),
        _ => return false,
    };
    if ["info.json", "description", "annotations.xml", "nfo", "chapters.txt", "comments.txt"].contains(&rest.as_str()) {
        return true;
    }
    let t = unfinished(&rest);
    let bits: Vec<&str> = t.split('.').collect();
    let last = *bits.last().unwrap_or(&"");
    let before = &bits[..bits.len() - 1];
    if MEDIA.contains(&last) {
        return match before {
            [] => true,
            [a] => stream_tag(a) || *a == "temp",
            [a, b] => stream_tag(a) && *b == "temp" || *a == "temp" && stream_tag(b),
            _ => false,
        };
    }
    if SUBS.contains(&last) {
        return matches!(before, [] | [_]) && before.iter().all(|a| language(a));
    }
    if last == "json" {
        return before == ["live_chat"];
    }
    PICTURES.contains(&last) && before.is_empty()
}
/// A piece of a video not whole yet: a stream waiting to be joined, a part.
fn piece(st: &str, name: &str) -> bool {
    let rest = name[st.len()..].trim_start_matches('.').to_ascii_lowercase();
    unfinished(&rest) != rest || rest.contains('.') && MEDIA.iter().any(|m| rest.ends_with(&format!(".{}", m)))
}
/// The same name with another ending, whole: «Talk.mp3» beside «Talk.mp4». A finished video leaves no such file: it is
/// the same page's sound, taken before and since cleared from the list.
fn twin(st: &str, name: &str) -> bool {
    name.strip_prefix(st).and_then(|r| r.strip_prefix('.')).map(|r| MEDIA.contains(&r.to_ascii_lowercase().as_str())).unwrap_or(false)
}
/// The files to delete with a video, among `names` (what its folder holds): the file itself, what it left, and the
/// parts it was split into (`parts`). `others`: the other downloads' files in that folder — never touched, and where one
/// (in the list or not any more) has the same name with another ending, what stands beside it stays too: it may be that one's. `whole`: this video is
/// finished (its file is its own, though a second entry may show it); one that is not may bear the name of one that is.
pub fn to_delete(main: &str, whole: bool, parts: &[String], others: &[String], names: &[String]) -> Vec<String> {
    let st = stem(main);
    let shared = others.iter().any(|o| stem(o) == st && !(whole && o == main)) || whole && names.iter().any(|n| n != main && twin(st, n));
    let mine = |n: &String| {
        if whole && n == main {
            return true;
        }
        !others.contains(n) && (n == main || parts.contains(n) || own_file(st, n) && (!shared || !whole && piece(st, n)))
    };
    names.iter().filter(|n| mine(n)).cloned().collect()
}
/// All of it, for a download of one video or of a whole list (`mains`: every file it finished), as paths relative to the
/// download folder. `names`: what a folder in it holds ("" = itself).
pub fn plan_delete(mains: &[String], whole: bool, parts: &[String], others: &[String], names: &dyn Fn(&str) -> Vec<String>) -> Vec<String> {
    let here = |xs: &[String], d: &str| xs.iter().map(|x| split_rel(x)).filter(|(p, _)| *p == d).map(|(_, n)| n.to_string()).collect::<Vec<String>>();
    let mut out: Vec<String> = Vec::new();
    for m in mains {
        let (d, name) = split_rel(m);
        if name.is_empty() {
            continue;
        }
        for n in to_delete(name, whole, &here(parts, d), &here(others, d), &names(d)) {
            let p = if d.is_empty() { n } else { format!("{}/{}", d, n) };
            if !out.contains(&p) {
                out.push(p);
            }
        }
    }
    out
}
/// Where a video kept by an earlier version is: its list's folder was left out of its name. `args`: the list it was run
/// with (one that names no folder: never looked for); `exists`: a path in the download folder; `dirs`: its folders.
/// None: where it says, or nowhere to be found.
pub fn moved_to(name: &str, args: &[String], exists: &dyn Fn(&str) -> bool, dirs: &dyn Fn() -> Vec<String>) -> Option<String> {
    let in_folder = args.windows(2).any(|w| w[0] == "-o" && !w[1].starts_with("chapter:") && w[1].contains('/'));
    if name.is_empty() || name.contains('/') || !in_folder || exists(name) {
        return None;
    }
    if let Some(p) = folder_of(args).map(|d| format!("{}/{}", d, name)).filter(|p| exists(p)) {
        return Some(p);
    }
    let mut found = dirs().into_iter().map(|d| format!("{}/{}", d, name)).filter(|p| exists(p));
    let one = found.next();
    if found.next().is_some() {
        None
    } else {
        one
    }
}

/// The folder a page's own list of arguments saves into («-o Folder/03 - %(title)…»), when it is written out — «%%» is
/// a «%» —; None for one in the download folder itself or named by yt-dlp.
pub fn folder_of(args: &[String]) -> Option<String> {
    let o = args.windows(2).filter(|w| w[0] == "-o").map(|w| w[1].as_str()).find(|v| !["chapter:", "thumbnail:", "subtitle:"].iter().any(|k| v.starts_with(k)))?;
    let (dir, _) = o.split_once('/')?;
    if dir.replace("%%", "").contains('%') {
        return None;
    }
    let d = dir.replace("%%", "%");
    if d.is_empty() || d == "." || d == ".." {
        None
    } else {
        Some(d)
    }
}

/// `KTSUB|` + the languages asked for that the page has + `|` + the files written (JSON): those without one. yt-dlp
/// leaves a subtitle the site refuses out and goes on with the video (--ignore-errors).
pub fn subs_missed(line: &str) -> Vec<String> {
    let (langs, files) = match line.strip_prefix("KTSUB|").and_then(|r| r.split_once('|')) {
        Some(x) => x,
        None => return Vec::new(),
    };
    langs
        .split(',')
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && *l != "NA" && *l != "live_chat" && l.len() <= 40 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .filter(|l| {
            let mark = format!(".{}.", l);
            !files.match_indices(&mark).any(|(i, _)| {
                let r = &files[i + mark.len()..];
                r.find('"').map(|e| e > 0 && r[..e].chars().all(|c| c.is_ascii_alphanumeric())).unwrap_or(false)
            })
        })
        .map(|l| l.to_string())
        .collect()
}
/// The languages of `langs` with no subtitle beside the video among `names`.
pub fn subs_absent(st: &str, langs: &[String], names: &[String]) -> Vec<String> {
    let there = |l: &str| names.iter().any(|n| n.strip_prefix(st).and_then(|r| r.strip_prefix('.')).and_then(|r| r.strip_prefix(l)).and_then(|r| r.strip_prefix('.')).map(|e| SUBS.contains(&e)).unwrap_or(false));
    langs.iter().filter(|l| !there(l)).cloned().collect()
}
/// The run that fetches only the subtitles missed, beside the finished video (`main`, relative): what the page's list
/// says of where from and how kept, nothing that touches the video.
pub fn subs_args(args: &[String], langs: &[String], main: &str) -> Vec<String> {
    const KEEP: &[&str] = &["--sub-format", "--convert-subs", "--add-header", "--playlist-items", "--retries"];
    const ALONE: &[&str] = &["--write-auto-subs", "--yes-playlist", "--no-playlist"];
    let mut out: Vec<String> = vec!["--skip-download".into(), "--ignore-errors".into(), "--write-subs".into()];
    let mut i = 0;
    while i < args.len() {
        if ALONE.contains(&args[i].as_str()) {
            out.push(args[i].clone());
        } else if KEEP.contains(&args[i].as_str()) && i + 1 < args.len() {
            out.push(args[i].clone());
            out.push(args[i + 1].clone());
            i += 1;
        }
        i += 1;
    }
    let (dir, name) = split_rel(main);
    let base = format!("{}{}{}", dir, if dir.is_empty() { "" } else { "/" }, stem(name)).replace('%', "%%");
    out.extend(["--sub-langs".to_string(), langs.join(","), "-o".to_string(), format!("{}.%(ext)s", base)]);
    out
}

/// A list as it is run: without --throttled-rate, which lists kept from before the update still hold (under 100 KB/s it
/// made yt-dlp ask the site for the video again every few seconds — on a slow connection nothing was ever finished).
pub fn runnable(args: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--throttled-rate" {
            i += 2;
            continue;
        }
        out.push(args[i].clone());
        i += 1;
    }
    out
}
/// How much of a list to read («1:100»), as --playlist-items takes it; anything else is refused.
pub fn items_ok(s: &str) -> bool {
    matches!(s.split_once(':'), Some((a, b)) if [a, b].iter().all(|x| (1..=5).contains(&x.len()) && x.chars().all(|c| c.is_ascii_digit())))
}
/// Whether a file yt-dlp says it writes is something beside the video — a subtitle, a live chat —, not a stream of it.
pub fn beside(file: &str) -> bool {
    let f = file.trim().to_ascii_lowercase();
    let f = unfinished(&f);
    f.ends_with(".live_chat.json") || SUBS.iter().any(|e| f.ends_with(&format!(".{}", e)))
}
/// A name cut to `max` bytes, never inside a letter, no blank or full stop left at its end.
pub fn cut_bytes(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    let mut n = max;
    while !s.is_char_boundary(n) {
        n -= 1;
    }
    s[..n].trim_end_matches([' ', '.']).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(xs: &[&str]) -> Vec<String> {
        xs.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn names_relative() {
        assert_eq!(rel_name("/d/Kurokawa", "/d/Kurokawa/T.mp4", false), "T.mp4");
        assert_eq!(rel_name("/d/Kurokawa/", "/d/Kurokawa/قائمة/03 - T.mp4", false), "قائمة/03 - T.mp4");
        assert_eq!(rel_name("C:\\Dl", "c:\\dl\\List\\T.mp4", true), "List/T.mp4");
        assert_eq!(rel_name("C:\\Dl", "\\\\?\\C:\\Dl\\List\\T.mp4", true), "List/T.mp4");
        assert_eq!(rel_name("/d/K", "/d/Kurokawa/T.mp4", false), "T.mp4");
        assert_eq!(rel_name("/d", "/d/../etc/x", false), "x");
        assert_eq!(rel_name("", "/a/b.mp4", false), "b.mp4");
        assert_eq!(rel_name("/d", "T.mp4", false), "T.mp4");
        assert_eq!(split_rel("a/b/c.mp4"), ("a/b", "c.mp4"));
        assert_eq!(stem("Talk 1.5.mp4"), "Talk 1.5");
    }

    #[test]
    fn only_its_own() {
        for n in ["mp4", "f137.mp4", "f616-drc.webm.part", "f140.m4a.part-Frag12", "f140.m4a.part-Frag12.part", "f616.webm.ytdl", "temp.mp4", "f137.temp.mp4", "en.vtt", "zh-Hans.srt", "en-j3PyPqV-e1s.vtt", "en-ar.srt", "srt", "jpg", "webp", "info.json", "live_chat.json", "live_chat.json.part", "description", "nfo", "chapters.txt", "mp4.part"] {
            assert!(own_file("Talk 1 [x]", &format!("Talk 1 [x].{}", n)), "{}", n);
        }
        for n in ["Talk 10.mp4", "Talk 1 - extra.mp4", "Talk 1.part2.mp4", "Talk 1.5.mp4", "Talk 1.final.mp4", "Talk 1.part2.srt", "Talk 1.txt", "Talk 1.zip", "Talk 1", "Talk 1."] {
            assert!(!own_file("Talk 1", n), "{}", n);
        }
        let dir = s(&["Talk.mp4", "Talk.en.vtt", "Talk.jpg", "Talk 2.mp4", "Talkative.mkv", "Talk.f251.webm", "Talk - 01 Intro.mp4", "notes.txt"]);
        assert_eq!(to_delete("Talk.mp4", true, &[], &[], &dir), s(&["Talk.mp4", "Talk.en.vtt", "Talk.jpg", "Talk.f251.webm"]));
        assert_eq!(to_delete("Talk.mp4", true, &s(&["Talk - 01 Intro.mp4"]), &s(&["Talk 2.mp4"]), &dir), s(&["Talk.mp4", "Talk.en.vtt", "Talk.jpg", "Talk.f251.webm", "Talk - 01 Intro.mp4"]));
        // (Another download has «Talk.webm»: it and what may be its own stay. The same file shown twice is one file.)
        assert_eq!(to_delete("Talk.mp4", true, &[], &s(&["Talk.webm"]), &dir), s(&["Talk.mp4"]));
        assert_eq!(to_delete("Talk.mp4", true, &[], &s(&["Talk.mp4"]), &dir).len(), 4);
        // (Its sound taken before as «Talk.mp3», no longer in the list: kept, with what may be its cover.)
        assert_eq!(to_delete("Talk.mp4", true, &[], &[], &s(&["Talk.mp3", "Talk.jpg", "Talk.mp4"])), s(&["Talk.mp4"]));
        // A second try that never ended, beside the finished first: only its pieces.
        let two = s(&["Talk.mp4", "Talk.en.vtt", "Talk.f137.mp4.part", "Talk.f140.m4a", "Talk.temp.mp4"]);
        assert_eq!(to_delete("Talk.mp4", false, &[], &s(&["Talk.mp4"]), &two), s(&["Talk.f137.mp4.part", "Talk.f140.m4a", "Talk.temp.mp4"]));
        // A list's folder: looked in, and only in, where the video is.
        let disk = |d: &str| if d == "L" { s(&["T.mp4", "T.srt", "U.mp4", "V.mp4"]) } else { s(&["T.mp4", "T.srt"]) };
        assert_eq!(plan_delete(&s(&["L/T.mp4", "L/U.mp4"]), true, &[], &s(&["T.mp4", "L/V.mp4"]), &disk), s(&["L/T.mp4", "L/T.srt", "L/U.mp4"]));
    }

    #[test]
    fn found_again() {
        let disk = s(&["Road 100%/07 - T.mp4", "Other/U.mp4", "Third/U.mp4", "Third/W.mp4", "X.mp4"]);
        let exists = |p: &str| disk.iter().any(|x| x == p);
        let dirs = || s(&["Other", "Road 100%", "Third"]);
        let own = s(&["-o", "Road 100%%/07 - %(title).195B.%(ext)s"]);
        let list = s(&["-o", "%(playlist_title).120B/%(title)s.%(ext)s"]);
        assert_eq!(moved_to("07 - T.mp4", &own, &exists, &dirs).as_deref(), Some("Road 100%/07 - T.mp4"));
        assert_eq!(moved_to("W.mp4", &list, &exists, &dirs).as_deref(), Some("Third/W.mp4"));
        assert_eq!(moved_to("U.mp4", &list, &exists, &dirs), None);
        assert_eq!(moved_to("X.mp4", &list, &exists, &dirs), None);
        assert_eq!(moved_to("W.mp4", &s(&["-o", "%(title)s.%(ext)s"]), &exists, &dirs), None);
    }

    #[test]
    fn list_folder() {
        assert_eq!(folder_of(&s(&["-f", "b", "-o", "Road 100%%/07 - %(title).195B.%(ext)s"])).as_deref(), Some("Road 100%"));
        assert_eq!(folder_of(&s(&["-o", "%(title).165B.%(ext)s"])), None);
        assert_eq!(folder_of(&s(&["-o", "%(playlist_title).120B/%(title)s.%(ext)s"])), None);
        assert_eq!(folder_of(&s(&["-o", "chapter:A/x", "-o", "B/y"])).as_deref(), Some("B"));
    }

    #[test]
    fn subtitles() {
        // (The line as yt-dlp 2026.12.12 prints it.)
        assert_eq!(subs_missed("KTSUB|en, ar|[\"/d/list/Some %s\\uff5ctalk (1).en.vtt\"]"), s(&["ar"]));
        assert_eq!(subs_missed("KTSUB|en, en-US|[\"/d/T.en-US.vtt\"]"), s(&["en"]));
        assert_eq!(subs_missed("KTSUB||\"\""), Vec::<String>::new());
        assert_eq!(subs_missed("KTSUB|NA|NA"), Vec::<String>::new());
        assert_eq!(subs_missed("KTSUB|ar, live_chat|[]"), s(&["ar"]));
        assert_eq!(subs_absent("T", &s(&["ar", "en"]), &s(&["T.mp4", "T.en.vtt", "T.ar.txt"])), s(&["ar"]));
        let a = subs_args(&s(&["-f", "bv*+ba/b", "-S", "res", "--ignore-errors", "--write-subs", "--write-auto-subs", "--sub-langs", "en,ar", "--embed-subs", "--convert-subs", "srt", "--embed-metadata", "--sponsorblock-remove", "sponsor", "--no-playlist", "-o", "%(title)s.%(ext)s", "--add-header", "A:b"]), &s(&["ar"]), "List/100% T.mp4");
        assert_eq!(a, s(&["--skip-download", "--ignore-errors", "--write-subs", "--write-auto-subs", "--convert-subs", "srt", "--no-playlist", "--add-header", "A:b", "--sub-langs", "ar", "-o", "List/100%% T.%(ext)s"]));
    }

    #[test]
    fn small_rules() {
        assert_eq!(runnable(&s(&["-f", "b", "--throttled-rate", "100K", "-x"])), s(&["-f", "b", "-x"]));
        assert!(items_ok("1:100") && !items_ok("1:") && !items_ok("--exec") && !items_ok("1:100;x") && !items_ok("1"));
        assert!(beside("/d/T.en.vtt") && beside("/d/T.live_chat.json.part") && !beside("/d/T.f137.mp4"));
        assert_eq!(cut_bytes("あいう", 7), "あい");
        assert_eq!(cut_bytes("ab. cd", 4), "ab");
    }
}
