// The library's history and its date groups, per profile: what the player remembers (where a video stopped, watched
// or not) and the watched marks (this device's, and those a tracking service brought: tv/library.ts bringSeen) merged
// into one entry a title, newest first; the date groups (Today, This week, This month, then each year) the watchlist
// shares; the type counts; and the featured picks of the library's hero (the same few titles while the app is open).
// Plain data only: no page here (src/views/libraryHistory.ts draws it).
import { pk } from './profiles';

export type HistType = 'movie' | 'series';
/** What the player remembers of a video (player/prefs.ts VideoMemory: the fields read here). */
export interface MemLike { key: string; pos: number; duration: number; watched?: boolean; at: number; anilistId?: number; imdbId?: string; season?: number; episode?: number; show?: string; cover?: string }
export interface HistEntry {
  /** «tv:tt…» or «anime:123»: one entry a title. */ key: string;
  kind: 'tv' | 'anime'; id: string; type: HistType; name: string; poster?: string; cover?: string;
  season?: number; episode?: number;
  /** 0..1 of the last video played; 0 for a title known only by its watched marks. */ progress: number;
  watched: boolean; durationS: number; posS: number;
  /** When it was last watched (ms); null: no date. */ date: number | null;
  /** The player's memories of this title (removed with it from the history). */ mems: string[];
}
/** A title's name, poster and year, from the watchlist or a collection (watched marks carry none). */
export type NameOf = (kind: 'tv' | 'anime', id: string) => { name: string; poster?: string } | undefined;

/** Memory and marks merged: the newest memory of a title decides its episode and progress (watched at `watchedPct`
 *  or marked so); marks with no memory add their title (its newest mark, the episode in it). */
export function mergeHistory(mem: MemLike[], seen: Record<string, number>, o: { watchedPct?: number; nameOf?: NameOf } = {}): HistEntry[] {
  const pct = (o.watchedPct ?? 90) / 100; const out = new Map<string, HistEntry>();
  for (const m of [...mem].sort((a, b) => b.at - a.at)) {
    const kind = m.imdbId ? 'tv' : m.anilistId ? 'anime' : null; if (!kind) continue;
    const id = kind === 'tv' ? m.imdbId! : String(m.anilistId); const key = `${kind}:${id}`;
    const had = out.get(key); if (had) { had.mems.push(m.key); continue; }
    const progress = m.duration > 0 ? Math.min(1, m.pos / m.duration) : 0;
    const known = o.nameOf?.(kind, id);
    out.set(key, { key, kind, id, type: kind === 'anime' || m.season !== undefined || m.episode !== undefined ? 'series' : 'movie', name: m.show || known?.name || id, poster: known?.poster, cover: m.cover,
      season: m.season, episode: m.episode, progress, watched: !!m.watched || (m.duration > 0 && progress >= pct) || !!seen[m.episode !== undefined ? `${id}:${m.season ?? 1}:${m.episode}` : id],
      durationS: m.duration, posS: m.pos, date: m.at || null, mems: [m.key] });
  }
  const marks = new Map<string, { at: number; season?: number; episode?: number }>();
  for (const [k, at] of Object.entries(seen)) {
    const [id, s, e] = k.split(':'); if (!id) continue; const was = marks.get(id);
    if (!was || at > was.at) marks.set(id, { at, ...(e !== undefined ? { season: Number(s), episode: Number(e) } : {}) });
  }
  for (const [id, w] of marks) {
    const key = `tv:${id}`; if (out.has(key)) continue; const known = o.nameOf?.('tv', id);
    out.set(key, { key, kind: 'tv', id, type: w.episode !== undefined ? 'series' : 'movie', name: known?.name ?? '', poster: known?.poster, season: w.season, episode: w.episode, progress: 0, watched: true, durationS: 0, posS: 0, date: w.at || null, mems: [] });
  }
  return [...out.values()].sort((a, b) => (b.date ?? -Infinity) - (a.date ?? -Infinity));
}

