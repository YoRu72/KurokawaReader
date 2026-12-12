// (FONTNET-G) The font window's rules — the part with no window in it, so it runs in a plain `rustc --test`
// (tests/fontnetpcwin.cjs): which address the window may be sent to (only a host on that source's list, https — plain
// http on this computer's own loopback only, for the self-test), how many downloads one window keeps (8) and how big
// each may be (40 MB), what a saved file is by its first bytes (a TrueType / OpenType font, a collection, a zip — any
// other is deleted), and the flat name it is saved under. fontwindow.rs puts them to work in the window.
#![allow(dead_code)]

/// One file at most this big (the page's own cap).
pub const MAX_BYTES: u64 = 40 << 20;
/// At most this many downloads kept per window.
pub const MAX_FILES: usize = 8;
/// At most this many hosts on a window's list.
pub const MAX_HOSTS: usize = 16;

/// The scheme and the host (lower case, with its port when one is written) of an absolute http(s) address; None for
/// anything else, or an address that carries a user name.
pub fn scheme_host(url: &str) -> Option<(String, String)> {
    let u = url.trim();
    let (scheme, rest) = u.split_once("://")?;
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "https" && scheme != "http" {
        return None;
    }
    let end = rest.find(|c| c == '/' || c == '?' || c == '#').unwrap_or(rest.len());
    let auth = &rest[..end];
    if auth.is_empty() || auth.contains('@') || auth.contains('\\') || auth.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let host = auth.to_ascii_lowercase();
    let host = host.strip_suffix(":443").filter(|_| scheme == "https").map(|s| s.to_string()).unwrap_or(host);
    Some((scheme, host))
}

/// This computer's own address (a self-test's page), with or without its port.
pub fn is_loopback(host: &str) -> bool {
    let name = if host.starts_with('[') { host.split(']').next().map(|s| format!("{}]", s)).unwrap_or_default() } else { host.rsplit_once(':').map(|(h, p)| if p.chars().all(|c| c.is_ascii_digit()) { h.to_string() } else { host.to_string() }).unwrap_or_else(|| host.to_string()) };
    name == "127.0.0.1" || name == "localhost" || name == "[::1]"
}

/// The list as kept: trimmed, lower case, no empty or repeated entry, at most MAX_HOSTS.
pub fn clean_hosts(list: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for h in list {
        let h = h.trim().to_ascii_lowercase();
        if h.is_empty() || h.contains('/') || h.contains('@') || out.contains(&h) {
            continue;
        }
        out.push(h);
        if out.len() >= MAX_HOSTS {
            break;
        }
    }
    out
}

/// Whether the window may be sent to `url`: its host on the list, and https (http only on the loopback).
pub fn nav_allowed(url: &str, hosts: &[String]) -> bool {
    match scheme_host(url) {
        Some((scheme, host)) => hosts.iter().any(|h| *h == host) && (scheme == "https" || is_loopback(&host)),
        None => false,
    }
}

/// Whether one more download is taken, `taken` already taken in this window.
pub fn admit(taken: usize) -> bool {
    taken < MAX_FILES
}

/// What a file is by its first bytes: a font the app reads, or a zip; None for anything else (a web font included).
pub fn file_kind(b: &[u8]) -> Option<&'static str> {
    if b.len() < 4 {
        return None;
    }
    match &b[..4] {
        [0, 1, 0, 0] | b"true" => Some("ttf"),
        b"OTTO" => Some("otf"),
        b"ttcf" => Some("ttc"),
        [0x50, 0x4b, 3, 4] => Some("zip"),
        _ => None,
    }
}

/// A finished download kept (Ok: its kind) or deleted (Err: why).
pub fn keep_file(first: &[u8], size: u64) -> Result<&'static str, &'static str> {
    if size > MAX_BYTES {
        return Err("tooBig");
    }
    if size < 12 {
        return Err("notFont");
    }
    file_kind(first).ok_or("notFont")
}

/// A flat, safe file name: the last part of `name` (no folder), letters, digits and `. _ - ( )` kept, the rest `_`,
/// no leading dot, at most 100 characters; "download" when nothing is left.
pub fn safe_name(name: &str) -> String {
    let last = name.rsplit(|c| c == '/' || c == '\\').next().unwrap_or("");
    let last = last.split(|c| c == '?' || c == '#').next().unwrap_or("");
    let mut s: String = last.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '(' | ')') { c } else { '_' }).collect();
    while s.starts_with('.') {
        s.remove(0);
    }
    if s.chars().count() > 100 {
        s = s.chars().rev().take(100).collect::<Vec<_>>().into_iter().rev().collect();
    }
    if s.trim_matches(|c| c == '_' || c == '.').is_empty() {
        "download".to_string()
    } else {
        s
    }
}

