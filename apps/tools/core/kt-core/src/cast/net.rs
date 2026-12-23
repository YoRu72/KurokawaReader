//! The small pieces the rest of cast/ stands on: a plain HTTP request to a TV, an address taken apart, the few words
//! of XML a TV answers with, and the rule that everything here stays on the home network.

use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

/// A home network's address (or this device itself): the only kind this module talks to or answers.
pub fn is_home(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_private() || a.is_loopback() || a.is_link_local() || (a.octets()[0] == 100 && (a.octets()[1] & 0xc0) == 64),
        IpAddr::V6(a) => match a.to_ipv4_mapped() {
            Some(v4) => is_home(&IpAddr::V4(v4)),
            None => a.is_loopback() || (a.segments()[0] & 0xffc0) == 0xfe80 || (a.segments()[0] & 0xfe00) == 0xfc00,
        },
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Url {
    pub host: String,
    pub port: u16,
    /// Path and query, from the first «/».
    pub path: String,
}

impl Url {
    /// An http address (nothing else is spoken in the clear to a TV or to this device's own server).
    pub fn parse(u: &str) -> Option<Url> {
        let rest = u.trim().strip_prefix("http://").or_else(|| u.trim().strip_prefix("HTTP://"))?;
        let cut = rest.find(['/', '?', '#']).unwrap_or(rest.len());
        let (auth, tail) = rest.split_at(cut);
        let auth = auth.rsplit('@').next().unwrap_or("");
        let (host, port) = match auth.rsplit_once(':') {
            Some((h, p)) => (h, p.parse().ok()?),
            None => (auth, 80),
        };
        if host.is_empty() || host.contains(|c: char| c.is_whitespace() || c.is_control()) {
            return None;
        }
        let tail = tail.split('#').next().unwrap_or("");
        let path = if tail.starts_with('/') { tail.to_string() } else { format!("/{}", tail) };
        if path.contains(|c: char| c.is_whitespace() || c.is_control()) {
            return None;
        }
        Some(Url { host: host.to_string(), port, path })
    }

    pub fn join(&self, rel: &str) -> Option<Url> {
        let rel = rel.trim();
        if rel.is_empty() {
            return None;
        }
        if rel.to_ascii_lowercase().starts_with("http://") {
            return Url::parse(rel);
        }
        if rel.contains("://") {
            return None;
        }
        let path = if rel.starts_with('/') {
            rel.to_string()
        } else {
            let dir = self.path.split('?').next().unwrap_or("/");
            format!("{}{}", &dir[..=dir.rfind('/').unwrap_or(0)], rel)
        };
        Url::parse(&format!("http://{}:{}{}", self.host, self.port, path))
    }

    pub fn text(&self) -> String {
        format!("http://{}:{}{}", self.host, self.port, self.path)
    }

    /// Where to connect, only on the home network (a name that leads elsewhere is refused).
    pub fn home_addr(&self) -> Option<SocketAddr> {
        (self.host.as_str(), self.port).to_socket_addrs().ok()?.find(|a| is_home(&a.ip()))
    }
}

pub struct Reply {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn header(&self, k: &str) -> Option<&str> {
        header(&self.headers, k)
    }
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
}

pub fn header<'a>(h: &'a [(String, String)], k: &str) -> Option<&'a str> {
    h.iter().find(|(n, _)| n.eq_ignore_ascii_case(k)).map(|(_, v)| v.as_str())
}

/// `Name: value` lines (of an HTTP head or an SSDP datagram), the first line left out.
pub fn head_lines(text: &str) -> Vec<(String, String)> {
    text.split("\r\n").flat_map(|l| l.split('\n')).skip(1).filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim().to_string(), v.trim().to_string())).collect()
}

/// Everything up to the blank line, and what was read past it.
pub fn read_head(s: &mut dyn Read, max: usize) -> io::Result<(String, Vec<u8>)> {
    let mut buf = Vec::new();
    let mut b = [0u8; 2048];
    loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let rest = buf.split_off(i + 4);
            return Ok((String::from_utf8_lossy(&buf[..i]).into_owned(), rest));
        }
        if buf.len() > max {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "head too long"));
        }
        let n = s.read(&mut b)?;
        if n == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        buf.extend_from_slice(&b[..n]);
    }
}

