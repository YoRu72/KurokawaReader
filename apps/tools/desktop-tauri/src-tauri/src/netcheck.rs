// The torrent network check's UDP half (std only — `rustc --test netcheck.rs` runs it alone): whether this network lets
// a torrent's UDP out — a UDP tracker's «connect» (BEP 15) answered —, and whether the DHT answers — a «find_node»
// (BEP 5) to the well-known bootstrap routers, the nodes it hands back counted. The HTTPS half is the page's
// (src/views/netCheck.ts, through kt_http). Neither touches a torrent. Ported from Harbor's
// src-tauri/src/torrent_engine/netcheck.rs (MIT); its DHT step read librqbit's routing table, which aria2 (our engine)
// does not show — a bootstrap node's own answer says the same thing: the DHT is reachable from here.
use std::net::{ToSocketAddrs, UdpSocket};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const UDP_TRACKERS: &[&str] = &["tracker.opentrackr.org:1337", "open.demonii.com:1337", "exodus.desync.com:6969"];
pub const DHT_ROUTERS: &[&str] = &["router.bittorrent.com:6881", "dht.transmissionbt.com:6881", "router.utorrent.com:6881", "dht.libtorrent.org:25401"];
const WAIT: Duration = Duration::from_secs(4);

/// One step's answer: reached (`host` — which one), and for the DHT how many nodes the router handed back.
#[derive(Debug, Clone, Default)]
pub struct Step {
    pub ok: bool,
    pub host: String,
    pub nodes: usize,
}

/// BEP 15 «connect»: the protocol's magic number, action 0, the transaction id.
pub fn udp_connect_request(txid: u32) -> [u8; 16] {
    let mut req = [0u8; 16];
    req[0..8].copy_from_slice(&0x0000_0417_2710_1980u64.to_be_bytes());
    req[12..16].copy_from_slice(&txid.to_be_bytes());
    req
}

/// The tracker's answer to it: action 0 and our transaction id, at least 16 bytes.
pub fn udp_connect_reply_ok(buf: &[u8], txid: u32) -> bool {
    buf.len() >= 16 && buf[0..4] == 0u32.to_be_bytes() && buf[4..8] == txid.to_be_bytes()
}

/// BEP 5 «find_node» query, bencoded (keys in order): our id, the target, transaction `t`.
pub fn krpc_find_node(id: &[u8; 20], target: &[u8; 20], t: &[u8; 2]) -> Vec<u8> {
    let mut q = Vec::with_capacity(96);
    q.extend_from_slice(b"d1:ad2:id20:");
    q.extend_from_slice(id);
    q.extend_from_slice(b"6:target20:");
    q.extend_from_slice(target);
    q.extend_from_slice(b"e1:q9:find_node1:t2:");
    q.extend_from_slice(t);
    q.extend_from_slice(b"1:y1:qe");
    q
}

/// The nodes in a «find_node» answer (26 bytes each in its compact `nodes` string), if it is a reply (`y` = `r`) to
/// our transaction; None — not one.
pub fn krpc_reply_nodes(buf: &[u8], t: &[u8; 2]) -> Option<usize> {
    let mut tx = b"1:t2:".to_vec();
    tx.extend_from_slice(t);
    if find(buf, b"1:y1:r").is_none() || find(buf, &tx).is_none() {
        return None;
    }
    let Some(at) = find(buf, b"5:nodes") else {
        return Some(0);
    };
    let rest = &buf[at + 7..];
    let colon = rest.iter().position(|&b| b == b':')?;
    let len: usize = std::str::from_utf8(&rest[..colon]).ok()?.parse().ok()?;
    if rest.len() < colon + 1 + len {
        return None;
    }
    Some(len / 26)
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// A few bytes that differ each run (no random crate): the clock's nanoseconds, mixed.
fn noise(salt: u64) -> u64 {
    let n = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0x4b75_726f);
    let mut x = n ^ salt.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x ^= x >> 33;
    x = x.wrapping_mul(0xff51_afd7_ed55_8ccd);
    x ^ (x >> 29)
}
fn twenty(salt: u64) -> [u8; 20] {
    let mut out = [0u8; 20];
    for (i, c) in out.chunks_mut(8).enumerate() {
        let b = noise(salt + i as u64).to_be_bytes();
        c.copy_from_slice(&b[..c.len()]);
    }
    out
}

/// `req` sent to `host` (a name and port) over UDP; the first answer within `wait`, or None.
pub fn ask(host: &str, req: &[u8], wait: Duration) -> Option<Vec<u8>> {
    let addr = host.to_socket_addrs().ok()?.find(|a| a.is_ipv4())?;
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.set_read_timeout(Some(wait)).ok()?;
    sock.connect(addr).ok()?;
    sock.send(req).ok()?;
    let mut buf = [0u8; 2048];
    let n = sock.recv(&mut buf).ok()?;
    Some(buf[..n].to_vec())
}

/// UDP out: the first of `trackers` that answers a «connect».
pub fn udp_step(trackers: &[&str], wait: Duration) -> Step {
    for (i, host) in trackers.iter().enumerate() {
        let txid = (noise(i as u64) as u32) | 1;
        if let Some(b) = ask(host, &udp_connect_request(txid), wait) {
            if udp_connect_reply_ok(&b, txid) {
                return Step { ok: true, host: host.to_string(), nodes: 0 };
            }
        }
    }
    Step::default()
}

