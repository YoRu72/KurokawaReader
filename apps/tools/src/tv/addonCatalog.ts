// Catalogues and title data from the manifest add-ons the user installed (Settings → Anime): the rows they add to
// Discover, their search, and a title's page when the built-in lookup does not know it. Requests go only to each
// add-on's own address, with nothing sent but `Accept` (no key, no cookie); the manifest address's query string is
// carried onto each. An answer of the wrong shape is no results, never an error. The same address asked twice at
// once is one request; answers are kept a while (a catalogue page 15 minutes, title data 6 hours, 64 at most); at
// most three catalogue requests run at once.
import { request } from '../http';
import { noteHealth } from '../anime/addonHealth';
import { siteFault } from '../siteFault';
import type { ProviderEntry, AddonCatalogDef, AddonResource } from '../anime/providers';
import type { TvMeta, TvKind, TvEpisode } from './cinemeta';
import { advisoryOf, similarOf } from './extras';

export interface Extra { search?: string; genre?: string; skip?: number }
const TIMEOUT = 20000; const PAGE_TTL = 15 * 60000; const META_TTL = 6 * 3600000; const MAX = 64; const LIMIT = 3;

export const serves = (p: ProviderEntry, r: AddonResource): boolean => p.format === 'stremio' && !!p.serves?.includes(r);
/** Whether a catalogue declares an extra in its `extra` list (the name compared without case). */
export const supports = (c: AddonCatalogDef, name: string): boolean => !!c.extra?.some((e) => e.name.toLowerCase() === name.toLowerCase());
/** A catalogue that cannot be listed without something typed or chosen: an extra of its list marked required
 *  (`except` aside). */
export const needsExtra = (c: AddonCatalogDef, except?: string): boolean => !!c.extra?.some((e) => e.isRequired && e.name !== except);
/** A catalogue that takes a search: an extra named exactly `search`, and no other extra required. */
export const searchable = (c: AddonCatalogDef): boolean => !!c.extra?.some((e) => e.name === 'search') && !needsExtra(c, 'search');
/** A row's key: the manifest's own id, the catalogue's type and id. */
export const rowKey = (p: ProviderEntry, c: AddonCatalogDef): string => `${p.id.replace(/^stremio:/, '')}:${c.type}:${c.id}`;

/* ---------- addresses ---------- */
/** An id or an extra's value escaped: UTF-8 bytes, only letters, digits and `-_.~` left as they are. */
export const enc = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** The extras of a catalogue request, in order (search, genre, skip only past 0), values escaped, keys as they are. */
export function extraPart(e?: Extra): string {
  if (!e) return '';
  return [e.search?.trim() ? `search=${enc(e.search)}` : '', e.genre?.trim() ? `genre=${enc(e.genre)}` : '', e.skip && e.skip > 0 ? `skip=${Math.floor(e.skip)}` : ''].filter(Boolean).join('&');
}
/** `{base}/{resource}/{type}/{id}[/{extra}].json` plus the manifest's query string as it is (the type as the add-on
 *  names it, the id escaped); null unless it stays on the add-on's own origin over http(s). */
export function resourceUrl(p: ProviderEntry, resource: AddonResource, type: string, id: string, extra?: Extra): string | null {
  let base: URL; try { base = new URL(p.code); } catch { return null; }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return null;
  const ex = extraPart(extra);
  const u = `${p.code.replace(/\/+$/, '')}/${resource}/${type}/${enc(id)}${ex ? `/${ex}` : ''}.json${p.query ?? ''}`;
  try { return new URL(u).origin === base.origin ? u : null; } catch { return null; }
}

/** A manifest address as typed made whole: trimmed; the add-on link scheme read as https, a bare host given https;
 *  the fragment dropped; trailing slashes off the path; `/manifest.json` added when missing; the query kept. Null
 *  when empty. */
export function normalizeManifestUrl(raw: string): string | null {
  let s = String(raw ?? '').trim(); if (!s) return null;
  if (s.startsWith('http://') || s.startsWith('https://')) { /* as it is */ } else if (s.startsWith('stremio://')) s = `https://${s.slice(10)}`; else s = `https://${s}`;
  s = s.split('#')[0];
  const qi = s.indexOf('?'); const query = qi >= 0 ? s.slice(qi + 1) : ''; let path = (qi >= 0 ? s.slice(0, qi) : s).replace(/\/+$/, '');
  if (!path.endsWith('/manifest.json')) path += '/manifest.json';
  return query ? `${path}?${query}` : path;
}
const looksLikeHost = (h: string) => h.includes('.') || h.toLowerCase() === 'localhost' || /\d/.test(h);

