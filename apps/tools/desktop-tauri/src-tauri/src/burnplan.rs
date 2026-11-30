#![allow(dead_code)]
// Tools 0.24 (Capture, the editor's clips): the PC shell's clip planner — std only, no crate, checked alone with
// `rustc --edition 2021 --test burnplan.rs`. From one request (the segment, the output MP4 / MKV / GIF, the shape and
// where it is cut from, the size, the quality, the sound, the subtitles none / kept / burned in, a stream copy or
// not) it gives the ffmpeg argument lists to try in turn (the hardware encoders the pack reports first, then x264,
// then ffmpeg's own MPEG-4). Burned-in subtitles go through libass's `ass=` filter with complex shaping (HarfBuzz;
// with the simple one an isolated alef or a final ba vanishes in Uthman Taha Naskh), drawn on the whole frame at the
// file's own times, then the shape and the size. Its twin in the page is src/capture/clipPlan.ts: both are run on the
// same table of cases, apps/tools/tests/data/burnplan-cases.txt (the page's by tests/cliplogic.cjs).
//
// The Arabic fallback: in an ASS, Arabic text whose font is missing is given the app's Uthman Taha Naskh, and only
// Arabic text — a style shared with other lines is copied for its Arabic lines.

#[derive(Clone, Debug, PartialEq)]
pub enum Output {
    Mp4,
    Mkv,
    Gif,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Subs {
    None,
    Soft,
    Burn,
}

#[derive(Clone, Debug)]
pub struct Request {
    pub input: String,
    pub out: String,
    pub a: f64,
    pub b: f64,
    pub output: Output,
    /// "original", "16:9", "9:16", "1:1", "4:5".
    pub shape: String,
    pub crop_pos: f64,
    pub src_w: u32,
    pub src_h: u32,
    /// "keep", "1080", "720", "480".
    pub res: String,
    /// "small", "balanced", "best".
    pub quality: String,
    pub mute: bool,
    pub subs: Subs,
    pub ass: Option<String>,
    pub fonts_dir: Option<String>,
    pub soft_track: Option<u32>,
    /// Whether the kept track is text (None: not known — taken as text).
    pub soft_text: Option<bool>,
    pub copy: bool,
    pub gif_fps: u32,
    pub gif_width: u32,
}

impl Default for Request {
    fn default() -> Self {
        Request {
            input: String::new(),
            out: String::new(),
            a: 0.0,
            b: 0.0,
            output: Output::Mp4,
            shape: "original".into(),
            crop_pos: 0.5,
            src_w: 0,
            src_h: 0,
            res: "keep".into(),
            quality: "balanced".into(),
            mute: false,
            subs: Subs::None,
            ass: None,
            fonts_dir: None,
            soft_track: None,
            soft_text: None,
            copy: false,
            gif_fps: 12,
            gif_width: 480,
        }
    }
}

pub fn output_of(s: &str) -> Output {
    match s {
        "mkv" => Output::Mkv,
        "gif" => Output::Gif,
        _ => Output::Mp4,
    }
}
pub fn subs_of(s: &str) -> Subs {
    match s {
        "soft" => Subs::Soft,
        "burn" => Subs::Burn,
        _ => Subs::None,
    }
}

fn r3(x: f64) -> String {
    format!("{:.3}", (x.max(0.0) * 1000.0).round() / 1000.0)
}
fn even(x: f64) -> u32 {
    let v = ((x / 2.0).round() * 2.0) as i64;
    v.max(2) as u32
}

/// A path as a filter graph's option wants it.
pub fn filter_path(p: &str) -> String {
    let mut o = String::with_capacity(p.len() + 8);
    for c in p.chars() {
        match c {
            '\\' => o.push('/'),
            ':' => o.push_str("\\:"),
            '\'' => o.push_str("\\'"),
            '[' => o.push_str("\\["),
            ']' => o.push_str("\\]"),
            ',' => o.push_str("\\,"),
            ';' => o.push_str("\\;"),
            _ => o.push(c),
        }
    }
    o
}

fn ratio(shape: &str) -> Option<(f64, f64)> {
    match shape {
        "16:9" => Some((16.0, 9.0)),
        "9:16" => Some((9.0, 16.0)),
        "1:1" => Some((1.0, 1.0)),
        "4:5" => Some((4.0, 5.0)),
        _ => None,
    }
}
/// The shape cut out of a w×h picture: (width, height, x, y), or None when it already has it.
pub fn crop_box(shape: &str, pos: f64, w: u32, h: u32) -> Option<(u32, u32, u32, u32)> {
    let (rw, rh) = ratio(shape)?;
    if w == 0 || h == 0 {
        return None;
    }
    let p = if pos.is_finite() { pos.max(0.0).min(1.0) } else { 0.5 };
    let (wf, hf) = (w as f64, h as f64);
    if (wf * rh - hf * rw).abs() <= wf.max(hf) * 0.004 * rh {
        return None;
    }
    if wf * rh > hf * rw {
        let cw = (w - (w % 2)).min(even(hf * rw / rh));
        let ch = h - (h % 2);
        Some((cw, ch, ((w - cw) as f64 * p).round() as u32, 0))
    } else {
        let ch = (h - (h % 2)).min(even(wf * rh / rw));
        let cw = w - (w % 2);
        Some((cw, ch, 0, ((h - ch) as f64 * p).round() as u32))
    }
}
pub fn shaped_size(shape: &str, pos: f64, w: u32, h: u32) -> (u32, u32) {
    match crop_box(shape, pos, w, h) {
        Some((cw, ch, _, _)) => (cw, ch),
        None => (w, h),
    }
}
/// The scale filter bringing the shorter side down to `res` (never up), or "".
pub fn scale_filter(res: &str, w: u32, h: u32) -> String {
    let n: u32 = match res.parse() {
        Ok(n) => n,
        Err(_) => return String::new(),
    };
    if w == 0 || h == 0 || w.min(h) <= n {
        return String::new();
    }
    if w >= h {
        format!("scale=-2:{}:flags=lanczos", n)
    } else {
        format!("scale={}:-2:flags=lanczos", n)
    }
}
/// libass on the whole frame at the file's own times, complex shaping asked outright.
pub fn burn_filters(q: &Request) -> Vec<String> {
    let ass = match &q.ass {
        Some(a) if !a.is_empty() => a,
        _ => return Vec::new(),
    };
    let fd = match &q.fonts_dir {
        Some(d) if !d.is_empty() => format!(":fontsdir='{}'", filter_path(d)),
        _ => String::new(),
    };
    vec![format!("setpts=PTS+{}/TB", r3(q.a)), format!("ass='{}'{}:shaping=complex", filter_path(ass), fd), "setpts=PTS-STARTPTS".to_string()]
}
fn crop_text(q: &Request) -> Option<String> {
    crop_box(&q.shape, q.crop_pos, q.src_w, q.src_h).map(|(w, h, x, y)| format!("crop={}:{}:{}:{}", w, h, x, y))
}
/// The picture's filters in order (subtitles, shape, size), without the pixel format.
pub fn picture_filters(q: &Request) -> Vec<String> {
    let mut f = Vec::new();
    if q.subs == Subs::Burn {
        f.extend(burn_filters(q));
    }
    if let Some(c) = crop_text(q) {
        f.push(c);
    }
    let (w, h) = shaped_size(&q.shape, q.crop_pos, q.src_w, q.src_h);
    let s = scale_filter(&q.res, w, h);
    if !s.is_empty() {
        f.push(s);
    }
    f
}

/* ---------- encoders ---------- */
pub const PC_ENCODERS: [&str; 6] = ["h264_nvenc", "h264_qsv", "h264_amf", "h264_videotoolbox", "libx264", "mpeg4"];
pub const PHONE_ENCODERS: [&str; 2] = ["libx264", "mpeg4"];
/// The video encoders in `ffmpeg -encoders`.
pub fn parse_encoders(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in text.lines() {
        let l = line.trim_start();
        let mut it = l.split_whitespace();
        let flags = match it.next() {
            Some(f) => f,
            None => continue,
        };
        let fb = flags.as_bytes();
        if fb.len() != 6 || fb[0] != b'V' || !fb[1..].iter().all(|c| *c == b'.' || c.is_ascii_uppercase()) {
            continue;
        }
        if let Some(name) = it.next() {
            if name != "=" {
                out.push(name.to_string());
            }
        }
    }
    out
}
/// The encoders to try in turn (unknown: x264 then MPEG-4).
pub fn encoder_order(available: Option<&[String]>, phone: bool) -> Vec<String> {
    let want: &[&str] = if phone { &PHONE_ENCODERS } else { &PC_ENCODERS };
    let av = match available {
        Some(a) if !a.is_empty() => a,
        _ => return vec!["libx264".into(), "mpeg4".into()],
    };
    let mut xs: Vec<String> = want.iter().filter(|e| av.iter().any(|x| x == *e)).map(|e| e.to_string()).collect();
    if !xs.iter().any(|e| e == "mpeg4") {
        xs.push("mpeg4".into());
    }
    xs
}
pub fn is_hardware(enc: &str) -> bool {
    ["_nvenc", "_qsv", "_amf", "_videotoolbox", "_mediacodec", "_vaapi"].iter().any(|s| enc.ends_with(s))
}
fn qk(q: &str) -> usize {
    match q {
        "small" => 0,
        "balanced" => 1,
        _ => 2,
    }
}
fn sv(xs: &[&str]) -> Vec<String> {
    xs.iter().map(|s| s.to_string()).collect()
}
/// One encoder's quality arguments.
pub fn encoder_args(enc: &str, q: &str) -> Vec<String> {
    let k = qk(q);
    let n = |a: [u32; 3]| a[k].to_string();
    match enc {
        "h264_nvenc" => { let mut v = sv(&["-c:v", enc, "-preset", "p5", "-rc", "vbr", "-cq"]); v.push(n([30, 24, 19])); v.extend(sv(&["-b:v", "0"])); v }
        "h264_qsv" => { let mut v = sv(&["-c:v", enc, "-preset", "medium", "-global_quality"]); v.push(n([30, 24, 19])); v }
        "h264_amf" => { let mut v = sv(&["-c:v", enc, "-quality", "balanced", "-rc", "cqp", "-qp_i"]); v.push(n([30, 24, 19])); v.push("-qp_p".into()); v.push(n([32, 26, 21])); v }
        "h264_videotoolbox" => { let mut v = sv(&["-c:v", enc, "-q:v"]); v.push(n([45, 60, 75])); v }
        "mpeg4" => { let mut v = sv(&["-c:v", enc, "-q:v"]); v.push(n([8, 5, 3])); v }
        _ => { let mut v = sv(&["-c:v", "libx264", "-preset", if k == 0 { "veryfast" } else { "medium" }, "-crf"]); v.push(n([28, 23, 18])); v }
    }
}
pub fn pix_fmt(enc: &str) -> &'static str {
    if enc == "h264_qsv" || enc == "h264_videotoolbox" || enc == "h264_amf" { "nv12" } else { "yuv420p" }
}

