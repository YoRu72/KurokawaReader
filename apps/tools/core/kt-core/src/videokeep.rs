//! Which yt-dlp runs. Versions lie side by side; a small text file says which one is in use, which last did its work and
//! which are bad. The same rules on the phone (native/android/KtYtdlpKeep.java) and the computer (vtools.rs):
//! - the newest stable first; a nightly only when stable is already the newest (or bad) and a site has changed; stable
//!   again as soon as one newer than the nightly appears. «Stable» and «Nightly» as the setting says.
//! - a bad one is never taken again, however the update was asked for;
//! - one that does not start is bad at once; one not yet proven, failing the way a changed site fails, is set aside for
//!   the last that worked: that one does it → the new one is bad; it fails too → the site's fault, the new one is back.
//! Pure and std only. `videokeep-cases.txt` is read by this file's test and the phone's.

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Keep {
    /// The version in use («» none).
    pub current: String,
    /// The last with which a download ended well.
    pub good: String,
    /// Never taken again.
    pub bad: Vec<String>,
    /// Set aside while the last good one tries the download it failed.
    pub trial: String,
}
const KEEP_BAD: usize = 12;

/// Dated versions compared number by number (2026.03.17 < 2026.12.6 < 2026.12.6.012345).
pub fn older(a: &str, b: &str) -> bool {
    let n = |s: &str| s.split('.').map(|x| x.trim().parse::<u64>().unwrap_or(0)).collect::<Vec<u64>>();
    let (x, y) = (n(a), n(b));
    for i in 0..x.len().max(y.len()) {
        let (p, q) = (x.get(i).copied().unwrap_or(0), y.get(i).copied().unwrap_or(0));
        if p != q {
            return p < q;
        }
    }
    false
}
/// Whether a text is a version: numbers and dots, dated.
pub fn is_version(v: &str) -> bool {
    let p: Vec<&str> = v.split('.').collect();
    (3..=4).contains(&p.len()) && p.iter().all(|x| !x.is_empty() && x.len() <= 8 && x.bytes().all(|b| b.is_ascii_digit()))
}
/// A nightly's version has the time after the date.
pub fn is_nightly(v: &str) -> bool {
    v.split('.').count() == 4
}
/// The day a version was made, «2026-12-06»; None when it is not a dated one.
pub fn date_of(v: &str) -> Option<String> {
    let p: Vec<u32> = v.split('.').take(3).map(|x| x.parse().unwrap_or(0)).collect();
    if p.len() == 3 && p[0] >= 2020 && (1..=12).contains(&p[1]) && (1..=31).contains(&p[2]) {
        Some(format!("{:04}-{:02}-{:02}", p[0], p[1], p[2]))
    } else {
        None
    }
}

fn takes(bad: &[String], have: &str, v: &str) -> bool {
    !v.is_empty() && !bad.iter().any(|b| b == v) && (have.is_empty() || older(have, v))
}
/// Whether the nightly releases are looked at too: by the setting, or a site changed and stable has nothing newer.
pub fn asks_nightly(channel: &str, have: &str, stable: &str, changed: bool, bad: &[String]) -> bool {
    channel == "nightly" || (channel != "stable" && changed && !takes(bad, have, stable))
}
/// The version to fetch, or None. `changed`: a download failed the way it does when a site has changed.
pub fn choose<'a>(channel: &str, have: &str, stable: &'a str, nightly: &'a str, changed: bool, bad: &[String]) -> Option<&'a str> {
    match channel {
        "nightly" if takes(bad, have, nightly) => Some(nightly),
        // (Back from a nightly by the setting: the newest stable, though older.)
        "stable" if is_nightly(have) && takes(bad, "", stable) => Some(stable),
        _ if takes(bad, have, stable) => Some(stable),
        _ if asks_nightly(channel, have, stable, changed, bad) && takes(bad, have, nightly) => Some(nightly),
        _ => None,
    }
}