/** A link that adds an add-on: the add-on link scheme (read as https; its host must look like one), the app's own
 *  `kurokawatools://addon?url=<https address>`, or an https address; made whole as a manifest address. Null for
 *  anything else. */
export function addonLink(raw: string): { url: string; host: string } | null {
  let s = String(raw ?? '').trim();
  const own = /^kurokawatools:\/\/addon\/?\?(.*)$/i.exec(s);
  if (own) { s = new URLSearchParams(own[1]).get('url') ?? ''; if (!/^https:\/\//i.test(s.trim())) return null; }
  else if (/^stremio:\/\//i.test(s)) { const rest = s.slice(10); const host = rest.split(/[/?#]/)[0]; if (!rest.trim() || rest.startsWith('/') || !looksLikeHost(host)) return null; s = `https://${rest}`; }
  else if (!/^https:\/\//i.test(s)) return null;
  const n = normalizeManifestUrl(s); if (!n) return null;
  let u: URL; try { u = new URL(n); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.host) return null;
  return { url: n, host: u.host };
}

/* ---------- fetching: kept answers, one request per address at a time, three catalogue requests at once ---------- */
const kept = new Map<string, { at: number; ttl: number; v: unknown }>();
const flying = new Map<string, Promise<unknown>>();
let running = 0; const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= LIMIT) await new Promise<void>((r) => waiting.push(r)); else running++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
}
function put(url: string, v: unknown, ttl: number): void { kept.delete(url); kept.set(url, { at: Date.now(), ttl, v }); while (kept.size > MAX) kept.delete(kept.keys().next().value!); }
/** The answer at `url` as parsed JSON (null when it is not JSON); an HTTP failure or a timeout is thrown. */
export function getJson(p: ProviderEntry, url: string, ttl: number, limited: boolean): Promise<unknown> {
  const had = kept.get(url); if (had && Date.now() - had.at < had.ttl) return Promise.resolve(had.v);
  const fly = flying.get(url); if (fly) return fly;
  const run = async () => {
    const r = await request(url, { timeoutMs: TIMEOUT, headers: { Accept: 'application/json' } });
    if (r.status !== 200) throw await siteFault(r, url, r.status === 429 ? 'too many requests' : `HTTP ${r.status}`);
    try { return JSON.parse(r.body) as unknown; } catch { const e = await siteFault(r, url, ''); if (e.code) throw e; return null; }
  };
  const pr = (limited ? slot(run) : run()).then((v) => { noteHealth(p.id); put(url, v, ttl); return v; }, (e: unknown) => { noteHealth(p.id, e); throw e; }).finally(() => flying.delete(url));
  flying.set(url, pr); return pr;
}
/** Everything kept forgotten (a test, or an add-on changed). */
export function forgetAll(): void { kept.clear(); rowItems.clear(); cameFrom.clear(); }

/* ---------- reading answers ---------- */
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : typeof v === 'string' && v ? [v] : undefined);
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const int = (v: unknown): number | undefined => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Math.trunc(Number(v)));
export const toKind = (type: string): TvKind => (type === 'movie' ? 'movie' : 'series');
const isMeta = (v: unknown): v is Record<string, unknown> => obj(v) && !!str(v.id) && !!str(v.type) && !!str(v.name);
/** The title in an answer: its `meta`, `data.meta`, `data`, or the answer itself (whichever has an id, a type and a name). */
export const unwrapMeta = (j: unknown): Record<string, unknown> | null => { if (!obj(j)) return null; const d = j.data; for (const c of [j.meta, obj(d) ? d.meta : null, d, j]) if (isMeta(c)) return c; return null; };
/** A title's episodes: the videos with an id, a title, and a season or an episode number; a season of 0 or none is the
 *  specials. Ordered by season (the specials last), episode (none last), release, title. */
