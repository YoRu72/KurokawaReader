// The in-app browser's rules for what a page may do to its window: open another, leave for another site, start another
// app. Pure (std only; checked alone with `rustc --edition 2021 --test popguard.rs`), the same as the phone's
// KtWebRules.java: both are run on one table, tests/data/navguard.tsv (tests/browseguard.cjs).
//
// The same site is never stopped. Anything else a page starts is asked about — a small box with where it wants to go —
// unless a choice was kept for that place, or for the page it comes from; the user's own tap on a link they could see
// goes through; what no tap asked for is not opened at all, only counted.

/// Second-level names under a country's («co.uk», «com.sa»).
const SECOND: [&str; 15] = ["co", "com", "net", "org", "gov", "edu", "ac", "or", "ne", "go", "gob", "nom", "web", "ltd", "sch"];
/// Hosts whose every name is someone else's site.
const SHARED: [&str; 19] = [
    "github.io", "gitlab.io", "pages.dev", "workers.dev", "vercel.app", "netlify.app", "web.app", "firebaseapp.com", "blogspot.com", "herokuapp.com", "onrender.com",
    "wordpress.com", "tumblr.com", "itch.io", "neocities.org", "surge.sh", "r2.dev", "b-cdn.net", "cloudfront.net",
];
/// Hosts that serve ads, trackers or pop-under scripts (KtWebRules.java AD_HOSTS: the same names).
pub const AD_HOSTS: &str = "doubleclick.net googlesyndication.com googleadservices.com adservice.google.com google-analytics.com googletagmanager.com googletagservices.com adnxs.com adsrvr.org advertising.com criteo.com criteo.net taboola.com outbrain.com popads.net popcash.net propellerads.com propellerclick.com adsterra.com hilltopads.net hilltopads.com exoclick.com exosrv.com juicyads.com trafficjunky.net trafficjunky.com adcash.com clickadu.com onclickads.net onclicka.com pushwoosh.com mgid.com revcontent.com zedo.com yieldmanager.com bidvertiser.com adroll.com scorecardresearch.com quantserve.com moatads.com hotjar.com mouseflow.com mc.yandex.ru amazon-adsystem.com media.net adform.net rubiconproject.com pubmatic.com openx.net smartadserver.com casalemedia.com 33across.com bttrack.com realsrv.com tsyndicate.com a-ads.com coinzilla.com coinzilla.io cointraffic.io ad-maven.com admaven.com clkmon.com monetag.com richads.com galaksion.com evadav.com pushground.com datadoghq.com sentry.io bugsnag.com";
const FILES: [&str; 32] = [
    "zip", "7z", "rar", "tar", "gz", "xz", "apk", "xapk", "apkm", "exe", "msi", "dmg", "iso", "pdf", "epub", "cbz", "cbr", "mp4", "mkv", "webm", "avi", "mov", "m4v", "mp3", "m4a", "flac",
    "ogg", "opus", "wav", "ass", "srt", "vtt",
];

/// The host's site: its registrable name (www.a.example → a.example, a.b.co.uk → b.co.uk); numbers as they are.
pub fn site_of(host: &str) -> String {
    let h = host.trim().trim_end_matches('.').to_lowercase();
    if h.is_empty() || h.starts_with('[') || h.parse::<std::net::Ipv4Addr>().is_ok() {
        return h;
    }
    let p: Vec<&str> = h.split('.').collect();
    let n = p.len();
    let mut keep = 2;
    if n > 2 && p[n - 1].chars().count() == 2 && (SECOND.contains(&p[n - 2]) || p[n - 2] == "id") {
        keep = 3;
    }
    if SHARED.iter().any(|s| h.len() > s.len() && h.ends_with(s) && h.as_bytes()[h.len() - s.len() - 1] == b'.') {
        keep = 3;
    }
    if n <= keep {
        h
    } else {
        p[n - keep..].join(".")
    }
}

/// The host of an http(s) address, "" for any other.
pub fn host_of(url: &str) -> String {
    let rest = match url.split_once("://") {
        Some((s, r)) if s.eq_ignore_ascii_case("http") || s.eq_ignore_ascii_case("https") => r,
        _ => return String::new(),
    };
    let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
    let auth = auth.rsplit('@').next().unwrap_or("");
    let host = if auth.starts_with('[') { auth.split_inclusive(']').next().unwrap_or("") } else { auth.split(':').next().unwrap_or("") };
    host.to_lowercase()
}

