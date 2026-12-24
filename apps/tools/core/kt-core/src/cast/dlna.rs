//! A DLNA television: UPnP AVTransport (play, pause, seek, stop, position) and RenderingControl (volume) over SOAP.
//!
//! The envelope, the DIDL-Lite of a video, what Sony and Panasonic want before «Play» and how a refused «Play» is
//! read follow Harbor's cast module — MIT License, Copyright (c) 2026 Harbor; see NOTICE.md.

use super::net::{self, esc, tag, Url};
use super::{Device, Fault, Look, Media, Screen, State};
use std::time::Duration;

const FLAGS: &str = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
/// What the server says beside the bytes (contentFeatures.dlna.org).
pub const FEATURES: &str = FLAGS;

pub struct Tv {
    av: Url,
    av_type: String,
    rc: Option<Url>,
    rc_type: String,
    /// Sony and Panasonic: an empty player first, and a moment before «Play».
    slow: bool,
    /// The address last given, to notice another device's video.
    current: String,
    looks: u32,
    volume: Option<f64>,
    can_pause: bool,
}

fn hms(s: f64) -> String {
    let t = s.max(0.0) as u64;
    format!("{}:{:02}:{:02}", t / 3600, t / 60 % 60, t % 60)
}

/// «0:12:03.500» → seconds; None for NOT_IMPLEMENTED and the like.
fn secs(s: &str) -> Option<f64> {
    let mut t = 0.0;
    let p: Vec<&str> = s.trim().split(':').collect();
    if p.len() < 2 || p.len() > 3 {
        return None;
    }
    for x in p {
        let n: f64 = x.split('/').next()?.parse().ok()?;
        if !(0.0..1.0e6).contains(&n) {
            return None;
        }
        t = t * 60.0 + n;
    }
    Some(t)
}

pub fn didl(m: &Media, sub: Option<usize>) -> String {
    let mut res = format!("<res protocolInfo=\"http-get:*:{}:{}\"", esc(&m.mime), FLAGS);
    if m.dur > 0.0 {
        res.push_str(&format!(" duration=\"{}.000\"", hms(m.dur)));
    }
    if let (Some(srt), true) = (sub.and_then(|i| m.subs.get(i)), sub.is_some()) {
        res.push_str(&format!(" pv:subtitleFileUri=\"{0}\" pv:subtitleFileType=\"SRT\"", esc(&srt.srt_url)));
    }
    res.push_str(&format!(">{}</res>", esc(&m.url)));
    let subs = match sub.and_then(|i| m.subs.get(i)) {
        Some(s) => format!("<res protocolInfo=\"http-get:*:text/srt:*\">{0}</res><sec:CaptionInfoEx sec:type=\"srt\">{0}</sec:CaptionInfoEx><sec:CaptionInfo sec:type=\"srt\">{0}</sec:CaptionInfo>", esc(&s.srt_url)),
        None => String::new(),
    };
    let art = if m.poster.is_empty() { String::new() } else { format!("<upnp:albumArtURI>{}</upnp:albumArtURI>", esc(&m.poster)) };
    let title = if m.title.is_empty() { m.name.clone() } else if m.line.is_empty() { m.title.clone() } else { format!("{} - {}", m.title, m.line) };
    format!(
        "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\" xmlns:dlna=\"urn:schemas-dlna-org:metadata-1-0/\" xmlns:sec=\"http://www.sec.co.kr/\" xmlns:pv=\"http://www.pv.com/pvns/\"><item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>{}</dc:title><upnp:class>object.item.{}</upnp:class>{}{}{}</item></DIDL-Lite>",
        esc(&title), if m.mime.starts_with("audio/") { "audioItem.musicTrack" } else { "videoItem" }, art, res, subs
    )
}

/// What a refused command says: the UPnP error's number, or 0 when no answer came.
#[derive(Debug)]
struct No(u32);

impl Tv {
    pub fn new(d: &Device) -> Result<Tv, Fault> {
        let who = format!("{} {} {}", d.maker, d.model, d.name).to_lowercase();
        Ok(Tv {
            av: Url::parse(&d.av).ok_or(Fault::Lost)?,
            av_type: if d.av_type.is_empty() { "urn:schemas-upnp-org:service:AVTransport:1".into() } else { d.av_type.clone() },
            rc: Url::parse(&d.rc),
            rc_type: if d.rc_type.is_empty() { "urn:schemas-upnp-org:service:RenderingControl:1".into() } else { d.rc_type.clone() },
            slow: who.contains("sony") || who.contains("bravia") || who.contains("panasonic") || who.contains("viera"),
            current: String::new(),
            looks: 0,
            volume: None,
            can_pause: true,
        })
    }

