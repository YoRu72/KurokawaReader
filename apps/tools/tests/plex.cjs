// node tests/plex.cjs [--shots <dir>]: Plex and the media servers' libraries matched to the catalogue's titles, with
// made-up servers, titles and plex.tv answers only — nothing reaches the network.
// Off the page (src/media/plex.ts, index.ts, report.ts compiled with stubs): the PIN made and asked again until linked,
// the account's servers with their address (a direct, local one before a relay); a title's ids from its guids; a
// library read whole, page by page (Plex's container start; Jellyfin's StartIndex), episodes given their show's ids;
// a film's and a show's copies by IMDb or TMDB id; the episode to go on with (half-way, else after the last watched);
// «Continue watching»'s half-watched list; the player's reports (Plex's timeline and scrobble, Jellyfin's session and
// played mark) and the copy kept up to date.
// In the app (dist/, the web build, plex.tv and the servers stubbed): Videos → Servers → Add → Plex: «Sign in with
// Plex», the code shown while waiting, two servers to choose from; the chosen one's libraries browsed to a film and
// a show's episodes, a film played straight from it with its token, the timeline told on closing; its library read
// in the background; a film's title page with «On my server» and «Resume from my server» playing the server's file;
// a series' page with the episode to go on with and «Choose an episode»; the TV tab's «Continue watching» with the
// server's half-watched episode. Phone 390 wide (48 px targets) and computer 1258 wide, dark, English; Arabic mirrored.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const args = process.argv.slice(2); const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

/* ---------- made-up library ---------- */
const PART = '/library/parts/11/1/Made.Up.Film.mkv';
const FILM = { ratingKey: '10', type: 'movie', title: 'Paper Meridian', year: 2021, duration: 6000000, viewOffset: 600000, lastViewedAt: 1700000000, thumb: '/library/metadata/10/thumb/1', Guid: [{ id: 'imdb://tt0000001' }, { id: 'tmdb://901' }], Media: [{ Part: [{ key: PART, size: 2e9 }] }] };
const SHOW = { ratingKey: '20', type: 'show', title: 'Lighthouse Nights', year: 2019, leafCount: 3, Guid: [{ id: 'imdb://tt0000002' }, { id: 'tvdb://7002' }] };
const EP = (n, extra) => ({ ratingKey: String(20 + n), type: 'episode', title: ['Fog', 'Signal', 'Tide'][n - 1], grandparentTitle: 'Lighthouse Nights', grandparentRatingKey: '20', parentIndex: 1, index: n, duration: 1500000, Guid: [{ id: `imdb://tt99${n}` }], Media: [{ Part: [{ key: `/library/parts/2${n}/1/ep${n}.mkv` }] }], ...extra });
const EPS = [EP(1, { viewCount: 1, lastViewedAt: 1700000100 }), EP(2, { viewOffset: 300000, lastViewedAt: 1700000200 }), EP(3, {})];
const SEASON = { ratingKey: '30', type: 'season', title: 'Season 1', index: 1, parentRatingKey: '20' };
/** The stand-in Plex server's answers (path → body), the same off the page and in it. */
function plexAnswer(u) {
  const url = new URL(u); const p = url.pathname; const type = url.searchParams.get('type');
  const MC = (o) => ({ MediaContainer: o });
  if (p === '/') return MC({ friendlyName: 'Den' });
  if (p === '/library/sections') return MC({ Directory: [{ key: '1', type: 'movie', title: 'Films' }, { key: '2', type: 'show', title: 'Shows' }, { key: '3', type: 'artist', title: 'Other' }] });
  if (p === '/library/sections/1/all') return MC({ Metadata: [FILM], totalSize: 1 });
  if (p === '/library/sections/2/all') return type === '4' ? MC({ Metadata: EPS, totalSize: 3 }) : MC({ Metadata: [SHOW], totalSize: 1 });
  if (p === '/library/metadata/20/children') return MC({ Metadata: [SEASON] });
  if (p === '/library/metadata/30/children') return MC({ Metadata: EPS });
  if (p === '/library/metadata/10') return MC({ Metadata: [{ ...FILM, Media: [{ Part: [{ key: PART, Stream: [{ streamType: 1, codec: 'h264' }, { streamType: 3, codec: 'ass', title: 'Signs' }, { streamType: 3, key: '/library/streams/77', languageCode: 'eng', displayTitle: 'English (SRT External)' }] }] }] }] });
  if (p === '/:/timeline' || p === '/:/scrobble') return {};
  return null;
}
const PLEX_TV = { pin: { id: 4242, code: 'MADE', expiresAt: new Date(Date.now() + 600000).toISOString() },
  resources: [{ name: 'Den', provides: 'server', owned: true, presence: true, accessToken: 'SRVTOK', clientIdentifier: 'den1', connections: [{ uri: 'https://relay.plex.test:443', relay: true }, { uri: 'http://plex.test:32400', local: true }, { uri: 'https://remote.plex.test:32400', local: false }] },
    { name: 'Friend', provides: 'server', owned: false, presence: false, accessToken: 'FTOK', clientIdentifier: 'fr1', connections: [{ protocol: 'http', address: 'friend.plex.test', port: 32400 }] },
    { name: 'A player', provides: 'player', accessToken: 'X', connections: [{ uri: 'http://player.test' }] }] };

