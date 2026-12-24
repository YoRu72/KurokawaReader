// The anime dubbed in English now: a public timetable of the coming English episodes (each show by its AniList number),
// fetched once in twelve hours while anime cards are drawn and kept; a card then carries a small mark, the show's page
// how far the dub has come. The timetable lists only what is being dubbed at the moment: a show not in it is said
// nothing of. Off by a switch in Settings → Anime.
import { request } from '../http';
import { getSettings } from '../settings';

const FEED = 'https://raw.githubusercontent.com/RockinChaos/AniSchedule/master/raw/dub-schedule.json';
const KEY = 'kt.cache.animeDubs', FRESH = 12 * 3600e3, OLD = 14 * 86400e3;
/** The next episode in English and when (ms); the whole count when known. */
export interface Dub { ep: number; at: number; total?: number }
type Kept = { at: number; ids: Record<string, Dub> };

export function parseDubs(raw: unknown): Record<string, Dub> {
  const out: Record<string, Dub> = {}; if (!Array.isArray(raw)) return out;
  for (const x of raw as { episodeDate?: string; episodeNumber?: number; episodes?: number | null; media?: { media?: { id?: number } } }[]) {
    const id = x?.media?.media?.id, at = Date.parse(x?.episodeDate ?? ''), ep = Number(x?.episodeNumber); if (!id || !(ep > 0) || !(at > 0)) continue;
    // (A show there twice — two episodes in a week —: the nearest.)
    const had = out[id]; if (!had || ep < had.ep) out[id] = { ep, at, ...(x.episodes ? { total: x.episodes } : {}) };
  }
  return out;
}
/** How many episodes are out in English: up to the one listed once its day has come. */
export const dubbedSoFar = (d: Dub, now = Date.now()): number => (d.at <= now ? d.ep : d.ep - 1);

let kept: Kept | null | undefined; let asking: Promise<void> | null = null; let triedAt = 0;
const read = (): Kept | null => { if (kept === undefined) { try { kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null; } catch { kept = null; } } return kept ?? null; };
export const dubsOn = (): boolean => getSettings().animeDub !== false;
/** A show's English dub, when it is being dubbed now. */
export const dubOf = (id: number | undefined): Dub | undefined => { if (!id || !dubsOn()) return undefined; const k = read(); return k && Date.now() - k.at < OLD ? k.ids[id] : undefined; };
/** The timetable asked again when it is old; `then` when a newer one came. A failure is quiet, tried again in an hour. */
export function loadDubs(then: () => void): void {
  if (!dubsOn() || asking || Date.now() - (read()?.at ?? 0) < FRESH || Date.now() - triedAt < 3600e3) return; triedAt = Date.now();
  asking = request(FEED, { timeoutMs: 20000 }).then((r) => {
    if (r.status !== 200) return; const ids = parseDubs(JSON.parse(r.body)); if (!Object.keys(ids).length) return;
    kept = { at: Date.now(), ids }; try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* full */ } then();
  }).catch(() => undefined).finally(() => { asking = null; });
}
