// The catalogues that show one cover of a work, or a few without a volume's number: MangaUpdates, Kitsu, MyAnimeList (read
// from its public mirror, as the Anime section does). All are asked without a key, by the number the work is known by
// there; one it is not known by yet is told by MangaBaka, which knows everybody's. Extras like every other: each is asked
// and fails by itself.
import type { Net } from '../anilist';
import { makeCatalogue, queueOf } from './catalogue';
import type { RawCover } from './coverSet';
import { UNKNOWN } from './lang';
import { mbOf } from './mangabaka';
import { higher, ratingOfWords } from './rated';
import type { Rating, Work } from './types';

const mu = makeCatalogue('MangaUpdates', 'https://api.mangaupdates.com/v1', queueOf('MangaUpdates', 30, 3, 1));
const kitsu = makeCatalogue('Kitsu', 'https://kitsu.io/api/edge', queueOf('Kitsu', 40, 3, 1), 'application/vnd.api+json');
const web = (u: string | null | undefined): string | undefined => (u && /^https?:\/\//.test(u) ? u.replace(/^http:/, 'https:') : undefined);
const raw = (from: string, by: string, full: string, o: { small?: string; big?: string; w?: number; h?: number; rating?: Rating } = {}): RawCover => ({ from, by, kind: 'other', lang: UNKNOWN, small: o.small ?? o.big ?? full, big: o.big ?? full, full, ...(o.w && o.h ? { w: o.w, h: o.h } : {}), ...(o.rating ? { rating: o.rating } : {}) });

/** The number a work has at MangaUpdates, in the letters of its addresses («ugf5dzu»), as its answers want it. */
export const muNumber = (id: string): string | undefined => { const s = id.trim().toLowerCase(); if (/^\d{10,14}$/.test(s)) return s; if (!/^[0-9a-z]{5,9}$/.test(s)) return undefined; const n = parseInt(s, 36); return Number.isSafeInteger(n) ? String(n) : undefined; };
interface MuSeries { image?: { url?: { original?: string | null; thumb?: string | null } | null; width?: number | null; height?: number | null } | null; genres?: { genre?: string | null }[] | null }
async function fromMangaUpdates(id: string, net: Net): Promise<RawCover[]> {
  const n = muNumber(id); if (!n) return []; const s = await mu.get<MuSeries>(`/series/${n}`, [], net); const u = web(s?.image?.url?.original); if (!u) return [];
  return [raw('mu', 'MangaUpdates', u, { w: s!.image!.width ?? undefined, h: s!.image!.height ?? undefined, rating: ratingOfWords((s!.genres ?? []).flatMap((g) => g?.genre ?? [])) })];
}

interface KtItem { type?: string; attributes?: { ageRating?: string | null; posterImage?: { small?: string | null; medium?: string | null; large?: string | null; original?: string | null; meta?: { dimensions?: { large?: { width?: number | null; height?: number | null } | null } | null } | null } | null } | null }
const AGE: Record<string, Rating> = { G: 'safe', PG: 'safe', R18: 'explicit' };
async function fromKitsu(w: Pick<Work, 'ids'>, id: string | undefined, net: Net): Promise<RawCover[]> {
  const item = id ? (await kitsu.get<{ data?: KtItem | null }>(`/manga/${encodeURIComponent(id)}`, [], net))?.data
    : w.ids.al ? (await kitsu.get<{ included?: KtItem[] | null }>('/mappings', [['filter[externalSite]', 'anilist/manga'], ['filter[externalId]', w.ids.al], ['include', 'item']], net))?.included?.find((x) => x.type === 'manga') : null;
  const p = item?.attributes?.posterImage, full = web(p?.original) ?? web(p?.large); if (!full) return []; const d = p!.meta?.dimensions?.large;
  return [raw('kt', 'Kitsu', full, { small: web(p!.medium) ?? web(p!.small), big: web(p!.large), w: d?.width ?? undefined, h: d?.height ?? undefined, rating: AGE[item!.attributes!.ageRating ?? ''] })];
}

interface JPic { jpg?: { image_url?: string | null; large_image_url?: string | null } | null }
interface JManga { images?: JPic | null; genres?: { name?: string }[] | null; explicit_genres?: { name?: string }[] | null }
const MOST = 24;
async function fromMyAnimeList(id: number, net: Net): Promise<RawCover[]> {
  const { get } = await import('../anime/mirror'); const o = { signal: net.signal, prio: net.prio ?? 2 };
  // (Nothing there is an answer.)
  const m = (await get<{ data?: JManga | null }>(`/manga/${id}`, o).catch((e: unknown) => { if (/HTTP 404/.test(String((e as Error)?.message))) return { data: null }; throw e; })).data; if (!m) return []; const words = [...(m.genres ?? []), ...(m.explicit_genres ?? [])].flatMap((g) => g.name ?? []); const rating = higher(ratingOfWords(words), m.explicit_genres?.length ? 'erotica' : undefined);
  // (All its pictures of the work; without them there is still the one it shows.)
  const more = await get<{ data?: JPic[] | null }>(`/manga/${id}/pictures`, o).then((r) => r.data ?? [], (e: unknown) => { if (net.signal?.aborted) throw e; return []; }); const seen = new Set<string>();
  return [m.images, ...more].flatMap((p) => { const u = web(p?.jpg?.large_image_url) ?? web(p?.jpg?.image_url); if (!u || seen.has(u) || /questionmark|qm_50/.test(u) || seen.size >= MOST) return []; seen.add(u); return [raw('mal', 'MyAnimeList', u, { small: web(p?.jpg?.image_url), rating })]; });
}

export type OneCover = 'mu' | 'kt' | 'mal';
/** How each is asked for the covers of `w`; those that cannot know it are not there. */
export function coverAskers(w: Pick<Work, 'ids'>): [OneCover, (net: Net) => Promise<RawCover[]>][] {
  if (!w.ids.mb && !w.ids.al && !w.ids.mal && !w.ids.mu && !w.ids.kt) return [];
  // (One question for the numbers that are missing, whoever needs them.)
  let asked: Promise<Work['ids']> | null = null; const known = (net: Net): Promise<Work['ids']> => (asked ??= mbOf(w, net).then((f) => ({ ...f?.ids, ...w.ids })));
  return [
    ['mu', async (net) => { const id = w.ids.mu ?? (await known(net)).mu; return id ? fromMangaUpdates(id, net) : []; }],
    ['kt', async (net) => fromKitsu(w, w.ids.kt ?? (await known(net).catch((e: unknown) => { if (net.signal?.aborted || !w.ids.al) throw e; return w.ids; })).kt, net)],
    ['mal', async (net) => { const id = w.ids.mal ?? (await known(net)).mal; return id ? fromMyAnimeList(id, net) : []; }],
  ];
}