export function episodesOf(raw: unknown): TvEpisode[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const vs = raw.filter(obj).slice(0, 5000).map((v) => ({ v, se: int(v.season), ep: int(v.episode) ?? int(v.number), title: str(v.title) ?? str(v.name) }))
    .filter((x) => str(x.v.id) && x.title && (x.se !== undefined || x.ep !== undefined))
    .map((x) => ({ id: str(x.v.id)!, season: x.se !== undefined && x.se > 0 ? x.se : 0, epSort: x.ep, episode: x.ep ?? 0, name: x.title!, released: str(x.v.released), thumbnail: str(x.v.thumbnail), overview: str(x.v.overview) ?? str(x.v.description), ...(x.v.rating !== undefined && x.v.rating !== null && String(x.v.rating) ? { rating: String(x.v.rating) } : {}) }));
  const sk = (s: number) => (s > 0 ? s : Number.MAX_SAFE_INTEGER);
  vs.sort((a, b) => sk(a.season) - sk(b.season) || (a.epSort ?? Infinity) - (b.epSort ?? Infinity) || (a.released ?? '').localeCompare(b.released ?? '') || a.name.localeCompare(b.name));
  return vs.map(({ epSort: _e, ...e }) => e);
}
/** One catalogue item or title, in the shape the TV pages use (null without an id, a type and a name). */
export function mapMeta(raw: unknown, addonId: string): TvMeta | null {
  if (!isMeta(raw)) return null; const id = str(raw.id)!; const name = str(raw.name)!; const type = str(raw.type)!;
  const tr = Array.isArray(raw.trailers) ? raw.trailers.filter(obj) : []; const ts = Array.isArray(raw.trailerStreams) ? raw.trailerStreams.filter(obj) : [];
  const rating = typeof raw.imdbRating === 'number' ? String(raw.imdbRating) : str(raw.imdbRating);
  return { id, type: toKind(type), name, poster: str(raw.poster), background: str(raw.background) ?? str(raw.landscapePoster), logo: str(raw.logo), description: str(raw.description), releaseInfo: typeof raw.releaseInfo === 'number' ? String(raw.releaseInfo) : str(raw.releaseInfo), released: str(raw.released),
    imdbRating: rating, genres: strs(raw.genres) ?? strs(raw.genre) ?? [], runtime: str(raw.runtime), cast: strs(raw.cast)?.slice(0, 12), director: strs(raw.director),
    trailer: str(tr[0]?.source) ?? str(ts[0]?.ytId), videos: episodesOf(raw.videos), addon: addonId, addonType: type,
    ...(advisoryOf(raw) ? { advisory: advisoryOf(raw)! } : {}), ...(similarOf(raw, (x) => (isMeta(x) ? mapMeta({ ...x, similar: undefined, recommendations: undefined, related: undefined }, addonId) : null)).length ? { similar: similarOf(raw, (x) => (isMeta(x) ? mapMeta({ ...x, similar: undefined, recommendations: undefined, related: undefined }, addonId) : null)) } : {}) };
}

/* ---------- catalogues ---------- */
// (Each listed catalogue's items as they came, and where each title was seen: «More like this» from what is already here.)
const rowItems = new Map<string, TvMeta[]>(); const cameFrom = new Map<string, string>();
function remember(key: string, ms: TvMeta[]): void {
  const had = rowItems.get(key) ?? []; const ids = new Set(had.map((m) => m.id));
  rowItems.delete(key); rowItems.set(key, [...had, ...ms.filter((m) => !ids.has(m.id))].slice(0, 400)); while (rowItems.size > 24) rowItems.delete(rowItems.keys().next().value!);
  for (const m of ms) cameFrom.set(m.id, key); while (cameFrom.size > 4000) cameFrom.delete(cameFrom.keys().next().value!);
}
async function readPage(p: ProviderEntry, c: AddonCatalogDef, extra: Extra): Promise<{ items: TvMeta[]; raw: number }> {
  if (!serves(p, 'catalog')) return { items: [], raw: 0 };
  const u = resourceUrl(p, 'catalog', c.type, c.id, extra); if (!u) return { items: [], raw: 0 };
  const j = await getJson(p, u, PAGE_TTL, true);
  const metas = obj(j) && Array.isArray(j.metas) ? j.metas : [];
  const seen = new Set<string>(); const items: TvMeta[] = [];
  for (const x of metas.slice(0, 1000)) { const m = mapMeta(x, p.id); if (!m) continue; const k = `${m.addonType}:${m.id}`; if (seen.has(k)) continue; seen.add(k); items.push(m); }
  if (!extra.search) remember(rowKey(p, c), items);
  return { items, raw: metas.length };
}
/** One page of a catalogue: its items with an id, a type and a name, once each (an HTTP failure is thrown; an answer
 *  of the wrong shape is an empty page). */
export async function catalogPage(p: ProviderEntry, c: AddonCatalogDef, extra: Extra = {}): Promise<TvMeta[]> { return (await readPage(p, c, extra)).items; }
/** A catalogue read page by page: each `next()` the titles not seen yet. The next page starts past every item the
 *  last one held; there is one only when the catalogue declares `skip` and the last page held anything; three pages
 *  in a row that add nothing new end it too. */
