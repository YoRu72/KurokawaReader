// «Skip silences», its rules alone (no page, no player, the clock handed in — silence.ts runs them).
// Ported as our own TypeScript from REX Player (Android, Apache License 2.0), read at commit
// 626e6f4f020a815354d0e957e3b0fac50d37dc92: ui/player/managers/SkipSilenceManager.kt (the limits of the four choices,
// the wait after a seek, a margin kept on each side of a silence) and PlaybackSpeedController.kt (the speed held by
// the finger first, then the higher of the chosen speed and the quiet one). Changed: a file is read in pieces and the
// pieces joined, the margins follow the speed, and a speed changed by anything else ends the boost of that silence.
import type { PlayerPrefs } from './prefs';

export interface Quiet { start: number; end: number }
export type SilenceWay = 'fast' | 'cut';
export interface SilenceSet { on: boolean; way: SilenceWay; speed: number; db: number; len: number }
/** The four choices' ends, steps and defaults (the rows and the player both read them here). */
export const SILENCE = {
  speed: { min: 1.5, max: 5, step: 0.25, def: 2.5 },
  db: { min: -50, max: -15, step: 5, def: -30 },
  len: { min: 0.5, max: 4, step: 0.1, def: 1.5 },
} as const;
export const SILENCE_KEYS = ['skipSilence', 'silenceWay', 'silenceSpeed', 'silenceDb', 'silenceMin'] as const;
const within = (v: unknown, r: { min: number; max: number; def: number }): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(r.min, Math.min(r.max, v)) : r.def);
export const silenceSet = (p: Pick<PlayerPrefs, (typeof SILENCE_KEYS)[number]>): SilenceSet => ({
  on: !!p.skipSilence, way: p.silenceWay === 'cut' ? 'cut' : 'fast', speed: within(p.silenceSpeed, SILENCE.speed), db: within(p.silenceDb, SILENCE.db), len: within(p.silenceMin, SILENCE.len),
});

/* ---------- a file read in pieces ---------- */
/** One piece's length, and how far ahead of the video the reading goes (s). */
export const PIECE_S = 120; export const AHEAD_S = 360;
/** What ffmpeg is told to report: shorter than any choice, so the two halves of a silence cut by a piece's end are
 *  both seen, and a kept map serves every «shortest silence». */
export const FOUND_S = 0.25;
/** Two stretches this close are one (a piece's end falls between two sound frames). */
const TOUCH_S = 0.12; const GAP_S = 0.5;

/** ffmpeg's silencedetect lines of a piece that starts at `from` and is `len` long, in the file's own time. The start
 *  line may be missing (the log's beginning cut off: the end line has the length) and so may the end (still quiet). */
export function parseSilences(log: string, from: number, len: number): Quiet[] {
  const out: Quiet[] = []; let open: number | null = null; const N = '(-?\\d+(?:\\.\\d+)?(?:e[-+]?\\d+)?)';
  const put = (a: number, b: number) => { const s = Math.max(0, a), e = Math.min(len, b); if (e > s) out.push({ start: from + s, end: from + e }); };
  for (const m of log.matchAll(new RegExp(`silence_(start|end): ${N}(?:\\s*\\|\\s*silence_duration: ${N})?`, 'g'))) {
    const v = Number(m[2]);
    if (m[1] === 'start') open = v;
    else { const a = open ?? (m[3] !== undefined ? v - Number(m[3]) : null); open = null; if (a !== null) put(a, v); }
  }
  if (open !== null) put(open, len);
  return out;
}
/** Sorted, and those that touch made one. */
export function join(list: readonly Quiet[], gap = TOUCH_S): Quiet[] {
  const out: Quiet[] = [];
  for (const q of [...list].sort((a, b) => a.start - b.start)) { const l = out[out.length - 1]; if (l && q.start - l.end <= gap) l.end = Math.max(l.end, q.end); else out.push({ start: q.start, end: q.end }); }
  return out;
}
/** Where what is known from `pos` on ends (`pos` itself when nothing is). */
export function knownTo(known: readonly Quiet[], pos: number): number { for (const k of known) if (pos >= k.start - GAP_S && pos < k.end) return k.end; return pos; }
/** The next piece to read: from the first unknown place at or after the video's, 120 s or up to what is known already,
 *  never past 6 minutes ahead (null: enough for now). */
