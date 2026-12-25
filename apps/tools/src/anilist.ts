// AniList for anime: the account (a token taken from AniList's sign-in page or pasted), searching the
// catalogue, an entry's status, progress and score read and written (the reader's tracking, for episodes), the
// season chart and the airing schedule — all from the one GraphQL
// endpoint, through the app's own HTTP so the phone and the desktop are not held back by CORS.
import { request, header } from './http';
import { parseFilename } from './anime/anitomy';
import { getSettings, updateSettings } from './settings';
import { makeQueue, requeue } from './anime/rateQueue';
import { alGenres } from './anime/genres';
import { makeBatcher } from './anime/batcher';
import { db } from './db';
import { animeKept, heldOut } from './library/tagsOut';
import * as mirror from './anime/mirror';
import { MORE_FIELDS } from './anime/showQuery';
import { mergeShown, sameDate } from './anime/entryMerge';
import type { RawDetail } from './anime/alDetail';
import { stale as listStale } from './anime/listCache';
import type { EpPart, Hint, Texts } from './anime/info/types';

const API = 'https://graphql.anilist.co';
// (The user's own covers — anime/covers.ts — read once, lazily, while the first request is on its way (never before
// it: the request is not held for them); an answer waits for them 1.5 s at most, a kept copy a quarter of a second —
// a slow or stuck IndexedDB never holds the first paint.)
let coversP: Promise<void> | null = null;
const coversFirst = (): Promise<void> => (coversP ??= Promise.race([import('./anime/covers').then((m) => m.coversReady()).catch(() => undefined), new Promise<void>((r) => setTimeout(r, 1500))]));
const coversSoon = (): Promise<void> => Promise.race([coversFirst(), new Promise<void>((r) => setTimeout(r, 250))]);
const TOKEN_KEY = 'kt.anilist.token';
const USER_KEY = 'kt.anilist.user';

export type AlStatus = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING';
export const AL_STATUSES: AlStatus[] = ['CURRENT', 'PLANNING', 'COMPLETED', 'PAUSED', 'DROPPED', 'REPEATING'];
export type ScoreFormat = 'POINT_100' | 'POINT_10_DECIMAL' | 'POINT_10' | 'POINT_5' | 'POINT_3';
export type Season = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';
export interface AlUser { id: number; name: string; avatar?: string; scoreFormat: ScoreFormat }
export interface AlDate { year?: number | null; month?: number | null; day?: number | null }
export interface AlEntry { id?: number; status: AlStatus; progress: number; score: number; startedAt?: AlDate; completedAt?: AlDate;
  /** (Profile's entry editor) sent only when set. */ repeat?: number; notes?: string; private?: boolean; hiddenFromStatusLists?: boolean }
export interface Airing { airingAt: number; episode: number }
export interface Anime {
  id: number; idMal?: number;
  title: string; titleRomaji?: string; titleEnglish?: string; titleNative?: string; synonyms: string[];
  cover?: string; banner?: string; color?: string;
  format?: string; status?: string; episodes?: number | null; duration?: number | null;
  season?: Season; seasonYear?: number; startDate?: AlDate; endDate?: AlDate;
  genres: string[]; score?: number; popularity?: number; description?: string; isAdult: boolean; url: string;
  studio?: string; studioId?: number; trailer?: { id: string; site: string; thumbnail?: string };
  nextAiring?: Airing; schedule?: Airing[];
  streaming?: { title: string; url: string; site: string; thumbnail?: string }[];
  links?: { site: string; url: string; type?: string }[];
  relations?: { relation: string; id: number; title: string; format?: string }[];
  entry?: AlEntry;
  sequels?: { id: number; title: string; status: string; onList: boolean }[];
  /** Read from the mirror (no AniList answer yet). */ mirror?: boolean;
  /** A kept copy, from then (ms): what is AniList's now — its list entry above all — may be another. */ kept?: number;
}

export function token(): string { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } }
export function user(): AlUser | null { try { return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as AlUser | null; } catch { return null; } }
export const linked = (): boolean => !!token() && !!user();
export function unlink(): void { try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); localStorage.removeItem(EXPIRED_KEY); } catch { /* private mode */ } window.dispatchEvent(new Event('kt-al-account')); }
// (A sign-in AniList no longer takes: the token let go, but who it was kept — the avatar shows the sign-in as ended and
// asks again (views/aniProfile.ts); the changes waiting to be sent stay queued until then.)
const EXPIRED_KEY = 'kt.anilist.expired';
export function expired(): AlUser | null { try { return JSON.parse(localStorage.getItem(EXPIRED_KEY) ?? 'null') as AlUser | null; } catch { return null; } }
function expire(): void { const u = user(); unlink(); if (u) try { localStorage.setItem(EXPIRED_KEY, JSON.stringify(u)); } catch { /* full */ } window.dispatchEvent(new Event('kt-al-account')); }
/** The sign-in was refused (it ended): what was being sent is kept, not dropped. */
export const isAuth = (e: unknown): boolean => faultKind(e) === 'auth';
/** Where the user signs in: AniList shows the token in the address it ends on when the client's redirect is its pin page. */
/** The sign-in page: the user's own API client, else the app's (see views/anilistLink). */
export function authUrl(): string { const id = getSettings().anilistClientId.trim() || BUILTIN_CLIENT; return `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(id)}&response_type=token`; }
/** The apps' own AniList API client «Kurokawa» (its ID only — public by design for this sign-in; no secret is
 *  used or kept). Its redirect address is AniList's pin page. */
export const BUILTIN_CLIENT = '55772';

const later = (m: string, retryAfter?: number, maybeSent = false, kind?: FaultKind) => Object.assign(new Error(m), { later: true, retryAfter, maybeSent, kind });
const fault = (kind: FaultKind, m: string) => Object.assign(new Error(m), { kind });
/** A request that creates something public failed after it may have reached AniList (a 5xx, a cut connection, a timeout). */
export const maybeSent = (e: unknown): boolean => !!(e as { maybeSent?: boolean })?.maybeSent;
export const isLater = (e: unknown): boolean => !!(e as { later?: boolean })?.later;
/** Seconds AniList asked to wait (its Retry-After) when it still refused after the one wait. */
export const retryAfterOf = (e: unknown): number | undefined => (e as { retryAfter?: number })?.retryAfter;

/** What a request is given by a screen that waits on it: a way to stop (leaving the tab); `quick`: when AniList is
 *  holding requests (a 429), fail at once (kind «busy», limited) instead of waiting — the screen has something else to
 *  show (a kept list, the mirror); `onWait`: told when the request waits in the queue, whatever for (seconds; 0 once it goes on) — the
 *  screens show a quiet «Updating…», never a countdown; `prio`: 0 the user's own action, 1 a screen, 2 background. */
export interface Net { signal?: AbortSignal; onWait?: (secs: number) => void; quick?: boolean; prio?: number; /** Tries at most (a list entry's save: one — refused, it is kept and sent later). */ tries?: number; /** Asked for something read in private: nothing of the answer is written down (manga/catalogue.ts kept). */ quiet?: () => boolean }
/** Why a request failed, in a word the screens say in plain language (none: the catalogue's own message is shown). */
export type FaultKind = 'offline' | 'timeout' | 'cut' | 'busy' | 'server' | 'bad' | 'cancelled' | 'auth';
export const faultKind = (e: unknown): FaultKind | undefined => (e as { kind?: FaultKind })?.kind;
import { isLimited, type Sent } from './anime/rateQueue';
export { isLimited };
/** The answer is waited for this long. */
const BUDGET_MS = 12000;
// (A test hook: the budget scaled down so a stand-in that never answers is not waited on for half a minute.)
/** A wait of the Anime screens, scaled by the same test hook. */
export const scaled = (ms: number): number => Math.max(30, Math.round(ms * ((window as unknown as { __ktAlScale?: number }).__ktAlScale ?? 1)));
const budget = (): number => Math.max(60, scaled(BUDGET_MS));
/** The one queue of every AniList request of the app: under its limit (90 a minute, 30 when it is degraded), two at a
 *  time, the same query asked twice at once sent once, a 429 holding the whole queue for its Retry-After (in the
 *  background) — the cause of the old «asked us to wait» was each screen and each show asking on its own and every
 *  caller retrying by itself, so one busy minute multiplied. (The pace and the burst here only until AniList has said
 *  its limit: its own count is followed from then on — anime/rateQueue.ts. The burst is its lowest limit: requests are
 *  paid for at what AniList counts them, and with less, one Discover asked three times on a bad connection used it up —
 *  the page then waited for the app's own pace, and said that AniList was busy.) */
export const alQueue = makeQueue({ name: 'AniList', perMin: 60, burst: 30, concurrency: 2, maxTries: 4 });
// (What AniList says with every answer: its limit now — X-RateLimit-Limit: 90, or 30 when it is degraded — and how many
// are left of it.)
const pace = (r: { headers: Record<string, string> }, me: Sent): void => { const lim = Number(header(r, 'x-ratelimit-limit')); if (!isFinite(lim) || lim <= 0) return;
  const left = header(r, 'x-ratelimit-remaining'); alQueue.limit(lim, left ? Number(left) : undefined, me); };
/** Ms a screen's request would wait now, whatever holds it: AniList's pause, or its minute that is used up (0: none) —
 *  and no less than the refused one (`e`) was told it would. Every «is AniList holding us» of the screens asks this. */
export const heldFor = (e?: unknown): number => Math.max(alQueue.heldFor(), (e as { waitMs?: number } | undefined)?.waitMs ?? 0);
/** What AniList counts a query as: every field at its top is a request of its own (five aliased pages take five of the
 *  thirty a minute — measured), so a page of many aliases is paid for as that many. A fragment is only words written
 *  once: its fields are inside the ones that use it. */
export function queryCost(query: string): number {
  let depth = 0, par = 0, n = 0, word = false;
  for (const c of query.replace(/\bfragment\s[^]*$/, '')) {
    if (c === '(') { par++; continue; } if (c === ')') { par--; continue; } if (par) continue;
    if (c === '{') { depth++; word = false; continue; } if (c === '}') { depth--; word = false; continue; }
    if (depth !== 1) continue;
    if (/[A-Za-z0-9_]/.test(c)) { if (!word) { word = true; n++; } } else { word = false; if (c === ':') n--; }
  }
  return Math.max(1, n);
}
/** One POST with the time budget. */
function post(headers: Record<string, string>, body: string, creates: boolean): Promise<Awaited<ReturnType<typeof request>>> {
  return request(API, { method: 'POST', headers, body, timeoutMs: budget() }).catch((e) => {
    const m = String((e as Error)?.message ?? e);
    throw later(m, undefined, creates, navigator.onLine === false ? 'offline' : /time(d)?[\s_-]?out|abort/i.test(`${(e as Error)?.name ?? ''} ${m}`) ? 'timeout' : 'cut');
  });
}
/** One GraphQL call, through the queue. `creates`: a mutation that makes something public (a new activity, a new
 *  review) — never sent twice by itself: a 5xx or a lost answer is reported as «may have been sent» (a 429, refused
 *  before any work, goes back in the queue). A lost answer or a 5xx of anything else is tried once more, in the queue. */
