//! A Chromecast (or a television with Google Cast in it): the CASTV2 protocol over TLS — a protobuf envelope with JSON
//! inside, spoken to the receiver (launch, volume, stop) and to its Default Media Receiver (load, play, seek, text).
//!
//! The channels, the messages and their order follow rust_cast — MIT License, Copyright (c) 2014 Aleh Zasypkin; and
//! Harbor's use of it — MIT License, Copyright (c) 2026 Harbor; see NOTICE.md. The envelope's six fields are written
//! by hand here, so no protobuf crate is needed.

use super::{arr, num, obj, Device, Fault, Look, Media, Screen, State, Wire};
use crate::vidjson::{self, J};
use std::io::{ErrorKind, Read, Write};
use std::time::{Duration, Instant};

const APP: &str = "CC1AD845";
const CONNECTION: &str = "urn:x-cast:com.google.cast.tp.connection";
const HEARTBEAT: &str = "urn:x-cast:com.google.cast.tp.heartbeat";
const RECEIVER: &str = "urn:x-cast:com.google.cast.receiver";
const MEDIA: &str = "urn:x-cast:com.google.cast.media";
const ME: &str = "sender-kt";
const MAX: usize = 1 << 20;

// ---------- the envelope ----------

#[derive(Debug, PartialEq, Default, Clone)]
pub struct Msg {
    pub from: String,
    pub to: String,
    pub ns: String,
    pub text: String,
}

fn varint(o: &mut Vec<u8>, mut n: usize) {
    while n > 127 {
        o.push((n as u8 & 127) | 128);
        n >>= 7;
    }
    o.push(n as u8);
}

pub fn pack(m: &Msg) -> Vec<u8> {
    // protocol_version = CASTV2_1_0, then the names, payload_type = STRING, the text.
    let mut b = vec![8, 0];
    for (f, s) in [(2u8, &m.from), (3, &m.to), (4, &m.ns)] {
        b.push(f << 3 | 2);
        varint(&mut b, s.len());
        b.extend_from_slice(s.as_bytes());
    }
    b.extend_from_slice(&[5 << 3, 0, 6 << 3 | 2]);
    varint(&mut b, m.text.len());
    b.extend_from_slice(m.text.as_bytes());
    let mut o = (b.len() as u32).to_be_bytes().to_vec();
    o.extend_from_slice(&b);
    o
}

pub fn unpack(b: &[u8]) -> Option<Msg> {
    let mut i = 0;
    let mut m = Msg::default();
    let int = |i: &mut usize| -> Option<u64> {
        let mut n = 0u64;
        for k in 0..10 {
            let c = *b.get(*i)?;
            *i += 1;
            n |= ((c & 127) as u64) << (7 * k).min(63);
            if c < 128 {
                return Some(n);
            }
        }
        None
    };
    while i < b.len() {
        let key = int(&mut i)?;
        match key & 7 {
            0 => {
                int(&mut i)?;
            }
            2 => {
                let n = int(&mut i)? as usize;
                let s = b.get(i..i.checked_add(n)?)?;
                i += n;
                let s = || String::from_utf8_lossy(s).into_owned();
                match key >> 3 {
                    2 => m.from = s(),
                    3 => m.to = s(),
                    4 => m.ns = s(),
                    6 => m.text = s(),
                    _ => {}
                }
            }
            1 => i += 8,
            5 => i += 4,
            _ => return None,
        }
    }
    Some(m)
}

// ---------- the screen ----------

pub struct Cast {
    w: Box<dyn Wire>,
    buf: Vec<u8>,
    req: i64,
    heard: Instant,
    pinged: Instant,
    asked: Instant,
    transport: String,
    app_session: String,
    media: Option<i64>,
    /// The request whose LOAD made (or will make) what plays now: older videos' last words are not taken for ours.
    load_req: i64,
    loading: bool,
    refused: bool,
    look: Look,
    at: Instant,
    app_gone: bool,
    /// It has said what runs on it.
    told: bool,
}

