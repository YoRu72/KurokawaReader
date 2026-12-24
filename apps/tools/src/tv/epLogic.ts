// The episode lists' own rules, kept apart from the pages so they can be checked on their own (tests/epdetail.cjs):
// the search by number or title, the hidden episodes of a show, the spoiler mask, and how much of an episode was
// watched and when. No page code, no storage here — the callers pass what they read.

/** Digits as typed in any script (Arabic-Indic, Persian, full-width) read as plain ones. */
export function plainDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10));
}
/** Whether an episode answers a search: its number holds the digits typed, or its title the words (case and accents
 *  ignored). An empty search matches everything. */
export function matchEp(query: string, n: number, title: string): boolean {
  const q = fold(plainDigits(query.trim())); if (!q) return true;
  return String(n).includes(q) || fold(title).includes(q);
}
const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** A show's hidden episodes, as «season:episode», from the kept list of «show|season|episode». */
export function hiddenKeys(list: readonly string[], show: string): Set<string> {
  const out = new Set<string>(); const pre = `${show}|`;
  for (const k of list) { if (!k.startsWith(pre)) continue; const p = k.slice(pre.length).split('|'); if (p.length === 2) out.add(`${p[0]}:${p[1]}`); }
  return out;
}
/** The kept list with one episode hidden or shown again (the same list back when nothing changes). */
export function withHidden(list: readonly string[], show: string, season: number, ep: number, on: boolean): string[] {
  const k = `${show}|${season}|${ep}`; const has = list.includes(k);
  if (has === on) return [...list];
  return on ? [...list, k] : list.filter((x) => x !== k);
}

export interface SpoilerPrefs { on: boolean; thumb: boolean; title: boolean; desc: boolean; skipNext: boolean }
export interface SpoilerMask { thumb: boolean; title: boolean; desc: boolean }
const CLEAR: SpoilerMask = { thumb: false, title: false, desc: false };
/** What of an episode is masked: nothing when spoilers are not hidden, when it is watched, or when it is the next one
 *  up and that is left clear; else the parts chosen. */
export function spoilerMaskFor(s: SpoilerPrefs, o: { watched: boolean; nextUp: boolean }): SpoilerMask {
  if (!s.on || o.watched || (s.skipNext && o.nextUp)) return CLEAR;
  return { thumb: s.thumb, title: s.title, desc: s.desc };
}
export const masked = (m: SpoilerMask): boolean => m.thumb || m.title || m.desc;

/** The player's memory of a video, as much as is read here (player/prefs VideoMemory). */
export interface Mem { pos: number; duration: number; watched?: boolean; at: number; anilistId?: number; imdbId?: string; season?: number; episode?: number }
export interface EpProgress { ratio: number; watched: boolean; at: number }
/** Each episode's progress from the player's memories that belong to it (`keyOf` gives an episode's key, or null for
 *  another show's): the latest memory of each wins. */
export function progressMap(mems: Iterable<Mem>, keyOf: (m: Mem) => string | null): Map<string, EpProgress> {
  const out = new Map<string, EpProgress>();
  for (const m of mems) {
    const k = keyOf(m); if (k === null) continue;
    const was = out.get(k); if (was && was.at >= m.at) continue;
    const ratio = m.duration > 0 ? Math.max(0, Math.min(1, m.pos / m.duration)) : 0;
    out.set(k, { ratio, watched: !!m.watched || ratio >= WATCHED_AT, at: m.at });
  }
  return out;
}
/** The episode stopped in the middle, when it is the last thing watched of its show and not marked as seen: what «Continue»
 *  goes on with, before the one after the last seen. */
export function stoppedAt(prog: Map<string, EpProgress>, seen: (key: string) => boolean): string | null {
  let last: [string, EpProgress] | null = null; for (const e of prog) if (!last || e[1].at > last[1].at) last = e;
  return last && !last[1].watched && last[1].ratio > 0.01 && !seen(last[0]) ? last[0] : null;
}
/** Past this share an episode counts as watched (as the player's own «watched» mark does near the credits). */
export const WATCHED_AT = 0.9;
/** How long ago, in the largest whole unit: minutes (at least one), hours, days. */
export function agoUnit(ms: number): { unit: 'min' | 'h' | 'd'; n: number } {
  const m = Math.max(1, Math.floor(ms / 60000));
  return m < 60 ? { unit: 'min', n: m } : m < 1440 ? { unit: 'h', n: Math.floor(m / 60) } : { unit: 'd', n: Math.floor(m / 1440) };
}
/** The episode of a list to open at: the one after the last watched, when there is one after it (never the very
 *  first — a list starts there anyway). */
export function scrollTarget(nextUp: number | null | undefined, first: number): number | null {
  return nextUp && nextUp > first ? nextUp : null;
}
