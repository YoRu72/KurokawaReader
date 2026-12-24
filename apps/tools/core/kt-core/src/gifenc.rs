#![allow(dead_code)]
// Tools 0.24 (Capture): the app's own GIF encoder — std only, no crate, written for this app and checked alone with
// `rustc --edition 2021 --test gifenc.rs`. The PC shell feeds it RGBA frames that ffmpeg decoded (vtgif.rs), and the
// phone's library does the same frame by frame (kt-android's gifcall.rs, GifFile below); the page reaches both
// through the engine's GifEncoder interface (src/capture/gifShell.ts, gifPhone.ts).
//
// Each frame, in order:
// 1. temporal smoothing — a pixel whose colour moved less than the quality's threshold keeps its previous colour
//    (kills the shimmer of a compressed source and leaves the pixel unchanged, so it costs nothing);
// 2. frame differencing — only the changed pixels are drawn; the rest are transparent over the frame before
//    («do not dispose»), and the frame is cut to the rectangle that holds the drawn pixels;
// 3. a palette — median cut over a 15-bit histogram of the changed pixels (they alone carry weight), refined by
//    k-means, distances in a weighted RGB space (green counts most, then red, then blue); the first frame's palette
//    is the global one, and a later frame takes the global or the last local palette again when it represents its
//    changed pixels nearly as well as a new one (no 768-byte table, and the colours stay the same over time);
// 4. dithering — Floyd–Steinberg, serpentine, at the quality's strength, with a temporal bias: a changed pixel keeps
//    the colour already on screen (transparent) when that is nearly as close as the best palette colour, so the
//    dither pattern does not crawl from frame to frame;
// 5. LZW — the GIF variant (variable code width, a clear code when the table is full), a direct table for speed;
// 6. delays in centiseconds from the frames' times, rounded on the running total so they never drift; frames
//    shorter than 2 cs (which players stretch to 10) are folded into the next one, and a frame with nothing changed
//    lengthens the one before it.
use std::io::{self, Write};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Quality {
    Smaller,
    Balanced,
    Best,
}
impl Quality {
    pub fn parse(s: &str) -> Quality {
        match s {
            "small" | "smaller" => Quality::Smaller,
            "best" => Quality::Best,
            _ => Quality::Balanced,
        }
    }
}

/// What a quality sets.
#[derive(Clone, Copy, Debug)]
pub struct Tuning {
    /// Colours a palette may hold (one more slot is kept for transparency).
    pub colors: usize,
    /// Error diffusion strength, 0 (none) to 1 (full).
    pub dither: f32,
    /// Weighted squared distance under which a pixel keeps its previous colour.
    pub smooth: u32,
    /// A palette already written is taken again while its error is at most this many times a new one's.
    pub reuse: f32,
    /// Weighted squared distance a changed pixel may give up to keep the colour on screen.
    pub keep: u32,
    /// k-means passes after the median cut.
    pub kmeans: usize,
    /// Lossy LZW's leave (weighted squared distance); 0: lossless.
    pub lossy: u32,
}
pub fn tuning(q: Quality) -> Tuning {
    match q {
        Quality::Smaller => Tuning { colors: 63, dither: 0.5, smooth: 9 * 5 * 5, reuse: 1.6, keep: 9 * 4 * 4, kmeans: 1, lossy: 0 },
        Quality::Balanced => Tuning { colors: 127, dither: 0.75, smooth: 9 * 3 * 3, reuse: 1.3, keep: 9 * 3 * 3, kmeans: 2, lossy: 0 },
        Quality::Best => Tuning { colors: 255, dither: 0.85, smooth: 9 * 2 * 2, reuse: 1.12, keep: 9 * 2 * 2, kmeans: 3, lossy: 0 },
    }
}
/// The quality's defaults for the two finer controls: (motion quality, lossy amount), each 0–100.
pub fn defaults(q: Quality) -> (u8, u8) {
    match q {
        Quality::Smaller => (45, 50),
        Quality::Balanced => (70, 20),
        Quality::Best => (90, 0),
    }
}
/// What the options set: the quality's colours and dithering; motion quality (100: every small change kept; lower:
/// more smoothing between frames, more pixels left as they were); lossy (0: lossless LZW; 100: the most loss);
/// fast (no k-means pass, palettes taken again more readily).
pub fn tuning_for(o: &Options) -> Tuning {
    let mut t = tuning(o.quality);
    let (dm, dl) = defaults(o.quality);
    let m = o.motion.unwrap_or(dm).min(100) as f32 / 100.0;
    let l = o.lossy.unwrap_or(dl).min(100) as f32 / 100.0;
    let s = 1.0 + (1.0 - m) * 6.0;
    let k = 1.0 + (1.0 - m) * 5.0;
    t.smooth = (9.0 * s * s).round() as u32;
    t.keep = (9.0 * k * k).round() as u32;
    let lb = l * 16.0;
    t.lossy = (9.0 * lb * lb).round() as u32;
    if o.fast {
        t.kmeans = 0;
        t.reuse *= 1.5;
    }
    t
}

