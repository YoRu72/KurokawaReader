// What the app says outside its own window: the «Continue» tile (Android's home screen widget and the shortcuts of the
// app's icon — native/android/KtHome.java —, Windows' taskbar jump list — jumplist.rs). Its entries, their links and the
// links' reading. Pure (tests/newideas.cjs); gathered by home/push.ts, opened by home/go.ts.
export interface TileItem { /** «anime:1» · «tv:tt1» · «film:tt1». */ show: string; season?: number; episode?: number; title: string; sub: string; /** A picture's address (data: or https:). */ pic?: string; /** 0–100; none: not begun. */ pct?: number }
export interface TileToday { show: string; season?: number; episode?: number; title: string; /** When it is out (ms). */ at: number; time: string }
export type Go = { do: 'play'; show: string; season?: number; episode?: number } | { do: 'today' } | { do: 'downloads' };

const SCHEME = 'kurokawatools://go/';
const showOk = (s: string): boolean => /^(anime:\d{1,9}|(tv|film):[\w.:-]{1,80})$/.test(s);
export const playLink = (x: Pick<TileItem, 'show' | 'season' | 'episode'>): string => `${SCHEME}play/${encodeURIComponent(x.show)}/${x.season ?? '_'}/${x.episode ?? '_'}`;
export const TODAY_LINK = `${SCHEME}today`; export const DL_LINK = `${SCHEME}downloads`;
/** A tile's link read back; null for anything else (a link can come from any app). */
export function parseGo(url: string): Go | null {
  const u = url.trim(); if (u.slice(0, SCHEME.length).toLowerCase() !== SCHEME) return null;
  const p = u.slice(SCHEME.length).split(/[?#]/)[0].split('/').filter(Boolean); if (p[0] === 'today' || p[0] === 'downloads') return p[0] === 'today' ? { do: 'today' } : { do: 'downloads' };
  if (p[0] !== 'play' || !p[1]) return null; let show: string; try { show = decodeURIComponent(p[1]); } catch { return null; } if (!showOk(show)) return null;
  const n = (s?: string): number | undefined => (s && /^\d{1,5}$/.test(s) ? Number(s) : undefined); return { do: 'play', show, season: n(p[2]), episode: n(p[3]) };
}
/** The page a show is on. */
export const showPath = (g: { show: string; season?: number }): string => { const i = g.show.indexOf(':'); const kind = g.show.slice(0, i); const id = encodeURIComponent(g.show.slice(i + 1)); return kind === 'anime' ? `/anime/${id}` : kind === 'film' ? `/tv/movie/${id}` : `/tv/series/${id}${g.season !== undefined ? `?s=${g.season}` : ''}`; };

/** Half watched first (the newest first), then the next episodes; a show once, `max` in all. */
export function tileItems(part: TileItem[], next: TileItem[], max = 6): TileItem[] {
  const had = new Set<string>(); const out: TileItem[] = [];
  for (const x of [...part, ...next]) { if (had.has(x.show) || !x.title || !showOk(x.show)) continue; had.add(x.show); out.push(x); if (out.length >= max) break; }
  return out;
}
/** What comes out today, by the clock. */
export function todayOnly(xs: TileToday[], now = Date.now(), max = 3): TileToday[] {
  const d = new Date(now); const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return xs.filter((x) => x.at >= from && x.at < to && !!x.title && showOk(x.show)).sort((a, b) => a.at - b.at).slice(0, max);
}