/// The DHT: the first of `routers` that answers a «find_node», with how many nodes it gave.
pub fn dht_step(routers: &[&str], wait: Duration) -> Step {
    let id = twenty(1);
    for (i, host) in routers.iter().enumerate() {
        let t = [b'k', b'a' + (i as u8 % 26)];
        if let Some(b) = ask(host, &krpc_find_node(&id, &twenty(100 + i as u64), &t), wait) {
            if let Some(n) = krpc_reply_nodes(&b, &t) {
                return Step { ok: true, host: host.to_string(), nodes: n };
            }
        }
    }
    Step::default()
}

/// Both steps side by side (each on a thread of its own): (UDP trackers, DHT).
pub fn run() -> (Step, Step) {
    let udp = std::thread::spawn(|| udp_step(UDP_TRACKERS, WAIT));
    let dht = dht_step(DHT_ROUTERS, WAIT);
    (udp.join().unwrap_or_default(), dht)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connect_request_and_reply() {
        let r = udp_connect_request(0x0102_0304);
        assert_eq!(&r[0..8], &[0, 0, 4, 0x17, 0x27, 0x10, 0x19, 0x80]);
        assert_eq!(&r[8..12], &[0, 0, 0, 0]);
        assert_eq!(&r[12..16], &[1, 2, 3, 4]);
        let mut ans = [0u8; 16];
        ans[4..8].copy_from_slice(&[1, 2, 3, 4]);
        assert!(udp_connect_reply_ok(&ans, 0x0102_0304));
        assert!(!udp_connect_reply_ok(&ans, 0x0102_0305));
        assert!(!udp_connect_reply_ok(&ans[..15], 0x0102_0304));
        ans[3] = 3; // an error answer (action 3)
        assert!(!udp_connect_reply_ok(&ans, 0x0102_0304));
    }

    #[test]
    fn find_node_bencoded() {
        let q = krpc_find_node(&[b'i'; 20], &[b'x'; 20], b"ka");
        let want = format!("d1:ad2:id20:{}6:target20:{}e1:q9:find_node1:t2:ka1:y1:qe", "i".repeat(20), "x".repeat(20));
        assert_eq!(q, want.as_bytes());
    }

    #[test]
    fn reply_nodes_counted() {
        let nodes = vec![b'n'; 26 * 8];
        let mut r = b"d1:rd2:id20:aaaaaaaaaaaaaaaaaaaa5:nodes208:".to_vec();
        r.extend_from_slice(&nodes);
        r.extend_from_slice(b"e1:t2:ka1:y1:re");
        assert_eq!(krpc_reply_nodes(&r, b"ka"), Some(8));
        assert_eq!(krpc_reply_nodes(&r, b"kb"), None, "another transaction");
        assert_eq!(krpc_reply_nodes(b"d1:eli201e5:Errore1:t2:ka1:y1:ee", b"ka"), None, "an error is no reply");
        assert_eq!(krpc_reply_nodes(&r[..60], b"ka"), None, "cut short");
        assert_eq!(krpc_reply_nodes(b"d1:rd2:id20:aaaaaaaaaaaaaaaaaaaae1:t2:ka1:y1:re", b"ka"), Some(0));
    }

    #[test]
    fn loopback_tracker_and_router() {
        // (A made-up tracker and router on this machine: each answers its one question.)
        let tr = UdpSocket::bind("127.0.0.1:0").unwrap();
        let tr_at = format!("127.0.0.1:{}", tr.local_addr().unwrap().port());
        std::thread::spawn(move || {
            let mut b = [0u8; 64];
            let (n, from) = tr.recv_from(&mut b).unwrap();
            assert_eq!(n, 16);
            let mut a = [0u8; 16];
            a[4..8].copy_from_slice(&b[12..16]);
            tr.send_to(&a, from).unwrap();
        });
        let s = udp_step(&["127.0.0.1:9", &tr_at], Duration::from_millis(600));
        assert!(s.ok && s.host == tr_at, "{:?}", s);

        let rt = UdpSocket::bind("127.0.0.1:0").unwrap();
        let rt_at = format!("127.0.0.1:{}", rt.local_addr().unwrap().port());
        std::thread::spawn(move || {
            let mut b = [0u8; 256];
            let (n, from) = rt.recv_from(&mut b).unwrap();
            let q = &b[..n];
            let t = &q[q.len() - 9..q.len() - 7];
            let mut r = b"d1:rd2:id20:bbbbbbbbbbbbbbbbbbbb5:nodes52:".to_vec();
            r.extend_from_slice(&[7u8; 52]);
            r.extend_from_slice(b"e1:t2:");
            r.extend_from_slice(t);
            r.extend_from_slice(b"1:y1:re");
            rt.send_to(&r, from).unwrap();
        });
        let d = dht_step(&[&rt_at], Duration::from_millis(600));
        assert!(d.ok && d.nodes == 2, "{:?}", d);
        assert!(!dht_step(&["127.0.0.1:9"], Duration::from_millis(200)).ok);
    }
}