#[derive(Clone, Debug)]
pub struct Options {
    pub quality: Quality,
    /// None: played once (no loop block); Some(0): for ever; Some(n): n more times.
    pub loops: Option<u16>,
    /// Motion quality 0–100 (None: the quality's own).
    pub motion: Option<u8>,
    /// Lossy LZW 0–100 (None: the quality's own; 0: lossless).
    pub lossy: Option<u8>,
    /// Fast: quicker palettes, a little larger or rougher.
    pub fast: bool,
}
impl Default for Options {
    fn default() -> Self {
        Options { quality: Quality::Balanced, loops: Some(0), motion: None, lossy: None, fast: false }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stats {
    pub frames_in: usize,
    pub frames_out: usize,
    pub local_palettes: usize,
    pub reused_palettes: usize,
    pub bytes: usize,
    /// Every frame's delay as written, in centiseconds.
    pub delays: Vec<u16>,
}

/* ---------- colour ---------- */

#[inline]
fn dist(a: [i32; 3], b: [i32; 3]) -> u32 {
    let dr = a[0] - b[0];
    let dg = a[1] - b[1];
    let db = a[2] - b[2];
    (3 * dr * dr + 4 * dg * dg + 2 * db * db) as u32
}
#[inline]
fn rgb(p: [u8; 3]) -> [i32; 3] {
    [p[0] as i32, p[1] as i32, p[2] as i32]
}

const NONE: u16 = 0xFFFF;

/// A palette with its own nearest-colour cache (6 bits a channel, the cell's centre answered exactly).
struct Pal {
    c: Vec<[u8; 3]>,
    lut: Vec<u16>,
}
impl Pal {
    fn new(c: Vec<[u8; 3]>) -> Pal {
        Pal { c, lut: vec![NONE; 1 << 18] }
    }
    fn exact(&self, t: [i32; 3]) -> usize {
        let mut best = 0usize;
        let mut bd = u32::MAX;
        for (i, p) in self.c.iter().enumerate() {
            let d = dist(t, rgb(*p));
            if d < bd {
                bd = d;
                best = i;
                if d == 0 {
                    break;
                }
            }
        }
        best
    }
    #[inline]
    fn nearest(&mut self, t: [i32; 3]) -> usize {
        let r = t[0].clamp(0, 255) >> 2;
        let g = t[1].clamp(0, 255) >> 2;
        let b = t[2].clamp(0, 255) >> 2;
        let k = ((r << 12) | (g << 6) | b) as usize;
        let v = self.lut[k];
        if v != NONE {
            return v as usize;
        }
        let i = self.exact([(r << 2) + 2, (g << 2) + 2, (b << 2) + 2]);
        self.lut[k] = i as u16;
        i
    }
    /// Mean weighted squared error over sample colours.
    fn error(&mut self, s: &[[u8; 3]]) -> f64 {
        if s.is_empty() {
            return 0.0;
        }
        let mut t = 0u64;
        for p in s {
            let q = rgb(*p);
            let i = self.nearest(q);
            t += dist(q, rgb(self.c[i])) as u64;
        }
        t as f64 / s.len() as f64
    }
}

/* ---------- the quantiser: median cut, then k-means ---------- */

/// A 15-bit histogram: weight and weighted colour sums per bin.
pub struct Hist {
    w: Vec<u32>,
    s: Vec<[u64; 3]>,
    used: Vec<u16>,
}
impl Hist {
    pub fn new() -> Hist {
        Hist { w: vec![0; 1 << 15], s: vec![[0; 3]; 1 << 15], used: Vec::new() }
    }
    pub fn clear(&mut self) {
        for &b in &self.used {
            self.w[b as usize] = 0;
            self.s[b as usize] = [0; 3];
        }
        self.used.clear();
    }
    #[inline]
    pub fn add(&mut self, p: [u8; 3], w: u32) {
        let b = (((p[0] >> 3) as usize) << 10) | (((p[1] >> 3) as usize) << 5) | ((p[2] >> 3) as usize);
        if self.w[b] == 0 {
            self.used.push(b as u16);
        }
        self.w[b] += w;
        let s = &mut self.s[b];
        s[0] += p[0] as u64 * w as u64;
        s[1] += p[1] as u64 * w as u64;
        s[2] += p[2] as u64 * w as u64;
    }
    /// The bins in use: (mean colour, weight).
    fn bins(&self) -> Vec<([f32; 3], f32)> {
        self.used
            .iter()
            .map(|&b| {
                let w = self.w[b as usize] as f64;
                let s = self.s[b as usize];
                ([(s[0] as f64 / w) as f32, (s[1] as f64 / w) as f32, (s[2] as f64 / w) as f32], w as f32)
            })
            .collect()
    }
}

const WT: [f32; 3] = [3.0, 4.0, 2.0];

/// At most `max` colours for the histogram's pixels.
pub fn quantize(h: &Hist, max: usize, kmeans: usize) -> Vec<[u8; 3]> {
    let max = max.clamp(1, 256);
    let mut bins = h.bins();
    if bins.is_empty() {
        return vec![[0, 0, 0]];
    }
    let round = |c: [f32; 3]| [c[0].round().clamp(0.0, 255.0) as u8, c[1].round().clamp(0.0, 255.0) as u8, c[2].round().clamp(0.0, 255.0) as u8];
    if bins.len() <= max {
        let mut out: Vec<[u8; 3]> = bins.iter().map(|b| round(b.0)).collect();
        out.sort();
        out.dedup();
        return out;
    }
    // Median cut: boxes are ranges of `bins`; the one with the largest weighted spread is split at its weighted
    // median along its widest (weighted) channel.
    struct Bx {
        a: usize,
        b: usize,
        score: f32,
        axis: usize,
    }
    let measure = |bins: &[([f32; 3], f32)], a: usize, b: usize| -> (f32, usize) {
        let mut w = 0f32;
        let mut m = [0f32; 3];
        for x in &bins[a..b] {
            w += x.1;
            for k in 0..3 {
                m[k] += x.0[k] * x.1;
            }
        }
        if w <= 0.0 || b - a < 2 {
            return (0.0, 0);
        }
        for k in 0..3 {
            m[k] /= w;
        }
        let mut v = [0f32; 3];
        for x in &bins[a..b] {
            for k in 0..3 {
                let d = x.0[k] - m[k];
                v[k] += d * d * x.1;
            }
        }
        let wv = [v[0] * WT[0], v[1] * WT[1], v[2] * WT[2]];
        let axis = if wv[0] >= wv[1] && wv[0] >= wv[2] { 0 } else if wv[1] >= wv[2] { 1 } else { 2 };
        (wv[0] + wv[1] + wv[2], axis)
    };
    let n = bins.len();
    let (s0, a0) = measure(&bins, 0, n);
    let mut boxes = vec![Bx { a: 0, b: n, score: s0, axis: a0 }];
    while boxes.len() < max {
        let (bi, _) = match boxes.iter().enumerate().filter(|(_, b)| b.score > 0.0).max_by(|x, y| x.1.score.partial_cmp(&y.1.score).unwrap_or(std::cmp::Ordering::Equal)) {
            Some(x) => (x.0, ()),
            None => break,
        };
        let (a, b, axis) = (boxes[bi].a, boxes[bi].b, boxes[bi].axis);
        bins[a..b].sort_by(|x, y| x.0[axis].partial_cmp(&y.0[axis]).unwrap_or(std::cmp::Ordering::Equal));
        let total: f32 = bins[a..b].iter().map(|x| x.1).sum();
        let mut acc = 0f32;
        let mut cut = a + 1;
        for i in a..b - 1 {
            acc += bins[i].1;
            cut = i + 1;
            if acc >= total / 2.0 {
                break;
            }
        }
        let (s1, x1) = measure(&bins, a, cut);
        let (s2, x2) = measure(&bins, cut, b);
        boxes[bi] = Bx { a, b: cut, score: s1, axis: x1 };
        boxes.push(Bx { a: cut, b, score: s2, axis: x2 });
    }
    let mut cent: Vec<[f32; 3]> = boxes
        .iter()
        .map(|bx| {
            let mut w = 0f32;
            let mut m = [0f32; 3];
            for x in &bins[bx.a..bx.b] {
                w += x.1;
                for k in 0..3 {
                    m[k] += x.0[k] * x.1;
                }
            }
            if w > 0.0 {
                [m[0] / w, m[1] / w, m[2] / w]
            } else {
                bins[bx.a].0
            }
        })
        .collect();
    // k-means: each bin to its nearest centre, each centre to its bins' weighted mean.
    for _ in 0..kmeans {
        let k = cent.len();
        let mut acc = vec![[0f32; 4]; k];
        for x in &bins {
            let mut best = 0;
            let mut bd = f32::MAX;
            for (i, c) in cent.iter().enumerate() {
                let d0 = x.0[0] - c[0];
                let d1 = x.0[1] - c[1];
                let d2 = x.0[2] - c[2];
                let d = WT[0] * d0 * d0 + WT[1] * d1 * d1 + WT[2] * d2 * d2;
                if d < bd {
                    bd = d;
                    best = i;
                }
            }
            let a = &mut acc[best];
            a[0] += x.0[0] * x.1;
            a[1] += x.0[1] * x.1;
            a[2] += x.0[2] * x.1;
            a[3] += x.1;
        }
        for (c, a) in cent.iter_mut().zip(acc.iter()) {
            if a[3] > 0.0 {
                *c = [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
            }
        }
    }
    let mut out: Vec<[u8; 3]> = cent.into_iter().map(round).collect();
    out.sort();
    out.dedup();
    out
}

/* ---------- LZW ---------- */

/// The GIF flavour of LZW for `idx` (every value below 2^min), written as sub-blocks of at most 255 bytes and the
/// zero-length block that ends them; `min` is the minimum code size (2 to 8). Lossless.
pub fn lzw(idx: &[u8], min: u8, out: &mut Vec<u8>) {
    let mut v = idx.to_vec();
    lzw_with(&mut v, min, out, None);
}

/// Lossy LZW's leave: a pixel may be written as another palette colour when that lets the current dictionary string
/// go on — the colour no further from the pixel's true colour than the one chosen, plus `budget` (weighted squared
/// distance). The transparent index is never traded, nor traded for.
pub struct Lossy<'a> {
    pub pal: &'a [[u8; 3]],
    /// Each pixel's true colour (the source's), in the same order as the indices.
    pub targets: &'a [[u8; 3]],
    pub trans: usize,
    pub budget: u32,
}

/// LZW, lossless or lossy; with `lossy` the indices traded are written back into `idx` (the caller shows them).
pub fn lzw_with(idx: &mut [u8], min: u8, out: &mut Vec<u8>, lossy: Option<&Lossy>) {
    let min = min.clamp(2, 8) as u32;
    let clear = 1u32 << min;
    let eoi = clear + 1;
    // (A direct table: the code for «prefix code, then byte», 0 when none — no code below clear + 2 is ever stored.)
    let mut dict: Vec<u16> = vec![0; 4096 * 256];
    let mut set: Vec<u32> = Vec::with_capacity(4096);
    let mut next = eoi + 1;
    let mut width = min + 1;
    let mut acc: u64 = 0;
    let mut nbits: u32 = 0;
    let mut bytes: Vec<u8> = Vec::with_capacity(idx.len() / 2 + 16);
    let emit = |code: u32, width: u32, acc: &mut u64, nbits: &mut u32, bytes: &mut Vec<u8>| {
        *acc |= (code as u64) << *nbits;
        *nbits += width;
        while *nbits >= 8 {
            bytes.push((*acc & 0xFF) as u8);
            *acc >>= 8;
            *nbits -= 8;
        }
    };
    emit(clear, width, &mut acc, &mut nbits, &mut bytes);
    if !idx.is_empty() {
        let mut cur = idx[0] as u32;
        for i in 1..idx.len() {
            let b = idx[i];
            let key = (cur as usize) * 256 + b as usize;
            let c = dict[key];
            if c != 0 {
                cur = c as u32;
                continue;
            }
            // (Lossy: another colour that continues the string, near enough to this pixel's true colour.)
            if let Some(l) = lossy {
                if (b as usize) != l.trans && (b as usize) < l.pal.len() {
                    let t = rgb(l.targets[i]);
                    let limit = dist(rgb(l.pal[b as usize]), t).saturating_add(l.budget);
                    let base = (cur as usize) * 256;
                    let mut best: Option<(u32, u8, u16)> = None;
                    for k in 0..l.pal.len() {
                        let code = dict[base + k];
                        if code == 0 || k == l.trans {
                            continue;
                        }
                        let d = dist(rgb(l.pal[k]), t);
                        if d <= limit && best.map(|x| d < x.0).unwrap_or(true) {
                            best = Some((d, k as u8, code));
                        }
                    }
                    if let Some((_, k, code)) = best {
                        idx[i] = k;
                        cur = code as u32;
                        continue;
                    }
                }
            }
            emit(cur, width, &mut acc, &mut nbits, &mut bytes);
            if next < 4096 {
                dict[key] = next as u16;
                set.push(key as u32);
                // (The decoder adds its entry one code later, so the width grows once `next` passes the width.)
                if next == (1 << width) && width < 12 {
                    width += 1;
                }
                next += 1;
            } else {
                emit(clear, width, &mut acc, &mut nbits, &mut bytes);
                for &k in &set {
                    dict[k as usize] = 0;
                }
                set.clear();
                next = eoi + 1;
                width = min + 1;
            }
            cur = b as u32;
        }
        emit(cur, width, &mut acc, &mut nbits, &mut bytes);
        // (The decoder's table also grew with that last code: the end code is read at the width that follows.)
        if next < 4096 && next == (1 << width) && width < 12 {
            width += 1;
        }
    }
    emit(eoi, width, &mut acc, &mut nbits, &mut bytes);
    if nbits > 0 {
        bytes.push((acc & 0xFF) as u8);
    }
    out.push(min as u8);
    for ch in bytes.chunks(255) {
        out.push(ch.len() as u8);
        out.extend_from_slice(ch);
    }
    out.push(0);
}

/* ---------- the writer ---------- */

/// Bits of a colour table that holds `n` entries (2^(bits) ≥ n, at least 2 entries).
fn table_bits(n: usize) -> u8 {
    let mut b = 1u8;
    while (1usize << b) < n {
        b += 1;
    }
    b
}
fn write_table(out: &mut Vec<u8>, c: &[[u8; 3]], bits: u8) {
    for i in 0..(1usize << bits) {
        let p = c.get(i).copied().unwrap_or([0, 0, 0]);
        out.extend_from_slice(&p);
    }
}

/// One frame encoded, its delay still open (a frame after it with nothing new lengthens it).
struct Pending {
    bytes: Vec<u8>,
    /// Where the delay's two bytes are in `bytes`.
    at: usize,
    delay: u32,
}

/// One frame given, not yet written (its delay is known when the next one comes).
struct Held {
    rgba: Vec<u8>,
    cs: i64,
}

pub struct GifWriter<W: Write> {
    out: W,
    w: usize,
    h: usize,
    opt: Options,
    tu: Tuning,
    head_done: bool,
    /// The smoothed source: what each pixel was last taken to be.
    src: Vec<[u8; 3]>,
    /// What is on screen after the frames written.
    shown: Vec<[u8; 3]>,
    changed: Vec<bool>,
    idx: Vec<u8>,
    err: Vec<[i32; 3]>,
    hist: Hist,
    global: Option<Pal>,
    local: Option<Pal>,
    held: Option<Held>,
    pending: Option<Pending>,
    stats: Stats,
    error: Option<io::Error>,
}

impl<W: Write> GifWriter<W> {
    pub fn new(out: W, width: u16, height: u16, opt: Options) -> GifWriter<W> {
        let (w, h) = (width.max(1) as usize, height.max(1) as usize);
        let tu = tuning_for(&opt);
        GifWriter {
            out,
            w,
            h,
            opt,
            tu,
            head_done: false,
            src: vec![[0; 3]; w * h],
            shown: vec![[0; 3]; w * h],
            changed: vec![false; w * h],
            idx: Vec::new(),
            err: vec![[0; 3]; 2 * (w + 2)],
            hist: Hist::new(),
            global: None,
            local: None,
            held: None,
            pending: None,
            stats: Stats::default(),
            error: None,
        }
    }
    pub fn stats(&self) -> &Stats {
        &self.stats
    }

    /// A frame (RGBA, width × height × 4 bytes; alpha is ignored) shown from `t` seconds on.
    pub fn push(&mut self, rgba: &[u8], t: f64) -> io::Result<()> {
        if rgba.len() < self.w * self.h * 4 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "frame too small"));
        }
        self.stats.frames_in += 1;
        let cs = (t.max(0.0) * 100.0).round() as i64;
        if let Some(prev) = self.held.take() {
            let d = cs - prev.cs;
            if d < 2 && self.head_done {
                // (Shorter than players show: folded into this one, which starts when it would have.)
                self.held = Some(Held { rgba: rgba[..self.w * self.h * 4].to_vec(), cs: prev.cs });
                return Ok(());
            }
            self.frame(&prev.rgba, d.max(2) as u32)?;
            // (The first frame is written whatever its length; the next starts on the rounded clock.)
            let start = if d < 2 { prev.cs + 2 } else { cs };
            self.held = Some(Held { rgba: rgba[..self.w * self.h * 4].to_vec(), cs: start });
        } else {
            self.held = Some(Held { rgba: rgba[..self.w * self.h * 4].to_vec(), cs });
        }
        Ok(())
    }

    /// The last frame shown until `end` seconds; the file closed. Gives the sink back.
    pub fn finish(mut self, end: f64) -> io::Result<(W, Stats)> {
        if let Some(prev) = self.held.take() {
            let cs = (end.max(0.0) * 100.0).round() as i64;
            let d = (cs - prev.cs).max(2) as u32;
            self.frame(&prev.rgba, d)?;
        }
        if !self.head_done {
            // (No frame at all: a 1×1 picture, so the file is still a GIF.)
            let black = vec![0u8; self.w * self.h * 4];
            self.frame(&black, 10)?;
        }
        self.flush_pending()?;
        self.out.write_all(&[0x3B])?;
        self.stats.bytes += 1;
        self.out.flush()?;
        let st = self.stats.clone();
        Ok((self.out, st))
    }

    fn write(&mut self, b: &[u8]) -> io::Result<()> {
        self.stats.bytes += b.len();
        self.out.write_all(b)
    }

    fn flush_pending(&mut self) -> io::Result<()> {
        if let Some(mut p) = self.pending.take() {
            let d = p.delay.min(0xFFFF) as u16;
            p.bytes[p.at] = (d & 0xFF) as u8;
            p.bytes[p.at + 1] = (d >> 8) as u8;
            self.stats.delays.push(d);
            self.write(&p.bytes)?;
            // (Longer than a GIF delay can say: the rest as the same picture again, fully transparent.)
            let mut rest = p.delay.saturating_sub(0xFFFF);
            while rest > 0 {
                let d = rest.min(0xFFFF) as u16;
                let mut b = vec![0x21, 0xF9, 4, (1 << 2) | 1, (d & 0xFF) as u8, (d >> 8) as u8, 0, 0];
                b.extend_from_slice(&[0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0]);
                lzw(&[0], 2, &mut b);
                self.stats.delays.push(d);
                self.write(&b)?;
                rest -= d as u32;
            }
        }
        Ok(())
    }

    fn header(&mut self, pal: &[[u8; 3]]) -> io::Result<()> {
        let bits = table_bits(pal.len() + 1);
        let mut b: Vec<u8> = Vec::with_capacity(13 + 768 + 19);
        b.extend_from_slice(b"GIF89a");
        b.extend_from_slice(&(self.w as u16).to_le_bytes());
        b.extend_from_slice(&(self.h as u16).to_le_bytes());
        b.push(0x80 | 0x70 | (bits - 1));
        b.push(0);
        b.push(0);
        write_table(&mut b, pal, bits);
        if let Some(n) = self.opt.loops {
            b.extend_from_slice(&[0x21, 0xFF, 0x0B]);
            b.extend_from_slice(b"NETSCAPE2.0");
            b.extend_from_slice(&[3, 1, (n & 0xFF) as u8, (n >> 8) as u8, 0]);
        }
        self.write(&b)?;
        self.head_done = true;
        Ok(())
    }

    /// One frame drawn and written (or folded into the one before when nothing changed).
    fn frame(&mut self, rgba: &[u8], delay: u32) -> io::Result<()> {
        let (w, h) = (self.w, self.h);
        let first = !self.head_done;
        let tu = self.tu;
        // 1–2. Smoothing and the changed pixels.
        let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0usize, 0usize);
        let mut any = false;
        for y in 0..h {
            for x in 0..w {
                let i = y * w + x;
                let c = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]];
                let ch = first || dist(rgb(c), rgb(self.src[i])) > tu.smooth;
                self.changed[i] = ch;
                if ch {
                    self.src[i] = c;
                    any = true;
                    x0 = x0.min(x);
                    x1 = x1.max(x);
                    y0 = y0.min(y);
                    y1 = y1.max(y);
                }
            }
        }
        if !any {
            if let Some(p) = self.pending.as_mut() {
                p.delay += delay;
            }
            return Ok(());
        }
        // 3. The palette.
        self.hist.clear();
        let mut sample: Vec<[u8; 3]> = Vec::new();
        let area = (x1 - x0 + 1) * (y1 - y0 + 1);
        let step = (area / 4096).max(1);
        let mut k = 0usize;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let i = y * w + x;
                if self.changed[i] {
                    self.hist.add(self.src[i], 1);
                    if k % step == 0 {
                        sample.push(self.src[i]);
                    }
                    k += 1;
                }
            }
        }
        // Which palette: 0 global, 1 the last local, 2 a new one.
        let mut which = 2u8;
        if !first {
            let eg = self.global.as_mut().map(|p| p.error(&sample)).unwrap_or(f64::MAX);
            let el = self.local.as_mut().map(|p| p.error(&sample)).unwrap_or(f64::MAX);
            let floor = tu.smooth as f64 * 0.5;
            if eg <= floor {
                which = 0;
            } else if el <= floor {
                which = 1;
            } else {
                let fresh = Pal::new(quantize(&self.hist, tu.colors, tu.kmeans));
                let mut fresh = fresh;
                let en = fresh.error(&sample).max(1.0);
                if eg <= en * tu.reuse as f64 {
                    which = 0;
                } else if el <= en * tu.reuse as f64 {
                    which = 1;
                } else {
                    self.local = Some(fresh);
                }
            }
        } else {
            let p = quantize(&self.hist, tu.colors, tu.kmeans);
            self.header(&p)?;
            self.global = Some(Pal::new(p));
            which = 0;
        }
        if which == 2 {
            self.stats.local_palettes += 1;
        } else if !first {
            self.stats.reused_palettes += 1;
        }
        let pal: &mut Pal = match (which, self.global.as_mut(), self.local.as_mut()) {
            (0, Some(g), _) => g,
            (_, _, Some(l)) => l,
            (_, Some(g), None) => g,
            _ => return Err(io::Error::new(io::ErrorKind::Other, "no palette")),
        };
        let trans = pal.c.len();
        let colors: Vec<[u8; 3]> = pal.c.clone();
        // 4. Dithering over the rectangle, serpentine, the error kept for this row and the next.
        let rw = x1 - x0 + 1;
        let rh = y1 - y0 + 1;
        self.idx.clear();
        self.idx.resize(rw * rh, trans as u8);
        let strength = (tu.dither * 256.0) as i32;
        for e in self.err.iter_mut() {
            *e = [0; 3];
        }
        let stride = w + 2;
        let (mut tx0, mut ty0, mut tx1, mut ty1) = (usize::MAX, usize::MAX, 0usize, 0usize);
        for ry in 0..rh {
            let y = y0 + ry;
            let (cur, nxt) = if ry % 2 == 0 { (0, stride) } else { (stride, 0) };
            for e in self.err[nxt..nxt + stride].iter_mut() {
                *e = [0; 3];
            }
            let ltr = ry % 2 == 0;
            for k in 0..rw {
                let rx = if ltr { k } else { rw - 1 - k };
                let x = x0 + rx;
                let i = y * w + x;
                let ex = rx + 1;
                if !self.changed[i] {
                    continue;
                }
                let s = rgb(self.src[i]);
                let e = self.err[cur + ex];
                let t = [(s[0] + (e[0] >> 12)).clamp(0, 255), (s[1] + (e[1] >> 12)).clamp(0, 255), (s[2] + (e[2] >> 12)).clamp(0, 255)];
                let bi = pal.nearest(t);
                let bc = rgb(pal.c[bi]);
                let db = dist(t, bc);
                let chosen;
                if !first && dist(t, rgb(self.shown[i])) <= db + tu.keep {
                    chosen = rgb(self.shown[i]);
                } else {
                    chosen = bc;
                    self.shown[i] = pal.c[bi];
                    self.idx[ry * rw + rx] = bi as u8;
                    tx0 = tx0.min(rx);
                    tx1 = tx1.max(rx);
                    ty0 = ty0.min(ry);
                    ty1 = ty1.max(ry);
                }
                if strength > 0 {
                    // (In 1/16ths of the error times the strength in 1/256ths: 7 ahead, 3 behind below, 5 below, 1 ahead
                    // below; read back with >> 12.)
                    let q = [(t[0] - chosen[0]) * strength, (t[1] - chosen[1]) * strength, (t[2] - chosen[2]) * strength];
                    let (ahead, behind) = if ltr { (ex + 1, ex - 1) } else { (ex - 1, ex + 1) };
                    for c in 0..3 {
                        self.err[cur + ahead][c] += q[c] * 7;
                        self.err[nxt + behind][c] += q[c] * 3;
                        self.err[nxt + ex][c] += q[c] * 5;
                        self.err[nxt + ahead][c] += q[c];
                    }
                    // (Kept bounded: a long run of clipped colours must not pile up error.)
                    for c in 0..3 {
                        self.err[cur + ahead][c] = self.err[cur + ahead][c].clamp(-(48 << 12), 48 << 12);
                    }
                }
            }
        }
        if tx0 == usize::MAX {
            // (Every changed pixel kept what was on screen: nothing to draw.)
            if let Some(p) = self.pending.as_mut() {
                p.delay += delay;
            }
            return Ok(());
        }
        // 5. The frame: its rectangle cut to the pixels drawn, transparent elsewhere.
        let (fw, fh) = (tx1 - tx0 + 1, ty1 - ty0 + 1);
        let mut data: Vec<u8> = Vec::with_capacity(fw * fh);
        let mut has_trans = false;
        for ry in ty0..=ty1 {
            let row = &self.idx[ry * rw + tx0..ry * rw + tx1 + 1];
            if !has_trans && row.iter().any(|&v| v as usize == trans) {
                has_trans = true;
            }
            data.extend_from_slice(row);
        }
        let (fx, fy) = (x0 + tx0, y0 + ty0);
        let full = fx == 0 && fy == 0 && fw == w && fh == h;
        let mut b: Vec<u8> = Vec::with_capacity(data.len() / 2 + 800);
        // Graphic control: «do not dispose» (the next frame draws over this one) unless the frame covers everything
        // and leaves nothing transparent; transparency when some pixel is.
        let disposal: u8 = if full && !has_trans { 0 } else { 1 };
        b.extend_from_slice(&[0x21, 0xF9, 4, (disposal << 2) | if has_trans { 1 } else { 0 }, 0, 0, if has_trans { trans as u8 } else { 0 }, 0]);
        let at = 4;
        b.push(0x2C);
        b.extend_from_slice(&(fx as u16).to_le_bytes());
        b.extend_from_slice(&(fy as u16).to_le_bytes());
        b.extend_from_slice(&(fw as u16).to_le_bytes());
        b.extend_from_slice(&(fh as u16).to_le_bytes());
        let bits = table_bits(trans + 1);
        if which != 0 {
            // (A local palette — new, or the last one taken again — goes with its frame.)
            b.push(0x80 | (bits - 1));
            write_table(&mut b, &pal.c, bits);
        } else {
            b.push(0);
        }
        let gbits = if which == 0 { table_bits(self.global.as_ref().map(|g| g.c.len() + 1).unwrap_or(2)) } else { bits };
        if tu.lossy > 0 {
            // (Lossy LZW: each pixel's true colour beside it; the colours traded are what is shown from now on.)
            let mut targets: Vec<[u8; 3]> = Vec::with_capacity(data.len());
            for yy in 0..fh {
                for xx in 0..fw {
                    targets.push(self.src[(fy + yy) * w + fx + xx]);
                }
            }
            let l = Lossy { pal: &colors, targets: &targets, trans, budget: tu.lossy };
            lzw_with(&mut data, gbits.max(2), &mut b, Some(&l));
            for yy in 0..fh {
                for xx in 0..fw {
                    let v = data[yy * fw + xx] as usize;
                    if v != trans {
                        self.shown[(fy + yy) * w + fx + xx] = colors[v];
                    }
                }
            }
        } else {
            lzw(&data, gbits.max(2), &mut b);
        }
        self.flush_pending()?;
        self.stats.frames_out += 1;
        self.pending = Some(Pending { bytes: b, at, delay });
        let _ = first;
        Ok(())
    }
}

