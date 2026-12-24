//! Looking for screens: DLNA televisions by SSDP (M-SEARCH, then each answer's description), Chromecasts by one-shot
//! mDNS questions (RFC 6762 §6.7: asked from an ordinary port, answered straight back to it).
//!
//! What to ask for, the bursts and the televisions' habits (an answer's id, Samsung's description addresses) follow
//! Harbor's cast module — MIT License, Copyright (c) 2026 Harbor; see NOTICE.md.

use super::net::{self, Url};
use super::{Device, Kind};
use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::mpsc::{channel, Sender};
use std::time::{Duration, Instant};

const SSDP: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::new(239, 255, 255, 250), 1900);
const MDNS: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::new(224, 0, 0, 251), 5353);
const ASK: [&str; 5] = [
    "urn:schemas-upnp-org:device:MediaRenderer:1",
    "urn:schemas-upnp-org:service:AVTransport:1",
    "urn:schemas-upnp-org:device:MediaRenderer:2",
    "urn:schemas-upnp-org:device:MediaRenderer:3",
    "ssdp:all",
];
const CAST_NAME: &str = "_googlecast._tcp.local";

/// Extra places to ask besides the whole network (the tests' fake TV; an address typed in).
#[derive(Default, Clone)]
pub struct Extra {
    pub ssdp: Vec<SocketAddrV4>,
    pub mdns: Vec<SocketAddrV4>,
}

/// This device's own addresses on home networks, one socket each: a computer with a VPN or a virtual switch would
/// otherwise ask only the one Windows likes best.
fn locals(given: &[Ipv4Addr]) -> Vec<Ipv4Addr> {
    let mut v: Vec<Ipv4Addr> = given.to_vec();
    for to in [Ipv4Addr::new(192, 168, 0, 1), Ipv4Addr::new(192, 168, 1, 1), Ipv4Addr::new(10, 0, 0, 1), Ipv4Addr::new(172, 16, 0, 1), Ipv4Addr::new(192, 0, 2, 1)] {
        v.extend(net::toward(to));
    }
    let mut seen = HashSet::new();
    v.retain(|a| net::is_home(&(*a).into()) && !a.is_loopback() && seen.insert(*a));
    v.truncate(8);
    v
}

fn sockets(given: &[Ipv4Addr]) -> Vec<UdpSocket> {
    let mut v: Vec<UdpSocket> = locals(given).into_iter().filter_map(|a| super::udp(a).ok()).collect();
    if v.is_empty() {
        v.extend(super::udp(Ipv4Addr::UNSPECIFIED).ok());
    }
    v
}

/// Asks for `wait`, calling `on` for every screen as it is found (from this thread).
pub fn search(wait: Duration, given: &[Ipv4Addr], extra: &Extra, on: &mut dyn FnMut(Device)) {
    let end = Instant::now() + wait;
    let (tx, rx) = channel::<Device>();
    let mut threads = Vec::new();
    let mut socks: Vec<(UdpSocket, bool)> = sockets(given).into_iter().map(|s| (s, false)).collect();
    if !extra.ssdp.is_empty() || !extra.mdns.is_empty() {
        socks.extend(super::udp(Ipv4Addr::UNSPECIFIED).ok().map(|s| (s, true)));
    }
    for (s, only_extra) in socks {
        let tx = tx.clone();
        let ssdp = if only_extra { extra.ssdp.clone() } else { vec![SSDP] };
        let mdns = if only_extra { extra.mdns.clone() } else { vec![MDNS] };
        threads.push(std::thread::spawn(move || one(s, &ssdp, &mdns, end, &tx)));
    }
    drop(tx);
    // (Until every asker and every description being read has ended.)
    while let Ok(d) = rx.recv() {
        on(d);
    }
    for t in threads {
        let _ = t.join();
    }
}