    fn soap(&self, url: &Url, ty: &str, action: &str, args: &str) -> Result<String, No> {
        let body = format!(
            "<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:{0} xmlns:u=\"{1}\"><InstanceID>0</InstanceID>{2}</u:{0}></s:Body></s:Envelope>",
            action, esc(ty), args
        );
        let h = [("Content-Type", "text/xml; charset=\"utf-8\"".to_string()), ("SOAPAction", format!("\"{}#{}\"", ty, action))];
        let r = net::request("POST", url, &h, &body, Duration::from_millis(5000)).map_err(|_| No(0))?;
        let t = r.text();
        if r.status == 200 {
            return Ok(t);
        }
        Err(No(tag(&t, "errorCode").and_then(|c| c.trim().parse().ok()).unwrap_or(500)))
    }

    fn av(&self, action: &str, args: &str) -> Result<String, No> {
        self.soap(&self.av, &self.av_type, action, args)
    }

    fn state(&self) -> Result<State, No> {
        let t = self.av("GetTransportInfo", "")?;
        Ok(match tag(&t, "CurrentTransportState").unwrap_or_default().trim().to_ascii_uppercase().as_str() {
            "PLAYING" => State::Playing,
            "PAUSED_PLAYBACK" | "PAUSED" => State::Paused,
            "TRANSITIONING" => State::Buffering,
            _ => State::Idle,
        })
    }

    fn play_cmd(&self) -> Result<(), No> {
        self.av("Play", "<Speed>1</Speed>").map(|_| ())
    }

    fn started(&self) -> bool {
        matches!(self.state(), Ok(State::Playing | State::Buffering))
    }
}

impl Screen for Tv {
    fn load(&mut self, m: &Media, start: f64, sub: Option<usize>, wait: &mut dyn FnMut(u64) -> Result<(), Fault>) -> Result<(), Fault> {
        if self.slow || !self.current.is_empty() {
            let _ = self.av("Stop", "");
            wait(200)?;
        }
        let set = |meta: &str| self.av("SetAVTransportURI", &format!("<CurrentURI>{}</CurrentURI><CurrentURIMetaData>{}</CurrentURIMetaData>", esc(&m.url), esc(meta)));
        match set(&didl(m, sub)) {
            Ok(_) => {}
            Err(No(0)) => return Err(Fault::Lost),
            // (A television that does not like the description may still take the bare address.)
            Err(No(_)) => match set("") {
                Ok(_) => {}
                Err(No(0)) => return Err(Fault::Lost),
                Err(No(_)) => return Err(Fault::Refused),
            },
        }
        self.current = m.url.clone();
        wait(if self.slow { 400 } else { 60 })?;
        // «Play» may be answered 701 («not now») while the television reads the file's start, or has already begun.
        let mut tries = 0;
        while let Err(No(code)) = self.play_cmd() {
            if self.started() {
                break;
            }
            tries += 1;
            if tries > 8 || (code != 701 && code != 0 && code != 500 && code != 501 && tries > 2) {
                return Err(if code == 0 { Fault::Lost } else { Fault::Refused });
            }
            wait(600)?;
        }
        let mut idle = 0;
        for i in 0.. {
            match self.state() {
                Ok(State::Playing) => break,
                Ok(State::Idle) => {
                    idle += 1;
                    if idle > 8 {
                        return Err(Fault::Refused);
                    }
                }
                Ok(State::Paused) => {
                    let _ = self.play_cmd();
                }
                _ => {}
            }
            if i > 50 {
                return Err(Fault::Slow);
            }
            wait(400)?;
        }
        if start > 3.0 {
            // (Only a playing television jumps; the first jump is often dropped.)
            for i in 0..4 {
                wait(if i == 0 { 500 } else { 900 })?;
                if self.av("Seek", &format!("<Unit>REL_TIME</Unit><Target>{}</Target>", hms(start))).is_err() {
                    continue;
                }
                wait(700)?;
                let at = self.av("GetPositionInfo", "").ok().and_then(|t| secs(&tag(&t, "RelTime")?));
                if at.is_none_or(|p| (p - start).abs() < 30.0) {
                    break;
                }
            }
        }
        Ok(())
    }

    fn play(&mut self) -> Result<(), Fault> {
        match self.play_cmd() {
            Ok(()) => Ok(()),
            Err(_) if self.started() => Ok(()),
            Err(No(0)) => Err(Fault::Lost),
            Err(No(_)) => Err(Fault::Refused),
        }
    }

    fn pause(&mut self) -> Result<(), Fault> {
        match self.av("Pause", "") {
            Ok(_) => Ok(()),
            Err(No(0)) => Err(Fault::Lost),
            Err(No(_)) => {
                self.can_pause = !matches!(self.state(), Ok(State::Playing));
                Err(Fault::Refused)
            }
        }
    }

