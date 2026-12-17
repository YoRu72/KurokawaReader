// Guided live sync (S6) and the auto-sync verdict's tiers (P8). Live sync: the reader says «this line is heard now»
// for one line, then another far from it; one point is a delay, two points a delay and a rate (a subtitle made for
// another frame rate drifts). Two points closer than 3 s, or a drift past 5 %, measure the reader's reaction rather
// than the subtitle: the latest point alone is kept. The result is the player's own delay and rate (subtitles.ts
// setTiming): shown time = rate × cue time + delay. Pure (tests/subtextsync.cjs).
export interface SyncPoint { /** The line's own start. */ t: number; /** The video's time when it was heard. */ at: number }
export const MIN_GAP_SEC = 3;
export const MAX_SLOPE = 0.05;
/** The shift each line gets at its own time t (the nudge added on top). */
export function deltaFn(points: SyncPoint[], nudge: number): (t: number) => number {
  if (!points.length) return () => nudge;
  if (points.length === 1) { const d = points[0].at - points[0].t; return () => d + nudge; }
  const s = [...points].sort((a, b) => a.t - b.t); const a = s[0]; const b = s[s.length - 1];
  const d1 = a.at - a.t; const span = b.t - a.t; const m = (b.at - b.t - d1) / span;
  if (span < MIN_GAP_SEC || !Number.isFinite(m) || Math.abs(m) > MAX_SLOPE) { const last = points[points.length - 1]; return () => last.at - last.t + nudge; }
  return (t: number) => d1 + m * (t - a.t) + nudge;
}
/** Why two points were not taken as a drift: too close (the gap, s) or too steep (the slope, %). */
export function evaluatePoints(points: SyncPoint[]): { gapSec: number | null; slopePct: number | null } {
  if (points.length < 2) return { gapSec: null, slopePct: null };
  const s = [...points].sort((a, b) => a.t - b.t); const a = s[0]; const b = s[s.length - 1]; const gap = Math.abs(b.t - a.t);
  let slopePct: number | null = null; if (gap > 1e-9) { const m = Math.abs(((b.at - b.t) - (a.at - a.t)) / (b.t - a.t)); if (m > MAX_SLOPE) slopePct = Math.round(m * 1000) / 10; }
  return { gapSec: gap < MIN_GAP_SEC ? Math.round(gap * 10) / 10 : null, slopePct };
}
/** The points (and nudge) as the player's delay and rate: shown = rate × t + delay. */
export function timingOf(points: SyncPoint[], nudge: number): { delay: number; rate: number } {
  const f = deltaFn(points, nudge); const d0 = f(0); const d1 = f(1000); const m = (d1 - d0) / 1000;
  return { delay: Math.round(d0 * 1000) / 1000, rate: Math.round((1 + m) * 1e6) / 1e6 };
}
/** A new point: two kept at most — the first and the newest. */
export const addPoint = (points: SyncPoint[], p: SyncPoint): SyncPoint[] => (points.length < 2 ? [...points, p] : [points[0], p]);
/** The line a point is taken from: the one on screen (or the last one shown) at the line's own time `tm`. */
export function lineAt(cues: { start: number; end: number }[], tm: number): number {
  let best = -1; for (let i = 0; i < cues.length; i++) { if (cues[i].start <= tm + 0.05) best = i; else break; } return best;
}

/* ---------- the auto-sync verdict: what the panel says after «Sync to speech» ---------- */
export type SyncPhase = 'synced' | 'offer' | 'wrong' | 'declined' | 'error' | 'picture';
/** The tier of a sync result: `r` the alignment (its peak score and the runner-up), `kind` what it would do, `mismatch`
 *  the track's release judged incompatible (S4). Sure (a clear peak) → applied with «Looks right / Still off»; a peak
 *  only a little above the next → offered as a best guess; nothing sure on a track of another release → «Different
 *  subtitle version»; else declined. */
export function syncPhase(o: { ok: boolean; why?: string; score?: number; second?: number; kind: 'moved' | 'insync' | 'fail' | 'picture' | 'error'; mismatch?: boolean }): SyncPhase {
  if (o.kind === 'error') return 'error'; if (o.kind === 'picture') return 'picture';
  if (o.kind === 'insync') return 'synced';
  if (o.kind === 'moved') { const margin = (o.score ?? 0) - (o.second ?? 0); return (o.score ?? 0) >= 0.3 && margin >= 0.1 ? 'synced' : 'offer'; }
  return o.mismatch && o.why === 'unsure' ? 'wrong' : 'declined';
}
/** The pill's words: «+300 ms» (Arabic digits by the caller). */
export const offsetText = (sec: number): string => { const ms = Math.round(sec * 1000); return `${ms > 0 ? '+' : ms < 0 ? '−' : ''}${Math.abs(ms)} ms`; };

/* ---------- (S6b) live sync: one section fixed on its own, a line found by its words, the result kept as a track ---------- */
/** A section of lines (by index, both ends in) moved by `off` seconds on top of the whole subtitle's timing. */
export interface Section { lo: number; hi: number; off: number }
/** A section set again: the one over the same lines replaced. */
export const putSection = (secs: Section[], s: Section): Section[] => [...secs.filter((x) => !(x.lo === s.lo && x.hi === s.hi)), s];
/** The extra shift of line `i`. */
export const sectionShift = (secs: Section[], i: number): number => secs.reduce((a, s) => a + (i >= s.lo && i <= s.hi ? s.off : 0), 0);
/** The lines as they would be shown: `base` (own time → shown time) and each line's section shift; never before 0. */
export function shownCues<C extends { start: number; end: number; text: string }>(cues: C[], base: (t: number) => number, secs: Section[]): C[] {
  return cues.map((c, i) => { const x = sectionShift(secs, i); const start = Math.round(Math.max(0, base(c.start) + x) * 1000) / 1000; return { ...c, start, end: Math.max(start + 0.001, Math.round((base(c.end) + x) * 1000) / 1000) }; });
}
/** The plain words of a line (tags and styling codes out). */
export const plainLine = (s: string): string => s.replace(/\{[^}]*\}|<[^>]+>/g, '').replace(/\\N/g, ' ').split('\n').join(' ');
/** The lines whose words hold `q` (any case), at most `max`. */
export function findLines(cues: { text: string }[], q: string, max = 60): number[] {
  const w = q.trim().toLocaleLowerCase(); if (!w) return []; const out: number[] = [];
  for (let i = 0; i < cues.length && out.length < max; i++) if (plainLine(cues[i].text).toLocaleLowerCase().includes(w)) out.push(i);
  return out;
}
/** A styled (ASS) file's events re-timed through `map` (own time → shown time), its styling kept whole. */
export function retimeAss(text: string, map: (t: number) => number): string {
  const parse = (s: string) => { const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*$/.exec(s); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}` : null; };
  const fmt = (v: number) => { const c = Math.max(0, Math.round(v * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
  return text.replace(/^((?:Dialogue|Comment):\s*[^,]*,)([^,]*),([^,]*),/gm, (all, a: string, s: string, e: string) => { const s0 = parse(s), e0 = parse(e); if (s0 === null || e0 === null) return all; const s1 = map(s0); return `${a}${fmt(s1)},${fmt(Math.max(s1 + 0.01, map(e0)))},`; });
}
