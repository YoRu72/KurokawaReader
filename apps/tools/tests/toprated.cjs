// node tests/toprated.cjs: Tools 0.26.7 — «Top rated this season» is closed on a fresh profile (its header row only) and the
// user's choice is kept: opened, it stays open after leaving the tab and after a reload; closed again, it stays closed.
// The catalogue is a made-up stand-in: no real site is reached.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOW = Math.floor(Date.now() / 1000);
const mk = (i) => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `Show ${i}`, english: `Show ${i}`, native: `作品${i}`, userPreferred: `Show ${i}` }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#2255aa' }, bannerImage: i <= 3 ? '' : null, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, endDate: null, genres: ['Action'], averageScore: i === 1 ? null : 70 + (i % 20), popularity: 10000 - i, isAdult: false, siteUrl: `https://example.invalid/anime/${1000 + i}`, nextAiringEpisode: { airingAt: NOW + 3600 * i, episode: 5 }, mediaListEntry: null, description: 'A made-up show.', studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, trailer: null, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } });
const many = (n, from = 1) => Array.from({ length: n }, (_, k) => mk(from + k));
const kindOf = (q) => /Viewer/.test(q) ? 'viewer' : /trending: Page/.test(q) ? 'discover' : /MediaListCollection/.test(q) ? 'list' : /airingSchedules/.test(q) ? 'schedule' : /media\(type: ANIME, season/.test(q) ? 'season' : /perPage: 30\) \{ pageInfo/.test(q) ? 'search' : /id_in: \$ids, type: ANIME\) \{ id idMal/.test(q) && /Page\(perPage: 5\)/.test(q) ? 'media' : /Media\(id/.test(q) ? 'media1' : /Studio\(search/.test(q) ? 'studios' : /studios\(search/.test(q) ? 'studioSearch' : /perPage: 30\) \{ pageInfo/.test(q) ? 'search' : /Page\(perPage: 1\)/.test(q) ? 'tiles' : /GenreCollection/.test(q) ? 'genres' : 'other';
function alAnswer(q, v) {
  const k = kindOf(q);
  if (k === 'viewer') return { Viewer: { id: 9001, name: 'Test Viewer', avatar: null, mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (k === 'discover') return { trending: { media: many(12) }, airing: { media: many(12, 20) }, season: { media: many(12, 40) }, top: { media: many(12, 60) }, movies: { media: many(12, 80) } };
  if (k === 'list') return { MediaListCollection: { lists: [{ entries: many(6).map((m, i) => ({ id: 90 + i, status: 'CURRENT', progress: 2, score: 0, updatedAt: NOW - 5000, startedAt: null, completedAt: null, media: m })) }] } };
  if (k === 'schedule') { const pg = { pageInfo: { hasNextPage: false }, airingSchedules: many(20).map((m, i) => ({ airingAt: NOW + 1800 * (i + 1), episode: 5, media: m })) }; if (/p1: Page/.test(q)) return { p1: pg, p2: { pageInfo: { hasNextPage: false }, airingSchedules: [] }, p3: { pageInfo: { hasNextPage: false }, airingSchedules: [] } }; return { Page: pg }; }
  if (k === 'season') { const page = v.page || 1; return { Page: { pageInfo: { hasNextPage: false }, media: page === 1 ? many(30) : [] } }; }
  if (k === 'media') return { Page: { media: (v.ids || []).map((id) => mk(id - 1000)) } };
  if (k === 'media1') return { Media: mk((v.id || 1001) - 1000) };
  if (k === 'studios') { const o = {}; for (let i = 0; i < 20; i++) o['s' + i] = { id: 100 + i, name: `Studio ${i}`, isAnimationStudio: true, favourites: 10, media: { nodes: [{ bannerImage: null, coverImage: { extraLarge: null, color: null } }] } }; return o; }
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
  if (!q || typeof q.query !== 'string') { S.log.push({ k: 'other', at: Date.now() }); return r.fulfill({ status: 503, headers: cors, body: '{}' }).catch(() => undefined); }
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
  const first = [...document.querySelectorAll('.view .rt, .view .anime-card, .view .sched-row, .view .dc-poster')].find(vis);
  const r = first ? first.getBoundingClientRect() : null;
  const bar = [...document.querySelectorAll('.net-note.net-bar')].some(vis);
  return { box: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',') : '', words: window.__words || 0, kept: window.__kept || 0, bar, note: [...document.querySelectorAll('.net-note')].filter(vis).map((e) => e.innerText.trim()).join(' | ') };
});
async function page() {
  const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route);
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript((LANG) => {
    if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list', uiMode: 'dark' })); localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
    // (Every time the «refreshing» or «could not refresh» words are put on the page, counted.)
    window.__words = 0; window.__kept = 0;
    new MutationObserver(() => { for (const e of document.querySelectorAll('.net-note')) { const s = e.textContent || ''; if (/refreshing…|refreshing\.\.\./i.test(s) && !e.__w) { e.__w = 1; window.__words++; } if (/Couldn.t refresh|could not refresh|kept/i.test(s) && e.className.includes('bad') && !e.__k) { e.__k = 1; window.__kept++; } } }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  }, process.env.KT_LANG || 'en');
  p.base = `http://127.0.0.1:${web.address().port}/`; return { ctx, p };
}
const go = (p, tab) => p.evaluate((h) => { location.hash = h; }, `#/anime?tab=${tab}`);
const settle = async (p, ms = 1500) => { await sleep(ms); };
let br;
const rt = (p) => p.evaluate(() => { const b = document.querySelector('.view .rt'); if (!b) return null; const body = b.querySelector('.rt-body'); const r = body.getBoundingClientRect(); return { open: b.classList.contains('open'), aria: b.querySelector('.rt-head').getAttribute('aria-expanded'), bodyH: Math.round(r.height), headH: Math.round(b.querySelector('.rt-head').getBoundingClientRect().height), boxH: Math.round(b.getBoundingClientRect().height) }; });
(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); br = await chromium.launch();
  const { ctx, p } = await page();
  try {
    await p.goto(p.base + '#/anime?tab=season'); await p.waitForSelector('.view .rt', { timeout: 15000 }); await sleep(500);
    if (process.env.KT_SHOTS) await p.screenshot({ path: path.join(process.env.KT_SHOTS, `season-collapsed-${process.env.KT_LANG || 'en'}-412.png`) });
    const a = await rt(p); ok(`fresh profile: closed, its header row only (${JSON.stringify(a)})`, a && !a.open && a.aria === 'false' && a.bodyH === 0 && a.boxH <= a.headH + 16, a);
    await p.click('.view .rt-head'); await sleep(400); const b = await rt(p); ok('a tap opens it', b.open && b.aria === 'true' && b.bodyH > 100, b);
    await go(p, 'schedule'); await sleep(1200); await go(p, 'season'); await p.waitForSelector('.view .rt', { timeout: 15000 }); await sleep(400);
    const c = await rt(p); ok('…still open after leaving the tab and coming back', c.open && c.bodyH > 100, c);
    await p.reload(); await p.waitForSelector('.view .rt', { timeout: 15000 }); await sleep(400);
    const d = await rt(p); ok('…still open after a reload', d.open && d.bodyH > 100, d);
    await p.click('.view .rt-head'); await sleep(300); await p.reload(); await p.waitForSelector('.view .rt', { timeout: 15000 }); await sleep(400);
    const e = await rt(p); ok('closed again: stays closed after a reload', !e.open && e.bodyH === 0, e);
    ok('no page errors', p.errors.length === 0, p.errors);
  } finally { await ctx.close(); await br.close(); web.close(); }
  console.log(`\ntoprated: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