export async function gql<T>(query: string, variables: Record<string, unknown> = {}, auth = true, creates = false, net?: Net): Promise<T> {
  const cv = coversFirst();
  const mutation = /^\s*mutation/.test(query);
  const tk = token(); const key = mutation ? null : `${auth && tk ? tk.slice(-12) : ''}|${query}|${JSON.stringify(variables)}`;
  let tries = 0;
  const once = async (me: Sent): Promise<T> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    const tk2 = token(); if (auth && tk2) headers.Authorization = `Bearer ${tk2}`;
    let r: Awaited<ReturnType<typeof request>>;
    try { r = await post(headers, JSON.stringify({ query, variables }), creates); }
    // (A cut connection is tried once more; a time-out is not — it has already cost the whole budget, and the screen
    // has its kept copy or the mirror to show meanwhile.)
    catch (e) { const k = faultKind(e); me.lost = k === 'cut' || k === 'offline'; if (!creates && k === 'cut' && tries++ < 1) throw requeue(e as Error); throw e; }
    const ra = Number(header(r, 'retry-after')); pace(r, me);
    if (r.status === 429) { alQueue.setRate(25); alQueue.pause(Math.min(120, isFinite(ra) && ra > 0 ? ra : 60) * 1000); throw requeue(later('AniList: busy', ra || 60, false, 'busy')); }
    if ((r.status >= 500 || r.status === 0) && !creates && tries++ < 1) throw requeue(later(`AniList: HTTP ${r.status}`, undefined, false, 'server'));
    const busy = r.status >= 500 || r.status === 0;
    const lost = creates && busy;
    const kind: FaultKind = busy ? 'server' : 'bad';
    let json: { data?: T; errors?: { message: string; status?: number }[] } | null = null;
    try { json = JSON.parse(r.body); } catch { throw busy ? later(`AniList: HTTP ${r.status}`, undefined, lost, kind) : fault('bad', `AniList: HTTP ${r.status}`); }
    if (!json || typeof json !== 'object') throw busy ? later(`AniList: HTTP ${r.status}`, undefined, lost, kind) : fault('bad', `AniList: HTTP ${r.status}`);
    if (json.errors?.length) {
      const e = json.errors[0];
      if (e.status === 429) { const s = isFinite(ra) && ra > 0 ? ra : 60; alQueue.pause(Math.min(120, s) * 1000); throw requeue(later('AniList: busy', s, false, 'busy')); }
      if (auth && tk2 && ((e.status === 400 && /invalid token|unauthorized/i.test(e.message)) || r.status === 401)) { expire(); throw fault('auth', e.message); }
      throw busy || (e.status ?? 0) >= 500 ? later(e.message, undefined, lost, 'server') : Object.assign(new Error(e.message), { own: e.status ?? r.status });
    }
    if (r.status >= 400) throw busy ? later(`AniList: HTTP ${r.status}`, undefined, lost, kind) : fault('bad', `AniList: HTTP ${r.status}`);
    // (A 200 without data — an empty or foreign page in place of the answer — is no answer.)
    if (json.data === undefined || json.data === null) throw fault('bad', 'AniList: no data');
    return json.data;
  };
  // (A change the user makes goes first, past a pause (rateQueue). A post waits out one 429, then its sheet says when to
  // try again; a list entry's save is tried once — refused, it is kept and sent by itself once AniList is free
  // (saveOrQueue): he is told so at once, never left waiting in silence.)
  const v = await alQueue.run<T>(key, once, { signal: net?.signal, quick: net?.quick, prio: net?.prio ?? (mutation ? 0 : 1), maxTries: net?.tries ?? (mutation ? 2 : undefined), cost: queryCost(query), onWait: secs(net) }); await cv; return v;
}
/** A screen's onWait (seconds) as the queue tells it (ms). */
const secs = (net?: Net): ((ms: number) => void) | undefined => (net?.onWait ? (ms) => net.onWait!(Math.ceil(ms / 1000)) : undefined);

/** Signs in with a token: the account read through the same queue (a busy AniList is waited out quietly, never an error
 *  of its own); only a real refusal (a bad token) unlinks. */
export async function link(tk: string, net?: Net): Promise<AlUser> {
  const clean = tk.trim().replace(/^Bearer\s+/i, ''); if (!clean) throw new Error('empty');
  try { localStorage.setItem(TOKEN_KEY, clean); } catch { /* private mode */ }
  try {
    const d = await gql<{ Viewer: { id: number; name: string; avatar?: { medium?: string }; mediaListOptions?: { scoreFormat?: ScoreFormat } } }>('query { Viewer { id name avatar { medium } mediaListOptions { scoreFormat } } }', {}, true, false, { ...net, prio: 0 });
    const u: AlUser = { id: d.Viewer.id, name: d.Viewer.name, avatar: d.Viewer.avatar?.medium, scoreFormat: d.Viewer.mediaListOptions?.scoreFormat ?? 'POINT_10' };
    localStorage.setItem(USER_KEY, JSON.stringify(u)); try { localStorage.removeItem(EXPIRED_KEY); } catch { /* none */ }
    window.dispatchEvent(new Event('kt-al-account')); window.setTimeout(() => { void flushPending(); void import('./anime/alProfile').then((m) => m.flushOps()).catch(() => undefined); }, 0);
    return u;
  } catch (e) { if (!isLater(e) && faultKind(e) !== 'cancelled') unlink(); else if (!user()) { try { localStorage.removeItem(TOKEN_KEY); } catch { /* none */ } } throw e; }
}


/* ---------- AniList and the mirror together (Settings → Anime → Catalogue source) ---------- */
/** One answer from the source chosen. Automatic: AniList asked without waiting on a pause (a 429 holds it in the
 *  background); the mirror asked only when it can help — AniList is held, has failed, or has not answered within a
 *  short budget (MIRROR_AFTER_MS) —, never on every open; its answer painted (`part`) and AniList's merged over it when
 *  it comes. With a kept copy on screen (`have`) the mirror is not asked: the copy is AniList's own and better; AniList
 *  is then waited for, quietly. AniList only: AniList waited for, quietly. Mirror only: the mirror. `mirrorSeed`: the
 *  mirror's last answer for the same list, merged again when AniList answers, so a gap it filled stays filled. */
export interface HybridNet extends Net { /** (A show's page) its further facts asked for with it — moreOf. */ whole?: boolean; /** What `part` just painted is a kept copy. */ onKept?: () => void; part?: (v: never) => void; onSource?: (s: 'anilist' | 'mirror') => void; have?: boolean; mirrorSeed?: unknown }
const fallsBack = (e: unknown): boolean => { const k = faultKind(e); return k === 'busy' || k === 'server' || k === 'timeout' || k === 'cut' || isLater(e); };
const nothing = (v: unknown): boolean => { const xs = Array.isArray(v) ? v : (v as { media?: unknown } | null)?.media; return Array.isArray(xs) && !xs.length; };
/** How long AniList is given before the mirror is asked beside it (ms). */
export const MIRROR_AFTER_MS = 1500;
export async function hybrid<T>(o: { al: (net: Net) => Promise<T>; mi?: ((signal?: AbortSignal) => Promise<T>) | null; merge?: (a: T, m: T | null) => T; net?: HybridNet }): Promise<T> {
  const net = o.net ?? {}; const part = net.part as ((v: T) => void) | undefined;
  const cv = coversFirst();
  const mode = o.mi ? mirror.sourceMode() : 'anilist';
  if (mode === 'mirror') { const v = await o.mi!(net.signal); await cv; net.onSource?.('mirror'); return v; }
  if (mode === 'anilist') { const v = await o.al(net); net.onSource?.('anilist'); return v; }
  let alDone = false; let mv: T | null = (net.mirrorSeed as T | undefined) ?? null; let miP: Promise<T | null> | null = null; let tm = 0;
  // (A list with nothing in it is not the mirror's answer: shown, it said «no results» for half a minute while AniList had some.)
  const startMi = () => (miP ??= o.mi!(net.signal).then((v) => { if (nothing(v)) return null; mv = v; if (!alDone && part) { try { part(v); net.onSource?.('mirror'); } catch { /* the screen's */ } } return v; }, () => null));
  if (!net.have) { if (heldFor() > MIRROR_AFTER_MS) void startMi(); else tm = window.setTimeout(() => { if (!alDone) void startMi(); }, scaled(MIRROR_AFTER_MS)); }
  try { const a = await o.al({ ...net, quick: true }); alDone = true; window.clearTimeout(tm); net.onSource?.('anilist'); return o.merge ? o.merge(a, mv) : a; }
  catch (e) {
    window.clearTimeout(tm);
    // (Offline the mirror is no nearer: waited for, it kept the reason — and the asking again once back online — for later.)
    if (faultKind(e) === 'cancelled' || faultKind(e) === 'offline' || !fallsBack(e)) throw e;
    if (!net.have) { const m = await startMi(); if (m !== null) { net.onSource?.('mirror'); return m; } }
    if (heldFor() > 0 || isLimited(e)) { const a = await o.al({ ...net, quick: false }); alDone = true; net.onSource?.('anilist'); return o.merge ? o.merge(a, mv) : a; }
    throw e;
  }
}

