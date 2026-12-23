//! What happens next when a video download fails — one table for the phone (native/android/KtVideoNext.java, the same
//! rows and the same rules) and the computer (desktop-tauri vtjobs.rs): the connection lost → wait for it; the site asks
//! to slow down → that site's downloads stop starting for a while, then one alone is tried, then the rest; an address
//! that expired → the page read again, then a newer yt-dlp; a fault after the download → the video kept without its
//! extras; the disk full → everything paused; a check, a private video, another country → the person's turn, never tried
//! again by itself (a site's check is shown to the person, never answered for them).
//! Pure and std only. `videonext-cases.txt` holds yt-dlp's own lines with the kind each must be: this file's test, the
//! phone's (tests/native/video.sh) and the page's (tests/videonext.cjs) all read it.
use std::collections::HashMap;

/// The kinds, in the order they are looked for: the first row with one of its words in the message wins. The words are
/// written in small letters, «|» between them. (KtVideoNext.java holds the same rows: tests/videonext.cjs compares them.)
pub const TABLE: &[(&str, &str)] = &[
    ("person", "not a bot|not a robot|captcha|unusual traffic|automated queries|automated requests|anti-bot challenge|reached or login required"),
    ("person", "confirm your age|age-restrict|age restrict|inappropriate for some users|age verification|age-gate"),
    ("person", "private video|video is private|account is private|private account|private profile|protected tweet|protected post|protected account"),
    ("person", "members-only|members only|join this channel|this channel's members|premium members|paid subscription|requires a subscription"),
    ("person", "available in your country|available in your region|available from your location|geo-restrict|geo restrict|blocked in your|unavailable in your location"),
    ("disk", "no space left|enospc|errno 28|not enough space|not enough disk space|disk full|os error 112|winerror 112"),
    ("name", "name too long|errno 36|enametoolong|filename or extension is too long|winerror 206|path too long"),
    ("limited", "http error 429|too many requests|rate-limit|rate limit|try again later"),
    ("person", "sign in|log in to|login required|logged in|logged-in|use --cookies|requires authentication|requires login"),
    ("never", "drm protect|drm-protect|is drm|use drm|uses drm|drm protection"),
    ("engine", "kt-video:nostart|zipimport|no module named|can't open file|syntaxerror|importerror|cannot execute|exec format error|not a valid win32|os error 193|os error 225|os error 216"),
    ("after", "postprocessing:|preprocessing:|conversion failed|ffmpeg|ffprobe|merging of multiple|thumbnail embedding"),
    ("changed", "no such option|unable to extract|failed to extract|failed to parse|nsig extraction failed|player response|please report this issue|update yt-dlp|yt-dlp -u|signature solving failed|n challenge solving failed|unable to download api page"),
    ("expired", "http error 403|http error 410|url has expired|link has expired|url expired|needs to be reloaded"),
    ("changed", "requested format is not available|only images are available"),
    ("net", "network is unreachable|name resolution|getaddrinfo|no address associated|name or service not known|connection reset|connection refused|connection aborted|caused connection abort|remote end closed|no route to host|timed out|unexpected_eof|eof occurred"),
    ("busy", "http error 5|incomplete|did not get any data blocks|being used by another process|unable to rename file"),
    ("never", "unsupported url|no video formats found|is not a valid url|video unavailable|video is unavailable|has been removed|no longer available|does not exist|http error 404|account has been terminated|content isn't available|will begin in|premieres in"),
];
/// The kind of a failure, «other» when no row knows it.
pub fn kind(err: &str) -> &'static str {
    let e = err.to_lowercase().replace('\u{2019}', "'");
    TABLE.iter().find(|(_, words)| words.split('|').any(|w| e.contains(w))).map(|(k, _)| *k).unwrap_or("other")
}

