// Capture — a video's segments: the stretches marked with the player's floating A|B (or made in the editor), kept per
// file so the player's seek bar, its clip sheet and the Capture editor all see the same list. Pure apart from
// loadSegs/saveSegs (the browser's storage); the node tests run every rule here.
//
// A|B: A starts a segment at the time shown (A again before B moves that start); B ends it there and the segment is
// added (B before A: nothing). Several segments per file. Segment edges snap to the scene cuts and to the subtitle
// lines' starts and ends when dragged near one.

export interface Segment {
  id: string; a: number; b: number;
  /** A name the user gave (empty: «Segment n»). */
  name?: string;
  /** Where it came from: the player's marker, the editor, an accepted GIF suggestion. */
  from?: 'ab' | 'editor' | 'gif';
}
export interface SegFile { key: string; at: number; segs: Segment[] }
export interface SegStore { v: 1; files: SegFile[] }
/** The marker's state while A is set and B not yet. */
export interface AbState { pending: number | null }

export const SEG_KEY = 'kt.capture.segs';
export const MIN_LEN = 0.1;
const MAX_FILES = 150, MAX_SEGS = 60;
let seq = 0;
export const segId = (now = Date.now()): string => `s${now.toString(36)}${(seq++).toString(36)}`;
const clampT = (t: number, d: number) => Math.max(0, d > 0 ? Math.min(d, t) : t);
const sortSegs = (xs: Segment[]) => xs.slice().sort((x, y) => x.a - y.a || x.b - y.b);

/** A pressed at `t`: the start set (or moved, when A was already set). */
export function pressA(s: AbState, t: number): AbState { return { pending: Math.max(0, t) }; }
/** B pressed at `t`: with A set and B after it, the segment made and A cleared; otherwise nothing. */
export function pressB(s: AbState, t: number, segs: Segment[], duration = 0): { state: AbState; segs: Segment[]; added: Segment | null } {
  if (s.pending === null) return { state: s, segs, added: null };
  const a = clampT(s.pending, duration), b = clampT(t, duration);
  if (b - a < MIN_LEN) return { state: s, segs, added: null };
  const seg: Segment = { id: segId(), a, b, from: 'ab' };
  return { state: { pending: null }, segs: sortSegs([...segs, seg]).slice(0, MAX_SEGS), added: seg };
}
/** A press of the marker's single «A|B» key: A when none is pending, B otherwise. */
export function pressToggle(s: AbState, t: number, segs: Segment[], duration = 0): { state: AbState; segs: Segment[]; added: Segment | null } {
  return s.pending === null ? { state: pressA(s, t), segs, added: null } : pressB(s, t, segs, duration);
}

