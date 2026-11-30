// Capture — from the scan's samples to the episode's shape (pure): its CUTS (hard cuts, and fades and dissolves as
// transitions with a span, so a pick never lands inside one), its SCENES (between them) and the RANGES to leave out
// (opening, ending, credits, preview): from the file's chapters when it has them, else found — a block of about a
// minute and a half near the start or the end, cut fast, sung (karaoke lines) rather than spoken. Each found range
// carries a confidence; callers may replace them.
import type { Sample, Cut, Scene, MarkedRange, Chapter, CueLite, RangeKind } from './types';
import { hashDist } from './features';

export const DARK = 20;
const median = (xs: number[]): number => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Hard cuts and transitions. */
export function findCuts(s: Sample[]): Cut[] {
  const out: Cut[] = []; const n = s.length; if (n < 2) return out;
  const d = (a: number, b: number) => hashDist(s[a].hash, s[b].hash);
  const hard = new Array<boolean>(n).fill(false);
  for (let i = 1; i < n; i++) {
    const around: number[] = []; for (let j = Math.max(1, i - 4); j <= Math.min(n - 1, i + 4); j++) if (j !== i) around.push(s[j].motion);
    const base = median(around); const m = s[i].motion; const hd = d(i - 1, i);
    // (A spike against its neighbours with a changed picture; or a picture changed outright, however calm.)
    if ((m >= Math.max(12, 2.2 * base) && hd >= 14) || (hd >= 26 && m >= 6)) hard[i] = true;
  }
  // Fades: a run of dark samples, with the falling (before) and rising (after) samples around it.
  const used = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (s[i].luma >= DARK || used[i]) continue;
    let j = i; while (j + 1 < n && s[j + 1].luma < DARK) j++;
    let a = i; while (a - 1 >= 0 && s[a - 1].luma > s[a].luma + 3 && !hard[a]) a--;
    let b = j; while (b + 1 < n && s[b + 1].luma > s[b].luma + 3 && !hard[b + 1]) b++;
    for (let k = a; k <= b; k++) used[k] = true; for (let k = a + 1; k <= b; k++) hard[k] = false;
    const from = s[Math.max(0, a)].t, to = s[Math.min(n - 1, b)].t;
    out.push({ at: (s[i].t + s[j].t) / 2, from, to, kind: 'fade' }); i = b;
  }
  // Dissolves: a stable picture A, two to six steps of moderate change with the middle softer than both ends, then a
  // stable picture B far from A.
  for (let i = 2; i < n; i++) {
    if (used[i]) continue;
    for (let k = 2; k <= 6 && i - k >= 0; k++) {
      const a = i - k; if (used[a]) break; let ok = d(a, i) >= 22;
      for (let j = a + 1; ok && j <= i; j++) if (hard[j] || used[j] || d(j - 1, j) >= 20) ok = false;
      if (!ok) continue;
      const stableA = a === 0 || d(a - 1, a) < 12; const stableB = i === n - 1 || d(i, i + 1) < 12; if (!stableA || !stableB) continue;
      let midSharp = Infinity; for (let j = a + 1; j < i; j++) midSharp = Math.min(midSharp, s[j].sharp);
      if (!(midSharp < 0.8 * Math.min(s[a].sharp, s[i].sharp))) continue;
      let moving = 0; for (let j = a + 1; j <= i; j++) moving += s[j].motion; if (moving < 6) continue;
      for (let j = a; j <= i; j++) used[j] = true;
      out.push({ at: (s[a].t + s[i].t) / 2, from: s[a].t, to: s[i].t, kind: 'dissolve' }); break;
    }
  }
  for (let i = 1; i < n; i++) if (hard[i] && !used[i] && !used[i - 1]) out.push({ at: (s[i - 1].t + s[i].t) / 2, from: (s[i - 1].t + s[i].t) / 2, to: (s[i - 1].t + s[i].t) / 2, kind: 'cut' });
  out.sort((x, y) => x.at - y.at);
  // (Two boundaries closer than half a second: one.)
  const merged: Cut[] = []; for (const c of out) { const p = merged[merged.length - 1]; if (p && c.from - p.to < 0.5) { p.to = Math.max(p.to, c.to); if (c.kind !== 'cut') p.kind = c.kind; p.at = (p.from + p.to) / 2; } else merged.push({ ...c }); }
  return merged;
}

