// A known show's whole episode list for the player's episodes drawer (pc/episodes.ts) and sheet (phone/episodeSheet.ts),
// as another player's season browser: a series by its tt id — its seasons from the title data, each season's
// episodes with their names, stills, air dates and a tick once watched; an AniList show — its aired episodes, in
// blocks of 100 when there are more. The season shown first is the one playing.
import { t, localDigits, dateLocale } from '../i18n';
import type { WatchTarget } from '../streams/autoplay';

export interface SeasonEp {
  season?: number; episode: number; title: string; thumb?: string; facts?: string; watched?: boolean;
  /** Not aired yet: listed, not playable. */ upcoming?: boolean;
}
export interface SeasonList {
  /** The seasons (or the blocks of an AniList show), each with its label; one or none: no picker. */
  seasons: { id: string; label: string }[];
  /** The one playing's. */ current: string;
  episodes(id: string): Promise<SeasonEp[]>;
  /** The episode as the sources are asked for it. */
  target(ep: SeasonEp): Promise<WatchTarget>;
}
export interface ShowMeta { anilistId?: number; imdbId?: string; season?: number; episode?: number; title?: string; cover?: string }

/** Blocks of this many episodes for a long AniList show. */
export const BLOCK = 100;
export const blockOf = (ep: number): number => Math.floor((Math.max(1, ep) - 1) / BLOCK);
/** The seasons in order — season 0 (specials) last, only when the show has it. */
export function seasonIds(eps: { season: number }[]): number[] {
  const s = [...new Set(eps.map((x) => x.season))].sort((a, b) => a - b);
  return s.includes(0) && s.length > 1 ? [...s.filter((x) => x > 0), 0] : s;
}

export async function seasonList(m: ShowMeta): Promise<SeasonList | null> {
  if (m.imdbId && m.season !== undefined) {
    const cm = await import('../tv/cinemeta'); const meta = await cm.meta('series', m.imdbId).catch(() => null);
    const vs = meta?.videos ?? [];
    if (vs.length) {
      const L = await import('../tv/library'); const ids = seasonIds(vs);
      const when = (d?: string) => { if (!d) return ''; const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toLocaleDateString(dateLocale(), { year: 'numeric', month: 'short', day: 'numeric' }); };
      return {
        seasons: ids.map((s) => ({ id: String(s), label: s === 0 ? t('tvSpecials') : t('tvSeasonN', { n: localDigits(s) }) })),
        current: String(ids.includes(m.season) ? m.season : ids[0]),
        episodes: async (id) => vs.filter((v) => v.season === Number(id)).sort((a, b) => a.episode - b.episode).map((v) => {
          const upcoming = !cm.aired(v);
          return { season: v.season, episode: v.episode, title: v.name || t('episodeN', { n: localDigits(v.episode) }), thumb: v.thumbnail,
            facts: [upcoming ? t('epUpcoming') : '', when(v.released), v.rating ? `★ ${localDigits(v.rating)}` : ''].filter(Boolean).join(' · '),
            watched: L.isSeen(`${m.imdbId}:${v.season}:${v.episode}`), upcoming };
        }),
        target: async (e) => (await import('../views/tvTitle')).tvWatchTarget(m.imdbId!, e.season, e.episode),
      };
    }
  }
  if (m.anilistId && m.episode) {
    const al = await import('../anilist'); const a = await al.media(m.anilistId);
    const aired = Math.max(m.episode, a.nextAiring ? a.nextAiring.episode - 1 : a.episodes ?? 0); const total = Math.max(aired, a.episodes ?? 0);
    const blocks = Math.ceil(total / BLOCK);
    return {
      seasons: blocks > 1 ? Array.from({ length: blocks }, (_, i) => ({ id: String(i), label: `${localDigits(i * BLOCK + 1)}–${localDigits(Math.min(total, (i + 1) * BLOCK))}` })) : [],
      current: String(blockOf(m.episode)),
      episodes: async (id) => { const b = Number(id) || 0; const out: SeasonEp[] = [];
        for (let e = b * BLOCK + 1; e <= Math.min(total, (b + 1) * BLOCK); e++) out.push({ episode: e, title: t('episodeN', { n: localDigits(e) }), thumb: a.cover, upcoming: e > aired, facts: e > aired ? t('epUpcoming') : a.duration ? t('epMinutes', { n: localDigits(a.duration) }) : '' });
        return out; },
      target: async (e) => (await import('../anime/watch')).animeWatchTarget(m.anilistId!, e.episode),
    };
  }
  return null;
}
