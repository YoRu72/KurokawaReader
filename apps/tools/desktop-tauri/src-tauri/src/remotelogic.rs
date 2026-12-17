// The phone remote's rules and the LAN finder's (remote.rs serves them; src/remote/ in the page is the other half):
// which request asks for what, the pairing key, the code a device pairs with, the one-line answer to a «who is there»
// probe on the network. Std only, checked alone with `rustc --edition 2021 --test remotelogic.rs`; hostile inputs in
// the tests. Android's finder (native/android/KtLanRules.java) reads and writes the same lines.
//
// Safety, by construction: the remote's page, its state and its commands answer only under the key (48 hex digits from
// the system's generator, compared in constant time); without it a device can only say hello (no secret in it) or ask
// to pair, which shows a 6-digit code on this computer's screen for two minutes and allows five tries before it is
// thrown away. A command is one of a fixed list of actions; the page checks every value again before using it.

use std::time::{Duration, Instant};

/// The UDP port the finder asks on and the remote's computers answer on.
pub const DISCOVER_PORT: u16 = 47913;
/// The TCP port the remote listens on when it is free (another is taken when not, and shown).
pub const REMOTE_PORT: u16 = 47914;
/// The probe a finder sends (broadcast).
pub const PROBE: &[u8] = b"KTLAN1?";
/// What an answer starts with.
pub const ANSWER_HEAD: &str = "KTLAN1 ";
/// A pairing code lives this long.
pub const PAIR_SECS: u64 = 120;
/// Wrong codes allowed before the pairing is thrown away.
pub const PAIR_TRIES: u32 = 5;
/// After the tries ran out, no pairing for this long: a guesser cannot just ask again and again.
pub const PAIR_REST_SECS: u64 = 60;
/// The most bytes of a command or pairing body, and of the state the page hands over.
pub const BODY_MAX: usize = 64 * 1024;
pub const STATE_MAX: usize = 512 * 1024;
/// A remote's key: this many hex digits.
pub const KEY_LEN: usize = 48;

/// What a request to the remote asks for.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Route {
    /// The remote's page (GET / or /remote).
    Page,
    /// What plays now, as JSON (GET /api/state).
    State,
    /// A command (POST /api/cmd).
    Cmd,
    /// Who this is — no secret (GET /api/hello).
    Hello,
    /// Pairing: begin, then the code (POST /api/pair).
    Pair,
    NotFound,
}

pub fn route(method: &str, target: &str) -> Route {
    let path = target.split(['?', '#']).next().unwrap_or("");
    match (method, path) {
        ("GET", "/") | ("GET", "/remote") | ("HEAD", "/") => Route::Page,
        ("GET", "/api/state") => Route::State,
        ("POST", "/api/cmd") => Route::Cmd,
        ("GET", "/api/hello") => Route::Hello,
        ("POST", "/api/pair") => Route::Pair,
        _ => Route::NotFound,
    }
}

/// Whether a route answers only under the key.
pub fn needs_key(r: Route) -> bool {
    matches!(r, Route::Page | Route::State | Route::Cmd)
}

/// The key in a request: ?k=… (the page's address carries it), else the «X-Kt-Key» header.
pub fn key_of(target: &str, header: Option<&str>) -> String {
    if let Some((_, q)) = target.split_once('?') {
        for kv in q.split('#').next().unwrap_or("").split('&') {
            if let Some(v) = kv.strip_prefix("k=") {
                return v.chars().filter(|c| c.is_ascii_hexdigit()).take(KEY_LEN + 1).collect::<String>().to_ascii_lowercase();
            }
        }
    }
    header.unwrap_or("").trim().to_ascii_lowercase()
}

/// Equal, in time that does not depend on where they differ.
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut d: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        d |= x ^ y;
    }
    d == 0
}