export function pager(p: ProviderEntry, c: AddonCatalogDef, extra: Extra = {}): { next: () => Promise<TvMeta[]>; readonly done: boolean } {
  let skip = 0; let dup = 0; let done = false; const seen = new Set<string>(); const pages = supports(c, 'skip');
  return {
    get done() { return done; },
    async next() {
      while (!done) {
        const { items, raw } = await readPage(p, c, { ...extra, skip });
        if (!raw) { done = true; break; }
        skip += raw; if (!pages) done = true;
        const fresh = items.filter((m) => !seen.has(`${m.addonType}:${m.id}`)); for (const m of fresh) seen.add(`${m.addonType}:${m.id}`);
        if (fresh.length) { dup = 0; return fresh; }
        if (++dup >= 3) done = true;
      }
      return [];
    },
  };
}
export interface AddonRow { key: string; addon: ProviderEntry; cat: AddonCatalogDef }
/** The rows Discover shows: each catalogue of each enabled add-on with no extra marked required, in the add-ons' and
 *  the manifest's order (a key seen twice: the first), less the rows hidden (an adult add-on's only when adult titles
 *  are allowed). */
export function rowsOf(ps: ProviderEntry[], hidden: string[] = [], adult = false): AddonRow[] {
  const seen = new Set<string>();
  return ps.filter((p) => p.enabled && serves(p, 'catalog') && (adult || !p.hints?.adult))
    .flatMap((p) => (p.catalogs ?? []).filter((c) => !needsExtra(c)).map((cat) => ({ key: rowKey(p, cat), addon: p, cat })))
    .filter((r) => !seen.has(r.key) && !!seen.add(r.key) && !hidden.includes(r.key));
}
async function installed(): Promise<ProviderEntry[]> { const { providers } = await import('../anime/providers'); return (await providers()).filter((p) => p.enabled && p.format === 'stremio'); }
export async function catalogRows(hidden: string[] = [], adult = false): Promise<AddonRow[]> { return rowsOf(await installed(), hidden, adult); }

/** Titles found by the add-on catalogues that take a search, all asked at once, merged in the add-ons' and
 *  catalogues' order (not as they answer), each title once. */
export async function searchAddons(q: string, ps?: ProviderEntry[]): Promise<TvMeta[]> {
  const s = q.trim(); if (!s) return [];
  const list = (ps ?? (await installed())).filter((p) => p.enabled && serves(p, 'catalog'));
  const jobs = list.flatMap((p) => (p.catalogs ?? []).filter(searchable).map((c) => catalogPage(p, c, { search: s }).catch(() => [] as TvMeta[])));
  const out: TvMeta[] = []; const seen = new Set<string>();
  for (const l of await Promise.all(jobs)) for (const m of l) if (!seen.has(m.id)) { seen.add(m.id); out.push(m); }
  return out;
}

/* ---------- title data ---------- */
/** Whether an add-on gives title data for this type and id (its own types and id prefixes, when it names them). */
export function takesId(p: ProviderEntry, type: string, id: string): boolean {
  if (!serves(p, 'meta')) return false; const r = p.metaRes ?? {};
  return !!r.types?.includes(type) && (!r.idPrefixes?.length || r.idPrefixes.some((x) => id.startsWith(x)));
}
/** A title's data from the enabled add-ons that give it for this type and id, asked in their order: the first answer
 *  that reads as a title. Null when none does (`failed`: told of each that could not be asked). */
export async function addonMeta(type: string, id: string, ps?: ProviderEntry[], failed?: (e: unknown) => void): Promise<TvMeta | null> {
  for (const p of (ps ?? (await installed())).filter((x) => x.enabled && takesId(x, type, id))) {
    const u = resourceUrl(p, 'meta', type, id); if (!u) continue;
    try { const j = await getJson(p, u, META_TTL, false); const m = mapMeta(unwrapMeta(j), p.id); if (m) return m; } catch (e) { failed?.(e); /* the next add-on */ }
  }
  return null;
}
/** «More like this»: titles of the catalogue this one was seen in that share a genre with it (only what is here). */
export function similarTo(m: TvMeta, limit = 12): TvMeta[] {
  const key = cameFrom.get(m.id); const g = new Set(m.genres); if (!key || !g.size) return [];
  return (rowItems.get(key) ?? []).filter((x) => x.id !== m.id && x.genres.some((y) => g.has(y))).slice(0, limit);
}