fn one(s: UdpSocket, ssdp: &[SocketAddrV4], mdns: &[SocketAddrV4], end: Instant, tx: &Sender<Device>) {
    s.set_read_timeout(Some(Duration::from_millis(120))).ok();
    let start = Instant::now();
    let mut burst = 0u32;
    let mut read = HashSet::<String>::new();
    let mut cc = Records::default();
    let mut buf = vec![0u8; 9000];
    while Instant::now() < end {
        if burst < 5 && start.elapsed() >= Duration::from_millis(380 * burst as u64 * if burst > 2 { 2 } else { 1 }) {
            burst += 1;
            for a in ssdp {
                for st in ASK {
                    let q = format!("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {}\r\nUSER-AGENT: UPnP/1.1\r\n\r\n", st);
                    let _ = s.send_to(q.as_bytes(), a);
                }
            }
            for a in mdns {
                let _ = s.send_to(&question(CAST_NAME), a);
            }
        }
        let (n, from) = match s.recv_from(&mut buf) {
            Ok(x) => x,
            // (A timeout; on Windows also «port unreachable» from an earlier send.)
            Err(_) => {
                std::thread::sleep(Duration::from_millis(5));
                continue;
            }
        };
        if !net::is_home(&from.ip()) {
            continue;
        }
        let SocketAddr::V4(from) = from else { continue };
        if buf[..n].starts_with(b"HTTP/1.1") || buf[..n].starts_with(b"NOTIFY") {
            let text = String::from_utf8_lossy(&buf[..n]).into_owned();
            let h = net::head_lines(&text);
            let id = uuid_of(net::header(&h, "usn").unwrap_or(""));
            let Some(loc) = net::header(&h, "location").and_then(Url::parse) else { continue };
            // (The description is asked of the address that answered: a location naming another machine is not followed.)
            if loc.home_addr().map(|a| a.ip()) != Some((*from.ip()).into()) || !read.insert(loc.text()) || read.len() > 64 {
                continue;
            }
            let tx = tx.clone();
            std::thread::spawn(move || {
                if let Some(d) = describe(&loc, &id) {
                    let _ = tx.send(d);
                }
            });
        } else if cc.add(&buf[..n]) {
            for d in cc.devices(*from.ip()) {
                if read.insert(format!("cc:{}:{}:{}", d.id, d.host, d.port)) {
                    let _ = tx.send(d);
                }
            }
        }
    }
}

/// «uuid:X::urn:…» → X.
fn uuid_of(usn: &str) -> String {
    let s = usn.trim();
    let s = if s.get(..5).is_some_and(|p| p.eq_ignore_ascii_case("uuid:")) { &s[5..] } else { s };
    s.split("::").next().unwrap_or("").to_string()
}

/// The description at `loc` read, and the television in it — None for what plays nothing (a router, a printer).
pub fn describe(loc: &Url, id: &str) -> Option<Device> {
    let r = net::request("GET", loc, &[], "", Duration::from_millis(3500)).ok()?;
    if r.status != 200 {
        return None;
    }
    device_of(&r.text(), loc, id)
}

pub fn device_of(xml: &str, loc: &Url, id: &str) -> Option<Device> {
    let base = net::tag(xml, "URLBase").and_then(|b| Url::parse(&b)).filter(|b| b.host == loc.host).unwrap_or_else(|| loc.clone());
    let service = |want: &str| {
        net::blocks(xml, "service").into_iter().find_map(|s| {
            let ty = net::tag(s, "serviceType")?;
            if !ty.contains(&format!(":service:{}:", want)) {
                return None;
            }
            let u = base.join(&net::tag(s, "controlURL")?)?;
            // (Commands go to the machine that was found, no other.)
            (u.host == loc.host).then(|| (u.text(), ty))
        })
    };
    let (av, av_type) = service("AVTransport")?;
    let (rc, rc_type) = service("RenderingControl").unwrap_or_default();
    let one = |k: &str| net::tag(xml, k).map(|s| clean(&s)).unwrap_or_default();
    let name = Some(one("friendlyName")).filter(|s| !s.is_empty()).or_else(|| Some(one("modelName")).filter(|s| !s.is_empty())).unwrap_or_else(|| loc.host.clone());
    let udn = uuid_of(&net::tag(xml, "UDN").unwrap_or_default());
    let id = [udn.as_str(), id].into_iter().find(|s| !s.is_empty()).map(|s| s.to_string()).unwrap_or_else(|| loc.text());
    Some(Device { id: format!("dlna:{}", id), kind: Kind::Dlna, name, model: one("modelName"), maker: one("manufacturer"), host: loc.host.clone(), port: loc.port, av, av_type, rc, rc_type })
}

fn clean(s: &str) -> String {
    s.chars().filter(|c| !c.is_control()).take(120).collect::<String>().trim().to_string()
}

// ---------- mDNS ----------