/* ---------- media ---------- */
const strip = (html?: string | null) => (html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
type RawEntry = { id: number; status: AlStatus; progress: number; score: number; startedAt?: AlDate; completedAt?: AlDate } | null;
/** A cover's colour as a calm backdrop: the warm yellow / orange / amber range (hue 25-65) is not used by the app's design, so its saturation is cut to a fifth. */
export function calmTint(c?: string | null): string | undefined {
  const m = c ? /^#?([0-9a-f]{6})$/i.exec(c.trim()) : null; if (!m) return c ?? undefined;
  const n = parseInt(m[1], 16); const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return c!;
  let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh = (hh * 60 + 360) % 360;
  const l = (mx + mn) / 2; const sat = d / (1 - Math.abs(2 * l - 1));
  if (hh < 20 || hh > 70 || sat <= 0.35) return c!;
  return `hsl(${Math.round(hh)} ${Math.round(sat * 20)}% ${Math.round(Math.min(l, 0.45) * 100)}%)`;
}
type Raw = { id: number; idMal?: number; title: { romaji?: string; english?: string; native?: string; userPreferred?: string }; synonyms?: string[]; coverImage?: { large?: string; extraLarge?: string; color?: string }; bannerImage?: string; format?: string; status?: string; episodes?: number | null; duration?: number | null; season?: Season; seasonYear?: number; startDate?: AlDate; endDate?: AlDate; genres?: string[]; averageScore?: number; popularity?: number; description?: string; isAdult?: boolean; siteUrl: string; studios?: { nodes: { id?: number; name: string }[] }; trailer?: { id: string; site: string; thumbnail?: string } | null; nextAiringEpisode?: Airing | null; airingSchedule?: { nodes: Airing[] }; streamingEpisodes?: { title: string; url: string; site: string; thumbnail?: string }[]; externalLinks?: { site: string; url: string; type?: string }[]; relations?: { edges: { relationType: string; node: { id: number; title: { userPreferred?: string; romaji?: string }; format?: string } }[] }; mediaListEntry?: RawEntry };
const entryOf = (e?: RawEntry): AlEntry | undefined => (e ? { id: e.id, status: e.status, progress: e.progress, score: e.score, startedAt: e.startedAt, completedAt: e.completedAt } : undefined);
/** The title shown: the user's AniList preference when linked, else English, then romaji. */
const pick = (m: Raw) => m.title?.userPreferred || m.title?.english || m.title?.romaji || m.title?.native || '';
const toAnime = (m: Raw): Anime => (mirror.learn(m.id, m.idMal), {
  id: m.id, idMal: m.idMal ?? undefined, title: pick(m), titleRomaji: m.title?.romaji ?? undefined, titleEnglish: m.title?.english ?? undefined, titleNative: m.title?.native ?? undefined, synonyms: Array.isArray(m.synonyms) ? m.synonyms : [],
  cover: m.coverImage?.extraLarge ?? m.coverImage?.large, banner: m.bannerImage ?? undefined, color: calmTint(m.coverImage?.color),
  format: m.format, status: m.status, episodes: m.episodes, duration: m.duration, season: m.season, seasonYear: m.seasonYear, startDate: m.startDate, endDate: m.endDate,
  genres: Array.isArray(m.genres) ? m.genres : [], score: m.averageScore, popularity: m.popularity, description: strip(m.description), isAdult: !!m.isAdult, url: m.siteUrl ?? `https://anilist.co/anime/${m.id}`,
  studio: m.studios?.nodes?.[0]?.name, studioId: m.studios?.nodes?.[0]?.id, trailer: m.trailer ?? undefined, nextAiring: m.nextAiringEpisode ?? undefined, schedule: m.airingSchedule?.nodes,
  streaming: m.streamingEpisodes, links: m.externalLinks, relations: m.relations?.edges?.filter((e) => e?.node).map((e) => ({ relation: e.relationType, id: e.node.id, title: e.node.title?.userPreferred || e.node.title?.romaji || '', format: e.node.format })), entry: entryOf(m.mediaListEntry),
});
/** Many answers made into shows: one that cannot be (nothing in its place, no id) is left out and the rest kept — one odd
 *  entry never blanks a list. */
export const toAnimes = (raws: (Raw | null | undefined)[] | null | undefined, per: (m: Raw) => Anime = toAnime): Anime[] => {
  const out: Anime[] = []; if (!Array.isArray(raws)) return out;
  for (const m of raws) { if (!m || typeof m !== 'object' || typeof m.id !== 'number') continue; try { out.push(per(m)); } catch { /* left out */ } }
  return out;
};
export const CARD = 'id idMal title { romaji english native userPreferred } synonyms coverImage { large extraLarge color } format status episodes season seasonYear startDate { year month day } genres averageScore popularity isAdult siteUrl nextAiringEpisode { airingAt episode } mediaListEntry { id status progress score startedAt { year month day } completedAt { year month day } }';
const PAGE = `${CARD} duration endDate { year month day } bannerImage description(asHtml: false) studios(isMain: true) { nodes { id name } } trailer { id site thumbnail } airingSchedule(perPage: 50) { nodes { airingAt episode } } streamingEpisodes { title url site thumbnail } externalLinks { site url type }`;
const FULL = `${PAGE} relations { edges { relationType(version: 2) node { id title { userPreferred romaji } format } } }`;

export async function search(q: string, opts: { adult?: boolean; page?: number } = {}): Promise<Anime[]> {
  const d = await gql<{ Page: { media: Raw[] } }>(`query ($q: String, $page: Int, $adult: Boolean) { Page(page: $page, perPage: 20) { media(search: $q, type: ANIME, sort: SEARCH_MATCH, isAdult: $adult) { ${CARD} } } }`, { q, page: opts.page ?? 1, adult: opts.adult ? undefined : false });
  return toAnimes(d.Page?.media);
}
/** AniList's search with its filters: words, genres, tags (all must match; some can be
 *  left out), format, status, season and year, sort — any of them alone browses by it. Answers are kept a few
 *  minutes, so going back and forth costs no request. */
export interface SearchFilters { q?: string; genres?: string[]; tags?: string[]; notTags?: string[]; /** Lowest rank (percent) a tag must have on a show to count; unset = the usual 18. */ minTagRank?: number; /** The filters sheet's switch: tags AniList marks as spoilers are not listed (unset = hidden). */ hideSpoilers?: boolean; formats?: string[]; status?: string; season?: Season; year?: number; sort?: string; minScore?: number; adult?: boolean; onList?: boolean; /** A decade or span of years (first and last year). */ from?: number; to?: number;
  /** Studios: the works of any of them (their own productions), the other filters applied to those. */ studios?: { id: number; name: string }[] }
const searchCache = new Map<string, { at: number; v: { media: Anime[]; hasNext: boolean; used?: string } }>();
/** Other ways to put what was typed, for when it finds nothing: a release's file name read for its title; «season 2»,
 *  «2nd season», «part 2», «S2», an episode and a year dropped; punctuation made spaces; then the first words only. */
export const queryVariants = (q: string): string[] => { const v = otherWords(q); return [...v.clean, ...v.short].slice(0, 4); };
function otherWords(q: string): { clean: string[]; short: string[] } {
  const out: string[] = []; const add = (x: string) => { const y = x.replace(/\s+/g, ' ').trim(); if (y.length >= 2 && y !== q && !out.includes(y)) out.push(y); };
  if (/[[\]_]|\.(mkv|mp4|avi|webm|torrent)$|\b(1080|720|480)p\b/i.test(q)) add(parseFilename(q).title);
  const plain = q.replace(/\b(?:season|cour|part)\s*\d+\b|\b\d+(?:st|nd|rd|th)\s+(?:season|cour)\b|\bS\d{1,2}(?:E\d{1,3})?\b|\b(?:ep(?:isode)?\.?)\s*\d+\b|\(?\b(?:19|20)\d\d\b\)?/gi, ' ');
  add(plain); const words = plain.replace(/[:\-–—!?,.~'’"“”]+/g, ' ').replace(/\s+/g, ' ').trim(); add(words); const n = out.length;
  const w = words.split(' '); if (w.length > 2) add(w.slice(0, -1).join(' ')); if (w.length > 3) add(w.slice(0, 3).join(' '));
  return { clean: out.slice(0, n), short: out.slice(n) };
}
/** MyAnimeList's ids for the words (the start of a word is enough), best first — from the mirror, which is given three
 *  seconds: its own limit is twelve, and a search stood still that long behind it. */
async function byPrefix(q: string, adult: boolean, signal?: AbortSignal): Promise<number[]> {
  const c = new AbortController(); const stop = () => c.abort(); const tm = setTimeout(stop, scaled(3000)); signal?.addEventListener('abort', stop, { once: true });
  try { return await mirror.idsFor(q, adult, c.signal); } finally { clearTimeout(tm); signal?.removeEventListener('abort', stop); }
}
export interface SearchPage { media: Anime[]; hasNext: boolean; used?: string }
/** `net.part`: what is there already — the mirror's answer while AniList is slow, the first shows found while more are
 *  looked for. `miPage`: the mirror's page to ask in AniList's stead (its pages hold 25 shows, AniList's 50). */
export async function searchBy(f: SearchFilters, page = 1, net?: HybridNet, miPage = page * 2 - 1): Promise<SearchPage> {
  // (Words, a format, a status, a sort and a lowest score: the mirror can answer those too.)
  const plain = !f.genres?.length && !f.tags?.length && !f.notTags?.length && !f.studios?.length && !f.season && !f.year && !f.from && f.onList === undefined && (f.formats?.length ?? 0) <= 1;
  // (AniList's own first shows are up: the mirror's page is not put over them.)
  let first = false; const paint = net?.part as ((v: SearchPage) => void) | undefined; const part = paint && ((v: SearchPage) => { first = true; net?.onSource?.('anilist'); paint(v); });
  return hybrid({ al: (n) => searchAl(f, page, n, part), mi: plain ? (sig) => (first ? Promise.reject(fault('cancelled', 'cancelled')) : mirror.search(f, miPage, sig).then((r) => (r ? { ...r, media: animeKept(r.media) } : r))) : null, merge: (a, m) => ({ ...a, media: mirror.mergeList(a.media, m?.media) }), net });
}
async function searchAl(f: SearchFilters, page: number, net?: Net, part?: (v: SearchPage) => void): Promise<SearchPage> {
  // (A genre only the mirror's catalogue knows by that name finds nothing on AniList: sent under AniList's own name.)
  const genres = f.genres?.length ? alGenres(f.genres) : []; if (genres.length < (f.genres?.length ?? 0) && !genres.length) genres.push(...f.genres!);
  const v: Record<string, unknown> = { page, adult: f.adult ? undefined : false, sort: [f.sort || (f.q ? 'SEARCH_MATCH' : 'POPULARITY_DESC')] };
  if (f.q?.trim()) v.q = f.q.trim(); if (genres.length) v.genres = genres; if (f.tags?.length) v.tags = f.tags;
  // (What is always left out, unless this search asks for it by name; of the reader's own list nothing is.)
  const own = f.onList === true, notTags = [...new Set([...(f.notTags ?? []), ...(own ? [] : heldOut('tags', f.tags))])], notGenres = own ? [] : heldOut('anime', f.genres).flatMap((g) => [...new Set([g, ...alGenres([g])])]); if (notTags.length) v.notTags = notTags; if (notGenres.length) v.notGenres = notGenres;
  // (0 — «Any» — is sent too: left out, AniList takes 18 by itself and the shows a tag fits a little are missing.)
  if (f.tags?.length || notTags.length) v.minTagRank = f.minTagRank ?? 18;
  if (f.formats?.length) v.formats = f.formats; if (f.status) v.status = f.status; if (f.season) v.season = f.season; if (f.year) v.year = f.year; if (f.minScore) v.minScore = f.minScore; if (f.onList !== undefined) v.onList = f.onList;
  if (f.from) v.from = f.from * 10000; if (f.to) v.to = (f.to + 1) * 10000;
  // (AniList's search has no studio filter: the studios' works asked for once, by id, and the search kept to them —
  // so the genres, tags, sort and the rest still work on AniList's side.)
  if (f.studios?.length) { const ids = [...new Set((await Promise.all(f.studios.map((s) => studioIds(s.id, net)))).flat())]; if (!ids.length) return { media: [], hasNext: false }; v.ids = ids; }
  const key = JSON.stringify({ ...v, u: user()?.id ?? 0 }); const had = searchCache.get(key); if (had && Date.now() - had.at < 5 * 60000) return had.v;
  const ask = (vars: Record<string, unknown>) => gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: Raw[] } }>(`query ($q: String, $page: Int, $adult: Boolean, $genres: [String], $tags: [String], $notTags: [String], $notGenres: [String], $minTagRank: Int, $formats: [MediaFormat], $status: MediaStatus, $season: MediaSeason, $year: Int, $sort: [MediaSort], $minScore: Int, $onList: Boolean, $from: FuzzyDateInt, $to: FuzzyDateInt, $ids: [Int], $mal: [Int]) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(search: $q, id_in: $ids, idMal_in: $mal, type: ANIME, isAdult: $adult, genre_in: $genres, genre_not_in: $notGenres, tag_in: $tags, tag_not_in: $notTags, minimumTagRank: $minTagRank, format_in: $formats, status: $status, season: $season, seasonYear: $year, sort: $sort, averageScore_greater: $minScore, onList: $onList, startDate_greater: $from, startDate_lesser: $to) { ${CARD} } } }`, vars, true, false, net);
  let d = await ask(v); let used: string | undefined; d.Page.media = Array.isArray(d.Page.media) ? d.Page.media : [];
  // (Nothing for the words as typed — a file's name, «Season 2», a subtitle —: the same search with the words cleaned up;
  // the results say which words found them. Each is one of AniList's thirty requests a minute, so no more are sent than it
  // takes, and the words shortened — a typo's last word — only when the mirror finds nothing either.)
  const words = String(v.q ?? ''); const arabic = /[\u0621-\u064a]{2}/.test(words);
  // (Arabic letters: AniList finds only the shows whose other names hold them; those the app's own table of Arabic titles
  // names are asked for by number, and stand first when nothing was found by the words.)
  if (page === 1 && arabic && !f.studios?.length) {
    const have = new Set(d.Page.media.map((m) => m.id)); const all = await import('./anime/info/titles').then((T) => T.idsByArabic(words)).catch(() => [] as number[]); const ids = all.filter((x) => !have.has(x));
    const more = ids.length ? await ask({ ...v, q: undefined, sort: undefined, ids }).then((r) => r.Page.media ?? []).catch((e) => { if (net?.signal?.aborted || !have.size) throw e; return [] as Raw[]; }) : [];
    if (more.length) { const at = (m: Raw) => all.indexOf(m.id) + 1 || 1e6; used = undefined; d = { Page: { ...d.Page, media: [...d.Page.media, ...more].sort((a, b) => at(a) - at(b)) } }; }
  }
  const other = page === 1 && v.q && !d.Page.media.length ? otherWords(words) : null;
  const tries = async (qs: string[]) => { for (const q of qs) { const r = await ask({ ...v, q }); if (r.Page.media?.length) { d = r; used = q; return; } } };
  if (other) await tries(other.clean.slice(0, 2));
  // (Still little — a word not finished yet, «Grot» for «Grotesqque»: AniList finds whole words only —: MyAnimeList's
  // search, which matches the start of words, through a public mirror API, its shows then read from AniList in MyAnimeList's
  // order. What was found is shown meanwhile.)
  if (page === 1 && v.q && d.Page.media.length < 3 && words.length >= 3 && !arabic) {
    if (d.Page.media.length) part?.({ media: toAnimes(d.Page.media), hasNext: false, used });
    const more = await byPrefix(words, !!f.adult, net?.signal).then((mal) => (mal.length ? ask({ ...v, q: undefined, sort: undefined, mal }).then((r) => r.Page.media.sort((a, b) => mal.indexOf(a.idMal ?? 0) - mal.indexOf(b.idMal ?? 0))) : [])).catch((e) => { if (net?.signal?.aborted) throw e; return [] as Raw[]; });
    const seen = new Set(d.Page.media.map((m) => m.id)); d = { Page: { ...d.Page, media: [...d.Page.media, ...more.filter((m) => !seen.has(m.id))] } }; if (more.length) used = undefined;
  }
  if (other && !d.Page.media.length) await tries(other.short.slice(0, 2));
  // (AniList gives the first 5000 of any list and refuses the page after them, though it says there is one.)
  const out = { media: toAnimes(d.Page.media), hasNext: !!d.Page.pageInfo?.hasNextPage && page < 100, used };
  searchCache.set(key, { at: Date.now(), v: out }); if (searchCache.size > 60) searchCache.delete(searchCache.keys().next().value!);
  return out;
}
/** Several shows at once (the library's covers). */
export async function mediaMany(ids: number[], net?: Net): Promise<Anime[]> {
  const out: Anime[] = [];
  for (let i = 0; i < ids.length; i += 50) { const d = await gql<{ Page: { media: Raw[] } }>(`query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${CARD} relations { edges { relationType(version: 2) node { id type status format title { userPreferred romaji } mediaListEntry { status } } } } } } }`, { ids: ids.slice(i, i + 50) }, true, false, net); out.push(...toAnimes(d.Page?.media, (m) => { const a = toAnime(m); a.sequels = ((m as unknown as { relations?: { edges: { relationType: string; node: { id: number; type: string; status: string; format?: string; title: { userPreferred?: string; romaji?: string }; mediaListEntry?: { status: string } | null } }[] } }).relations?.edges ?? []).filter((e) => e.relationType === 'SEQUEL' && e.node.type === 'ANIME').map((e) => ({ id: e.node.id, title: e.node.title?.userPreferred || e.node.title?.romaji || '', status: e.node.status, onList: !!e.node.mediaListEntry })); return a; })); }
  return out;
}
/** Finished shows whose sequel you have not started («missed sequels»): the sequels, released or airing. */
export async function missedSequels(net?: Net): Promise<{ from: Anime; sequel: { id: number; title: string; status: string } }[]> {
  const u = user(); if (!u) return [];
  const d = await gql<{ MediaListCollection: { lists: { entries: { media: { id: number } }[] }[] } }>('query ($user: Int) { MediaListCollection(userId: $user, type: ANIME, status_in: [COMPLETED]) { lists { entries { media { id } } } } }', { user: u.id }, true, false, net);
  const ids = [...new Set((d.MediaListCollection?.lists ?? []).flatMap((l) => (l?.entries ?? []).map((e) => e?.media?.id).filter((x): x is number => typeof x === 'number')))];
  const shows = await mediaMany(ids.slice(0, 300), net);
  const out: { from: Anime; sequel: { id: number; title: string; status: string } }[] = []; const seen = new Set<number>();
  for (const a of shows) for (const s of a.sequels ?? []) if (!s.onList && s.status !== 'NOT_YET_RELEASED' && s.status !== 'CANCELLED' && !seen.has(s.id)) { seen.add(s.id); out.push({ from: a, sequel: s }); }
  return out;
}
export interface AlTag { name: string; category: string; description?: string; isAdult: boolean; isGeneralSpoiler?: boolean; isMediaSpoiler?: boolean }
let tagsP: Promise<{ genres: string[]; tags: AlTag[] }> | null = null;
/** AniList's genres and tags (kept for the session, and a week on the device). */
export function genresAndTags(): Promise<{ genres: string[]; tags: AlTag[] }> {
  tagsP ??= (async () => {
    type Kept = { at: number; genres: string[]; tags: AlTag[] };
    const old = ((): Kept | null => { try { const c = JSON.parse(localStorage.getItem('kt.al.tags') ?? 'null') as Kept | null; return c && c.tags.length && 'isMediaSpoiler' in c.tags[0] ? c : null; } catch { return null; } })();
    if (old && Date.now() - old.at < 7 * 86400000) return old;
    try {
      const d = await gql<{ GenreCollection: string[]; MediaTagCollection: AlTag[] }>('query { GenreCollection MediaTagCollection { name category description isAdult isGeneralSpoiler isMediaSpoiler } }', {}, false);
      const v = { genres: d.GenreCollection.filter((g) => g !== 'Hentai'), tags: d.MediaTagCollection };
      try { localStorage.setItem('kt.al.tags', JSON.stringify({ at: Date.now(), ...v })); } catch { /* full */ }
      return v;
    } catch (e) { if (!old) throw e; tagsP = null; return old; }   // (last week's list is as good; asked again the next time)
  })().catch((e) => { tagsP = null; throw e; });
  return tagsP;
}
/* A show's page: kept on the device (ten minutes fresh; an older copy is still shown when AniList cannot answer), the
 * same show asked by several parts of the app at once one request, and several shows asked together one request
 * (id_in, five at a time). */
const MEDIA_TTL = 10 * 60000;
const mediaMem = new Map<number, { at: number; v: Anime; u?: number }>();
// (A kept page carries whose list entry is in it: kept for another account or before signing out, its entry is taken off
// and AniList asked again.)
const uidNow = (): number => user()?.id ?? 0;
async function keptMedia(id: number): Promise<{ at: number; v: Anime } | undefined> {
  // (Handed out as a copy: a page writes the entry it shows into what it was given.)
  const own = (d: { at: number; v: Anime; u?: number }) => ((d.u ?? -1) === uidNow() ? { at: d.at, v: withKept({ ...d.v, kept: d.at }) } : { at: 0, v: { ...d.v, entry: undefined, kept: d.at } });
  const m = mediaMem.get(id); if (m) return own(m);
  try { const d = await Promise.race([db.getMeta<{ at: number; v: Anime; u?: number }>(`alm:${id}`), new Promise<undefined>((r) => setTimeout(r, 300))]); if (d && typeof d.at === 'number' && d.v) { mediaMem.set(id, d); return own(d); } } catch { /* none */ }
  return undefined;
}
function keepMedia(a: Anime): void { const e = { at: Date.now(), v: a, u: uidNow() }; mediaMem.set(a.id, e); if (mediaMem.size > 200) mediaMem.delete(mediaMem.keys().next().value!); void db.setMeta(`alm:${a.id}`, e).catch(() => undefined); }
// (Its entry changed here: written into the kept page, which stays to be shown at once the next time.)
const entryMem = new Map<number, { at: number; entry?: AlEntry }>();
function keepEntry(id: number, entry: AlEntry | undefined): void {
  entryMem.set(id, { at: Date.now(), entry }); if (entryMem.size > 300) entryMem.delete(entryMem.keys().next().value!);
  const put = (d: { at: number; v: Anime; u?: number }) => { const e = { ...d, v: { ...d.v, entry }, u: uidNow() }; mediaMem.set(id, e); void db.setMeta(`alm:${id}`, e).catch(() => undefined); };
  const m = mediaMem.get(id); if (m) put(m); else void db.getMeta<{ at: number; v: Anime; u?: number }>(`alm:${id}`).then((d) => { if (d?.v && !mediaMem.has(id)) put(d); }).catch(() => undefined);
}
/** This show's entry was changed elsewhere (another device, a file found): its kept page is still painted at once, but it
 *  is an old one, and AniList is asked. `told`: the entry the list has now (null: none) — a page that says the same stays. */
export function forgetMedia(id: number, told?: { status: AlStatus; progress: number; score?: number } | null): void {
  const old = (d: { at: number; v: Anime; u?: number }): unknown => {
    const had = d.v.entry; if (told !== undefined && (told ? had?.status === told.status && had.progress === told.progress && (had.score ?? 0) === (told.score ?? 0) : !had)) return;
    const e = { ...d, at: 1 }; mediaMem.set(id, e); return db.setMeta(`alm:${id}`, e); };
  const m = mediaMem.get(id); void (async () => { if (m) return old(m); const d = await db.getMeta<{ at: number; v: Anime; u?: number }>(`alm:${id}`); return d?.v && !mediaMem.has(id) ? old(d) : undefined; })().catch(() => undefined);
}
/** An answer asked for before the entry was changed here still has the old one: the changed one is put in it. */
const withEntry = (a: Anime, asked: number): Anime => { const e = entryMem.get(a.id); return e && e.at >= asked ? { ...a, entry: e.entry } : a; };
/** A change that still waits to be sent, put on the entry a page is given (never on the one it is merged with). */
const withKept = (a: Anime): Anime => { const p = pendingNow()[a.id]; return p ? { ...a, entry: mergeQueued(a.entry, p.entry, p.was) } : a; };
/* A show's further facts (views/animeMore.ts): asked for in the same request as its page, kept beside it. In memory for
 * the last few pages only — they are six times the size of the page itself —, on the device with the page. */
type KeptMore = RawDetail & { at?: number }; const moreMem = new Map<number, KeptMore>(); const MORE_MAX = 12; const MORE_TTL = 24 * 3600e3; const wholeRuns = new Map<number, Promise<unknown>>();
function keepMore(id: number, m: RawDetail): void {
  const v: KeptMore = { at: Date.now(), title: m.title, synonyms: m.synonyms, tags: m.tags, stats: m.stats, relations: m.relations, characters: m.characters, recommendations: m.recommendations, staff: m.staff, crew: m.crew, rankings: m.rankings };
  moreMem.delete(id); moreMem.set(id, v); if (moreMem.size > MORE_MAX) moreMem.delete(moreMem.keys().next().value!);
  void db.setMeta(`alm:${id}:more`, v).catch(() => undefined);
}
async function keptMore(id: number): Promise<KeptMore | undefined> {
  const m = moreMem.get(id); if (m) return m;
  try { const d = await Promise.race([db.getMeta<KeptMore>(`alm:${id}:more`), new Promise<undefined>((r) => setTimeout(r, 300))]); if (d) { moreMem.set(id, d); return d; } } catch { /* none */ }
  return undefined;
}
/** A show's further facts: kept with its page, else brought by the page's own request on its way, else asked for alone.
 *  Older than a day (a page only fetched ahead brings none): given to `old` at once and asked for again, and still the
 *  answer when AniList has none to give; without `old` they are taken as they are. */
export async function moreOf(id: number, net?: Net, old?: (m: RawDetail) => void): Promise<RawDetail> {
  const had = await keptMore(id); if (had && (!old || Math.abs(Date.now() - (had.at ?? 0)) < MORE_TTL)) return had; if (had) old!(had);
  const run = wholeRuns.get(id); if (run) { await Promise.race([run, new Promise<void>((r) => net?.signal?.addEventListener('abort', () => r(), { once: true }))]); const m = moreMem.get(id) ?? had; if (m) return m; }
  const d = await gql<{ Media: RawDetail | null }>(`query ($id: Int) { Media(id: $id, type: ANIME) { id title { romaji english native userPreferred } synonyms ${MORE_FIELDS} } }`, { id }, true, false, net).catch((e) => { if (had && faultKind(e) !== 'cancelled') return { Media: null }; throw e; });
  if (!d.Media) { if (had) return had; throw fault('bad', 'AniList: no show'); } keepMore(id, d.Media); return d.Media;
}
// (One show alone: the single-show query; two or more at once: one page of them.)
const ONE_SHOW = `query ($id: Int) { Media(id: $id, type: ANIME) { ${FULL} } }`;
const mediaBatch = makeBatcher<number, Anime>((ids, { onWait, ...o }) => (ids.length === 1
  ? gql<{ Media: Raw | null }>(ONE_SHOW, { id: ids[0] }, true, false, { ...o, onWait: (s) => onWait(s * 1000) }).then((d) => toAnimes([d.Media]))
  : gql<{ Page: { media: Raw[] } }>(`query ($ids: [Int]) { Page(perPage: 5) { media(id_in: $ids, type: ANIME) { ${FULL} } } }`, { ids }, true, false, { ...o, onWait: (s) => onWait(s * 1000) }).then((d) => toAnimes(d.Page?.media)))
  .then((xs) => new Map(xs.map((a) => [a.id, a]))), { wait: 25, max: 5, missing: () => fault('bad', 'AniList: no show'), cancelled: () => fault('cancelled', 'cancelled') });
const batchedMedia = (id: number, net?: Net): Promise<Anime> => mediaBatch(id, { signal: net?.signal, prio: net?.prio, quick: net?.quick, onWait: secs(net) });
const WHOLE_SHOW = `query ($id: Int) { Media(id: $id, type: ANIME) { ${PAGE} ${MORE_FIELDS} } }`;
/** A show's page and its further facts, in one request (AniList counts them as one). */
function wholeMedia(id: number, net?: Net): Promise<Anime> {
  return gql<{ Media: (Raw & RawDetail) | null }>(WHOLE_SHOW, { id }, true, false, net).then((d) => { const a = toAnimes([d.Media])[0]; if (!a) throw fault('bad', 'AniList: no show'); keepMore(id, d.Media!); return a; })
  // (Refused for what it asks — not for the show, nor for AniList being away —: the page alone.)
  .catch((e) => { if (faultKind(e) !== undefined || isLater(e) || /not found/i.test(String((e as Error)?.message))) throw e; return batchedMedia(id, net); });
}
/** A show's whole page. `fresh`: AniList's answer now (before changing the entry), never a kept copy nor the mirror.
 *  With `part`, a kept copy that is old is painted at once (`kept`) and AniList's answer follows; what AniList could not
 *  answer is then thrown, for the page to say beside the copy.
 *  An id below zero is a show the mirror knows by its MyAnimeList id (-id) whose AniList id is not known yet. */
export function media(id: number, net?: HybridNet, fresh = false): Promise<Anime> {
  const p = pageOf(id, net, fresh); if (!net?.whole) return p;
  const run = p.catch(() => undefined); wholeRuns.set(id, run); void run.then(() => { if (wholeRuns.get(id) === run) wholeRuns.delete(id); });
  return p;
}
async function pageOf(id: number, net?: HybridNet, fresh = false): Promise<Anime> {
  await coversSoon();   // (the user's own covers known before a kept copy is shown, if they come within a moment)
  if (id < 0) { const a = mirror.alIdOf(-id); if (!a) return mirror.media(-id, net?.signal); id = a; }
  const asked = Date.now(); const from = net?.whole ? wholeMedia : batchedMedia;
  if (fresh) { const a = withEntry(await batchedMedia(id, { ...net, prio: 0 }), asked); keepMedia(a); return a; }
  const kept = await keptMedia(id);
  if (kept && Date.now() - kept.at < MEDIA_TTL) return kept.v;
  const paint = net?.part as ((v: Anime) => void) | undefined;
  if (kept && paint) { paint(kept.v); net?.onKept?.(); const a = withEntry(await from(id, net), asked); keepMedia(a); return withKept(a); }
  const mal = kept?.v.idMal ?? mirror.malIdOf(id);
  try {
    // (A kept copy, even an old one, is better than the mirror's: AniList is asked without waiting, the copy shown when it cannot answer.)
    const a = kept ? withEntry(await from(id, { ...net, quick: true }), asked) : await hybrid({ al: async (n) => withEntry(await from(id, n), asked), /* (The mirror knows nothing of his list: like a copy, what he changes on it is put on the entry AniList has.) */ mi: mal ? (sig) => mirror.media(mal, sig).then((m) => ({ ...m, id, kept: 0 })) : null, merge: (x, m) => mirror.fill(x, m ?? undefined), net });
    if (!a.mirror) keepMedia(a); return withKept(a);
  } catch (e) { if (kept && faultKind(e) !== 'cancelled' && (fallsBack(e) || faultKind(e) === 'offline')) return kept.v; throw e; }
}
/* ---------- warming ahead (a card pointed at, an idle moment) ---------- */
// (Never at the cost of what the user asks: only when AniList is free — nothing waiting or running in the queue, no
// pause —, one at a time and at most WARM_PER_MIN a minute, behind every screen's request (prio 2), dropped by the
// caller's signal while it waits, never waiting out a pause. The show's page, opened next, finds the show kept, or
// joins the request in flight: the same query.)
const WARM_PER_MIN = 6; const warmTimes: number[] = []; let warmingNow = 0;
/** Whether more than half of AniList's minute is still free: for what is only likely to be opened. */
export const halfFree = (): boolean => alQueue.free() > 0.5;
/** Whether a request ahead may be sent now. */
export function canWarm(): boolean {
  const now = Date.now(); while (warmTimes.length && now - warmTimes[0] > 60000) warmTimes.shift();
  return navigator.onLine !== false && alQueue.heldFor(2) === 0 && alQueue.load === 0 && warmingNow === 0 && warmTimes.length < WARM_PER_MIN;
}
/** Runs `ask` as a request ahead if one may be sent now (canWarm); false if not sent. */
export async function warmAhead(ask: (net: Net) => Promise<unknown>, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted || !canWarm()) return false;
  warmTimes.push(Date.now()); warmingNow++;
  try { await ask({ signal, prio: 2, quick: true }); return true; } catch { return false; } finally { warmingNow--; }
}
/** A show's page fetched ahead (its card pointed at): kept for media(), its banner put in the picture cache. */
export function warmMedia(id: number, signal: AbortSignal): Promise<boolean> {
  const k = mediaMem.get(id); if (id <= 0 || (k && (k.u ?? -1) === uidNow() && Date.now() - k.at < MEDIA_TTL)) return Promise.resolve(false);
  return warmAhead(async (net) => { const a = toAnimes([(await gql<{ Media: Raw | null }>(ONE_SHOW, { id }, true, false, net)).Media])[0]; if (!a) return; keepMedia(a); if (a.banner) { const im = new Image(); im.decoding = 'async'; im.src = a.banner; } }, signal);
}
/** The season chart: every show of a season, most popular first. */
export async function seasonChart(season: Season, year: number, opts: { adult?: boolean; sort?: string; page?: number; net?: HybridNet } = {}): Promise<{ media: Anime[]; hasNext: boolean }> {
  const sortBy = (r: { media: Anime[]; hasNext: boolean }) => (opts.sort === 'SCORE_DESC' ? { ...r, media: [...r.media].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)) } : r);
  return hybrid({ al: (n) => seasonAl(season, year, { ...opts, net: n }), mi: (opts.page ?? 1) === 1 ? (sig) => mirror.seasonChart(season, year, { adult: opts.adult, signal: sig }).then(sortBy) : null, merge: (a, m) => ({ ...a, media: mirror.mergeList(a.media, m?.media) }), net: opts.net });
}
async function seasonAl(season: Season, year: number, opts: { adult?: boolean; sort?: string; page?: number; net?: Net }): Promise<{ media: Anime[]; hasNext: boolean }> {
  const d = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: Raw[] } }>(`query ($season: MediaSeason, $year: Int, $page: Int, $adult: Boolean, $sort: [MediaSort]) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(type: ANIME, season: $season, seasonYear: $year, isAdult: $adult, sort: $sort) { ${CARD} } } }`, { season, year, page: opts.page ?? 1, adult: opts.adult ? undefined : false, sort: [opts.sort ?? 'POPULARITY_DESC'] }, true, false, opts.net);
  return { media: toAnimes(d.Page?.media), hasNext: !!d.Page?.pageInfo?.hasNextPage };
}
/** Shows of the season before that are still airing («leftovers»). */
export async function leftovers(season: Season, year: number, adult = false, net?: Net): Promise<Anime[]> {
  const d = await gql<{ Page: { media: Raw[] } }>(`query ($season: MediaSeason, $year: Int, $adult: Boolean) { Page(perPage: 50) { media(type: ANIME, season: $season, seasonYear: $year, status_in: [RELEASING, HIATUS], isAdult: $adult, sort: [POPULARITY_DESC]) { ${CARD} } } }`, { season, year, adult: adult ? undefined : false }, true, false, net);
  return toAnimes(d.Page?.media);
}
export interface AiringItem { airingAt: number; episode: number; media: Anime }
/** Episodes airing between two moments (seconds), in order — the day's schedule. */
export async function airing(start: number, end: number, net?: HybridNet, adult = false, pages = 6): Promise<AiringItem[]> {
  // (`net.part`: AniList's first pages as they come; the mirror's then has nothing to add.)
  let first = false; const paint = net?.part as ((v: AiringItem[]) => void) | undefined; const part = paint && ((v: AiringItem[]) => { first = true; net?.onSource?.('anilist'); paint(v); });
  return hybrid({ al: (n) => airingAl(start, end, n, pages, part), mi: (sig) => (first ? Promise.reject(fault('cancelled', 'cancelled')) : mirror.airing(start, end, { adult, signal: sig })), net });
}
/** The week's schedule in one request: three pages of fifty asked together (aliases); a busier week asks for the next
 *  three the same way. */