/// What was tried already for one download (kept with it, forgotten when the person asks again).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tried {
    /// This run read the page saved a moment ago instead of asking the site.
    pub saved: bool,
    pub read: bool,
    pub update: bool,
    pub back: bool,
    pub slower: bool,
    pub plain: bool,
    pub short: bool,
    pub net: u32,
    pub limited: u32,
    /// A newer yt-dlp can be fetched (it is the app's own), and there is one that worked to go back to.
    pub can_update: bool,
    pub can_back: bool,
}
impl Tried {
    /// The words kept in a download's meta («read update net=2»), and back.
    pub fn parse(s: &str) -> Tried {
        let mut t = Tried { can_update: true, ..Tried::default() };
        for w in s.split_whitespace() {
            let num = |w: &str| w.split_once('=').and_then(|(_, n)| n.parse().ok()).unwrap_or(0);
            match w {
                "saved" => t.saved = true,
                "read" => t.read = true,
                "update" => t.update = true,
                "back" => t.back = true,
                "slower" => t.slower = true,
                "plain" => t.plain = true,
                "short" => t.short = true,
                _ if w.starts_with("net=") => t.net = num(w),
                _ if w.starts_with("limited=") => t.limited = num(w),
                _ => {}
            }
        }
        t
    }
    pub fn text(&self) -> String {
        let mut o: Vec<String> = [(self.read, "read"), (self.update, "update"), (self.back, "back"), (self.slower, "slower"), (self.plain, "plain"), (self.short, "short")].iter().filter(|(on, _)| *on).map(|(_, w)| w.to_string()).collect();
        for (n, w) in [(self.net, "net"), (self.limited, "limited")] {
            if n > 0 {
                o.push(format!("{}={}", w, n));
            }
        }
        o.join(" ")
    }
}
/// How often a lost connection is waited for, and how often a site may ask to slow down, before the download is told as failed.
pub const NET_TRIES: u32 = 6;
pub const LIMIT_TRIES: u32 = 5;

/// The next step for a failure of `kind`: "read" the page again, "update" yt-dlp, go "back" to the one that worked,
/// "slower", "plain" (nothing embedded: the video is kept), "short" (a shorter name), "wait" for the network, "pause" the
/// site, "disk" (pause everything) or "stop".
pub fn next(kind: &str, t: &Tried) -> &'static str {
    match kind {
        "person" | "never" => return "stop",
        "disk" => return "disk",
        "name" => return if t.short { "stop" } else { "short" },
        "limited" => return if t.limited >= LIMIT_TRIES { "stop" } else { "pause" },
        "net" => return if t.net >= NET_TRIES { "stop" } else { "wait" },
        "after" => return if t.plain { "stop" } else { "plain" },
        "engine" => {
            return if t.can_back && !t.back {
                "back"
            } else if t.can_update && !t.update {
                "update"
            } else {
                "stop"
            }
        }
        _ => {}
    }
    if t.saved || (kind == "expired" && !t.read) {
        return "read";
    }
    match kind {
        "expired" | "changed" if t.can_update && !t.update => "update",
        "changed" if t.can_back && !t.back => "back",
        "busy" if !t.slower => "slower",
        _ => "stop",
    }
}
/// How long to wait before a cut connection is tried again, by how often it was: 3 s … 5 min.
pub fn net_wait_ms(n: u32) -> u64 {
    [3_000, 10_000, 30_000, 60_000, 120_000, 300_000][(n as usize).min(5)]
}
/// What each step adds to yt-dlp's list, after the page's own (yt-dlp takes the last of two).
pub fn step_args(step: &str, err: &str) -> Vec<&'static str> {
    match step {
        "slower" => vec!["--retry-sleep", "exp=1:30", "--sleep-requests", "1"],
        "short" => vec!["--trim-filenames", "60"],
        "plain" => {
            let e = err.to_lowercase();
            let mut a = vec!["--no-embed-metadata", "--no-embed-thumbnail", "--no-embed-subs", "--no-embed-chapters", "--no-split-chapters", "--no-sponsorblock"];
            // (No ffmpeg at all: one file that needs no joining. Otherwise the streams that are here already, joined in the
            // container that takes any, a sound left as it came.)
            if e.contains("ffmpeg is not installed") || e.contains("ffmpeg not found") || e.contains("ffprobe and ffmpeg not found") {
                a.extend(["-f", "b/bv*+ba"]);
            } else if e.contains("conversion failed") || e.contains("merg") || e.contains("audio") {
                a.extend(["--merge-output-format", "mkv", "--audio-format", "best"]);
            }
            a
        }
        _ => Vec::new(),
    }
}