fn question(name: &str) -> Vec<u8> {
    let mut q = vec![0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    for l in name.split('.') {
        q.push(l.len() as u8);
        q.extend_from_slice(l.as_bytes());
    }
    // (PTR; class IN with the «answer me alone» bit.)
    q.extend_from_slice(&[0, 0, 12, 0x80, 1]);
    q
}

#[derive(Default)]
struct Records {
    ptr: Vec<String>,
    srv: HashMap<String, (u16, String)>,
    txt: HashMap<String, HashMap<String, String>>,
    a: HashMap<String, Ipv4Addr>,
}

fn u16_at(b: &[u8], i: usize) -> Option<usize> {
    Some(((*b.get(i)? as usize) << 8) | *b.get(i + 1)? as usize)
}

/// A name (with its compression pointers), lower case kept as sent; and where the next field starts.
fn name_at(b: &[u8], mut i: usize) -> Option<(String, usize)> {
    let mut out = String::new();
    let mut after = None;
    for _ in 0..64 {
        let n = *b.get(i)? as usize;
        if n == 0 {
            return Some((out, after.unwrap_or(i + 1)));
        }
        if n & 0xc0 == 0xc0 {
            after.get_or_insert(i + 2);
            i = u16_at(b, i)? & 0x3fff;
            continue;
        }
        if n & 0xc0 != 0 {
            return None;
        }
        if !out.is_empty() {
            out.push('.');
        }
        out.push_str(&String::from_utf8_lossy(b.get(i + 1..i + 1 + n)?));
        i += 1 + n;
    }
    None
}

impl Records {
    /// Reads one answer; true when it told something.
    fn add(&mut self, b: &[u8]) -> bool {
        self.read(b).is_some()
    }

    fn read(&mut self, b: &[u8]) -> Option<()> {
        if b.len() < 12 || b[2] & 0x80 == 0 {
            return None;
        }
        let (qd, rest) = (u16_at(b, 4)?, u16_at(b, 6)? + u16_at(b, 8)? + u16_at(b, 10)?);
        let mut i = 12;
        for _ in 0..qd.min(32) {
            i = name_at(b, i)?.1 + 4;
        }
        for _ in 0..rest.min(256) {
            let (name, j) = name_at(b, i)?;
            let ty = u16_at(b, j)?;
            let len = u16_at(b, j + 8)?;
            let at = j + 10;
            let data = b.get(at..at + len)?;
            let key = name.to_lowercase();
            match ty {
                12 if key == CAST_NAME => {
                    let inst = name_at(b, at)?.0;
                    if !self.ptr.contains(&inst) && self.ptr.len() < 64 {
                        self.ptr.push(inst);
                    }
                }
                33 if len >= 7 => {
                    self.srv.insert(key, (u16_at(b, at + 4)? as u16, name_at(b, at + 6)?.0.to_lowercase()));
                }
                16 => {
                    let mut t = HashMap::new();
                    let mut k = 0;
                    while k < len {
                        let n = data[k] as usize;
                        if let Some(kv) = data.get(k + 1..k + 1 + n) {
                            if let Some((a, v)) = String::from_utf8_lossy(kv).split_once('=') {
                                t.insert(a.to_lowercase(), v.to_string());
                            }
                        }
                        k += 1 + n;
                    }
                    self.txt.insert(key, t);
                }
                1 if len == 4 => {
                    self.a.insert(key, Ipv4Addr::new(data[0], data[1], data[2], data[3]));
                }
                _ => {}
            }
            i = at + len;
        }
        Some(())
    }

    fn devices(&self, from: Ipv4Addr) -> Vec<Device> {
        self.ptr
            .iter()
            .filter_map(|inst| {
                let key = inst.to_lowercase();
                let (port, target) = self.srv.get(&key)?;
                let none = HashMap::new();
                let t = self.txt.get(&key).unwrap_or(&none);
                let host = self.a.get(target).copied().filter(|a| net::is_home(&(*a).into())).unwrap_or(from);
                let model = clean(t.get("md").map(|s| s.as_str()).unwrap_or(""));
                let name = clean(t.get("fn").map(|s| s.as_str()).unwrap_or(""));
                let name = if !name.is_empty() { name } else if !model.is_empty() { model.clone() } else { "Chromecast".to_string() };
                let id = t.get("id").cloned().filter(|s| !s.is_empty()).unwrap_or_else(|| key.clone());
                // (A speaker plays no picture: the «video out» bit of its abilities is off.)
                if t.get("ca").and_then(|c| c.parse::<u32>().ok()).is_some_and(|c| c & 1 == 0) {
                    return None;
                }
                Some(Device { id: format!("cc:{}", id), kind: Kind::Chromecast, name, model, maker: String::new(), host: host.to_string(), port: *port, av: String::new(), av_type: String::new(), rc: String::new(), rc_type: String::new() })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TV: &str = r#"<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>Living &amp; Room</friendlyName><manufacturer>Sony Corporation</manufacturer><modelName>KD-55</modelName><UDN>uuid:abc-1</UDN><serviceList><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:AVTransport:2</serviceType><controlURL>ctl/av</controlURL></service></serviceList></device></root>"#;

    #[test]
    fn description() {
        let loc = Url::parse("http://192.168.1.7:52323/d/dmr.xml").unwrap();
        let d = device_of(TV, &loc, "").unwrap();
        assert_eq!((d.id.as_str(), d.name.as_str(), d.model.as_str()), ("dlna:abc-1", "Living & Room", "KD-55"));
        assert_eq!((d.av.as_str(), d.av_type.as_str()), ("http://192.168.1.7:52323/d/ctl/av", "urn:schemas-upnp-org:service:AVTransport:2"));
        assert_eq!(d.rc, "http://192.168.1.7:52323/rc");
        assert!(device_of(&TV.replace("AVTransport", "WANIPConnection"), &loc, "").is_none(), "a router is no TV");
        assert!(device_of(&TV.replace("ctl/av", "http://192.168.1.250/x"), &loc, "").is_none(), "another machine's address is not used");
        assert_eq!(uuid_of("uuid:abc::urn:x"), "abc");
    }

    fn label(o: &mut Vec<u8>, n: &str) {
        for l in n.split('.') {
            o.push(l.len() as u8);
            o.extend_from_slice(l.as_bytes());
        }
        o.push(0);
    }

    fn answer(ca: &str) -> Vec<u8> {
        let mut b = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 3];
        label(&mut b, CAST_NAME); // at 12
        b.extend_from_slice(&[0, 12, 0, 1, 0, 0, 0, 120]);
        let mut inst = vec![4];
        inst.extend_from_slice(b"TV-1");
        inst.extend_from_slice(&[0xc0, 12]);
        b.extend_from_slice(&[0, inst.len() as u8]);
        let inst_at = b.len();
        b.extend_from_slice(&inst);
        let p = [0xc0 | (inst_at >> 8) as u8, inst_at as u8];
        b.extend_from_slice(&p);
        let mut t = Vec::new();
        for kv in ["id=77", "fn=غرفة الجلوس", "md=Chromecast Ultra", ca] {
            t.push(kv.len() as u8);
            t.extend_from_slice(kv.as_bytes());
        }
        b.extend_from_slice(&[0, 16, 0x80, 1, 0, 0, 0, 120, 0, t.len() as u8]);
        b.extend_from_slice(&t);
        b.extend_from_slice(&p);
        let mut host = Vec::new();
        label(&mut host, "abc.local");
        b.extend_from_slice(&[0, 33, 0x80, 1, 0, 0, 0, 120, 0, 6 + host.len() as u8, 0, 0, 0, 0, 0x1f, 0x49]);
        b.extend_from_slice(&host);
        b.extend_from_slice(&host);
        b.extend_from_slice(&[0, 1, 0x80, 1, 0, 0, 0, 120, 0, 4, 192, 168, 1, 30]);
        b
    }

    #[test]
    fn chromecast_answer() {
        let mut r = Records::default();
        assert!(r.add(&answer("ca=4101")));
        let d = r.devices(Ipv4Addr::new(192, 168, 1, 99));
        assert_eq!(d.len(), 1);
        assert_eq!((d[0].id.as_str(), d[0].name.as_str(), d[0].model.as_str(), d[0].host.as_str(), d[0].port), ("cc:77", "غرفة الجلوس", "Chromecast Ultra", "192.168.1.30", 8009));
        let mut r = Records::default();
        r.add(&answer("ca=4100"));
        assert!(r.devices(Ipv4Addr::LOCALHOST).is_empty(), "a speaker is not offered for video");
    }

    #[test]
    fn broken_answers_do_not_panic() {
        let whole = answer("ca=5");
        for n in 0..whole.len() {
            Records::default().add(&whole[..n]);
        }
        // (A name pointing at itself.)
        let mut b = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 12];
        b.extend_from_slice(&[0, 12, 0, 1, 0, 0, 0, 1, 0, 0]);
        assert!(!Records::default().add(&b));
        assert_eq!(question("a.bc"), vec![0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, b'a', 2, b'b', b'c', 0, 0, 12, 0x80, 1]);
    }
}
