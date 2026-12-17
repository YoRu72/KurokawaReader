// Simkl, as data (its public API, written from its documentation as remembered — the owner tries it on the real
// service; every address and field not yet tried is listed in the release notes as «Beta»). Sign-in: the PIN flow
// (GET /oauth/pin, then /oauth/pin/<code> polled) — no secret is needed and none is asked for; a token lasts until
// it is taken back on simkl.com (no renewal, no revoke address). Every call carries «simkl-api-key: <client id>».
import { type ServiceDef, type Req, type Answer, type Watch, type ListTitle, type Paused, isImdb, filmKey, epKey, msOf, json, groupWatches, parseKey } from './types';

type Ids = { imdb?: string | null };
type Title = { title?: string; year?: number; ids?: Ids };
type Seasons = { number?: number; episodes?: { number?: number; watched_at?: string }[] }[];
const OOB = 'urn:ietf:wg:oauth:2.0:oob';

export const simkl: ServiceDef = {
  id: 'simkl', name: 'Simkl', api: 'https://api.simkl.com', appsPage: 'https://simkl.com/settings/developer/',
  needsSecret: false, canRefresh: false, canRevoke: false,
  headers: (clientId) => ({ 'simkl-api-key': clientId }),

  deviceStart: (client_id) => ({ method: 'GET', path: '/oauth/pin', query: { client_id, redirect: OOB }, auth: false }),
  readStart(a) {
    const j = json(a) as { user_code?: string; device_code?: string; verification_url?: string; expires_in?: number; interval?: number } | null;
    if (a.status !== 200 || !j?.user_code) throw new Error(`HTTP ${a.status}`);
    return { device: j.device_code || j.user_code, user: j.user_code, url: j.verification_url || 'https://simkl.com/pin/', expiresIn: j.expires_in ?? 900, interval: j.interval ?? 5 };
  },
  devicePoll: (client_id, _secret, s) => ({ method: 'GET', path: `/oauth/pin/${encodeURIComponent(s.user)}`, query: { client_id }, auth: false }),
  readPoll(a) {
    // ({"result":"OK","access_token":…} signed in; «KO» with a message while waiting or when asked to slow down.)
    const j = json(a) as { result?: string; access_token?: string; message?: string } | null;
    if (a.status === 429) return { kind: 'slow' };
    if (a.status === 404 || a.status === 410) return { kind: 'expired' };
    if (a.status !== 200 || !j) return { kind: 'bad', why: `HTTP ${a.status}` };
    if (j.result === 'OK' && j.access_token) return { kind: 'ok', access: j.access_token };
    const m = String(j.message ?? '').toLowerCase();
    if (/slow/.test(m)) return { kind: 'slow' };
    if (/expire/.test(m)) return { kind: 'expired' };
    if (/denied|declin|refus/.test(m)) return { kind: 'denied' };
    return { kind: 'pending' };
  },

  me: { method: 'POST', path: '/users/settings', auth: true },
  readMe(a) { const j = json(a) as { user?: { name?: string } } | null; return j?.user?.name || ''; },
  activities: { method: 'POST', path: '/sync/activities', auth: true },
  readActivities(a) {
    const j = json(a) as { all?: string; tv_shows?: Record<string, string>; movies?: Record<string, string> } | null;
    return { watched: `${j?.movies?.completed ?? j?.movies?.all ?? ''}|${j?.tv_shows?.watching ?? j?.tv_shows?.all ?? ''}|${j?.all ?? ''}`, watchlist: `${j?.movies?.plantowatch ?? ''}|${j?.tv_shows?.plantowatch ?? ''}|${j?.all ?? ''}`, paused: j?.all ?? '' };
  },

  // One answer: every film and show on the lists (changed since the last sync, when there was one), with the dates
  // each episode was watched.
  pull: (since) => [{ method: 'GET', path: '/sync/all-items/', query: { extended: 'full', episode_watched_at: 'yes', ...(since ? { date_from: since } : {}) }, auth: true }],
  readPull(_req, a) {
    const j = json(a) as { movies?: { status?: string; last_watched_at?: string; movie?: Title }[]; shows?: { show?: Title; seasons?: Seasons }[]; anime?: { show?: Title; seasons?: Seasons }[] } | null;
    const items: Watch[] = []; let skipped = 0; if (!j || typeof j !== 'object') return { items, skipped };
    for (const x of j.movies ?? []) {
      if (x.status !== 'completed') continue; const id = x.movie?.ids?.imdb;
      if (isImdb(id)) items.push({ key: filmKey(id), at: msOf(x.last_watched_at) || 1 }); else skipped++;
    }
    const anime = new Set(j.anime ?? []);
    for (const x of [...(j.shows ?? []), ...(j.anime ?? [])]) {
      const id = x.show?.ids?.imdb; const eps = (x.seasons ?? []).flatMap((s) => (s.episodes ?? []).filter((e) => e.watched_at !== null).map((e) => ({ s: s.number, e: e.number, at: e.watched_at })));
      if (!eps.length) continue;
      // (An anime without an IMDb id belongs to the anime section — known there by its MAL and AniList ids, sent by
      // sync/simklAnime.ts —, not a title the sync failed to read.)
      if (!isImdb(id)) { if (!anime.has(x)) skipped += eps.length; continue; }
      for (const e of eps) if (Number.isInteger(e.s) && Number.isInteger(e.e)) items.push({ key: epKey(id, e.s!, e.e!), at: msOf(e.at) || 1 }); else skipped++;
    }
    return { items, skipped };
  },
  add: (items) => ({ method: 'POST', path: '/sync/history', body: groupWatches(items), auth: true }),
  remove: (items) => ({ method: 'POST', path: '/sync/history/remove', body: groupWatches(items, false), auth: true }),
  readNotFound(a) { const j = json(a) as { not_found?: Record<string, unknown[]> } | null; return Object.values(j?.not_found ?? {}).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0); },

  paused: [{ method: 'GET', path: '/sync/playback', auth: true }],
  readPaused(a) {
    const j = json(a); const out: Paused[] = []; if (!Array.isArray(j)) return out;
    for (const x of j as { progress?: number; paused_at?: string; type?: string; movie?: Title; show?: Title; episode?: { season?: number; number?: number; episode?: number } }[]) {
      const p = Number(x.progress); if (!(p > 0 && p < 100)) continue; const at = msOf(x.paused_at);
      const n = x.episode?.number ?? x.episode?.episode;
      if (x.type === 'movie' && isImdb(x.movie?.ids?.imdb)) out.push({ key: filmKey(x.movie!.ids!.imdb!), progress: p, at });
      else if (x.type === 'episode' && isImdb(x.show?.ids?.imdb) && Number.isInteger(x.episode?.season) && Number.isInteger(n)) out.push({ key: epKey(x.show!.ids!.imdb!, x.episode!.season!, n!), progress: p, at });
    }
    return out;
  },
  scrobble(action, key, progress) {
    const k = parseKey(key)!; const pr = Math.max(0, Math.min(100, Math.round(progress * 100) / 100));
    const body = k.season === undefined ? { movie: { ids: { imdb: k.imdb } }, progress: pr } : { show: { ids: { imdb: k.imdb } }, episode: { season: k.season, number: k.episode }, progress: pr };
    return { method: 'POST', path: `/scrobble/${action}`, body, auth: true };
  },

  watchlist: [{ method: 'GET', path: '/sync/all-items/movies/plantowatch', auth: true }, { method: 'GET', path: '/sync/all-items/shows/plantowatch', auth: true }],
  readWatchlist(req, a) {
    const j = json(a) as { movies?: { movie?: Title }[]; shows?: { show?: Title }[] } | null; const items: ListTitle[] = []; let skipped = 0;
    if (!j || typeof j !== 'object') return { items, skipped };
    const one = (m: Title | undefined, type: 'movie' | 'series') => { const id = m?.ids?.imdb; if (isImdb(id)) items.push({ imdb: id, type, name: String(m?.title ?? id).slice(0, 200), ...(m?.year ? { year: String(m.year) } : {}) }); else skipped++; };
    for (const x of j.movies ?? []) one(x.movie, 'movie'); for (const x of j.shows ?? []) one(x.show, 'series');
    void req; return { items, skipped };
  },
  watchlistAdd: (items) => ({ method: 'POST', path: '/sync/add-to-list', body: { movies: items.filter((x) => x.type === 'movie').map((x) => ({ to: 'plantowatch', ids: { imdb: x.imdb } })), shows: items.filter((x) => x.type === 'series').map((x) => ({ to: 'plantowatch', ids: { imdb: x.imdb } })) }, auth: true }),
};