impl Keep {
    pub fn parse(t: &str) -> Keep {
        let mut k = Keep::default();
        for l in t.lines() {
            if let Some((a, b)) = l.split_once('=') {
                let b = b.trim();
                let v = if is_version(b) { b.to_string() } else { String::new() };
                match a.trim() {
                    "current" => k.current = v,
                    "good" => k.good = v,
                    "trial" => k.trial = v,
                    "bad" => k.bad = b.split(',').filter(|x| is_version(x)).map(|x| x.to_string()).collect(),
                    _ => {}
                }
            }
        }
        // (A trial the app's end cut short: decided by nothing — the new one is in use again.)
        if !k.trial.is_empty() {
            k.current = std::mem::take(&mut k.trial);
        }
        k
    }
    pub fn text(&self) -> String {
        format!("current={}\ngood={}\nbad={}\ntrial={}\n", self.current, self.good, self.bad.join(","), self.trial)
    }
    fn mark(&mut self, v: &str) {
        if !v.is_empty() && !self.bad.iter().any(|b| b == v) {
            self.bad.push(v.to_string());
            if self.bad.len() > KEEP_BAD {
                self.bad.remove(0);
            }
        }
    }
    /// A checked, started version is the one in use from now on.
    pub fn placed(&mut self, v: &str) {
        self.current = v.to_string();
        self.trial.clear();
    }
    /// A download ended well with `v`.
    pub fn works(&mut self, v: &str) {
        if v == self.current && self.trial.is_empty() {
            self.good = v.to_string();
        }
    }
    /// `v` does not start → what runs instead («»: none, it is fetched anew). One that worked before is not bad: its file is.
    pub fn broken(&mut self, v: &str) -> String {
        if v != self.good {
            self.mark(v);
        }
        if self.current == v || self.current.is_empty() {
            self.current = if self.good == v { String::new() } else { self.good.clone() };
        }
        self.current.clone()
    }
    /// Whether there is one that worked, other than the one in use.
    pub fn can_back(&self) -> bool {
        !self.good.is_empty() && self.good != self.current && self.trial.is_empty()
    }
    /// The one in use set aside for the last good one, for one download → the version that runs.
    pub fn suspect(&mut self) -> Option<String> {
        if !self.can_back() {
            return None;
        }
        self.trial = std::mem::replace(&mut self.current, self.good.clone());
        Some(self.current.clone())
    }
    /// How that download ended: well → the one set aside is bad; not → it is in use again.
    pub fn verdict(&mut self, ok: bool) {
        let t = std::mem::take(&mut self.trial);
        if t.is_empty() {
            return;
        }
        if ok {
            self.mark(&t);
        } else {
            self.current = t;
        }
    }
    /// The version «Go back» goes to, of those here.
    pub fn back_to(&self, here: &[String]) -> Option<String> {
        let mut c: Vec<&String> = here.iter().filter(|v| older(v, &self.current) && !self.bad.contains(v)).collect();
        c.sort_by(|a, b| if older(a, b) { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Less });
        c.first().map(|v| v.to_string())
    }
    /// «Go back» pressed: the one in use marked bad, so no update brings it again.
    pub fn go_back(&mut self, here: &[String]) -> Option<String> {
        let to = self.back_to(here)?;
        let was = std::mem::replace(&mut self.current, to.clone());
        self.mark(&was);
        self.trial.clear();
        if self.good == was {
            self.good = to.clone();
        }
        Some(to)
    }
    /// Those of `here` no longer needed: all but the one in use, the last good one, and the two newest others.
    pub fn sweep(&self, here: &[String]) -> Vec<String> {
        let mut o: Vec<&String> = here.iter().filter(|v| **v != self.current && **v != self.good && **v != self.trial).collect();
        o.sort_by(|a, b| if older(a, b) { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Less });
        let mut left = 2;
        o.into_iter()
            .filter(|v| {
                let keep = left > 0 && !self.bad.contains(v);
                if keep {
                    left -= 1;
                }
                !keep
            })
            .cloned()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn l(x: &str) -> Vec<String> {
        x.split(',').filter(|x| !x.is_empty() && *x != "-").map(|x| x.to_string()).collect()
    }
    fn none(x: &str) -> &str {
        if x == "-" { "" } else { x }
    }
    /// `choose | channel | have | stable | nightly | changed | bad | what is fetched` and `run | steps | current good trial bad`.
    #[test]
    fn the_shared_cases() {
        let mut n = 0;
        for c in include_str!("videokeep-cases.txt").lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')) {
            let p: Vec<&str> = c.split(" | ").map(|x| x.trim()).collect();
            n += 1;
            if p[0] == "choose" {
                let got = choose(p[1], none(p[2]), none(p[3]), none(p[4]), p[5] == "changed", &l(p[6]));
                assert_eq!(got.unwrap_or("-"), p[7], "{}", c);
                continue;
            }
            let mut k = Keep::default();
            for s in p[1].split_whitespace() {
                let (a, v) = s.split_once(':').unwrap_or((s, ""));
                match a {
                    "placed" => k.placed(v),
                    "works" => k.works(v),
                    "broken" => {
                        k.broken(v);
                    }
                    "suspect" => {
                        k.suspect();
                    }
                    "ok" => k.verdict(true),
                    "fails" => k.verdict(false),
                    "back" => {
                        k.go_back(&l(v));
                    }
                    "restart" => k = Keep::parse(&k.text()),
                    _ => panic!("{}", s),
                }
            }
            let d = |x: &str| if x.is_empty() { "-".to_string() } else { x.to_string() };
            assert_eq!(format!("{} {} {} {}", d(&k.current), d(&k.good), d(&k.trial), d(&k.bad.join(","))), p[2], "{}", c);
        }
        assert!(n > 25, "{} cases", n);
    }
    #[test]
    fn versions_their_days_and_what_is_swept() {
        assert!(older("2026.9.30", "2026.10.1") && !older("2026.12.12", "2026.12.12") && older("2026.12.12", "2026.12.12.1"));
        assert!(is_version("2026.12.12") && is_version("2026.12.12.232800") && !is_version("newer") && !is_version("../2026.1.1") && !is_version("1.2"));
        assert!(is_nightly("2026.12.12.232800") && !is_nightly("2026.12.12"));
        assert_eq!(date_of("2026.3.7").as_deref(), Some("2026-03-07"));
        assert_eq!(date_of("7.1"), None);
        let k = Keep { current: "2026.5.1".into(), good: "2026.1.1".into(), bad: vec!["2026.4.1".into()], ..Keep::default() };
        assert_eq!(k.sweep(&l("2026.1.1,2025.12.1,2026.2.1,2026.3.1,2026.4.1,2026.5.1")), l("2026.4.1,2025.12.1"));
        assert_eq!(k.back_to(&l("2026.1.1,2026.3.1,2026.4.1,2026.5.1,2026.6.1")).as_deref(), Some("2026.3.1"));
    }
}
