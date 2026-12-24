//! The engine against a small television of its own (a UPnP renderer that really fetches what it is given): the whole
//! way, from «load» to the end, a stop on the television, a format refused. The fake with SSDP, mDNS and a Chromecast
//! is tests/castengine.cjs's.

use super::*;
use std::net::TcpListener;

struct Tv {
    state: String,
    uri: String,
    pos: f64,
    at: Option<Instant>,
    vol: u32,
    said: Vec<String>,
    refuse: bool,
}

fn fake(refuse: bool) -> (Device, Arc<Mutex<Tv>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let tv = Arc::new(Mutex::new(Tv { state: "NO_MEDIA_PRESENT".into(), uri: String::new(), pos: 0.0, at: None, vol: 30, said: vec![], refuse }));
    let t = tv.clone();
    std::thread::spawn(move || {
        for c in l.incoming().flatten() {
            let mut c = c;
            let (h, mut b) = net::read_head(&mut c, 1 << 16).unwrap();
            let hs = net::head_lines(&h);
            let len: usize = net::header(&hs, "content-length").unwrap().parse().unwrap();
            while b.len() < len {
                let mut x = [0u8; 4096];
                let n = c.read(&mut x).unwrap();
                b.extend_from_slice(&x[..n]);
            }
            let body = String::from_utf8(b).unwrap();
            let act = net::header(&hs, "soapaction").unwrap().trim_matches('"').split('#').nth(1).unwrap().to_string();
            let mut t = t.lock().unwrap();
            let now = t.pos + t.at.map(|a| a.elapsed().as_secs_f64()).unwrap_or(0.0);
            if !act.starts_with("Get") {
                t.said.push(act.clone());
            }
            let mut err = 0;
            let out = match act.as_str() {
                "SetAVTransportURI" => {
                    t.uri = net::tag(&body, "CurrentURI").unwrap();
                    t.state = "STOPPED".into();
                    t.pos = 0.0;
                    t.at = None;
                    if t.refuse {
                        err = 714;
                    }
                    String::new()
                }
                "Play" => {
                    let r = net::request("GET", &Url::parse(&t.uri).unwrap(), &[], "", Duration::from_secs(2)).unwrap();
                    assert_eq!(r.text(), "the film");
                    t.state = "PLAYING".into();
                    t.pos = now;
                    t.at = Some(Instant::now());
                    String::new()
                }
                "Pause" => {
                    t.pos = now;
                    t.at = None;
                    t.state = "PAUSED_PLAYBACK".into();
                    String::new()
                }
                "Stop" => {
                    t.at = None;
                    t.state = "STOPPED".into();
                    String::new()
                }
                "Seek" => {
                    let x = net::tag(&body, "Target").unwrap();
                    let p: Vec<f64> = x.split(':').map(|x| x.parse().unwrap()).collect();
                    t.pos = p[0] * 3600.0 + p[1] * 60.0 + p[2];
                    t.at = t.at.map(|_| Instant::now());
                    String::new()
                }
                "SetVolume" => {
                    t.vol = net::tag(&body, "DesiredVolume").unwrap().parse().unwrap();
                    String::new()
                }
                "GetVolume" => format!("<CurrentVolume>{}</CurrentVolume>", t.vol),
                "GetTransportInfo" => format!("<CurrentTransportState>{}</CurrentTransportState>", t.state),
                "GetPositionInfo" => format!("<TrackDuration>0:10:00</TrackDuration><TrackURI>{}</TrackURI><RelTime>0:{:02}:{:02}</RelTime>", net::esc(&t.uri), now as u64 / 60, now as u64 % 60),
                _ => String::new(),
            };
            let (st, out) = if err > 0 { ("500 Internal Server Error", format!("<errorCode>{}</errorCode>", err)) } else { ("200 OK", out) };
            let _ = write!(c, "HTTP/1.1 {}\r\nContent-Length: {}\r\n\r\n{}", st, out.len(), out);
        }
    });
    let at = |p: &str| format!("http://127.0.0.1:{}{}", port, p);
    (Device { id: format!("dlna:{}", port), kind: Kind::Dlna, name: "TV".into(), model: String::new(), maker: String::new(), host: "127.0.0.1".into(), port, av: at("/av"), av_type: String::new(), rc: at("/rc"), rc_type: String::new() }, tv)
}

fn film() -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for c in l.incoming().flatten() {
            let mut c = c;
            let _ = net::read_head(&mut c, 1 << 16);
            let _ = c.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\n\r\nthe film");
        }
    });
    format!("http://127.0.0.1:{}/r/x/v/f.mkv", port)
}

fn until(what: &str, f: impl Fn(&J) -> bool) -> J {
    let end = Instant::now() + Duration::from_secs(20);
    loop {
        let s = call("cast.status", &J::Null).unwrap();
        if f(&s) {
            return s;
        }
        assert!(Instant::now() < end, "never {}: {}", what, s.to_json());
        std::thread::sleep(Duration::from_millis(30));
    }
}

fn is(s: &J, w: &str) -> bool {
    s.get("state").and_then(|x| x.as_str()) == Some(w)
}