/** Scenes between the boundaries; each with its sharpest usable sample (not dark, not at an edge). */
export function findScenes(s: Sample[], cuts: Cut[], duration: number): Scene[] {
  const out: Scene[] = []; if (!s.length) return out;
  const edges: [number, number][] = []; let st = 0;
  for (const c of cuts) { edges.push([st, c.kind === 'cut' ? c.at : c.from]); st = c.kind === 'cut' ? c.at : c.to; }
  edges.push([st, Math.max(duration, s[s.length - 1].t)]);
  let k = 0;
  for (const [start, end] of edges) {
    if (end - start <= 0.05) continue;
    while (k < s.length && s[k].t < start - 1e-6) k++;
    let j = k; const idx: number[] = [];
    // (A transition's own samples belong to no scene: the scene spans only up to where it begins and from where it ends.)
    while (j < s.length && s[j].t <= end + 1e-6) { idx.push(j); j++; }
    const use = idx; if (!use.length) continue;
    const margin = 0.34; const core = use.filter((i) => s[i].t - start >= margin && end - s[i].t >= margin);
    // (Dark frames only when the scene has nothing else: a picker that rejects dark ones leaves such a scene out.)
    const lit = (core.length ? core : use).filter((i) => s[i].luma >= DARK); const pool = lit.length ? lit : (core.length ? core : use);
    let best = -1; for (const i of pool) if (best < 0 || s[i].sharp - s[i].motion * 4 > s[best].sharp - s[best].motion * 4) best = i;
    const mid = use[use.length >> 1];
    out.push({ index: out.length, start, end, length: end - start, motion: use.reduce((a, i) => a + s[i].motion, 0) / use.length, luma: use.reduce((a, i) => a + s[i].luma, 0) / use.length, color: s[mid].color, best, samples: [use[0], use[use.length - 1]] });
  }
  return out;
}

const RANGE_NAMES: [RegExp, RangeKind][] = [
  [/(^|[^a-z])(op|opening|intro|オープニング|片头)([^a-z]|$)/i, 'opening'],
  [/(^|[^a-z])(ed|ending|outro|エンディング|片尾)([^a-z]|$)/i, 'ending'],
  [/credits?|staff|スタッフ/i, 'credits'],
  [/preview|next\s*(episode|time)|予告|次回/i, 'preview'],
];
/** A chapter's title read as a range kind (OP, Ending, Credits, 予告…), or null. */
export function chapterKind(title: string): RangeKind | null { for (const [re, k] of RANGE_NAMES) if (re.test(title.trim())) return k; return null; }

/** The ranges to leave out: the chapters' when they name them, else found. */
export function findRanges(s: Sample[], cuts: Cut[], duration: number, chapters: Chapter[] = [], cues: CueLite[] = []): MarkedRange[] {
  const fromCh: MarkedRange[] = []; for (const c of chapters) { const k = chapterKind(c.title); if (k && c.end > c.start) fromCh.push({ kind: k, start: c.start, end: c.end, source: 'chapters', confidence: 1 }); }
  if (fromCh.length) return fromCh;
  const D = Math.floor(duration); if (D < 300 || s.length < 30) return [];
  // (Per second: boundaries, karaoke lines, spoken lines, dark frames.)
  const cut = new Float64Array(D + 1), kar = new Float64Array(D + 1), talk = new Float64Array(D + 1), dark = new Float64Array(D + 1);
  for (const c of cuts) { const x = Math.floor(c.at); if (x >= 0 && x <= D) cut[x]++; }
  const hasKaraoke = cues.some((c) => c.karaoke); const hasCues = cues.length > 0;
  for (const c of cues) { if (c.sign) continue; for (let x = Math.max(0, Math.floor(c.start)); x <= Math.min(D, Math.floor(c.end)); x++) (c.karaoke ? kar : talk)[x] = 1; }
  for (const x of s) if (x.luma < DARK) dark[Math.min(D, Math.floor(x.t))] = 1;
  const pre = (a: Float64Array) => { const p = new Float64Array(a.length + 1); for (let i = 0; i < a.length; i++) p[i + 1] = p[i] + a[i]; return p; };
  const pc = pre(cut), pk = pre(kar), pt = pre(talk), pd = pre(dark); const sum = (p: Float64Array, a: number, b: number) => p[Math.min(b, D + 1)] - p[Math.max(0, a)];
  const overall = Math.max(1, (cuts.length / duration) * 60);
  const edge = (x: number) => (sum(pc, x - 1, x + 2) > 0 || sum(pd, x - 1, x + 2) > 0 ? 1 : 0);
  // (Openings and endings run about a minute and a half: a span of 90 s preferred a little over its neighbours.)
  const near90 = (L: number) => 0.05 * (1 - Math.abs(L - 90) / 5);
  // (How fast a window is cut, against the episode's own pace and against its fastest window: so the fastest block wins.)
  let peak = overall; for (let a = 0; a + 90 <= D; a++) peak = Math.max(peak, (sum(pc, a, a + 90) / 90) * 60);
  // (An episode with no block clearly faster than its own pace has no opening to find by pace.)
  const strength = Math.min(1, Math.max(0, (peak / overall - 1.3) / 0.7));
  const score = (a: number, L: number) => {
    const b = a + L; const dens = (sum(pc, a, b) / L) * 60; const rel = strength * Math.min(1, Math.max(0, (dens - overall) / (peak - overall)));
    const kf = sum(pk, a, b) / L, tf = sum(pt, a, b) / L; const ed = (edge(a) + edge(b)) / 2;
    if (!hasCues) return 0.75 * rel + 0.25 * ed + near90(L);
    return (hasKaraoke ? 0.4 * rel + 0.5 * kf : 0.65 * rel) - 0.45 * tf + 0.15 * ed + (hasKaraoke ? 0 : 0.1 * (1 - tf)) + near90(L);
  };
  const best = (lo: number, hi: number): { a: number; L: number; sc: number } | null => {
    let r: { a: number; L: number; sc: number } | null = null;
    for (let L = 85; L <= 95; L++) for (let a = Math.max(0, lo); a + L <= Math.min(D, hi); a++) { const sc = score(a, L); if (!r || sc > r.sc + 1e-9) r = { a, L, sc }; }
    return r;
  };
  const out: MarkedRange[] = []; const cap = hasCues ? 1 : 0.75; const conf = (sc: number) => Math.round(Math.min(cap, Math.max(0, sc)) * 100) / 100;
  const op = best(0, Math.min(Math.round(D * 0.35), 600) + 95);
  if (op && conf(op.sc) >= 0.45) out.push({ kind: 'opening', start: op.a, end: op.a + op.L, source: 'detected', confidence: conf(op.sc) });
  const endFrom = Math.max(Math.round(D * 0.6), D - 420, op ? op.a + op.L : 0);
  const en = best(endFrom, D);
  if (en && conf(en.sc) >= 0.45) {
    out.push({ kind: 'ending', start: en.a, end: en.a + en.L, source: 'detected', confidence: conf(en.sc) });
    const rest = duration - (en.a + en.L); if (rest >= 5 && rest <= 75) out.push({ kind: 'preview', start: en.a + en.L, end: duration, source: 'detected', confidence: Math.round(conf(en.sc) * 80) / 100 });
  }
  return out;
}

