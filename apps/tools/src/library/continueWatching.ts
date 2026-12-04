// «Continue watching», per profile: on or off; a title taken off it stays off until it is played again; what shows —
// a part watched between the lowest share (2 % by default) and the watched mark (the player's «Count as watched at»,
// 90 % by the next-episode rules) —, the next episode of a show whose last episode was finished («Next episode up»),
// newest first by when it was last watched, one card a show.
import { pk } from './profiles';

export interface CwPrefs { on: boolean; minPct: number; nextUp: boolean; removed: Record<string, number> }
export const CW_DEFAULT: CwPrefs = { on: true, minPct: 2, nextUp: true, removed: {} };
export const CW_MIN_CHOICES = [1, 2, 5, 10] as const;
const key = (): string => pk('kt.cw');
export function cwPrefs(): CwPrefs {
  try {
    const j = JSON.parse(localStorage.getItem(key()) ?? 'null') as Partial<CwPrefs> | null; if (!j) return { ...CW_DEFAULT, removed: {} };
    const removed: Record<string, number> = {}; for (const [k, v] of Object.entries(j.removed ?? {})) if (typeof v === 'number' && k.length < 80) removed[k] = v;
    return { on: j.on !== false, minPct: CW_MIN_CHOICES.includes(j.minPct as 2) ? j.minPct! : CW_DEFAULT.minPct, nextUp: j.nextUp !== false, removed };
  } catch { return { ...CW_DEFAULT, removed: {} }; }
}
export function setCw(p: Partial<CwPrefs>): CwPrefs { const n = { ...cwPrefs(), ...p }; try { localStorage.setItem(key(), JSON.stringify(n)); } catch { /* full */ } return n; }

/** What the player remembers of a video (player/prefs.ts VideoMemory, the fields used here). */
export interface Seen { key: string; pos: number; duration: number; watched?: boolean; at: number; anilistId?: number; imdbId?: string; season?: number; episode?: number; show?: string; cover?: string }
/** A show's key in the list: «tv:tt…» or «anime:123». */
export const showKey = (m: Pick<Seen, 'anilistId' | 'imdbId'>): string | null => (m.imdbId ? `tv:${m.imdbId}` : m.anilistId ? `anime:${m.anilistId}` : null);
export interface CwEntry { show: string; kind: 'part' | 'next'; m: Seen; pct: number }
/** The cards: one a show, its newest memory deciding — part watched (in the range) or finished (next episode up). */
export function cwEntries(history: Seen[], o: { watchedPct: number; prefs?: CwPrefs; limit?: number }): CwEntry[] {
  const p = o.prefs ?? cwPrefs(); if (!p.on) return [];
  const out: CwEntry[] = []; const had = new Set<string>();
  for (const m of [...history].sort((a, b) => b.at - a.at)) {
    const show = showKey(m); if (!show || had.has(show)) continue; had.add(show);
    if (p.removed[show] && p.removed[show] >= m.at) continue;
    if (!(m.duration > 0)) continue;
    const pct = (m.pos / m.duration) * 100; const done = !!m.watched || pct >= o.watchedPct;
    if (done) { if (p.nextUp && m.episode !== undefined) out.push({ show, kind: 'next', m, pct: 100 }); }
    else if (pct >= p.minPct) out.push({ show, kind: 'part', m, pct });
    if (out.length >= (o.limit ?? 20)) break;
  }
  return out;
}
/** Taken off «Continue watching» until played again; the prefs before (for Undo). */
export function removeFromCw(show: string, now = Date.now()): CwPrefs { const was = cwPrefs(); setCw({ removed: { ...was.removed, [show]: now } }); return was; }
export const isRemoved = (show: string, at = 0): boolean => { const r = cwPrefs().removed[show]; return !!r && r >= at; };