fn args(d: &Device, url: &str, start: f64) -> J {
    obj(&[("device", d.json()), ("url", J::s(url)), ("name", J::s("f.mkv")), ("mime", J::s("video/x-matroska")), ("start", num(start)), ("tag", J::s("mine")), ("sub", num(0.0)), ("subs", arr(vec![obj(&[("name", J::s("ar")), ("vtt", J::s("WEBVTT")), ("srt", J::s("1"))])]))])
}

// (One test: the engine holds one casting at a time.)
#[test]
fn the_whole_way() {
    let url = film();
    let (d, tv) = fake(false);
    assert!(call("cast.play", &J::Null).is_err());
    assert!(call("cast.load", &args(&d, "http://192.168.1.4/x", 0.0)).is_err(), "only this device's own server is handed on");
    let mut away = d.clone();
    away.host = "8.8.8.8".into();
    assert!(call("cast.load", &args(&away, &url, 0.0)).is_err(), "nothing outside the home network");

    call("cast.load", &args(&d, &url, 125.0)).unwrap();
    let s = until("playing", |s| is(s, "playing"));
    assert!(s.get("pos").unwrap().number() >= 124.0, "begins where it was left: {}", s.to_json());
    assert_eq!(s.get("tag").unwrap().as_str(), Some("mine"));
    let served = tv.lock().unwrap().uri.clone();
    assert!(!served.contains("/r/x/"), "the television never sees the inner address: {}", served);
    call("cast.volume", &obj(&[("to", num(0.45))])).unwrap();
    call("cast.pause", &J::Null).unwrap();
    until("paused", |s| is(s, "paused") && s.get("volume").unwrap().number() == 0.45);
    {
        let t = tv.lock().unwrap();
        assert_eq!((t.state.as_str(), t.vol), ("PAUSED_PLAYBACK", 45));
    }
    call("cast.play", &J::Null).unwrap();
    call("cast.seek", &obj(&[("to", num(300.0))])).unwrap();
    until("at five minutes", |s| is(s, "playing") && s.get("pos").unwrap().number() >= 300.0);
    // Another subtitle: DLNA loads again and goes on from the same place.
    call("cast.sub", &obj(&[("i", num(-1.0))])).unwrap();
    let s = until("the subtitle off", |s| is(s, "playing") && s.get("sub").unwrap().number() == -1.0);
    assert!(s.get("pos").unwrap().number() >= 298.0, "{}", s.to_json());

    // To its end, then the next one on the same casting.
    let item = s.get("item").unwrap().number();
    call("cast.seek", &obj(&[("to", num(598.0))])).unwrap();
    until("near the end", |s| s.get("pos").unwrap().number() >= 598.0);
    std::thread::sleep(Duration::from_millis(1200));
    tv.lock().unwrap().state = "STOPPED".into();
    until("ended", |s| is(s, "ended"));
    assert!(net::request("GET", &Url::parse(&served).unwrap(), &[], "", Duration::from_secs(1)).unwrap().status == 404, "nothing is served between two");
    call("cast.load", &args(&d, &url, 0.0)).unwrap();
    let s = until("the next playing", |s| is(s, "playing"));
    assert_eq!(s.get("item").unwrap().number(), item + 1.0);

    // Stopped with the television's remote: the casting is over, and so is the address.
    std::thread::sleep(Duration::from_millis(1100));
    tv.lock().unwrap().state = "STOPPED".into();
    until("over", |s| is(s, "stopped") && !s.get("open").unwrap().truthy());
    std::thread::sleep(Duration::from_millis(150));
    assert!(net::request("GET", &Url::parse(&served).unwrap(), &[], "", Duration::from_secs(1)).is_err());

    // Stopped, and at once another video for the same television: a casting of its own, not lost with the old one.
    call("cast.load", &args(&d, &url, 0.0)).unwrap();
    let old = until("playing once more", |s| is(s, "playing")).get("session").unwrap().number();
    let hold = tv.lock().unwrap();
    let stop = std::thread::spawn(|| call("cast.stop", &J::Null).unwrap());
    std::thread::sleep(Duration::from_millis(100));
    let (d3, u3) = (d.clone(), url.clone());
    let load = std::thread::spawn(move || call("cast.load", &args(&d3, &u3, 0.0)).unwrap());
    std::thread::sleep(Duration::from_millis(100));
    drop(hold);
    stop.join().unwrap();
    load.join().unwrap();
    let s = until("the one after the stop", |s| is(s, "playing"));
    assert!(s.get("session").unwrap().number() > old, "{}", s.to_json());
    call("cast.stop", &J::Null).unwrap();

    // One that will not take it.
    let (d2, _) = fake(true);
    call("cast.load", &args(&d2, &url, 0.0)).unwrap();
    let s = until("refused", |s| is(s, "error"));
    assert_eq!(s.get("error").unwrap().as_str(), Some("unreached"));
    let s = call("cast.stop", &J::Null).unwrap();
    assert!(!s.get("open").unwrap().truthy());
    // One that is off.
    let mut off = d2.clone();
    let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    off.av = format!("http://127.0.0.1:{}/av", free);
    call("cast.load", &args(&off, &url, 7.0)).unwrap();
    let s = until("lost", |s| is(s, "error"));
    assert_eq!((s.get("error").unwrap().as_str(), s.get("pos").unwrap().number()), (Some("lost"), 7.0));
    call("cast.stop", &J::Null).unwrap();
}
