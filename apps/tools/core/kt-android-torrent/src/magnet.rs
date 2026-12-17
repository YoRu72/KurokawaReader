//! A magnet's trackers (std only): librqbit 8.1.1 announces only a magnet's own `tr=` trackers and the session's —
//! `AddTorrentOptions.trackers` is dropped for a magnet —, so where UDP and the DHT are blocked the app's HTTPS trackers
//! must be in the magnet itself or the torrent sits at no peers. The same rule as the PC's hybridlogic.rs
//! `embed_trackers` (Harbor's torrent_engine/trackers.rs embed_into_magnet, MIT).

use std::collections::HashSet;

/// `extra` added to `magnet` as `tr=` parameters: only what it does not name already, each once, blanks skipped;
/// anything but a magnet left as it is. Only ever adds.
pub fn embed_trackers(magnet: &str, extra: &[String]) -> String {
    if !magnet.starts_with("magnet:") {
        return magnet.to_string();
    }
    let query = magnet.split_once('?').map(|(_, q)| q).unwrap_or("");
    let mut seen: HashSet<String> = query.split('&').filter_map(|kv| kv.strip_prefix("tr=")).map(pct_decode).collect();
    let mut out = magnet.to_string();
    let mut sep = if out.contains('?') { '&' } else { '?' };
    for t in extra {
        let t = t.trim();
        if t.is_empty() || !seen.insert(t.to_string()) {
            continue;
        }
        out.push(sep);
        sep = '&';
        out.push_str("tr=");
        out.push_str(&pct_encode(t));
    }
    out
}

fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 3 <= b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(xs: &[&str]) -> Vec<String> {
        xs.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn trackers_written_into_a_magnet_once() {
        let m = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&tr=udp%3A%2F%2Fone.example%3A1%2Fannounce";
        let out = embed_trackers(m, &v(&["udp://one.example:1/announce", " ", "https://two.example/announce?k=v&x=1", "https://two.example/announce?k=v&x=1"]));
        assert_eq!(out, format!("{}&tr=https%3A%2F%2Ftwo.example%2Fannounce%3Fk%3Dv%26x%3D1", m));
        assert_eq!(embed_trackers("magnet:", &v(&["udp://a:1/x"])), "magnet:?tr=udp%3A%2F%2Fa%3A1%2Fx");
        assert_eq!(embed_trackers("https://x/y.torrent", &v(&["udp://a:1/x"])), "https://x/y.torrent");
        assert_eq!(embed_trackers("magnet:?xt=urn:btih:abc", &[]), "magnet:?xt=urn:btih:abc");
    }

    #[test]
    fn an_escape_at_the_very_end_is_read() {
        assert_eq!(pct_decode("a%41"), "aA");
        assert_eq!(pct_decode("a%4"), "a%4");
        assert_eq!(pct_decode("a+b"), "a b");
    }
}
