// The catalogue's mirror: MyAnimeList's public data through a public mirror API (api.jikan.moe/v4 — no key, no account), read only.
// Used beside AniList (Settings → Anime → Catalogue source): what it answers is made into the app's own shows, keyed
// by the MyAnimeList id AniList's shows carry (idMal), so the two are merged and a show opens on its AniList page when
// its AniList id is known (learned from every AniList answer; a show whose AniList id is not known yet is -its MAL id,
// and its page is read from the mirror). Its own queue: The mirror API allows about 3 a second and 60 a minute.
import { request, header } from '../http';
import { getSettings } from '../settings';
import { makeQueue, requeue } from './rateQueue';
import { alGenres } from './genres';
import type { Anime, AiringItem, DiscoverData, Season, SearchFilters } from '../anilist';

const API = 'https://api.jikan.moe/v4';
export const mirrorQueue = makeQueue({ name: 'mirror', perMin: 50, burst: 3, concurrency: 2 });
export type Source = 'auto' | 'anilist' | 'mirror';
export const sourceMode = (): Source => { const s = getSettings().animeSource; return s === 'anilist' || s === 'mirror' ? s : 'auto'; };

/* ---------- MAL id ↔ AniList id, learned from AniList's answers (kept on the device) ---------- */
const MAP_KEY = 'kt.cache.malToAl';
let map: Record<number, number> | null = null; let saveTm = 0;
const ids = (): Record<number, number> => { if (!map) { try { map = JSON.parse(localStorage.getItem(MAP_KEY) ?? '{}') as Record<number, number>; } catch { map = {}; } if (!map || typeof map !== 'object') map = {}; } return map; };
/** Remembers a show's two ids (called for every show AniList answers with). */
export function learn(alId: number, mal?: number | null): void {
  if (!mal || !alId || alId < 0) return; const m = ids(); if (m[mal] === alId) return; m[mal] = alId;
  window.clearTimeout(saveTm); saveTm = window.setTimeout(() => { try { const k = Object.keys(m); if (k.length > 20000) for (const x of k.slice(0, k.length - 20000)) delete m[Number(x)]; localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch { /* full */ } }, 800);
}
export const alIdOf = (mal: number): number | undefined => ids()[mal];
export const malIdOf = (alId: number): number | undefined => { if (alId < 0) return -alId; for (const [k, v] of Object.entries(ids())) if (v === alId) return Number(k); return undefined; };

/* ---------- requests ---------- */
const later = (m: string, kind: string) => Object.assign(new Error(m), { later: true, kind });
/** One GET through the mirror's queue; the same address twice at once is one request; answers kept 15 minutes. */
const cache = new Map<string, { at: number; v: unknown }>();
export async function get<T>(path: string, o: { signal?: AbortSignal; prio?: number; ttl?: number } = {}): Promise<T> {
  const url = API + path; const had = cache.get(url); if (had && Date.now() - had.at < (o.ttl ?? 15 * 60000)) return had.v as T;
  const v = await mirrorQueue.run(url, async (me) => {
    let r: Awaited<ReturnType<typeof request>>;
    try { r = await request(url, { headers: { Accept: 'application/json' }, timeoutMs: 12000 }); }
    catch (e) { const m = `${(e as Error)?.name ?? ''} ${(e as Error)?.message ?? e}`; const off = navigator.onLine === false; me.lost = off || !/time(d)?[\s_-]?out|abort/i.test(m); throw later(m.trim(), off ? 'offline' : 'cut'); }
    if (r.status === 429) { const ra = Number(header(r, 'retry-after')); mirrorQueue.pause((isFinite(ra) && ra > 0 ? ra : 2) * 1000); throw requeue(later('Mirror: busy', 'busy')); }
    if (r.status >= 500 || r.status === 0) throw later(`Mirror: HTTP ${r.status}`, 'server');
    if (r.status >= 400) throw Object.assign(new Error(`Mirror: HTTP ${r.status}`), { kind: 'bad' });
    try { return JSON.parse(r.body) as T; } catch { throw Object.assign(new Error('Mirror: unreadable'), { kind: 'bad' }); }
  }, { signal: o.signal, prio: o.prio });
  cache.set(url, { at: Date.now(), v }); if (cache.size > 80) cache.delete(cache.keys().next().value!);
  return v as T;
}

/* ---------- its shows made into the app's ---------- */
export interface JAnime { mal_id: number; url?: string; images?: { jpg?: { image_url?: string; large_image_url?: string }; webp?: { large_image_url?: string } }; title?: string; title_english?: string | null; title_japanese?: string | null; title_synonyms?: string[]; type?: string | null; episodes?: number | null; status?: string; aired?: { from?: string | null; to?: string | null }; duration?: string; score?: number | null; members?: number; season?: string | null; year?: number | null; broadcast?: { day?: string | null; time?: string | null; timezone?: string | null }; synopsis?: string | null; genres?: { name: string }[]; studios?: { mal_id: number; name: string }[]; rating?: string | null; trailer?: { youtube_id?: string | null } }
const FORMAT: Record<string, string> = { TV: 'TV', Movie: 'MOVIE', OVA: 'OVA', ONA: 'ONA', Special: 'SPECIAL', 'TV Special': 'SPECIAL', Music: 'MUSIC' };
const STATUS: Record<string, string> = { 'Currently Airing': 'RELEASING', 'Finished Airing': 'FINISHED', 'Not yet aired': 'NOT_YET_RELEASED' };
const DAYS = ['sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];
const dateOf = (s?: string | null) => { if (!s) return undefined; const d = new Date(s); return isNaN(+d) ? undefined : { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }; };
/** The next broadcast (seconds) from the weekly day and time in Japan, and the episode it should be (counted from the first). */
export function nextBroadcast(j: JAnime, now = Date.now() / 1000): { airingAt: number; episode: number } | undefined {
  const day = DAYS.indexOf(String(j.broadcast?.day ?? '').toLowerCase()); const tm = /^(\d{1,2}):(\d{2})$/.exec(j.broadcast?.time ?? '');
  if (day < 0 || !tm || j.status !== 'Currently Airing') return undefined;
  const jst = new Date((now + 9 * 3600) * 1000); const base = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate(), Number(tm[1]), Number(tm[2])) / 1000 - 9 * 3600;
  let at = base + ((day - jst.getUTCDay() + 7) % 7) * 86400; if (at <= now) at += 7 * 86400;
  const from = j.aired?.from ? Date.parse(j.aired.from) / 1000 : NaN;
  let ep = isFinite(from) ? Math.max(1, Math.round((at - from) / (7 * 86400)) + 1) : 1; if (j.episodes) ep = Math.min(ep, j.episodes);
  return { airingAt: at, episode: ep };
}
export function toAnime(j: JAnime): Anime {
  const al = alIdOf(j.mal_id); const season = j.season ? (j.season.toUpperCase() as Season) : undefined;
  const title = j.title_english || j.title || j.title_japanese || '';
  return {
    id: al ?? -j.mal_id, idMal: j.mal_id, title, titleRomaji: j.title ?? undefined, titleEnglish: j.title_english ?? undefined, titleNative: j.title_japanese ?? undefined, synonyms: Array.isArray(j.title_synonyms) ? j.title_synonyms : [],
    cover: j.images?.webp?.large_image_url || j.images?.jpg?.large_image_url || j.images?.jpg?.image_url || undefined,
    format: j.type ? FORMAT[j.type] ?? j.type.toUpperCase() : undefined, status: j.status ? STATUS[j.status] : undefined, episodes: j.episodes ?? null,
    duration: Number(/(\d+)\s*min/.exec(j.duration ?? '')?.[1]) || null, season, seasonYear: j.year ?? undefined, startDate: dateOf(j.aired?.from), endDate: dateOf(j.aired?.to),
    genres: alGenres((j.genres ?? []).map((g) => g?.name).filter((x): x is string => !!x)), score: typeof j.score === 'number' && j.score > 0 ? Math.round(j.score * 10) : undefined, popularity: j.members,
    description: j.synopsis ?? undefined, isAdult: /^Rx/i.test(j.rating ?? ''), url: al ? `https://anilist.co/anime/${al}` : j.url ?? `https://myanimelist.net/anime/${j.mal_id}`,
    studio: j.studios?.[0]?.name, nextAiring: nextBroadcast(j), trailer: j.trailer?.youtube_id ? { id: j.trailer.youtube_id, site: 'youtube' } : undefined, mirror: true,
  } as Anime;
}
const many = (xs: unknown): Anime[] => { const out: Anime[] = []; const seen = new Set<number>(); if (!Array.isArray(xs)) return out; for (const x of xs as JAnime[]) { if (!x || typeof x.mal_id !== 'number' || seen.has(x.mal_id)) continue; seen.add(x.mal_id); try { out.push(toAnime(x)); } catch { /* left out */ } } return out; };
type Paged = { data?: JAnime[]; pagination?: { has_next_page?: boolean } };
const sfw = (adult?: boolean) => (adult ? '' : '&sfw=true');

/* ---------- what the screens ask for ---------- */
export async function seasonChart(season: Season, year: number, o: { adult?: boolean; page?: number; signal?: AbortSignal } = {}): Promise<{ media: Anime[]; hasNext: boolean }> {
  const d = await get<Paged>(`/seasons/${year}/${season.toLowerCase()}?page=${o.page ?? 1}${sfw(o.adult)}`, o);
  return { media: many(d.data).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)), hasNext: !!d.pagination?.has_next_page };
}
export async function airingNow(o: { adult?: boolean; signal?: AbortSignal; pages?: number } = {}): Promise<Anime[]> {
  const out: Anime[] = [];
  for (let p = 1; p <= (o.pages ?? 1); p++) { const d = await get<Paged>(`/seasons/now?page=${p}${sfw(o.adult)}`, o); out.push(...many(d.data)); if (!d.pagination?.has_next_page) break; }
  return out;
}
/** The week's schedule: each airing show's next broadcast (the week's day and time in Japan) inside the window. */
export async function airing(start: number, end: number, o: { adult?: boolean; signal?: AbortSignal } = {}): Promise<AiringItem[]> {
  const out: AiringItem[] = []; const seen = new Set<number>();
  for (let p = 1; p <= 3; p++) {
    const d = await get<Paged>(`/schedules?page=${p}${sfw(o.adult)}`, o);
    for (const j of d.data ?? []) {
      if (!j || typeof j.mal_id !== 'number' || seen.has(j.mal_id)) continue; seen.add(j.mal_id);
      const n = nextBroadcast(j, start); if (!n || n.airingAt > end) continue; try { out.push({ airingAt: n.airingAt, episode: n.episode, media: toAnime(j) }); } catch { /* left out */ }
    }
    if (!d.pagination?.has_next_page) break;
  }
  return out.sort((a, b) => a.airingAt - b.airingAt);
}
export async function discover(adult = false, signal?: AbortSignal): Promise<DiscoverData> {
  const [trending, now, top, movies] = await Promise.all([
    get<Paged>(`/top/anime?filter=airing&limit=20${sfw(adult)}`, { signal }), get<Paged>(`/seasons/now?limit=24${sfw(adult)}`, { signal }),
    get<Paged>(`/top/anime?limit=20${sfw(adult)}`, { signal }), get<Paged>(`/top/anime?type=movie&filter=bypopularity&limit=20${sfw(adult)}`, { signal }),
  ].map((p) => p.catch(() => ({ data: [] } as Paged))));
  const season = many(now.data).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  const v = { trending: many(trending.data), airing: season.filter((a) => a.status === 'RELEASING'), season, top: many(top.data), movies: many(movies.data) };
  if (!v.trending.length && !v.season.length && !v.top.length) throw later('Mirror: nothing', 'server');
  return v;
}
const SORT: Record<string, string> = { POPULARITY_DESC: 'members&sort=desc', SCORE_DESC: 'score&sort=desc', START_DATE_DESC: 'start_date&sort=desc', START_DATE: 'start_date&sort=asc', TITLE_ROMAJI: 'title&sort=asc' };
const FMT: Record<string, string> = { TV: 'tv', MOVIE: 'movie', OVA: 'ova', ONA: 'ona', SPECIAL: 'special', MUSIC: 'music' };
const ST: Record<string, string> = { RELEASING: 'airing', FINISHED: 'complete', NOT_YET_RELEASED: 'upcoming' };
/** The search: words, one format, status, sort (genres and tags are AniList's: not asked of the mirror). */
export async function search(f: SearchFilters, page = 1, signal?: AbortSignal): Promise<{ media: Anime[]; hasNext: boolean }> {
  const q = [`page=${page}`, 'limit=25', f.q?.trim() ? `q=${encodeURIComponent(f.q.trim())}` : '', f.formats?.length === 1 && FMT[f.formats[0]] ? `type=${FMT[f.formats[0]]}` : '', f.status && ST[f.status] ? `status=${ST[f.status]}` : '',
    !f.q && f.sort && SORT[f.sort] ? `order_by=${SORT[f.sort]}` : !f.q ? 'order_by=members&sort=desc' : '', f.minScore ? `min_score=${f.minScore / 10}` : '', f.adult ? '' : 'sfw=true'].filter(Boolean).join('&');
  const d = await get<Paged>(`/anime?${q}`, { signal });
  return { media: many(d.data), hasNext: !!d.pagination?.has_next_page };
}
/** MyAnimeList's ids for words (the start of a word is enough), best first. */
export async function idsFor(q: string, adult: boolean, signal?: AbortSignal): Promise<number[]> {
  const d = await get<Paged>(`/anime?q=${encodeURIComponent(q)}&limit=15${sfw(adult)}`, { prio: 1, signal });
  return [...new Set((d.data ?? []).map((x) => x?.mal_id).filter((x): x is number => typeof x === 'number'))];
}
/** A show's page from the mirror. */
export async function media(mal: number, signal?: AbortSignal): Promise<Anime> {
  const d = await get<{ data?: JAnime }>(`/anime/${mal}/full`, { signal, ttl: 6 * 3600000 });
  if (!d.data || typeof d.data.mal_id !== 'number') throw Object.assign(new Error('Mirror: no show'), { kind: 'bad' });
  return toAnime(d.data);
}

/* ---------- the two merged: AniList's fields win, the mirror fills what AniList left empty ---------- */
export function fill(a: Anime, m?: Anime): Anime {
  if (!m) return a;
  return { ...a, cover: a.cover || m.cover, score: a.score ?? m.score, nextAiring: a.nextAiring ?? (a.status === 'RELEASING' ? m.nextAiring : undefined), episodes: a.episodes ?? m.episodes, description: a.description || m.description, genres: a.genres?.length ? a.genres : m.genres };
}
/** AniList's list in its order, each show's gaps filled from the mirror's show of the same MAL id. */
export function mergeList(al: Anime[], mi: Anime[] | null | undefined): Anime[] {
  if (!mi?.length) return al; const by = new Map(mi.map((m) => [m.idMal, m])); return al.map((a) => fill(a, a.idMal ? by.get(a.idMal) : undefined));
}