export type Bucket = 'today' | 'week' | 'month' | 'year' | 'none';
/** A date's group: today (under a day), this week (under 7), this month (under 30), else its year; no date last. */
export function bucketFor(ms: number | null | undefined, now = Date.now()): { rank: number; b: Bucket; year?: number } {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return { rank: 1e6, b: 'none' };
  const days = (now - ms) / 864e5;
  if (days < 1) return { rank: 0, b: 'today' };
  if (days < 7) return { rank: 1, b: 'week' };
  if (days < 30) return { rank: 2, b: 'month' };
  const year = new Date(ms).getFullYear(); return { rank: 10 + (new Date(now).getFullYear() - year), b: 'year', year };
}
export interface DateGroup<T> { b: Bucket; year?: number; items: T[] }
/** Newest first, cut into date groups (the groups in order, each keeping the order of its items). */
export function groupByDate<T>(items: T[], dateOf: (x: T) => number | null | undefined, now = Date.now()): DateGroup<T>[] {
  const sorted = [...items].sort((a, b) => (dateOf(b) ?? -Infinity) - (dateOf(a) ?? -Infinity));
  const groups = new Map<string, DateGroup<T> & { rank: number }>();
  for (const x of sorted) {
    const g = bucketFor(dateOf(x), now); const k = g.b === 'year' ? String(g.year) : g.b;
    let at = groups.get(k); if (!at) { at = { rank: g.rank, b: g.b, ...(g.year ? { year: g.year } : {}), items: [] }; groups.set(k, at); }
    at.items.push(x);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank).map(({ b, year, items: it }) => ({ b, ...(year ? { year } : {}), items: it }));
}
/** How many of each type (the type chips' counts). */
export const countByType = <T extends { type: HistType }>(items: T[]): { all: number; movie: number; series: number } => ({ all: items.length, movie: items.filter((x) => x.type === 'movie').length, series: items.filter((x) => x.type === 'series').length });
/** Kept to a type and to words in the name. */
export function filterHist<T extends { type: HistType; name: string }>(items: T[], type: 'all' | HistType, q = ''): T[] {
  const w = q.trim().toLocaleLowerCase(); return items.filter((x) => (type === 'all' || x.type === type) && (!w || x.name.toLocaleLowerCase().includes(w)));
}

/* ---------- the library's own choices, per profile */
export interface HistPrefs {
  /** The library pane open. */ pane: 'watchlist' | 'history';
  /** History: posters (one a title) or episodes (wide, the episode and its picture). */ view: 'posters' | 'episodes';
  /** History kept to a type. */ type: 'all' | HistType;
  /** One list instead of the date groups: the history's, the watchlist's. */ flat: boolean; flatLib: boolean;
  /** The featured titles over the library. */ hero: boolean;
  /** Titles taken off the history, with when (back once played or marked again). */ hidden: Record<string, number>;
}
export const HIST_DEFAULT: HistPrefs = { pane: 'watchlist', view: 'posters', type: 'all', flat: false, flatLib: false, hero: true, hidden: {} };
const key = (): string => pk('kt.lib.hist');
export function histPrefs(): HistPrefs {
  try {
    const j = JSON.parse(localStorage.getItem(key()) ?? 'null') as Partial<HistPrefs> | null; if (!j) return { ...HIST_DEFAULT, hidden: {} };
    const hidden: Record<string, number> = {}; for (const [k, v] of Object.entries(j.hidden ?? {}).slice(-500)) if (typeof v === 'number' && k.length < 80) hidden[k] = v;
    return { pane: j.pane === 'history' ? 'history' : 'watchlist', view: j.view === 'episodes' ? 'episodes' : 'posters', type: j.type === 'movie' || j.type === 'series' ? j.type : 'all', flat: j.flat === true, flatLib: j.flatLib === true, hero: j.hero !== false, hidden };
  } catch { return { ...HIST_DEFAULT, hidden: {} }; }
}
export function setHistPrefs(p: Partial<HistPrefs>): HistPrefs { const n = { ...histPrefs(), ...p }; try { localStorage.setItem(key(), JSON.stringify(n)); } catch { /* full */ } return n; }
/** Taken off until watched again: hidden while its newest date is no later than when it was taken off. */
export const isHidden = (e: Pick<HistEntry, 'key' | 'date'>, hidden = histPrefs().hidden): boolean => { const at = hidden[e.key]; return !!at && (e.date ?? 0) <= at; };

/* ---------- the hero's picks */
export const FEATURED_COUNT = 4;
const chosen = new Map<string, string[]>();
/** A few titles at random for the hero, the same ones while the app is open (one set a pane): those gone are dropped
 *  and others drawn in their place; titles with a wide picture first. */
export function pickFeatured<T extends { id: string; wide?: boolean }>(items: T[], pane: string, count = FEATURED_COUNT, rnd: () => number = Math.random): T[] {
  const byId = new Map<string, T>(); for (const x of items) if (x.id && !byId.has(x.id)) byId.set(x.id, x);
  if (!byId.size) { chosen.delete(pane); return []; }
  const kept = (chosen.get(pane) ?? []).filter((id) => byId.has(id));
  if (kept.length < count) {
    const taken = new Set(kept); const rest = [...byId.values()].filter((x) => !taken.has(x.id));
    const shuffle = (a: T[]) => { const o = a.slice(); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
    for (const x of [...shuffle(rest.filter((r) => r.wide)), ...shuffle(rest.filter((r) => !r.wide))]) { if (kept.length >= count) break; kept.push(x.id); }
  }
  const ids = kept.slice(0, count); chosen.set(pane, ids); return ids.map((id) => byId.get(id)!).filter(Boolean);
}
/** (Tests) the picks forgotten. */
export const resetFeatured = (): void => chosen.clear();