/// A well-formed key (a stored one is read back only when it is).
pub fn key_valid(k: &str) -> bool {
    k.len() == KEY_LEN && k.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The key given is the one in force (never when none is set or it is malformed).
pub fn key_ok(given: &str, key: &str) -> bool {
    key_valid(key) && ct_eq(given.as_bytes(), key.as_bytes())
}

/// The actions a command may name (the page's src/remote/commands.ts acts on each).
pub const ACTIONS: [&str; 19] = [
    "togglePlayback", "play", "pause", "seek", "seekBy", "setVolume", "setMuted", "setSpeed", "prevEpisode", "nextEpisode", "toggleSubtitles",
    "nav", "setText", "submitText", "openSearch", "openView", "stop", "open", "ping",
];

pub fn action_ok(a: &str) -> bool {
    ACTIONS.contains(&a)
}

/// A 6-digit code from random bytes (each byte's share kept small: 4 bytes → 0..999999 with a bias under 0.03 %).
pub fn pair_code(rand: &[u8]) -> String {
    let mut n: u32 = 0;
    for b in rand.iter().take(4) {
        n = (n << 8) | (*b as u32);
    }
    format!("{:06}", n % 1_000_000)
}

/// One pairing at a time: a code shown here, tried from the other device.
#[derive(Debug, Default)]
pub struct Pairing {
    code: Option<String>,
    made: Option<Instant>,
    tries: u32,
    rest_until: Option<Instant>,
    pub peer: String,
}

#[derive(Debug, PartialEq)]
pub enum PairAnswer {
    Ok,
    /// Another device is pairing now.
    Busy,
    /// No code is waiting (none asked, it ran out, or too many tries threw it away).
    NoCode,
    Wrong,
    /// That was the last try: the code is gone.
    Locked,
}

impl Pairing {
    fn live(&self, now: Instant) -> bool {
        match (&self.code, self.made) {
            (Some(_), Some(m)) => now.saturating_duration_since(m) < Duration::from_secs(PAIR_SECS),
            _ => false,
        }
    }
    /// A device asks to pair: the code it will have to type, unless another is pairing.
    pub fn begin(&mut self, now: Instant, code: String, peer: &str) -> PairAnswer {
        if self.live(now) || self.rest_until.is_some_and(|r| now < r) {
            return PairAnswer::Busy;
        }
        self.code = Some(code);
        self.made = Some(now);
        self.tries = 0;
        self.peer = peer.chars().filter(|c| !c.is_control()).take(48).collect();
        PairAnswer::Ok
    }
    /// The code typed on the other device.
    pub fn submit(&mut self, now: Instant, given: &str) -> PairAnswer {
        if !self.live(now) {
            self.clear();
            return PairAnswer::NoCode;
        }
        let want = self.code.clone().unwrap_or_default();
        let given: String = given.chars().filter(|c| c.is_ascii_digit()).collect();
        if ct_eq(given.as_bytes(), want.as_bytes()) {
            self.clear();
            return PairAnswer::Ok;
        }
        self.tries += 1;
        if self.tries >= PAIR_TRIES {
            self.clear();
            self.rest_until = Some(now + Duration::from_secs(PAIR_REST_SECS));
            return PairAnswer::Locked;
        }
        PairAnswer::Wrong
    }
    pub fn clear(&mut self) {
        self.code = None;
        self.made = None;
        self.tries = 0;
    }
    pub fn waiting(&self, now: Instant) -> bool {
        self.live(now)
    }
}

/* ---------- the finder's one-line answer ---------- */

/// Who answers a probe.
#[derive(Debug, PartialEq, Clone)]
pub struct Peer {
    pub id: String,
    pub name: String,
    pub plat: String,
    pub ver: String,
    pub port: u16,
}

fn enc(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{:02X}", b));
        }
    }
    o
}

fn dec(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut o: Vec<u8> = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let h = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            o.push(u8::from_str_radix(h, 16).ok()?);
            i += 3;
        } else {
            o.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(o).ok()
}

/// The answer a computer sends back to a probe: «KTLAN1 port=47914&id=…&name=…&plat=…&ver=…».
pub fn answer(p: &Peer) -> String {
    format!("{}port={}&id={}&name={}&plat={}&ver={}", ANSWER_HEAD, p.port, enc(&p.id), enc(&p.name), enc(&p.plat), enc(&p.ver))
}

