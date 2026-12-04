// A stand-in for the two tracking services' APIs (only the endpoints the app uses), on 127.0.0.1 — the tests never
// reach the real services. Paths under /trakt and /simkl. Each service keeps a history (key → watched time, the app's
// own keys «tt…» / «tt…:s:e», plus a few titles without an IMDb id), a watchlist, resume positions, the scrobbles and
// every request seen. `cfg` scripts the sign-in's answers (pending, slow, ok, expired, denied) and rate limits (429 with
// Retry-After) per path. A helper, not a test (tests/not-in-ci.json).
const http = require('node:http');

function makeFake() {
  const svc = (name) => ({
    name, history: new Map(), noImdb: 0, watchlist: [], playback: [], scrobbles: [], adds: [], removes: [], wlAdds: [], revoked: [],
    tokens: new Set(), refresh: new Set(), stamp: 1, poll: [], polls: 0, limit: null, fail5xx: 0, devices: 0,
  });
  const S = { trakt: svc('trakt'), simkl: svc('simkl') }; const log = [];
  const cfg = { clientId: '', secret: '', interval: 1, expiresIn: 600, delay: 0 };
  // (Made-up token text, assembled here at run time.)
  const mint = (p) => [p, Math.random().toString(36).slice(2, 10), Date.now().toString(36)].join('-');
  const touch = (s) => { s.stamp++; };
  const isoOf = (ms) => new Date(ms).toISOString();
  const parts = (k) => { const [imdb, s, e] = k.split(':'); return s === undefined ? { imdb } : { imdb, season: Number(s), episode: Number(e) }; };
  function addBody(s, body, at) {
    let n = 0; const nf = { movies: [], shows: [] };
    for (const m of body.movies ?? []) { const id = m.ids?.imdb; if (!/^tt\d+$/.test(id || '')) { nf.movies.push(m); continue; } s.history.set(id, Date.parse(m.watched_at || '') || at); n++; }
    for (const sh of body.shows ?? []) { const id = sh.ids?.imdb; if (!/^tt\d+$/.test(id || '')) { nf.shows.push(sh); continue; } for (const se of sh.seasons ?? []) for (const ep of se.episodes ?? []) { s.history.set(`${id}:${se.number}:${ep.number}`, Date.parse(ep.watched_at || '') || at); n++; } }
    touch(s); return { n, nf };
  }
  function removeBody(s, body) { let n = 0; for (const m of body.movies ?? []) if (s.history.delete(m.ids?.imdb)) n++; for (const sh of body.shows ?? []) for (const se of sh.seasons ?? []) for (const ep of se.episodes ?? []) if (s.history.delete(`${sh.ids?.imdb}:${se.number}:${ep.number}`)) n++; touch(s); return n; }
  const title = (imdb) => ({ title: `Title ${imdb}`, year: 2020, ids: { imdb, slug: imdb } });

  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => setTimeout(() => {
      const u = new URL(req.url, 'http://x'); const [, who, ...rest] = u.pathname.split('/'); const path = '/' + rest.join('/');
      const s = S[who]; let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      log.push({ who, method: req.method, path, query: Object.fromEntries(u.searchParams), headers: req.headers, body });
      const send = (status, j, hd = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...hd }); res.end(j === undefined ? '' : JSON.stringify(j)); };
      if (!s) return send(404, { error: 'no such service' });
      if (s.limit && path.startsWith(s.limit.path) && s.limit.times > 0) { s.limit.times--; return send(429, { error: 'rate' }, { 'Retry-After': String(s.limit.retryAfter) }); }
      if (s.fail5xx > 0 && !path.startsWith('/oauth')) { s.fail5xx--; return send(503, { error: 'down' }); }
      const keyOk = who === 'trakt' ? req.headers['trakt-api-key'] === cfg.clientId && req.headers['trakt-api-version'] === '2' : req.headers['simkl-api-key'] === cfg.clientId || u.searchParams.get('client_id') === cfg.clientId;
      if (!keyOk && !(who === 'trakt' && path.startsWith('/oauth'))) return send(403, { error: 'api key' });
      const authed = () => s.tokens.has(String(req.headers.authorization || '').replace(/^Bearer /, ''));
      const now = Date.now();
      // ---- sign-in
      if (who === 'trakt' && req.method === 'POST' && path === '/oauth/device/code') { if (body?.client_id !== cfg.clientId) return send(401, {}); s.devices++; s.polls = 0; return send(200, { device_code: `dev${s.devices}`, user_code: 'K7Q2M9XD', verification_url: 'https://trakt.tv/activate', expires_in: cfg.expiresIn, interval: cfg.interval }); }
      if (who === 'trakt' && req.method === 'POST' && path === '/oauth/device/token') {
        if (body?.client_secret !== cfg.secret || body?.client_id !== cfg.clientId) return send(401, {});
        const step = s.poll[s.polls++] ?? 'pending';
        if (step === 'ok') { const a = mint('ta'), r = mint('tr'); s.tokens.add(a); s.refresh.add(r); return send(200, { access_token: a, refresh_token: r, expires_in: 86400, token_type: 'bearer' }); }
        return send({ pending: 400, slow: 429, expired: 410, denied: 418 }[step] ?? 400, {});
      }
      if (who === 'trakt' && req.method === 'POST' && path === '/oauth/token') { if (!s.refresh.has(body?.refresh_token) || body?.client_secret !== cfg.secret) return send(401, {}); s.refresh.delete(body.refresh_token); const a = mint('ta'), r = mint('tr'); s.tokens.add(a); s.refresh.add(r); return send(200, { access_token: a, refresh_token: r, expires_in: 86400 }); }
      if (who === 'trakt' && req.method === 'POST' && path === '/oauth/revoke') { s.revoked.push(body?.token); s.tokens.delete(body?.token); return send(200, {}); }
      if (who === 'simkl' && req.method === 'GET' && path === '/oauth/pin') { s.devices++; s.polls = 0; return send(200, { result: 'OK', device_code: `sdev${s.devices}`, user_code: 'X4R7P', verification_url: 'https://simkl.com/pin/', expires_in: cfg.expiresIn, interval: cfg.interval }); }
      if (who === 'simkl' && req.method === 'GET' && path.startsWith('/oauth/pin/')) {
        const step = s.poll[s.polls++] ?? 'pending';
        if (step === 'ok') { const a = mint('sa'); s.tokens.add(a); return send(200, { result: 'OK', access_token: a }); }
        return send(200, { result: 'KO', message: { pending: 'Authorization pending', slow: 'Slow down', expired: 'Code expired', denied: 'Access denied' }[step] });
      }
      if (!authed()) return send(401, { error: 'token' });
      // ---- the account
      if (path === '/users/settings') return send(200, who === 'trakt' ? { user: { username: 'keyaru', name: 'Keyaru' } } : { user: { name: 'keyaru' }, account: { id: 7 } });
      if (who === 'trakt' && path === '/sync/last_activities') return send(200, { all: isoOf(s.stamp), movies: { watched_at: isoOf(s.stamp), watchlisted_at: isoOf(s.wlStamp || 1), paused_at: isoOf(1) }, episodes: { watched_at: isoOf(s.stamp), paused_at: isoOf(1) }, shows: { watchlisted_at: isoOf(s.wlStamp || 1) } });
      if (who === 'simkl' && path === '/sync/activities') return send(200, { all: isoOf(s.stamp), movies: { all: isoOf(s.stamp) }, tv_shows: { all: isoOf(s.stamp) } });
      // ---- history
      const entries = () => [...s.history].map(([k, at]) => ({ k, at, ...parts(k) }));
      if (who === 'trakt' && path === '/sync/watched/movies') return send(200, [...entries().filter((x) => x.season === undefined).map((x) => ({ plays: 1, last_watched_at: isoOf(x.at), movie: title(x.imdb) })), ...Array.from({ length: s.noImdb }, (_, i) => ({ plays: 1, last_watched_at: isoOf(now), movie: { title: `No id ${i}`, ids: { trakt: 900 + i } } }))]);
      if (who === 'trakt' && path === '/sync/watched/shows') { const by = new Map(); for (const x of entries().filter((y) => y.season !== undefined)) { const sh = by.get(x.imdb) ?? new Map(); by.set(x.imdb, sh); const eps = sh.get(x.season) ?? []; sh.set(x.season, eps); eps.push({ number: x.episode, plays: 1, last_watched_at: isoOf(x.at) }); } return send(200, [...by].map(([imdb, sh]) => ({ show: title(imdb), seasons: [...sh].map(([number, episodes]) => ({ number, episodes })) }))); }
      if (who === 'trakt' && path === '/sync/history' && req.method === 'GET') {
        const since = Date.parse(u.searchParams.get('start_at') || '') || 0; const all = entries().filter((x) => x.at >= since).sort((a, b) => b.at - a.at);
        const limit = Number(u.searchParams.get('limit') || 10); const page = Number(u.searchParams.get('page') || 1); const pages = Math.max(1, Math.ceil(all.length / limit));
        return send(200, all.slice((page - 1) * limit, page * limit).map((x, i) => (x.season === undefined ? { id: i, watched_at: isoOf(x.at), action: 'watch', type: 'movie', movie: title(x.imdb) } : { id: i, watched_at: isoOf(x.at), action: 'watch', type: 'episode', episode: { season: x.season, number: x.episode }, show: title(x.imdb) })), { 'X-Pagination-Page-Count': String(pages), 'X-Pagination-Page': String(page) });
      }
      if (who === 'simkl' && path === '/sync/all-items/' && req.method === 'GET') {
        const since = Date.parse(u.searchParams.get('date_from') || '') || 0; const es = entries().filter((x) => x.at >= since);
        const by = new Map(); for (const x of es.filter((y) => y.season !== undefined)) { const sh = by.get(x.imdb) ?? new Map(); by.set(x.imdb, sh); const eps = sh.get(x.season) ?? []; sh.set(x.season, eps); eps.push({ number: x.episode, watched_at: isoOf(x.at) }); }
        return send(200, { movies: [...es.filter((x) => x.season === undefined).map((x) => ({ status: 'completed', last_watched_at: isoOf(x.at), movie: title(x.imdb) })), ...Array.from({ length: s.noImdb }, (_, i) => ({ status: 'completed', last_watched_at: isoOf(now), movie: { title: `No id ${i}`, ids: { simkl: 900 + i } } }))], shows: [...by].map(([imdb, sh]) => ({ status: 'watching', show: title(imdb), seasons: [...sh].map(([number, episodes]) => ({ number, episodes })) })) });
      }
      if (path === '/sync/history' && req.method === 'POST') { const r = addBody(s, body || {}, now); s.adds.push(body); return send(201, { added: { movies: r.n, episodes: 0 }, not_found: r.nf }); }
      if (path === '/sync/history/remove' && req.method === 'POST') { s.removes.push(body); return send(200, { deleted: { movies: removeBody(s, body || {}) }, not_found: { movies: [], shows: [] } }); }
      // ---- resume positions, scrobbles
      if (who === 'trakt' && path.startsWith('/sync/playback/')) { const film = path.endsWith('/movies'); return send(200, s.playback.filter((p) => (parts(p.key).season === undefined) === film).map((p, i) => { const x = parts(p.key); return film ? { id: i, progress: p.progress, paused_at: isoOf(p.at), type: 'movie', movie: title(x.imdb) } : { id: i, progress: p.progress, paused_at: isoOf(p.at), type: 'episode', episode: { season: x.season, number: x.episode }, show: title(x.imdb) }; })); }
      if (who === 'simkl' && path === '/sync/playback') return send(200, s.playback.map((p, i) => { const x = parts(p.key); return x.season === undefined ? { id: i, progress: p.progress, paused_at: isoOf(p.at), type: 'movie', movie: title(x.imdb) } : { id: i, progress: p.progress, paused_at: isoOf(p.at), type: 'episode', episode: { season: x.season, number: x.episode }, show: title(x.imdb) }; }));
      if (path.startsWith('/scrobble/')) { const action = path.split('/')[2]; s.scrobbles.push({ action, body }); if (action === 'stop' && body?.progress >= 80) { const k = body.movie ? body.movie.ids.imdb : `${body.show.ids.imdb}:${body.episode.season}:${body.episode.number}`; s.history.set(k, now); touch(s); } return send(201, { action, progress: body?.progress }); }
      // ---- watchlist
      if (who === 'trakt' && path.startsWith('/sync/watchlist/') && req.method === 'GET') { const film = path.endsWith('/movies'); return send(200, s.watchlist.filter((w) => w.film === film).map((w) => (film ? { listed_at: isoOf(now), type: 'movie', movie: w.imdb ? title(w.imdb) : { title: 'No id', ids: { trakt: 1 } } } : { listed_at: isoOf(now), type: 'show', show: w.imdb ? title(w.imdb) : { title: 'No id', ids: { trakt: 1 } } }))); }
      if (who === 'trakt' && path === '/sync/watchlist' && req.method === 'POST') { s.wlAdds.push(body); for (const m of body.movies ?? []) s.watchlist.push({ film: true, imdb: m.ids.imdb }); for (const m of body.shows ?? []) s.watchlist.push({ film: false, imdb: m.ids.imdb }); return send(201, { added: {} }); }
      if (who === 'simkl' && path.startsWith('/sync/all-items/') && path.endsWith('/plantowatch')) { const film = path.includes('/movies/'); const l = s.watchlist.filter((w) => w.film === film); return send(200, film ? { movies: l.map((w) => ({ status: 'plantowatch', movie: w.imdb ? title(w.imdb) : { title: 'No id', ids: { simkl: 1 } } })) } : { shows: l.map((w) => ({ status: 'plantowatch', show: w.imdb ? title(w.imdb) : { title: 'No id', ids: { simkl: 1 } } })) }); }
      if (who === 'simkl' && path === '/sync/add-to-list') { s.wlAdds.push(body); for (const m of body.movies ?? []) s.watchlist.push({ film: true, imdb: m.ids.imdb }); for (const m of body.shows ?? []) s.watchlist.push({ film: false, imdb: m.ids.imdb }); return send(201, {}); }
      return send(404, { error: 'not here', path });
    }, cfg.delay && /\/sync\//.test(req.url) ? cfg.delay : 0));
  });
  return { S, cfg, log, server, listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))), close: () => server.close() };
}
/** The real services' addresses mapped onto the stand-in. */
const toFake = (url, port) => url.replace('https://api.trakt.tv', `http://127.0.0.1:${port}/trakt`).replace('https://api.simkl.com', `http://127.0.0.1:${port}/simkl`);
module.exports = { makeFake, toFake };