/** The times edges snap to: the cuts and the subtitle lines' starts and ends, sorted, each once. */
export function snapTargets(cuts: number[], cues: { start: number; end: number }[]): number[] {
  const xs = [...cuts, ...cues.flatMap((c) => [c.start, c.end])].filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const out: number[] = []; for (const x of xs) if (!out.length || x - out[out.length - 1] > 0.001) out.push(x);
  return out;
}
/** `t` moved onto the nearest target within `tol` seconds (else as it is). */
export function snap(t: number, targets: number[], tol: number): number {
  if (!targets.length || !(tol > 0)) return t;
  let lo = 0, hi = targets.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (targets[m] < t) lo = m + 1; else hi = m; }
  let best = t, bd = tol; for (const k of [lo - 1, lo, lo + 1]) { const x = targets[k]; if (x === undefined) continue; const d = Math.abs(x - t); if (d <= bd) { bd = d; best = x; } }
  return best;
}
/** One edge dragged to `t` (snapped), kept at least MIN_LEN from the other and inside the video. */
export function setEdge(seg: Segment, edge: 'a' | 'b', t: number, duration: number, targets: number[] = [], tol = 0): Segment {
  const x = clampT(snap(t, targets, tol), duration);
  if (edge === 'a') return { ...seg, a: Math.min(x, seg.b - MIN_LEN) };
  return { ...seg, b: Math.max(x, seg.a + MIN_LEN) };
}
/** The whole segment moved by `by` seconds (its length kept, inside the video); its start snapped when near a target. */
export function moveSeg(seg: Segment, by: number, duration: number, targets: number[] = [], tol = 0): Segment {
  const len = seg.b - seg.a; let a = snap(seg.a + by, targets, tol);
  a = Math.max(0, duration > 0 ? Math.min(duration - len, a) : a);
  return { ...seg, a, b: a + len };
}
/** Split at `t`: two segments, or the one given when `t` is not inside it far enough from its edges. */
export function splitSeg(seg: Segment, t: number): Segment[] {
  if (!(t - seg.a >= MIN_LEN && seg.b - t >= MIN_LEN)) return [seg];
  return [{ ...seg, b: t }, { ...seg, id: segId(), a: t, name: seg.name ? `${seg.name} 2` : undefined }];
}
export const replaceSeg = (segs: Segment[], id: string, next: Segment | Segment[]): Segment[] => sortSegs(segs.flatMap((s) => (s.id === id ? (Array.isArray(next) ? next : [next]) : [s])));
export const deleteSeg = (segs: Segment[], id: string): Segment[] => segs.filter((s) => s.id !== id);
export const renameSeg = (segs: Segment[], id: string, name: string): Segment[] => segs.map((s) => (s.id === id ? { ...s, name: name.trim() || undefined } : s));
export const addSeg = (segs: Segment[], seg: Segment): Segment[] => sortSegs([...segs.filter((s) => s.id !== seg.id), seg]).slice(0, MAX_SEGS);
/** The segment under `t` (the last one started before it), if any. */
export const segAt = (segs: Segment[], t: number): Segment | undefined => segs.filter((s) => t >= s.a && t <= s.b).pop();
/** The cut before / after `t` (a step of «previous cut» / «next cut»). */
export function neighbourCut(cuts: number[], t: number, dir: -1 | 1): number | null {
  if (dir > 0) { for (const c of cuts) if (c > t + 0.02) return c; return null; }
  for (let i = cuts.length - 1; i >= 0; i--) if (cuts[i] < t - 0.02) return cuts[i]; return null;
}
/** A time as the editor shows it: «m:ss.cc» (hours when needed). */
export function segTime(t: number): string {
  const x = Math.max(0, t); const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = x - h * 3600 - m * 60;
  const ss = s.toFixed(2).padStart(5, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
/** A segment's frame numbers at `fps`. */
export const frameOf = (t: number, fps: number): number => Math.round(t * (fps || 24));

/* ---- the store: per file, newest first, capped ---- */
export const emptySegs = (): SegStore => ({ v: 1, files: [] });
export const segsOf = (st: SegStore, key: string): Segment[] => st.files.find((f) => f.key === key)?.segs ?? [];
export function putSegs(st: SegStore, key: string, segs: Segment[], now = Date.now()): SegStore {
  const rest = st.files.filter((f) => f.key !== key);
  return { v: 1, files: (segs.length ? [{ key, at: now, segs: sortSegs(segs).slice(0, MAX_SEGS) }, ...rest] : rest).slice(0, MAX_FILES) };
}
export function parseSegs(raw: string | null): SegStore {
  try {
    const x = JSON.parse(raw ?? '') as SegStore;
    if (x && x.v === 1 && Array.isArray(x.files)) return { v: 1, files: x.files.filter((f) => f && typeof f.key === 'string' && Array.isArray(f.segs)).map((f) => ({ key: f.key, at: Number(f.at) || 0, segs: f.segs.filter((s) => s && Number.isFinite(s.a) && Number.isFinite(s.b) && s.b - s.a >= MIN_LEN / 2).map((s) => ({ ...s, id: String(s.id || segId()) })) })) };
  } catch { /* none */ }
  return emptySegs();
}
/** The key a file's segments are kept under: its path (or address), without a query's changing parts. */
export const segKey = (src: string): string => src.replace(/[?#].*$/, '');

let mem: SegStore | null = null; const subs = new Set<(key: string) => void>();
export function loadSegs(): SegStore { if (mem) return mem; try { mem = parseSegs(localStorage.getItem(SEG_KEY)); } catch { mem = emptySegs(); } return mem; }
export function saveSegs(key: string, segs: Segment[]): void {
  mem = putSegs(loadSegs(), key, segs); try { localStorage.setItem(SEG_KEY, JSON.stringify(mem)); } catch { /* full or private: kept for now */ }
  for (const f of subs) f(key);
}
export const fileSegs = (src: string): Segment[] => segsOf(loadSegs(), segKey(src));
export const setFileSegs = (src: string, segs: Segment[]): void => saveSegs(segKey(src), segs);
/** Told when a file's segments change (the player and the editor open at once). */
export function onSegs(fn: (key: string) => void): () => void { subs.add(fn); return () => subs.delete(fn); }
