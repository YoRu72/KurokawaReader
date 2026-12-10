// The music engine: a second mpv core of its own, sound only (no video, no window), beside the video player's — a
// queue of files or addresses played in order, ReplayGain, a volume ceiling, exclusive output, the output device; it
// pauses when a video starts (imp.rs open). Its state goes to the page as kt:music events ({ prop, value } / { event }).
use super::*;

const MUSIC_EVENT: &str = "kt:music";
static MUSIC: Mutex<Option<Arc<Mpv>>> = Mutex::new(None);
static MUSIC_GEN: AtomicU64 = AtomicU64::new(0);

fn f_of(o: &Value, k: &str, d: f64) -> f64 {
    o.get(k).and_then(|v| v.as_f64()).filter(|v| v.is_finite()).unwrap_or(d)
}

/// The settings as mpv's: ReplayGain (off / track / album, no clipping guard, no pre-amp), the ceiling (1–6 × 100 %),
/// exclusive output, the device.
pub fn audio_rows(o: &Value) -> Vec<(&'static str, String)> {
    let rg = match o.get("replayGain").and_then(|v| v.as_str()).unwrap_or("track") {
        "album" => "album",
        "off" => "no",
        _ => "track",
    };
    let ceiling = f_of(o, "ceiling", 2.0).clamp(1.0, 6.0);
    let dev = o.get("device").and_then(|v| v.as_str()).filter(|d| !d.is_empty() && !d.contains(['\r', '\n'])).unwrap_or("auto");
    vec![
        ("replaygain", rg.to_string()),
        ("replaygain-clip", "no".into()),
        ("replaygain-preamp", "0".into()),
        ("replaygain-fallback", "0".into()),
        ("volume-max", format!("{}", (ceiling * 100.0).round())),
        ("audio-exclusive", if o.get("exclusive").and_then(|v| v.as_bool()).unwrap_or(false) { "yes" } else { "no" }.into()),
        ("audio-device", dev.to_string()),
    ]
}

fn current() -> Option<Arc<Mpv>> {
    MUSIC.lock().ok().and_then(|g| g.clone())
}

/// play({ urls, index?, volume?, replayGain?, ceiling?, exclusive?, device? }): the queue loaded in a new core (the
/// one before let go), from `index`.
pub fn play(app: &AppHandle, o: &Value) -> Result<(), String> {
    let urls: Vec<String> = o.get("urls").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).filter(|s| !s.trim().is_empty()).collect()).unwrap_or_default();
    if urls.is_empty() {
        return Err("nothing to play".into());
    }
    stop();
    let lib = load_lib(app)?;
    let ctx = unsafe { (lib.create)() };
    if ctx.is_null() {
        return Err("music mpv: mpv_create failed".into());
    }
    let mpv = Mpv { lib: lib.clone(), ctx };
    for (k, v) in [("title", "Kurokawa Tools Music"), ("audio-client-name", "Kurokawa Tools Music"), ("terminal", "no"), ("video", "no"), ("vo", "null"), ("force-window", "no"), ("idle", "yes"), ("keep-open", "no"), ("ytdl", "no"), ("config", "no"), ("input-default-bindings", "no")] {
        let _ = mpv.set_option(k, v);
    }
    let rc = unsafe { (lib.initialize)(ctx) };
    if rc < 0 {
        return Err(format!("music mpv init: {}", mpv.err(rc)));
    }
    for (k, v) in [("cache", "yes"), ("cache-secs", "30"), ("cache-pause", "yes"), ("network-timeout", "30")] {
        let _ = mpv.set_property(k, v);
    }
    for (k, v) in audio_rows(o) {
        if let Err(e) = mpv.set_property(k, &v) {
            eprintln!("[kt::music] {}={} rejected: {}", k, v, e);
        }
    }
    let volume = f_of(o, "volume", 82.0).clamp(0.0, 600.0);
    let _ = mpv.set_property("volume", &format!("{}", volume));
    for (i, (name, fmt)) in [("time-pos", FORMAT_DOUBLE), ("duration", FORMAT_DOUBLE), ("pause", FORMAT_FLAG), ("playlist-pos", FORMAT_INT64), ("media-title", FORMAT_STRING), ("idle-active", FORMAT_FLAG), ("volume", FORMAT_DOUBLE)].iter().enumerate() {
        let n = cstr(name)?;
        unsafe { (lib.observe_property)(ctx, 100 + i as u64, n.as_ptr(), *fmt) };
    }
    for (i, u) in urls.iter().enumerate() {
        mpv.command(&["loadfile", u, if i == 0 { "replace" } else { "append" }])?;
    }
    let index = o.get("index").and_then(|v| v.as_u64()).unwrap_or(0).min(urls.len() as u64 - 1);
    if index > 0 {
        let _ = mpv.command(&["playlist-play-index", &index.to_string()]);
    }
    let mpv = Arc::new(mpv);
    let gen = MUSIC_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    if let Ok(mut g) = MUSIC.lock() {
        *g = Some(mpv.clone());
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let emit = |p: Value| {
            if MUSIC_GEN.load(Ordering::SeqCst) == gen {
                let _ = app.emit(MUSIC_EVENT, p);
            }
        };
        let mut last_time = Instant::now() - Duration::from_secs(1);
        loop {
            if MUSIC_GEN.load(Ordering::SeqCst) != gen {
                break;
            }
            let ev = unsafe { (mpv.lib.wait_event)(mpv.ctx, 0.5) };
            if ev.is_null() {
                continue;
            }
            let ev = unsafe { &*ev };
            match ev.event_id {
                EVENT_SHUTDOWN => break,
                EVENT_PROPERTY_CHANGE => {
                    let p = unsafe { &*(ev.data as *const EventProperty) };
                    let name = unsafe { CStr::from_ptr(p.name) }.to_string_lossy().into_owned();
                    // (The place at most four times a second.)
                    if name == "time-pos" {
                        if last_time.elapsed() < Duration::from_millis(250) {
                            continue;
                        }
                        last_time = Instant::now();
                    }
                    emit(json!({ "prop": name, "value": unsafe { property_value(p) } }));
                }
                EVENT_FILE_LOADED => emit(json!({ "event": "loaded" })),
                EVENT_END_FILE => {
                    let ef = unsafe { &*(ev.data as *const EventEndFile) };
                    emit(json!({ "event": "end", "error": ef.reason == END_FILE_REASON_ERROR }));
                }
                _ => {}
            }
        }
    });
    Ok(())
}

