// node tests/relcal.cjs: the release calendar (src/views/releaseCal.ts) and the schedules' «Yours». Its logic alone
// (src/tv/calendarCore.ts, no browser): each source turned into the month's items, the filter, days grouped yours first,
// the pool that looks titles up a few at a time; the week's first day as set. Then the page against made-up sources
// (the schedule service, AniList, the catalogue, the dub schedule — every other address refused): the TV schedule's
// «Month», the cells and today, a day's sheet, the filters, «Yours» from the catalogue, the options (Monday first, large
// posters), the arrows and «Today», back to «Week»; Arabic right to left; a wide window's cards and «+N more»; the anime
// schedule's «Yours». RC_SHOTS=<dir> also saves pictures.
const esbuild = require('esbuild'); const path = require('node:path'); const http = require('node:http'); const fs = require('node:fs');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const load = (f) => { const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports; };
const C = load('src/tv/calendarCore.ts'); const G = load('src/anime/monthGrid.ts');

/* ---------- the made-up month ---------- */
const now = new Date(); const Y = now.getFullYear(); const M = now.getMonth(); const pad = (n) => String(n).padStart(2, '0');
// (Three days of this month outside the week the week lists show: from yesterday to eight days on.)
const [D1, D2, D3, D4] = [8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28].filter((d) => d < now.getDate() - 1 || d > now.getDate() + 8).slice(0, 4);
const key = (d) => `${Y}-${pad(M + 1)}-${pad(d)}`; const at = (d, hr = 20) => new Date(Y, M, d, hr, 0, 0).getTime();
const prev = G.shiftMonth(Y, M, -1); const next = G.shiftMonth(Y, M, 1);

