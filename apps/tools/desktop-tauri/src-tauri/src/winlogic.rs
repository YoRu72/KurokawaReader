// The rules of the main window's extras, std only (tests/winextras.cjs runs them with `rustc --test`): the graphics
// back end's WebView2 flags, the first window fitted to its screen and a saved place checked against the screens there
// are, the stremio: link handler's registry lines, the process tree's memory added up, Discord's IPC frames and the
// activity it is sent, the taskbar's watch progress, and the thumbnail toolbar's glyphs and icon bytes. The windows,
// the registry and the pipes are winextras.rs, playbar.rs and discord.rs.

/* ---------- the interface's graphics back end (Windows; read before the web view starts) ---------- */

/// The choices offered in Settings, the first being «as the system chooses».
pub const GFX_CHOICES: [&str; 5] = ["auto", "d3d11", "opengl", "vulkan", "software"];

/// WebView2's ANGLE flags for a choice (None: leave WebView2 to choose).
pub fn gfx_flags(choice: &str) -> Option<&'static str> {
    match choice {
        "d3d11" => Some("--use-angle=d3d11"),
        "opengl" => Some("--use-angle=gl"),
        "vulkan" => Some("--use-angle=vulkan"),
        "software" => Some("--use-angle=swiftshader --disable-gpu-compositing"),
        _ => None,
    }
}

/// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS with the choice's flags after what is there; None when nothing changes (no
/// flags, or the variable already names a back end — a person's own setting wins).
pub fn merge_browser_args(existing: &str, choice: &str) -> Option<String> {
    let flags = gfx_flags(choice)?;
    if existing.contains("--use-angle") {
        return None;
    }
    let e = existing.trim();
    Some(if e.is_empty() { flags.to_string() } else { format!("{e} {flags}") })
}

/* ---------- the window on its screen ---------- */

/// A rectangle in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// The share of the work area a first window takes at most (the rest a margin).
pub const FIT_MARGIN: f64 = 0.94;

/// The first window (nothing saved yet): its size kept when it fits in FIT_MARGIN of the work area, else made that
/// big, and centred there either way.
pub fn fit_first(work: Rect, w: i32, h: i32) -> Rect {
    let mw = ((work.w as f64) * FIT_MARGIN).floor() as i32;
    let mh = ((work.h as f64) * FIT_MARGIN).floor() as i32;
    let nw = w.min(mw).max(1);
    let nh = h.min(mh).max(1);
    Rect { x: work.x + (work.w - nw) / 2, y: work.y + (work.h - nh) / 2, w: nw, h: nh }
}

/// How much of a window must lie on a screen for its saved place to be used (a strip its title bar can be grabbed by).
pub const ON_SCREEN_W: i32 = 120;
pub const ON_SCREEN_H: i32 = 40;

/// Whether a saved window would be reachable: some screen shows at least ON_SCREEN_W × ON_SCREEN_H of its top part.
/// (A second screen unplugged since leaves the place on no screen: the window is then put on the main one.)
pub fn on_some_screen(win: Rect, screens: &[Rect]) -> bool {
    let top = Rect { x: win.x, y: win.y, w: win.w, h: win.h.min(ON_SCREEN_H * 2) };
    screens.iter().any(|s| {
        let ix = (top.x + top.w).min(s.x + s.w) - top.x.max(s.x);
        let iy = (top.y + top.h).min(s.y + s.h) - top.y.max(s.y);
        ix >= ON_SCREEN_W.min(win.w) && iy >= ON_SCREEN_H.min(win.h)
    })
}

/* ---------- stremio: links (opt-in) ---------- */

/// reg.exe's lines that make this program the handler of `scheme` for this user (HKCU\Software\Classes).
pub fn scheme_reg_args(scheme: &str, exe: &str) -> Vec<Vec<String>> {
    let key = format!("HKCU\\Software\\Classes\\{scheme}");
    let s = |x: &str| x.to_string();
    vec![
        vec![s("add"), key.clone(), s("/ve"), s("/d"), format!("URL:{scheme}"), s("/f")],
        vec![s("add"), key.clone(), s("/v"), s("URL Protocol"), s("/d"), s(""), s("/f")],
        vec![s("add"), format!("{key}\\shell\\open\\command"), s("/ve"), s("/d"), format!("\"{exe}\" \"%1\""), s("/f")],
    ]
}