/// Frames read from `r` — raw RGBA, width × height × 4 bytes each, one every 1/fps s (ffmpeg's `-f rawvideo -pix_fmt
/// rgba` after its `fps=` filter) — written as a GIF to `out`. `each(n)` after every frame read; false stops (a cancel:
/// an error, the file unfinished).
pub fn encode_raw<R: io::Read, W: Write>(mut r: R, out: W, width: u16, height: u16, fps: f64, opt: Options, mut each: impl FnMut(usize) -> bool) -> io::Result<(W, Stats)> {
    let fps = if fps.is_finite() && fps > 0.0 { fps } else { 12.0 };
    let size = width.max(1) as usize * height.max(1) as usize * 4;
    let mut g = GifWriter::new(out, width, height, opt);
    let mut buf = vec![0u8; size];
    let mut n = 0usize;
    loop {
        // (A whole frame or the end; a part of one at the end is dropped.)
        let mut got = 0usize;
        while got < size {
            let k = r.read(&mut buf[got..])?;
            if k == 0 {
                break;
            }
            got += k;
        }
        if got < size {
            break;
        }
        g.push(&buf, n as f64 / fps)?;
        n += 1;
        if !each(n) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
        }
    }
    g.finish(n as f64 / fps)
}

/// A GIF written to a file frame by frame, for a caller that cannot hand over a reader (the phone: Java reads
/// ffmpeg's pipe). Plain functions rather than generic ones, so their pixel loops are built here, with this crate's
/// optimisation, and not in the small-first library that calls them.
pub struct GifFile {
    g: GifWriter<io::BufWriter<std::fs::File>>,
    size: usize,
    fps: f64,
    n: usize,
}
impl GifFile {
    pub fn create(path: &std::path::Path, width: u16, height: u16, fps: f64, opt: Options) -> io::Result<GifFile> {
        let f = io::BufWriter::with_capacity(1 << 18, std::fs::File::create(path)?);
        let fps = if fps.is_finite() && fps > 0.0 { fps } else { 12.0 };
        Ok(GifFile { g: GifWriter::new(f, width, height, opt), size: width.max(1) as usize * height.max(1) as usize * 4, fps, n: 0 })
    }
    /// The bytes one frame takes.
    pub fn frame_size(&self) -> usize {
        self.size
    }
    /// The next frame, 1/fps s after the one before; the number of frames so far.
    pub fn push(&mut self, rgba: &[u8]) -> io::Result<usize> {
        if rgba.len() != self.size {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not a whole frame"));
        }
        self.g.push(rgba, self.n as f64 / self.fps)?;
        self.n += 1;
        Ok(self.n)
    }
    pub fn finish(self) -> io::Result<Stats> {
        let end = self.n as f64 / self.fps;
        self.g.finish(end).map(|(_, st)| st)
    }
}