fn s<'a>(j: &'a J, k: &str) -> &'a str {
    j.get(k).and_then(|x| x.as_str()).unwrap_or("")
}
fn n(j: &J, k: &str) -> Option<f64> {
    match j.get(k) {
        Some(J::Num(v, _)) if v.is_finite() => Some(*v),
        _ => None,
    }
}

impl Cast {
    pub fn new(d: &Device) -> Result<Cast, Fault> {
        let now = Instant::now();
        // (A dongle asleep drops the first try.)
        let w = super::dial(&d.host, d.port).or_else(|_| {
            std::thread::sleep(Duration::from_millis(500));
            super::dial(&d.host, d.port)
        });
        let mut c = Cast { w: w.map_err(|_| Fault::Lost)?, buf: Vec::new(), req: 0, heard: now, pinged: now, asked: now, transport: String::new(), app_session: String::new(), media: None, load_req: 0, loading: false, refused: false, look: Look::default(), at: now, app_gone: false, told: false };
        c.send("receiver-0", CONNECTION, &obj(&[("type", J::s("CONNECT")), ("userAgent", J::s("KurokawaTools"))]))?;
        c.ask("receiver-0", RECEIVER, "GET_STATUS", vec![])?;
        // (What runs there is known before anything is started: after a dropped connection the player is still up, and
        // is joined again; started a second time it would get a new address under our feet.)
        while !c.told && now.elapsed() < Duration::from_secs(4) {
            c.pump()?;
        }
        Ok(c)
    }

    fn send(&mut self, to: &str, ns: &str, j: &J) -> Result<(), Fault> {
        let b = pack(&Msg { from: ME.into(), to: to.into(), ns: ns.into(), text: j.to_json() });
        self.w.write_all(&b).and_then(|_| self.w.flush()).map_err(|_| Fault::Lost)
    }

    fn ask(&mut self, to: &str, ns: &str, ty: &str, more: Vec<(&str, J)>) -> Result<i64, Fault> {
        self.req += 1;
        let mut v = vec![("type", J::s(ty)), ("requestId", num(self.req as f64))];
        v.extend(more);
        self.send(&to.to_string(), ns, &obj(&v))?;
        Ok(self.req)
    }

    fn ask_media(&mut self, ty: &str, mut more: Vec<(&str, J)>) -> Result<(), Fault> {
        let id = self.media.ok_or(Fault::Refused)?;
        more.push(("mediaSessionId", num(id as f64)));
        let to = self.transport.clone();
        self.ask(&to, MEDIA, ty, more).map(|_| ())
    }

    /// Reads what has come (at most the wire's own short wait), and keeps the connection alive.
    fn pump(&mut self) -> Result<(), Fault> {
        let mut b = [0u8; 16384];
        match self.w.read(&mut b) {
            Ok(0) => return Err(Fault::Lost),
            Ok(k) => self.buf.extend_from_slice(&b[..k]),
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => {}
            Err(_) => return Err(Fault::Lost),
        }
        while self.buf.len() >= 4 {
            let len = u32::from_be_bytes([self.buf[0], self.buf[1], self.buf[2], self.buf[3]]) as usize;
            if len > MAX {
                return Err(Fault::Lost);
            }
            if self.buf.len() < 4 + len {
                break;
            }
            let one: Vec<u8> = self.buf.drain(..4 + len).skip(4).collect();
            self.heard = Instant::now();
            if let Some(m) = unpack(&one) {
                self.take(&m)?;
            }
        }
        if self.pinged.elapsed() > Duration::from_secs(5) {
            self.pinged = Instant::now();
            self.send("receiver-0", HEARTBEAT, &obj(&[("type", J::s("PING"))]))?;
        }
        if self.heard.elapsed() > Duration::from_secs(16) {
            return Err(Fault::Lost);
        }
        Ok(())
    }