/* ---------- the argument lists ---------- */
pub const COPY_LEAD: f64 = 0.25;
fn muxer(o: &Output) -> &'static str {
    match o {
        Output::Mp4 => "mp4",
        Output::Mkv => "matroska",
        Output::Gif => "gif",
    }
}
/// Whether a stream copy can do it (nothing about the picture changes; a video file).
pub fn can_copy(q: &Request) -> bool {
    if q.output == Output::Gif || q.subs == Subs::Burn {
        return false;
    }
    if crop_box(&q.shape, q.crop_pos, q.src_w, q.src_h).is_some() {
        return false;
    }
    let (w, h) = shaped_size(&q.shape, q.crop_pos, q.src_w, q.src_h);
    if !scale_filter(&q.res, w, h).is_empty() {
        return false;
    }
    !(q.subs == Subs::Soft && q.output == Output::Mp4 && q.soft_text == Some(false))
}
/// Why a kept subtitle cannot go in the box ("" when it can).
pub fn soft_problem(o: &Output, soft_text: Option<bool>) -> &'static str {
    if *o == Output::Gif {
        return "gif";
    }
    if *o == Output::Mp4 && soft_text == Some(false) {
        return "picture-mp4";
    }
    ""
}
fn push(v: &mut Vec<String>, xs: &[&str]) {
    for x in xs {
        v.push(x.to_string());
    }
}
/// The argument list of one attempt with encoder `enc` (ignored for a copy and a GIF).
pub fn clip_args_for(q: &Request, enc: &str) -> Vec<String> {
    // (A copy begins on the keyframe `a`, asked a little after it; its length counted from there.)
    let ss = if q.copy { q.a + COPY_LEAD } else { q.a };
    let len = (q.b - ss).max(0.04);
    let mut args = sv(&["-y", "-hide_banner", "-nostdin", "-ss"]);
    args.push(r3(ss));
    // (A GIF: its length read as an INPUT option — palettegen gives its palette only at the end of its input, so with
    // the length on the output side ffmpeg read the whole rest of the file before writing a frame.)
    if q.output == Output::Gif {
        args.push("-t".into());
        args.push(r3(len));
    }
    args.push("-i".into());
    args.push(q.input.clone());
    if q.output != Output::Gif {
        args.push("-t".into());
        args.push(r3(len));
    }
    let soft = q.subs == Subs::Soft && q.soft_track.is_some() && soft_problem(&q.output, q.soft_text).is_empty();
    let st = q.soft_track.unwrap_or(0);
    let mkv = q.output == Output::Mkv;
    let mp4 = q.output == Output::Mp4;
    if q.output == Output::Gif {
        let mut pre = if q.subs == Subs::Burn { burn_filters(q) } else { Vec::new() };
        if let Some(c) = crop_text(q) {
            pre.push(c);
        }
        let (w, _) = shaped_size(&q.shape, q.crop_pos, q.src_w, q.src_h);
        let gw = if w == 0 { q.gif_width } else { q.gif_width.min(w) };
        pre.push(format!("fps={}", q.gif_fps));
        pre.push(format!("scale={}:-2:flags=lanczos", even(gw as f64)));
        pre.push("split[s0][s1]".into());
        push(&mut args, &["-map", "0:v:0", "-an", "-sn", "-vf"]);
        args.push(format!("{};[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4", pre.join(",")));
        push(&mut args, &["-loop", "0"]);
    } else if q.copy {
        push(&mut args, &["-map", "0:v:0"]);
        if !q.mute {
            push(&mut args, &["-map", "0:a:0?"]);
        }
        if soft {
            args.push("-map".into());
            args.push(format!("0:s:{}", st));
            if mkv {
                push(&mut args, &["-map", "0:t?"]);
            }
        }
        push(&mut args, &["-c", "copy"]);
        if soft && mp4 {
            push(&mut args, &["-c:s", "mov_text"]);
        }
        if q.mute {
            args.push("-an".into());
        }
        if !soft {
            args.push("-sn".into());
        }
        push(&mut args, &["-avoid_negative_ts", "make_zero"]);
    } else {
        let mut vf = picture_filters(q);
        vf.push(format!("format={}", pix_fmt(enc)));
        push(&mut args, &["-map", "0:v:0"]);
        if !q.mute {
            push(&mut args, &["-map", "0:a:0?"]);
        }
        if soft {
            args.push("-map".into());
            args.push(format!("0:s:{}", st));
            if mkv {
                push(&mut args, &["-map", "0:t?"]);
            }
        }
        args.push("-vf".into());
        args.push(vf.join(","));
        args.extend(encoder_args(enc, &q.quality));
        if !q.mute {
            if mkv { push(&mut args, &["-c:a", "copy"]) } else { push(&mut args, &["-c:a", "aac", "-b:a", "160k"]) }
        } else {
            args.push("-an".into());
        }
        if soft {
            push(&mut args, &["-c:s", if mp4 { "mov_text" } else { "copy" }]);
            if mkv {
                push(&mut args, &["-c:t", "copy"]);
            }
        } else {
            args.push("-sn".into());
        }
    }
    if mp4 {
        push(&mut args, &["-movflags", "+faststart"]);
    }
    push(&mut args, &["-progress", "pipe:1", "-nostats", "-f", muxer(&q.output)]);
    args.push(q.out.clone());
    args
}
/// Every attempt in turn: (encoder, its arguments).
pub fn clip_attempts(q: &Request, available: Option<&[String]>, phone: bool) -> Vec<(String, Vec<String>)> {
    if q.copy || q.output == Output::Gif {
        return vec![(if q.copy { "copy" } else { "gif" }.to_string(), clip_args_for(q, ""))];
    }
    encoder_order(available, phone).into_iter().map(|e| { let a = clip_args_for(q, &e); (e, a) }).collect()
}
/// The app's own GIF encoder (gifenc.rs, fed by vtgif.rs): the frames' size — the shape's width held to the GIF's
/// width (never up), even numbers — or (0, 0) when the source's size is not known (vtgif.rs asks ffprobe then).
pub fn gif_frame_size(q: &Request) -> (u32, u32) {
    let (w, h) = shaped_size(&q.shape, q.crop_pos, q.src_w, q.src_h);
    if w == 0 || h == 0 {
        return (0, 0);
    }
    let gw = even(q.gif_width.min(w) as f64);
    (gw, even(h as f64 * gw as f64 / w as f64))
}
/// …and the frames it is fed: the segment decoded with the subtitles drawn in (at the file's own times) and the shape
/// cut out, at the GIF's rate and size, as raw RGBA written to `raw` («pipe:1»: vtgif.rs reads them as they come, so
/// no progress lines there — the frames read are the progress). The page's twin: clipPlan.ts gifFramesArgs.
pub fn gif_frames_args(q: &Request, raw: &str) -> Vec<String> {
    let len = (q.b - q.a).max(0.04);
    let mut args = sv(&["-y", "-hide_banner", "-nostdin", "-ss"]);
    args.push(r3(q.a));
    args.push("-i".into());
    args.push(q.input.clone());
    args.push("-t".into());
    args.push(r3(len));
    let mut vf = if q.subs == Subs::Burn { burn_filters(q) } else { Vec::new() };
    if let Some(c) = crop_text(q) {
        vf.push(c);
    }
    let (gw, gh) = gif_frame_size(q);
    vf.push(format!("fps={}", q.gif_fps));
    vf.push(if gw > 0 { format!("scale={}:{}:flags=lanczos", gw, gh) } else { format!("scale={}:-2:flags=lanczos", even(q.gif_width as f64)) });
    push(&mut args, &["-map", "0:v:0", "-an", "-sn", "-vf"]);
    args.push(vf.join(","));
    push(&mut args, &["-pix_fmt", "rgba", "-nostats", "-f", "rawvideo"]);
    args.push(raw.to_string());
    args
}
/// Stills made into a GIF (the gallery's «frames → GIF»): stage 1's list for ffmpeg's concat reader — each picture
/// shown 1/fps s, the last one written twice (the reader takes the last duration only from a picture after it).
pub fn images_list(files: &[String], fps: u32) -> String {
    let d = format!("{:.6}", 1.0 / fps.max(1) as f64);
    let mut s = String::from("ffconcat version 1.0\n");
    for f in files {
        s.push_str("file '");
        s.push_str(&f.replace('\\', "/").replace('\'', "'\\''"));
        s.push_str("'\nduration ");
        s.push_str(&d);
        s.push('\n');
    }
    if let Some(f) = files.last() {
        s.push_str("file '");
        s.push_str(&f.replace('\\', "/").replace('\'', "'\\''"));
        s.push_str("'\n");
    }
    s
}
/// The frames' size for stills: the first picture's held to `max_w` (never up), even numbers.
pub fn images_size(first_w: u32, first_h: u32, max_w: u32) -> (u32, u32) {
    if first_w == 0 || first_h == 0 {
        return (0, 0);
    }
    let w = even(max_w.max(16).min(first_w) as f64);
    (w, even(first_h as f64 * w as f64 / first_w as f64))
}
/// …and ffmpeg's arguments: every picture fitted into that size (letterboxed when its shape differs), at `fps`, as
/// raw RGBA on stdout.
pub fn images_frames_args(list: &str, fps: u32, w: u32, h: u32) -> Vec<String> {
    let mut a = sv(&["-y", "-hide_banner", "-nostdin", "-f", "concat", "-safe", "0", "-i", list, "-map", "0:v:0", "-an", "-sn", "-vf"]);
    a.push(format!("scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,fps={fps}", w = w, h = h, fps = fps.max(1)));
    push(&mut a, &["-pix_fmt", "rgba", "-nostats", "-f", "rawvideo", "pipe:1"]);
    a
}
/// Joined segments' parts put one after another without re-encoding.
pub fn concat_args(list: &str, out: &str, o: &Output) -> Vec<String> {
    let mut v = sv(&["-y", "-hide_banner", "-nostdin", "-f", "concat", "-safe", "0", "-i", list, "-map", "0", "-c", "copy"]);
    if *o == Output::Mp4 {
        push(&mut v, &["-movflags", "+faststart"]);
    }
    push(&mut v, &["-progress", "pipe:1", "-nostats", "-f", muxer(o), out]);
    v
}
pub fn concat_list(parts: &[String]) -> String {
    let mut s = String::new();
    for p in parts {
        s.push_str("file '");
        s.push_str(&p.replace('\\', "/").replace('\'', "'\\''"));
        s.push_str("'\n");
    }
    s
}