/// command({ op: pause | seek | volume | next | prev | index | audio, … }).
pub fn command(o: &Value) -> Result<(), String> {
    let mpv = current().ok_or("no music playing")?;
    match o.get("op").and_then(|v| v.as_str()).unwrap_or("") {
        "pause" => mpv.set_property("pause", if o.get("paused").and_then(|v| v.as_bool()).unwrap_or(true) { "yes" } else { "no" }),
        "seek" => mpv.command(&["seek", &format!("{:.3}", f_of(o, "pos", 0.0).max(0.0)), "absolute"]),
        "volume" => mpv.set_property("volume", &format!("{}", f_of(o, "volume", 82.0).clamp(0.0, 600.0))),
        "next" => mpv.command(&["playlist-next", "force"]),
        "prev" => mpv.command(&["playlist-prev", "force"]),
        "index" => mpv.command(&["playlist-play-index", &o.get("index").and_then(|v| v.as_u64()).unwrap_or(0).to_string()]),
        "audio" => {
            for (k, v) in audio_rows(o) {
                mpv.set_property(k, &v)?;
            }
            Ok(())
        }
        other => Err(format!("unknown music op «{}»", other)),
    }
}

/// The queue let go.
pub fn stop() {
    MUSIC_GEN.fetch_add(1, Ordering::SeqCst);
    let old = MUSIC.lock().ok().and_then(|mut g| g.take());
    if let Some(m) = old {
        let _ = m.command(&["quit"]);
    }
}

/// A video starts: the music paused (true when it was playing).
pub fn pause_for_video() -> bool {
    match current() {
        Some(m) if m.get_property("pause").map(|p| p == "no").unwrap_or(false) => m.set_property("pause", "yes").is_ok(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::audio_rows;
    use serde_json::json;
    #[test]
    fn rows_follow_the_settings() {
        let r = audio_rows(&json!({ "replayGain": "album", "ceiling": 9, "exclusive": true, "device": "wasapi/{x}" }));
        let get = |k: &str| r.iter().find(|x| x.0 == k).map(|x| x.1.clone()).unwrap();
        assert_eq!(get("replaygain"), "album");
        assert_eq!(get("volume-max"), "600");
        assert_eq!(get("audio-exclusive"), "yes");
        assert_eq!(get("audio-device"), "wasapi/{x}");
        let d = audio_rows(&json!({ "replayGain": "off", "device": "a\nb" }));
        assert_eq!(d.iter().find(|x| x.0 == "replaygain").unwrap().1, "no");
        assert_eq!(d.iter().find(|x| x.0 == "audio-device").unwrap().1, "auto");
        assert_eq!(d.iter().find(|x| x.0 == "volume-max").unwrap().1, "200");
    }
}