const MAX_BODY: usize = 1 << 20;

/// One request to a device on the home network, answered whole (a description or a SOAP reply: small).
pub fn request(method: &str, url: &Url, headers: &[(&str, String)], body: &str, wait: Duration) -> io::Result<Reply> {
    let addr = url.home_addr().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "not on the home network"))?;
    let end = Instant::now() + wait;
    let mut s = TcpStream::connect_timeout(&addr, wait)?;
    s.set_nodelay(true).ok();
    let mut q = format!("{} {} HTTP/1.1\r\nHost: {}:{}\r\nConnection: close\r\nUser-Agent: UPnP/1.0 DLNADOC/1.50\r\n", method, url.path, url.host, url.port);
    for (k, v) in headers {
        q.push_str(&format!("{}: {}\r\n", k, v.replace(['\r', '\n'], " ")));
    }
    if !body.is_empty() || method == "POST" {
        q.push_str(&format!("Content-Length: {}\r\n", body.len()));
    }
    q.push_str("\r\n");
    q.push_str(body);
    s.set_write_timeout(Some(wait))?;
    s.set_read_timeout(Some(wait))?;
    s.write_all(q.as_bytes())?;
    let (head, mut got) = read_head(&mut s, 64 << 10)?;
    let status = head.split_whitespace().nth(1).and_then(|x| x.parse().ok()).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "no status"))?;
    let headers = head_lines(&head);
    let chunked = header(&headers, "transfer-encoding").is_some_and(|v| v.to_ascii_lowercase().contains("chunked"));
    let len: Option<usize> = header(&headers, "content-length").and_then(|v| v.parse().ok());
    let mut b = [0u8; 8192];
    loop {
        let whole = if chunked { unchunk(&got).is_some() } else { len.is_some_and(|n| got.len() >= n) };
        if whole || got.len() > MAX_BODY {
            break;
        }
        if Instant::now() > end {
            return Err(io::ErrorKind::TimedOut.into());
        }
        match s.read(&mut b) {
            Ok(0) => break,
            Ok(n) => got.extend_from_slice(&b[..n]),
            // (A TV that keeps the connection open after a whole answer without a length.)
            Err(_) if len.is_none() && !chunked && !got.is_empty() => break,
            Err(e) => return Err(e),
        }
    }
    let body = if chunked { unchunk(&got).unwrap_or(got) } else { got };
    Ok(Reply { status, headers, body })
}

/// A chunked body joined; None while its last chunk has not come.
fn unchunk(b: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut i = 0;
    loop {
        let nl = b[i..].windows(2).position(|w| w == b"\r\n")? + i;
        let n = usize::from_str_radix(std::str::from_utf8(&b[i..nl]).ok()?.split(';').next()?.trim(), 16).ok()?;
        if n == 0 {
            return Some(out);
        }
        let from = nl + 2;
        out.extend_from_slice(b.get(from..from.checked_add(n)?)?);
        i = from + n + 2;
        if i > b.len() {
            return None;
        }
    }
}

/// The address of this device on the network a TV is on: what the TV is told to fetch from.
pub fn toward(tv: Ipv4Addr) -> Option<Ipv4Addr> {
    let u = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    u.connect((tv, 9)).ok()?;
    match u.local_addr().ok()?.ip() {
        IpAddr::V4(a) if !a.is_unspecified() => Some(a),
        _ => None,
    }
}

// ---------- the little XML that UPnP needs ----------

pub fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&apos;"),
            c if (c as u32) < 32 && c != '\t' && c != '\n' && c != '\r' => {}
            c => o.push(c),
        }
    }
    o
}

pub fn unesc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    let mut r = s;
    while let Some(i) = r.find('&') {
        o.push_str(&r[..i]);
        r = &r[i..];
        let end = match r.find(';') {
            Some(e) if e <= 10 => e,
            _ => {
                o.push('&');
                r = &r[1..];
                continue;
            }
        };
        let c = match &r[1..end] {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            n if n.starts_with("#x") || n.starts_with("#X") => u32::from_str_radix(&n[2..], 16).ok().and_then(char::from_u32),
            n if n.starts_with('#') => n[1..].parse().ok().and_then(char::from_u32),
            _ => None,
        };
        match c {
            Some(c) => {
                o.push(c);
                r = &r[end + 1..];
            }
            None => {
                o.push('&');
                r = &r[1..];
            }
        }
    }
    o.push_str(r);
    o
}