/* ---------- the Arabic fallback ---------- */
pub const FALLBACK_FAMILY: &str = "KFGQPC Uthman Taha Naskh";
pub fn is_arabic(c: char) -> bool {
    let u = c as u32;
    (0x0600..=0x06FF).contains(&u) || (0x0750..=0x077F).contains(&u) || (0x08A0..=0x08FF).contains(&u) || (0xFB50..=0xFDFF).contains(&u) || (0xFE70..=0xFEFF).contains(&u)
}
/// The text without its {…} override blocks (an unclosed «{» stays).
fn plain(s: &str) -> String {
    let mut o = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('{') {
        match rest[i..].find('}') {
            Some(j) => {
                o.push_str(&rest[..i]);
                rest = &rest[i + j + 1..];
            }
            None => break,
        }
    }
    o.push_str(rest);
    o
}
fn has_arabic(s: &str) -> bool {
    plain(s).chars().any(is_arabic)
}
fn starts_ci(l: &str, p: &str) -> bool {
    l.len() >= p.len() && l.is_char_boundary(p.len()) && l[..p.len()].eq_ignore_ascii_case(p)
}
fn fmt_list(l: &str) -> Vec<String> {
    l[7..].split(',').map(|x| x.trim().to_lowercase()).collect()
}
fn index_of(v: &[String], k: &str) -> Option<usize> {
    v.iter().position(|x| x == k)
}
/// The ASS with Arabic text in missing fonts given `family`, and only Arabic text; the fonts replaced.
pub fn ass_arabic_only(ass: &str, have: &[String], family: &str) -> (String, Vec<String>) {
    let mut hv: Vec<String> = have.iter().map(|x| x.trim().to_lowercase()).collect();
    hv.push(family.to_lowercase());
    let missing = |f: &str| -> bool {
        let t = f.trim();
        if t.is_empty() {
            return false;
        }
        let k = t.strip_prefix('@').unwrap_or(t).trim().to_lowercase();
        !hv.iter().any(|x| *x == k)
    };
    let lines: Vec<&str> = ass.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    let mut s_fmt: Vec<String> = Vec::new();
    let mut d_fmt: Vec<String> = Vec::new();
    let mut ar: Vec<String> = Vec::new();
    let mut other: Vec<String> = Vec::new();
    let mut in_styles = false;
    for l in &lines {
        if l.starts_with('[') {
            let t = l.trim().to_lowercase();
            in_styles = t.starts_with("[v4+ styles]") || t.starts_with("[v4 styles]");
        }
        if starts_ci(l, "Format:") {
            if in_styles { s_fmt = fmt_list(l) } else { d_fmt = fmt_list(l) }
        } else if starts_ci(l, "Dialogue:") {
            let body = &l[l.find(':').unwrap() + 1..];
            let p: Vec<&str> = body.split(',').collect();
            let at = index_of(&d_fmt, "text").unwrap_or(9);
            let si = index_of(&d_fmt, "style").unwrap_or(3);
            let st = p.get(si).map(|x| x.trim().to_lowercase()).unwrap_or_default();
            let text = if at < p.len() { p[at..].join(",") } else { String::new() };
            let set = if has_arabic(&text) { &mut ar } else { &mut other };
            if !set.contains(&st) {
                set.push(st);
            }
        }
    }
    let mut changed: Vec<String> = Vec::new();
    let note = |f: &str, changed: &mut Vec<String>| {
        let t = f.trim().to_string();
        if !changed.contains(&t) {
            changed.push(t);
        }
    };
    let mut copies: Vec<String> = Vec::new();
    let mut out: Vec<String> = Vec::new();
    for l in &lines {
        if starts_ci(l, "Style:") {
            let mut p: Vec<String> = l[6..].split(',').map(|x| x.to_string()).collect();
            let name = p[0].trim().to_lowercase();
            let at = index_of(&s_fmt, "fontname").unwrap_or(1);
            let f = p.get(at).map(|x| x.trim().to_string()).unwrap_or_default();
            if ar.contains(&name) && missing(&f) {
                note(&f, &mut changed);
                let lead = if p[at].starts_with(' ') { " " } else { "" };
                p[at] = format!("{}{}", lead, family);
                if other.contains(&name) {
                    copies.push(name);
                    out.push(l.to_string());
                    p[0] = format!("{} KT-AR", p[0]);
                    out.push(format!("Style:{}", p.join(",")));
                    continue;
                }
                out.push(format!("Style:{}", p.join(",")));
                continue;
            }
            out.push(l.to_string());
            continue;
        }
        if starts_ci(l, "Dialogue:") {
            let colon = l.find(':').unwrap();
            let p: Vec<&str> = l[colon + 1..].split(',').collect();
            let at = index_of(&d_fmt, "text").unwrap_or(9);
            let text = if at < p.len() { p[at..].join(",") } else { String::new() };
            if !has_arabic(&text) {
                out.push(l.to_string());
                continue;
            }
            let s_at = index_of(&d_fmt, "style").unwrap_or(3);
            let mut head: Vec<String> = p[..at.min(p.len())].iter().map(|x| x.to_string()).collect();
            if let Some(h) = head.get_mut(s_at) {
                if copies.contains(&h.trim().to_lowercase()) {
                    *h = format!("{} KT-AR", h);
                }
            }
            // \fn<font> up to the next «\» or «}».
            let mut fixed = String::new();
            let mut rest: &str = &text;
            while let Some(i) = rest.find("\\fn") {
                fixed.push_str(&rest[..i + 3]);
                let after = &rest[i + 3..];
                let end = after.find(|c| c == '\\' || c == '}').unwrap_or(after.len());
                let f = &after[..end];
                if missing(f) {
                    note(f, &mut changed);
                    fixed.push_str(family);
                } else {
                    fixed.push_str(f);
                }
                rest = &after[end..];
            }
            fixed.push_str(rest);
            out.push(format!("{}{},{}", &l[..colon + 1], head.join(","), fixed));
            continue;
        }
        out.push(l.to_string());
    }
    (out.join("\n"), changed)
}

