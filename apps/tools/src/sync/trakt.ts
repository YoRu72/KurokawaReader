// Trakt, as data (its public API v2, written from its documentation as remembered — every address and field the
// owner has not yet tried on the real service is listed in the release notes as «Beta»). Sign-in: the device code
// (POST /oauth/device/code, then /oauth/device/token polled; it needs the application's secret); tokens renewed
// (POST /oauth/token) and revoked at sign-out (POST /oauth/revoke). Every API call carries «trakt-api-version: 2»
// and «trakt-api-key: <client id>».
import { type ServiceDef, type Req, type Answer, type Watch, type ListTitle, type Paused, isImdb, filmKey, epKey, msOf, json, groupWatches, parseKey } from './types';

type Ids = { imdb?: string | null };
type Show = { title?: string; year?: number; ids?: Ids };
type Ep = { season?: number; number?: number };
const OOB = 'urn:ietf:wg:oauth:2.0:oob';
const LIMIT = 100;

/** A page of «/sync/history» after this one (the count of pages is in its X-Pagination-Page-Count header). */
function nextPage(req: Req, a: Answer): Req | undefined {
  const pages = Number(a.headers['x-pagination-page-count'] ?? Object.entries(a.headers).find(([k]) => k.toLowerCase() === 'x-pagination-page-count')?.[1] ?? 1);
  const page = Number(req.query?.page ?? 1);
  return page < pages && page < 200 ? { ...req, query: { ...req.query, page: String(page + 1) } } : undefined;
}