/// The site a link belongs to, for the pause: «youtube.com» for all of YouTube's names, else the last two labels (three
/// under «co.uk» and its like).
pub fn site_of(url: &str) -> String {
    let rest = url.split_once("://").map(|(_, r)| r).unwrap_or(url);
    let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = auth.rsplit('@').next().unwrap_or("").split(':').next().unwrap_or("").to_ascii_lowercase();
    let l: Vec<&str> = host.split('.').filter(|x| !x.is_empty()).collect();
    let n = l.len();
    if n < 2 || l.iter().all(|x| x.bytes().all(|b| b.is_ascii_digit())) {
        return host;
    }
    let two = l[n - 1].len() == 2 && ["co", "com", "net", "org", "ac", "gov", "edu", "ne", "or", "go"].contains(&l[n - 2]);
    let s = l[n.saturating_sub(if two { 3 } else { 2 })..].join(".");
    match s.as_str() {
        "youtu.be" | "youtube-nocookie.com" | "googlevideo.com" => "youtube.com".to_string(),
        "x.com" => "twitter.com".to_string(),
        _ => s,
    }
}

/* ---------- a site that asked to slow down ---------- */

#[derive(Clone, Debug, Default)]
struct Pause {
    since: u64,
    until: u64,
    level: u32,
    trial: Option<String>,
    cleared: u64,
}
/// The sites that asked to slow down: none of a paused site's downloads starts before its time; then one alone; once
/// that one gets through, the rest.
#[derive(Clone, Debug, Default)]
pub struct Gate {
    sites: HashMap<String, Pause>,
}
/// After this long without being asked again a site's count begins anew.
const FORGET_MS: u64 = 60 * 60_000;
impl Gate {
    /// The wait for the `level`-th time (from 1): 2, 5, 15, 30, 60 minutes; when the site itself speaks of an hour, 15,
    /// 30, 60.
    pub fn wait_ms(level: u32, hour: bool) -> u64 {
        let m: &[u64] = if hour { &[15, 30, 60] } else { &[2, 5, 15, 30, 60] };
        m[(level.max(1) as usize - 1).min(m.len() - 1)] * 60_000
    }
    /// `id`, started at `started`, was asked to slow down → when the site is tried again. One that was under way when
    /// the pause began does not lengthen it.
    pub fn limited(&mut self, site: &str, id: &str, started: u64, now: u64, err: &str) -> u64 {
        let p = self.sites.entry(site.to_string()).or_default();
        if now < p.until && started <= p.since {
            return p.until;
        }
        if p.cleared > 0 && now.saturating_sub(p.cleared) > FORGET_MS {
            p.level = 0;
        }
        if p.trial.as_deref() == Some(id) {
            p.trial = None;
        }
        p.level += 1;
        p.since = now;
        p.cleared = 0;
        p.until = now + Gate::wait_ms(p.level, err.to_lowercase().contains("hour"));
        p.until
    }
    /// Whether `ask` would let `id` start now (nothing is noted).
    pub fn open(&self, site: &str, id: &str, now: u64) -> bool {
        self.sites.get(site).map(|p| p.cleared > 0 || (now >= p.until && p.trial.as_deref().map(|t| t == id).unwrap_or(true))).unwrap_or(true)
    }
    /// Whether `id` may start now: None yes; Some(when) not before then (0: another is being tried first).
    pub fn ask(&mut self, site: &str, id: &str, now: u64) -> Option<u64> {
        let p = self.sites.get_mut(site)?;
        if p.cleared > 0 {
            return None;
        }
        if now < p.until {
            return Some(p.until);
        }
        match &p.trial {
            Some(t) if t != id => Some(0),
            _ => {
                p.trial = Some(id.to_string());
                None
            }
        }
    }
    /// `id` got something from the site → whether that opened it for the others.
    pub fn through(&mut self, site: &str, id: &str, now: u64) -> bool {
        match self.sites.get_mut(site) {
            Some(p) if p.cleared == 0 && p.trial.as_deref() == Some(id) => {
                p.trial = None;
                p.until = 0;
                p.cleared = now.max(1);
                true
            }
            _ => false,
        }
    }
    /// `id` ended without getting through (paused, removed, another fault): the next may be the one tried.
    pub fn ended(&mut self, id: &str) {
        for p in self.sites.values_mut() {
            if p.trial.as_deref() == Some(id) {
                p.trial = None;
            }
        }
    }
    /// The person asked for this site's download now: tried at once, alone.
    pub fn now(&mut self, site: &str) {
        if let Some(p) = self.sites.get_mut(site) {
            p.until = 0;
        }
    }
    /// The next moment a paused site may be tried, for the timer that wakes the queue.
    pub fn next_at(&self, now: u64) -> Option<u64> {
        self.sites.values().filter(|p| p.cleared == 0 && p.until > now).map(|p| p.until).min()
    }
}