/* ---------- the High-quality GIF add-on: a separate program the shell runs (vtgifpack.rs) ---------- */
// Stage 1: ffmpeg writes the frames as numbered PNG files into a work folder of their own (pack_png_args, from the
// same lists as the built-in encoder's stage 1 with only the tail changed); stage 2: the add-on's program made to
// encode them (pack_args). The page's twin: src/capture/clipPlan.ts packArgs / packPngArgs / packDiskNeed /
// packProgress, both run on apps/tools/tests/data/gifpack-cases.txt.

/// The ONE flag table (our setting → the add-on's command-line flag), mirrored by clipPlan.ts PACK_FLAGS and checked
/// against the program's own help text in .github/workflows/pack-gif.yml.
pub const PACK_FLAGS: &[(&str, &str)] = &[
    ("fps", "--fps"),
    ("width", "--width"),
    ("quality", "--quality"),
    ("motion", "--motion-quality"),
    ("lossy", "--lossy-quality"),
    ("fast", "--fast"),
    ("loop", "--repeat"),
    ("out", "-o"),
];
fn flag_of(k: &str) -> &'static str {
    PACK_FLAGS.iter().find(|(a, _)| *a == k).map(|(_, f)| *f).unwrap_or("")
}
/// The most frames one run hands over (each is one argument: a Windows command line holds 32 767 characters).
pub const PACK_MAX_FRAMES: usize = 1500;
/// The frame files' pattern inside the work folder, and the name of the n-th (1-based).
pub const PACK_PATTERN: &str = "frame%06d.png";
pub fn pack_frame_name(n: usize) -> String {
    format!("frame{:06}.png", n)
}