/// Encodes frames in one go (tests, the size estimate): `frames` are RGBA at `fps`.
pub fn encode_all(frames: &[Vec<u8>], w: u16, h: u16, fps: f64, opt: Options) -> io::Result<(Vec<u8>, Stats)> {
    let mut g = GifWriter::new(Vec::new(), w, h, opt);
    for (i, f) in frames.iter().enumerate() {
        g.push(f, i as f64 / fps)?;
    }
    g.finish(frames.len() as f64 / fps)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A small decoder, written here only to check the encoder: the frames as RGB pictures, their delays, the loop.
    struct Decoded {
        w: usize,
        h: usize,
        frames: Vec<Vec<[u8; 3]>>,
        delays: Vec<u16>,
        loops: Option<u16>,
        rects: Vec<(usize, usize, usize, usize)>,
        transparent: Vec<bool>,
        local: Vec<bool>,
        table_sizes: Vec<usize>,
    }
    fn unlzw(data: &[u8], min: u8, n: usize) -> Vec<u8> {
        let min = min as u32;
        let clear = 1u32 << min;
        let eoi = clear + 1;
        let mut tab: Vec<Vec<u8>> = (0..clear).map(|i| vec![i as u8]).collect();
        tab.push(vec![]);
        tab.push(vec![]);
        let mut width = min + 1;
        let mut out = Vec::new();
        let mut acc: u64 = 0;
        let mut nb = 0u32;
        let mut pos = 0usize;
        let mut prev: Option<Vec<u8>> = None;
        loop {
            while nb < width {
                if pos >= data.len() {
                    return out;
                }
                acc |= (data[pos] as u64) << nb;
                pos += 1;
                nb += 8;
            }
            let code = (acc & ((1 << width) - 1)) as u32;
            acc >>= width;
            nb -= width;
            if code == clear {
                tab.truncate((eoi + 1) as usize);
                width = min + 1;
                prev = None;
                continue;
            }
            if code == eoi {
                break;
            }
            let entry = if (code as usize) < tab.len() {
                tab[code as usize].clone()
            } else {
                let p = prev.clone().expect("a code beyond the table with nothing before it");
                assert_eq!(code as usize, tab.len(), "a code two beyond the table");
                let mut e = p.clone();
                e.push(p[0]);
                e
            };
            out.extend_from_slice(&entry);
            if let Some(p) = prev {
                if tab.len() < 4096 {
                    let mut e = p.clone();
                    e.push(entry[0]);
                    tab.push(e);
                    if tab.len() == (1 << width) && width < 12 {
                        width += 1;
                    }
                }
            }
            prev = Some(entry);
        }
        assert!(out.len() >= n, "decoded {} of {}", out.len(), n);
        out
    }
    fn blocks(b: &[u8], mut p: usize) -> (Vec<u8>, usize) {
        let mut d = Vec::new();
        loop {
            let n = b[p] as usize;
            p += 1;
            if n == 0 {
                return (d, p);
            }
            d.extend_from_slice(&b[p..p + n]);
            p += n;
        }
    }
    fn decode(b: &[u8]) -> Decoded {
        assert_eq!(&b[0..6], b"GIF89a");
        let w = u16::from_le_bytes([b[6], b[7]]) as usize;
        let h = u16::from_le_bytes([b[8], b[9]]) as usize;
        let packed = b[10];
        let mut p = 13;
        let mut global: Vec<[u8; 3]> = Vec::new();
        if packed & 0x80 != 0 {
            let n = 1 << ((packed & 7) + 1);
            for i in 0..n {
                global.push([b[p + i * 3], b[p + i * 3 + 1], b[p + i * 3 + 2]]);
            }
            p += n * 3;
        }
        let mut d = Decoded { w, h, frames: vec![], delays: vec![], loops: None, rects: vec![], transparent: vec![], local: vec![], table_sizes: vec![] };
        let mut canvas = vec![[0u8; 3]; w * h];
        let mut gce: Option<(u8, u16, Option<u8>)> = None;
        loop {
            match b[p] {
                0x3B => break,
                0x21 => {
                    let label = b[p + 1];
                    if label == 0xF9 {
                        let pk = b[p + 3];
                        let delay = u16::from_le_bytes([b[p + 4], b[p + 5]]);
                        let t = if pk & 1 != 0 { Some(b[p + 6]) } else { None };
                        gce = Some(((pk >> 2) & 7, delay, t));
                        p += 8;
                    } else if label == 0xFF {
                        let app = &b[p + 3..p + 14];
                        let (data, np) = blocks(b, p + 14);
                        if app == b"NETSCAPE2.0" {
                            d.loops = Some(u16::from_le_bytes([data[1], data[2]]));
                        }
                        p = np;
                    } else {
                        let (_, np) = blocks(b, p + 2);
                        p = np;
                    }
                }
                0x2C => {
                    let fx = u16::from_le_bytes([b[p + 1], b[p + 2]]) as usize;
                    let fy = u16::from_le_bytes([b[p + 3], b[p + 4]]) as usize;
                    let fw = u16::from_le_bytes([b[p + 5], b[p + 6]]) as usize;
                    let fh = u16::from_le_bytes([b[p + 7], b[p + 8]]) as usize;
                    let pk = b[p + 9];
                    p += 10;
                    let mut table = global.clone();
                    let local = pk & 0x80 != 0;
                    if local {
                        let n = 1 << ((pk & 7) + 1);
                        table = (0..n).map(|i| [b[p + i * 3], b[p + i * 3 + 1], b[p + i * 3 + 2]]).collect();
                        p += n * 3;
                    }
                    d.table_sizes.push(table.len());
                    let min = b[p];
                    let (data, np) = blocks(b, p + 1);
                    p = np;
                    let idx = unlzw(&data, min, fw * fh);
                    let (disp, delay, t) = gce.take().unwrap_or((0, 0, None));
                    for yy in 0..fh {
                        for xx in 0..fw {
                            let v = idx[yy * fw + xx];
                            if Some(v) == t {
                                continue;
                            }
                            canvas[(fy + yy) * w + fx + xx] = table[v as usize];
                        }
                    }
                    d.frames.push(canvas.clone());
                    d.delays.push(delay);
                    d.rects.push((fx, fy, fw, fh));
                    d.transparent.push(t.is_some());
                    d.local.push(local);
                    assert!(disp <= 1, "only «none» and «do not dispose» are written");
                }
                x => panic!("unexpected block {:#x} at {}", x, p),
            }
        }
        d
    }

    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
    }

    fn psnr(a: &[[u8; 3]], b: &[u8]) -> f64 {
        let mut se = 0f64;
        for (i, p) in a.iter().enumerate() {
            for c in 0..3 {
                let d = p[c] as f64 - b[i * 4 + c] as f64;
                se += d * d;
            }
        }
        let mse = se / (a.len() * 3) as f64;
        if mse == 0.0 { 99.0 } else { 10.0 * (255.0 * 255.0 / mse).log10() }
    }

    /// A moving made-up scene: a gradient sky, a disc that travels, a little noise.
    fn scene(w: usize, h: usize, n: usize, noise: bool) -> Vec<Vec<u8>> {
        let mut r = Rng(0x9E3779B97F4A7C15);
        (0..n)
            .map(|f| {
                let mut v = vec![0u8; w * h * 4];
                let cx = (w as f64) * (0.2 + 0.6 * f as f64 / n.max(1) as f64);
                let cy = h as f64 * 0.5;
                for y in 0..h {
                    for x in 0..w {
                        let i = (y * w + x) * 4;
                        let mut c = [(40 + y * 150 / h) as i32, (90 + x * 120 / w) as i32, (200 - y * 80 / h) as i32];
                        let dx = x as f64 - cx;
                        let dy = y as f64 - cy;
                        if dx * dx + dy * dy < (h as f64 * 0.2).powi(2) {
                            c = [230, 120, 40];
                        }
                        if noise {
                            let k = (r.next() % 5) as i32 - 2;
                            c = [c[0] + k, c[1] + k, c[2] + k];
                        }
                        v[i] = c[0].clamp(0, 255) as u8;
                        v[i + 1] = c[1].clamp(0, 255) as u8;
                        v[i + 2] = c[2].clamp(0, 255) as u8;
                        v[i + 3] = 255;
                    }
                }
                v
            })
            .collect()
    }

    #[test]
    fn lzw_round_trip() {
        let mut r = Rng(12345);
        for &min in &[2u8, 3, 4, 7, 8] {
            for &len in &[0usize, 1, 2, 5, 300, 5000, 70000] {
                for kind in 0..3 {
                    let max = 1u64 << min;
                    let v: Vec<u8> = (0..len)
                        .map(|i| match kind {
                            0 => (r.next() % max) as u8,
                            1 => ((i / 37) as u64 % max) as u8,
                            _ => if i % 1000 < 900 { 0 } else { (r.next() % max) as u8 },
                        })
                        .collect();
                    let mut out = Vec::new();
                    lzw(&v, min, &mut out);
                    assert_eq!(out[0], min);
                    let (data, end) = blocks(&out, 1);
                    assert_eq!(end, out.len(), "the sub-blocks end with a zero block");
                    let back = unlzw(&data, min, len);
                    assert_eq!(&back[..len], &v[..], "min {} len {} kind {}", min, len, kind);
                    assert_eq!(back.len(), len);
                }
            }
        }
    }

    #[test]
    fn lzw_sub_blocks_at_most_255() {
        let v: Vec<u8> = (0..100000).map(|i| (i * 7 % 256) as u8).collect();
        let mut out = Vec::new();
        lzw(&v, 8, &mut out);
        let mut p = 1;
        while out[p] != 0 {
            assert!(out[p] as usize <= 255);
            p += out[p] as usize + 1;
        }
        assert_eq!(p, out.len() - 1);
    }

    #[test]
    fn palette_limits() {
        let fr = scene(96, 64, 6, true);
        for (q, cap) in [(Quality::Smaller, 63usize), (Quality::Balanced, 127), (Quality::Best, 255)] {
            let (b, st) = encode_all(&fr, 96, 64, 12.0, Options { quality: q, loops: Some(0), ..Default::default() }).unwrap();
            let d = decode(&b);
            for s in &d.table_sizes {
                assert!(*s <= 256 && s.is_power_of_two());
            }
            // Every frame's colours: at most the quality's count (and the transparent slot beside them).
            for f in &d.frames {
                let mut u: Vec<[u8; 3]> = f.clone();
                u.sort();
                u.dedup();
                assert!(u.len() <= cap * (1 + st.local_palettes + 1), "{:?}: {} colours", q, u.len());
            }
            let mut h = Hist::new();
            let mut r = Rng(7);
            for _ in 0..50000 {
                h.add([(r.next() % 256) as u8, (r.next() % 256) as u8, (r.next() % 256) as u8], 1);
            }
            let p = quantize(&h, cap, 2);
            assert!(p.len() <= cap && p.len() > cap / 2, "{} of {}", p.len(), cap);
        }
        // Fewer colours than the cap: exactly those.
        let mut h = Hist::new();
        for c in [[0u8, 0, 0], [255, 255, 255], [255, 0, 0]] {
            h.add(c, 10);
        }
        assert_eq!(quantize(&h, 63, 1).len(), 3);
    }

    #[test]
    fn transparency_diff() {
        let (w, h) = (64usize, 48usize);
        let mut a = vec![0u8; w * h * 4];
        for i in 0..w * h {
            a[i * 4] = 20;
            a[i * 4 + 1] = 120;
            a[i * 4 + 2] = 200;
            a[i * 4 + 3] = 255;
        }
        let mut b = a.clone();
        for y in 10..20 {
            for x in 30..42 {
                let i = (y * w + x) * 4;
                b[i] = 250;
                b[i + 1] = 250;
                b[i + 2] = 10;
            }
        }
        let (gif, st) = encode_all(&[a.clone(), b.clone()], w as u16, h as u16, 10.0, Options::default()).unwrap();
        let d = decode(&gif);
        assert_eq!(st.frames_out, 2);
        assert_eq!(d.rects[0], (0, 0, w, h), "the first frame covers the picture");
        assert!(!d.transparent[0]);
        assert_eq!(d.rects[1], (30, 10, 12, 10), "only the changed square is stored");
        assert!(psnr(&d.frames[1], &b) > 40.0);
        // Nothing changed at all: no frame, the one before lengthened.
        let (gif, st) = encode_all(&[a.clone(), a.clone(), a.clone(), b.clone()], w as u16, h as u16, 10.0, Options::default()).unwrap();
        let d = decode(&gif);
        assert_eq!(st.frames_out, 2);
        assert_eq!(d.delays, vec![30, 10]);
        // A change under the smoothing threshold: kept as it was.
        let mut c = a.clone();
        for i in 0..w * h {
            c[i * 4] = c[i * 4].wrapping_add(1);
        }
        let (_, st) = encode_all(&[a.clone(), c], w as u16, h as u16, 10.0, Options::default()).unwrap();
        assert_eq!(st.frames_out, 1);
    }

    #[test]
    fn delays_and_loop() {
        let fr = scene(40, 30, 25, false);
        // 12 fps: 8 or 9 cs, never drifting — the total is the clip's length.
        let (b, st) = encode_all(&fr, 40, 30, 12.0, Options { quality: Quality::Balanced, loops: Some(0), ..Default::default() }).unwrap();
        let d = decode(&b);
        let total: u32 = d.delays.iter().map(|&x| x as u32).sum();
        assert_eq!(total, (25.0f64 / 12.0 * 100.0).round() as u32);
        assert!(d.delays.iter().all(|&x| x == 8 || x == 9 || x >= 16), "{:?}", d.delays);
        assert_eq!(st.delays, d.delays);
        assert_eq!(d.loops, Some(0));
        // 60 fps: nothing under 2 cs, the total kept.
        let (b, _) = encode_all(&fr, 40, 30, 60.0, Options { quality: Quality::Balanced, loops: Some(3), ..Default::default() }).unwrap();
        let d = decode(&b);
        assert!(d.delays.iter().all(|&x| x >= 2), "{:?}", d.delays);
        let total: u32 = d.delays.iter().map(|&x| x as u32).sum();
        assert_eq!(total, (25.0f64 / 60.0 * 100.0).round() as u32);
        assert_eq!(d.loops, Some(3));
        // Played once: no loop block.
        let (b, _) = encode_all(&fr[..2], 40, 30, 12.0, Options { quality: Quality::Smaller, loops: None, ..Default::default() }).unwrap();
        assert_eq!(decode(&b).loops, None);
        // No frame: still a GIF.
        let (b, _) = encode_all(&[], 8, 8, 12.0, Options::default()).unwrap();
        assert_eq!(decode(&b).frames.len(), 1);
    }

    #[test]
    fn quality_floors_and_order() {
        let fr = scene(120, 80, 12, true);
        let mut sizes = Vec::new();
        for (q, floor) in [(Quality::Smaller, 30.0), (Quality::Balanced, 33.0), (Quality::Best, 35.0)] {
            let (b, st) = encode_all(&fr, 120, 80, 12.0, Options { quality: q, loops: Some(0), ..Default::default() }).unwrap();
            let d = decode(&b);
            assert_eq!(d.frames.len(), st.frames_out);
            // (The decoded frame k is what shows at source frame k when no frame was folded.)
            let mut worst = 99.0f64;
            if d.frames.len() == fr.len() {
                let all: Vec<String> = d.frames.iter().enumerate().map(|(k, f)| format!("{:.1}", psnr(f, &fr[k]))).collect();
                println!("{:?} {} bytes, local {}, reused {}: {}", q, b.len(), st.local_palettes, st.reused_palettes, all.join(" "));
                for (k, f) in d.frames.iter().enumerate() {
                    worst = worst.min(psnr(f, &fr[k]));
                }
            } else {
                worst = psnr(d.frames.last().unwrap(), fr.last().unwrap());
            }
            assert!(worst >= floor, "{:?}: PSNR {:.1} under {}", q, worst, floor);
            sizes.push(b.len());
        }
        assert!(sizes[0] <= sizes[1] && sizes[1] <= sizes[2], "{:?}", sizes);
    }

    #[test]
    fn lossy_lzw() {
        // A noisy gradient: lossy LZW is smaller, decodes to exactly the indices it wrote back, and every pixel it
        // traded stays within its leave of the true colour.
        let pal: Vec<[u8; 3]> = (0..64).map(|i| [(i * 4) as u8, (i * 4) as u8, (i * 4) as u8]).collect();
        let mut r = Rng(99);
        let n = 20000;
        let targets: Vec<[u8; 3]> = (0..n).map(|i| { let v = ((i % 200) + (r.next() % 9) as usize) as u8; [v, v, v] }).collect();
        let idx0: Vec<u8> = targets.iter().map(|t| (t[0] / 4).min(63)).collect();
        let mut plain = Vec::new();
        lzw(&idx0, 6, &mut plain);
        let budget = 9 * 8 * 8;
        let mut idx = idx0.clone();
        let mut lossy = Vec::new();
        lzw_with(&mut idx, 6, &mut lossy, Some(&Lossy { pal: &pal, targets: &targets, trans: 64, budget }));
        assert!(lossy.len() < plain.len() * 9 / 10, "lossy {} vs {}", lossy.len(), plain.len());
        let (data, _) = blocks(&lossy, 1);
        assert_eq!(unlzw(&data, 6, n)[..n], idx[..]);
        for i in 0..n {
            if idx[i] != idx0[i] {
                let t = rgb(targets[i]);
                assert!(dist(rgb(pal[idx[i] as usize]), t) <= dist(rgb(pal[idx0[i] as usize]), t) + budget);
            }
        }
        // The transparent index is never traded either way.
        let mut idx = vec![64u8; 500];
        for i in (0..500).step_by(3) {
            idx[i] = 10;
        }
        let keep = idx.clone();
        let mut out = Vec::new();
        lzw_with(&mut idx, 7, &mut out, Some(&Lossy { pal: &pal, targets: &vec![[40, 40, 40]; 500], trans: 64, budget: 1 << 20 }));
        for i in 0..500 {
            assert_eq!(idx[i] == 64, keep[i] == 64);
        }
    }

    #[test]
    fn motion_lossy_fast_options() {
        let fr = scene(120, 80, 12, true);
        let enc = |o: Options| encode_all(&fr, 120, 80, 12.0, o).unwrap();
        let base = Options { quality: Quality::Balanced, loops: Some(0), motion: Some(70), lossy: Some(0), fast: false };
        let (b0, _) = enc(base.clone());
        let (b1, _) = enc(Options { lossy: Some(60), ..base.clone() });
        let (b2, _) = enc(Options { motion: Some(20), ..base.clone() });
        let (b3, _) = enc(Options { motion: Some(100), ..base.clone() });
        let (b4, s4) = enc(Options { fast: true, ..base.clone() });
        assert!(b1.len() < b0.len(), "lossy smaller: {} vs {}", b1.len(), b0.len());
        assert!(b2.len() < b0.len() && b0.len() <= b3.len(), "more smoothing, smaller: {} {} {}", b2.len(), b0.len(), b3.len());
        assert_eq!(s4.frames_out, decode(&b4).frames.len());
        for b in [&b1, &b2, &b4] {
            let d = decode(b);
            assert!(psnr(d.frames.last().unwrap(), fr.last().unwrap()) > 27.0);
        }
        // More than 256 colours over the animation (each frame's own palette).
        let d = decode(&b3);
        let mut all: Vec<[u8; 3]> = d.frames.concat();
        all.sort();
        all.dedup();
        assert!(all.len() > 256, "{} colours in all", all.len());
    }

    #[test]
    fn raw_stream() {
        let fr = scene(32, 24, 5, false);
        let mut raw: Vec<u8> = fr.concat();
        raw.extend_from_slice(&[1, 2, 3]);
        let (b, st) = encode_raw(&raw[..], Vec::new(), 32, 24, 10.0, Options::default(), |_| true).unwrap();
        assert_eq!(st.frames_in, 5, "the part frame at the end dropped");
        assert_eq!(decode(&b).delays.iter().map(|&x| x as u32).sum::<u32>(), 50);
        let r = encode_raw(&raw[..], Vec::new(), 32, 24, 10.0, Options::default(), |n| n < 2);
        assert!(r.is_err(), "a cancel stops it");
    }

    #[test]
    fn hostile_sizes() {
        // One pixel, odd sizes, a frame too short: no panic.
        let (b, _) = encode_all(&[vec![255, 0, 0, 255]], 1, 1, 12.0, Options::default()).unwrap();
        assert_eq!(decode(&b).frames.len(), 1);
        let mut g = GifWriter::new(Vec::new(), 4, 4, Options::default());
        assert!(g.push(&[0u8; 8], 0.0).is_err());
        let (b, _) = encode_all(&scene(7, 5, 3, true), 7, 5, 12.0, Options::default()).unwrap();
        assert_eq!(decode(&b).w, 7);
    }
}