async function airingAl(start: number, end: number, net?: Net, maxPages = 6, part?: (v: AiringItem[]) => void): Promise<AiringItem[]> {
  type P = { pageInfo: { hasNextPage: boolean }; airingSchedules: { airingAt: number; episode: number; media: Raw }[] } | null;
  const out: AiringItem[] = [];
  // (A month, for the calendar, may ask up to fifteen pages.)
  for (let first = 1; first <= maxPages; first += 3) {
    const pages = [first, first + 1, first + 2];
    const d = await gql<Record<string, P>>(`query ($start: Int, $end: Int) { ${pages.map((p) => `p${p}: Page(page: ${p}, perPage: 50) { pageInfo { hasNextPage } airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) { airingAt episode media { ${CARD} } } }`).join(' ')} }`, { start, end }, true, false, net);
    let more = false;
    for (const p of pages) {
      const pg = d?.[`p${p}`];
      for (const a of pg?.airingSchedules ?? []) { if (!a || typeof a.airingAt !== 'number') continue; const m = toAnimes([a.media])[0]; if (m) out.push({ airingAt: a.airingAt, episode: a.episode, media: m }); }
      more = !!pg?.pageInfo?.hasNextPage; if (!more) break;
    }
    if (!more) break; if (first + 3 <= maxPages) part?.(out.slice());
  }
  return out;
}
/** The user's own list (one status, or everything that is current/repeating when none is given). */
export async function myList(status?: AlStatus, net?: Net): Promise<Anime[]> {
  const u = user(); if (!u) return [];
  const d = await gql<{ MediaListCollection: { lists: { entries: { media: Raw; status: AlStatus; progress: number; score: number; id: number; startedAt?: AlDate; completedAt?: AlDate }[] }[] } }>(`query ($user: Int, $status: [MediaListStatus]) { MediaListCollection(userId: $user, type: ANIME, status_in: $status, sort: [UPDATED_TIME_DESC]) { lists { entries { id status progress score startedAt { year month day } completedAt { year month day } media { ${CARD} } } } } }`, { user: u.id, status: status ? [status] : ['CURRENT', 'REPEATING'] }, true, false, net);
  const out: Anime[] = [];
  const had = new Set<number>(); /* (a show in a custom list comes a second time) */
  for (const l of d.MediaListCollection?.lists ?? []) for (const e of l?.entries ?? []) { if (had.has(e?.id)) continue; had.add(e?.id); const a = toAnimes([e?.media])[0]; if (!a) continue; a.entry = { id: e.id, status: e.status, progress: e.progress, score: e.score, startedAt: e.startedAt, completedAt: e.completedAt }; out.push(a); }
  return out;
}