    fn take(&mut self, m: &Msg) -> Result<(), Fault> {
        let Ok(j) = vidjson::parse(&m.text) else { return Ok(()) };
        let ty = s(&j, "type");
        match (m.ns.as_str(), ty) {
            (HEARTBEAT, "PING") => self.send(&m.from.clone(), HEARTBEAT, &obj(&[("type", J::s("PONG"))]))?,
            (CONNECTION, "CLOSE") if m.from == self.transport && !self.transport.is_empty() => self.app_gone = true,
            (RECEIVER, "RECEIVER_STATUS") => {
                let Some(st) = j.get("status") else { return Ok(()) };
                self.told = true;
                if let Some(v) = st.get("volume") {
                    self.look.volume = n(v, "level").map(|l| if v.get("muted").is_some_and(|x| x.truthy()) { 0.0 } else { l });
                }
                let ours = st.get("applications").and_then(|a| a.as_arr()).and_then(|a| a.iter().find(|x| s(x, "appId") == APP));
                match ours {
                    Some(a) => {
                        self.app_session = s(a, "sessionId").to_string();
                        let t = s(a, "transportId").to_string();
                        if self.transport.is_empty() || self.app_gone {
                            self.app_gone = false;
                            self.transport = t.clone();
                            self.send(&t, CONNECTION, &obj(&[("type", J::s("CONNECT"))]))?;
                        } else if t != self.transport {
                            self.app_gone = true;
                        }
                    }
                    None if !self.transport.is_empty() => self.app_gone = true,
                    None => {}
                }
            }
            (RECEIVER, "LAUNCH_ERROR") => self.refused = true,
            (MEDIA, "LOAD_FAILED" | "LOAD_CANCELLED" | "INVALID_REQUEST" | "INVALID_PLAYER_STATE") if self.loading && n(&j, "requestId") == Some(self.load_req as f64) => self.refused = true,
            (MEDIA, "MEDIA_STATUS") => {
                let mine = n(&j, "requestId") == Some(self.load_req as f64);
                let Some(st) = j.get("status").and_then(|a| a.as_arr()).and_then(|a| a.first()) else {
                    // (Nothing is on the screen any more, and its last word was missed.)
                    if !self.loading && self.media.is_some() {
                        self.look.state = State::Idle;
                    }
                    return Ok(());
                };
                let id = n(st, "mediaSessionId").map(|x| x as i64);
                if self.loading {
                    // (While a video is being loaded only its own answer counts.)
                    if !mine {
                        return Ok(());
                    }
                    self.media = id;
                    self.loading = false;
                } else if id != self.media && self.media.is_some() {
                    // (An older video's «idle» is no news; another one playing means someone else's was sent there.)
                    if s(st, "playerState") != "IDLE" {
                        self.look.taken = true;
                        self.look.state = State::Idle;
                    }
                    return Ok(());
                }
                self.look.state = match s(st, "playerState") {
                    "PLAYING" => State::Playing,
                    "PAUSED" => State::Paused,
                    "BUFFERING" | "LOADING" => State::Buffering,
                    _ => State::Idle,
                };
                if self.look.state == State::Idle {
                    match s(st, "idleReason") {
                        "FINISHED" => self.look.ended = Some(true),
                        "ERROR" => self.refused = true,
                        "CANCELLED" | "INTERRUPTED" => self.look.ended = Some(false),
                        _ => {}
                    }
                }
                if let Some(t) = n(st, "currentTime") {
                    if self.look.state != State::Idle || t > 0.0 {
                        self.look.pos = Some(t);
                        self.at = Instant::now();
                    }
                }
                if let Some(d) = st.get("media").and_then(|m| n(m, "duration")).filter(|d| *d > 0.0) {
                    self.look.dur = Some(d);
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn until(&mut self, secs: u64, wait: &mut dyn FnMut(u64) -> Result<(), Fault>, done: fn(&Cast) -> bool) -> Result<(), Fault> {
        let end = Instant::now() + Duration::from_secs(secs);
        while !done(self) {
            if self.refused {
                return Err(Fault::Refused);
            }
            if Instant::now() > end {
                return Err(Fault::Slow);
            }
            self.pump()?;
            wait(10)?;
        }
        Ok(())
    }
}

/// The LOAD message's own part.
pub fn load_body(m: &Media, start: f64, sub: Option<usize>) -> Vec<(&'static str, J)> {
    let tracks: Vec<J> = m
        .subs
        .iter()
        .enumerate()
        .map(|(i, x)| {
            let mut v = vec![("trackId", num(i as f64 + 1.0)), ("type", J::s("TEXT")), ("subtype", J::s("SUBTITLES")), ("trackContentId", J::s(&x.vtt_url)), ("trackContentType", J::s("text/vtt")), ("name", J::s(&x.name))];
            // (The receiver wants a language with subtitles: «und» is the one for «not known».)
            v.push(("language", J::s(if x.lang.is_empty() { "und" } else { &x.lang })));
            obj(&v)
        })
        .collect();
    let mut meta = vec![("metadataType", num(0.0)), ("title", J::s(if m.title.is_empty() { &m.name } else { &m.title }))];
    if !m.line.is_empty() {
        meta.push(("subtitle", J::s(&m.line)));
    }
    if !m.poster.is_empty() {
        meta.push(("images", arr(vec![obj(&[("url", J::s(&m.poster))])])));
    }
    let mut media = vec![("contentId", J::s(&m.url)), ("streamType", J::s("BUFFERED")), ("contentType", J::s(&m.mime)), ("metadata", obj(&meta))];
    if m.dur > 0.0 {
        media.push(("duration", num(m.dur)));
    }
    if !tracks.is_empty() {
        media.push(("tracks", arr(tracks)));
        media.push(("textTrackStyle", obj(&[("backgroundColor", J::s("#00000000")), ("foregroundColor", J::s("#FFFFFFFF")), ("edgeType", J::s("OUTLINE")), ("edgeColor", J::s("#000000FF")), ("fontScale", num(1.0))])));
    }
    let on = sub.filter(|i| *i < m.subs.len()).map(|i| num(i as f64 + 1.0));
    vec![("autoplay", J::Bool(true)), ("currentTime", num(start.max(0.0))), ("media", obj(&media)), ("activeTrackIds", arr(on.into_iter().collect()))]
}

impl Screen for Cast {
    fn load(&mut self, m: &Media, start: f64, sub: Option<usize>, wait: &mut dyn FnMut(u64) -> Result<(), Fault>) -> Result<(), Fault> {
        self.refused = false;
        // (A second time when the player was closed or started anew just then.)
        for _ in 0..2 {
            if self.transport.is_empty() || self.app_gone {
                self.app_gone = false;
                self.transport.clear();
                self.ask("receiver-0", RECEIVER, "LAUNCH", vec![("appId", J::s(APP))])?;
                self.until(20, wait, |c| !c.transport.is_empty())?;
            }
            let to = self.transport.clone();
            self.look = Look { volume: self.look.volume, ..Look::default() };
            self.loading = true;
            self.media = None;
            self.load_req = self.ask(&to, MEDIA, "LOAD", load_body(m, start, sub))?;
            self.until(30, wait, |c| !c.loading || c.app_gone)?;
            if !self.loading {
                break;
            }
        }
        if self.loading {
            return Err(Fault::Slow);
        }
        self.until(30, wait, |c| matches!(c.look.state, State::Playing | State::Paused) || c.look.ended.is_some() || c.app_gone)
    }

    fn play(&mut self) -> Result<(), Fault> {
        self.ask_media("PLAY", vec![])
    }

    fn pause(&mut self) -> Result<(), Fault> {
        self.ask_media("PAUSE", vec![])
    }

    fn seek(&mut self, to: f64) -> Result<(), Fault> {
        self.ask_media("SEEK", vec![("currentTime", num(to.max(0.0)))])?;
        self.look.pos = Some(to);
        self.at = Instant::now();
        Ok(())
    }

    fn volume(&mut self, v: f64) -> Result<(), Fault> {
        let v = v.clamp(0.0, 1.0);
        self.ask("receiver-0", RECEIVER, "SET_VOLUME", vec![("volume", obj(&[("level", num(v))]))])?;
        self.ask("receiver-0", RECEIVER, "SET_VOLUME", vec![("volume", obj(&[("muted", J::Bool(false))]))])?;
        self.look.volume = Some(v);
        Ok(())
    }

    fn sub(&mut self, m: &Media, i: Option<usize>) -> Result<bool, Fault> {
        let on = i.filter(|i| *i < m.subs.len()).map(|i| num(i as f64 + 1.0));
        self.ask_media("EDIT_TRACKS_INFO", vec![("activeTrackIds", arr(on.into_iter().collect()))])?;
        Ok(true)
    }

    fn look(&mut self) -> Result<Look, Fault> {
        if self.asked.elapsed() > Duration::from_millis(1500) && !self.app_gone && !self.transport.is_empty() {
            self.asked = Instant::now();
            let to = self.transport.clone();
            self.ask(&to, MEDIA, "GET_STATUS", vec![])?;
        }
        self.pump()?;
        if self.refused {
            return Err(Fault::Refused);
        }
        let mut l = self.look.clone();
        if l.state == State::Playing {
            l.pos = l.pos.map(|p| p + self.at.elapsed().as_secs_f64().min(5.0));
        }
        if self.app_gone && l.ended.is_none() {
            l.state = State::Idle;
            l.ended = Some(false);
        }
        Ok(l)
    }

    fn stop(&mut self) {
        let _ = self.ask_media("STOP", vec![]);
        let id = self.app_session.clone();
        if !id.is_empty() {
            let _ = self.ask("receiver-0", RECEIVER, "STOP", vec![("sessionId", J::s(&id))]);
        }
        let _ = self.send("receiver-0", CONNECTION, &obj(&[("type", J::s("CLOSE"))]));
    }

    fn has_volume(&self) -> bool {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::super::Sub;
    use super::*;

    #[test]
    fn envelope() {
        let m = Msg { from: "a".into(), to: "receiver-0".into(), ns: "n".into(), text: "{\"x\":\"ا\"}".repeat(40) };
        let b = pack(&m);
        assert_eq!(u32::from_be_bytes([b[0], b[1], b[2], b[3]]) as usize, b.len() - 4);
        assert_eq!(unpack(&b[4..]).unwrap(), m);
        assert_eq!(&b[4..12], &[8, 0, 0x12, 1, b'a', 0x1a, 10, b'r']);
        for n in 4..b.len() {
            let _ = unpack(&b[4..n]);
        }
        assert!(unpack(&[0x12, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]).is_none());
    }

    #[test]
    fn load_message() {
        let m = Media { url: "http://192.168.1.2:5/t/v/a.mp4".into(), name: "a.mp4".into(), mime: "video/mp4".into(), title: "T".into(), line: "Episode 2".into(), poster: "http://p/x.jpg".into(), dur: 0.0, subs: vec![Sub { name: "العربية".into(), lang: String::new(), srt_url: String::new(), vtt_url: "http://192.168.1.2:5/t/s/0.vtt".into() }] };
        let j = obj(&load_body(&m, 12.5, Some(0))).to_json();
        assert!(j.contains("\"currentTime\":12.5"), "{}", j);
        assert!(j.contains("\"activeTrackIds\":[1]"));
        assert!(j.contains("\"language\":\"und\""));
        assert!(j.contains("\"subtitle\":\"Episode 2\""));
        let j = obj(&load_body(&m, 0.0, None)).to_json();
        assert!(j.contains("\"activeTrackIds\":[]"));
    }
}