pub fn site_of_url(url: &str) -> String {
    site_of(&host_of(url))
}

pub fn ad_host(host: &str) -> bool {
    let mut h = host;
    loop {
        if AD_HOSTS.split(' ').any(|x| x == h) {
            return true;
        }
        match h.split_once('.') {
            Some((_, r)) => h = r,
            None => return false,
        }
    }
}

fn is_file(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("");
    let last = path.rsplit('/').next().unwrap_or("");
    match last.rsplit_once('.') {
        Some((_, e)) => {
            let e = e.to_ascii_lowercase();
            e == "torrent" || FILES.contains(&e.as_str())
        }
        None => false,
    }
}

fn is_search(site: &str) -> bool {
    site == "duckduckgo.com" || site == "bing.com" || site.starts_with("google.")
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    /// A new window (window.open, target=_blank).
    Open,
    /// This window sent elsewhere (a script, a form, a link).
    Leave,
    /// A server's redirect on the way.
    Hop,
    /// Another program's link (mailto:, steam:, intent:).
    App,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Verdict {
    Go,
    /// In a new tab.
    Tab,
    Ask,
    /// Not opened, only counted.
    Drop,
}

#[derive(Clone, Copy, Default, Debug)]
pub struct Facts<'a> {
    /// The user tapped a moment ago.
    pub tapped: bool,
    /// … on a link they could see, and this is its own address.
    pub link: bool,
    /// The site was open in this tab before (a sign-in's way back).
    pub visited: bool,
    /// The box for this place was closed on this page already.
    pub refused: bool,
    /// The choices kept: "allow", "block", or anything else for none.
    pub rule_to: &'a str,
    pub rule_from: &'a str,
    /// The ad and tracker list is on.
    pub list: bool,
}

pub fn decide(kind: Kind, from: &str, to: &str, f: Facts) -> Verdict {
    let (a, b) = (site_of_url(from), site_of_url(to));
    let (open, app) = (kind == Kind::Open, kind == Kind::App);
    let through = if open { Verdict::Tab } else { Verdict::Go };
    if !app && !b.is_empty() && a == b {
        return if open && !f.tapped && f.rule_from != "allow" { Verdict::Drop } else { through };
    }
    if a.is_empty() && !open && !app {
        return Verdict::Go;
    }
    if !b.is_empty() {
        if f.rule_to == "block" {
            return Verdict::Drop;
        }
        if f.rule_to == "allow" {
            return through;
        }
        if f.list && ad_host(&host_of(to)) {
            return Verdict::Drop;
        }
    }
    if f.link && kind == Kind::Leave {
        return Verdict::Go;
    }
    if f.rule_from == "block" {
        return Verdict::Drop;
    }
    if f.rule_from == "allow" && !app {
        return through;
    }
    if kind == Kind::Hop && (is_search(&a) || is_file(to)) {
        return Verdict::Go;
    }
    if f.visited && !open && !app {
        return Verdict::Go;
    }
    if !f.tapped && (open || app || f.refused) {
        return Verdict::Drop;
    }
    Verdict::Ask
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The one table (its path from the test's caller, or beside the app's other test data).
    #[test]
    fn table() {
        let text = include_str!("../../../tests/data/navguard.tsv");
        let mut n = 0;
        for l in text.lines().filter(|l| !l.starts_with('#') && !l.is_empty()) {
            let c: Vec<&str> = l.split('\t').collect();
            if c[0] == "site" {
                assert_eq!(site_of(c[1]), c[2], "{}", l);
            } else {
                let kind = match c[1] {
                    "open" => Kind::Open,
                    "leave" => Kind::Leave,
                    "hop" => Kind::Hop,
                    _ => Kind::App,
                };
                let on = |i: usize| c[i] == "1";
                let v = decide(kind, c[2], c[3], Facts { tapped: on(4), link: on(5), visited: on(6), refused: on(7), rule_to: c[8], rule_from: c[9], list: on(10) });
                assert_eq!(format!("{:?}", v).to_lowercase(), c[11], "{}", l);
            }
            n += 1;
        }
        assert!(n > 40);
    }

    #[test]
    fn hosts() {
        assert_eq!(host_of("https://u:p@Example.com:8443/x"), "example.com");
        assert_eq!(host_of("http://[::1]:80/"), "[::1]");
        assert_eq!(host_of("mailto:a@b.example"), "");
        assert!(ad_host("stats.g.doubleclick.net") && !ad_host("notdoubleclick.net"));
    }
}