/// One add-on run's settings, as the page sends them (the same as the built-in encoder's).
#[derive(Clone, Debug)]
pub struct PackAsk {
    pub fps: u32,
    pub width: u32,
    /// "small", "balanced", "best".
    pub quality: String,
    /// 0–100 (100: every small change kept); None: the add-on's own (its quality).
    pub motion: Option<u8>,
    /// The lossy AMOUNT 0–100 as our encoder takes it (0: lossless); the add-on is given 100 − it.
    pub lossy: Option<u8>,
    pub fast: bool,
    /// 0 for ever, -1 once (no repeat), n more times — the add-on's own meaning of its repeat count.
    pub loops: i64,
    pub out: String,
}
impl Default for PackAsk {
    fn default() -> Self {
        PackAsk { fps: 12, width: 480, quality: "balanced".into(), motion: None, lossy: None, fast: false, loops: 0, out: String::new() }
    }
}
/// Our quality → the add-on's quality 1–100 (90 is its own default).
pub fn pack_quality(q: &str) -> u32 {
    match q {
        "small" => 70,
        "best" => 100,
        _ => 90,
    }
}
/// Stage 2's arguments: the flags in the table's order, then the frames (names relative to the work folder, which
/// is the program's working folder), in order. Valued long flags as `--flag=value` (so `--repeat=-1` is never read
/// as a flag of its own).
pub fn pack_args(a: &PackAsk, frames: &[String]) -> Vec<String> {
    let mut v: Vec<String> = Vec::new();
    v.push(format!("{}={}", flag_of("fps"), a.fps.clamp(1, 50)));
    v.push(format!("{}={}", flag_of("width"), a.width.clamp(16, 4096)));
    v.push(format!("{}={}", flag_of("quality"), pack_quality(&a.quality)));
    if let Some(m) = a.motion {
        v.push(format!("{}={}", flag_of("motion"), m.clamp(1, 100)));
    }
    if let Some(l) = a.lossy {
        v.push(format!("{}={}", flag_of("lossy"), (100 - l.min(100) as u32).max(1)));
    }
    if a.fast {
        v.push(flag_of("fast").to_string());
    }
    v.push(format!("{}={}", flag_of("loop"), a.loops.clamp(-1, 65535)));
    v.push(flag_of("out").to_string());
    v.push(a.out.clone());
    v.extend(frames.iter().cloned());
    v
}
/// Stage 1 for the add-on: a built-in stage-1 list (gif_frames_args / images_frames_args) with its tail — raw RGBA
/// on a pipe — changed to numbered PNG files in `dir`, with ffmpeg's progress lines on stdout.
pub fn pack_png_args(raw_args: &[String], dir: &str) -> Vec<String> {
    let cut = raw_args.iter().rposition(|x| x == "-pix_fmt").unwrap_or(raw_args.len());
    let mut v: Vec<String> = raw_args[..cut].to_vec();
    let sep = if dir.contains('\\') && !dir.contains('/') { '\\' } else { '/' };
    let d = dir.trim_end_matches(['/', '\\']);
    push(&mut v, &["-pix_fmt", "rgba", "-progress", "pipe:1", "-nostats", "-start_number", "1", "-f", "image2"]);
    v.push(format!("{}{}{}", d, sep, PACK_PATTERN));
    v
}
/// The frames a range gives at `fps` (stage 1 writes at most this many, one more for rounding).
pub fn pack_frame_count(len: f64, fps: u32) -> usize {
    ((len.max(0.0) * fps.max(1) as f64).ceil() as usize).saturating_add(1)
}
/// What the work folder may take: every frame as large as raw RGBA (a PNG is never much larger), the GIF beside them
/// as large as one byte a pixel a frame, and 16 MiB to spare.
pub fn pack_disk_need(w: u32, h: u32, frames: usize) -> u64 {
    let px = w as u64 * h as u64;
    frames as u64 * (px * 4 + 1024) + frames as u64 * px + 16 * 1024 * 1024
}
/// Whether a run fits: the space free where the work folder is against the need (free unknown, 0: refused too —
/// never a disk filled by surprise).
pub fn pack_fits(free: u64, need: u64) -> bool {
    free > 0 && free >= need
}
/// The add-on's progress from a line of its output: «12/40», «Frame 12 / 40», «12 of 40» → (12, 40); None if none.
pub fn pack_progress(line: &str) -> Option<(u32, u32)> {
    let b: Vec<char> = line.chars().collect();
    let mut i = 0;
    let mut best: Option<(u32, u32)> = None;
    let num = |b: &[char], mut j: usize| -> Option<(u32, usize)> {
        let s = j;
        while j < b.len() && b[j].is_ascii_digit() {
            j += 1;
        }
        if j == s || j - s > 9 {
            return None;
        }
        b[s..j].iter().collect::<String>().parse().ok().map(|n| (n, j))
    };
    while i < b.len() {
        if b[i].is_ascii_digit() && (i == 0 || !b[i - 1].is_ascii_digit()) {
            if let Some((n, mut j)) = num(&b, i) {
                while j < b.len() && b[j] == ' ' {
                    j += 1;
                }
                let k = if j < b.len() && b[j] == '/' {
                    Some(j + 1)
                } else if b.len() >= j + 2 && b[j] == 'o' && b[j + 1] == 'f' {
                    Some(j + 2)
                } else {
                    None
                };
                if let Some(mut k) = k {
                    while k < b.len() && b[k] == ' ' {
                        k += 1;
                    }
                    if let Some((m, _)) = num(&b, k) {
                        if m > 0 && n <= m {
                            best = Some((n, m));
                        }
                    }
                }
                i = j.max(i + 1);
                continue;
            }
        }
        i += 1;
    }
    best
}
/// Where one run works and what is removed after it, whatever happens (done, failed, cancelled): the work folder
/// (`<temp>/kt-gifpack-<id>`) and nothing else — the GIF itself is written straight to `out`, outside it.
pub fn pack_work_dir(temp: &str, id: &str) -> String {
    let safe: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).take(80).collect();
    let sep = if temp.contains('\\') && !temp.contains('/') { '\\' } else { '/' };
    format!("{}{}kt-gifpack-{}", temp.trim_end_matches(['/', '\\']), sep, if safe.is_empty() { "run".to_string() } else { safe })
}
pub fn pack_cleanup(work: &str, out: &str) -> Vec<String> {
    // (Never the GIF's own folder: a work folder that would hold the output is no work folder of ours.)
    let o = out.replace('\\', "/");
    let w = work.replace('\\', "/");
    if o.starts_with(&format!("{}/", w.trim_end_matches('/'))) || w.is_empty() {
        return Vec::new();
    }
    vec![work.to_string()]
}

