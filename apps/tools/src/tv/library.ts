// What the user follows and has seen (kept on the device, as a tracking service would keep it): the watchlist, the episodes and
// films watched, «continue watching» (the next aired episode of a series you are in), and the series followed so
// their new episodes download by themselves as they come out (checked when the app opens and every hour).
import type { TvKind, TvMeta, TvEpisode } from './cinemeta';
import { getSettings, updateSettings } from '../settings';
import { pk, activeId } from '../library/profiles';
import type { AutoStatus } from '../downloads/autoState';

export interface Saved { id: string; type: TvKind; name: string; poster?: string; year?: string; /** Its rating when the catalogue gave one (the library sorts by it). */ rating?: string; added: number }
/** A followed series: the next episode looked for (season, episode), the highest quality, on or off, the last check;
 *  the stop rule and status (src/downloads/autoState.ts); torrents allowed when nothing is cached (on unless set off). */
export interface Follow extends AutoStatus { id: string; name: string; poster?: string; season: number; episode: number; quality: string; enabled: boolean; at?: number; allowP2p?: boolean }
const WL = (): string => pk('kt.tv.watchlist'); const SEEN = (): string => pk('kt.tv.seen'); const UNSEEN = (): string => pk('kt.tv.unseen');
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

export const watchlist = (): Saved[] => read<Saved[]>(WL(), []);
export const inWatchlist = (id: string): boolean => watchlist().some((x) => x.id === id);
/** In or out of the library. `told`: the signed-in services learn of it shortly (not when it came from one). */
export function toggleWatchlist(m: TvMeta, told = true): boolean { const l = watchlist(); const on = !l.some((x) => x.id === m.id); write(WL(), on ? [{ id: m.id, type: m.type, name: m.name, poster: m.poster, year: m.year ?? m.releaseInfo, ...(m.imdbRating ? { rating: m.imdbRating } : {}), added: Date.now() }, ...l] : l.filter((x) => x.id !== m.id)); if (told) toTrackers(); return on; }

/** Seen: «tt…» (a film) or «tt…:s:e» (an episode), with when. */
type Seen = Record<string, number>;
export const seen = (): Seen => read<Seen>(SEEN(), {});
/** The seen marks put back whole (Undo). */
export function putSeen(s: Seen): void { const was = seen(); write(SEEN(), s); unmark(Object.keys(was).filter((k) => !(k in s)), Object.keys(s).filter((k) => !(k in was))); toServices(); }
/** Signed into Stremio (sync/stremio.ts): a mark changed here is written there a few seconds later. */
function toServices(): void { toTrackers(); try { if (localStorage.getItem(`kt.sync.stremio.${activeId()}.token`)) void import('../sync/stremio').then((m) => m.pushSoon()).catch(() => undefined); } catch { /* none */ } }
/** Signed in to Trakt or Simkl: a mark or a title changed here is sent a few seconds later (sync/auto.ts). */
function toTrackers(): void { try { if (['trakt', 'simkl'].some((s) => localStorage.getItem(`kt.sync.${s}.${activeId()}.token`))) void import('../sync/auto').then((m) => m.syncSoon()).catch(() => undefined); } catch { /* none */ } }
export const isSeen = (key: string): boolean => !!seen()[key];
export function setSeen(key: string, on: boolean): void { const s = seen(); const had = key in s; if (on) s[key] = Date.now(); else delete s[key]; write(SEEN(), s); if (on) unmark([], [key]); else if (had) unmark([key], []); toServices(); }
/** When marks were taken away here (the tombstones a sync with a tracking service reads: sync/run.ts); kept 180 days. */
export const unmarked = (): Seen => read<Seen>(UNSEEN(), {});
function unmark(off: string[], on: string[]): void {
  if (!off.length && !on.length) return; const u = unmarked(); const now = Date.now();
  for (const k of off) u[k] = now; for (const k of on) delete u[k];
  for (const [k, at] of Object.entries(u)) if (now - at > 180 * 864e5) delete u[k];
  write(UNSEEN(), u);
}
/** Marks brought from a tracking service (their own times; a mark already here is left as it is). */
export function bringSeen(items: { key: string; at: number }[]): number {
  if (!items.length) return 0; const s = seen(); let n = 0;
  for (const w of items) if (!(w.key in s)) { s[w.key] = w.at; n++; }
  write(SEEN(), s); return n;
}
export function markWatched(id: string, season?: number, episode?: number): void { setSeen(season !== undefined && episode !== undefined ? `${id}:${season}:${episode}` : id, true); }
/** The last episode seen of a series (by order, not by date). */
export function lastSeen(m: TvMeta): { season: number; episode: number } | null {
  const s = seen(); let best: { season: number; episode: number } | null = null;
  for (const v of m.videos ?? []) if (s[`${m.id}:${v.season}:${v.episode}`] && v.season > 0 && (!best || v.season > best.season || (v.season === best.season && v.episode > best.episode))) best = { season: v.season, episode: v.episode };
  return best;
}
/** The next aired episode after the last one seen (or the first of the show). */
export function nextUp(m: TvMeta, now = Date.now()): TvEpisode | null {
  const vs = (m.videos ?? []).filter((v) => v.season > 0); const last = lastSeen(m);
  const i = last ? vs.findIndex((v) => v.season === last.season && v.episode === last.episode) + 1 : 0;
  const v = vs[i]; return v && (!v.released || Date.parse(v.released) <= now) ? v : null;
}
/** Series being watched: in the watchlist or with episodes seen, most recently touched first. */
export function watchingIds(): string[] {
  const s = seen(); const by = new Map<string, number>();
  for (const [k, at] of Object.entries(s)) { const id = k.split(':')[0]; if (k.includes(':')) by.set(id, Math.max(by.get(id) ?? 0, at)); }
  return [...by].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/* ---------- followed series (new episodes fetched as they air) ---------- */
export const follows = (): Follow[] => (getSettings().tvFollows ?? []) as Follow[];
export const followOf = (id: string): Follow | undefined => follows().find((f) => f.id === id);
export function saveFollow(f: Follow): void { updateSettings({ tvFollows: [...follows().filter((x) => x.id !== f.id), f] }); }
export function dropFollow(id: string): void { updateSettings({ tvFollows: follows().filter((x) => x.id !== id) }); }