/// Whether a page's list joins two streams.
pub fn joins(args: &[String]) -> bool {
    args.iter().position(|a| a == "-f").and_then(|i| args.get(i + 1)).map(|f| f.contains('+')).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// `kind | message` and `next | kind | what was tried | the step` lines (videonext-cases.txt).
    #[test]
    fn the_shared_cases() {
        let mut n = 0;
        for l in include_str!("videonext-cases.txt").lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')) {
            let p: Vec<&str> = l.split(" | ").map(|x| x.trim()).collect();
            n += 1;
            match p[0] {
                "next" => {
                    let has = |w: &str| p[2].split_whitespace().any(|x| x == w);
                    let t = Tried { can_update: !has("custom"), can_back: has("good"), ..Tried::parse(p[2]) };
                    assert_eq!(Tried::parse(&t.text()), Tried { saved: false, can_update: true, can_back: false, ..t.clone() }, "{}", l);
                    assert_eq!(next(p[1], &t), p[3], "{}", l);
                }
                "site" => assert_eq!(site_of(p[1]), p[2], "{}", l),
                k => assert_eq!(kind(p[1]), k, "{}", l),
            }
        }
        assert!(n > 60, "{} cases", n);
    }
    #[test]
    fn a_site_that_asked_to_slow_down() {
        let mut g = Gate::default();
        let min = 60_000;
        assert_eq!(g.ask("a", "1", 0), None);
        assert_eq!(g.limited("a", "1", 0, 1000, "HTTP Error 429"), 1000 + 2 * min);
        // (Two that ran together: the second does not lengthen it.)
        assert_eq!(g.limited("a", "2", 0, 5000, "HTTP Error 429"), 1000 + 2 * min);
        assert_eq!(g.ask("a", "3", 60_000), Some(1000 + 2 * min));
        assert_eq!(g.ask("b", "4", 60_000), None);
        assert_eq!(g.next_at(60_000), Some(1000 + 2 * min));
        // One alone, the others behind it.
        let t = 1000 + 2 * min;
        assert_eq!(g.ask("a", "1", t), None);
        assert_eq!(g.ask("a", "2", t), Some(0));
        assert!(g.open("a", "1", t) && !g.open("a", "2", t) && !g.open("a", "1", t - 1) && g.open("b", "2", t));
        // Asked again: longer.
        assert_eq!(g.limited("a", "1", t, t + 1, "429"), t + 1 + 5 * min);
        let t2 = t + 1 + 5 * min;
        assert_eq!(g.ask("a", "2", t2), None);
        g.ended("2");
        assert_eq!(g.ask("a", "3", t2), None);
        assert!(g.through("a", "3", t2 + 5));
        assert!(!g.through("a", "3", t2 + 6));
        assert_eq!(g.ask("a", "1", t2 + 6), None);
        assert_eq!(g.ask("a", "2", t2 + 6), None);
        // Soon after: it goes on counting; an hour later it begins anew.
        assert_eq!(g.limited("a", "1", t2 + 6, t2 + 7, "429"), t2 + 7 + 15 * min);
        g.now("a");
        assert_eq!(g.ask("a", "9", t2 + 8), None);
        assert!(g.through("a", "9", t2 + 9));
        let late = t2 + 9 + FORGET_MS + 1;
        assert_eq!(g.limited("a", "1", late - 1, late, "rate-limited for up to an hour"), late + 15 * min);
    }
    #[test]
    fn what_a_step_adds() {
        assert!(step_args("read", "").is_empty());
        assert!(!step_args("plain", "Postprocessing: Error opening output").contains(&"-f"));
        assert!(step_args("plain", "ffmpeg is not installed").contains(&"-f"));
        assert!(step_args("plain", "Postprocessing: Conversion failed!").contains(&"mkv"));
        assert!(joins(&["-f".into(), "137+140".into()]) && !joins(&["-f".into(), "22".into()]));
    }
}
