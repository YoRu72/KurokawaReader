// node tests/animefresh.cjs: Tools 0.26.7 — coming back to an Anime tab. A list fetched a short while ago is shown as
// it is, with no request and no notice; switching tabs five times in a minute makes one request per list, the
// «refreshing» words are never drawn and the first card never moves. A list kept from long ago is shown at once and
// refreshed in the background: nothing for the first 1.5 s, then only a thin line that moves nothing. A failed refresh
// says «could not refresh» once, not on every return. The catalogue is a made-up stand-in: no real site is reached.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOW = Math.floor(Date.now() / 1000);
const mk = (i) => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `Show ${i}`, english: `Show ${i}`, native: `作品${i}`, userPreferred: `Show ${i}` }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#2255aa' }, bannerImage: i <= 3 ? '' : null, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, endDate: null, genres: ['Action'], averageScore: i === 1 ? null : 70 + (i % 20), popularity: 10000 - i, isAdult: false, siteUrl: `https://example.invalid/anime/${1000 + i}`, nextAiringEpisode: { airingAt: NOW + 3600 * i, episode: 5 }, mediaListEntry: null, description: 'A made-up show.', studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, trailer: null, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } });
const many = (n, from = 1) => Array.from({ length: n }, (_, k) => mk(from + k));
const kindOf = (q) => /Viewer/.test(q) ? 'viewer' : /trending: Page/.test(q) ? 'discover' : /MediaListCollection/.test(q) ? 'list' : /airingSchedules/.test(q) ? 'schedule' : /media\(type: ANIME, season/.test(q) ? 'season' : /media\(search: \$q, id_in/.test(q) ? 'search' : /id_in: \$ids, type: ANIME\) \{ id idMal/.test(q) && /Page\(perPage: 5\)/.test(q) ? 'media' : /Media\(id/.test(q) ? 'media1' : /studios\(sort: \[FAVOURITES_DESC\]\) \{[^{}]*media\(/.test(q) ? 'studios' : /studios\(search/.test(q) ? 'studioSearch' : /media\(search: \$q, id_in/.test(q) ? 'search' : /Page\(perPage: 1\)/.test(q) ? 'tiles' : /GenreCollection/.test(q) ? 'genres' : 'other';
function alAnswer(q, v) {
  const k = kindOf(q);
  if (k === 'viewer') return { Viewer: { id: 9001, name: 'Test Viewer', avatar: null, mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (k === 'discover') return { trending: { media: many(12) }, airing: { media: many(12, 20) }, season: { media: many(12, 40) }, top: { media: many(12, 60) }, movies: { media: many(12, 80) } };
  if (k === 'list') return { MediaListCollection: { lists: [{ entries: many(6).map((m, i) => ({ id: 90 + i, status: 'CURRENT', progress: 2, score: 0, updatedAt: NOW - 5000, startedAt: null, completedAt: null, media: m })) }] } };
  if (k === 'schedule') { const pg = { pageInfo: { hasNextPage: false }, airingSchedules: many(20).map((m, i) => ({ airingAt: NOW + 1800 * (i + 1), episode: 5, media: m })) }; if (/p1: Page/.test(q)) return { p1: pg, p2: { pageInfo: { hasNextPage: false }, airingSchedules: [] }, p3: { pageInfo: { hasNextPage: false }, airingSchedules: [] } }; return { Page: pg }; }
  if (k === 'season') { const page = v.page || 1; return { Page: { pageInfo: { hasNextPage: false }, media: page === 1 ? many(30) : [] } }; }
  if (k === 'media') return { Page: { media: (v.ids || []).map((id) => mk(id - 1000)) } };
  if (k === 'media1') return { Media: mk((v.id || 1001) - 1000) };
  if (k === 'studios') { const studios = []; for (let i = 0; i < 20; i++) studios.push({ id: 100 + i, name: `Studio ${i}`, isAnimationStudio: true, favourites: 10, media: { nodes: [{ bannerImage: null, coverImage: { extraLarge: null, color: null } }] } }); return { Page: { studios } }; }
  if (k === 'tiles') { const o = {}; for (const m of q.matchAll(/(\w+): Page\(perPage: 1\)/g)) o[m[1]] = { media: [{ bannerImage: null, coverImage: { extraLarge: null, color: '#335577' } }] }; return o; }
  if (k === 'search') return { Page: { pageInfo: { hasNextPage: false }, media: many(12) } };
  if (k === 'studioSearch') return { Page: { studios: [] } };
  if (k === 'genres') return { GenreCollection: ['Action'], MediaTagCollection: [] };
  return {};
}
const S = { mode: 'ok', lat: 100, log: [] };
async function route(r) {
  const req = r.request(); let q = null; try { q = req.method() === 'POST' ? JSON.parse(req.postData() || '{}') : null; } catch { q = null; }
  const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  if (!q || typeof q.query !== 'string' || !/graphql\.anilist\.co/.test(req.url())) { S.log.push({ k: 'other', at: Date.now() }); return r.fulfill({ status: 503, headers: cors, body: '{}' }).catch(() => undefined); }
  const k = kindOf(q.query); S.log.push({ k, at: Date.now() }); await sleep(S.lat);
  if (S.mode === 'fail' && k !== 'viewer') return r.fulfill({ status: 500, headers: cors, body: JSON.stringify({ errors: [{ message: 'Internal Server Error', status: 500 }] }) }).catch(() => undefined);
  return r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ data: alAnswer(q.query, q.variables || {}) }) }).catch(() => undefined);
}
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const count = (k) => S.log.filter((x) => x.k === k).length;
// The first card of the open tab (the season's top-rated card or the first show), its box; and whether the words are drawn.
const look = (p) => p.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const first = [...document.querySelectorAll('.view .anime-card, .view .sched-row, .view .dc-poster')].find(vis);
  const r = first ? first.getBoundingClientRect() : null;
  const bar = [...document.querySelectorAll('.net-note.net-bar')].some(vis);
  return { box: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',') : '', words: window.__words || 0, kept: window.__kept || 0, bar, note: [...document.querySelectorAll('.net-note')].filter(vis).map((e) => e.innerText.trim()).join(' | ') };
});
async function page() {
  const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route);
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(() => {
    if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list', uiMode: 'dark' })); localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.anime.rtOpen', '1'); }
    // (Every time the «refreshing» or «could not refresh» words are put on the page, counted.)
    window.__words = 0; window.__kept = 0;
    new MutationObserver(() => { for (const e of document.querySelectorAll('.net-note')) { const s = e.textContent || ''; if (/refreshing…|refreshing\.\.\./i.test(s) && !e.__w) { e.__w = 1; window.__words++; } if (/Couldn.t refresh|could not refresh|kept/i.test(s) && e.className.includes('bad') && !e.__k) { e.__k = 1; window.__kept++; } } }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  });
  p.base = `http://127.0.0.1:${web.address().port}/`; return { ctx, p };
}
const go = (p, tab) => p.evaluate((h) => { location.hash = h; }, `#/anime?tab=${tab}`);
const settle = async (p, ms = 1500) => { await sleep(ms); };
let br;
(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); br = await chromium.launch();
  const { ctx, p } = await page();
  try {
    // ---- A: fast catalogue, five switches within a minute
    S.mode = 'ok'; S.lat = 100;
    await p.goto(p.base + '#/anime?tab=season'); await p.waitForSelector('.view .anime-card', { timeout: 15000 }); await settle(p, 2500);
    const box0 = (await look(p)).box; const seasons0 = count('season'); S.log = S.log.filter((x) => x.k !== 'season' && x.k !== 'schedule' && x.k !== 'discover');
    const t0 = Date.now(); const boxes = [];
    for (const tab of ['schedule', 'season', 'discover', 'season', 'schedule', 'season']) { await go(p, tab); await sleep(tab === 'season' ? 120 : 1500); if (tab === 'season') { boxes.push((await look(p)).box); await sleep(1600); boxes.push((await look(p)).box); } }
    const l = await look(p);
    ok(`five switches in ${Math.round((Date.now() - t0) / 1000)} s: the season list was not asked again (${count('season')} after the first ${seasons0})`, count('season') === 0, S.log.map((x) => x.k));
    ok(`…the schedule and Discover were asked once each (${count('schedule')}, ${count('discover')})`, count('schedule') <= 1 && count('discover') <= 1, S.log.map((x) => x.k));
    ok('…the «refreshing» words were never drawn', l.words === 0, l);
    ok(`…the first card never moved (${box0})`, box0 && boxes.every((b) => b === box0), boxes);
    // ---- B: a list kept from long ago, a slow catalogue (3 s)
    await p.evaluate(() => { const ix = JSON.parse(localStorage.getItem('kt.cache.animeIdx') || '{}'); for (const k of Object.keys(ix)) { ix[k].at -= 7200000; const e = JSON.parse(localStorage.getItem('kt.cache.animeList.' + k) || 'null'); if (e) { e.at -= 7200000; localStorage.setItem('kt.cache.animeList.' + k, JSON.stringify(e)); } } localStorage.setItem('kt.cache.animeIdx', JSON.stringify(ix)); });
    S.lat = 3000; await go(p, 'discover'); await sleep(300); await p.reload(); await p.waitForSelector('.view .dc-poster', { timeout: 15000 }); await sleep(3500);
    S.log = []; await go(p, 'season'); await p.waitForSelector('.view .anime-card', { timeout: 5000 }); await sleep(150);
    const b1 = await look(p); await sleep(700); const b2 = await look(p); await sleep(1400); const b3 = await look(p);
    ok('old list: shown at once and refreshed in the background (one request)', count('season') === 1 && !!b1.box, S.log.map((x) => x.k));
    ok('…nothing shown for the first moment (0.85 s)', !b2.bar && b2.words === 0, b2);
    ok('…then a thin line (after 1.5 s), no words', b3.bar && b3.words === 0, b3);
    ok(`…the first card did not move (${b1.box} → ${b3.box})`, b1.box === b3.box && b2.box === b1.box, [b1.box, b2.box, b3.box]);
    await sleep(2500); const b4 = await look(p); ok('…the line goes when the answer comes', !b4.bar, b4);
    // ---- C: the refresh fails — said once
    await p.evaluate(() => { const ix = JSON.parse(localStorage.getItem('kt.cache.animeIdx') || '{}'); for (const k of Object.keys(ix)) { ix[k].at -= 7200000; const e = JSON.parse(localStorage.getItem('kt.cache.animeList.' + k) || 'null'); if (e) { e.at -= 7200000; localStorage.setItem('kt.cache.animeList.' + k, JSON.stringify(e)); } } localStorage.setItem('kt.cache.animeIdx', JSON.stringify(ix)); });
    S.mode = 'fail'; S.lat = 100; await go(p, 'discover'); await sleep(200); await p.reload(); await sleep(1500);
    // (Discover's request is five of AniList's and the schedule's three, so their tries take a few seconds: each one's word is waited for.)
    for (let i = 0; i < 80 && !(await look(p)).note.length; i++) await sleep(250);
    await go(p, 'season'); await p.waitForSelector('.view .anime-card', { timeout: 5000 });
    for (let i = 0; i < 40 && !(await look(p)).note.length; i++) await sleep(250);
    const c1 = await look(p); ok('a failed refresh: «could not refresh» said', c1.kept >= 1 && /Couldn.t refresh/.test(c1.note), c1);
    await go(p, 'schedule'); await sleep(2500); for (let i = 0; i < 80 && !(await look(p)).note.length; i++) await sleep(250); const c15 = await look(p);
    for (const tab of ['season', 'discover', 'season', 'schedule', 'season']) { await go(p, tab); await sleep(2000); }
    const c2 = await look(p); ok(`…once per list (Discover, season, schedule: ${c15.kept}), not again on each return (${c2.kept} after five more)`, c15.kept <= 3 && c2.kept === c15.kept, [c15.kept, c2.kept]);
    ok('no page errors', p.errors.length === 0, p.errors);
  } finally { await ctx.close(); await br.close(); web.close(); }
  console.log(`\nanimefresh: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
