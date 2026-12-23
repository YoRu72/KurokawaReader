//! A live download stopped by hand, or cut off: what it left in the folder — one file as ffmpeg wrote it, or picture and
//! sound apart — and the ffmpeg run that makes a playable video of it. KtVideoLive.java is the phone's; both read
//! videolive-cases.txt. (yt-dlp cannot take a live stream up again: started anew it writes over what it had.)
use crate::videofiles::{split_rel, stem};

#[derive(Debug, PartialEq, Clone, Default)]
pub struct Kept {
    /// In the folder of the download's file, the picture first.
    pub inputs: Vec<String>,
    pub stem: String,
    pub leftovers: Vec<String>,
}

/// «Title.f299.mp4» → «Title.mp4»; None: a file of its own.
fn whole_name(name: &str) -> Option<String> {
    let (head, ext) = name.rsplit_once('.')?;
    let (base, f) = head.rsplit_once('.')?;
    let ok = f.strip_prefix('f').map(|x| x.starts_with(|c: char| c.is_ascii_digit()) && x.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).unwrap_or(false);
    (ok && !base.is_empty()).then(|| format!("{base}.{ext}"))
}
const KINDS: &[&str] = &["mp4", "mkv", "webm", "m4a", "mka", "ts", "flv", "mov", "aac", "opus", "mp3"];

/// `own`: the download's file as last named (with its folder), `there`: the names in that folder and their sizes. None
/// when nothing arrived. (yt-dlp names each stream «Title.f299.mp4» and what is not finished «….part».)
pub fn kept(own: &str, there: &[(String, u64)]) -> Option<Kept> {
    let own = split_rel(own).1;
    let whole = whole_name(own).unwrap_or_else(|| own.to_string());
    let name = stem(&whole);
    if name.is_empty() {
        return None;
    }
    // (A finished stream counts; a finished whole file does not: that is another's, or an earlier one.)
    let mine = |n: &str| -> bool {
        let (base, open) = n.strip_suffix(".part").map(|b| (b, true)).unwrap_or((n, false));
        let w = whole_name(base);
        let full = w.as_deref().unwrap_or(base);
        (open || w.is_some()) && stem(full) == name && full.rsplit_once('.').map(|(_, e)| KINDS.contains(&e.to_ascii_lowercase().as_str())).unwrap_or(false)
    };
    let mut found: Vec<&(String, u64)> = there.iter().filter(|(n, size)| *size > 0 && mine(n)).collect();
    if found.is_empty() {
        return None;
    }
    found.sort_by(|a, b| b.1.cmp(&a.1));
    let taken = |s: &str| KINDS.iter().any(|k| there.iter().any(|(n, _)| n.eq_ignore_ascii_case(&format!("{s}.{k}"))));
    let mut free = name.to_string();
    let mut n = 2;
    while taken(&free) {
        free = format!("{name} ({n})");
        n += 1;
    }
    let left = |n: &str| n.split_once(".part-Frag").map(|x| x.0).or_else(|| n.strip_suffix(".ytdl")).map(|b| mine(&format!("{b}.part"))).unwrap_or(false);
    Some(Kept { inputs: found.into_iter().map(|x| x.0.clone()).collect(), stem: free, leftovers: there.iter().map(|x| x.0.clone()).filter(|n| left(n)).collect() })
}

/// The kinds of file to try, the first that ffmpeg can make: nothing is encoded anew.
pub fn kinds(audio: bool) -> [&'static str; 2] {
    if audio {
        ["m4a", "mka"]
    } else {
        ["mp4", "mkv"]
    }
}
/// ffmpeg's arguments: the streams copied as they are, a cut end taken as an end.
pub fn join_args(inputs: &[String], audio: bool, kind: &str, out: &str) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"].iter().map(|x| x.to_string()).collect();
    for i in inputs {
        a.extend(["-fflags", "+genpts+discardcorrupt", "-i"].iter().map(|x| x.to_string()));
        a.push(i.clone());
    }
    for n in 0..inputs.len() {
        if !audio {
            a.extend(["-map".to_string(), format!("{n}:v?")]);
        }
        a.extend(["-map".to_string(), format!("{n}:a?")]);
    }
    a.extend(["-c", "copy"].iter().map(|x| x.to_string()));
    if kind == "mp4" || kind == "m4a" {
        a.extend(["-movflags", "+faststart"].iter().map(|x| x.to_string()));
    }
    a.push(out.to_string());
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shared_cases() {
        let list = |s: &str| s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect::<Vec<_>>();
        let mut n = 0;
        for l in include_str!("videolive-cases.txt").lines().filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let c: Vec<&str> = l.split('|').map(|x| x.trim()).collect();
            let there: Vec<(String, u64)> = list(c[2]).iter().map(|x| x.rsplit_once(':').map(|(a, b)| (a.to_string(), b.parse().unwrap())).unwrap()).collect();
            let want = (!c[3].is_empty()).then(|| Kept { inputs: list(c[3]), stem: c[4].to_string(), leftovers: list(c[5]) });
            assert_eq!(kept(c[1], &there), want, "{}", c[0]);
            n += 1;
        }
        assert!(n >= 11);
    }
    #[test]
    fn nothing_is_encoded() {
        let a = join_args(&["v.part".into(), "a.part".into()], false, "mp4", "o.mp4").join(" ");
        assert_eq!(a, "-hide_banner -loglevel error -nostdin -y -fflags +genpts+discardcorrupt -i v.part -fflags +genpts+discardcorrupt -i a.part -map 0:v? -map 0:a? -map 1:v? -map 1:a? -c copy -movflags +faststart o.mp4");
        assert!(!join_args(&["a".into()], true, "mka", "o.mka").contains(&"0:v?".to_string()));
    }
}