/* ---------- the entry ---------- */
const dateIn = (d?: AlDate) => (d && (d.year || d.month || d.day) ? { year: d.year ?? null, month: d.month ?? null, day: d.day ?? null } : null);
export async function save(mediaId: number, e: AlEntry): Promise<AlEntry> {
  // (A show known only to the mirror so far: its AniList id, when learned; else nothing is sent.)
  if (mediaId < 0) { const x = mirror.alIdOf(-mediaId); if (!x) throw fault('bad', 'AniList: this show is not on AniList yet'); mediaId = x; }
  const more: Record<string, unknown> = {}; if (e.repeat !== undefined) more.repeat = e.repeat; if (e.notes !== undefined) more.notes = e.notes; if (e.private !== undefined) more.private = e.private; if (e.hiddenFromStatusLists !== undefined) more.hidden = e.hiddenFromStatusLists;
  const d = await gql<{ SaveMediaListEntry: NonNullable<RawEntry> }>('mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int, $score: Float, $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput, $repeat: Int, $notes: String, $private: Boolean, $hidden: Boolean) { SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress, score: $score, startedAt: $startedAt, completedAt: $completedAt, repeat: $repeat, notes: $notes, private: $private, hiddenFromStatusLists: $hidden) { id status progress score startedAt { year month day } completedAt { year month day } } }',
    { mediaId, status: e.status, progress: Math.max(0, Math.round(e.progress)), score: e.score, startedAt: dateIn(e.startedAt), completedAt: dateIn(e.completedAt), ...more }, true, false, { prio: 0, tries: 1 });
  const out = entryOf(d.SaveMediaListEntry)!; await tellLibrary(mediaId, out, 'sent'); keepEntry(mediaId, out); listStale('list:'); return out;
}
/** An entry deleted from the account's list (`mediaId`: its show, so that its kept page and the library know). */
export async function remove(entryId: number, mediaId?: number): Promise<void> {
  await gql('mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }', { id: entryId }); listStale('list:');
  if (mediaId) { keepEntry(mediaId, undefined); await import('./anime/myLibrary').then((L) => L.noteRemoved(mediaId)).catch(() => undefined); }
}
/** The app's own library (anime/myLibrary.ts) told of an entry: `sent` — what the account has now; `set` — the same, as
 *  the user has just set it; `kept` — his change, waiting to be sent. */