#[cfg(test)]
mod tests {
    use super::*;

    const CASES: &str = include_str!("../../../tests/data/burnplan-cases.txt");

    fn unesc(s: &str) -> String {
        s.replace("\\t", "\t")
    }
    struct Case {
        name: String,
        q: Request,
        available: Option<Vec<String>>,
        phone: bool,
        want: Vec<(String, Vec<String>)>,
        ass_in: Vec<String>,
        have: Vec<String>,
        ass_want: Vec<String>,
        kind: String,
        size: (u32, u32),
    }
    fn cases() -> Vec<Case> {
        let mut out = Vec::new();
        let mut cur: Option<Case> = None;
        for line in CASES.lines() {
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let mut it = line.splitn(3, '\t');
            let k = it.next().unwrap_or("");
            let a = it.next().unwrap_or("");
            let b = it.next().unwrap_or("");
            match k {
                "case" | "asscase" | "framescase" => {
                    if let Some(c) = cur.take() {
                        out.push(c);
                    }
                    cur = Some(Case { name: a.to_string(), q: Request::default(), available: None, phone: false, want: Vec::new(), ass_in: Vec::new(), have: Vec::new(), ass_want: Vec::new(), kind: k.to_string(), size: (0, 0) });
                }
                "set" => {
                    let c = cur.as_mut().unwrap();
                    let q = &mut c.q;
                    match a {
                        "input" => q.input = b.to_string(),
                        "out" => q.out = b.to_string(),
                        "a" => q.a = b.parse().unwrap(),
                        "b" => q.b = b.parse().unwrap(),
                        "output" => q.output = output_of(b),
                        "shape" => q.shape = b.to_string(),
                        "cropPos" => q.crop_pos = b.parse().unwrap(),
                        "srcW" => q.src_w = b.parse().unwrap(),
                        "srcH" => q.src_h = b.parse().unwrap(),
                        "res" => q.res = b.to_string(),
                        "quality" => q.quality = b.to_string(),
                        "mute" => q.mute = b == "true",
                        "subs" => q.subs = subs_of(b),
                        "ass" => q.ass = Some(b.to_string()),
                        "fontsDir" => q.fonts_dir = Some(b.to_string()),
                        "softTrack" => q.soft_track = Some(b.parse().unwrap()),
                        "softText" => q.soft_text = Some(b == "true"),
                        "copy" => q.copy = b == "true",
                        "gifFps" => q.gif_fps = b.parse().unwrap(),
                        "gifWidth" => q.gif_width = b.parse().unwrap(),
                        "available" => c.available = Some(if b.is_empty() { Vec::new() } else { b.split(',').map(|x| x.to_string()).collect() }),
                        "phone" => c.phone = b == "true",
                        other => panic!("unknown field {}", other),
                    }
                }
                "enc" => cur.as_mut().unwrap().want.push((a.to_string(), Vec::new())),
                "arg" => cur.as_mut().unwrap().want.last_mut().unwrap().1.push(unesc(a)),
                "have" => cur.as_mut().unwrap().have.push(a.to_string()),
                "size" => cur.as_mut().unwrap().size = (a.parse().unwrap(), b.parse().unwrap()),
                "in" => cur.as_mut().unwrap().ass_in.push(a.to_string()),
                "want" => cur.as_mut().unwrap().ass_want.push(a.to_string()),
                _ => panic!("bad line {}", line),
            }
        }
        if let Some(c) = cur.take() {
            out.push(c);
        }
        out
    }