pub fn is_probe(b: &[u8]) -> bool {
    b == PROBE
}

/// An answer read (None: not one, or broken). Names are cut to 48 characters, ids to 32 hex digits.
pub fn parse_answer(b: &[u8]) -> Option<Peer> {
    if b.len() > 2048 {
        return None;
    }
    let s = std::str::from_utf8(b).ok()?.strip_prefix(ANSWER_HEAD)?;
    let mut p = Peer { id: String::new(), name: String::new(), plat: String::new(), ver: String::new(), port: 0 };
    for kv in s.trim().split('&') {
        let Some((k, v)) = kv.split_once('=') else { continue };
        let v = dec(v)?;
        match k {
            "port" => p.port = v.parse().ok().filter(|n: &u16| *n > 0)?,
            "id" => p.id = v.chars().filter(|c| c.is_ascii_hexdigit()).take(32).collect(),
            "name" => p.name = v.chars().filter(|c| !c.is_control()).take(48).collect(),
            "plat" => p.plat = v.chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect(),
            "ver" => p.ver = v.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').take(24).collect(),
            _ => {}
        }
    }
    if p.id.is_empty() || p.port == 0 {
        return None;
    }
    Some(p)
}

/// A computer's name as shown to others: printable, at most 48 characters, «Kurokawa Tools» when it has none.
pub fn device_name(raw: &str) -> String {
    let n: String = raw.trim().chars().filter(|c| !c.is_control()).take(48).collect();
    if n.is_empty() {
        "Kurokawa Tools".to_string()
    } else {
        n
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes() {
        assert_eq!(route("GET", "/?k=ab"), Route::Page);
        assert_eq!(route("GET", "/remote"), Route::Page);
        assert_eq!(route("GET", "/api/state?k=1"), Route::State);
        assert_eq!(route("POST", "/api/cmd"), Route::Cmd);
        assert_eq!(route("GET", "/api/cmd"), Route::NotFound);
        assert_eq!(route("GET", "/api/hello"), Route::Hello);
        assert_eq!(route("POST", "/api/pair"), Route::Pair);
        assert_eq!(route("GET", "/../etc/passwd"), Route::NotFound);
        assert_eq!(route("DELETE", "/"), Route::NotFound);
        assert!(needs_key(Route::Page) && needs_key(Route::Cmd) && needs_key(Route::State));
        assert!(!needs_key(Route::Hello) && !needs_key(Route::Pair));
    }

    #[test]
    fn keys() {
        let k = "a".repeat(48);
        assert!(key_valid(&k));
        assert!(!key_valid(&"a".repeat(47)) && !key_valid(&"g".repeat(48)) && !key_valid(&"A".repeat(48)));
        assert_eq!(key_of(&format!("/?x=1&k={}", k), None), k);
        assert_eq!(key_of(&format!("/?k={}", k.to_uppercase()), None), k);
        assert_eq!(key_of("/api/state", Some(" ABC ")), "abc");
        assert_eq!(key_of("/?k=<script>", None), "c");
        assert!(key_ok(&k, &k));
        assert!(!key_ok("", ""));
        assert!(!key_ok(&k, "short"));
        assert!(!key_ok(&"b".repeat(48), &k));
        // (A key one digit too long is not the key.)
        assert!(!key_ok(&key_of(&format!("/?k={}a", k), None), &k));
    }

    #[test]
    fn actions() {
        assert!(action_ok("togglePlayback") && action_ok("open") && action_ok("nav"));
        assert!(!action_ok("eval") && !action_ok("") && !action_ok("Open"));
    }

    #[test]
    fn codes() {
        assert_eq!(pair_code(&[0, 0, 0, 7]), "000007");
        assert_eq!(pair_code(&[255, 255, 255, 255]), format!("{:06}", 4294967295u32 % 1_000_000));
        assert_eq!(pair_code(&[]).len(), 6);
    }

    #[test]
    fn pairing() {
        let t0 = Instant::now();
        let mut p = Pairing::default();
        assert_eq!(p.submit(t0, "123456"), PairAnswer::NoCode);
        assert_eq!(p.begin(t0, "123456".into(), "Phone\u{0}\nX"), PairAnswer::Ok);
        assert_eq!(p.peer, "PhoneX");
        assert_eq!(p.begin(t0, "999999".into(), "Other"), PairAnswer::Busy);
        assert_eq!(p.submit(t0, "000000"), PairAnswer::Wrong);
        assert_eq!(p.submit(t0, " 123 456 "), PairAnswer::Ok);
        assert_eq!(p.submit(t0, "123456"), PairAnswer::NoCode, "a code works once");
        // (Five wrong tries throw the code away; the right one after that does not work.)
        assert_eq!(p.begin(t0, "111111".into(), "P"), PairAnswer::Ok);
        for _ in 0..4 {
            assert_eq!(p.submit(t0, "222222"), PairAnswer::Wrong);
        }
        assert_eq!(p.submit(t0, "222222"), PairAnswer::Locked);
        assert_eq!(p.submit(t0, "111111"), PairAnswer::NoCode);
        // (Then a rest: no new code may be asked for a minute.)
        assert_eq!(p.begin(t0, "555555".into(), "P"), PairAnswer::Busy);
        let t0 = t0 + Duration::from_secs(PAIR_REST_SECS);
        // (A code runs out; then another device may begin.)
        assert_eq!(p.begin(t0, "333333".into(), "P"), PairAnswer::Ok);
        let late = t0 + Duration::from_secs(PAIR_SECS + 1);
        assert!(p.waiting(t0) && !p.waiting(late));
        assert_eq!(p.begin(late, "444444".into(), "Q"), PairAnswer::Ok);
        assert_eq!(p.submit(late + Duration::from_secs(PAIR_SECS), "444444"), PairAnswer::NoCode);
    }

    #[test]
    fn answers() {
        let me = Peer { id: "0a1b2c3d4e5f6a7b".into(), name: "Desk & Den PC=1 ✓".into(), plat: "windows".into(), ver: "0.27.5".into(), port: 47914 };
        let line = answer(&me);
        assert!(line.starts_with("KTLAN1 port=47914&id=0a1b2c3d4e5f6a7b&name=Desk%20%26%20Den%20PC%3D1%20%E2%9C%93"));
        assert_eq!(parse_answer(line.as_bytes()), Some(me));
        assert!(is_probe(b"KTLAN1?") && !is_probe(b"KTLAN1? ") && !is_probe(b""));
        assert_eq!(parse_answer(b"KTLAN1 port=0&id=ab"), None);
        assert_eq!(parse_answer(b"KTLAN1 port=80"), None);
        assert_eq!(parse_answer(b"KTLAN1 port=80&id=zz"), None);
        assert_eq!(parse_answer(b"HTTP/1.1 200 OK"), None);
        assert_eq!(parse_answer(b"KTLAN1 port=80&id=ab&name=%"), None);
        assert_eq!(parse_answer(b"KTLAN1 port=80&id=ab&name=%4"), None);
        assert_eq!(parse_answer(b"KTLAN1 port=80&id=ab&name=%ff"), None);
        assert_eq!(parse_answer(b"KTLAN1 port=99999&id=ab"), None);
        assert_eq!(parse_answer(&[b'K'; 4000]), None);
        let p = parse_answer(b"KTLAN1 port=5&id=AB<script>&name=a%0Ab&plat=win<32>&ver=1.0;rm&junk").unwrap();
        assert_eq!((p.id.as_str(), p.name.as_str(), p.plat.as_str(), p.ver.as_str()), ("ABc", "ab", "win32", "1.0rm"));
        assert_eq!(device_name("  \u{7}  "), "Kurokawa Tools");
        assert_eq!(device_name(&"x".repeat(80)).len(), 48);
    }
}
