// Subtitles synced to the speech (no model, no network): where people talk is read from the sound — the energy in the
// voice band (300–3400 Hz) against the whole, over a threshold that follows the noise, in 10 ms frames, short gaps
// bridged (the hangover) — and set against where the subtitle's dialogue lines are on screen (signs, songs and
// karaoke left out). The offset is the lag where the two agree best (Pearson correlation, only over the stretches of
// sound read): within ±4 s first, out to ±60 s only when that is not sure; seven frame-rate ratios are tried for a
// subtitle timed for another rate. Sure only when the peak stands clear of the best lag more than 2.5 s from it;
// otherwise nothing is changed. Mapping: media time = subtitle time × scale + shift. Pure — tested alone.

export const FRAME = 0.01;
/** A stretch of the sound, mono: where it starts in the video (s), its rate and samples. */
export interface AudioWindow { start: number; rate: number; pcm: Int16Array | Float32Array }
/** A stretch's speech, one value (0/1) per 10 ms frame from `start`. */
export interface SpeechWindow { start: number; on: Uint8Array }
export interface Span { start: number; end: number }

/* ---------- the speech in the sound ---------- */
type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };
function biquad(kind: 'hp' | 'lp', f: number, rate: number): Biquad {
  const w = (2 * Math.PI * Math.min(f, rate * 0.45)) / rate; const c = Math.cos(w); const al = Math.sin(w) / (2 * Math.SQRT1_2); const a0 = 1 + al;
  const b1 = kind === 'lp' ? 1 - c : -(1 + c); const b0 = kind === 'lp' ? (1 - c) / 2 : (1 + c) / 2;
  return { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
}
function run(q: Biquad, x: Float32Array): Float32Array {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = q.b0 * x[i] + q.b1 * x1 + q.b2 * x2 - q.a1 * y1 - q.a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
const pctl = (a: number[], p: number): number => { if (!a.length) return -120; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };
/** Speech frames of one stretch: the voice band's level over a floor that follows the noise (its low tenth over the
 *  3 s around), the band holding most of the energy, a run of at least 50 ms, gaps under 200 ms bridged. */
export function speechOf(w: AudioWindow): SpeechWindow {
  const n = w.pcm.length; const x = new Float32Array(n); const k = w.pcm instanceof Int16Array ? 1 / 32768 : 1;
  for (let i = 0; i < n; i++) x[i] = w.pcm[i] * k;
  const band = run(biquad('lp', 3400, w.rate), run(biquad('hp', 300, w.rate), x));
  const lo = run(biquad('lp', 250, w.rate), x);
  const fl = Math.max(1, Math.round(w.rate * FRAME)); const nf = Math.floor(n / fl);
  const lvl: number[] = new Array(nf); const ratio: number[] = new Array(nf);
  for (let f = 0; f < nf; f++) {
    let eb = 0, et = 0, el = 0; for (let i = f * fl; i < (f + 1) * fl; i++) { eb += band[i] * band[i]; et += x[i] * x[i]; el += lo[i] * lo[i]; }
    lvl[f] = 10 * Math.log10(eb / fl + 1e-12); ratio[f] = eb / (eb + el + 1e-12) * Math.min(1, (eb + el) / (et + 1e-12) + 0.2);
  }
  const on = new Uint8Array(nf); const half = 150; const step = 25; let floor = -120; const top = pctl(lvl, 0.97);
  for (let f = 0; f < nf; f++) {
    if (f % step === 0) floor = pctl(lvl.slice(Math.max(0, f - half), Math.min(nf, f + half)), 0.1);
    const thr = Math.max(floor + 6, -62, top - 30);
    on[f] = lvl[f] > thr && ratio[f] > 0.55 ? 1 : 0;
  }
  // (Runs shorter than 50 ms dropped — clicks —; then gaps under 200 ms closed — the hangover, without moving the edges.)
  const out = on.slice(); let i = 0;
  while (i < nf) { if (!out[i]) { i++; continue; } let j = i; while (j < nf && out[j]) j++; if (j - i < 5) out.fill(0, i, j); i = j; }
  i = 0; let last = -1;
  while (i < nf) { if (out[i]) { if (last >= 0 && i - last - 1 > 0 && i - last - 1 < 20) out.fill(1, last + 1, i); while (i < nf && out[i]) i++; last = i - 1; } else i++; }
  return { start: w.start, on: out };
}

/* ---------- the dialogue in the subtitle ---------- */
const SIGN_STYLE = /sign|song|lyric|kara|\bop\b|\bed\b|opening|ending|title|insert|note|\bts\b|typeset|logo|credit|staff|eyecatch/i;
const SIGN_TAG = /\\(pos|move|org|i?clip|p[1-9]|k[fo]?\d|K\d|fr[xyz]?-?\d|t\()/;
/** The spans of dialogue: ASS lines with no positioning, drawing or karaoke tags and not in a sign or song style;
 *  any line shorter than 0.2 s or longer than 10 s, or only a note (♪), left out. In time order, overlaps kept. */
export function dialogueSpans(cues: { start: number; end: number; text: string }[], ass?: string): Span[] {
  let raw: Span[] = [];
  if (ass && /\[Events\]/i.test(ass)) {
    let fmt: string[] = []; let inEv = false;
    for (const line of ass.split(/\r?\n/)) {
      const l = line.trim(); if (/^\[.*\]$/.test(l)) { inEv = /^\[Events\]$/i.test(l); continue; } if (!inEv) continue;
      if (/^Format:/i.test(l)) { fmt = l.slice(7).split(',').map((s) => s.trim().toLowerCase()); continue; }
      if (!/^Dialogue:/i.test(l) || !fmt.length) continue;
      const parts = l.slice(9).split(','); const at = (k: string) => fmt.indexOf(k);
      const text = parts.slice(fmt.length - 1).join(','); const style = parts[at('style')]?.trim() ?? ''; const name = parts[at('name')]?.trim() ?? '';
      const s = assTime(parts[at('start')]); const e = assTime(parts[at('end')]); if (s === null || e === null) continue;
      if (SIGN_STYLE.test(style) || SIGN_STYLE.test(name) || SIGN_TAG.test(text)) continue;
      const plain = text.replace(/\{[^}]*\}/g, '').replace(/\\[Nnh]/g, ' ').trim(); if (!plain || /^[♪♫\s~]+$/.test(plain) || /^[♪♫]/.test(plain)) continue;
      raw.push({ start: s, end: e });
    }
  } else raw = cues.filter((c) => { const tx = c.text.replace(/<[^>]+>/g, '').trim(); return tx && !/^[♪♫]/.test(tx) && !/[♪♫]\s*$/.test(tx); }).map((c) => ({ start: c.start, end: c.end }));
  // (Each line kept apart — its start is where a voice starts —; the same line twice, a layered copy, once.)
  const ok = raw.filter((x) => x.end - x.start >= 0.2 && x.end - x.start <= 10).sort((a, b) => a.start - b.start || a.end - b.end);
  return ok.filter((x, i) => i === 0 || Math.abs(x.start - ok[i - 1].start) > 0.05 || Math.abs(x.end - ok[i - 1].end) > 0.05);
}
function assTime(s: string | undefined): number | null { const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*$/.exec(s ?? ''); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}` : null; }

/* ---------- the two set against each other ---------- */
/** The scales tried (media = subtitle × scale + shift): 1 first; a ratio must beat 1 by more than 0.01. */
export const RATIOS = [1, 24000 / 23976, 23976 / 24000, 25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25];
export type SyncResult =
  | { ok: true; shift: number; scale: number; score: number; second: number; wide: boolean }
  | { ok: false; why: 'few-lines' | 'no-speech' | 'unsure'; score?: number; second?: number };
export const MIN_LINES = 12; const MIN_PEAK = 0.15; const MIN_GAP = 0.07; const MIN_RATIO = 1.3; const AWAY = 2.5;

// Two things are set against each other, each by Pearson's r, and the two r averaged: where the voice is against
// where a line is up (the level), and where a voice starts after a pause against where a line starts (the onsets,
// each a 150 ms triangle) — subtitles chained end to end look like one long block by the level, not by the onsets.
interface Frames { abs: Int32Array; lvl: Float64Array; ons: Float64Array }
const TRI = 15;
/** A line is put up a little before its voice (the usual lead-in, about a quarter second): its onset is compared 0.25 s later. */
export const LEAD_IN = 0.25;
function smear(x: Float64Array): Float64Array {
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) if (x[i]) for (let d = -TRI; d <= TRI; d++) { const j = i + d; if (j >= 0 && j < y.length) y[j] += x[i] * (1 - Math.abs(d) / (TRI + 1)); }
  return y;
}
/** The speech of every stretch as one list (absolute frame numbers, level, onsets), every `dec` frames averaged. */
function framesOf(ws: SpeechWindow[], dec: number): Frames {
  const abs: number[] = []; const lvl: number[] = []; const ons: number[] = [];
  for (const w of ws) {
    const imp = new Float64Array(w.on.length); let quiet = 15;
    for (let i = 0; i < w.on.length; i++) { if (w.on[i]) { if (quiet >= 15) imp[i] = 1; quiet = 0; } else quiet++; }
    const sm = smear(imp); const a0 = Math.round(w.start / FRAME);
    for (let i = 0; i + dec <= w.on.length; i += dec) { let s = 0, o = 0; for (let j = 0; j < dec; j++) { s += w.on[i + j]; o += sm[i + j]; } abs.push(Math.floor((a0 + i) / dec)); lvl.push(s / dec); ons.push(o / dec); }
  }
  return { abs: Int32Array.from(abs), lvl: Float64Array.from(lvl), ons: Float64Array.from(ons) };
}
/** The subtitle at a scale, in bins of `dec` × 10 ms from bin `base`: the share of each bin a line is up, and its line starts. */
function subTrack(sp: Span[], scale: number, dec: number, base: number, len: number): { lvl: Float64Array; ons: Float64Array } {
  const r = new Float64Array(len); const bin = FRAME * dec;
  for (const x of sp) {
    const s = (x.start * scale) / bin - base; const e = (x.end * scale) / bin - base;
    for (let i = Math.max(0, Math.floor(s)); i < Math.min(len, Math.ceil(e)); i++) r[i] += Math.min(i + 1, e) - Math.max(i, s);
  }
  for (let i = 0; i < len; i++) if (r[i] > 1) r[i] = 1;
  // (Onsets made at 10 ms and then binned, as the speech's are.)
  const fl = len * dec; const imp = new Float64Array(fl); let last = -1e9;
  for (const x of sp) { const st = x.start * scale; if (st - last < 0.15) continue; last = st; const i = Math.round((st + LEAD_IN) / FRAME - base * dec); if (i >= 0 && i < fl) imp[i] = 1; }
  const sm = smear(imp); const ons = new Float64Array(len);
  for (let i = 0; i < len; i++) { let o = 0; for (let j = 0; j < dec; j++) o += sm[i * dec + j]; ons[i] = o / dec; }
  return { lvl: r, ons };
}
function pearson(v: Float64Array, idx: Int32Array, R: Float64Array, L: number, sv: number, varV: number): number {
  const n = v.length; let sr = 0, srr = 0, svr = 0;
  for (let k = 0; k < n; k++) { const i = idx[k] - L; const r = i >= 0 && i < R.length ? R[i] : 0; sr += r; srr += r * r; svr += v[k] * r; }
  const varR = srr - (sr * sr) / n; const cov = svr - (sv * sr) / n;
  return varV > 1e-9 && varR > 1e-9 ? cov / Math.sqrt(varV * varR) : 0;
}
/** The two r averaged for each lag (in bins) from `lo` to `hi`. */
function scores(F: Frames, T: { lvl: Float64Array; ons: Float64Array }, base: number, lo: number, hi: number): Float64Array {
  const n = F.abs.length; const idx = Int32Array.from(F.abs, (a) => a - base);
  const st = (v: Float64Array) => { let s = 0, ss = 0; for (let k = 0; k < n; k++) { s += v[k]; ss += v[k] * v[k]; } return [s, ss - (s * s) / n]; };
  const [s1, v1] = st(F.lvl); const [s2, v2] = st(F.ons); const out = new Float64Array(hi - lo + 1);
  for (let L = lo; L <= hi; L++) out[L - lo] = (pearson(F.lvl, idx, T.lvl, L, s1, v1) + pearson(F.ons, idx, T.ons, L, s2, v2)) / 2;
  return out;
}
interface Peak { lag: number; score: number; second: number; edge: boolean }
/** The best lag (to a fraction of a bin: the middle of a flat top, else a parabola through the top three) and the
 *  best score more than `away` bins from it; `edge`: the best within `edgeBins` of an end of the search. */
function peakOf(sc: Float64Array, lo: number, away: number, edgeBins: number): Peak {
  let bi = 0; for (let i = 1; i < sc.length; i++) if (sc[i] > sc[bi]) bi = i;
  let a = bi, b = bi; while (a > 0 && sc[a - 1] >= sc[bi] - 1e-4) a--; while (b < sc.length - 1 && sc[b + 1] >= sc[bi] - 1e-4) b++;
  let lag = (a + b) / 2;
  if (a === b && bi > 0 && bi < sc.length - 1) { const y0 = sc[bi - 1], y1 = sc[bi], y2 = sc[bi + 1]; const d = y0 - 2 * y1 + y2; if (d < 0) lag = bi + Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / d)); }
  let second = -1; for (let i = 0; i < sc.length; i++) if (Math.abs(i - lag) > away && sc[i] > second) second = sc[i];
  return { lag: lag + lo, score: sc[bi], second: Math.max(0, second), edge: lag < edgeBins || lag > sc.length - 1 - edgeBins };
}
const sure = (p: Peak) => p.score >= MIN_PEAK && p.score - p.second >= MIN_GAP && p.score >= MIN_RATIO * p.second && !p.edge;

/** The search at one scale within ±`range` s: coarse (100 ms) when wide, then 10 ms around the best. */
function searchAt(ws: SpeechWindow[], sp: Span[], scale: number, range: number): Peak {
  const dec = range > 8 ? 10 : 1; const F = framesOf(ws, dec); const binS = FRAME * dec;
  let minA = F.abs[0], maxA = F.abs[0]; for (const a of F.abs) { if (a < minA) minA = a; if (a > maxA) maxA = a; }
  const R0 = Math.ceil(range / binS); const base = minA - R0 - 2; const T = subTrack(sp, scale, dec, base, maxA - minA + 2 * R0 + 6);
  let p = peakOf(scores(F, T, base, -R0, R0), -R0, Math.round(AWAY / binS), Math.round(1.5 / binS));
  if (dec > 1) {
    // (The coarse lag made exact: 10 ms steps within 0.3 s of it; its sureness kept from the wide look.)
    const F1 = framesOf(ws, 1); const c = Math.round((p.lag * binS) / FRAME); const W = 30; let mn = F1.abs[0], mx = F1.abs[0]; for (const a of F1.abs) { if (a < mn) mn = a; if (a > mx) mx = a; }
    const b1 = mn - Math.abs(c) - W - 2; const T1 = subTrack(sp, scale, 1, b1, mx - b1 + Math.abs(c) + W + 4);
    const fine = peakOf(scores(F1, T1, b1, c - W, c + W), c - W, 1e9, 0);
    p = { ...p, lag: fine.lag / dec, score: Math.max(p.score, fine.score) };
  }
  return { ...p, lag: p.lag * binS };
}
/** How well a given mapping fits (the score of the delay and scale in use: a result must do better to be taken). */
export function fitOf(ws: SpeechWindow[], sp: Span[], scale: number, shift: number): number {
  const F = framesOf(ws, 1); let mn = F.abs[0], mx = F.abs[0]; for (const a of F.abs) { if (a < mn) mn = a; if (a > mx) mx = a; }
  const L = Math.round(shift / FRAME); const base = mn - Math.abs(L) - 2; const T = subTrack(sp, scale, 1, base, mx - base + Math.abs(L) + 4);
  return scores(F, T, base, L, L)[0];
}
/** (S8) Each signal alone at a given mapping — the voice level's r and the voice onsets' r —: two independent signals
 *  agreeing when both find the line there (syncGate.ts). */
export function signalsAt(ws: SpeechWindow[], sp: Span[], scale: number, shift: number): { lvl: number; ons: number } {
  const F = framesOf(ws, 1); const n = F.abs.length; if (!n) return { lvl: 0, ons: 0 }; let mn = F.abs[0], mx = F.abs[0]; for (const a of F.abs) { if (a < mn) mn = a; if (a > mx) mx = a; }
  const L = Math.round(shift / FRAME); const base = mn - Math.abs(L) - 2; const T = subTrack(sp, scale, 1, base, mx - base + Math.abs(L) + 4); const idx = Int32Array.from(F.abs, (x) => x - base);
  const st = (v: Float64Array) => { let s = 0, ss = 0; for (let k = 0; k < n; k++) { s += v[k]; ss += v[k] * v[k]; } return [s, ss - (s * s) / n]; };
  const [s1, v1] = st(F.lvl); const [s2, v2] = st(F.ons);
  return { lvl: pearson(F.lvl, idx, T.lvl, L, s1, v1), ons: pearson(F.ons, idx, T.ons, L, s2, v2) };
}
/** (S8) The share of the dialogue lines inside the sound read that land on speech (a third of the line or more) at a
 *  mapping — Harbor's cue-on-speech coverage. */
export function coverageOf(ws: SpeechWindow[], sp: Span[], scale: number, shift: number): number {
  let n = 0, on = 0;
  for (const x of sp) {
    const s = x.start * scale + shift, e = x.end * scale + shift; const w = ws.find((y) => s >= y.start && e <= y.start + y.on.length * FRAME); if (!w) continue;
    const i0 = Math.floor((s - w.start) / FRAME), i1 = Math.ceil((e - w.start) / FRAME); let k = 0; for (let i = i0; i < i1; i++) k += w.on[i] ?? 0;
    n++; if (k >= (i1 - i0) / 3) on++;
  }
  return n ? on / n : 0;
}
/** The subtitle's shift and scale against the speech, or why it cannot be told (then nothing is to change). */
/** (S22) Whether a scale other than 1 wins over 1: by more than 0.01 as a rule; with a prior from the episode's runtime
 *  (runtimePrior.ts), by anything at all for the scale it points to, and by more than 0.03 for the others. */
export function ratioWins(score: number, one: number, r: number, prior: number | null | undefined): boolean {
  const margin = prior == null ? 0.01 : Math.abs(prior - r) < 0.002 ? 0 : 0.03;
  return score > one + margin;
}
/** `cap`: the widest offset searched (s; the runtime's bound — runtimePrior.ts offsetCap), 60 without one. */
export function alignSpeech(ws: SpeechWindow[], sp: Span[], prior: number | null = null, cap: number | null = null): SyncResult {
  const frames = ws.reduce((n, w) => n + w.on.length, 0); const speech = ws.reduce((n, w) => n + w.on.reduce((a, b) => a + b, 0), 0);
  if (!frames || speech < 300 || speech > frames * 0.97) return { ok: false, why: 'no-speech' };
  const t0 = Math.min(...ws.map((w) => w.start)) - 60; const t1 = Math.max(...ws.map((w) => w.start + w.on.length * FRAME)) + 60;
  const near = sp.filter((x) => RATIOS.some((r) => x.end * r > t0 && x.start * r < t1));
  if (near.length < MIN_LINES) return { ok: false, why: 'few-lines' };
  let best: { p: Peak; scale: number } | null = null; let wide = false;
  for (const range of [4, Math.max(4, Math.min(60, cap ?? 60))]) {
    let one: Peak | null = null; best = null;
    for (const r of RATIOS) { const p = searchAt(ws, near, r, range); if (r === 1) one = p; if (!best || (p.score > best.p.score && (r === 1 || ratioWins(p.score, one?.score ?? 0, r, prior)))) best = { p, scale: r }; }
    if (best && sure(best.p)) { wide = range > 4; break; }
  }
  if (!best || !sure(best.p)) return { ok: false, why: 'unsure', score: best?.p.score, second: best?.p.second };
  return { ok: true, shift: Math.round(best.p.lag * 1000) / 1000, scale: best.scale, score: best.p.score, second: best.p.second, wide };
}

/** Where to read the sound: three stretches of `len` s (one, the whole, when the video is short), each where the
 *  subtitle has the most dialogue lines starting, kept apart (a third of the video each, so a wrong frame rate shows). */
export function windowsFor(duration: number, sp: Span[] = [], len = 90): { start: number; len: number }[] {
  if (!(duration > 0)) return [{ start: 0, len }];
  if (duration <= len * 3.3) return [{ start: 0, len: Math.min(duration, len * 3) }];
  const part = duration / 3; const out: { start: number; len: number }[] = [];
  for (let k = 0; k < 3; k++) {
    const lo = k * part, hi = Math.min(duration, (k + 1) * part) - len; let best = Math.max(0, Math.min(duration - len, (k + 0.5) * part - len / 2)); let most = -1;
    if (sp.length) for (let s = lo; s <= hi; s += 5) { let n = 0; for (const x of sp) if (x.start >= s + 1 && x.start < s + len - 1) n++; if (n > most) { most = n; best = s; } }
    out.push({ start: Math.round(best), len });
  }
  return out;
}
/** The outcome as the sheet shows it, against the delay and scale in use: moved (by how much), already in sync, or
 *  not (nothing changed). «Never worse»: a result that fits no better than what is in use is «in sync». */
export type SyncVerdict = { kind: 'moved'; delay: number; scale: number; by: number } | { kind: 'insync' } | { kind: 'fail'; why: string };
export function verdictOf(r: SyncResult, now: { delay: number; scale: number }, fitNow: number): SyncVerdict {
  if (!r.ok) return { kind: 'fail', why: r.why };
  const sameScale = Math.abs(r.scale - now.scale) < 1e-4;
  if (sameScale && Math.abs(r.shift - now.delay) < 0.15) return { kind: 'insync' };
  if (fitNow >= r.score - 0.01) return { kind: 'insync' };
  return { kind: 'moved', delay: r.shift, scale: r.scale, by: Math.round((r.shift - now.delay) * 100) / 100 };
}

/** A styled (ASS) subtitle's line times multiplied by `k` (for a renderer with no rate of its own). */
export function scaleAssTimes(text: string, k: number): string {
  if (k === 1) return text;
  const f = (x: string) => { const v = assTime(x); if (v === null) return x; const c = Math.max(0, Math.round(v * k * 100)); const h = Math.floor(c / 360000), m = Math.floor(c / 6000) % 60, sec = Math.floor(c / 100) % 60, cs = c % 100; return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`; };
  return text.replace(/^((?:Dialogue|Comment):\s*[^,]*,)([^,]*),([^,]*),/gm, (_, a: string, s: string, e: string) => `${a}${f(s)},${f(e)},`);
}
/** «+0.84» / «−2.30»: the move as the sheet and the toast say it (kept left to right inside any text). */
export const signed = (v: number): string => `⁦${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(2)}⁩`;