export const trakt: ServiceDef = {
  id: 'trakt', name: 'Trakt', api: 'https://api.trakt.tv', appsPage: 'https://trakt.tv/oauth/applications',
  needsSecret: true, canRefresh: true, canRevoke: true,
  headers: (clientId) => ({ 'trakt-api-version': '2', 'trakt-api-key': clientId }),

  deviceStart: (client_id) => ({ method: 'POST', path: '/oauth/device/code', body: { client_id }, auth: false }),
  readStart(a) {
    const j = json(a) as { device_code?: string; user_code?: string; verification_url?: string; expires_in?: number; interval?: number } | null;
    if (a.status !== 200 || !j?.device_code || !j.user_code) throw new Error(`HTTP ${a.status}`);
    return { device: j.device_code, user: j.user_code, url: j.verification_url || 'https://trakt.tv/activate', expiresIn: j.expires_in ?? 600, interval: j.interval ?? 5 };
  },
  devicePoll: (client_id, client_secret, s) => ({ method: 'POST', path: '/oauth/device/token', body: { code: s.device, client_id, client_secret }, auth: false }),
  readPoll(a) {
    // (200 the tokens; 400 still waiting; 404 a wrong code; 409 already used; 410 run out; 418 refused; 429 too fast.)
    if (a.status === 200) { const t = this.readTokens!(a); return { kind: 'ok', ...t }; }
    if (a.status === 400) return { kind: 'pending' };
    if (a.status === 429) return { kind: 'slow' };
    if (a.status === 410) return { kind: 'expired' };
    if (a.status === 418) return { kind: 'denied' };
    return { kind: 'bad', why: `HTTP ${a.status}` };
  },
  refresh: (client_id, client_secret, refresh_token) => ({ method: 'POST', path: '/oauth/token', body: { refresh_token, client_id, client_secret, redirect_uri: OOB, grant_type: 'refresh_token' }, auth: false }),
  readTokens(a) {
    const j = json(a) as { access_token?: string; refresh_token?: string; expires_in?: number } | null;
    if (!j?.access_token) throw new Error(`HTTP ${a.status}`);
    return { access: j.access_token, refresh: j.refresh_token, expiresIn: j.expires_in };
  },
  revoke: (client_id, client_secret, token) => ({ method: 'POST', path: '/oauth/revoke', body: { token, client_id, client_secret }, auth: false }),

  me: { method: 'GET', path: '/users/settings', auth: true },
  readMe(a) { const j = json(a) as { user?: { username?: string; name?: string } } | null; return j?.user?.username || j?.user?.name || ''; },
  activities: { method: 'GET', path: '/sync/last_activities', auth: true },
  readActivities(a) {
    const j = json(a) as { movies?: Record<string, string>; episodes?: Record<string, string>; shows?: Record<string, string> } | null;
    return { watched: `${j?.movies?.watched_at ?? ''}|${j?.episodes?.watched_at ?? ''}`, watchlist: `${j?.movies?.watchlisted_at ?? ''}|${j?.shows?.watchlisted_at ?? ''}`, paused: `${j?.movies?.paused_at ?? ''}|${j?.episodes?.paused_at ?? ''}` };
  },

  // First sync: the whole watched lists (one answer each). Later: the history since the last sync, page by page.
  pull: (since) => since
    ? [{ method: 'GET', path: '/sync/history', query: { start_at: since, page: '1', limit: String(LIMIT) }, auth: true }]
    : [{ method: 'GET', path: '/sync/watched/movies', auth: true }, { method: 'GET', path: '/sync/watched/shows', auth: true }],
  readPull(req, a) {
    const j = json(a); const items: Watch[] = []; let skipped = 0;
    if (!Array.isArray(j)) return { items, skipped };
    if (req.path === '/sync/watched/movies') {
      for (const x of j as { last_watched_at?: string; movie?: Show }[]) { const id = x.movie?.ids?.imdb; if (isImdb(id)) items.push({ key: filmKey(id), at: msOf(x.last_watched_at) || 1 }); else skipped++; }
    } else if (req.path === '/sync/watched/shows') {
      for (const x of j as { show?: Show; seasons?: { number?: number; episodes?: { number?: number; last_watched_at?: string }[] }[] }[]) {
        const id = x.show?.ids?.imdb; const eps = (x.seasons ?? []).flatMap((s) => (s.episodes ?? []).map((e) => ({ s: s.number, e: e.number, at: e.last_watched_at })));
        if (!isImdb(id)) { skipped += eps.length || 1; continue; }
        for (const e of eps) if (Number.isInteger(e.s) && Number.isInteger(e.e)) items.push({ key: epKey(id, e.s!, e.e!), at: msOf(e.at) || 1 }); else skipped++;
      }
    } else {
      for (const x of j as { watched_at?: string; type?: string; movie?: Show; show?: Show; episode?: Ep }[]) {
        const at = msOf(x.watched_at) || 1;
        if (x.type === 'movie') { const id = x.movie?.ids?.imdb; if (isImdb(id)) items.push({ key: filmKey(id), at }); else skipped++; }
        else if (x.type === 'episode') { const id = x.show?.ids?.imdb; if (isImdb(id) && Number.isInteger(x.episode?.season) && Number.isInteger(x.episode?.number)) items.push({ key: epKey(id, x.episode!.season!, x.episode!.number!), at }); else skipped++; }
        else skipped++;
      }
      return { items, skipped, next: nextPage(req, a) };
    }
    return { items, skipped };
  },
  add: (items) => ({ method: 'POST', path: '/sync/history', body: groupWatches(items), auth: true }),
  remove: (items) => ({ method: 'POST', path: '/sync/history/remove', body: groupWatches(items, false), auth: true }),
  readNotFound(a) { const j = json(a) as { not_found?: Record<string, unknown[]> } | null; return Object.values(j?.not_found ?? {}).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0); },

  paused: [{ method: 'GET', path: '/sync/playback/movies', auth: true }, { method: 'GET', path: '/sync/playback/episodes', auth: true }],
  readPaused(a) {
    const j = json(a); const out: Paused[] = []; if (!Array.isArray(j)) return out;
    for (const x of j as { progress?: number; paused_at?: string; type?: string; movie?: Show; show?: Show; episode?: Ep }[]) {
      const p = Number(x.progress); if (!(p > 0 && p < 100)) continue; const at = msOf(x.paused_at);
      if (x.type === 'movie' && isImdb(x.movie?.ids?.imdb)) out.push({ key: filmKey(x.movie!.ids!.imdb!), progress: p, at });
      else if (x.type === 'episode' && isImdb(x.show?.ids?.imdb) && Number.isInteger(x.episode?.season) && Number.isInteger(x.episode?.number)) out.push({ key: epKey(x.show!.ids!.imdb!, x.episode!.season!, x.episode!.number!), progress: p, at });
    }
    return out;
  },
  scrobble(action, key, progress) {
    const k = parseKey(key)!; const pr = Math.max(0, Math.min(100, Math.round(progress * 100) / 100));
    const body = k.season === undefined ? { movie: { ids: { imdb: k.imdb } }, progress: pr } : { show: { ids: { imdb: k.imdb } }, episode: { season: k.season, number: k.episode }, progress: pr };
    return { method: 'POST', path: `/scrobble/${action}`, body, auth: true };
  },

  watchlist: [{ method: 'GET', path: '/sync/watchlist/movies', auth: true }, { method: 'GET', path: '/sync/watchlist/shows', auth: true }],
  readWatchlist(req, a) {
    const j = json(a); const items: ListTitle[] = []; let skipped = 0; if (!Array.isArray(j)) return { items, skipped };
    const film = req.path.endsWith('/movies');
    for (const x of j as { movie?: Show; show?: Show }[]) {
      const m = film ? x.movie : x.show; const id = m?.ids?.imdb;
      if (isImdb(id)) items.push({ imdb: id, type: film ? 'movie' : 'series', name: String(m?.title ?? id).slice(0, 200), ...(m?.year ? { year: String(m.year) } : {}) }); else skipped++;
    }
    return { items, skipped };
  },
  watchlistAdd: (items) => ({ method: 'POST', path: '/sync/watchlist', body: { movies: items.filter((x) => x.type === 'movie').map((x) => ({ ids: { imdb: x.imdb } })), shows: items.filter((x) => x.type === 'series').map((x) => ({ ids: { imdb: x.imdb } })) }, auth: true }),
};