export function nextPiece(known: readonly Quiet[], pos: number, duration: number): { from: number; len: number } | null {
  const at = Math.max(0, pos); const end0 = knownTo(known, at); const from = end0 > at ? end0 : Math.floor(at); if (!(duration > 0) || from >= duration - GAP_S) return null;
  let end = Math.min(from + PIECE_S, duration);
  for (const k of known) if (k.start > from && k.start < end) end = k.start;
  if (end - from < GAP_S) return nextPiece(join(known, GAP_S), pos, duration);
  return end > pos + AHEAD_S ? null : { from, len: end - from };
}

/* ---------- when to play faster, where to jump ---------- */
/** The sound already on its way out (mpv's buffer) still plays at the old speed: this long before the voice, the speed goes back. */
const BACK_S = 0.2; const HEAD_S = 0.25; const WORTH_S = 0.15;
/** A cut leaves this much before the voice (its first syllable kept). */
export const CUT_LEAD_S = 0.2; const CUT_HEAD_S = 0.1; const CUT_WORTH_S = 0.3;
/** The part of a silence played faster: a little after its start, back before the voice (null: too short to gain anything). */
export function fastPart(q: Quiet, speed: number): Quiet | null {
  const l = q.end - q.start; const start = q.start + Math.min(HEAD_S, l * 0.2); const end = q.end - Math.min(BACK_S * speed, l * 0.45);
  return end - start >= WORTH_S ? { start, end } : null;
}
export const cutPart = (q: Quiet): Quiet | null => { const start = q.start + CUT_HEAD_S, end = q.end - CUT_LEAD_S; return end - start >= CUT_WORTH_S ? { start, end } : null; };
/** The part now playing or the next one, of the silences at least `len` long. */
export function partAt(list: readonly Quiet[], at: number, s: Pick<SilenceSet, 'way' | 'speed' | 'len'>): Quiet | null {
  for (const q of list) { if (q.end <= at || q.end - q.start < s.len - 1e-6) continue; const p = s.way === 'cut' ? cutPart(q) : fastPart(q, s.speed); if (p && p.end > at) return p; }
  return null;
}

/** What plays now: the place, whether it really runs (not paused, seeking, waiting, over), a speed held by the viewer,
 *  the speed they chose, and the one the player is at. */
export interface Now { at: number; playing: boolean; held: boolean; base: number; rate: number }
/** `rate`: the speed to set now; `wait`: ms until something may change (none: at the next event). */
export interface Step { rate?: number; wait?: number }
/** After a seek the sound settles this long; the player's own word on a speed set comes back within ECHO_MS. */
export const SETTLE_MS = 150; const ECHO_MS = 400;
const same = (a: number, b: number) => Math.abs(a - b) < 0.011;

/** The speed raised over a silence and put back. It writes a speed only over the viewer's own chosen one, and puts back
 *  only what it raised: a speed held or chosen meanwhile is left as it is, for the rest of that silence. */
export class Boost {
  /** Seconds saved so far. */ saved = 0;
  private up: { to: number; base: number; since: number; counted: number; part: number } | null = null;
  private left = NaN; private calmTill = 0;
  constructor(private now: () => number) {}
  get on(): boolean { return !!this.up; }
  /** A seek: nothing raised until the sound has settled, and a silence given up before is taken up again. */
  seeked(): void { this.calmTill = this.now() + SETTLE_MS; this.left = NaN; if (this.up) this.up.part = NaN; }
  /** Seconds cut out at the viewer's speed. */
  cut(s: number, base: number): void { this.saved += Math.max(0, s) / (base || 1); }
  step(p: Now, part: Quiet | null, to: number): Step {
    const n = this.now(); const u = this.up;
    if (u) {
      this.saved += ((n - u.counted) / 1000) * (u.to / u.base - 1); u.counted = n;
      if (p.held) { this.up = null; return {}; }
      if (!same(p.base, u.base) || (!same(p.rate, u.to) && n - u.since > ECHO_MS)) { this.up = null; this.left = u.part; return {}; }
      // (mpv says a place up to half a second earlier the moment its speed goes up — the sound on its way counted at the
      // new one —: the silence begun ends at its end, not by that; after a seek its start counts again.)
      if (p.playing && part && u.to === to && (part.start === u.part || p.at >= part.start - 0.1) && p.at < part.end) return { wait: ((part.end - p.at) / to) * 1000 };
      this.up = null; return { rate: u.base };
    }
    if (!p.playing || !part || p.held || to <= p.base + 0.01) return {};
    if (n < this.calmTill) return { wait: this.calmTill - n };
    if (part.start === this.left) return { wait: ((part.end - p.at) / (p.rate || 1)) * 1000 };
    if (p.at < part.start) return { wait: ((part.start - p.at) / (p.rate || 1)) * 1000 };
    if (!same(p.rate, p.base) || p.at >= part.end) return {};
    this.up = { to, base: p.base, since: n, counted: n, part: part.start };
    return { rate: to, wait: ((part.end - p.at) / to) * 1000 };
  }
}