/// The name a window's `n`th download (from 1) is saved under: numbered, so two of one name never meet.
pub fn saved_name(n: usize, name: &str) -> String {
    format!("{}-{}", n, safe_name(name))
}

/// A window's id as the page gives it: 1 to 40 letters, digits or `-`.
pub fn id_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hosts() -> Vec<String> {
        clean_hosts(&[" Fonts.Example.Invalid ".to_string(), "www.fonts.example.invalid".to_string(), "fonts.example.invalid".to_string(), "127.0.0.1:8123".to_string(), "".to_string()])
    }

    #[test]
    fn allow_list() {
        let h = hosts();
        assert_eq!(h, vec!["fonts.example.invalid", "www.fonts.example.invalid", "127.0.0.1:8123"]);
        assert!(nav_allowed("https://fonts.example.invalid/get/a.ttf", &h));
        assert!(nav_allowed("HTTPS://WWW.Fonts.Example.Invalid:443/x", &h));
        assert!(nav_allowed("http://127.0.0.1:8123/get/a.ttf", &h));
        assert!(!nav_allowed("http://fonts.example.invalid/get/a.ttf", &h), "plain http off the loopback");
        assert!(!nav_allowed("https://other.example.invalid/a.ttf", &h));
        assert!(!nav_allowed("https://fonts.example.invalid.other.invalid/a.ttf", &h));
        assert!(!nav_allowed("https://user@fonts.example.invalid/a.ttf", &h));
        assert!(!nav_allowed("https://fonts.example.invalid:8443/a.ttf", &h));
        assert!(!nav_allowed("http://127.0.0.1:9999/a.ttf", &h));
        assert!(!nav_allowed("javascript:alert(1)", &h));
        assert!(!nav_allowed("file:///c:/x.ttf", &h));
        assert!(!nav_allowed("data:text/html,x", &h));
        assert!(!nav_allowed("", &h));
        assert!(!nav_allowed("https://fonts.example.invalid/x", &[]));
        assert!(is_loopback("localhost:1") && is_loopback("[::1]:80") && !is_loopback("127.0.0.2"));
        assert_eq!(clean_hosts(&(0..40).map(|i| format!("h{}.invalid", i)).collect::<Vec<_>>()).len(), MAX_HOSTS);
    }

    #[test]
    fn caps_and_kinds() {
        assert!(admit(0) && admit(7) && !admit(8) && !admit(9));
        assert_eq!(file_kind(&[0, 1, 0, 0, 9]), Some("ttf"));
        assert_eq!(file_kind(b"OTTO...."), Some("otf"));
        assert_eq!(file_kind(b"ttcf...."), Some("ttc"));
        assert_eq!(file_kind(b"true...."), Some("ttf"));
        assert_eq!(file_kind(&[0x50, 0x4b, 3, 4, 0]), Some("zip"));
        assert_eq!(file_kind(b"wOFF...."), None);
        assert_eq!(file_kind(b"wOF2...."), None);
        assert_eq!(file_kind(b"<html><body>"), None);
        assert_eq!(file_kind(b"MZ\x90\0"), None);
        assert_eq!(file_kind(&[0, 1]), None);
        assert_eq!(keep_file(b"OTTO", 2048), Ok("otf"));
        assert_eq!(keep_file(b"OTTO", MAX_BYTES), Ok("otf"));
        assert_eq!(keep_file(b"OTTO", MAX_BYTES + 1), Err("tooBig"));
        assert_eq!(keep_file(b"OTTO", 4), Err("notFont"));
        assert_eq!(keep_file(b"<!do", 900), Err("notFont"));
    }

    #[test]
    fn names() {
        assert_eq!(safe_name("Kestrel Made Up.ttf"), "Kestrel_Made_Up.ttf");
        assert_eq!(safe_name("../../evil/..\\x.ttf"), "x.ttf");
        assert_eq!(safe_name("C:\\Windows\\Fonts\\a.otf"), "a.otf");
        assert_eq!(safe_name("...hidden.zip"), "hidden.zip");
        assert_eq!(safe_name("a.ttf?x=1#y"), "a.ttf");
        assert_eq!(safe_name(""), "download");
        assert_eq!(safe_name(".."), "download");
        assert_eq!(safe_name("خط.ttf"), "__.ttf");
        assert_eq!(safe_name(&format!("{}.ttf", "a".repeat(300))).len(), 100);
        assert!(safe_name(&format!("{}.ttf", "a".repeat(300))).ends_with(".ttf"));
        assert_eq!(saved_name(3, "x/y.zip"), "3-y.zip");
        assert!(id_ok("fw-1a2b") && !id_ok("") && !id_ok("../x") && !id_ok(&"a".repeat(41)));
    }
}
