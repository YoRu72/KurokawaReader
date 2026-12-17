// The year in review across everything the profile watched: films and series (the TV library's seen marks) and anime
// (the AniList diary, when signed in) — plays, titles, an estimate of the hours, the days, the longest binge, the top
// titles, and a viewer type from the mix. Pure: the caller gathers the events (views/wrapped.ts).
export type WatchType = 'movie' | 'series' | 'anime';
export interface WatchEvent { id: string; title: string; type: WatchType; at: number; minutes?: number }
export interface TopTitle { id: string; title: string; type: WatchType; count: number }
export type Archetype = 'anime' | 'binger' | 'cinephile' | 'serialist' | 'explorer' | 'balanced';
export interface Wrapped {
  year: number; plays: number; titles: number; hours: number; days: number;
  split: { movies: number; series: number; anime: number };
  months: number[]; top: TopTitle[]; first: WatchEvent | null; last: WatchEvent | null;
  binge: { date: string; count: number }; streak: number; archetype: Archetype;
}
const MOVIE_MIN = 115; const EPISODE_MIN = 42;
export const dayKey = (ms: number): string => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** The viewer type: over half anime; a day of eight or more; mostly films; mostly series; many titles; else a mix. */
export function archetypeOf(split: Wrapped['split'], binge: number, titles: number): Archetype {
  const total = split.movies + split.series + split.anime || 1;
  if (split.anime / total >= 0.5) return 'anime';
  if (binge >= 8) return 'binger';
  if (split.movies / total >= 0.6) return 'cinephile';
  if (split.series / total >= 0.6) return 'serialist';
  if (titles >= 60) return 'explorer';
  return 'balanced';
}
/** The years that have any play, the newest first. */
export const yearsOf = (events: WatchEvent[]): number[] => [...new Set(events.map((e) => new Date(e.at).getFullYear()))].sort((a, b) => b - a);

export function aggregate(events: WatchEvent[], year: number): Wrapped {
  const list = events.filter((e) => Number.isFinite(e.at) && e.at > 0 && new Date(e.at).getFullYear() === year).sort((a, b) => a.at - b.at);
  const byId = new Map<string, TopTitle>(); const byDay = new Map<string, number>(); const split = { movies: 0, series: 0, anime: 0 }; const months = Array(12).fill(0) as number[];
  let minutes = 0;
  for (const e of list) {
    const t = byId.get(e.id); if (t) t.count++; else byId.set(e.id, { id: e.id, title: e.title, type: e.type, count: 1 });
    const k = dayKey(e.at); byDay.set(k, (byDay.get(k) ?? 0) + 1); months[new Date(e.at).getMonth()]++;
    if (e.type === 'movie') split.movies++; else if (e.type === 'anime') split.anime++; else split.series++;
    minutes += e.minutes ?? (e.type === 'movie' ? MOVIE_MIN : EPISODE_MIN);
  }
  let binge = { date: '', count: 0 }; for (const [date, count] of byDay) if (count > binge.count || (count === binge.count && date < binge.date)) binge = { date, count };
  let streak = 0, run = 0, prev = 0; for (const k of [...byDay.keys()].sort()) { const t = Date.parse(`${k}T12:00:00`); run = prev && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1; prev = t; streak = Math.max(streak, run); }
  return {
    year, plays: list.length, titles: byId.size, hours: Math.round(minutes / 60), days: byDay.size, split, months,
    top: [...byId.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)).slice(0, 10),
    first: list[0] ?? null, last: list[list.length - 1] ?? null, binge, streak, archetype: archetypeOf(split, binge.count, byId.size),
  };
}

/** The TV library's seen marks as plays: «tt…» a film, «tt…:s:e» an episode of that series (named from `names`). */
export function tvEvents(seen: Record<string, number>, names: Map<string, string>): WatchEvent[] {
  const out: WatchEvent[] = [];
  for (const [k, at] of Object.entries(seen)) {
    const [id, s] = k.split(':'); if (!/^tt\d+$/.test(id) || typeof at !== 'number' || at <= 1) continue;
    out.push({ id, title: names.get(id) ?? id, type: s === undefined ? 'movie' : 'series', at });
  }
  return out;
}
