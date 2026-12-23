// node tests/animepanels.cjs : every panel of Anime and of TV & Movies, opened with the network in one of five moods —
//   normal    every catalogue answers
//   slow      every answer takes its time, one after the other
//   refusing  AniList says «too many requests», the others 503
//   dead      a request is taken and never answered
//   offline   there is no connection, and the device says so; once it is back, the panels fill by themselves
// — and each must end in its content, in words that there is none, or in the reason with a button («Try again»): never on
// placeholders for good, never with a programmer's English on an Arabic page; and «Try again», once the network is well,
// brings the content. Then the owner's two wishes for the search, with the app's real queue and waits: shows there before
// a word is typed, and a tag's every show, page after page.
// Made-up catalogues only: no real site is reached. PANELS=<part of a name>: those alone; PANEL_SHOTS=<dir>: the screens
// slow, refused and offline, on a phone and a computer, in Arabic and English, and no checks.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const { stubs } = require('./tvtmdb.cjs');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const SHOTS = process.env.PANEL_SHOTS || ''; const ONLY = process.env.PANELS || ''; const AT_ONCE = Number(process.env.PANELS_AT_ONCE || 4);
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 1500000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'content-type': 'application/json' };

// ---- the made-up catalogues
const HUES = [205, 340, 160, 265, 15, 190, 300, 120]; const pic = (i) => `https://img.example/${i}.svg`; const NOW = Math.floor(Date.now() / 1000);
const NAMES = ['Harbour of Paper Boats', 'The Clockmaker’s Garden', 'Night Ferry', 'Lantern Season', 'Tin Orchard', 'Salt and Snow', 'A Quiet Signal', 'Glass Meridian', 'The Last Tram', 'Cloud Atelier'];
const mk = (i, more = {}) => ({ id: 1000 + i, idMal: 5000 + i, type: 'ANIME', title: { romaji: `${NAMES[i % 10]} ${i}`, english: null, native: null, userPreferred: `${NAMES[i % 10]} ${i}` }, synonyms: [], coverImage: { large: pic(i), extraLarge: pic(i), medium: pic(i), color: null }, bannerImage: pic(i + 1), format: 'TV', status: 'FINISHED', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2010 + (i % 15), startDate: { year: 2010, month: 10, day: 2 }, endDate: null, genres: ['Drama', 'Mystery'], averageScore: 60 + (i % 30), meanScore: 70, popularity: 90000 - i, isAdult: false, siteUrl: `https://anilist.co/anime/${1000 + i}`, description: 'A made-up show about a harbour, a lamp and the people who keep it lit.', studios: { nodes: [{ id: 3, name: 'Made-up Studio 3' }], edges: [{ isMain: true, node: { id: 3, name: 'Made-up Studio 3', isAnimationStudio: true } }] }, nextAiringEpisode: null, mediaListEntry: null, trailer: null, relations: { edges: [] }, recommendations: { nodes: [] }, characters: { edges: [] }, staff: { edges: [] }, tags: [], externalLinks: [], streamingEpisodes: [], rankings: [], ...more });
const range = (a, n) => Array.from({ length: n }, (_, i) => mk(a + i)); const none = { pageInfo: { hasNextPage: false } };
/** (Eight seasons, each knowing the one before and the one after.) */
const seasons = (id) => ({ edges: id >= 1001 && id <= 1008 ? [[id - 1, 'PREQUEL'], [id + 1, 'SEQUEL']].filter(([x]) => x >= 1001 && x <= 1008).map(([x, relationType]) => ({ relationType, node: mk(x - 1000, { relations: undefined }) })) : [] });
const two = (id) => ({ edges: seasons(id).edges.map((e) => ({ ...e, node: { ...e.node, relations: seasons(e.node.id) } })) });
/** (A tag of 418 shows over nine pages: one page short, one with a show of the first again.) */
const TAG = [range(0, 50), range(50, 50), range(100, 11), [mk(3), ...range(111, 49)], range(160, 50), range(210, 50), range(260, 50), range(310, 50), range(360, 58).slice(0, 58)].map((x) => x.slice(0, 58));
const entries = () => range(20, 14).map((m, i) => ({ id: 900 + i, status: ['CURRENT', 'PLANNING', 'COMPLETED', 'PAUSED'][i % 4], progress: 3, score: 7, repeat: 0, updatedAt: NOW - i * 86000, startedAt: null, completedAt: null, media: m }));
function anilist(q, v) {
  if (/trending: Page/.test(q)) return { trending: { media: range(0, 20) }, airing: { media: range(100, 20) }, season: { media: range(200, 20) }, top: { media: range(300, 20) }, movies: { media: range(400, 20) } };
  if (/MediaTagCollection/.test(q)) return { GenreCollection: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Mystery', 'Romance', 'Thriller'], MediaTagCollection: [{ name: 'Harbour', category: 'Setting-Scene', isAdult: false, isGeneralSpoiler: false, isMediaSpoiler: false }, { name: 'Ferry', category: 'Setting-Scene', isAdult: false, isGeneralSpoiler: false, isMediaSpoiler: false }] };
  if (/activities\(userId/.test(q)) return { Page: { pageInfo: { hasNextPage: (v.page || 1) < 2 }, activities: range(30, 20).map((m, i) => ({ id: i + 1, createdAt: NOW - i * 50000 - (v.page || 1) * 86400, progress: String(1 + (i % 12)), status: 'watched episode', media: m })) } };
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [{ name: 'Watching', status: 'CURRENT', entries: entries() }] } };
  if (/airingSchedules/.test(q)) return Object.fromEntries([...q.matchAll(/(\w+): Page/g)].map(([, k], n) => [k, { pageInfo: { hasNextPage: n < 2 }, airingSchedules: range(500 + n * 50, 30).map((m, i) => ({ id: i, airingAt: NOW + (n * 30 + i) * 6000, episode: 4, media: { ...m, status: 'RELEASING' } })) }]));
  if (/studios\(/.test(q) && !/Media\(id/.test(q)) return { Page: { ...none, studios: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Made-up Studio ${i}`, isAnimationStudio: true, favourites: 100 - i, media: { nodes: [{ bannerImage: pic(i), coverImage: { extraLarge: pic(i), color: null } }] } })) }, ...Object.fromEntries([...q.matchAll(/(p\d+): Page/g)].map(([, k]) => [k, { studios: [{ id: 3, name: 'Made-up Studio 3', isAnimationStudio: true, favourites: 5 }] }])) };
  if (/works: media/.test(q)) return { Studio: { id: 3, name: 'Made-up Studio 3', isAnimationStudio: true, favourites: 9, media: { nodes: [] }, works: { pageInfo: { hasNextPage: false, total: 12 }, nodes: range(0, 12) } } };
  if (/media\(search: \$q, id_in/.test(q)) {
    const pg = v.page || 1; if (v.tags) return { Page: { pageInfo: { hasNextPage: pg < TAG.length }, media: TAG[pg - 1] || [] } };
    return { Page: { pageInfo: { hasNextPage: true }, media: v.mal ? [] : range(500 + (pg - 1) * 50, 50) } };
  }
  if (/id relations/.test(q) && v.ids) return { Page: { media: v.ids.map((id) => ({ id, relations: two(id) })) } };
  if (/Media\(id/.test(q)) { const id = v.id ?? 1004; const n = id - 1000; return { Media: { ...mk(n), relations: two(id), recommendations: { nodes: range(40, 8).map((m) => ({ rating: 9, mediaRecommendation: m })) }, characters: { pageInfo: { hasNextPage: false }, edges: [] } } }; }
  if (/threads\(/.test(q)) return { Page: { threads: [] } };
  if (v.ids) return { Page: { ...none, media: v.ids.map((id) => mk(id - 1000)) } };
  if (/Viewer/.test(q)) return { Viewer: { id: 9001, name: 'Test Viewer', mediaListOptions: { scoreFormat: 'POINT_10' } } };
  const alias = [...q.matchAll(/(\w+): Page\(/g)].map((x) => x[1]); if (alias.length) return Object.fromEntries(alias.map((k) => [k, { media: range(1, 1) }]));
  return { Page: { ...none, media: range(0, 50) } };
}
const tvRow = (u) => { const type = u.pathname.includes('/movie/') ? 'movie' : 'series'; const skip = Number(/skip=(\d+)/.exec(decodeURIComponent(u.pathname))?.[1] || 0); return { metas: Array.from({ length: Math.max(0, Math.min(40, 120 - skip)) }, (_, i) => ({ id: `tt${type === 'movie' ? 7 : 8}${String(skip + i).padStart(6, '0')}`, type, name: `${NAMES[(skip + i) % 10]} ${skip + i}`, poster: pic(i), background: pic(i + 1), description: 'A made-up story.', releaseInfo: '2024', imdbRating: '7.4', genres: ['Drama'] })) }; };
const maze = (u) => { const d = u.searchParams.get('date'); const web = /web/.test(u.pathname) ? 1 : 0; return Array.from({ length: 6 }, (_, i) => { const id = Number(d.replace(/-/g, '')) * 20 + web * 10 + i; const show = { id: id % 97, name: `${NAMES[(id + i) % 10]}`, image: { medium: pic(i) }, externals: { imdb: `tt80000${String(id % 60).padStart(2, '0')}` }, webChannel: { name: 'Made-up Net' } }; return { id, season: 1, number: 4 + i, name: `Hour ${i}`, airstamp: `${d}T${String(12 + i).padStart(2, '0')}:00:00Z`, ...(web ? { _embedded: { show } } : { show }) }; }); };
/** One context's network. `m.mood` may change while the page is open. */
async function network(ctx, m) {
  // (The film database and its two titles are the other test's, tests/tvtmdb.cjs: its answers, given in this one's mood.)
  const theirs = []; await stubs({ route: async (pat, fn) => { theirs.push([pat, fn]); } }, { tmdb: [], omdb: [], mdb: [] });
  const fits = (pat, u) => (pat instanceof RegExp ? pat.test(u) : u.startsWith(pat.replace(/\*+$/, '')));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const req = r.request(); const url = req.url(); const u = new URL(url); const quiet = (p) => Promise.resolve(p).catch(() => undefined);
    if (u.host === 'img.example' || u.host === 'image.tmdb.org') { const i = Number(/(\d+)/.exec(u.pathname)?.[1] || 0); return quiet(r.fulfill({ headers: { 'content-type': 'image/svg+xml' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="430"><rect width="300" height="430" fill="hsl(${HUES[i % 8]},42%,34%)"/><circle cx="210" cy="130" r="60" fill="rgb(255 255 255 / .18)"/><path d="M0 330 Q120 240 300 340 V430 H0Z" fill="rgb(0 0 0 / .3)"/></svg>` })); }
    if (u.host === 'raw.githubusercontent.com' && !/dub-schedule/.test(url)) { const x = theirs.find(([pat]) => fits(pat, url)); return x ? quiet(x[1](r)) : r.fulfill({ status: 404 }); }
    m.log.push({ at: Date.now(), url, body: req.postData() || '' });
    if (m.mood === 'offline') return quiet(r.abort('internetdisconnected'));
    if (m.mood === 'dead') return undefined;
    if (m.mood === 'refusing') return quiet(u.host === 'graphql.anilist.co' ? r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '1' }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }] }) }) : r.fulfill({ status: 503, headers: cors, body: 'Service Unavailable' }));
    if (m.mood === 'slow') await sleep(m.late ?? 350);
    if (u.host === 'graphql.anilist.co') {
      const { query = '', variables = {} } = JSON.parse(req.postData() || '{}'); m.asked?.(query, variables);
      const no = m.refuse?.(query, variables); if (no) return quiet(r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '1' }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }] }) }));
      return quiet(r.fulfill({ status: 200, headers: { ...cors, 'x-ratelimit-limit': '30' }, body: JSON.stringify({ data: anilist(query, variables) }) }));
    }
    if (u.host === 'api.themoviedb.org' && /primary_release_date|movie\/upcoming/.test(url)) return quiet(r.fulfill({ headers: cors, json: { page: 1, total_pages: 1, results: Array.from({ length: 12 }, (_, i) => ({ id: 7000 + i, title: `${NAMES[i % 10]} ${i}`, release_date: `${(u.searchParams.get('primary_release_date.gte') || new Date().toISOString()).slice(0, 7)}-${String(3 + i * 2).padStart(2, '0')}`, poster_path: `/${i}.jpg`, popularity: 50 - i })) } }));
    if (u.host === 'cinemeta-catalogs.strem.io') return quiet(r.fulfill({ headers: cors, json: tvRow(u) }));
    if (u.host === 'v3-cinemeta.strem.io' && /search=/.test(url)) return quiet(r.fulfill({ headers: cors, json: tvRow(u) }));
    if (u.host === 'api.tvmaze.com' && u.pathname.startsWith('/schedule')) return quiet(r.fulfill({ headers: cors, json: maze(u) }));
    if (/dub-schedule/.test(url)) return quiet(r.fulfill({ headers: cors, json: [{ episodeDate: new Date().toISOString(), episodeNumber: 3, media: { media: { id: 1001, format: 'TV', title: { english: 'Dubbed Show' }, coverImage: { medium: pic(1) } } } }] }));
    const x = theirs.find(([pat]) => fits(pat, url)); if (x) return quiet(x[1](r));
    return quiet(r.fulfill({ status: 404, headers: cors, body: '{}' }));
  });
}

