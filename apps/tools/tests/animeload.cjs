// node tests/animeload.cjs: the Anime screens while the catalogue is slow, busy or away. The season's pages are asked
// together and painted in order; a 429 on one of them never takes a card off the screen (the pages already there stay,
// the missing ones are asked again by themselves after AniList's Retry-After), and no query is sent twice but for the
// one AniList refused. «Discover» opened offline says so once, in the first row, in the room of the placeholders, and
// fills by itself when the connection comes back, without a click. Nothing on the page moves: the layout shift stays
// under 0.05 on a phone and a computer. The catalogue is a made-up stand-in: no real site is reached.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (i) => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `Show ${i}`, english: `Show ${i}`, native: `作品${i}`, userPreferred: `Show ${i}` }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#2255aa' }, bannerImage: null, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Action'], averageScore: 60 + (i * 7) % 35, popularity: 50000 - i * 300, isAdult: false, siteUrl: `https://example.invalid/anime/${1000 + i}`, nextAiringEpisode: null, studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, mediaListEntry: null });
const many = (n, k = 0) => Array.from({ length: n }, (_, i) => mk(i + k));
function answer(q, v) {
  if (/trending: Page/.test(q)) return { trending: { media: many(20) }, airing: { media: many(24, 100) }, season: { media: many(24, 200) }, top: { media: many(20, 300) }, movies: { media: many(20, 400) } };
  if (/Viewer/.test(q)) return { Viewer: { id: 9001, name: 'Test Viewer', avatar: null, mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [] } };
  if (/media\(type: ANIME, season/.test(q)) { const pg = v.page || 1; return { Page: { pageInfo: { hasNextPage: pg < 4 }, media: many(50, pg * 50) } }; }
  if (/Page/.test(q)) return { Page: { pageInfo: { hasNextPage: false }, media: [], airingSchedules: [] } };
  return {};
}
// (mode: «r429» refuses every third query with a 429 and Retry-After: 1; `offline` aborts every request.)
const S = { mode: 'ok', lat: 400, offline: false, n: 0, refused: [], log: [] };
async function route(r) {
  const req = r.request(); const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after', 'content-type': 'application/json' };
  if (new URL(req.url()).host !== 'graphql.anilist.co') return r.abort('blockedbyclient').catch(() => undefined);
  if (S.offline) return r.abort('internetdisconnected').catch(() => undefined);
  let q = {}; try { q = JSON.parse(req.postData() || '{}'); } catch { q = {}; }
  const key = (q.query || '').slice(0, 60) + JSON.stringify(q.variables || {}); const seq = ++S.n; S.log.push(key);
  await sleep(S.lat);
  if (S.mode === 'r429' && seq % 3 === 0) { S.refused.push(key); return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '1' }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }] }) }).catch(() => undefined); }
  return r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ data: answer(q.query || '', q.variables || {}) }) }).catch(() => undefined);
}
// (A query sent again counts as a duplicate unless AniList refused it before.)
const dups = () => { const seen = new Map(); let d = 0; for (const k of S.log) seen.set(k, (seen.get(k) || 0) + 1); for (const [k, n] of seen) d += Math.max(0, n - 1 - S.refused.filter((x) => x === k).length); return d; };
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let br, base;
async function open(tab, w, hh, offline) {
  const ctx = await br.newContext({ viewport: { width: w, height: hh }, isMobile: w < 500, hasTouch: w < 500 });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route);
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript((off) => {
    window.__ktAlScale = 0.3; window.__off = off; window.__cls = 0;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.__off !== true });
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* none */ }
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list' }));
    localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, offline);
  await p.goto(`${base}/#/anime?tab=${tab}`, { waitUntil: 'domcontentloaded' });
  return { p, ctx };
}
const cls = (p) => p.evaluate(() => +window.__cls.toFixed(4));

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${web.address().port}`;
  br = await chromium.launch();
  for (const [w, hh] of [[360, 800], [1280, 720]]) {
    const at = `${w}x${hh}`;
    // ---- the season, every third query refused
    Object.assign(S, { mode: 'r429', offline: false, n: 0, refused: [], log: [] });
    { const { p, ctx } = await open('season', w, hh, false); const seq = []; const t0 = Date.now();
      while (Date.now() - t0 < 9000) { seq.push(await p.evaluate(() => document.querySelectorAll('.anime-card').length).catch(() => -1)); if (seq[seq.length - 1] >= 200) break; await sleep(150); }
      const drops = seq.filter((n, i) => i && n < seq[i - 1]).length;
      ok(`season ${at}: a 429 never takes cards off`, drops === 0, seq.join(','));
      ok(`season ${at}: every page comes by itself`, seq[seq.length - 1] === 200, seq.slice(-3));
      ok(`season ${at}: a 429 was met`, S.refused.length > 0, S.log.length);
      ok(`season ${at}: no query sent twice`, dups() === 0, S.log);
      const c = await cls(p); ok(`season ${at}: layout shift < 0.05`, c < 0.05, c);
      ok(`season ${at}: no page errors`, !p.errors.length, p.errors);
      await ctx.close(); }
    // ---- «Discover» opened offline, then back online
    Object.assign(S, { mode: 'ok', offline: true, n: 0, refused: [], log: [] });
    { const { p, ctx } = await open('discover', w, hh, true);
      let off = 0; for (let i = 0; i < 30 && !off; i++) { await sleep(100); off = await p.evaluate(() => document.querySelectorAll('.dc-rail[data-state="offline"]').length); }
      ok(`discover ${at}: offline said in place, once`, off >= 5 && await p.evaluate(() => document.querySelectorAll('.dc-rail .net-fail').length === 1 && /offline/i.test(document.querySelector('.dc-rail .net-fail').textContent)), off);
      ok(`discover ${at}: no row hidden`, await p.evaluate(() => ![...document.querySelectorAll('.dc-rail')].some((x) => x.hidden && x.getAttribute('aria-label') !== 'Continue watching')));
      S.offline = false; await p.evaluate(() => { window.__off = false; window.dispatchEvent(new Event('online')); });
      let cards = 0; for (let i = 0; i < 40 && cards < 100; i++) { await sleep(100); cards = await p.evaluate(() => document.querySelectorAll('.dc-rail[data-state="ready"] .dc-poster').length); }
      ok(`discover ${at}: back online, filled without a click`, cards >= 100, cards);
      ok(`discover ${at}: no query sent twice`, dups() === 0, S.log);
      const c = await cls(p); ok(`discover ${at}: layout shift < 0.05`, c < 0.05, c);
      ok(`discover ${at}: no page errors`, !p.errors.length, p.errors);
      await ctx.close(); }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