/// reg.exe's line that takes it away again.
pub fn scheme_unreg_args(scheme: &str) -> Vec<String> {
    vec!["delete".into(), format!("HKCU\\Software\\Classes\\{scheme}"), "/f".into()]
}

/// Whether `reg query …\shell\open\command /ve`'s output names this program.
pub fn reg_names_exe(out: &str, exe: &str) -> bool {
    let want = exe.to_lowercase();
    out.lines().any(|l| l.contains("REG_SZ") && l.to_lowercase().contains(&want))
}

/// Whether `xdg-mime query default x-scheme-handler/<scheme>`'s answer is one of this program's desktop entries.
pub fn xdg_answer_is_ours(answer: &str, entries: &[String]) -> bool {
    let a = answer.trim();
    !a.is_empty() && entries.iter().any(|e| e == a)
}

/* ---------- the process tree's memory ---------- */

/// One process: its id, its parent's, the memory it holds (bytes).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Proc {
    pub pid: u32,
    pub ppid: u32,
    pub bytes: u64,
}

/// The memory of `root` and every process under it (the web view's, mpv's, aria2's…), and how many there were.
pub fn tree_sum(list: &[Proc], root: u32) -> (u64, usize) {
    let mut seen: Vec<u32> = vec![root];
    let mut i = 0;
    while i < seen.len() {
        let p = seen[i];
        for c in list.iter().filter(|c| c.ppid == p && c.pid != p) {
            if !seen.contains(&c.pid) {
                seen.push(c.pid);
            }
        }
        i += 1;
    }
    let mut total = 0u64;
    let mut n = 0usize;
    for p in list.iter().filter(|p| seen.contains(&p.pid)) {
        total += p.bytes;
        n += 1;
    }
    (total, n)
}

/// `ps -A -o pid= -o ppid= -o rss=` (Linux, a Mac): rss in KiB.
pub fn parse_ps(text: &str) -> Vec<Proc> {
    text.lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            let pid = it.next()?.parse().ok()?;
            let ppid = it.next()?.parse().ok()?;
            let kib: u64 = it.next()?.parse().ok()?;
            Some(Proc { pid, ppid, bytes: kib * 1024 })
        })
        .collect()
}

/* ---------- Discord's local IPC ---------- */

/// One frame: the opcode and the length (little-endian u32 each), then the JSON.
pub fn frame(op: u32, json: &str) -> Vec<u8> {
    let mut v = Vec::with_capacity(8 + json.len());
    v.extend_from_slice(&op.to_le_bytes());
    v.extend_from_slice(&(json.len() as u32).to_le_bytes());
    v.extend_from_slice(json.as_bytes());
    v
}

/// A frame's header read: (opcode, length).
pub fn frame_header(b: &[u8; 8]) -> (u32, u32) {
    (u32::from_le_bytes([b[0], b[1], b[2], b[3]]), u32::from_le_bytes([b[4], b[5], b[6], b[7]]))
}

/// An application ID as Discord gives them: digits only, 15 to 22 of them.
pub fn valid_app_id(id: &str) -> bool {
    let id = id.trim();
    (15..=22).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_digit())
}