// ---- the panels: where each is, what its content is, what is done to reach it
const WEEK = { 'kt.cal.view': 'week' }; const MONTH = { 'kt.cal.view': 'month' }; const LINKED = { 'kt.anilist.token': 'MADE-UP-TOKEN', 'kt.anilist.user': JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' }) };
const PANELS = [
  { n: 'anime discover', h: '#/anime?tab=discover', c: '.dc-rail[data-state=ready] .dc-row > *' },
  { n: 'anime search, nothing typed', h: '#/anime?tab=search', c: '.vgrid .anime-card' },
  { n: 'anime search by words', h: '#/anime?tab=search&q=ferry', c: '.top-box .tm-card' },
  { n: 'anime search by a tag', h: '#/anime?tab=search&tag=Harbour', c: '.vgrid .anime-card' },
  { n: 'anime filters', h: '#/anime?tab=search', act: async (p) => { await p.click('.anime-filter-btn'); }, scope: '.anime-filters', c: '.tf-cat' },
  { n: 'anime season', h: '#/anime?tab=season', c: '.vgrid .anime-card, .anime-grid .anime-card' },
  { n: 'anime schedule', h: '#/anime?tab=schedule', s: WEEK, c: '.sched-row' },
  { n: 'anime calendar', h: '#/anime?tab=schedule', s: { ...MONTH, 'kt.cal.filter': 'anime' }, c: '.rc-day.has' },
  { n: 'anime dub calendar', h: '#/anime?tab=schedule', s: { ...MONTH, 'kt.cal.filter': 'dub' }, c: '.rc-day.has' },
  { n: 'anime list', h: '#/anime?tab=list', s: LINKED, c: '.anime-card' },
  { n: 'anime diary', h: '#/anime?tab=diary', s: LINKED, c: '.dm-day.l1, .dm-day.l2, .diary [class*=" l1"], .diary .l2' },
  { n: 'anime diary, unfinished', h: '#/anime?tab=diary', s: { ...LINKED, 'kt.anime.diary': 'unfinished' }, c: '.anime-card' },
  { n: 'anime diary, the year', h: '#/anime?tab=diary', s: { ...LINKED, 'kt.anime.diary': 'year' }, c: '.stats' },
  { n: 'anime library', h: '#/anime?tab=library', c: '.anime-card', none: true },
  { n: 'a studio', h: '#/anime/studio/3', c: '.anime-card' },
  { n: 'an anime\'s page', h: '#/anime/1004', c: '.anime-entry h1, .anime-entry h2, .anime-entry .anime-title' },
  { n: 'its seasons', h: '#/anime/1004', c: '.ep-franchise .chip' },
  { n: 'tv discover', h: '#/tv?tab=discover', c: '.dc-rail[data-state=ready] .dc-row > *' },
  { n: 'tv for you', h: '#/tv?tab=discover', c: '.tm-feed-row[data-state=ready] .dc-row > *', scope: '.tm-feed' },
  { n: 'tv search, nothing typed', h: '#/tv?tab=search', c: '.vgrid .anime-card' },
  { n: 'tv search by words', h: '#/tv?tab=search&q=ferry', c: '.anime-card, .top-match' },
  { n: 'tv browse', h: '#/tv?tab=browse', c: '.vgrid .anime-card' },
  { n: 'tv schedule', h: '#/tv?tab=schedule', s: WEEK, c: '.sched-row' },
  { n: 'tv calendar', h: '#/tv?tab=schedule', s: { ...MONTH, 'kt.cal.filter': 'tv' }, c: '.rc-day.has' },
  { n: 'tv calendar, films', h: '#/tv?tab=schedule', s: { ...MONTH, 'kt.cal.filter': 'movie' }, c: '.rc-day.has' },
  { n: 'tv queue', h: '#/tv?tab=queue', c: '.tm-q-card' },
  { n: 'a person', h: '#/tv?tab=person&q=9001', c: '.tm-person-head' },
  { n: 'an episode', h: '#/tv?tab=episode&q=tt1000100:1:2', c: '.tm-ep-head' },
  { n: 'a series\' page', h: '#/tv/series/tt1000100', c: '.tv-entry h1, .tv-entry h2' },
  { n: 'a film\'s page', h: '#/tv/movie/tt1000200', c: '.tv-entry h1, .tv-entry h2' },
];
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let br, base;
async function open(x, mood, o = {}) {
  const ctx = await br.newContext({ viewport: o.pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }, deviceScaleFactor: !o.pc && SHOTS ? 2 : 1, isMobile: !o.pc, hasTouch: !o.pc, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const m = { mood, log: [], ...o.net }; await network(ctx, m); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(({ lang, scale, store, off }) => {
    if (scale) window.__ktAlScale = scale; localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang, uiMode: 'dark', pluginTmdbKey: 'made-up-key' }));
    for (const [k, v] of Object.entries(store)) if (!localStorage.getItem(k)) localStorage.setItem(k, v);
    // (This browser has no network but its own machine and says «offline»: the mood says it, not the browser.)
    Object.defineProperty(navigator, 'onLine', { get: () => !off || window.__on === true });
  }, { lang: o.lang || 'en', scale: o.scale === undefined ? 0.2 : o.scale, store: x.s || {}, off: mood === 'offline' });
  await p.goto(`${base}/${x.h}`, { waitUntil: 'domcontentloaded' }); if (x.act) { await p.waitForSelector('.anime-filter-btn', { timeout: 30000 }).catch(() => undefined); await x.act(p).catch(() => undefined); }
  return { p, ctx, m };
}
/** What a panel shows now: its placeholders, its content, words that there is none, a reason with a button. */
const look = (p, x) => p.evaluate(({ c, scope }) => {
  const root = scope ? document.querySelector(scope) : document; if (!root) return { wait: [`no ${scope}`], content: 0, why: [], none: [], body: (document.body.innerText || '').slice(0, 200) }; const vis = (e) => { if (!e.getClientRects().length) return false; const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(e).visibility !== 'hidden'; };
  const all = (s) => [...root.querySelectorAll(s)].filter(vis); const text = (e) => (e.innerText || e.textContent || '').trim();
  const why = all('.net-fail, .kc-fail, .kc-offline, .net-note.bad, .rc-note.bad').filter((e) => [...e.querySelectorAll('button')].some(vis) && text(e).length > 8);
  // (A part that loads only when it is scrolled to is scrolled to, as a person would.)
  const waits = all('.kc-grid-skel, .kc-skel, .kc-skel-row, .kc-skel-lines, .skeleton, .spinner, .row-busy, [aria-busy=true]'); waits.at(-1)?.scrollIntoView({ block: 'center' });
  return { wait: waits.map((e) => String(e.className).slice(0, 40)).slice(0, 5), content: all(c).length, why: why.map(text).slice(0, 4), none: all('.empty').filter((e) => !e.classList.contains('net-fail')).map(text).slice(0, 2), body: text(document.body).slice(0, 200) };
}, { c: x.c, scope: x.scope }).catch((e) => ({ wait: ['?'], content: 0, why: [], none: [], body: String(e) }));
const settle = async (p, x, good, ms = 30000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await look(p, x); if (good(v)) return { ...v, ok: true }; await sleep(150); } return { ...v, ok: false }; };
/** Latin words of three letters and more, names apart: a reason in raw English on an Arabic page. */
const english = (s) => (s.match(/[A-Za-z][A-Za-z']{2,}/g) || []).filter((w) => !/^(AniList|TMDB|MyAnimeList|Cinemeta|TVmaze)$/.test(w));
async function pool(jobs, n) { let at = 0; await Promise.all(Array.from({ length: n }, async () => { while (at < jobs.length) { const j = jobs[at++]; try { await j(); } catch (e) { ok(`a panel's own run: ${String(e.message).slice(0, 200)}`, false); } } })); }

async function panel(x, mood) {
  const lang = mood === 'refusing' || mood === 'dead' || mood === 'offline' ? 'ar' : 'en'; const { p, ctx, m } = await open(x, mood, { lang }); const at = `${mood}: ${x.n}`;
  const calm = mood === 'normal' || mood === 'slow';
  const press = () => p.evaluate((scope) => { const root = (scope && document.querySelector(scope)) || document; for (const b of root.querySelectorAll('.net-fail button, .kc-retry, .net-note.bad button, .rc-note.bad button')) if (b.getClientRects().length && !b.closest('.kc-to-dl')) b.click(); }, x.scope).catch(() => undefined);
  const full = (s) => !s.wait.length && !s.why.length && (s.content > 0 || (x.none && s.none.length > 0));
  let v = await settle(p, x, calm ? full : (s) => !s.wait.length && (s.why.length > 0 || (x.none && s.none.length > 0)), 45000);
  // (Slow, on a busy machine: a part that ran out of its time ends in the reason — its button then brings it.)
  if (mood === 'slow' && !v.ok && !v.wait.length && v.why.length) { await press(); await sleep(600); v = await settle(p, x, full, 20000); }
  ok(calm ? `${at}: its content, nothing left waiting` : `${at}: the reason and a button, nothing left waiting`, v.ok, v);
  if (!calm && v.why.length) { const raw = v.why.flatMap(english); ok(`${at}: the reason in Arabic`, !raw.length, v.why); }
  if (mood === 'offline' && v.ok && !x.none) {
    m.mood = 'normal'; await p.evaluate(() => { window.__on = true; window.dispatchEvent(new Event('online')); }); const r = await settle(p, x, (s) => s.content > 0, 25000);
    ok(`${at}: the connection back, it fills by itself`, r.ok, r);
  } else if (!calm && v.ok && !x.none) {
    // (The network well again: «Try again» brings it.)
    m.mood = 'normal';
    // (Pressed again, as a person would, when the answer to the first press was the reason once more.)
    let r = null; let n = 0; while (n < 3 && !r?.ok) { n++; await press(); await sleep(600); r = await settle(p, x, (s) => s.content > 0 || s.why.length > 0 && !s.wait.length, 20000); if (!r.content) { r.ok = false; await sleep(1500); r = { ...await look(p, x), ok: false }; if (r.content) r.ok = true; } }
    ok(`${at}: «Try again» brings it`, r.ok, r);
  }
  ok(`${at}: no page errors`, !p.errors.length, p.errors); await ctx.close();
}
/** The owner's wishes for the search, at the app's own pace: its real queue (thirty a minute), its real waits. */
async function owner() {
  const count = (p) => p.evaluate(() => Number(document.querySelector('.vgrid')?.dataset.count || 0));
  const toEnd = (p) => p.evaluate(() => { const b = document.querySelector('.anime-body'); let s = b; while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement; (s || document.scrollingElement).scrollTop = 1e7; }).catch(() => undefined);
  { const { p, ctx } = await open({ h: '#/anime?tab=search' }, 'normal', { lang: 'ar', scale: 0 }); let n = 0; for (let i = 0; i < 200 && n < 50; i++) { await sleep(100); n = await count(p); }
    ok('search: shows there before a word is typed, with the real queue', n >= 50 && await p.evaluate(() => !document.querySelector('.search-input').value), n);
    await toEnd(p); let more = 0; for (let i = 0; i < 150 && more <= n; i++) { await sleep(100); more = await count(p); } ok('search: … and more of them as it is scrolled', more > n, [n, more]); await ctx.close(); }
  { const pages = []; let no = 1; const want = new Set(TAG.flat().map((a) => a.id)).size;
    const { p, ctx } = await open({ h: '#/anime?tab=search&tag=Harbour' }, 'normal', { lang: 'en', scale: 0, net: { asked: (q, v) => { if (v.tags) pages.push(v.page); }, refuse: (q, v) => v.tags && v.page === 5 && no-- > 0 } });
    let n = 0; for (let i = 0; i < 900 && n < want; i++) { await toEnd(p); await sleep(120); n = await count(p); }
    ok(`tag: all ${want} of its shows, page after page, one page refused on the way, with the real queue`, n === want && no < 1 && new Set(pages).size === TAG.length, [n, want, pages]);
    ok('tag: then the end, not a button that waits', await p.evaluate(() => document.querySelector('.anime-more')?.hidden !== false)); ok('tag: no page errors', !p.errors.length, p.errors); await ctx.close(); }
}
/** The screens a person meets when the network is slow, refuses or is gone. */
async function shots() {
  const pick = ['anime discover', 'anime search, nothing typed', 'anime search by words', 'an anime\'s page', 'anime schedule', 'tv discover', 'a series\' page', 'tv schedule', 'tv calendar', 'anime filters'].filter((n) => !ONLY || n.includes(ONLY)); const jobs = [];
  for (const n of pick) for (const pc of [false, true]) for (const lang of ['ar', 'en']) for (const mood of ['slow', 'refusing', 'offline']) jobs.push(async () => {
    const x = PANELS.find((y) => y.n === n); const { p, ctx } = await open(x, mood, { pc, lang, net: { late: 60000 } });
    // (Slow: what is said once the wait has gone on for long. Refused: the reason. Offline: likewise.)
    await settle(p, x, (s) => s.why.length > 0, 25000); await settle(p, x, (s) => mood === 'slow' || !s.wait.length, 8000); await p.evaluate(() => { for (const e of document.querySelectorAll('*')) if (e.scrollTop > 0) e.scrollTop = 0; }).catch(() => undefined); await sleep(900); await p.screenshot({ path: path.join(SHOTS, `${n.replace(/[^a-z]+/g, '-')}-${pc ? 'pc' : 'phone'}-${lang}-${mood}.png`) }); await ctx.close();
  });
  await pool(jobs, AT_ONCE);
}
(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${web.address().port}`; br = await chromium.launch();
  if (SHOTS) await shots(); else {
    const xs = PANELS.filter((x) => !ONLY || x.n.includes(ONLY));
    for (const mood of (process.env.MOODS || 'normal,slow,refusing,dead,offline').split(',')) await pool(xs.map((x) => () => panel(x, mood)), AT_ONCE);
    if (!ONLY || ONLY === 'owner') await owner();
  }
  await br.close(); web.close(); console.log(fails ? `${fails} FAILED, ${passes} passed` : `all ${passes} passed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
