// The next episode's streams asked for before this one ends (Settings → Streaming, off by default): the same
// search the page would start, kept as its session, so «Watch now» on the next episode has its answers at once.
// Only an episode that has aired, and only online. With streaming through debrid, its streams are checked with the
// services and its first two cached links prepared (./resolve.ts), so it starts at once — the search then starts
// 90 s before the end, Harbor's warm-up time.
import { gather } from './gather';
import { pickPrefs } from './pick';
import { getSettings } from '../settings';

/** Streaming through debrid: the next episode's search and its links' preparing start this long before the end
 *  (Harbor's next-episode-prefetch.tsx WARM_BEFORE_END_SEC — a prepared link lasts two minutes). */
export const WARM_BEFORE_END_MS = 90_000;
/** How long before the end the search starts (the player's preLead mirrors it): 90 s when cached torrents stream
 *  through debrid, else the wait setting, at least 10 s, at most 30 s. */
export const leadMs = (timeoutSeconds = pickPrefs().streamAutoPlayTimeoutSeconds, debrid = pickPrefs().streamDebridCached && getSettings().addons.includes('debrid')): number => (debrid ? WARM_BEFORE_END_MS : Math.min(30_000, Math.max(10_000, timeoutSeconds * 1000)));
const done = new Set<string>();
export async function preloadNextSources(m: { anilistId?: number; imdbId?: string; season?: number; episode?: number }): Promise<void> {
  if (!pickPrefs().preloadNextEpisodeSources || (typeof navigator !== 'undefined' && navigator.onLine === false) || !m.episode) return;
  const key = `${m.anilistId ?? m.imdbId}:${m.season ?? ''}:${m.episode}`; if (done.has(key)) return; done.add(key);
  // (Kept as done only once asked, or when there is no next episode: a failed request or one not aired yet is tried
  // again the next time.)
  let kept = false;
  try { kept = await preload(m); } finally { if (!kept) done.delete(key); }
}
/** The batch in use holds the next episode: its link prepared, no other source asked (./ahead.ts). */
const inBatch = (parentId: string, season: number | undefined, episode: number): Promise<boolean> => import('./ahead').then((A) => A.warm(parentId, season, episode)).catch(() => false);
async function preload(m: { anilistId?: number; imdbId?: string; season?: number; episode?: number }): Promise<boolean> {
  if (m.imdbId && m.season !== undefined) {
    const cm = await import('../tv/cinemeta'); const meta = await cm.meta('series', m.imdbId);
    const vs = (meta.videos ?? []).filter((v) => v.season > 0); const i = vs.findIndex((v) => v.season === m.season && v.episode === m.episode); const next = i >= 0 ? vs[i + 1] : undefined;
    if (!next) return true; if (!cm.aired(next)) return false;
    if (await inBatch(meta.id, next.season, next.episode)) return true;
    const s = await gather({ kind: 'title', type: 'series', metaId: meta.id, season: next.season, episode: next.episode, videoId: next.id, tmdbId: meta.tmdb, name: meta.name });
    await (await import('./resolve')).warmSession(s, { season: next.season, episode: next.episode }); return true;
  } else if (m.anilistId) {
    const al = await import('../anilist'); const a = await al.media(m.anilistId);
    const aired = a.nextAiring ? a.nextAiring.episode - 1 : a.episodes ?? 0; if (aired && m.episode! + 1 > aired) return !a.nextAiring;
    if (await inBatch(`anime:${m.anilistId}`, 1, m.episode! + 1)) return true;
    const { buildQuery } = await import('../anime/providers');
    const s = await gather({ kind: 'anime', query: await buildQuery(a, m.episode! + 1) });
    await (await import('./resolve')).warmSession(s); return true;
  }
  return true;
}
