// The film and series database (TMDB) asked with the reader's own key (Settings → TV & Movies; nothing is asked without
// one): a title's text in the app's language, its cast with photos, pictures, where it streams, its film collection,
// its episode groups (arcs), one episode, a person and their work, people searched by name, and the discover lists the
// home rows are made of. Answers are kept a while, as the catalogue's are (tv/cinemeta.ts).
import { request } from '../http';
import { getSettings } from '../settings';
import { getLang } from '../i18n';
import { once, scaled } from './tvCache';

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
export type TmdbKind = 'movie' | 'tv';
export const tmdbKey = (): string => (getSettings().pluginTmdbKey ?? '').trim();
/** The app's language as TMDB names it (its text, then the English, when it has none in that language). */
export const tmdbLang = (lang: string = getLang()): string => ({ en: 'en-US', ar: 'ar-SA', ja: 'ja-JP', ko: 'ko-KR', zh: 'zh-CN' } as Record<string, string>)[lang] ?? 'en-US';
/** Where «where to watch» looks: the setting, else the device's region, else the US. */
export function tmdbRegion(): string {
  const own = (getSettings().tmdbRegion ?? '').toUpperCase(); if (/^[A-Z]{2}$/.test(own)) return own;
  const loc = typeof navigator !== 'undefined' ? navigator.language : ''; const m = /[-_]([A-Za-z]{2})\b/.exec(loc ?? '');
  return m ? m[1].toUpperCase() : 'US';
}
export const img = (path: string | null | undefined, size = 'w342'): string | undefined => (path ? `${IMG}${size}${path}` : undefined);

const cache = new Map<string, { at: number; v: unknown }>();
if (typeof window !== 'undefined') window.addEventListener('kt:fresh', () => cache.clear());
/** A v4 read token (a long JWT) goes in the header; a v3 key in the address. */
export async function tmdbGet<T>(path: string, params: Record<string, string | number | undefined> = {}, ttl = 6 * 3600e3): Promise<T> {
  const key = tmdbKey(); if (!key) throw new Error('no key');
  const v4 = key.length > 40;
  const q = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
  if (!v4) q.set('api_key', key);
  const url = `${API}${path}?${q}`;
  const had = cache.get(url); if (had && Date.now() - had.at < ttl) return had.v as T;
  // (The same address asked for twice at once is one request.)
  return once(url, async () => {
    const r = await request(url, { timeoutMs: scaled(15000), ...(v4 ? { headers: { Authorization: `Bearer ${key}`, accept: 'application/json' } } : {}) });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const v = JSON.parse(r.body) as T; cache.set(url, { at: Date.now(), v }); if (cache.size > 200) cache.delete(cache.keys().next().value!); return v;
  });
}

// ---- titles
export interface Cast { id: number; name: string; role: string; photo?: string; order?: number }
export interface Provider { id: number; name: string; logo?: string; kind: 'flatrate' | 'free' | 'ads' | 'rent' | 'buy' }
export interface Group { id: string; name: string; type: number; count: number }
export interface TmdbTitle {
  kind: TmdbKind; id: number; name: string; overview: string; genres: string[]; genreIds: number[]; language?: string; year?: string;
  cast: Cast[]; crew: { id: number; name: string; job: string }[]; backdrops: string[]; posters: string[];
  providers: Provider[]; providerLink?: string; collection?: { id: number; name: string }; groups: Group[]; vote?: number; keywords: number[];
  /** Who made it, the channels it was made for, its countries (two letters). */ studios: Maker[]; networks: Maker[]; countries: string[];
}
export interface Maker { id: number; name: string; logo?: string }
type RawCredit = { id: number; name: string; character?: string; roles?: { character?: string }[]; job?: string; jobs?: { job?: string }[]; profile_path?: string | null; order?: number; department?: string };
type RawTitle = { id: number; title?: string; name?: string; overview?: string; genres?: { id: number; name: string }[]; original_language?: string; release_date?: string; first_air_date?: string; vote_average?: number;
  credits?: { cast?: RawCredit[]; crew?: RawCredit[] }; aggregate_credits?: { cast?: RawCredit[] }; images?: { backdrops?: { file_path: string }[]; posters?: { file_path: string }[] };
  'watch/providers'?: { results?: Record<string, ProviderBlock> }; belongs_to_collection?: { id: number; name: string } | null; episode_groups?: { results?: { id: string; name: string; type: number; episode_count?: number; group_count?: number }[] };
  keywords?: { keywords?: { id: number }[]; results?: { id: number }[] }; created_by?: { id: number; name: string }[]; production_companies?: RawMaker[]; networks?: RawMaker[]; origin_country?: string[]; production_countries?: { iso_3166_1: string }[] };
