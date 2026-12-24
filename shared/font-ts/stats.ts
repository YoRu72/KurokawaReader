// What each source has done, kept on the device: how often it was asked and had the font, how long it took, its last
// answer and the settings' last test. A source that failed three times running rests (15 minutes, doubling each time
// to a day; a success or the user's test ends it). A source that had no font of a name is not asked that name again for
// 12 hours (unless the user searches again). Read by the plan (index.ts: the order) and the settings (ui.ts).
import type { Clock, Keep } from './queue';

export const NEG_MS = 12 * 3600_000;
export const REST_MS = 15 * 60_000;
export const REST_MAX = 24 * 3600_000;
export const FAILS_TO_REST = 3;
const KEY = 'kt.fontNet.src';
const NEG_CAP = 4000;

/** One answer as kept: its result, when, how long it took. */
export interface Seen { r: string; at: number; ms: number }
export interface SrcStat { asks: number; hits: number; ms: number; fails: number; rest: number; last?: Seen; test?: Seen }
interface Kept { s: Record<string, SrcStat>; neg: Record<string, number> }

export interface Stats {
  get(id: string): SrcStat;
  all(): Record<string, SrcStat>;
  /** One real ask's result for a family (`key`: its normalised name). */
  record(id: string, result: string, ms: number, key?: string): void;
  /** The settings' test of a source. */
  tested(id: string, result: string, ms: number): void;
  resting(id: string): boolean;
  /** The source said it has no font of this name, within the last 12 hours. */
  lacks(id: string, key: string): boolean;
  /** A source's standing for the order: its hit rate (with its place in the user's order as the prior), slower ones
   *  lower. With nothing known, the prior alone (so the user's order stands). */
  score(id: string, prior: number): number;
}

const FAIL = new Set(['failed', 'refused']);
const CLEAN = new Set(['saved', 'notFound', 'wrongFont', 'tooBig', 'unsupported', 'ok', 'found']);

export function makeStats(clock: Clock, keep: Keep): Stats {
  let k: Kept | null = null; let pending = false;
  const load = (): Kept => { if (k) return k; try { const x = JSON.parse(keep.get(KEY) ?? 'null') as Kept | null; k = { s: x?.s ?? {}, neg: x?.neg ?? {} }; } catch { k = { s: {}, neg: {} }; } return k; };
  // (Written once per turn of the event loop: many answers in a row are one write.)
  const save = (): void => {
    if (pending) return; pending = true;
    queueMicrotask(() => {
      pending = false; const x = load(); const now = clock.now();
      for (const [n, at] of Object.entries(x.neg)) if (now - at >= NEG_MS) delete x.neg[n];
      const ns = Object.entries(x.neg); if (ns.length > NEG_CAP) x.neg = Object.fromEntries(ns.sort((a, b) => b[1] - a[1]).slice(0, NEG_CAP));
      keep.set(KEY, JSON.stringify(x));
    });
  };
  const get = (id: string): SrcStat => { const x = load(); return (x.s[id] ??= { asks: 0, hits: 0, ms: 0, fails: 0, rest: 0 }); };
  const health = (s: SrcStat, result: string): void => {
    const now = clock.now();
    if (FAIL.has(result)) { s.fails++; if (s.fails >= FAILS_TO_REST) s.rest = now + Math.min(REST_MS * 2 ** (s.fails - FAILS_TO_REST), REST_MAX); }
    else if (CLEAN.has(result)) { s.fails = 0; s.rest = 0; }
  };
  return {
    get: (id) => ({ ...get(id) }),
    all: () => { const x = load(); return Object.fromEntries(Object.entries(x.s).map(([i, s]) => [i, { ...s }])); },
    record: (id, result, ms, key) => {
      const s = get(id); const now = clock.now();
      if (result !== 'offline' && result !== 'paused') { s.asks++; if (result === 'saved') s.hits++; s.ms = s.ms ? Math.round(s.ms * 0.7 + ms * 0.3) : Math.round(ms); }
      health(s, result); s.last = { r: result, at: now, ms: Math.round(ms) };
      if (key && result === 'notFound') load().neg[`${id}|${key}`] = now;
      save();
    },
    tested: (id, result, ms) => { const s = get(id); health(s, result); s.test = { r: result, at: clock.now(), ms: Math.round(ms) }; save(); },
    resting: (id) => { const s = load().s[id]; return !!s && s.rest > clock.now(); },
    lacks: (id, key) => { const at = load().neg[`${id}|${key}`]; return at !== undefined && clock.now() - at < NEG_MS; },
    score: (id, prior) => { const s = load().s[id]; if (!s) return prior; const K = 2; const est = (s.hits + prior * K) / (s.asks + K); return est / (1 + (s.ms || 0) / 8000); },
  };
}
