// Sync with the tracking services the user signs into (Trakt, Simkl): the shapes every service module fills in. A
// service module is DATA — its addresses, the requests it makes and how its answers are read —; the requests are sent
// by net.ts, the sign-in is run by device.ts, the merging is core.ts's. Nothing here names a client id: the user
// registers an application with the service and pastes its values (store.ts).

export type SvcId = 'trakt' | 'simkl';
export const SERVICES: SvcId[] = ['trakt', 'simkl'];

/** A request as data: the path under the service's API, its query, a JSON body, whether it needs the account. */
export interface Req { method: 'GET' | 'POST' | 'DELETE'; path: string; query?: Record<string, string>; body?: unknown; auth: boolean; /** Sent to the sign-in host instead of the API (none of ours do now). */ host?: 'api' }
export interface Answer { status: number; body: string; headers: Record<string, string> }

/** A film («tt…») or an episode («tt…:season:episode») — the app's own keys (tv/library.ts) — and when it was watched. */
export interface Watch { key: string; at: number }
/** A title of the service's watchlist the app can show. */
export interface ListTitle { imdb: string; type: 'movie' | 'series'; name: string; year?: string }
/** A resume position the service keeps: a film or an episode, how far (percent), when it was paused. */
export interface Paused { key: string; progress: number; at: number }

/** The device-code sign-in's start: the code the user types, where, how long it lasts, how often to ask. */
export interface DeviceStart { device: string; user: string; url: string; expiresIn: number; interval: number }
export type PollAnswer =
  | { kind: 'ok'; access: string; refresh?: string; expiresIn?: number }
  | { kind: 'pending' } | { kind: 'slow' } | { kind: 'expired' } | { kind: 'denied' } | { kind: 'bad'; why: string };
export interface Tokens { access: string; refresh?: string; expiresIn?: number }

/** What a pull answer gave: the watches it could map (an IMDb id the app understands), how many it could not, and the
 *  next page to ask for (none: done). */
export interface Pulled { items: Watch[]; skipped: number; next?: Req }
/** The last-activity stamps (opaque text the service gives; compared for «changed since the last sync»). */
export interface Stamps { watched?: string; watchlist?: string; paused?: string }
export type ScrobbleAction = 'start' | 'pause' | 'stop';

export interface ServiceDef {
  id: SvcId;
  /** The name shown (a service the user signs into, like AniList). */
  name: string;
  api: string;
  /** Where the user registers an application (shown as a hint). */
  appsPage: string;
  /** The device flow needs the application's secret too. */
  needsSecret: boolean;
  /** The service can renew a token (else a token lasts until signed out). */
  canRefresh: boolean;
  /** The service has a way to revoke a token at sign-out. */
  canRevoke: boolean;
  headers(clientId: string): Record<string, string>;
  deviceStart(clientId: string): Req;
  readStart(a: Answer): DeviceStart;
  devicePoll(clientId: string, secret: string, s: DeviceStart): Req;
  readPoll(a: Answer): PollAnswer;
  refresh?(clientId: string, secret: string, refresh: string): Req;
  readTokens?(a: Answer): Tokens;
  revoke?(clientId: string, secret: string, access: string): Req;
  me: Req;
  readMe(a: Answer): string;
  activities: Req;
  readActivities(a: Answer): Stamps;
  /** The history: everything (`since` absent: the first sync) or what was watched since then. */
  pull(since?: string): Req[];
  readPull(req: Req, a: Answer): Pulled;
  /** Plays added (or taken away): films and episodes, by IMDb id. */
  add(items: Watch[]): Req;
  remove(items: Watch[]): Req;
  /** How many the service could not find (from the answer to add/remove). */
  readNotFound(a: Answer): number;
  paused: Req[];
  readPaused(a: Answer): Paused[];
  scrobble(action: ScrobbleAction, key: string, progress: number): Req;
  watchlist: Req[];
  readWatchlist(req: Req, a: Answer): { items: ListTitle[]; skipped: number };
  watchlistAdd(items: ListTitle[]): Req;
}

/* ---------- the app's keys ---------- */
const IMDB = /^tt\d{5,10}$/;
export const isImdb = (s: unknown): s is string => typeof s === 'string' && IMDB.test(s);
/** A key read: a film, an episode, or null (not a key two sides understand). */
export function parseKey(key: string): { imdb: string; season?: number; episode?: number } | null {
  const p = key.split(':'); if (!isImdb(p[0])) return null;
  if (p.length === 1) return { imdb: p[0] };
  if (p.length !== 3) return null;
  const s = Number(p[1]), e = Number(p[2]);
  return Number.isInteger(s) && Number.isInteger(e) && s >= 0 && e > 0 ? { imdb: p[0], season: s, episode: e } : null;
}
export const filmKey = (imdb: string): string => imdb;
export const epKey = (imdb: string, season: number, episode: number): string => `${imdb}:${season}:${episode}`;
/** A time the service gave (ISO text), as ms; 0 when there is none or it cannot be read. */
export const msOf = (s: unknown): number => { const n = typeof s === 'string' ? Date.parse(s) : NaN; return Number.isFinite(n) ? n : 0; };
export const iso = (ms: number): string => new Date(ms).toISOString();
export const json = (a: Answer): unknown => { try { return JSON.parse(a.body); } catch { return null; } };

/** Films and episodes as the services take them in one body: films by id, shows by id with seasons and episodes. */
export function groupWatches(items: Watch[], withAt = true): { movies: unknown[]; shows: unknown[] } {
  const movies: unknown[] = []; const shows = new Map<string, Map<number, { number: number; watched_at?: string }[]>>();
  for (const w of items) {
    const k = parseKey(w.key); if (!k) continue;
    if (k.season === undefined) { movies.push({ ids: { imdb: k.imdb }, ...(withAt ? { watched_at: iso(w.at) } : {}) }); continue; }
    const ss = shows.get(k.imdb) ?? new Map(); shows.set(k.imdb, ss);
    const eps = ss.get(k.season) ?? []; ss.set(k.season, eps); eps.push({ number: k.episode!, ...(withAt ? { watched_at: iso(w.at) } : {}) });
  }
  return { movies, shows: [...shows].map(([imdb, ss]) => ({ ids: { imdb }, seasons: [...ss].map(([number, episodes]) => ({ number, episodes })) })) };
}