async function tellLibrary(id: number, e: AlEntry, how: 'sent' | 'set' | 'kept'): Promise<void> {
  try {
    const L = await import('./anime/myLibrary'); const a = mediaMem.get(id)?.v; const had = L.entry(id); if (!a && !had) return;
    const x = { id, name: a?.title ?? had!.name, cover: a?.cover, year: a?.seasonYear ?? undefined, eps: a?.episodes ?? undefined, format: a?.format, status: e.status, progress: e.progress, score: e.score, at: Date.now() };
    if (how === 'kept') L.edited(x); else L.noteRemote(x, how === 'set');
  } catch { /* the library is told by the next sync */ }
}

/* ---------- changes made offline: kept and sent when AniList can be reached ---------- */
// (What is queued is what the user changed — each field with the value it had before —, not a copy of the whole
// entry: when sent, the entry is read anew and only those fields are written; a field changed on AniList since is
// left as it is there, and progress never goes below what AniList has unless the user lowered it himself and AniList
// still has the value he lowered from.)
type Pending = Record<string, { entry: AlEntry; was?: AlEntry | null; tries: number }>;
const pendingNow = (): Pending => getSettings().anilistPending as Pending;
const keepPending = (p: Pending) => updateSettings({ anilistPending: p });
/** The list entries changed and not sent yet. */
export const pendingEntries = (): Pending => pendingNow();
/** The entry written — or, when AniList cannot be reached, queued and reported as not yet sent. */
export async function saveOrQueue(mediaId: number, entry: AlEntry, was?: AlEntry | null): Promise<{ entry: AlEntry; sent: boolean }> {
  try { const e = await save(mediaId, entry); const p = pendingNow(); if (p[mediaId]) { delete p[mediaId]; keepPending(p); } await tellLibrary(mediaId, e, 'set'); return { entry: e, sent: true }; }
  catch (err) { if (!isLater(err) && !isAuth(err)) throw err; return queueEntry(mediaId, entry, was); }
}
async function queueEntry(mediaId: number, entry: AlEntry, was?: AlEntry | null): Promise<{ entry: AlEntry; sent: false }> {
  const p = pendingNow(); const before = p[mediaId]?.was !== undefined ? p[mediaId].was : was ?? null; p[mediaId] = { entry, was: before, tries: 0 }; keepPending(p); flushLater(); await tellLibrary(mediaId, entry, 'kept'); return { entry, sent: false };
}
/** The entry written from a page that showed a kept copy: AniList's entry is read first and the user's change put on it
 *  (`shown`: the entry he changed) — a copy that said 5 where AniList says 9 never takes it back to 6. Not read: kept,
 *  and put on AniList's entry when it can be. */