/* ---------- the logic ---------- */
{
  const show = (id, name, imdb) => ({ id, name, image: { medium: 'http://static.tvmaze.com/s.jpg' }, externals: { imdb }, webChannel: { name: 'Made-up Net' } });
  const eps = [{ id: 1, season: 1, number: 4, name: 'Hour 4', airstamp: new Date(at(D1)).toISOString(), _embedded: { show: show(1, 'Night Shift', 'tt1234567') } },
    { id: 1, season: 1, number: 4, name: 'Hour 4', airstamp: new Date(at(D1)).toISOString(), _embedded: { show: show(1, 'Night Shift', 'tt1234567') } },
    { id: 2, season: 1, number: 1, name: 'Pilot', airstamp: new Date(at(D1)).toISOString(), _embedded: { show: { id: 2, name: 'No Id', externals: {} } } }];
  const tv = C.fromMaze(eps, new Set(['tt1234567']));
  ok('schedule days: each episode once, shows without an IMDb id left out', tv.length === 1, tv);
  ok('schedule days: day, mine, link at the season, https picture, S/E hint', tv[0].day === key(D1) && tv[0].mine && tv[0].href === '/tv/series/tt1234567?s=1' && tv[0].poster.startsWith('https:') && C.epHint(tv[0]) === 'S01E04' && tv[0].net === 'Made-up Net', tv[0]);
  const ser = C.fromSeries({ id: 'tt7', name: 'Seven', videos: [{ season: 0, episode: 0, released: new Date(at(D1)).toISOString() }, { season: 2, episode: 1, name: 'Dawn', released: new Date(at(D2)).toISOString() }, { season: 2, episode: 2, released: new Date(Y, M + 1, 3).toISOString() }, { season: 2, episode: 3 }] }, Y, M);
  ok('a series\' own episodes: only the month\'s, no 0×0, none without a date', ser.length === 1 && ser[0].id === 'tt7:2:1' && ser[0].mine && ser[0].epName === 'Dawn', ser);
  const air = C.fromAiring([{ airingAt: at(D1) / 1000, episode: 5, media: { id: 11, title: 'A', entry: { status: 'CURRENT' } } }, { airingAt: at(D1) / 1000, episode: 5, media: { id: 11, title: 'A' } }, { airingAt: at(D2) / 1000, episode: 2, media: { id: 12, title: 'B', entry: { status: 'DROPPED' } } }], (id, st) => C.listedMine(st));
  ok('airing: each episode once, yours when listed and not dropped', air.length === 2 && air[0].mine && !air[1].mine && air[0].href === '/anime/11', air);
  const dub = C.fromDub([
    { episodeDate: new Date(at(D2)).toISOString(), episodeNumber: 3, media: { media: { id: 501, format: 'TV', title: { english: 'Dubbed Show', romaji: 'Dabu' } } } },
    { episodeDate: new Date(at(D2)).toISOString(), episodeNumber: 1, media: { media: { id: 502, format: 'MOVIE', title: { english: 'A Film' } } } },
    { episodeDate: new Date(at(D2)).toISOString(), episodeNumber: 1, media: { media: { id: 503, format: 'TV', isAdult: true, title: { english: 'Adult' } } } },
    { episodeDate: new Date(Y, M + 1, 5).toISOString(), episodeNumber: 4, media: { media: { id: 501, format: 'TV', title: { english: 'Dubbed Show' } } } },
    { episodeDate: new Date(at(D2)).toISOString(), episodeNumber: 2, media: { media: { format: 'TV', title: { english: 'No Id' } } } },
    { episodeDate: 'not a date', episodeNumber: 2, media: { media: { id: 504 } } }, null], Y, M, (id) => id === 501);
  ok('dubs: the month\'s episodes only; no films, adult titles, missing ids or dates', dub.length === 1 && dub[0].name === 'Dubbed Show' && dub[0].kind === 'dub' && dub[0].mine && dub[0].href === '/anime/501', dub);
  ok('dubs: adult titles when allowed', C.fromDub([{ episodeDate: new Date(at(D2)).toISOString(), episodeNumber: 1, media: { media: { id: 503, isAdult: true, title: { romaji: 'R' } } } }], Y, M, () => false, true).length === 1);
  const all = [...tv, ...air, ...dub];
  ok('«All» is TV and anime, not dubs', C.applyFilter(all, 'all', false).length === 3 && C.applyFilter(all, 'dub', false).length === 1 && C.applyFilter(all, 'anime', true).length === 1);
  const g = C.byDay([{ ...air[1], day: key(D1), at: 5 }, { ...air[0], at: 9 }, tv[0]]);
  ok('a day: yours first, then by time', g.get(key(D1)).map((x) => x.id).join() === [air[0].id, tv[0].id, air[1].id].join(), [...g.get(key(D1))].map((x) => x.id));
  ok('the month\'s days', C.monthDays(2028, 1).length === 29 && C.monthDays(2027, 1)[27] === '2027-02-28' && C.inMonth('2027-02-28', 2027, 1) && !C.inMonth('2027-03-01', 2027, 1));
  const films = C.fromTmdbMovies([{ id: 900, title: 'Made-up Premiere', release_date: key(D4), poster_path: '/m.png' }, { id: 900, title: 'Made-up Premiere', release_date: key(D4) }, { id: 901, title: 'Paper Moon', release_date: key(D4) }, { id: 902, title: 'Later', release_date: `${next.y}-${pad(next.m + 1)}-02` }, { id: 903, title: 'Adult', adult: true, release_date: key(D4) }, { id: 904, release_date: key(D4) }], Y, M);
  ok('films (TMDB): the month\'s, each once, no adult or nameless ones, a TMDB id to resolve on a tap', films.length === 2 && films[0].kind === 'movie' && films[0].tmdb === 900 && films[0].day === key(D4) && films[0].poster === 'https://image.tmdb.org/t/p/w342/m.png' && !films[0].mine, films);
  const own = C.fromMovieMeta({ id: 'tt7654321', name: 'Paper Moon', released: `${key(D4)}T00:00:00.000Z` }, Y, M);
  ok('films (yours): the catalogue\'s release day, as given, linked to its page', own.length === 1 && own[0].day === key(D4) && own[0].mine && own[0].href === '/tv/movie/tt7654321' && C.fromMovieMeta({ id: 'tt1', name: 'X', released: `${next.y}-${pad(next.m + 1)}-01T00:00:00.000Z` }, Y, M).length === 0 && C.fromMovieMeta({ id: 'tt1', name: 'X' }, Y, M).length === 0, own);
  const mixed = C.mergeMovies(own, films);
  ok('films: yours and TMDB\'s once each (the same name on the same day kept as yours)', mixed.length === 2 && mixed[0].mine && mixed[1].tmdb === 900, mixed.map((x) => x.id));
  ok('«All» takes the films too', C.applyFilter([...all, ...films], 'all', false).length === 5 && C.applyFilter([...all, ...films], 'movie', false).length === 2);
  ok('S/E hints', C.epHint({ season: 3, episode: 12 }) === 'S03E12' && C.epHint({ episode: 7 }) === 'E07' && C.epHint({ season: 1, episode: null }) === 'S01');
}
(async () => {
  let live = 0, most = 0; const order = await C.mapLimit([5, 1, 4, 2, 3, 1, 2], 3, async (ms, i) => { live++; most = Math.max(most, live); await new Promise((r) => setTimeout(r, ms * 5)); live--; return i; });
  ok('the pool: never more than three at a time, answers in order', most === 3 && order.join() === '0,1,2,3,4,5,6', { most, order });
  ok('the pool: an empty list', (await C.mapLimit([], 4, async () => 1)).length === 0);
  let fired = 0; const th = C.throttled(() => fired++, 60); for (let i = 0; i < 20; i++) th.report(); await new Promise((r) => setTimeout(r, 150));
  ok('repaints at most every 60 ms', fired >= 1 && fired <= 2, fired);
  global.localStorage = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, v) { this.v[k] = String(v); } };
  ok('week start: the language\'s own by default', G.weekStartPref('ar') === 6 && G.weekStartPref('en') === 0);
  localStorage.setItem(G.MONDAY_KEY, '1'); ok('week start: Monday when set, in every language', G.weekStartPref('ar') === 1 && G.weekStartPref('en') === 1);
  delete global.localStorage;

  /* ---------- the page ---------- */
  const DIST = path.join(__dirname, '..', 'dist');
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no build (npm run build first)'); process.exit(1); }
  const { chromium } = require('playwright');
  const SHOTS = process.env.RC_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const base = `http://127.0.0.1:${web.address().port}/`;
  // (Small coloured squares for pictures, each show its own colour.)
  const png = (() => { const zlib = require('node:zlib'); const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }; const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    return (rgb) => { const ih = Buffer.alloc(13); ih.writeUInt32BE(2, 0); ih.writeUInt32BE(3, 4); ih[8] = 8; ih[9] = 2; const row = Buffer.from([0, ...rgb, ...rgb]); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.concat([row, row, row]))), chunk('IEND', Buffer.alloc(0))]); }; })();
  const COLORS = [[64, 120, 200], [90, 170, 140], [150, 110, 200], [200, 90, 120], [80, 150, 200], [120, 180, 90]];
  const pic = (u) => png(COLORS[[...u].reduce((s, c) => s + c.charCodeAt(0), 0) % COLORS.length]);
  const media = (id, title, entry) => ({ id, title: { userPreferred: title, romaji: title }, coverImage: { large: `https://s4.anilist.co/c${id}.png` }, format: 'TV', status: 'RELEASING', episodes: 12, isAdult: false, siteUrl: '', genres: [], mediaListEntry: entry ? { id: id * 10, status: entry, progress: 1, score: 0 } : null });
  const soon = Math.floor(Date.now() / 1000) + 3600;
  const AIR = [
    { airingAt: at(D1) / 1000, episode: 5, media: media(11, 'Made-up Anime A', 'CURRENT') }, { airingAt: at(D1, 21) / 1000, episode: 2, media: media(12, 'Made-up Anime B') },
    { airingAt: at(D1, 22) / 1000, episode: 9, media: media(13, 'Made-up Anime C', 'DROPPED') }, { airingAt: at(D3) / 1000, episode: 6, media: media(11, 'Made-up Anime A', 'CURRENT') },
    { airingAt: soon, episode: 7, media: media(11, 'Made-up Anime A', 'CURRENT') }, { airingAt: soon + 3600, episode: 3, media: media(12, 'Made-up Anime B') }];
  const show = (id, name, imdb) => ({ id, name, image: { medium: `https://static.tvmaze.com/s${id}.jpg` }, externals: { imdb }, webChannel: { name: 'Made-up Net' } });
  const MAZE = { [`web:${key(D1)}`]: [{ id: 1, season: 1, number: 4, name: 'Hour 4', airstamp: new Date(at(D1, 19)).toISOString(), _embedded: { show: show(1, 'Night Shift', 'tt1234567') } }, { id: 2, season: 2, number: 5, name: 'Other One', airstamp: new Date(at(D1, 18)).toISOString(), _embedded: { show: show(2, 'Some Other Show', 'tt0000001') } }],
    [`us:${key(D2)}`]: [{ id: 3, season: 1, number: 1, name: 'Pilot', airstamp: new Date(at(D2)).toISOString(), _embedded: { show: show(3, 'Third Show', 'tt0000003') } }] };
  const SERIES = { meta: { id: 'tt1234567', type: 'series', name: 'Night Shift', poster: 'https://images.metahub.space/p.jpg', genres: [], videos: [{ id: 'a', season: 1, episode: 4, name: 'Hour 4', released: new Date(at(D1, 19)).toISOString() }, { id: 'b', season: 2, episode: 1, name: 'Dawn', released: new Date(at(D3, 19)).toISOString() }, { id: 'c', season: 1, episode: 1, name: 'Old', released: new Date(prev.y, prev.m, 3).toISOString() }] } };
  const DUB = [{ episodeDate: new Date(at(D2, 17)).toISOString(), episodeNumber: 3, media: { media: { id: 501, format: 'TV', title: { english: 'Dubbed Show' }, coverImage: { medium: 'https://s4.anilist.co/d501.png' } } } }, { episodeDate: new Date(at(D2)).toISOString(), episodeNumber: 1, media: { media: { id: 502, format: 'MOVIE', title: { english: 'A Film' } } } }];
  const FILM = { meta: { id: 'tt7654321', type: 'movie', name: 'Paper Moon Made-up', poster: 'https://images.metahub.space/f.png', genres: [], released: `${key(D4)}T00:00:00.000Z` } };
  const TMDB = [{ id: 900, title: 'Made-up Premiere', release_date: key(D4), poster_path: '/m900.png' }, { id: 901, title: 'Paper Moon Made-up', release_date: key(D4), poster_path: '/m901.png' }];
  let mazeAsked = 0; const tmdbAsked = [];
  const stand = async (r) => {
    const u = new URL(r.request().url()); const cors = { 'access-control-allow-origin': '*' };
    if (u.host === 'api.tvmaze.com' && u.pathname.startsWith('/schedule')) { mazeAsked++; const d = u.searchParams.get('date'); return r.fulfill({ headers: cors, json: MAZE[`${u.pathname === '/schedule/web' ? 'web' : 'us'}:${d}`] ?? [] }); }
    if (u.host === 'api.tvmaze.com' && u.pathname === '/lookup/shows') return r.fulfill({ headers: cors, json: u.searchParams.get('imdb') === 'tt0000009' ? { id: 9, name: 'Fallback Show', image: { medium: 'https://static.tvmaze.com/s9.jpg' }, webChannel: { name: 'Made-up Net' } } : null, status: u.searchParams.get('imdb') === 'tt0000009' ? 200 : 404 });
    if (u.host === 'api.tvmaze.com' && u.pathname === '/shows/9/episodes') return r.fulfill({ headers: cors, json: [{ id: 90, season: 3, number: 2, name: 'Back Again', airstamp: new Date(at(D4, 20)).toISOString() }, { id: 91, season: 3, number: 3, name: 'Later', airstamp: new Date(next.y, next.m, 10).toISOString() }] });
    if (u.host === 'v3-cinemeta.strem.io') return r.fulfill({ headers: cors, json: u.pathname.includes('tt1234567') ? SERIES : u.pathname.includes('tt7654321') ? FILM : {} });
    if (u.host === 'api.themoviedb.org') { tmdbAsked.push(u.pathname); if (u.searchParams.get('api_key') !== 'MADE-UP-KEY') return r.fulfill({ status: 401, headers: cors, json: {} });
      if (u.pathname === '/3/discover/movie') return r.fulfill({ headers: cors, json: { results: u.searchParams.get('page') === '1' ? TMDB : [] } });
      if (u.pathname === '/3/movie/upcoming') return r.fulfill({ headers: cors, json: { results: [] } });
      if (u.pathname === '/3/movie/900/external_ids') return r.fulfill({ headers: cors, json: { imdb_id: 'tt0900900' } });
      return r.fulfill({ status: 404, headers: cors, json: {} }); }
    if (u.host === 'raw.githubusercontent.com' && u.pathname.endsWith('dub-schedule.json')) return r.fulfill({ headers: cors, json: DUB });
    if (/\.(png|jpg)$/.test(u.pathname)) return r.fulfill({ contentType: 'image/png', body: pic(u.pathname) });
    if (u.host === 'graphql.anilist.co') {
      let q = {}; try { q = JSON.parse(r.request().postData() || '{}'); } catch { /* none */ }
      const s = q.query || ''; let data = {};
      if (/airingSchedules/.test(s)) { const v = q.variables || {}; const xs = AIR.filter((a) => a.airingAt > v.start && a.airingAt < v.end); for (const m of s.matchAll(/(p\d+): Page/g)) data[m[1]] = { pageInfo: { hasNextPage: false }, airingSchedules: m[1] === 'p1' ? xs : [] }; }
      else if (/MediaListCollection/.test(s)) data = { MediaListCollection: { lists: [{ entries: [{ id: 5010, status: 'CURRENT', progress: 1, score: 0, media: media(501, 'Dubbed Show', 'CURRENT') }] }] } };
      else if (/Viewer/.test(s)) data = { Viewer: { id: 9001, name: 'Test Viewer', mediaListOptions: { scoreFormat: 'POINT_10' } } };
      return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ data }) });
    }
    return r.abort('blockedbyclient').catch(() => undefined);
  };
  const br = await chromium.launch();
  const open = async (lang, vp, extra = {}) => {
    const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, ...(vp.width < 600 ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, stand);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(([lang, extra]) => { if (sessionStorage.getItem('rc.set')) return; sessionStorage.setItem('rc.set', '1');
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['tv', 'anime'], settingsLayout: 'list', uiMode: 'dark' })); localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
      localStorage.setItem('kt.tv.watchlist', JSON.stringify([{ id: 'tt1234567', type: 'series', name: 'Night Shift', added: 1 }, { id: 'tt7654321', type: 'movie', name: 'Paper Moon Made-up', year: String(new Date().getFullYear()), added: 2 }, { id: 'tt0000009', type: 'series', name: 'Fallback Show', added: 3 }]));
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v); }, [lang, extra]);
    return { ctx, p, errs };
  };
  const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, name) }); } };
  const cellInfo = (p, d) => p.evaluate((k) => { const c = document.querySelector(`.rc-day[data-day="${k}"]`); return c ? { thumbs: c.querySelectorAll('.rc-thumb').length, plus: c.querySelector('.rc-plus')?.textContent ?? '', chips: [...c.querySelectorAll('.rc-chip b')].map((x) => x.textContent), more: c.querySelector('.rc-more')?.textContent ?? '' } : null; }, key(d));
  const settle = (p) => p.waitForFunction(() => document.querySelector('.rc-grid .rc-day[data-day]') && !document.querySelector('.rc-note .spinner'), null, { timeout: 20000 }).then(() => true).catch(() => false);
  const chipBy = (p, sel, text) => p.locator(sel + ' .chip', { hasText: text }).first().click();

  /* the phone, English */
  {
    const { ctx, p, errs } = await open('en', { width: 390, height: 844 });
    await p.goto(base + '#/tv?tab=schedule'); await p.waitForSelector('.rc-views .chip', { timeout: 20000 });
    ok('en: the week list by default, with Week and Month', await p.$('.tv-sched') && (await p.$$eval('.rc-views .chip', (x) => x.map((y) => y.textContent))).join() === 'Week,Month');
    await chipBy(p, '.rc-views', 'Month'); const up = await settle(p);
    ok('en: «Month» shows the month calendar', up && (await p.evaluate(() => localStorage.getItem('kt.cal.view'))) === 'month');
    // (Counted from the week's own seven days on, some of which may still be on their way: a day the week asks for is not asked for again.)
    const had = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400_000).toISOString().slice(0, 7)).filter((d) => d === `${Y}-${String(M + 1).padStart(2, '0')}`).length;
    ok('en: the schedule service asked once for each day of the week and the month, two lists a day', mazeAsked === 2 * (7 + new Date(Y, M + 1, 0).getDate() - had), [mazeAsked, had]);
    const g = await p.evaluate(() => { const days = [...document.querySelectorAll('.rc-day[data-day]')]; const r = days.map((d) => d.getBoundingClientRect()); const t = document.querySelector('.rc-day.today'); return { cols: new Set(r.map((x) => Math.round(x.left))).size, minW: Math.min(...r.map((x) => x.width)), minH: Math.min(...r.map((x) => x.height)), today: t?.dataset.day, cur: t?.getAttribute('aria-current'), wd: document.querySelector('.rc-wd').textContent, wide: document.querySelector('.rc').classList.contains('wide'), title: document.querySelector('.rc-head h2').textContent, todayOff: document.querySelector('.rc-today').disabled, overflow: document.documentElement.scrollWidth > innerWidth }; });
    ok('en: seven columns, cells at least 44 wide and 48 tall, no sideways scroll', g.cols === 7 && g.minW >= 44 && g.minH >= 48 && !g.overflow, g);
    ok('en: today marked, «Today» off in this month, the week from Sunday, posters in cells', g.today === key(now.getDate()) && g.cur === 'date' && g.todayOff && /^Sun/.test(g.wd) && !g.wide, g);
    const c1 = await cellInfo(p, D1); const c2 = await cellInfo(p, D2); const c3 = await cellInfo(p, D3);
    ok('en: «All»: two TV and three anime on one day (two posters and +3), TV on another, anime on a third; no dubs', c1.thumbs === 2 && c1.plus === '+3' && c2.thumbs === 1 && c3.thumbs === 1, { c1, c2, c3 });
    await shot(p, 'phone-en-month.png');
    await p.tap(`.rc-day[data-day="${key(D1)}"]`); await p.waitForSelector('.rc-sheet .rc-row');
    const rows = await p.$$eval('.rc-sheet .rc-row', (x) => x.map((y) => ({ t: y.querySelector('.anime-title').textContent, tag: y.querySelector('.rc-tag')?.textContent, time: y.querySelector('.sched-time').textContent, mine: y.classList.contains('mine') })));
    ok('en: a day\'s sheet lists its five, yours first, each with its time and kind', rows.length === 5 && rows[0].mine && rows[1].mine && !rows[2].mine && rows.every((r) => r.tag && /^\d\d:\d\d$/.test(r.time)) && rows.filter((r) => r.tag === 'TV').length === 2, rows);
    await shot(p, 'phone-en-day.png');
    await p.locator('.rc-sheet .rc-row', { hasText: 'Night Shift' }).click(); await p.waitForTimeout(300);
    ok('en: a row opens its show at its season', /#\/tv\/series\/tt1234567\?s=1/.test(await p.evaluate(() => location.hash)));
    await p.goto(base + '#/tv?tab=schedule'); await settle(p);
    ok('en: the month is remembered', !!(await p.$('.rc-grid')));
    await chipBy(p, '.rc-filters', 'TV'); await settle(p); const t1 = await cellInfo(p, D1);
    await chipBy(p, '.rc-filters', 'Anime'); await settle(p); const a1 = await cellInfo(p, D1);
    await chipBy(p, '.rc-filters', 'Dub'); await settle(p); const d2 = await cellInfo(p, D2); const d1 = await cellInfo(p, D1);
    ok('en: TV, Anime and Dub each alone', t1.thumbs === 2 && !t1.plus && a1.thumbs === 2 && a1.plus === '+1' && d2.thumbs === 1 && d1.thumbs === 0, { t1, a1, d2, d1 });
    await chipBy(p, '.rc-views', 'Yours'); await settle(p); const yd = await cellInfo(p, D2);
    ok('en: Dub · Yours: the dubbed show on your list', yd.thumbs === 1);
    await chipBy(p, '.rc-filters', 'TV'); await settle(p); const y1 = await cellInfo(p, D1); const y3 = await cellInfo(p, D3); const y2 = await cellInfo(p, D2); const y4 = await cellInfo(p, D4);
    ok('en: TV · Yours: your series\' episodes from the catalogue (one the schedule service lacks too)', y1.thumbs === 1 && y3.thumbs === 1 && y2.thumbs === 0, { y1, y2, y3 });
    ok('en: TV · Yours: a series the catalogue lacks, from the schedule service by its IMDb id', y4.thumbs === 1, y4);
    await chipBy(p, '.rc-filters', 'Anime'); await settle(p); const ya = await cellInfo(p, D1);
    ok('en: Anime · Yours: only the show on your list (not the dropped one)', ya.thumbs === 1, ya);
    await chipBy(p, '.rc-filters', 'Movies'); await settle(p); const fy = await cellInfo(p, D4);
    ok('en: Movies · Yours: your watchlist film on its day, no TMDB asked without a key', fy.thumbs === 1 && tmdbAsked.length === 0, { fy, tmdbAsked });
    await chipBy(p, '.rc-views', 'Everything'); await settle(p); const f0 = await cellInfo(p, D4);
    const hint = await p.evaluate(() => { const n = [...document.querySelectorAll('.rc-note')].find((x) => !x.hidden && x.querySelector('button')); return n ? n.textContent : ''; });
    ok('en: Movies with no key: only your film, and a line offering to enter one', f0.thumbs === 1 && /TMDB key/.test(hint) && tmdbAsked.length === 0, { f0, hint });
    await shot(p, 'phone-en-movies-nokey.png');
    await p.locator('.rc-note button').click(); await p.waitForSelector('.sheet input[type="password"]');
    await p.fill('.sheet input[type="password"]', 'MADE-UP-KEY'); await p.locator('.sheet input[type="password"]').dispatchEvent('change'); await p.click('.sheet-head [data-icon="close"]');
    await p.waitForTimeout(200); await settle(p); const f1 = await cellInfo(p, D4);
    const keySet = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).pluginTmdbKey);
    const hint2 = await p.evaluate(() => [...document.querySelectorAll('.rc-note')].some((x) => !x.hidden && x.querySelector('button')));
    ok('en: with a key: TMDB\'s films of the month joined to yours, each once, the line gone', keySet === 'MADE-UP-KEY' && f1.thumbs === 2 && !f1.plus && !hint2 && tmdbAsked.includes('/3/discover/movie'), { keySet, f1, hint2, tmdbAsked });
    await p.tap(`.rc-day[data-day="${key(D4)}"]`); await p.waitForSelector('.rc-sheet .rc-row');
    const fr = await p.$$eval('.rc-sheet .rc-row', (x) => x.map((y) => ({ t: y.querySelector('.anime-title').textContent, mine: y.classList.contains('mine'), time: y.querySelector('.sched-time').textContent })));
    ok('en: the film day: yours first, «Film» in place of a time', fr.length === 2 && fr[0].mine && /Paper Moon/.test(fr[0].t) && fr.every((r) => r.time === 'Film'), fr);
    await shot(p, 'phone-en-movies-day.png');
    await p.locator('.rc-sheet .rc-row', { hasText: 'Made-up Premiere' }).click(); await p.waitForFunction(() => /movie/.test(location.hash), null, { timeout: 8000 }).catch(() => undefined);
    ok('en: a TMDB film opens its page by its IMDb id', /#\/tv\/movie\/tt0900900/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
    await p.goto(base + '#/tv?tab=schedule'); await settle(p);
    await chipBy(p, '.rc-views', 'Everything'); await chipBy(p, '.rc-filters', 'All'); await settle(p);
    await p.click('.rc-head [data-icon="settings"]'); await p.waitForSelector('.sheet input[role="switch"]');
    ok('en: the options are switches', (await p.$$('.sheet input[type="checkbox"][role="switch"]')).length === 2);
    await p.locator('.sheet .switch-row', { hasText: 'Monday' }).locator('input').click(); await p.locator('.sheet .switch-row', { hasText: 'Large' }).locator('input').click();
    await p.click('.sheet-head [data-icon="close"]').catch(() => undefined); await p.waitForTimeout(200);
    const o = await p.evaluate(() => ({ wd: document.querySelector('.rc-wd').textContent, large: document.querySelector('.rc').classList.contains('large'), h: document.querySelector('.rc-day[data-day]').getBoundingClientRect().height }));
    ok('en: Monday first and large posters, at once', /^Mon/.test(o.wd) && o.large && o.h >= 80, o);
    await p.goto(base + '#/anime?tab=diary').catch(() => undefined); const dw = await p.waitForSelector('.dm-wd', { timeout: 15000 }).then(() => p.textContent('.dm-wd')).catch(() => '');
    ok('en: the Diary\'s month starts on Monday too', /^Mon/.test(dw), dw);
    await p.goto(base + '#/tv?tab=schedule'); await settle(p);
    const t0 = await p.textContent('.rc-head h2'); await p.click('.rc-head [data-icon="chevronRight"]'); await settle(p);
    const t2 = await p.textContent('.rc-head h2'); const first = await p.$eval('.rc-day[data-day]', (e) => e.dataset.day); const todayOn = await p.$eval('.rc-today', (e) => !e.disabled);
    await p.click('.rc-today'); await settle(p);
    ok('en: › the next month, «Today» back', t2 !== t0 && first === `${next.y}-${pad(next.m + 1)}-01` && todayOn && (await p.textContent('.rc-head h2')) === t0, { t0, t2, first });
    await chipBy(p, '.rc-views', 'Week'); await p.waitForSelector('.tv-sched', { timeout: 8000 });
    ok('en: «Week» goes back to the list', (await p.evaluate(() => localStorage.getItem('kt.cal.view'))) === 'week' && !(await p.$('.rc-grid')));
    // The anime schedule's «Yours».
    await p.goto(base + '#/anime?tab=schedule'); await p.waitForSelector('.sched-row', { timeout: 20000 });
    const n0 = (await p.$$('.sched-row')).length; await chipBy(p, '.tv-sched-head', 'Yours'); await p.waitForTimeout(200);
    const left = await p.$$eval('.sched-row .anime-title', (x) => x.map((y) => y.textContent));
    ok('en: anime schedule: «Yours» keeps the shows on your list', n0 === 2 && left.join() === 'Made-up Anime A' && (await p.evaluate(() => localStorage.getItem('kt.anime.schedMine'))) === '1', { n0, left });
    await shot(p, 'phone-en-anime-week-yours.png');
    await chipBy(p, '.rc-views', 'Month'); const am = await settle(p);
    ok('en: the anime schedule opens the same month calendar', am && !!(await p.$('.rc-filters')));
    ok('en: no page errors', errs.length === 0, errs);
    await ctx.close();
  }
  /* the phone, Arabic */
  {
    const { ctx, p, errs } = await open('ar', { width: 390, height: 844 }, { 'kt.cal.view': 'month' });
    await p.goto(base + '#/tv?tab=schedule'); await settle(p);
    const g = await p.evaluate((k) => { const grid = document.querySelector('.rc-grid'); const c = document.querySelector(`.rc-day[data-day="${k}"]`); const firstDay = document.querySelector('.rc-day[data-day$="-01"]'); const wds = [...document.querySelectorAll('.rc-wd')]; const col = wds.findIndex((w) => Math.abs(w.getBoundingClientRect().left + w.getBoundingClientRect().width / 2 - (firstDay.getBoundingClientRect().left + firstDay.getBoundingClientRect().width / 2)) < 4); return { dir: getComputedStyle(grid).direction, wd0: wds[0].textContent, firstRight: wds[0].getBoundingClientRect().left > innerWidth / 2, thumbs: c.querySelectorAll('.rc-thumb').length, col, overflow: document.documentElement.scrollWidth > innerWidth }; }, key(D1));
    ok('ar: right to left, the week from Saturday on the right', g.dir === 'rtl' && /السبت/.test(g.wd0) && g.firstRight && !g.overflow, g);
    ok('ar: the 1st under its weekday', G.weekdayOrder(6)[g.col] === new Date(Y, M, 1).getDay(), g);
    ok('ar: the day\'s posters', g.thumbs === 2, g);
    await shot(p, 'phone-ar-month.png');
    ok('ar: no page errors', errs.length === 0, errs);
    await ctx.close();
  }
  /* a wide window */
  {
    const { ctx, p, errs } = await open('en', { width: 1258, height: 976 }, { 'kt.cal.view': 'month' });
    await p.goto(base + '#/tv?tab=schedule'); await settle(p);
    const c1 = await cellInfo(p, D1); const wide = await p.$eval('.rc', (e) => e.classList.contains('wide'));
    ok('pc: cards in the cells, yours first, and «+3 more»', wide && c1.chips.length === 2 && c1.chips[0] === 'Night Shift' && c1.more === '+3 more', { wide, c1 });
    await shot(p, 'pc-en-month.png');
    await p.click(`.rc-day[data-day="${key(D1)}"] .rc-more`); await p.waitForSelector('.rc-sheet .rc-row');
    ok('pc: «+3 more» opens the day', (await p.$$('.rc-sheet .rc-row')).length === 5);
    await shot(p, 'pc-en-day.png');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    await p.click(`.rc-day[data-day="${key(D1)}"] .rc-chip >> nth=1`); await p.waitForTimeout(300);
    ok('pc: a card opens its title', /#\/anime\/11/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
    ok('pc: no page errors', errs.length === 0, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