    fn seek(&mut self, to: f64) -> Result<(), Fault> {
        let t = format!("<Target>{}</Target>", hms(to));
        match self.av("Seek", &format!("<Unit>REL_TIME</Unit>{}", t)) {
            Ok(_) => Ok(()),
            Err(No(0)) => Err(Fault::Lost),
            Err(No(_)) => self.av("Seek", &format!("<Unit>ABS_TIME</Unit>{}", t)).map(|_| ()).map_err(|_| Fault::Refused),
        }
    }

    fn volume(&mut self, v: f64) -> Result<(), Fault> {
        let u = self.rc.as_ref().ok_or(Fault::Refused)?;
        let n = (v.clamp(0.0, 1.0) * 100.0).round();
        self.soap(u, &self.rc_type, "SetVolume", &format!("<Channel>Master</Channel><DesiredVolume>{}</DesiredVolume>", n)).map_err(|_| Fault::Refused)?;
        if n > 0.0 {
            let _ = self.soap(u, &self.rc_type, "SetMute", "<Channel>Master</Channel><DesiredMute>0</DesiredMute>");
        }
        self.volume = Some(n / 100.0);
        Ok(())
    }

    /// UPnP has no command for it: the engine loads the same video again with the other subtitle.
    fn sub(&mut self, _: &Media, _: Option<usize>) -> Result<bool, Fault> {
        Ok(false)
    }

    fn look(&mut self) -> Result<Look, Fault> {
        let state = self.state().map_err(|_| Fault::Lost)?;
        let p = self.av("GetPositionInfo", "").map_err(|_| Fault::Lost)?;
        if self.looks % 5 == 0 {
            if let Some(u) = &self.rc {
                self.volume = self.soap(u, &self.rc_type, "GetVolume", "<Channel>Master</Channel>").ok().and_then(|t| tag(&t, "CurrentVolume")?.trim().parse::<f64>().ok()).map(|v| (v / 100.0).clamp(0.0, 1.0)).or(self.volume);
            }
        }
        self.looks += 1;
        // (Another phone's video on the same television: ours has ended there.)
        let uri = tag(&p, "TrackURI").unwrap_or_default();
        let other = uri.starts_with("http") && !self.current.is_empty() && token_of(&uri) != token_of(&self.current);
        Ok(Look {
            state: if other { State::Idle } else { state },
            pos: tag(&p, "RelTime").and_then(|s| secs(&s)),
            dur: tag(&p, "TrackDuration").and_then(|s| secs(&s)).filter(|d| *d > 0.0),
            volume: self.volume,
            ended: None,
            taken: other,
        })
    }

    fn stop(&mut self) {
        let _ = self.av("Stop", "");
        self.current.clear();
    }

    fn has_volume(&self) -> bool {
        self.rc.is_some()
    }
}

/// The session's word in an address of ours, whatever the television did to the rest of it.
fn token_of(u: &str) -> &str {
    u.split('/').nth(3).unwrap_or("")
}

#[cfg(test)]
mod tests {
    use super::super::Sub;
    use super::*;

    #[test]
    fn times() {
        assert_eq!(hms(3723.9), "1:02:03");
        assert_eq!(hms(-4.0), "0:00:00");
        assert_eq!(secs("0:12:03.500"), Some(723.5));
        assert_eq!(secs("00:05"), Some(5.0));
        assert_eq!(secs("NOT_IMPLEMENTED"), None);
        assert_eq!(secs("99999999:00:00"), None);
    }

    #[test]
    fn description_of_a_video() {
        let m = Media { url: "http://192.168.1.2:5000/tok/v/A%20%26%20B.mkv".into(), name: "A & B.mkv".into(), mime: "video/x-matroska".into(), title: "A <b>".into(), line: "S1".into(), poster: String::new(), dur: 61.0, subs: vec![Sub { name: "ar".into(), lang: "ar".into(), srt_url: "http://192.168.1.2:5000/tok/s/0.srt".into(), vtt_url: String::new() }] };
        let d = didl(&m, Some(0));
        assert!(d.contains("<dc:title>A &lt;b&gt; - S1</dc:title>"));
        assert!(d.contains("http-get:*:video/x-matroska:DLNA.ORG_OP=01"));
        assert!(d.contains("duration=\"0:01:01.000\""));
        assert!(d.contains("sec:type=\"srt\">http://192.168.1.2:5000/tok/s/0.srt</sec:CaptionInfoEx>"));
        assert!(!didl(&m, None).contains(".srt"));
        assert!(!didl(&m, Some(7)).contains(".srt"));
    }

    #[test]
    fn our_own_address() {
        assert_eq!(token_of("http://10.0.0.1:80/abc/v/x"), "abc");
        assert_eq!(token_of("x"), "");
    }
}
