//! Automatic captions made readable: a site's rolling captions say every line two or three times once they are an .srt
//! (each cue holds the last line and the new one). The lines said already are left out, a cue with nothing new makes the
//! one before it longer. A file whose lines do not roll is left alone. The phone's copy is KtVideoFiles.java `unroll`; both
//! run captions-cases.txt.
use crate::videotools::{srt_cues, srt_ms};

/// (start, end, lines), in milliseconds.
pub type Cue = (i64, i64, Vec<String>);

fn overlap(a: &[String], b: &[String]) -> usize {
    (1..=a.len().min(b.len())).rev().find(|k| a[a.len() - k..] == b[..*k]).unwrap_or(0)
}
/// None: they do not roll.
pub fn unroll(cues: &[Cue]) -> Option<Vec<Cue>> {
    let cs: Vec<Cue> = cues.iter().map(|(s, e, l)| (*s, *e, l.iter().map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect())).filter(|c: &Cue| !c.2.is_empty()).collect();
    // (Said again at once, not a word that comes twice in a talk.)
    let rolls = |i: usize| i > 0 && cs[i].0 - cs[i - 1].1 <= 150 && overlap(&cs[i - 1].2, &cs[i].2) > 0;
    let n = (1..cs.len()).filter(|i| rolls(*i)).count();
    if n < 3 || n * 5 < (cs.len() - 1) * 2 {
        return None;
    }
    let mut out: Vec<Cue> = Vec::new();
    for i in 0..cs.len() {
        let k = if rolls(i) { overlap(&cs[i - 1].2, &cs[i].2) } else { 0 };
        let rest = cs[i].2[k..].to_vec();
        if rest.is_empty() {
            if let Some(l) = out.last_mut() {
                l.1 = l.1.max(cs[i].1);
            }
        } else {
            out.push((cs[i].0, cs[i].1, rest));
        }
    }
    Some(out)
}
fn time(ms: i64) -> String {
    format!("{:02}:{:02}:{:02},{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
}
/// An .srt's text without the lines said twice (None: nothing to do).
pub fn clean_srt(text: &str) -> Option<String> {
    let cues: Vec<Cue> = srt_cues(text).into_iter().map(|(s, e, t)| (srt_ms(&s) as i64, srt_ms(&e) as i64, t.split('\n').map(|x| x.to_string()).collect())).collect();
    let out = unroll(&cues)?;
    Some(out.iter().enumerate().map(|(i, (s, e, l))| format!("{}\n{} --> {}\n{}\n\n", i + 1, time(*s), time(*e), l.join("\n"))).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(s: &str) -> Vec<Cue> {
        s.split(" ; ")
            .map(|c| {
                let (t, l) = c.trim().split_once(':').unwrap();
                let (a, b) = t.split_once('-').unwrap();
                (a.parse().unwrap(), b.parse().unwrap(), l.split(" / ").map(|x| x.replace('_', " ")).collect())
            })
            .collect()
    }
    #[test]
    fn shared_cases() {
        let mut n = 0;
        for l in include_str!("captions-cases.txt").lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')) {
            let (a, b) = l.split_once(" | ").unwrap();
            assert_eq!(unroll(&read(a)), if b.trim() == "=" { None } else { Some(read(b)) }, "{}", a);
            n += 1;
        }
        assert!(n >= 5);
    }
    #[test]
    fn a_file() {
        let t = "1\n00:00:00,000 --> 00:00:01,000\none\n\n2\n00:00:01,000 --> 00:00:02,000\none\ntwo\n\n3\n00:00:02,000 --> 00:00:03,000\ntwo\nthree\n\n4\n00:00:03,000 --> 00:00:04,500\nthree\nfour\n";
        assert_eq!(clean_srt(t).unwrap(), "1\n00:00:00,000 --> 00:00:01,000\none\n\n2\n00:00:01,000 --> 00:00:02,000\ntwo\n\n3\n00:00:02,000 --> 00:00:03,000\nthree\n\n4\n00:00:03,000 --> 00:00:04,500\nfour\n\n");
        assert_eq!(clean_srt("not one"), None);
    }
}