/* ---------- off the page ---------- */
const STUBS = {
  settings: `export const getSettings = () => globalThis.__settings; export const updateSettings = (p) => Object.assign(globalThis.__settings, p);`,
  native: `export const nativePlatform = () => 'web';`,
  http: `export const request = (u, i) => globalThis.__http(u, i || {});`,
  db: `const m = new Map(); export const db = { getMeta: async (k) => m.get(k), setMeta: async (k, v) => { m.set(k, JSON.parse(JSON.stringify(v))); }, deleteMeta: async (k) => { m.delete(k); } };`,
};
const REAL = new Set(['media/plex', 'media/index', 'media/report']);
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return REAL.has(rel) ? undefined : { path: rel, namespace: 'stub' }; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] ?? 'export {};', loader: 'js' }));
} };
async function offPage() {
  const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
  globalThis.__settings = { mediaServers: [] };
  const calls = []; let pinAsks = 0; const jfPages = [];
  globalThis.__http = async (u, i) => {
    calls.push([i.method || 'GET', u, i.headers || {}, i.body]);
    const J = (o, status = 200) => ({ status, headers: {}, body: JSON.stringify(o) });
    if (u.startsWith('https://plex.tv/api/v2/pins?')) return J(PLEX_TV.pin, 201);
    if (u === 'https://plex.tv/api/v2/pins/4343') { globalThis.__abortMid?.abort(); return J({ id: 4343, authToken: 'LATE' }); }
    if (u === 'https://plex.tv/api/v2/pins/4242') return J(++pinAsks < 3 ? { id: 4242 } : { id: 4242, authToken: 'USERTOK' });
    if (u.startsWith('https://plex.tv/api/v2/resources')) return J(i.headers['X-Plex-Token'] === 'USERTOK' ? PLEX_TV.resources : []);
    if (u.startsWith('http://plex.test:32400')) {
      // (Paged: two at a time when the episodes are asked, to read every page.)
      const url = new URL(u); if (url.searchParams.get('type') === '4') { const st = Number(i.headers['X-Plex-Container-Start']); return J({ MediaContainer: { Metadata: EPS.slice(st, st + 2), totalSize: 3 } }); }
      const a = plexAnswer(u); return a ? J(a) : { status: 404, headers: {}, body: '' };
    }
    if (u.startsWith('http://jelly.test/Users/U1/Items?')) {
      const st = Number(new URL(u).searchParams.get('StartIndex')); jfPages.push(st);
      const all = [{ Id: 'j1', Type: 'Movie', Name: 'Paper Meridian', ProviderIds: { Imdb: 'tt0000001', Tmdb: '901' }, UserData: { Played: true } }, { Id: 'js', Type: 'Series', Name: 'Glass Orchard', ProviderIds: { Tmdb: '555' } },
        { Id: 'je1', Type: 'Episode', Name: 'Seed', SeriesId: 'js', ParentIndexNumber: 2, IndexNumber: 1, RunTimeTicks: 15e9, UserData: { PlaybackPositionTicks: 9e8, LastPlayedDate: '2026-01-02T00:00:00Z' } }];
      return J({ Items: st === 0 ? all.slice(0, 2) : all.slice(2), TotalRecordCount: 3 });
    }
    return { status: 200, headers: {}, body: '{}' };
  };
  const out = await esb.build({ stdin: { contents: `export * as P from './media/plex'; export * as I from './media/index'; export * as R from './media/report';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { P, I, R } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  // The PIN, asked until linked; the servers.
  const pin = await P.plexPin();
  ok('a strong PIN made with the app\'s client id', pin.code === 'MADE' && calls[0][0] === 'POST' && /strong=true/.test(calls[0][1]) && calls[0][2]['X-Plex-Client-Identifier'] === P.clientId() && calls[0][2]['X-Plex-Product'] === 'Kurokawa Tools');
  ok('the sign-in page: Plex\'s own, with the code', /^https:\/\/app\.plex\.tv\/auth#\?/.test(pin.authUrl) && /code=MADE/.test(pin.authUrl) && pin.authUrl.includes(`clientID=${P.clientId()}`));
  const tok = await P.plexWaitToken(pin, undefined, 1); ok('asked again until linked', tok === 'USERTOK' && pinAsks === 3);
  let expired = ''; await P.plexWaitToken({ id: 1, expires: Date.now() - 1 }).catch((e) => { expired = e.message; }); ok('an expired PIN says so', expired === 'expired');
  const ab = new AbortController(); setTimeout(() => ab.abort(), 5); let aborted = ''; await P.plexWaitToken({ id: 4242, expires: Date.now() + 60000 }, ab.signal, 50).catch((e) => { aborted = e.name; }); ok('cancelled when the sheet closes', aborted === 'AbortError');
  // (Cancelled while a poll is out: its token is not used, and no later wait hangs on the spent signal.)
  globalThis.__abortMid = new AbortController(); let mid = ''; await P.plexWaitToken({ id: 4343, expires: Date.now() + 60000 }, globalThis.__abortMid.signal, 1).then((tk) => { mid = `token ${tk}`; }, (e) => { mid = e.name; }); ok('cancelled during a poll: no token', mid === 'AbortError', mid);
  let pre = ''; await P.plexWaitToken({ id: 4242, expires: Date.now() + 60000 }, globalThis.__abortMid.signal, 1).catch((e) => { pre = e.name; }); ok('an already cancelled wait stops at once', pre === 'AbortError', pre);
  const found = await P.plexServers(tok);
  ok('only servers, each with its address: a local direct one before a relay; host:port built when no uri', found.length === 2 && found[0].url === 'http://plex.test:32400' && found[0].token === 'SRVTOK' && found[0].owned && found[1].url === 'http://friend.plex.test:32400' && !found[1].owned && !found[1].available, found);
  // Ids, items.
  ok('ids from the guids', JSON.stringify(P.guidIds(FILM)) === JSON.stringify({ imdb: 'tt0000001', tmdb: 901 }) && P.guidIds({ Guid: [{ id: 'imdb://nope' }, { id: 'tmdb://0' }] }).imdb === undefined);
  const fi = I.plexItem(FILM); ok('a film item: its file, where it was left', fi.kind === 'movie' && fi.part === PART && fi.pos === 600000 && fi.seenAt === 1700000000000 && !fi.played);
  ok('a season is not an item', I.plexItem(SEASON) === null);
  // Read whole.
  const den = { id: 'den', type: 'plex', name: 'Den', url: 'http://plex.test:32400', user: '', token: 'SRVTOK' };
  const jelly = { id: 'jf', type: 'jellyfin', name: 'Attic', url: 'http://jelly.test', user: 'me', token: 'JT', userId: 'U1' };
  globalThis.__settings.mediaServers = [den, jelly, { id: 'dav', type: 'webdav', name: 'NAS', url: 'http://nas.test', user: 'u' }];
  const steps = []; const sum = await I.syncServer(den, (d, t) => steps.push([d, t]));
  ok('Plex read whole: films, shows, every episode page', sum.movies === 1 && sum.shows === 1 && sum.episodes === 3 && sum.unmatched === 0, sum);
  ok('Plex paged by the container start', calls.filter((c) => /type=4/.test(c[1])).map((c) => c[2]['X-Plex-Container-Start']).join() === '0,2' && calls.every((c) => !c[1].startsWith('http://plex.test') || c[2]['X-Plex-Token'] === 'SRVTOK'));
  const ix = await I.indexOf('den'); ok('episodes carry their show\'s ids', ix.items.filter((x) => x.kind === 'episode').every((x) => x.imdb === 'tt0000002' && x.tvdb === 7002));
  const js = await I.syncServer(jelly); ok('Jellyfin read whole, page by page, with its ids', js.movies === 1 && js.shows === 1 && js.episodes === 1 && jfPages.join() === '0,2', [js, jfPages]);
  const je = (await I.indexOf('jf')).items.find((x) => x.id === 'je1'); ok('a Jellyfin episode: its show\'s TMDB id, where it was left', je.tmdb === 555 && je.season === 2 && je.pos === 90000 && je.dur === 1500000);
  // Copies.
  const films = await I.copiesOf({ imdb: 'tt0000001', kind: 'movie' }); ok('a film on both servers', films.map((c) => c.srv.id).join() === 'den,jf');
  ok('by TMDB id too', (await I.copiesOf({ tmdb: 901, kind: 'movie' })).length === 2 && (await I.copiesOf({ tmdb: 555, kind: 'series' })).length === 1);
  const show = await I.copiesOf({ imdb: 'tt0000002', kind: 'series' }); ok('a show\'s episodes, never the show itself', show.length === 3 && show.every((c) => c.item.kind === 'episode'));
  ok('none for another title', (await I.copiesOf({ imdb: 'tt0000009', kind: 'movie' })).length === 0);
  const nx = I.nextOnServer(show); ok('go on with the one left half-way', nx.item.episode === 2);
  ok('else the one after the last watched', I.nextOnServer(show.map((c) => ({ ...c, item: { ...c.item, pos: undefined } }))).item.episode === 2 && I.nextOnServer(show.map((c) => ({ ...c, item: { ...c.item, pos: undefined, played: true } }))).item.episode === 1);
  ok('the stream: the file with the token', I.streamUrl(films[0]) === `http://plex.test:32400${PART}?X-Plex-Token=SRVTOK` && I.streamUrl(films[1]) === 'http://jelly.test/Videos/j1/stream?static=true&api_key=JT');
  const half = await I.halfWatched(); ok('half-watched, latest first', half.map((c) => c.item.id).join() === 'je1,22,10', half.map((c) => c.item.id));
  // Reports.
  class V extends EventTarget { constructor() { super(); this.currentTime = 0; this.duration = 1500; this.paused = true; } }
  const v = new V(); const rep = R.attachServerReport(v, { srv: 'den', srvItem: '22' }); calls.length = 0;
  v.currentTime = 400; v.paused = false; v.dispatchEvent(new Event('playing')); v.paused = true; v.dispatchEvent(new Event('pause')); await new Promise((r) => setTimeout(r, 10));
  const tl = calls.filter((c) => c[1].includes('/:/timeline')).map((c) => new URL(c[1]).searchParams);
  ok('Plex told it plays, then pauses, with where and how long', tl.length === 2 && tl[0].get('state') === 'playing' && tl[1].get('state') === 'paused' && tl[0].get('time') === '400000' && tl[0].get('duration') === '1500000' && tl[0].get('ratingKey') === '22');
  v.currentTime = 700; rep.close(); await new Promise((r) => setTimeout(r, 10));
  ok('stopped on closing; the copy kept at that place', calls.some((c) => /state=stopped/.test(c[1]) && /time=700000/.test(c[1])) && (await I.indexOf('den')).items.find((x) => x.id === '22').pos === 700000);
  const rep2 = R.attachServerReport(v, { srv: 'den', srvItem: '23' }); rep2.watched(); rep2.close(); await new Promise((r) => setTimeout(r, 10));
  ok('watched: scrobbled on Plex, kept as watched', calls.some((c) => /\/:\/scrobble\?key=23&identifier=com\.plexapp\.plugins\.library/.test(c[1])) && (await I.indexOf('den')).items.find((x) => x.id === '23').played === true);
  calls.length = 0; const rj = R.attachServerReport(v, { srv: 'jf', srvItem: 'je1' }); v.dispatchEvent(new Event('playing')); rj.watched(); rj.close(); await new Promise((r) => setTimeout(r, 10));
  ok('Jellyfin: a playing session, the played mark, stopped', ['/Sessions/Playing', '/Sessions/Playing/Progress', '/Users/U1/PlayedItems/je1', '/Sessions/Playing/Stopped'].every((p) => calls.some((c) => c[0] === 'POST' && c[1] === `http://jelly.test${p}`)) && /Token="JT"/.test(calls[0][2].authorization));
  ok('none for WebDAV nor an unknown server', R.attachServerReport(v, { srv: 'dav', srvItem: 'x' }) === null && R.attachServerReport(v, { srv: 'gone', srvItem: 'x' }) === null);
  // The server's subtitle files (its external streams; the file's own tracks left to the player).
  const subs = await P.plexSubtitles(den, '10'); ok('Plex: the subtitle files beside the video, with the token', subs.length === 1 && subs[0].url === 'http://plex.test:32400/library/streams/77?X-Plex-Token=SRVTOK' && subs[0].lang === 'eng' && subs[0].name === 'English (SRT External)', subs);
  ok('none when the server has none or cannot say', (await P.plexSubtitles(den, '404')).length === 0);
  // Handed to another app: what it told back reported once back.
  calls.length = 0; await R.reportExternal({ srv: 'den', srvItem: '21' }, { pos: 120, dur: 1500, watched: false });
  ok('another app stopped at 2:00: Plex told «stopped» there, the copy kept', calls.some((c) => /\/:\/timeline\?/.test(c[1]) && /state=stopped/.test(c[1]) && /time=120000/.test(c[1]) && /ratingKey=21/.test(c[1])) && (await I.indexOf('den')).items.find((x) => x.id === '21').pos === 120000);
  calls.length = 0; await R.reportExternal({ srv: 'den', srvItem: '24' }, { watched: false }); ok('another app told nothing: the server left alone', calls.length === 0);
  calls.length = 0; await R.reportExternal({ srv: 'jf', srvItem: 'je1' }, { pos: 30, dur: 1500, watched: true });
  ok('another app watched it: Jellyfin\'s played mark', calls.some((c) => c[0] === 'POST' && c[1] === 'http://jelly.test/Users/U1/PlayedItems/je1') && !calls.some((c) => /Stopped/.test(c[1])));
  calls.length = 0; await R.reportExternal({ srv: 'jf', srvItem: 'je1' }, { pos: 30, dur: 1500, watched: false });
  ok('Jellyfin told where another app stopped', calls.some((c) => c[1] === 'http://jelly.test/Sessions/Playing/Stopped' && JSON.parse(c[3]).PositionTicks === 3e8 && JSON.parse(c[3]).ItemId === 'je1'));
  await I.forgetIndex('jf'); ok('a removed server\'s copy forgotten', (await I.indexOf('jf')) === null);
}

/* ---------- in the app ---------- */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const MOVIE_META = { id: 'tt0000001', imdb_id: 'tt0000001', type: 'movie', name: 'Paper Meridian', poster: '', releaseInfo: '2021', genres: ['Drama'], description: 'A made-up film.', moviedb_id: 901 };
const SERIES_META = { id: 'tt0000002', imdb_id: 'tt0000002', type: 'series', name: 'Lighthouse Nights', poster: '', releaseInfo: '2019–', genres: ['Mystery'], description: 'A made-up show.',
  videos: [1, 2, 3].map((n) => ({ id: `tt0000002:1:${n}`, season: 1, episode: n, name: ['Fog', 'Signal', 'Tide'][n - 1], released: `2019-01-0${n}T00:00:00.000Z` })) };
async function inApp(lang, vp, phone, tag) {
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const seen = []; let pinAsks = 0;
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = r.request().url(); if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); seen.push(u);
    if (u.startsWith('https://plex.tv/api/v2/pins?')) return r.fulfill({ status: 201, headers: cors, json: PLEX_TV.pin });
    if (u === 'https://plex.tv/api/v2/pins/4242') return r.fulfill({ headers: cors, json: ++pinAsks < 2 ? { id: 4242 } : { id: 4242, authToken: 'USERTOK' } });
    if (u.startsWith('https://plex.tv/api/v2/resources')) return r.fulfill({ headers: cors, json: PLEX_TV.resources });
    if (u.startsWith('http://plex.test:32400/library/streams/77')) return r.fulfill({ headers: { ...cors, 'content-type': 'text/plain' }, body: '1\n00:00:01,000 --> 00:00:04,000\nA made-up line\n' });
    if (u.startsWith('http://plex.test:32400')) { const a = plexAnswer(u); return a ? r.fulfill({ headers: cors, json: a }) : r.fulfill({ status: 404, headers: cors, body: '' }); }
    if (/cinemeta/.test(u)) { if (/\/meta\/movie\/tt0000001/.test(u)) return r.fulfill({ headers: cors, json: { meta: MOVIE_META } }); if (/\/meta\/series\/tt0000002/.test(u)) return r.fulfill({ headers: cors, json: { meta: SERIES_META } }); return r.fulfill({ headers: cors, json: { metas: [] } }); }
    return r.fulfill({ status: 404, headers: cors, body: '' });
  });
  await p.addInitScript(([lang]) => {
    if (sessionStorage.getItem('px-seeded')) return; sessionStorage.setItem('px-seeded', '1');
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', uiMode: 'dark' }));
    window.open = () => null;
  }, [lang]);
  const web = http.createServer((req, res) => { let f = decodeURIComponent(req.url.split('?')[0]); if (f === '/') f = '/index.html'; const fp = path.join(DIST, f); if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); fs.createReadStream(fp).pipe(res); }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}/`;
  const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}-${tag}.png`) }); };
  const go = async (hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(400); };
  const en = lang === 'en';
  await p.goto(BASE); await p.waitForSelector('.view', { timeout: 15000 });
  // Sign in.
  await go('#/videos?tab=servers'); await p.locator('.videos-view .btn.primary').last().click(); await p.waitForSelector('.sheet');
  await p.locator('.sheet .row .pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: 'Plex' }).last().click(); await p.waitForTimeout(200);
  ok(`${tag}: Plex asks no address nor password`, await p.evaluate(() => [...document.querySelectorAll('.sheet input')].every((i) => i.hidden || i.offsetParent === null)));
  await p.locator('.sheet .btn.primary:visible').click();
  await p.waitForSelector('.sheet .plex-picks .video-folder', { timeout: 10000 });
  const picks = await p.$$eval('.sheet .plex-picks .video-folder', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ')));
  ok(`${tag}: two servers to choose from, yours and a friend's (offline)`, picks.length === 2 && /Den/.test(picks[0]) && /Friend/.test(picks[1]), picks);
  if (phone) { const hs = await p.$$eval('.sheet .plex-picks .video-folder, .sheet .sheet-actions .btn', (e) => e.filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().height)); ok(`${tag}: 48 px targets`, hs.every((x) => x >= 48), hs); }
  await shot('plex-signin');
  await p.locator('.sheet .plex-picks .video-folder', { hasText: 'Den' }).click();
  await p.waitForSelector('.video-folder:has-text("Films")', { timeout: 10000 });
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).mediaServers[0]);
  ok(`${tag}: the server kept with its token and address`, saved.type === 'plex' && saved.token === 'SRVTOK' && saved.url === 'http://plex.test:32400');
  ok(`${tag}: only film and show libraries`, (await p.$$('.videos-list .video-folder')).length === 2);
  await p.click('.video-folder:has-text("Shows")'); await p.waitForSelector('.video-folder:has-text("Lighthouse Nights")'); await p.click('.video-folder:has-text("Lighthouse Nights")');
  await p.waitForSelector('.video-folder:has-text("Season 1")'); await p.click('.video-folder:has-text("Season 1")'); await p.waitForSelector('.video-row:has-text("Signal")');
  const eprow = await p.$eval('.video-row:has-text("Signal")', (e) => e.innerText.replace(/\s+/g, ' ')); ok(`${tag}: a season's episodes with their number and progress`, /S1E2/.test(eprow) && !!(await p.$('.video-row:has-text("Signal") .video-prog')), eprow);
  await shot('plex-browse');
  await go('#/videos?tab=servers'); await p.click('.video-folder:has-text("Den") .grow'); await p.click('.video-folder:has-text("Films")'); await p.waitForSelector('.video-row:has-text("Paper Meridian")');
  await p.click('.video-row:has-text("Paper Meridian")'); await p.waitForSelector('.kt-player video', { timeout: 10000 });
  ok(`${tag}: a film played straight from the server with its token`, (await p.$eval('.kt-player video', (v) => v.getAttribute('src'))) === `http://plex.test:32400${PART}?X-Plex-Token=SRVTOK`);
  await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close'))); await p.waitForTimeout(600);
  ok(`${tag}: a video that never started: the server's resume point left alone`, !seen.some((u) => /\/:\/timeline/.test(u)), seen.filter((u) => /timeline/.test(u)));
  ok(`${tag}: the library read in the background`, seen.some((u) => /sections\/2\/all\?includeGuids=1&type=4/.test(u)));
  // A film's page.
  await go('#/tv/movie/tt0000001'); await p.waitForSelector('.srv-card', { timeout: 10000 });
  const card = await p.$eval('.srv-card', (e) => e.innerText.replace(/\s+/g, ' '));
  ok(`${tag}: a film's page: on my server, resume`, (en ? /On my server/i.test(card) && /Resume from my server/.test(card) && /Left at 10:00/.test(card) : /على خادمي/.test(card)) && /Den/.test(card), card);
  // (Nothing but the head's own summary and the empty place of «Where were you?» between them; a wide window has the summary beside, in a column of its own.)
  const under = () => p.evaluate(() => { const c = document.querySelector('.srv-card'); const over = []; for (let e = c; e;) { if (e.classList.contains('anime-head')) return over; const up = e.previousElementSibling; if (!up) { e = e.parentElement; continue; } e = up; if (e.getBoundingClientRect().height && !e.classList.contains('anime-synopsis') && !e.classList.contains('anime-head')) over.push(e.className); } return ['no head above']; });
  { const o = await under(); ok(`${tag}: the card right under the title's head`, !o.length, o); }
  if (phone) { const bh = await p.$eval('.srv-card .srv-play', (b) => b.getBoundingClientRect().height); ok(`${tag}: its button 48 px`, bh >= 48, bh); }
  await shot('plex-film');
  await p.click('.srv-card .srv-play'); await p.waitForSelector('.kt-player video', { timeout: 10000 });
  ok(`${tag}: played from the server's file`, (await p.$eval('.kt-player video', (v) => v.getAttribute('src'))) === `http://plex.test:32400${PART}?X-Plex-Token=SRVTOK`);
  await p.waitForTimeout(800); ok(`${tag}: the server's subtitle file loaded with it`, seen.some((u) => /\/library\/metadata\/10\?includeExternalMedia=1/.test(u)) && seen.some((u) => /\/library\/streams\/77\?X-Plex-Token=SRVTOK/.test(u)), seen.filter((u) => /streams|metadata\/10/.test(u)));
  await p.$eval('.kt-player video', (v) => v.dispatchEvent(new Event('playing'))); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close'))); await p.waitForTimeout(600);
  ok(`${tag}: once playing, the server told (its timeline), stopped on closing`, seen.some((u) => /\/:\/timeline\?ratingKey=10&.*state=playing/.test(u)) && seen.some((u) => /\/:\/timeline\?ratingKey=10&.*state=stopped/.test(u)), seen.filter((u) => /timeline/.test(u)));
  // A series' page.
  await go('#/tv/series/tt0000002'); await p.waitForSelector('.srv-card', { timeout: 10000 });
  const sc = await p.$eval('.srv-card', (e) => e.innerText.replace(/\s+/g, ' '));
  ok(`${tag}: a show's page: the episode to go on with, the count`, en ? /Resume from my server · S1E2/.test(sc) && /Episodes on your server: 3/.test(sc) : /[2٢]/.test(sc), sc);
  { const o = await under(); ok(`${tag}: a show's page: the card over the episodes too, right under the head`, !o.length, o); }
  if (lang === 'ar') { const [a, b] = await p.$$eval('.srv-card .row-actions .btn', (e) => e.map((x) => [x.getBoundingClientRect().right, x.getBoundingClientRect().top])); ok(`${tag}: mirrored (the first button on the right, or above)`, a[0] >= b[0] && (a[0] > b[0] || a[1] < b[1]) && await p.$eval('.srv-card', (e) => getComputedStyle(e).direction === 'rtl'), [a, b]); }
  await shot('plex-series');
  await p.click('.srv-card .srv-choose'); await p.waitForSelector('.sheet .srv-ep');
  ok(`${tag}: every episode the server has, to choose`, (await p.$$('.sheet .srv-ep')).length === 3);
  if (SHOTS) await p.waitForTimeout(500); await shot('plex-choose');
  await p.locator('.sheet .srv-ep').nth(2).click(); await p.waitForSelector('.kt-player video', { timeout: 10000 });
  ok(`${tag}: the chosen episode played`, /\/library\/parts\/23\/1\/ep3\.mkv\?X-Plex-Token=SRVTOK$/.test(await p.$eval('.kt-player video', (v) => v.getAttribute('src'))));
  await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close'))); await p.waitForTimeout(500);
  // Continue watching.
  await go('#/tv?tab=browse'); await p.waitForSelector('.srv-cont', { timeout: 10000 });
  const cont = await p.$$eval('.srv-cont', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ')));
  ok(`${tag}: «Continue watching» with what was left half-way on the server`, cont.some((x) => /Lighthouse Nights/.test(x) && /Den/.test(x)), cont);
  await shot('plex-continue');
  ok(`${tag}: no page errors`, !errors.length, errors);
  await br.close(); web.close();
}

(async () => {
  await offPage();
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no dist (npm run build first)'); process.exit(1); }
  await inApp('en', { width: 390, height: 844 }, true, 'phone');
  await inApp('en', { width: 1258, height: 800 }, false, 'pc');
  await inApp('ar', { width: 390, height: 844 }, true, 'phone-ar');
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