export async function saveOverKept(mediaId: number, entry: AlEntry, shown?: AlEntry | null): Promise<{ entry: AlEntry; sent: boolean; /** What AniList had (for an Undo). */ was?: AlEntry }> {
  let now: AlEntry | undefined;
  try { now = (await media(mediaId, { quick: true }, true)).entry; } catch (err) { if (!isLater(err) && !isAuth(err)) throw err; return queueEntry(mediaId, entry, shown); }
  return { ...await saveOrQueue(mediaId, mergeShown(now, entry, shown), now ?? null), was: now };
}
/** «Plan to watch» from a card that shows no entry: one the account has all the same is left as it is, and handed back. */
export async function planIfNew(mediaId: number): Promise<{ entry: AlEntry; sent: boolean }> {
  const want: AlEntry = { status: 'PLANNING', progress: 0, score: 0 };
  let now: AlEntry | undefined; try { now = (await media(mediaId, { quick: true }, true)).entry; } catch (err) { if (!isLater(err) && !isAuth(err)) throw err; return queueEntry(mediaId, want, null); }
  return now ? { entry: now, sent: true } : saveOrQueue(mediaId, want, null);
}
// (A change kept because AniList was holding requests is sent by itself once the pause is over, not at the next start.)
let flushTm = 0;
function flushLater(): void { if (navigator.onLine === false) return; window.clearTimeout(flushTm); flushTm = window.setTimeout(() => void flushPending(), Math.max(2000, Math.max(alQueue.paused(), alQueue.heldFor(0)) + 500)); }
/** The queued change put on the entry as AniList has it now (see Pending). */
export function mergeQueued(now: AlEntry | undefined, want: AlEntry, was: AlEntry | null | undefined): AlEntry {
  if (!now) return want;
  const base = was ?? undefined; if (!base) return mergeShown(now, want, undefined);
  const out: AlEntry = { ...now };
  // Progress: raised → at least what AniList has; lowered by the user → only when AniList still has what he lowered from.
  if (want.progress >= base.progress) out.progress = Math.max(now.progress, want.progress); else if (now.progress === base.progress) out.progress = want.progress;
  if (want.status !== base.status && now.status === base.status) out.status = want.status;
  if (want.score !== base.score && now.score === base.score) out.score = want.score;
  if (!sameDate(want.startedAt, base.startedAt) && sameDate(now.startedAt, base.startedAt)) out.startedAt = want.startedAt;
  if (!sameDate(want.completedAt, base.completedAt) && sameDate(now.completedAt, base.completedAt)) out.completedAt = want.completedAt;
  for (const k of ['repeat', 'notes', 'private', 'hiddenFromStatusLists'] as const) if (want[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = want[k];
  return out;
}
let flushing = false;
export async function flushPending(): Promise<void> {
  if (flushing || !linked()) return; if (!Object.keys(pendingNow()).length) return;
  flushing = true;
  // (The user may change the same show while its older change is on its way: only the one that was sent is let go, and the
  // newer one is from now on a change of what was just written. One already sent by his page is not written over.)
  const mine = (id: string, q: Pending[string]) => pendingNow()[id] === q; const drop = (id: string, q: Pending[string]) => { if (mine(id, q)) { const p = pendingNow(); delete p[id]; keepPending(p); } };
  try { for (const [id, q] of Object.entries(pendingNow())) { try { const now = (await media(Number(id), undefined, true)).entry; if (!mine(id, q)) continue; const e = await save(Number(id), mergeQueued(now, q.entry, q.was)); const p = pendingNow(); if (p[id] && !mine(id, q)) { p[id].was = e; keepPending(p); } else drop(id, q); } catch (err) { /* (held by AniList is not a try) */ if (isAuth(err) || faultKind(err) === 'busy') break; if (!isLater(err) || ++q.tries >= 8) drop(id, q); } } keepPending(pendingNow()); } finally { flushing = false; }
  if (Object.keys(pendingNow()).length && (alQueue.paused() > 0 || alQueue.heldFor(0) > 0)) flushLater();
}
window.addEventListener('online', () => void flushPending());

/* ---------- helpers ---------- */
export const scoreMax = (f: ScoreFormat): number => (f === 'POINT_100' ? 100 : f === 'POINT_5' ? 5 : f === 'POINT_3' ? 3 : 10);
export const scoreStep = (f: ScoreFormat): number => (f === 'POINT_10_DECIMAL' ? 0.1 : 1);
export const today = (): AlDate => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }; };
export const SEASONS: Season[] = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
export function seasonOf(d = new Date()): { season: Season; year: number } { return { season: SEASONS[Math.floor(d.getMonth() / 3)], year: d.getFullYear() }; }
export function seasonShift({ season, year }: { season: Season; year: number }, by: number): { season: Season; year: number } { const i = SEASONS.indexOf(season) + by; return { season: SEASONS[((i % 4) + 4) % 4], year: year + Math.floor(i / 4) }; }
/** Titles to search torrents by: every name AniList has, the longest first, short synonyms left out. */
export function titlesOf(a: Anime): string[] { return [...new Set([a.titleRomaji, a.titleEnglish, a.title, a.titleNative, ...a.synonyms].filter((x): x is string => !!x && x.length > 3))]; }

/* ---------- other ids (the anime catalogue's for the torrent add-on, the anime database's for the anime torrent index, the tt ids for subtitles) ---------- */
export interface IdMap { anidb?: number; kitsu?: number; mal?: number; imdb?: string; tmdb?: number; tvdb?: number; livechart?: number }
// (Both come from the show's one record — anime/info —: the page, the subtitles, a stream search and the skip times ask
// the services once between them.)
export const idsOf = (anilistId: number): Promise<IdMap> => import('./anime/info/index').then((m) => m.idsFor(anilistId));
export interface EpisodeArt { image?: string; /** One to take when the streaming site has none either. */ image2?: string; title?: string; overview?: string; /** Its summary in other languages. */ o?: Texts; runtime?: number; /** (AN3) its number counted from the first season, and when it aired (YYYY-MM-DD). */ absolute?: number; airdate?: string; /** Its title in every language somebody wrote it in. */ t?: Texts; /** The viewers' mark for this episode, of ten. */ rate?: number }
const artOf = (e: EpPart): EpisodeArt => ({ image: e.img, image2: e.img2, title: e.t?.en ?? e.t?.k ?? e.t?.x, overview: e.ov, o: e.o, runtime: e.rt, absolute: e.abs, airdate: e.air, t: e.t, rate: e.rate });
/** Each episode's picture, title and summary from the episode-metadata host: what is kept at once (it is asked again
 *  behind it when old), an empty map when it has none or could not be reached. */
export async function episodeArt(anilistId: number, hint?: Hint): Promise<Map<number, EpisodeArt>> {
  const i = await (await import('./anime/info/index')).infoOf(anilistId, hint).catch(() => null);
  return episodesArt(i?.eps);
}
export const episodesArt = (eps: Map<number, EpPart> | undefined): Map<number, EpisodeArt> => new Map([...(eps ?? [])].map(([n, e]) => [n, artOf(e)]));

/* ---------- Discover ---------- */
export interface DiscoverData { trending: Anime[]; airing: (Anime & { sequel?: boolean })[]; season: Anime[]; top: Anime[]; movies: Anime[]; /** Whose list marks it carries (kept copies). */ u?: number }
let discoverCache: { at: number; key: string; v: DiscoverData } | null = null;
/** The Discover page's rows in one request: trending (with banners for the hero), airing now, this season, the best
 *  rated, the popular films. Kept ten minutes. */
export async function discover(adult = false, net?: HybridNet): Promise<DiscoverData> {
  const { season, year } = seasonOf(); const key = `${season}${year}${adult}${user()?.id ?? 0}`;
  if (discoverCache && discoverCache.key === key && Date.now() - discoverCache.at < 10 * 60000) return discoverCache.v;
  const v = await hybrid({ al: (n) => discoverAl(adult, n), mi: (sig) => mirror.discover(adult, sig), net,
    merge: (a, m) => (m ? { trending: mirror.mergeList(a.trending, m.trending), airing: mirror.mergeList(a.airing, m.airing), season: mirror.mergeList(a.season, m.season), top: mirror.mergeList(a.top, m.top), movies: mirror.mergeList(a.movies, m.movies) } : a) });
  if (!v.trending.some((x) => x.mirror) && !v.season.some((x) => x.mirror)) discoverCache = { at: Date.now(), key, v };
  return v;
}
async function discoverAl(adult: boolean, net?: Net): Promise<DiscoverData> {
  const { season, year } = seasonOf();
  const A = adult ? '' : ', isAdult: false';
  const d = await gql<{ trending: { media: Raw[] }; airing: { media: (Raw & { prequels?: { edges: { relationType: string }[] } })[] }; season: { media: Raw[] }; top: { media: Raw[] }; movies: { media: Raw[] } }>(`query ($season: MediaSeason, $year: Int) {
    trending: Page(perPage: 20) { media(type: ANIME, sort: [TRENDING_DESC]${A}) { ${CARD} bannerImage description(asHtml: false) duration studios(isMain: true) { nodes { id name } } } }
    airing: Page(perPage: 24) { media(type: ANIME, status: RELEASING, sort: [POPULARITY_DESC]${A}) { ${CARD} prequels: relations { edges { relationType(version: 2) } } } }
    season: Page(perPage: 24) { media(type: ANIME, season: $season, seasonYear: $year, sort: [POPULARITY_DESC]${A}) { ${CARD} } }
    top: Page(perPage: 20) { media(type: ANIME, sort: [SCORE_DESC], popularity_greater: 20000${A}) { ${CARD} } }
    movies: Page(perPage: 20) { media(type: ANIME, format: MOVIE, sort: [POPULARITY_DESC]${A}) { ${CARD} } } }`, { season, year }, true, false, net);
  const v: DiscoverData = {
    trending: toAnimes(d.trending?.media), season: toAnimes(d.season?.media), top: toAnimes(d.top?.media), movies: toAnimes(d.movies?.media),
    airing: toAnimes(d.airing?.media, (m) => ({ ...toAnime(m), sequel: !!(m as { prequels?: { edges: { relationType: string }[] } }).prequels?.edges?.some((e) => e?.relationType === 'PREQUEL') })),
  };
  return v;
}
export interface Art { image?: string; color?: string }
const ART_KEY = 'kt.anime.art';
/** The tiles' pictures when every one wanted is kept and fresh (no request needed), else null. */
export function tileArtKept(want: { key: string }[]): Record<string, Art> | null {
  try { const k = JSON.parse(localStorage.getItem(ART_KEY) ?? 'null') as { at: number; v: Record<string, Art> } | null; if (k && Date.now() - k.at < 3 * 86400e3 && want.every((w) => w.key in k.v)) return k.v; } catch { /* none */ }
  return null;
}
type ArtRaw = { genres?: string[]; season?: string; seasonYear?: number; startDate?: { year?: number }; bannerImage?: string; coverImage?: { extraLarge?: string; color?: string } };
/** Whether a show belongs to a tile, by the tile's key (g:<genre>, s:<SEASON><year>, d:<first year>). */
const inTile = (m: ArtRaw, key: string): boolean => {
  const k = key.slice(2); if (key.startsWith('g:')) return !!m.genres?.includes(k); if (key.startsWith('s:')) return `${m.season}${m.seasonYear}` === k;
  const y = m.startDate?.year ?? 0; return y >= Number(k) && y < Number(k) + 10;
};
/** A picture for each tile (a best known show of a genre, a season, a decade), kept three days: first from the shows the
 *  page already has (`have`), then, for what they leave, the fifty best known shows and the last year's fifty — nearly
 *  every tile for two of AniList's requests —; only the tiles left are asked for one by one, a few at a time — thirty tiles asked for each on its own took a whole minute of AniList's
 *  limit, and everything after them on the page then waited for it. */