    #[test]
    fn the_shared_cases() {
        let cs = cases();
        assert!(cs.len() >= 12, "cases: {}", cs.len());
        for c in cs {
            if c.kind == "asscase" {
                let (got, _) = ass_arabic_only(&c.ass_in.join("\n"), &c.have, FALLBACK_FAMILY);
                assert_eq!(got, c.ass_want.join("\n"), "ass case {}", c.name);
                continue;
            }
            if c.kind == "framescase" {
                // (The GIF encoder's frames: the raw file's path is the case's `out`.)
                assert_eq!(gif_frame_size(&c.q), c.size, "frames case {}: size", c.name);
                assert_eq!(gif_frames_args(&c.q, &c.q.out), c.want[0].1, "frames case {}", c.name);
                continue;
            }
            let got = clip_attempts(&c.q, c.available.as_deref(), c.phone);
            assert_eq!(got.len(), c.want.len(), "case {}: attempts", c.name);
            for (g, w) in got.iter().zip(c.want.iter()) {
                assert_eq!(g.0, w.0, "case {}: encoder", c.name);
                assert_eq!(g.1, w.1, "case {} ({})", c.name, w.0);
            }
        }
    }
    #[test]
    fn shapes() {
        assert_eq!(crop_box("9:16", 0.5, 1920, 1080), Some((608, 1080, 656, 0)));
        assert_eq!(crop_box("1:1", 0.0, 1920, 1080), Some((1080, 1080, 0, 0)));
        assert_eq!(crop_box("1:1", 1.0, 1920, 1080), Some((1080, 1080, 840, 0)));
        assert_eq!(crop_box("16:9", 0.5, 1920, 1080), None);
        assert_eq!(crop_box("16:9", 0.5, 1440, 1080), Some((1440, 810, 0, 135)));
        assert_eq!(crop_box("original", 0.5, 1920, 1080), None);
        assert_eq!(scale_filter("720", 1920, 1080), "scale=-2:720:flags=lanczos");
        assert_eq!(scale_filter("1080", 1280, 720), "", "never up");
        assert_eq!(scale_filter("480", 608, 1080), "scale=480:-2:flags=lanczos");
    }
    #[test]
    fn encoders() {
        let txt = "Encoders:\n V..... = Video\n A..... = Audio\n ------\n V....D libx264              libx264 H.264\n V....D h264_nvenc           NVIDIA NVENC\n A....D aac                  AAC\n V....D gif                  GIF\n";
        let av = parse_encoders(txt);
        assert_eq!(av, vec!["libx264", "h264_nvenc", "gif"]);
        assert_eq!(encoder_order(Some(&av), false), vec!["h264_nvenc", "libx264", "mpeg4"]);
        assert_eq!(encoder_order(Some(&av), true), vec!["libx264", "mpeg4"]);
        assert_eq!(encoder_order(None, false), vec!["libx264", "mpeg4"]);
        assert!(is_hardware("h264_qsv") && !is_hardware("libx264"));
    }
    #[test]
    fn copy_rules() {
        let mut q = Request { src_w: 1920, src_h: 1080, ..Request::default() };
        assert!(can_copy(&q));
        q.shape = "9:16".into();
        assert!(!can_copy(&q));
        q.shape = "original".into();
        q.res = "720".into();
        assert!(!can_copy(&q));
        q.res = "1080".into();
        assert!(can_copy(&q), "1080 of a 1080 picture changes nothing");
        q.subs = Subs::Burn;
        assert!(!can_copy(&q));
        q.subs = Subs::Soft;
        q.soft_text = Some(false);
        assert!(!can_copy(&q), "a picture subtitle cannot go in an MP4");
        q.output = Output::Mkv;
        assert!(can_copy(&q));
        assert_eq!(soft_problem(&Output::Mp4, Some(false)), "picture-mp4");
    }
    #[test]
    fn stills_to_frames() {
        let l = images_list(&["C:\\s\\a 1.png".to_string(), "/s/it's.jpg".to_string()], 10);
        assert_eq!(l, "ffconcat version 1.0\nfile 'C:/s/a 1.png'\nduration 0.100000\nfile '/s/it'\\''s.jpg'\nduration 0.100000\nfile '/s/it'\\''s.jpg'\n");
        assert_eq!(images_size(1920, 1080, 480), (480, 270));
        assert_eq!(images_size(300, 500, 480), (300, 500));
        assert_eq!(images_size(0, 0, 480), (0, 0));
        let a = images_frames_args("/t/list.txt", 12, 480, 270);
        assert!(a.iter().any(|x| x == "scale=480:270:force_original_aspect_ratio=decrease:flags=lanczos,pad=480:270:(ow-iw)/2:(oh-ih)/2:color=black,fps=12"));
        assert_eq!(&a[a.len() - 3..], &["-f".to_string(), "rawvideo".to_string(), "pipe:1".to_string()]);
    }