/// The inside of each `<name>` (any prefix), in order; an element inside one of the same name is not looked for.
pub fn blocks<'a>(xml: &'a str, name: &str) -> Vec<&'a str> {
    let mut out = Vec::new();
    let mut at = 0;
    while let Some(i) = xml[at..].find('<').map(|x| x + at) {
        let rest = &xml[i + 1..];
        let end = match rest.find('>') {
            Some(e) => e,
            None => break,
        };
        let word = rest[..end].split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("");
        at = i + 1 + end + 1;
        if word.rsplit(':').next() != Some(name) || word.is_empty() || rest[..end].ends_with('/') {
            continue;
        }
        let close = format!("</{}>", word);
        if let Some(e) = xml[at..].find(&close) {
            out.push(&xml[at..at + e]);
            at += e + close.len();
        }
    }
    out
}

pub fn tag(xml: &str, name: &str) -> Option<String> {
    blocks(xml, name).first().map(|x| unesc(x.trim().trim_start_matches("<![CDATA[").trim_end_matches("]]>")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls() {
        let u = Url::parse("http://192.168.1.9:7676/smp_2_").unwrap();
        assert_eq!((u.host.as_str(), u.port, u.path.as_str()), ("192.168.1.9", 7676, "/smp_2_"));
        assert_eq!(u.join("/ctl/AV").unwrap().text(), "http://192.168.1.9:7676/ctl/AV");
        assert_eq!(u.join("AV?x=1").unwrap().text(), "http://192.168.1.9:7676/AV?x=1");
        assert_eq!(u.join("http://192.168.1.9:80/a").unwrap().port, 80);
        assert!(u.join("https://192.168.1.9/a").is_none());
        assert_eq!(Url::parse("http://10.0.0.2").unwrap().path, "/");
        assert!(Url::parse("ftp://x/").is_none());
        assert!(Url::parse("http://a b/").is_none());
        assert!(Url::parse("http://10.0.0.2/a\r\nX: y").is_none());
        assert!(Url::parse("http://8.8.8.8/x").unwrap().home_addr().is_none(), "nothing outside the home network");
    }

    #[test]
    fn home() {
        for (a, w) in [("192.168.0.2", true), ("10.1.1.1", true), ("172.20.0.1", true), ("127.0.0.1", true), ("169.254.3.4", true), ("8.8.8.8", false), ("172.32.0.1", false), ("::1", true), ("fe80::1", true), ("fd00::1", true), ("2001:db8::1", false), ("::ffff:8.8.8.8", false), ("::ffff:192.168.0.2", true)] {
            assert_eq!(is_home(&a.parse().unwrap()), w, "{}", a);
        }
    }

    #[test]
    fn xml() {
        let x = "<s:Envelope><s:Body><u:R xmlns:u=\"a\"><Track>1</Track><RelTime>0:00:05</RelTime><Empty/><t:Name>Tom &amp; &#x5E9;&#65;</t:Name></u:R></s:Body></s:Envelope>";
        assert_eq!(tag(x, "RelTime").as_deref(), Some("0:00:05"));
        assert_eq!(tag(x, "Name").as_deref(), Some("Tom & ש\u{41}"));
        assert_eq!(tag(x, "Empty"), None);
        assert_eq!(blocks("<a><b>1</b><b x=\"2\">2</b></a>", "b"), vec!["1", "2"]);
        assert_eq!(unesc(&esc("a<b>&\"'c")), "a<b>&\"'c");
        assert_eq!(unesc("a & b &nope; c"), "a & b &nope; c");
        assert_eq!(esc("a\u{1}b"), "ab");
    }

    #[test]
    fn chunks() {
        assert_eq!(unchunk(b"4\r\nabcd\r\n2;x\r\nef\r\n0\r\n\r\n").unwrap(), b"abcdef");
        assert!(unchunk(b"4\r\nabcd\r\n2\r\ne").is_none());
        assert!(unchunk(b"4\r\nab").is_none());
        assert!(unchunk(b"ffffffffffffffff\r\nab").is_none());
    }
}