/// A JSON string (quotes included).
pub fn json_str(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            '\r' => o.push_str("\\r"),
            '\t' => o.push_str("\\t"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

/// Discord takes 2 to 128 characters (UTF-16 bytes counted loosely) in a text field: cut, and padded when too short.
pub fn rp_text(s: &str) -> Option<String> {
    let t: String = s.trim().chars().take(120).collect();
    match t.chars().count() {
        0 => None,
        1 => Some(format!("{t} ")),
        _ => Some(t),
    }
}

/// What the player tells Discord (the page has applied the person's switches already).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Presence {
    pub details: String,
    pub state: String,
    /// The cover's https address (Discord fetches it itself), when shown.
    pub image: String,
    pub paused: bool,
    /// Seconds since 1970 the video started (now − position) and ends, when the time is shown and it plays.
    pub start: Option<u64>,
    pub end: Option<u64>,
}

/// The SET_ACTIVITY command's JSON («Watching …»; type 3).
pub fn activity_json(pid: u32, p: &Presence, nonce: u64) -> String {
    let mut a: Vec<String> = vec!["\"type\":3".into()];
    if let Some(d) = rp_text(&p.details) {
        a.push(format!("\"details\":{}", json_str(&d)));
    }
    if let Some(s) = rp_text(&p.state) {
        a.push(format!("\"state\":{}", json_str(&s)));
    }
    if !p.paused {
        let mut ts: Vec<String> = Vec::new();
        if let Some(s) = p.start {
            ts.push(format!("\"start\":{s}"));
        }
        if let Some(e) = p.end {
            ts.push(format!("\"end\":{e}"));
        }
        if !ts.is_empty() {
            a.push(format!("\"timestamps\":{{{}}}", ts.join(",")));
        }
    }
    if p.image.starts_with("https://") && p.image.len() <= 256 {
        a.push(format!("\"assets\":{{\"large_image\":{}}}", json_str(&p.image)));
    }
    format!("{{\"cmd\":\"SET_ACTIVITY\",\"args\":{{\"pid\":{pid},\"activity\":{{{}}}}},\"nonce\":\"{nonce}\"}}", a.join(","))
}

/// The command that takes the activity away.
pub fn clear_json(pid: u32, nonce: u64) -> String {
    format!("{{\"cmd\":\"SET_ACTIVITY\",\"args\":{{\"pid\":{pid}}},\"nonce\":\"{nonce}\"}}")
}

/// The handshake (opcode 0).
pub fn handshake_json(app_id: &str) -> String {
    format!("{{\"v\":1,\"client_id\":{}}}", json_str(app_id.trim()))
}

/// The wait before the next try after `fails` failed ones: 2 s doubling, at most a minute.
pub fn backoff_ms(fails: u32) -> u64 {
    (2000u64 << fails.min(5)).min(60_000)
}

/* ---------- the taskbar while a video plays ---------- */

/// The watch progress the taskbar button shows: (fraction 0–1, paused); None when the length is not known.
pub fn watch_progress(pos: f64, dur: f64, paused: bool) -> Option<(f64, bool)> {
    if !(dur.is_finite() && dur > 0.0 && pos.is_finite()) {
        return None;
    }
    Some(((pos / dur).clamp(0.0, 1.0), paused))
}

/* ---------- the thumbnail toolbar's glyphs (drawn here: no picture files in the repository) ---------- */

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Glyph {
    Play,
    Pause,
    Prev,
    Next,
    Back,
    Forward,
    Sound,
    Mute,
}

fn inside_tri(px: f64, py: f64, a: (f64, f64), b: (f64, f64), c: (f64, f64)) -> bool {
    let s = |p: (f64, f64), q: (f64, f64), r: (f64, f64)| (p.0 - r.0) * (q.1 - r.1) - (q.0 - r.0) * (p.1 - r.1);
    let p = (px, py);
    let d1 = s(p, a, b);
    let d2 = s(p, b, c);
    let d3 = s(p, c, a);
    let neg = d1 < 0.0 || d2 < 0.0 || d3 < 0.0;
    let pos = d1 > 0.0 || d2 > 0.0 || d3 > 0.0;
    !(neg && pos)
}

/// Whether the glyph covers the point (in a 0–1 box).
fn covers(g: Glyph, x: f64, y: f64) -> bool {
    let bar = |x0: f64, x1: f64| x >= x0 && x <= x1 && (0.2..=0.8).contains(&y);
    match g {
        Glyph::Play => inside_tri(x, y, (0.28, 0.18), (0.28, 0.82), (0.82, 0.5)),
        Glyph::Pause => bar(0.26, 0.42) || bar(0.58, 0.74),
        Glyph::Next => inside_tri(x, y, (0.2, 0.2), (0.2, 0.8), (0.66, 0.5)) || bar(0.68, 0.8),
        Glyph::Prev => inside_tri(x, y, (0.8, 0.2), (0.8, 0.8), (0.34, 0.5)) || bar(0.2, 0.32),
        Glyph::Forward => inside_tri(x, y, (0.12, 0.22), (0.12, 0.78), (0.5, 0.5)) || inside_tri(x, y, (0.5, 0.22), (0.5, 0.78), (0.88, 0.5)),
        Glyph::Back => inside_tri(x, y, (0.88, 0.22), (0.88, 0.78), (0.5, 0.5)) || inside_tri(x, y, (0.5, 0.22), (0.5, 0.78), (0.12, 0.5)),
        Glyph::Sound | Glyph::Mute => {
            let speaker = (x >= 0.1 && x <= 0.3 && (0.36..=0.64).contains(&y)) || (x >= 0.24 && x <= 0.5 && inside_tri(x, y, (0.1, 0.5), (0.5, 0.12), (0.5, 0.88)));
            let extra = if g == Glyph::Sound {
                let d = ((x - 0.5).powi(2) + (y - 0.5).powi(2)).sqrt();
                x > 0.6 && ((0.16..=0.24).contains(&d) || (0.32..=0.4).contains(&d))
            } else {
                x >= 0.6 && x <= 0.9 && ((x - 0.6) - (y - 0.35)).abs() < 0.06 && (0.35..=0.65).contains(&y) || x >= 0.6 && x <= 0.9 && ((x - 0.6) - (0.65 - y)).abs() < 0.06 && (0.35..=0.65).contains(&y)
            };
            speaker || extra
        }
    }
}

/// The glyph as straight RGBA, `size` × `size`, in `rgb`, 4× supersampled at the edges.
pub fn glyph_rgba(g: Glyph, size: u32, rgb: (u8, u8, u8)) -> Vec<u8> {
    let n = size as usize;
    let mut v = vec![0u8; n * n * 4];
    for py in 0..n {
        for px in 0..n {
            let mut hit = 0u32;
            for sy in 0..4 {
                for sx in 0..4 {
                    let x = (px as f64 + (sx as f64 + 0.5) / 4.0) / n as f64;
                    let y = (py as f64 + (sy as f64 + 0.5) / 4.0) / n as f64;
                    if covers(g, x, y) {
                        hit += 1;
                    }
                }
            }
            let i = (py * n + px) * 4;
            v[i] = rgb.0;
            v[i + 1] = rgb.1;
            v[i + 2] = rgb.2;
            v[i + 3] = ((hit * 255) / 16) as u8;
        }
    }
    v
}

/// An icon resource (what CreateIconFromResourceEx takes): a 32-bit BITMAPINFOHEADER of twice the height, the pixels
/// bottom-up in BGRA, then the 1-bit AND mask (all zero: the alpha says what shows).
pub fn icon_resource(rgba: &[u8], size: u32) -> Vec<u8> {
    let n = size as usize;
    let mask_row = n.div_ceil(32) * 4;
    let mut v: Vec<u8> = Vec::with_capacity(40 + n * n * 4 + mask_row * n);
    let le32 = |v: &mut Vec<u8>, x: u32| v.extend_from_slice(&x.to_le_bytes());
    le32(&mut v, 40);
    le32(&mut v, size);
    le32(&mut v, size * 2);
    v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&32u16.to_le_bytes());
    le32(&mut v, 0);
    le32(&mut v, (n * n * 4) as u32);
    for _ in 0..4 {
        le32(&mut v, 0);
    }
    for row in (0..n).rev() {
        for col in 0..n {
            let i = (row * n + col) * 4;
            let (r, g, b, a) = (rgba.get(i).copied().unwrap_or(0), rgba.get(i + 1).copied().unwrap_or(0), rgba.get(i + 2).copied().unwrap_or(0), rgba.get(i + 3).copied().unwrap_or(0));
            v.extend_from_slice(&[b, g, r, a]);
        }
    }
    v.extend(std::iter::repeat_n(0u8, mask_row * n));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gfx() {
        assert_eq!(gfx_flags("auto"), None);
        assert_eq!(gfx_flags("opengl"), Some("--use-angle=gl"));
        assert_eq!(merge_browser_args("", "d3d11").as_deref(), Some("--use-angle=d3d11"));
        assert_eq!(merge_browser_args("--remote-debugging-port=9222", "vulkan").as_deref(), Some("--remote-debugging-port=9222 --use-angle=vulkan"));
        assert_eq!(merge_browser_args("--use-angle=gl", "d3d11"), None);
        assert_eq!(merge_browser_args("", "auto"), None);
        assert!(merge_browser_args("", "software").unwrap().contains("--disable-gpu-compositing"));
        assert!(GFX_CHOICES.iter().skip(1).all(|c| gfx_flags(c).is_some()));
    }

    #[test]
    fn fit() {
        // A small laptop's work area: the default 1100×780 (at 125 %: 1375×975) made to fit and centred.
        let work = Rect { x: 0, y: 0, w: 1366, h: 728 };
        let r = fit_first(work, 1375, 975);
        assert!(r.w <= 1284 && r.h <= 684, "{r:?}");
        assert_eq!(r.x, (1366 - r.w) / 2);
        assert_eq!(r.y, (728 - r.h) / 2);
        // A big screen keeps the size, centred.
        let big = Rect { x: 1920, y: 0, w: 2560, h: 1400 };
        let r = fit_first(big, 1100, 780);
        assert_eq!((r.w, r.h), (1100, 780));
        assert_eq!(r.x, 1920 + (2560 - 1100) / 2);
    }

    #[test]
    fn on_screen() {
        let main = Rect { x: 0, y: 0, w: 1920, h: 1040 };
        let second = Rect { x: 1920, y: 0, w: 1920, h: 1040 };
        let on_second = Rect { x: 2200, y: 100, w: 1100, h: 780 };
        assert!(on_some_screen(on_second, &[main, second]));
        // The second screen unplugged.
        assert!(!on_some_screen(on_second, &[main]));
        // Only its right edge over the main screen: not reachable enough.
        assert!(!on_some_screen(Rect { x: -1090, y: 100, w: 1100, h: 780 }, &[main]));
        // Its title bar above the screen's top: not reachable.
        assert!(!on_some_screen(Rect { x: 100, y: -900, w: 1100, h: 780 }, &[main]));
        assert!(on_some_screen(Rect { x: 100, y: 100, w: 1100, h: 780 }, &[main]));
    }

    #[test]
    fn scheme() {
        let r = scheme_reg_args("stremio", "C:\\P\\Kurokawa Tools.exe");
        assert_eq!(r.len(), 3);
        assert_eq!(r[0][1], "HKCU\\Software\\Classes\\stremio");
        assert_eq!(r[0][4], "URL:stremio");
        assert_eq!(r[2][4], "\"C:\\P\\Kurokawa Tools.exe\" \"%1\"");
        assert_eq!(scheme_unreg_args("stremio"), vec!["delete", "HKCU\\Software\\Classes\\stremio", "/f"]);
        let out = "\r\nHKEY_CURRENT_USER\\Software\\Classes\\stremio\\shell\\open\\command\r\n    (Default)    REG_SZ    \"C:\\P\\Kurokawa Tools.exe\" \"%1\"\r\n";
        assert!(reg_names_exe(out, "c:\\p\\kurokawa tools.exe"));
        assert!(!reg_names_exe(out, "C:\\Other\\Stremio.exe"));
        let ours = vec!["kurokawa-tools.desktop".to_string()];
        assert!(xdg_answer_is_ours("kurokawa-tools.desktop\n", &ours));
        assert!(!xdg_answer_is_ours("com.stremio.Stremio.desktop\n", &ours));
        assert!(!xdg_answer_is_ours("", &ours));
    }

    #[test]
    fn memory() {
        let ps = "  1     0  1000\n 50     1  2000\n 51    50  3000\n 52    51  4000\n 60     1  9999\n bad line\n";
        let l = parse_ps(ps);
        assert_eq!(l.len(), 5);
        assert_eq!(tree_sum(&l, 50), ((2000 + 3000 + 4000) * 1024, 3));
        assert_eq!(tree_sum(&l, 60), (9999 * 1024, 1));
        // A loop in the parent ids never runs for ever.
        let lp = vec![Proc { pid: 2, ppid: 3, bytes: 1 }, Proc { pid: 3, ppid: 2, bytes: 1 }];
        assert_eq!(tree_sum(&lp, 2), (2, 2));
    }

    #[test]
    fn discord() {
        let f = frame(1, "{}");
        assert_eq!(f, vec![1, 0, 0, 0, 2, 0, 0, 0, b'{', b'}']);
        let mut h = [0u8; 8];
        h.copy_from_slice(&f[..8]);
        assert_eq!(frame_header(&h), (1, 2));
        assert!(valid_app_id("123456789012345678"));
        assert!(!valid_app_id("12345"));
        assert!(!valid_app_id("12345678901234567a"));
        assert_eq!(json_str("a\"b\\c\n"), "\"a\\\"b\\\\c\\n\"");
        assert_eq!(rp_text("x").as_deref(), Some("x "));
        assert_eq!(rp_text("  "), None);
        let p = Presence { details: "Made-up Show".into(), state: "Episode 3".into(), image: "https://img.test/c.jpg".into(), paused: false, start: Some(100), end: Some(1500) };
        let j = activity_json(42, &p, 7);
        assert!(j.starts_with("{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":42,\"activity\":{\"type\":3,"), "{j}");
        assert!(j.contains("\"details\":\"Made-up Show\""));
        assert!(j.contains("\"timestamps\":{\"start\":100,\"end\":1500}"));
        assert!(j.contains("\"large_image\":\"https://img.test/c.jpg\""));
        assert!(j.ends_with("\"nonce\":\"7\"}"));
        let paused = Presence { paused: true, image: "http://plain.test/x.jpg".into(), ..p.clone() };
        let j2 = activity_json(42, &paused, 8);
        assert!(!j2.contains("timestamps") && !j2.contains("assets"), "{j2}");
        assert_eq!(clear_json(9, 1), "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":9},\"nonce\":\"1\"}");
        assert_eq!(handshake_json(" 123 "), "{\"v\":1,\"client_id\":\"123\"}");
        assert_eq!(backoff_ms(0), 2000);
        assert_eq!(backoff_ms(3), 16000);
        assert_eq!(backoff_ms(30), 60000);
    }

    #[test]
    fn progress() {
        assert_eq!(watch_progress(30.0, 120.0, false), Some((0.25, false)));
        assert_eq!(watch_progress(500.0, 120.0, true), Some((1.0, true)));
        assert_eq!(watch_progress(5.0, f64::NAN, false), None);
        assert_eq!(watch_progress(5.0, 0.0, false), None);
    }

    #[test]
    fn glyphs() {
        for g in [Glyph::Play, Glyph::Pause, Glyph::Prev, Glyph::Next, Glyph::Back, Glyph::Forward, Glyph::Sound, Glyph::Mute] {
            let px = glyph_rgba(g, 20, (255, 255, 255));
            assert_eq!(px.len(), 20 * 20 * 4);
            let lit = px.chunks(4).filter(|p| p[3] > 128).count();
            assert!(lit > 20 && lit < 300, "{g:?}: {lit}");
        }
        // Play's point is on the right, Prev's bar on the left.
        let play = glyph_rgba(Glyph::Play, 20, (0, 0, 0));
        assert!(play[(10 * 20 + 7) * 4 + 3] > 200);
        assert_eq!(play[(10 * 20 + 18) * 4 + 3], 0);
        let res = icon_resource(&play, 20);
        assert_eq!(res.len(), 40 + 20 * 20 * 4 + 4 * 20);
        assert_eq!(&res[0..4], &40u32.to_le_bytes());
        assert_eq!(&res[8..12], &40u32.to_le_bytes());
        // Bottom-up: the first pixel row written is the picture's last.
        assert_eq!(res[40 + 3], play[(19 * 20) * 4 + 3]);
    }
}