export async function tileArt(want: { key: string; filter: string }[], net?: Net, have: Anime[] = []): Promise<Record<string, Art>> {
  let kept: { at: number; v: Record<string, Art> } = { at: 0, v: {} }; try { kept = JSON.parse(localStorage.getItem(ART_KEY) ?? 'null') ?? kept; } catch { /* first time */ }
  const fresh = Date.now() - kept.at < 3 * 86400e3; let missing = want.filter((w) => !fresh || !(w.key in kept.v)); if (!missing.length) return kept.v;
  const v = fresh ? { ...kept.v } : {}; const at = fresh ? kept.at : Date.now(); const ART = 'bannerImage coverImage { extraLarge color }';
  const put = (key: string, m?: ArtRaw) => { v[key] = { image: m?.bannerImage ?? m?.coverImage?.extraLarge, color: calmTint(m?.coverImage?.color) }; };
  const save = () => { try { localStorage.setItem(ART_KEY, JSON.stringify({ at, v })); } catch { /* full */ } };
  const o = { ...net, prio: 2, quick: true }; const used = new Set<ArtRaw>();
  // (No show stands for two tiles while another can.)
  const fill = (pool: ArtRaw[]) => { missing = missing.filter((w) => { const xs = pool.filter((m) => inTile(m, w.key)); const m = xs.find((x) => !used.has(x)) ?? xs[0]; if (!m) return true; used.add(m); put(w.key, m); return false; }); save(); };
  if (have.length) fill([...have].sort((x, y) => (y.popularity ?? 0) - (x.popularity ?? 0)).filter((a) => !a.isAdult && (a.banner || a.cover)).map((a) => ({ genres: a.genres, season: a.season, seasonYear: a.seasonYear, startDate: { year: a.startDate?.year ?? a.seasonYear }, bannerImage: a.banner, coverImage: { extraLarge: a.cover, color: a.color } })));
  if (missing.length > 4) {
    const P = `type: ANIME, sort: [POPULARITY_DESC], isAdult: false`; const since = (new Date().getFullYear() - 1) * 10000;
    const d = await gql<{ known?: { media: ArtRaw[] }; recent?: { media: ArtRaw[] } }>(`query { known: Page(perPage: 50) { media(${P}) { genres season seasonYear startDate { year } ${ART} } } recent: Page(perPage: 50) { media(${P}, startDate_greater: ${since}) { genres season seasonYear startDate { year } ${ART} } } }`, {}, false, false, o);
    fill([...(d.known?.media ?? []), ...(d.recent?.media ?? [])].filter((m) => m && (m.bannerImage || m.coverImage?.extraLarge)));
  }
  const alias = (k: string) => 'a' + k.replace(/[^a-zA-Z0-9]/g, '_');
  for (let i = 0; i < missing.length; i += 5) {
    const some = missing.slice(i, i + 5);
    const d = await gql<Record<string, { media: ArtRaw[] }>>(`query { ${some.map((w) => `${alias(w.key)}: Page(perPage: 1) { media(type: ANIME, sort: [POPULARITY_DESC], isAdult: false, ${w.filter}) { ${ART} } }`).join(' ')} }`, {}, false, false, o).catch(() => null);
    if (!d) break; for (const w of some) put(w.key, d[alias(w.key)]?.media?.[0]); save();
  }
  return v;
}
/* ---------- studios ---------- */
export interface Studio { id: number; name: string; animation: boolean; favourites?: number; image?: string; color?: string; count?: number }
export interface StudioEntry { id: number; name: string; animation: boolean; favourites: number }
const STUDIO_LIST_KEY = 'kt.anime.studioList'; const STUDIO_PAGES = 10;
// (What was read so far, and up to which of its ten pages: a list left half read goes on from there.)
let studioSoFar: { page: number; v: StudioEntry[] } | null = null;
/** AniList's studios, the best liked first, for the filters' list: the first hundred for two of AniList's requests, the
 *  other four hundred behind them, two at a time and after every screen's (`more`: the list so far), until `signal` —
 *  all ten at once held up everything asked for after them. Kept a week once whole. */
export async function studioList(o: { signal?: AbortSignal; onWait?: Net['onWait']; more?: (v: StudioEntry[]) => void } = {}): Promise<StudioEntry[]> {
  if (!studioSoFar) try { const c = JSON.parse(localStorage.getItem(STUDIO_LIST_KEY) ?? 'null') as { at: number; v: StudioEntry[] } | null; if (c && Date.now() - c.at < 7 * 86400e3 && c.v.length) studioSoFar = { page: STUDIO_PAGES, v: c.v }; } catch { /* first time */ }
  const two = async (net: Net): Promise<void> => {
    const from = studioSoFar?.page ?? 0; const pages = [from + 1, from + 2].map((n) => `p${n - 1}: Page(page: ${n}, perPage: 50) { studios(sort: [FAVOURITES_DESC]) { id name isAnimationStudio favourites } }`).join(' ');
    const d = await gql<Record<string, { studios: { id: number; name: string; isAnimationStudio: boolean; favourites?: number }[] }>>(`query { ${pages} }`, {}, false, false, net);
    if ((studioSoFar?.page ?? 0) !== from) return;   // (another picker's request brought them)
    const v = [...(studioSoFar?.v ?? [])]; const seen = new Set(v.map((s) => s.id));
    for (const p of Object.values(d)) for (const s of p?.studios ?? []) if (!seen.has(s.id)) { seen.add(s.id); v.push({ id: s.id, name: s.name, animation: s.isAnimationStudio, favourites: s.favourites ?? 0 }); }
    if (!v.length) throw fault('bad', 'AniList: no studios'); studioSoFar = { page: from + 2, v };
    if (from + 2 >= STUDIO_PAGES) try { localStorage.setItem(STUDIO_LIST_KEY, JSON.stringify({ at: Date.now(), v })); } catch { /* full */ }
  };
  if (!studioSoFar) await two({ signal: o.signal, onWait: o.onWait });
  void (async () => { while (studioSoFar!.page < STUDIO_PAGES && !o.signal?.aborted) { await two({ signal: o.signal, prio: 2 }); o.more?.(studioSoFar!.v); } })().catch(() => undefined);
  return studioSoFar!.v;
}
type RawStudio = { id: number; name: string; isAnimationStudio: boolean; favourites?: number; media?: { pageInfo?: { total?: number }; nodes: { bannerImage?: string; coverImage?: { extraLarge?: string; color?: string } }[] } };
const toStudio = (s: RawStudio): Studio => ({ id: s.id, name: s.name, animation: s.isAnimationStudio, favourites: s.favourites, image: s.media?.nodes?.[0]?.bannerImage ?? s.media?.nodes?.[0]?.coverImage?.extraLarge, color: calmTint(s.media?.nodes?.[0]?.coverImage?.color), count: s.media?.pageInfo?.total });
const STUDIO_FIELDS = 'id name isAnimationStudio favourites media(sort: [POPULARITY_DESC], isMain: true, perPage: 1) { nodes { bannerImage coverImage { extraLarge color } } }';
/** The studios' names AniList has told so far, from what is kept (no request). */
export function studioNames(): string[] {
  const read = (k: string): string[] => { try { return ((JSON.parse(localStorage.getItem(k) ?? 'null') as { v?: { name: string }[] } | null)?.v ?? []).map((s) => s.name); } catch { return []; } };
  return [...(studioSoFar?.v.map((s) => s.name) ?? read(STUDIO_LIST_KEY)), ...read(STUDIOS_KEY)];
}
/** Studios by name, the closest first (the animation studios before the producers). */
export async function searchStudios(q: string, net?: Net): Promise<Studio[]> {
  const d = await gql<{ Page: { studios: RawStudio[] } }>(`query ($q: String) { Page(perPage: 12) { studios(search: $q, sort: [SEARCH_MATCH]) { ${STUDIO_FIELDS} } } }`, { q }, false, false, { prio: 2, ...net });
  const all = d.Page.studios.map(toStudio); return [...all.filter((s) => s.animation), ...all.filter((s) => !s.animation)];
}
const STUDIOS_KEY = 'kt.anime.studios';
/** The best known studios are kept and fresh (no request needed). */
export function studiosKept(): boolean { try { const k = JSON.parse(localStorage.getItem(STUDIOS_KEY) ?? 'null') as { at: number; v: Studio[] } | null; return !!k && Date.now() - k.at < 7 * 86400e3 && k.v.length > 0; } catch { return false; } }
/** The best known studios, each with its id and its best known show's picture (asked once, kept a week). */
export async function famousStudios(net?: Net): Promise<Studio[]> {
  try { const k = JSON.parse(localStorage.getItem(STUDIOS_KEY) ?? 'null') as { at: number; v: Studio[] } | null; if (k && Date.now() - k.at < 7 * 86400e3 && k.v.length) return k.v; } catch { /* first time */ }
  // (The best liked animation studios, in one page: each asked for by its name took twenty of AniList's thirty requests a minute.)
  const d = await gql<{ Page: { studios: RawStudio[] } }>(`query { Page(perPage: 40) { studios(sort: [FAVOURITES_DESC]) { ${STUDIO_FIELDS} } } }`, {}, false, false, { ...net, prio: 2 });
  const seen = new Set<number>(); const v: Studio[] = [];
  for (const s of d.Page?.studios ?? []) if (s && s.isAnimationStudio && !seen.has(s.id) && v.length < 24) { seen.add(s.id); v.push(toStudio(s)); }
  if (!v.length) throw fault('bad', 'AniList: no studios');
  try { localStorage.setItem(STUDIOS_KEY, JSON.stringify({ at: Date.now(), v })); } catch { /* full */ }
  return v;
}
const studioIdsOf = new Map<number, { ids: number[]; page: number; done: boolean }>();
/** The ids of a studio's own productions (up to 300), asked for once a session; a page left half way goes on from there. */
async function studioIds(id: number, net?: Net): Promise<number[]> {
  let s = studioIdsOf.get(id); if (!s) studioIdsOf.set(id, s = { ids: [], page: 0, done: false });
  while (!s.done) {
    const page = s.page + 1; const d = await gql<{ Studio: { media: { pageInfo: { hasNextPage: boolean }; nodes: { id: number }[] } } }>('query ($id: Int, $page: Int) { Studio(id: $id) { media(isMain: true, page: $page, perPage: 50) { pageInfo { hasNextPage } nodes { id } } } }', { id, page }, false, false, net);
    if (s.page !== page - 1) continue;   // (another search brought it)
    s.page = page; s.ids.push(...d.Studio.media.nodes.map((x) => x.id)); s.done = !d.Studio.media.pageInfo.hasNextPage || page >= 6;
  }
  return s.ids;
}
/** A studio's works: the page asked for, in the order chosen, its own productions only or with the ones it helped on. */
export async function studioWorks(id: number, o: { page?: number; sort?: string; mainOnly?: boolean; /** false: its adult works left out */ adult?: boolean; net?: Net } = {}): Promise<{ studio: Studio; media: Anime[]; hasNext: boolean; total?: number }> {
  const d = await gql<{ Studio: RawStudio & { works: { pageInfo: { hasNextPage: boolean; total?: number }; nodes: Raw[] } } }>(`query ($id: Int, $page: Int, $sort: [MediaSort], $main: Boolean) { Studio(id: $id) { ${STUDIO_FIELDS} works: media(page: $page, perPage: 30, sort: $sort, isMain: $main) { pageInfo { hasNextPage total } nodes { ${CARD} } } } }`, { id, page: o.page ?? 1, sort: [o.sort ?? 'POPULARITY_DESC'], main: o.mainOnly ? true : undefined }, true, false, o.net);
  const s = d.Studio; if (!s || typeof s.id !== 'number') throw fault('bad', 'AniList: no studio');
  return { studio: toStudio(s), media: toAnimes(s.works?.nodes?.filter((m) => m?.siteUrl && (o.adult !== false || !m.isAdult))), hasNext: !!s.works?.pageInfo?.hasNextPage, total: s.works?.pageInfo?.total };
}