/** The whole analysis of a scan's samples. */
export function analyze(samples: Sample[], duration: number, chapters: Chapter[] = [], cues: CueLite[] = []): { cuts: Cut[]; scenes: Scene[]; ranges: MarkedRange[] } {
  const cuts = findCuts(samples); const scenes = findScenes(samples, cuts, duration);
  return { cuts, scenes, ranges: findRanges(samples, cuts, duration, chapters, cues) };
}
/** Whether a time falls inside a transition (with a margin, seconds). */
export const inTransition = (cuts: Cut[], t: number, margin = 0.2): boolean => cuts.some((c) => c.kind !== 'cut' ? t >= c.from - margin && t <= c.to + margin : Math.abs(t - c.at) < margin);
export const inRanges = (ranges: MarkedRange[], t: number): boolean => ranges.some((r) => t >= r.start && t <= r.end);
/** Karaoke lines (\k tags) among an ASS file's dialogue, as light cues. */
export function assCues(ass: string): CueLite[] {
  const out: CueLite[] = []; const tm = (x: string) => { const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(x); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0; };
  let fmt: string[] = [];
  for (const line of ass.split(/\r?\n/)) {
    if (/^Format:/i.test(line) && /Start/i.test(line) && /Text/i.test(line)) { fmt = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); continue; }
    if (!/^Dialogue:/i.test(line)) continue; const parts = line.slice(9).split(','); const f = fmt.length ? fmt : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    const ti = f.indexOf('text'); const text = parts.slice(ti).join(','); const st = parts[f.indexOf('start')] ?? '', en = parts[f.indexOf('end')] ?? '';
    const style = (parts[f.indexOf('style')] ?? '').toLowerCase();
    const karaoke = /\\(k|kf|ko|K)\d/.test(text) || /(^|[^a-z])(op|ed|kara|karaoke|song|opening|ending)([^a-z]|$)/.test(style);
    // (Signs — placed, moved, drawn or turned lines, on-screen text and typesetting — are not speech.)
    const sign = !karaoke && /\\(pos|move|p[1-9]|i?clip|org|fr[xyz]?-?\d)/.test(text);
    out.push({ start: tm(st), end: tm(en), text: text.replace(/\{[^}]*\}/g, '').replace(/\\N/gi, ' ').trim(), karaoke, sign });
  }
  return out.filter((c) => c.end > c.start);
}