type RawMaker = { id: number; name: string; logo_path?: string | null };
const makers = (xs: RawMaker[] | undefined, n: number): Maker[] => (xs ?? []).slice(0, n).map((x) => ({ id: x.id, name: x.name, ...(x.logo_path ? { logo: img(x.logo_path, 'w154') } : {}) }));
type ProviderBlock = { link?: string } & Partial<Record<Provider['kind'], { provider_id: number; provider_name: string; logo_path?: string; display_priority?: number }[]>>;
/** The providers of a region, in the order a reader wants them: included first (subscription, free, with ads), then rent and buy — each service once. */
export function providersOf(block: ProviderBlock | undefined): Provider[] {
  if (!block) return []; const out: Provider[] = []; const had = new Set<number>();
  for (const kind of ['flatrate', 'free', 'ads', 'rent', 'buy'] as const) for (const p of [...(block[kind] ?? [])].sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))) {
    if (had.has(p.provider_id)) continue; had.add(p.provider_id); out.push({ id: p.provider_id, name: p.provider_name, logo: img(p.logo_path, 'w92'), kind });
  }
  return out;
}
export function toTitle(kind: TmdbKind, r: RawTitle, region = 'US'): TmdbTitle {
  const castRaw = (kind === 'tv' ? r.aggregate_credits?.cast : undefined) ?? r.credits?.cast ?? [];
  const date = r.release_date || r.first_air_date || '';
  const wp = r['watch/providers']?.results?.[region];
  return {
    kind, id: r.id, name: r.title ?? r.name ?? '', overview: (r.overview ?? '').trim(), genres: (r.genres ?? []).map((g) => g.name), genreIds: (r.genres ?? []).map((g) => g.id), language: r.original_language, year: date.slice(0, 4) || undefined, vote: r.vote_average,
    cast: castRaw.slice(0, 20).map((c) => ({ id: c.id, name: c.name, role: c.character ?? c.roles?.[0]?.character ?? '', photo: img(c.profile_path, 'w185'), order: c.order })),
    crew: [...(r.created_by ?? []).map((c) => ({ id: c.id, name: c.name, job: 'Creator' })), ...(r.credits?.crew ?? []).filter((c) => c.job === 'Director' || c.job === 'Screenplay' || c.job === 'Writer').map((c) => ({ id: c.id, name: c.name, job: c.job ?? '' }))].slice(0, 8),
    backdrops: (r.images?.backdrops ?? []).slice(0, 16).map((x) => x.file_path), posters: (r.images?.posters ?? []).slice(0, 8).map((x) => x.file_path),
    providers: providersOf(wp), providerLink: wp?.link, collection: r.belongs_to_collection ?? undefined,
    groups: (r.episode_groups?.results ?? []).map((g) => ({ id: g.id, name: g.name, type: g.type, count: g.episode_count ?? 0 })),
    keywords: (r.keywords?.keywords ?? r.keywords?.results ?? []).map((k) => k.id).slice(0, 20),
    studios: makers(r.production_companies, 5), networks: makers(r.networks, 3), countries: (r.origin_country?.length ? r.origin_country : (r.production_countries ?? []).map((c) => c.iso_3166_1)).slice(0, 4),
  };
}
/** A title's TMDB id from its IMDb id. */
export async function findId(imdb: string, series: boolean): Promise<{ kind: TmdbKind; id: number } | null> {
  const j = await tmdbGet<{ movie_results?: { id: number }[]; tv_results?: { id: number }[] }>(`/find/${encodeURIComponent(imdb)}`, { external_source: 'imdb_id' }, 7 * 86400e3);
  const tv = j.tv_results?.[0]; const mv = j.movie_results?.[0];
  const hit = series ? (tv ? { kind: 'tv' as const, id: tv.id } : mv ? { kind: 'movie' as const, id: mv.id } : null) : (mv ? { kind: 'movie' as const, id: mv.id } : tv ? { kind: 'tv' as const, id: tv.id } : null);
  return hit;
}
export async function title(kind: TmdbKind, id: number): Promise<TmdbTitle> {
  const append = ['credits', 'images', 'watch/providers', 'keywords', ...(kind === 'tv' ? ['episode_groups', 'aggregate_credits'] : [])].join(',');
  const r = await tmdbGet<RawTitle>(`/${kind}/${id}`, { language: tmdbLang(), append_to_response: append, include_image_language: `${tmdbLang().slice(0, 2)},en,null` });
  return toTitle(kind, r, tmdbRegion());
}
/** A season's episodes in the app's language: name and summary by «season:episode» (only those it has words for). */
export async function seasonText(id: number, season: number): Promise<Map<string, { name?: string; overview?: string; still?: string }>> {
  const j = await tmdbGet<{ episodes?: { season_number: number; episode_number: number; name?: string; overview?: string; still_path?: string | null }[] }>(`/tv/${id}/season/${season}`, { language: tmdbLang() });
  const out = new Map<string, { name?: string; overview?: string; still?: string }>();
  // (TMDB names an episode it has no title for «Episode 3» in that language — nothing gained over ours.)
  for (const e of j.episodes ?? []) out.set(`${e.season_number}:${e.episode_number}`, { name: e.name && !/^(episode|الحلقة|エピソード|에피소드|第)\s*\d+/i.test(e.name) ? e.name : undefined, overview: e.overview?.trim() || undefined, still: img(e.still_path, 'w300') });
  return out;
}
/** An episode group (arcs, a DVD order…): its parts, each the «season:episode» keys of its episodes in order. */
export async function episodeGroup(gid: string): Promise<{ name: string; parts: { name: string; eps: string[] }[] }> {
  const j = await tmdbGet<{ name?: string; groups?: { name: string; order: number; episodes?: { season_number: number; episode_number: number; order: number }[] }[] }>(`/tv/episode_group/${encodeURIComponent(gid)}`, { language: tmdbLang() });
  return { name: j.name ?? '', parts: [...(j.groups ?? [])].sort((a, b) => a.order - b.order).map((g) => ({ name: g.name, eps: [...(g.episodes ?? [])].sort((a, b) => a.order - b.order).map((e) => `${e.season_number}:${e.episode_number}`) })) };
}
export interface TmdbEpisode { name: string; overview: string; air?: string; runtime?: number; vote?: number; stills: string[]; guests: Cast[]; crew: { id: number; name: string; job: string }[] }
export async function episode(id: number, season: number, ep: number): Promise<TmdbEpisode> {
  const j = await tmdbGet<{ name?: string; overview?: string; air_date?: string; runtime?: number; vote_average?: number; still_path?: string | null; images?: { stills?: { file_path: string }[] }; guest_stars?: RawCredit[]; crew?: RawCredit[] }>(`/tv/${id}/season/${season}/episode/${ep}`, { language: tmdbLang(), append_to_response: 'images' });
  const stills = [...new Set([j.still_path, ...(j.images?.stills ?? []).map((s) => s.file_path)].filter((x): x is string => !!x))];
  return { name: j.name ?? '', overview: (j.overview ?? '').trim(), air: j.air_date, runtime: j.runtime, vote: j.vote_average, stills,
    guests: (j.guest_stars ?? []).slice(0, 16).map((c) => ({ id: c.id, name: c.name, role: c.character ?? '', photo: img(c.profile_path, 'w185') })),
    crew: (j.crew ?? []).filter((c) => c.job === 'Director' || c.job === 'Writer' || c.job === 'Screenplay').map((c) => ({ id: c.id, name: c.name, job: c.job ?? '' })) };
}
/** The services a region has, in the order it knows them (views/tvBrowseBy.ts). */
export async function services(region: string): Promise<Maker[]> {
  type P = { provider_id: number; provider_name: string; logo_path?: string; display_priorities?: Record<string, number>; display_priority?: number };
  const ask = (k: TmdbKind) => tmdbGet<{ results?: P[] }>(`/watch/providers/${k}`, { watch_region: region, language: tmdbLang() }, 7 * 86400e3).then((j) => j.results ?? []); const [a, b2] = await Promise.all([ask('movie'), ask('tv').catch(() => [])]);
  const at = (p: P) => p.display_priorities?.[region] ?? p.display_priority ?? 999; const all = new Map<number, P>(); for (const p of [...a, ...b2]) { const had = all.get(p.provider_id); if (!had || at(p) < at(had)) all.set(p.provider_id, p); }
  return [...all.values()].sort((x, y) => at(x) - at(y)).map((p) => ({ id: p.provider_id, name: p.provider_name, logo: img(p.logo_path, 'w154') }));
}
/** A studio's or a channel's name and logo by its id. */
export async function maker(kind: 'company' | 'network', id: number): Promise<Maker> { const j = await tmdbGet<RawMaker>(`/${kind}/${id}`, {}, 30 * 86400e3); return { id: j.id, name: j.name, ...(j.logo_path ? { logo: img(j.logo_path, 'w154') } : {}) }; }
// ---- cards (discover lists, collections, a person's work)
export interface TmdbCard { kind: TmdbKind; id: number; name: string; poster?: string; backdrop?: string; year?: string; vote?: number; votes?: number; popularity?: number; genres: number[]; language?: string; overview?: string; role?: string; order?: number; episodes?: number; job?: string; department?: string }
type RawCard = { id: number; media_type?: string; title?: string; name?: string; poster_path?: string | null; backdrop_path?: string | null; release_date?: string; first_air_date?: string; vote_average?: number; vote_count?: number; popularity?: number; genre_ids?: number[]; original_language?: string; overview?: string; character?: string; order?: number; episode_count?: number; job?: string; department?: string };
export const toCard = (r: RawCard, kind?: TmdbKind): TmdbCard => ({
  kind: (r.media_type === 'tv' || r.media_type === 'movie' ? r.media_type : kind) ?? (r.title ? 'movie' : 'tv'), id: r.id, name: r.title ?? r.name ?? '', poster: img(r.poster_path), backdrop: img(r.backdrop_path, 'w780'),
  year: (r.release_date || r.first_air_date || '').slice(0, 4) || undefined, vote: r.vote_average, votes: r.vote_count, popularity: r.popularity, genres: r.genre_ids ?? [], language: r.original_language, overview: r.overview,
  ...(r.character !== undefined ? { role: r.character } : {}), ...(r.order !== undefined ? { order: r.order } : {}), ...(r.episode_count !== undefined ? { episodes: r.episode_count } : {}), ...(r.job ? { job: r.job, department: r.department } : {}),
});
export async function collection(cid: number): Promise<{ name: string; parts: TmdbCard[] }> {
  const j = await tmdbGet<{ name?: string; parts?: RawCard[] }>(`/collection/${cid}`, { language: tmdbLang() });
  return { name: j.name ?? '', parts: (j.parts ?? []).map((p) => toCard(p, 'movie')).sort((a, b) => (a.year ?? '9999').localeCompare(b.year ?? '9999')) };
}
export async function discover(kind: TmdbKind, params: Record<string, string | number>, page = 1): Promise<TmdbCard[]> { return (await discoverPage(kind, params, page)).cards; }
/** The same with how many pages there are (it answers five hundred at most). */
export async function discoverPage(kind: TmdbKind, params: Record<string, string | number>, page = 1): Promise<{ cards: TmdbCard[]; pages: number; total: number }> {
  const j = await tmdbGet<{ results?: RawCard[]; total_pages?: number; total_results?: number }>(`/discover/${kind}`, { language: tmdbLang(), page, include_adult: 'false', ...params }, 3 * 3600e3);
  return { cards: (j.results ?? []).map((r) => toCard(r, kind)), pages: Math.min(500, j.total_pages ?? 1), total: j.total_results ?? 0 };
}
export async function trending(kind: TmdbKind | 'all', window: 'day' | 'week' = 'day', page = 1): Promise<TmdbCard[]> {
  const j = await tmdbGet<{ results?: RawCard[] }>(`/trending/${kind}/${window}`, { language: tmdbLang(), ...(page > 1 ? { page } : {}) }, 3 * 3600e3);
  return (j.results ?? []).filter((r) => r.media_type !== 'person').map((r) => toCard(r, kind === 'all' ? undefined : kind));
}
export async function recommendations(kind: TmdbKind, id: number): Promise<TmdbCard[]> {
  const j = await tmdbGet<{ results?: RawCard[] }>(`/${kind}/${id}/recommendations`, { language: tmdbLang() });
  return (j.results ?? []).map((r) => toCard(r, kind));
}
/** The IMDb id of a TMDB title — our title pages, watchlist and streams go by it. */
export async function imdbOf(kind: TmdbKind, id: number): Promise<string | null> {
  const j = await tmdbGet<{ imdb_id?: string | null }>(`/${kind}/${id}/external_ids`, {}, 30 * 86400e3);
  return j.imdb_id && /^tt\d+$/.test(j.imdb_id) ? j.imdb_id : null;
}
// ---- people
export interface PersonSummary { id: number; name: string; photo?: string; dept?: string; knownFor: string[] }
export async function searchPeople(q: string): Promise<PersonSummary[]> {
  const j = await tmdbGet<{ results?: { id: number; name: string; profile_path?: string | null; known_for_department?: string; popularity?: number; known_for?: RawCard[] }[] }>('/search/person', { query: q.trim(), language: tmdbLang(), include_adult: 'false' }, 30 * 60e3);
  return (j.results ?? []).filter((p) => (p.popularity ?? 0) > 0.5 || p.profile_path).slice(0, 12).map((p) => ({ id: p.id, name: p.name, photo: img(p.profile_path, 'w185'), dept: p.known_for_department, knownFor: (p.known_for ?? []).map((k) => k.title ?? k.name ?? '').filter(Boolean).slice(0, 3) }));
}
export interface Person { id: number; name: string; bio: string; photo?: string; dept?: string; born?: string; died?: string; place?: string; cast: TmdbCard[]; crew: TmdbCard[]; imdb?: string }
export async function person(pid: number): Promise<Person> {
  const [j, en] = await Promise.all([
    tmdbGet<{ id: number; name: string; biography?: string; profile_path?: string | null; known_for_department?: string; birthday?: string | null; deathday?: string | null; place_of_birth?: string | null; imdb_id?: string | null; combined_credits?: { cast?: RawCard[]; crew?: RawCard[] } }>(`/person/${pid}`, { language: tmdbLang(), append_to_response: 'combined_credits' }),
    // (A biography not written in the app's language: the English one.)
    tmdbLang() === 'en-US' ? Promise.resolve(null) : tmdbGet<{ biography?: string }>(`/person/${pid}`, { language: 'en-US' }).catch(() => null),
  ]);
  return { id: j.id, name: j.name, bio: (j.biography || en?.biography || '').trim(), photo: img(j.profile_path, 'h632'), dept: j.known_for_department, born: j.birthday ?? undefined, died: j.deathday ?? undefined, place: j.place_of_birth ?? undefined, imdb: j.imdb_id ?? undefined,
    cast: (j.combined_credits?.cast ?? []).map((c) => toCard(c)), crew: (j.combined_credits?.crew ?? []).map((c) => toCard(c)) };
}
// (Self-appearances, archive footage and uncredited parts are not what a person is known for — a long-running host's own show is.)
export function isCameoOrGuest(c: TmdbCard): boolean {
  const ch = (c.role ?? '').toLowerCase().trim();
  if (ch.includes('(uncredited)') || ch.includes('archive footage') || ch.includes('archival footage')) return true;
  const self = /^(self|himself|herself|themselves)(\s|-|$)/.test(ch); if (!self) return false;
  return !(c.kind === 'tv' && (c.episodes ?? 0) >= 8);
}
export function notableScore(c: TmdbCard): number {
  const votes = c.votes ?? 0;
  if (c.kind === 'tv') { const eps = c.episodes ?? 0; if (eps < 3) return votes * 0.25; return votes * Math.min(4.5, 1 + Math.log2(eps / 2)) * (c.order !== undefined && c.order < 5 ? 1.4 : 1); }
  return votes * (c.order !== undefined && c.order < 5 ? 1.25 : 1);
}
export function dedupeByTitle(cs: TmdbCard[]): TmdbCard[] { const m = new Map<string, TmdbCard>(); for (const c of cs) { const k = `${c.kind}:${c.id}`; const e = m.get(k); if (!e || (e.popularity ?? 0) < (c.popularity ?? 0)) m.set(k, c); } return [...m.values()]; }
/** What a person is known for: an actor's billed parts, anyone else's work in their own department, the most noted first. */
export function knownFor(p: Pick<Person, 'dept' | 'cast' | 'crew'>, n = 12): TmdbCard[] {
  const pool = (p.dept ?? 'Acting') === 'Acting' ? dedupeByTitle(p.cast).filter((c) => !isCameoOrGuest(c)) : dedupeByTitle(p.crew.filter((c) => c.department === p.dept));
  return pool.filter((c) => c.name).sort((a, b) => notableScore(b) - notableScore(a)).slice(0, n);
}
/** Their work, films and series apart, newest first (the unreleased at the top). */
export function filmography(p: Pick<Person, 'cast' | 'crew'>): { films: TmdbCard[]; series: TmdbCard[] } {
  const all = dedupeByTitle([...p.cast.filter((c) => !isCameoOrGuest(c)), ...p.crew]).filter((c) => c.name);
  const by = (a: TmdbCard, b: TmdbCard) => (b.year ?? '9999').localeCompare(a.year ?? '9999');
  return { films: all.filter((c) => c.kind === 'movie').sort(by), series: all.filter((c) => c.kind === 'tv').sort(by) };
}