/* ---------- the level heard now (a stream, or no ffmpeg) ---------- */
/** mpv's metadata of the level filter, as text: the loudest sample since its last reset in dB (digital silence «-inf»);
 *  null: none said. */
export function levelOf(json: string | null | undefined): number | null {
  const m = /Peak_level"?\s*[:=]\s*"?(-?inf|-?\d+(?:\.\d+)?)/i.exec(json ?? ''); if (!m) return null;
  return /inf/i.test(m[1]) ? -200 : Number(m[1]);
}
/** No level this long into playing: this video gives none. */
export const DEAF_MS = 3000;
/** The readings one after another: how long it has been quiet, and whether any level came at all. */
export class Ear {
  private since: number | null = null; private last = 0; private heard = false; private ran = 0;
  /** A jump: the quiet before it is not this one. */ jumped(): void { this.since = null; }
  /** The filter put in afresh. */ again(): void { this.since = null; this.heard = false; this.ran = 0; }
  hear(level: number | null, at: number, db: number, ranMs: number): void {
    if (level === null) { if (!this.heard) this.ran += ranMs; return; }
    this.heard = true;
    // (An earlier place without a jump is mpv's own word just after its speed went up: what was quiet so long stays so.)
    if (level > db) this.since = null; else if (this.since === null) { this.since = at; this.last = at; } else this.last = Math.max(this.last, at);
  }
  get deaf(): boolean { return !this.heard && this.ran >= DEAF_MS; }
  /** The silence now, once it has lasted `len` (its end not known: until a sound comes). */
  part(len: number): Quiet | null { return this.since !== null && this.last - this.since >= len ? { start: this.since + len, end: Infinity } : null; }
}

/* ---------- the kept map ---------- */
export interface QuietMap { known: Quiet[]; quiet: Quiet[] }
const hash = (s: string): string => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
/** Named by the file, its sound track and the loudness; not by the shortest length: the map holds every silence any of them can ask for. */
export const mapKey = (path: string, db: number, track: number): string => `kt.silence.v2.${path.length}.${hash(path)}.${Math.abs(db)}.${track}`;
/** At most this many files' maps are kept. */
export const KEEP_MAPS = 24;
const cs = (v: number) => Math.round(v * 100);
const pack = (l: readonly Quiet[]): number[] => l.flatMap((q) => [cs(q.start), cs(q.end - q.start)]);
const unpack = (a: unknown): Quiet[] => { const out: Quiet[] = []; if (Array.isArray(a)) for (let i = 0; i + 1 < a.length; i += 2) if (Number.isFinite(a[i]) && Number.isFinite(a[i + 1])) out.push({ start: a[i] / 100, end: (a[i] + a[i + 1]) / 100 }); return out; };
export function loadMap(key: string, duration: number): QuietMap {
  try { const o = JSON.parse(localStorage.getItem(key) ?? 'null') as { d: number; k: unknown; q: unknown } | null; if (o && Math.abs(o.d - duration) < 1) return { known: unpack(o.k), quiet: unpack(o.q) }; } catch { /* none */ }
  return { known: [], quiet: [] };
}
/** Kept, the oldest files' let go (and the maps of the first way, read whole with other limits). */
export function saveMap(key: string, m: QuietMap, duration: number, at: number): void {
  // (Those too short for any choice are left out, unless they touch the end of what is known and may still grow.)
  const edge = (q: Quiet) => m.known.some((k) => Math.abs(q.start - k.start) < TOUCH_S || Math.abs(q.end - k.end) < TOUCH_S);
  try {
    const keys: [string, number][] = [];
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (!k?.startsWith('kt.silence.') || k === key) continue; if (!k.startsWith('kt.silence.v2.')) { localStorage.removeItem(k); continue; } let t = 0; try { t = (JSON.parse(localStorage.getItem(k)!) as { t: number }).t || 0; } catch { /* unreadable: first to go */ } keys.push([k, t]); }
    keys.sort((a, b) => b[1] - a[1]); for (const [k] of keys.slice(KEEP_MAPS - 1)) localStorage.removeItem(k);
    localStorage.setItem(key, JSON.stringify({ d: Math.round(duration * 100) / 100, t: at, k: pack(m.known), q: pack(m.quiet.filter((q) => q.end - q.start >= SILENCE.len.min || edge(q))) }));
  } catch { /* full: read again next time */ }
}
