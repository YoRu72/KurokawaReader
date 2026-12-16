// The release calendar's logic, kept free of the page and the network so it can be tested alone: one kind of item for
// TV episodes, anime episodes and English dubs, each source's answer turned into it for one month, the filter, the days
// grouped, and a sliding pool of workers for looking up many titles a few at a time.
export type CalKind = 'tv' | 'movie' | 'anime' | 'dub';
export type CalFilter = 'all' | CalKind;
export interface CalItem {
  id: string; kind: CalKind; name: string; poster?: string;
  /** When it airs (ms) and its local day (YYYY-MM-DD). */ at: number; day: string;
  season?: number; episode?: number | null; epName?: string; net?: string;
  /** Where a tap goes (a route). */ href: string; mine: boolean;
  /** A film known only by its TMDB id (its page needs the IMDb id, asked for on a tap). */ tmdb?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const localDay = (ms: number): string => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** The month's first and last moment (local time), as ms. */
export const monthSpan = (y: number, m: number): { start: number; end: number } => ({ start: new Date(y, m, 1).getTime(), end: new Date(y, m + 1, 1).getTime() - 1 });
/** Every day of the month as YYYY-MM-DD. */
export const monthDays = (y: number, m: number): string[] => Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => `${y}-${pad(m + 1)}-${pad(i + 1)}`);
export const inMonth = (day: string, y: number, m: number): boolean => day.startsWith(`${y}-${pad(m + 1)}-`);

/** «S01E02», or «S01» when the episode number is unknown. */
export const epHint = (it: Pick<CalItem, 'season' | 'episode'>): string => (it.season == null ? (it.episode != null ? `E${pad(it.episode)}` : '') : `S${pad(it.season)}${it.episode != null ? `E${pad(it.episode)}` : ''}`);

/* ---------- each source's answer ---------- */
export interface MazeShow { id: number; name: string; image?: { medium?: string } | null; externals?: { imdb?: string | null }; network?: { name: string } | null; webChannel?: { name: string } | null }
export interface MazeEp { id: number; season: number; number: number | null; name: string; airstamp: string; show?: MazeShow; _embedded?: { show: MazeShow } }
/** A schedule service's days: shows with an IMDb id only (the catalogue's key), each episode once. */
export function fromMaze(eps: MazeEp[], mine: Set<string>): CalItem[] {
  const seen = new Set<number>(); const out: CalItem[] = [];
  for (const e of eps) {
    const show = e?._embedded?.show ?? e?.show; const imdb = show?.externals?.imdb; const at = Date.parse(e?.airstamp ?? '');
    if (!show || !imdb || !isFinite(at) || seen.has(e.id)) continue; seen.add(e.id);
    out.push({ id: `${imdb}:${e.season}:${e.number ?? 0}`, kind: 'tv', name: show.name, poster: show.image?.medium?.replace(/^http:/, 'https:'), at, day: localDay(at), season: e.season, episode: e.number, epName: e.name || undefined, net: show.webChannel?.name ?? show.network?.name ?? undefined, href: `/tv/series/${imdb}${e.season ? `?s=${e.season}` : ''}`, mine: mine.has(imdb) });
  }
  return out;
}

/** A series' own episodes (the catalogue's page) that come out in the month; the specials' «0×0» left out. */
export function fromSeries(m: { id: string; name: string; poster?: string; videos?: { season: number; episode: number; name?: string; released?: string }[] }, y: number, mo: number): CalItem[] {
  const out: CalItem[] = [];
  for (const v of m.videos ?? []) {
    if (!v || (v.season === 0 && v.episode === 0) || !v.released) continue;
    const at = Date.parse(v.released); if (!isFinite(at)) continue; const day = localDay(at); if (!inMonth(day, y, mo)) continue;
    out.push({ id: `${m.id}:${v.season}:${v.episode}`, kind: 'tv', name: m.name, poster: m.poster, at, day, season: v.season, episode: v.episode, epName: v.name || undefined, href: `/tv/series/${m.id}${v.season ? `?s=${v.season}` : ''}`, mine: true });
  }
  return out;
}

export interface AiringLike { airingAt: number; episode: number; media: { id: number; title: string; cover?: string; isAdult?: boolean; entry?: { status?: string } | null } }
/** Shows on the user's list that count as «theirs»: what they watch, plan, rewatch or paused (not dropped or finished). */
export const listedMine = (status?: string): boolean => !!status && status !== 'DROPPED' && status !== 'COMPLETED';
export function fromAiring(items: AiringLike[], isMine: (id: number, status?: string) => boolean, title: (m: AiringLike['media']) => string = (m) => m.title): CalItem[] {
  const out: CalItem[] = []; const seen = new Set<string>();
  for (const it of items) {
    if (!it?.media || typeof it.airingAt !== 'number') continue; const id = `al:${it.media.id}:${it.episode}`; if (seen.has(id)) continue; seen.add(id);
    const at = it.airingAt * 1000;
    out.push({ id, kind: 'anime', name: title(it.media), poster: it.media.cover, at, day: localDay(at), episode: it.episode, href: `/anime/${it.media.id}`, mine: isMine(it.media.id, it.media.entry?.status) });
  }
  return out;
}

