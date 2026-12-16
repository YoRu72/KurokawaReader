// A stand-in for the Stremio account API (only the calls the app makes: login, logout, datastoreMeta/Get/Put of the
// library, addonCollectionGet) and the catalogue's title data, on 127.0.0.1 — the tests never reach the real sites.
// Paths: /api/<call> and /cinemeta/meta/<type>/<id>.json. Made-up titles only. `fail` scripts trouble: `put` answers
// 503 that many times, `down` cuts every request. A helper, not a test.
const http = require('node:http');

// (A made-up account, assembled at run time.)
const ACCOUNT = { email: ['viewer', 'example.test'].join('@'), password: ['pw', 'fake', '31'].join('-') };
const SHOWS = {
  tt0200001: { name: 'Harbour Lights', videos: [[0, 1], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [2, 1], [2, 2], [2, 3]] },
};
const FILMS = { tt0100001: 'The Paper Kite', tt0100002: 'Quiet Orchard', tt0100009: 'Glass Meridian', tt0100003: 'Lantern Street' };

function makeFake() {
  const S = { sessions: new Set(), items: new Map(), addons: [], log: [], fail: { put: 0, down: false }, delay: 0, logouts: 0 };
  const mint = () => ['sk', Math.random().toString(36).slice(2, 10), Date.now().toString(36)].join('-');
  const meta = (type, id) => {
    if (type === 'series' && SHOWS[id]) { const s = SHOWS[id]; return { id, imdb_id: id, type, name: s.name, poster: `https://img.example/${id}.jpg`, videos: s.videos.map(([season, episode], i) => ({ id: `${id}:${season}:${episode}`, season, episode, name: `Part ${episode}`, released: new Date(Date.UTC(2020, 0, 1 + i * 7)).toISOString() })) }; }
    if (type === 'movie' && FILMS[id]) return { id, imdb_id: id, type, name: FILMS[id], poster: `https://img.example/${id}.jpg` };
    return null;
  };
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => setTimeout(() => {
      if (S.fail.down) { req.socket.destroy(); return; }
      const u = new URL(req.url, 'http://x'); let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      const send = (status, j) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(j)); };
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'POST, GET, OPTIONS' }); return res.end(); }
      const cm = /^\/cinemeta\/meta\/(movie|series)\/([^/]+)\.json$/.exec(u.pathname);
      if (cm) { const m = meta(cm[1], cm[2]); return m ? send(200, { meta: m }) : send(404, {}); }
      const call = u.pathname.replace(/^\/api\//, ''); S.log.push({ call, body });
      if (call === 'login') { if (body?.email === ACCOUNT.email && body?.password === ACCOUNT.password) { const k = mint(); S.sessions.add(k); return send(200, { result: { authKey: k, user: { _id: 'u1', email: ACCOUNT.email } } }); } return send(200, { error: { message: 'Wrong password', code: 3 } }); }
      if (!S.sessions.has(body?.authKey)) return send(200, { error: { message: 'Session does not exist', code: 1 } });
      if (call === 'logout') { S.sessions.delete(body.authKey); S.logouts++; return send(200, { result: { success: true } }); }
      if (call === 'datastoreMeta') return send(200, { result: [...S.items.values()].map((i) => [i._id, Date.parse(i._mtime)]) });
      if (call === 'datastoreGet') return send(200, { result: body.all ? [...S.items.values()] : (body.ids ?? []).map((id) => S.items.get(id)).filter(Boolean) });
      if (call === 'datastorePut') { if (S.fail.put > 0) { S.fail.put--; return send(503, { error: 'down' }); } for (const c of body.changes ?? []) S.items.set(c._id, JSON.parse(JSON.stringify(c))); return send(200, { result: { success: true } }); }
      if (call === 'addonCollectionGet') return send(200, { result: { addons: S.addons, lastModified: new Date().toISOString() } });
      return send(404, { error: 'no such call' });
    }, S.delay));
  });
  return {
    S, ACCOUNT, server, meta,
    listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))),
    close: () => server.close(),
    item: (o) => { const at = o.at ?? new Date().toISOString(); const i = { _id: o.id, type: o.type ?? 'movie', name: o.name ?? FILMS[o.id] ?? SHOWS[o.id]?.name ?? o.id, poster: o.poster ?? null, removed: o.removed ?? false, temp: o.temp ?? false, _ctime: at, _mtime: at, state: { lastWatched: at, timeOffset: 0, duration: 0, flaggedWatched: 0, timesWatched: 0, video_id: null, watched: null, ...(o.state ?? {}) } }; S.items.set(o.id, i); return i; },
  };
}
/** A real site's address mapped onto the stand-in. */
const toFake = (url, port) => url.replace(/^https:\/\/api\.strem\.io\/api\//, `http://127.0.0.1:${port}/api/`).replace(/^https:\/\/v3-cinemeta\.strem\.io\/meta\//, `http://127.0.0.1:${port}/cinemeta/meta/`);

module.exports = { makeFake, toFake, ACCOUNT, SHOWS, FILMS };