    #[test]
    fn filter_paths() {
        assert_eq!(filter_path("C:\\Users\\a b\\x's [1].ass"), "C\\:/Users/a b/x\\'s \\[1\\].ass");
        assert_eq!(concat_list(&["C:\\t\\a'b.mp4".to_string()]), "file 'C:/t/a'\\''b.mp4'\n");
    }
    #[test]
    fn arabic_only() {
        let ass = "[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Main,Gone Font,40\nStyle: Sign,Here Font,30\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Main,,0,0,0,,مرحبا\nDialogue: 0,0:00:02.00,0:00:03.00,Main,,0,0,0,,Hello\nDialogue: 0,0:00:03.00,0:00:04.00,Sign,,0,0,0,,{\\fnLost}نص\n";
        let (got, changed) = ass_arabic_only(ass, &["here font".to_string()], FALLBACK_FAMILY);
        assert!(got.contains("Style: Main,Gone Font,40\nStyle: Main KT-AR,KFGQPC Uthman Taha Naskh,40"), "{}", got);
        assert!(got.contains("Main KT-AR,,0,0,0,,مرحبا"));
        assert!(got.contains(",Main,,0,0,0,,Hello"), "the Latin line keeps its style");
        assert!(got.contains("Style: Sign,Here Font,30"), "a font that is here is kept");
        assert!(got.contains("{\\fnKFGQPC Uthman Taha Naskh}نص"));
        assert_eq!(changed, vec!["Gone Font", "Lost"]);
    }
    const PACK_CASES: &str = include_str!("../../../tests/data/gifpack-cases.txt");
    fn req_set(q: &mut Request, a: &str, b: &str) -> bool {
        match a {
            "input" => q.input = b.to_string(),
            "out" => q.out = b.to_string(),
            "a" => q.a = b.parse().unwrap(),
            "b" => q.b = b.parse().unwrap(),
            "output" => q.output = output_of(b),
            "shape" => q.shape = b.to_string(),
            "cropPos" => q.crop_pos = b.parse().unwrap(),
            "srcW" => q.src_w = b.parse().unwrap(),
            "srcH" => q.src_h = b.parse().unwrap(),
            "res" => q.res = b.to_string(),
            "quality" => q.quality = b.to_string(),
            "mute" => q.mute = b == "true",
            "subs" => q.subs = subs_of(b),
            "ass" => q.ass = Some(b.to_string()),
            "fontsDir" => q.fonts_dir = Some(b.to_string()),
            "copy" => q.copy = b == "true",
            "gifFps" => q.gif_fps = b.parse().unwrap(),
            "gifWidth" => q.gif_width = b.parse().unwrap(),
            _ => return false,
        }
        true
    }
    #[test]
    fn the_shared_pack_cases() {
        // (kind, name, sets, frames, args, extra lines)
        let mut cs: Vec<(String, String, Vec<(String, String)>, Vec<String>, Vec<String>, Vec<(String, String, String)>)> = Vec::new();
        for line in PACK_CASES.lines() {
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let mut it = line.splitn(3, '\t');
            let k = it.next().unwrap_or("");
            let a = it.next().unwrap_or("").to_string();
            let b = it.next().unwrap_or("").to_string();
            match k {
                "packcase" | "pngcase" | "stillcase" | "spacecase" | "progresscase" | "workcase" => cs.push((k.to_string(), a, Vec::new(), Vec::new(), Vec::new(), Vec::new())),
                "set" => cs.last_mut().unwrap().2.push((a, b)),
                "frame" => cs.last_mut().unwrap().3.push(a),
                "arg" => cs.last_mut().unwrap().4.push(a),
                other => cs.last_mut().unwrap().5.push((other.to_string(), a, b)),
            }
        }
        assert!(cs.iter().filter(|c| c.0 == "packcase").count() >= 4 && cs.iter().any(|c| c.0 == "pngcase") && cs.iter().any(|c| c.0 == "spacecase"), "pack cases");
        for (kind, name, sets, frames, args, extra) in &cs {
            let get = |k: &str| sets.iter().find(|(a, _)| a == k).map(|(_, b)| b.clone()).unwrap_or_default();
            match kind.as_str() {
                "packcase" => {
                    let opt = |k: &str| { let v = get(k); if v.is_empty() { None } else { Some(v.parse::<i64>().unwrap().clamp(0, 255) as u8) } };
                    let a = PackAsk { fps: get("fps").parse().unwrap(), width: get("width").parse().unwrap(), quality: get("quality"), motion: opt("motion"), lossy: opt("lossy"), fast: get("fast") == "true", loops: get("loop").parse().unwrap(), out: get("out") };
                    assert_eq!(&pack_args(&a, frames), args, "pack case {}", name);
                }
                "pngcase" => {
                    let mut q = Request::default();
                    for (a, b) in sets {
                        if a != "dir" {
                            assert!(req_set(&mut q, a, b), "field {}", a);
                        }
                    }
                    assert_eq!(&pack_png_args(&gif_frames_args(&q, "pipe:1"), &get("dir")), args, "png case {}", name);
                }
                "stillcase" => {
                    let raw = images_frames_args(&get("list"), get("fps").parse().unwrap(), get("w").parse().unwrap(), get("h").parse().unwrap());
                    assert_eq!(&pack_png_args(&raw, &get("dir")), args, "still case {}", name);
                }
                "spacecase" => {
                    let n = pack_frame_count(get("len").parse().unwrap(), get("fps").parse().unwrap());
                    let need = pack_disk_need(get("w").parse().unwrap(), get("h").parse().unwrap(), n);
                    let free: f64 = get("free").parse().unwrap();
                    for (k, a, _) in extra {
                        match k.as_str() {
                            "frames" => assert_eq!(n.to_string(), *a, "space case {}: frames", name),
                            "need" => assert_eq!(need.to_string(), *a, "space case {}: need", name),
                            "fits" => assert_eq!(pack_fits(free as u64, need).to_string(), *a, "space case {}: fits", name),
                            _ => panic!("bad line {}", k),
                        }
                    }
                }
                "progresscase" => {
                    assert!(extra.len() >= 6);
                    for (_, line, want) in extra {
                        let got = pack_progress(line).map(|(n, m)| format!("{}/{}", n, m)).unwrap_or_else(|| "-".to_string());
                        assert_eq!(&got, want, "progress «{}»", line);
                    }
                }
                "workcase" => {
                    for (_, input, want) in extra {
                        let p: Vec<&str> = input.split('|').collect();
                        let w = pack_work_dir(p[0], p[1]);
                        assert_eq!(format!("{}|{}", w, pack_cleanup(&w, p[2]).join(",")), *want, "work case {}", input);
                    }
                }
                _ => {}
            }
        }
    }
    #[test]
    fn pack_flag_table() {
        // (One table: every setting has its flag, each flag once; the frames' names in order.)
        let keys: Vec<&str> = PACK_FLAGS.iter().map(|(k, _)| *k).collect();
        assert_eq!(keys, vec!["fps", "width", "quality", "motion", "lossy", "fast", "loop", "out"]);
        let mut fl: Vec<&str> = PACK_FLAGS.iter().map(|(_, f)| *f).collect();
        fl.sort();
        fl.dedup();
        assert_eq!(fl.len(), PACK_FLAGS.len());
        assert_eq!(pack_frame_name(7), "frame000007.png");
        assert_eq!(pack_quality("small") < pack_quality("balanced") && pack_quality("balanced") < pack_quality("best"), true);
        assert!(!pack_fits(0, 1) && pack_fits(10, 10) && !pack_fits(9, 10));
        assert!(pack_cleanup("/tmp/kt-gifpack-x", "/tmp/kt-gifpack-x/out.gif").is_empty(), "never a folder that holds the GIF");
    }
}