/** One entry of the English dub schedule feed. */
export interface DubEntry { title?: string | null; romaji?: string | null; english?: string | null; episodeDate?: string | null; episodeNumber?: number | null; media?: { media?: { id?: number | null; idMal?: number | null; format?: string | null; isAdult?: boolean | null; title?: { romaji?: string | null; english?: string | null } | null; coverImage?: { extraLarge?: string | null; medium?: string | null } | null } | null } | null }
/** The dub feed's episodes in the month: no films, no adult titles, nothing without an AniList id (a tap opens its page). */
export function fromDub(entries: DubEntry[], y: number, mo: number, isMine: (id: number) => boolean, adult = false): CalItem[] {
  const out: CalItem[] = []; const seen = new Set<string>();
  for (const e of Array.isArray(entries) ? entries : []) {
    const media = e?.media?.media; if (!media || typeof media.id !== 'number') continue;
    if ((media.isAdult && !adult) || media.format === 'MOVIE' || e.episodeNumber == null) continue;
    const at = Date.parse(e.episodeDate ?? ''); if (!isFinite(at)) continue; const day = localDay(at); if (!inMonth(day, y, mo)) continue;
    const id = `dub:${media.id}:${e.episodeNumber}`; if (seen.has(id)) continue; seen.add(id);
    const name = media.title?.english?.trim() || media.title?.romaji?.trim() || e.english?.trim() || e.romaji?.trim() || e.title?.trim() || '?';
    out.push({ id, kind: 'dub', name, poster: media.coverImage?.medium ?? media.coverImage?.extraLarge ?? undefined, at, day, episode: e.episodeNumber, href: `/anime/${media.id}`, mine: isMine(media.id) });
  }
  return out;
}

/** A film list row of TMDB's (discover, upcoming). */
export interface TmdbMovieRow { id: number; title?: string; original_title?: string; poster_path?: string | null; release_date?: string; adult?: boolean }
/** TMDB's films that come out in the month (their release date, a day without a time). */
export function fromTmdbMovies(rows: TmdbMovieRow[], y: number, mo: number): CalItem[] {
  const out: CalItem[] = []; const seen = new Set<number>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const day = (r?.release_date ?? '').slice(0, 10); const name = r?.title || r?.original_title;
    if (!r || typeof r.id !== 'number' || r.adult || !name || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !inMonth(day, y, mo) || seen.has(r.id)) continue; seen.add(r.id);
    const [yy, mm, dd] = day.split('-').map(Number);
    out.push({ id: `tmdb:${r.id}`, kind: 'movie', name, poster: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : undefined, at: new Date(yy, mm - 1, dd, 12).getTime(), day, href: `/tv?tab=search&q=${encodeURIComponent(name)}`, mine: false, tmdb: r.id });
  }
  return out;
}
/** A film of yours (the catalogue's page) when its release date falls in the month. */
export function fromMovieMeta(m: { id: string; name: string; poster?: string; released?: string }, y: number, mo: number): CalItem[] {
  const at = Date.parse(m?.released ?? ''); if (!isFinite(at)) return [];
  // (The catalogue gives the day at midnight UTC: the day itself, not the local day it falls on.)
  const day = (m.released ?? '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !inMonth(day, y, mo)) return [];
  const [yy, mm, dd] = day.split('-').map(Number);
  return [{ id: m.id, kind: 'movie', name: m.name, poster: m.poster, at: new Date(yy, mm - 1, dd, 12).getTime(), day, href: `/tv/movie/${m.id}`, mine: true }];
}
/** Films from both lists, each once: yours kept when TMDB has the same title on the same day. */
export function mergeMovies(mine: CalItem[], all: CalItem[]): CalItem[] {
  const k = (x: CalItem) => `${x.day}|${x.name.trim().toLowerCase()}`; const have = new Set(mine.map(k));
  return [...mine, ...all.filter((x) => !have.has(k(x)))];
}

/* ---------- what is shown ---------- */
/** «All» is TV, films and anime (the dubs are a source of their own, under «Dub»). */
export function applyFilter(items: CalItem[], f: CalFilter, mineOnly: boolean): CalItem[] {
  return items.filter((x) => (f === 'all' ? x.kind !== 'dub' : x.kind === f) && (!mineOnly || x.mine));
}
/** The items by day; within a day, yours first, then by the time they air. */
export function byDay(items: CalItem[]): Map<string, CalItem[]> {
  const out = new Map<string, CalItem[]>(); const seen = new Set<string>();
  for (const x of items) { if (seen.has(x.id)) continue; seen.add(x.id); (out.get(x.day) ?? out.set(x.day, []).get(x.day)!).push(x); }
  for (const xs of out.values()) xs.sort((a, b) => Number(b.mine) - Number(a.mine) || a.at - b.at || a.name.localeCompare(b.name));
  return out;
}

/* ---------- many lookups, a few at a time ---------- */
/** A sliding window: each worker takes the next item as soon as its last one settles; the answers in the items' order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(0, Math.min(limit, items.length)) }, worker));
  return out;
}
/** Calls `fire()` at most every `ms` (the page repainted while lookups come in, not once per answer); `cancel` drops a pending call. */
export function throttled(fire: () => void, ms = 250): { report: () => void; cancel: () => void } {
  let last = 0; let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => { timer = null; last = Date.now(); fire(); };
  return { report: () => { if (timer) return; const wait = ms - (Date.now() - last); if (wait <= 0) run(); else timer = setTimeout(run, wait); }, cancel: () => { if (timer) clearTimeout(timer); timer = null; } };
}
