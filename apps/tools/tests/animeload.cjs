// node tests/animeload.cjs: the Anime screens while the catalogue is slow, busy or away. The season's pages are asked
// together and painted in order; a 429 on one of them never takes a card off the screen (the pages already there stay,
// the missing ones are asked again by themselves after AniList's Retry-After), and no query is sent twice but for the
// one AniList refused. «Discover» opened offline says so once, on screen, in the room of the hero's placeholder, and
// fills by itself when the connection comes back, without a click. Nothing on the page moves: the layout shift stays
// under 0.05 on a phone and a computer. Opened again — back from a show, the app started again — the kept page is on
// screen before any answer (nothing asked, scrolled where it was); an old one is replaced in place, never fewer cards;
// another account never sees the first one's marks. The catalogue is a made-up stand-in: no real site is reached.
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
const S = { mode: 'ok', lat: 400, offline: false, n: 0, refused: [], log: [], answered: [], mark: false, v2: false };
async function route(r) {
  const req = r.request(); const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after', 'content-type': 'application/json' };
  if (new URL(req.url()).host !== 'graphql.anilist.co') return r.abort('blockedbyclient').catch(() => undefined);
  if (S.offline) return r.abort('internetdisconnected').catch(() => undefined);
  let q = {}; try { q = JSON.parse(req.postData() || '{}'); } catch { q = {}; }
  const key = (q.query || '').slice(0, 60) + JSON.stringify(q.variables || {}); const seq = ++S.n; S.log.push(key);
  await sleep(S.lat);
  if (S.mode === 'r429' && seq % 3 === 0) { S.refused.push(key); return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '1' }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }] }) }).catch(() => undefined); }
  const data = answer(q.query || '', q.variables || {});
  // (`mark`: the first trending show on the signed-in account's list, seen to the end; `v2`: the catalogue changed since.)
  if (data.trending) for (const k of Object.keys(data)) data[k].media = data[k].media.map((m, i) => ({ ...m, title: S.v2 ? { ...m.title, userPreferred: `${m.title.userPreferred} v2` } : m.title, mediaListEntry: S.mark && k === 'trending' && i === 0 ? { id: 1, status: 'COMPLETED', progress: 12, score: 0 } : null }));
  S.answered.push(seq);
  return r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ data }) }).catch(() => undefined);
}
// (A query sent again counts as a duplicate unless AniList refused it before.)
// (Answers to queries sent after the `n`th — what a page loaded since could have been waiting for.)
const answeredSince = (n) => S.answered.filter((x) => x > n).length;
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
      while (Date.now() - t0 < 9000) { seq.push(await p.evaluate(() => Number(document.querySelector('.vgrid')?.dataset.count || document.querySelectorAll('.anime-card').length)).catch(() => -1)); if (seq[seq.length - 1] >= 200) break; await sleep(150); }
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
      ok(`discover ${at}: offline said in place, once`, off >= 5 && await p.evaluate(() => { const all = [...document.querySelectorAll('.net-fail')]; const b = all[0]?.getBoundingClientRect(); return all.length === 1 && /offline/i.test(all[0].textContent) && b.height > 60 && b.top >= 0 && b.bottom <= innerHeight; }), off);
      // (Continue watching and New episodes stay hidden with nothing to show — nothing watched here.)
      const hiddenRows = await p.evaluate(() => [...document.querySelectorAll('.dc-rail')].filter((x) => x.hidden && x.getAttribute('aria-label') !== 'Continue watching' && !x.classList.contains('ne-rail')).map((x) => x.getAttribute('aria-label') || x.className));
      ok(`discover ${at}: no row hidden`, !hiddenRows.length, hiddenRows);
      S.offline = false; await p.evaluate(() => { window.__off = false; window.dispatchEvent(new Event('online')); });
      let cards = 0; for (let i = 0; i < 40 && cards < 100; i++) { await sleep(100); cards = await p.evaluate(() => document.querySelectorAll('.dc-rail[data-state="ready"] .dc-poster').length); }
      ok(`discover ${at}: back online, filled without a click`, cards >= 100, cards);
      ok(`discover ${at}: no query sent twice`, dups() === 0, S.log);
      const c = await cls(p); ok(`discover ${at}: layout shift < 0.05`, c < 0.05, c);
      ok(`discover ${at}: no page errors`, !p.errors.length, p.errors);
      await ctx.close(); }
    // ---- opened again: back from a show, the app started again, the kept page old, another account signed in
    Object.assign(S, { mode: 'ok', lat: 1200, offline: false, n: 0, refused: [], log: [], answered: [], mark: true, v2: false });
    { const { p, ctx } = await open('discover', w, hh, false);
      const cards = () => p.evaluate(() => document.querySelectorAll('.dc-rail[data-state="ready"] .dc-poster').length).catch(() => -1);
      const watched = () => p.evaluate(() => document.querySelectorAll('.dc-rail .dc-poster.kc-watched-on').length).catch(() => -1);
      const scroller = () => p.evaluate(() => { let r = document.querySelector('.dc-page'); while (r && !/(auto|scroll)/.test(getComputedStyle(r).overflowY)) r = r.parentElement; const e = r || document.scrollingElement; return e.scrollTop; });
      let n = 0; for (let i = 0; i < 80 && n < 100; i++) { await sleep(100); n = await cards(); }
      ok(`again ${at}: first open filled`, n >= 100, n);
      ok(`again ${at}: the account's own mark shown`, await watched() > 0);
      const y = await p.evaluate(() => { let r = document.querySelector('.dc-page'); while (r && !/(auto|scroll)/.test(getComputedStyle(r).overflowY)) r = r.parentElement; const e = r || document.scrollingElement; e.scrollTop = 400; return e.scrollTop; });
      // (The first open's own requests out of the way first — the tiles' pictures one after another, the library's list a
      // few seconds after the start —: whatever is asked past this point is asked by going to the show and back.)
      { let last = S.n, at = Date.now(); const t1 = at; while ((Date.now() - at < 2500 || Date.now() - t1 < 7500) && Date.now() - t1 < 30000) { await sleep(100); if (S.n !== last) { last = S.n; at = Date.now(); } } }
      await p.evaluate(() => { location.hash = '#/anime/1000'; }); await sleep(800);
      const sent = S.n; await p.evaluate(() => history.back()); await sleep(60);
      ok(`again ${at}: back from a show, cards there at once`, await cards() >= 100);
      await sleep(400);
      ok(`again ${at}: back from a show, nothing asked`, S.n === sent, S.log.slice(sent));
      ok(`again ${at}: back from a show, scrolled where it was`, Math.abs((await scroller()) - y) <= 2, [y, await scroller()]);
      // (Started again with the page kept: painted before any answer, nothing asked, no «refreshing» line.)
      let s0 = S.n; await p.reload({ waitUntil: 'commit' });
      let early = 0; for (let i = 0; i < 30 && early < 100; i++) { await sleep(30); early = await cards(); }
      ok(`again ${at}: started again, cards before any answer`, early >= 100 && answeredSince(s0) === 0, [early, answeredSince(s0)]);
      await sleep(2200);
      ok(`again ${at}: started again, a new page not asked again`, !S.log.slice(s0).some((k) => /MediaSeason, \$year/.test(k)), S.log.slice(s0));
      ok(`again ${at}: started again, no «refreshing» line left on`, await p.evaluate(() => ![...document.querySelectorAll('.net-note.net-bar')].some((x) => !x.hidden)));
      // (The kept page two hours old: painted, then replaced in place — never fewer cards on the way.)
      S.v2 = true; await p.evaluate(() => { const ix = JSON.parse(localStorage.getItem('kt.cache.animeIdx') || '{}'); for (const k of Object.keys(ix)) if (k.startsWith('discover')) ix[k].at = Date.now() - 2 * 3600e3; localStorage.setItem('kt.cache.animeIdx', JSON.stringify(ix)); });
      s0 = S.n; await p.reload({ waitUntil: 'commit' });
      const seq = []; let v2 = false; const t0 = Date.now();
      while (Date.now() - t0 < 8000 && !v2) { seq.push(await cards()); v2 = await p.evaluate(() => / v2$/.test(document.querySelector('.dc-rail .dc-poster .kc-title')?.textContent || '')).catch(() => false); await sleep(50); }
      const firstFull = seq.findIndex((x) => x >= 100);
      ok(`again ${at}: old page painted before the answer`, firstFull >= 0 && firstFull * 50 < 1000, seq.slice(0, 8));
      ok(`again ${at}: old page replaced in place`, v2 && seq.slice(firstFull).every((x) => x >= 100), seq.slice(-4));
      // (Another account signed in: the kept page's public rows shown, the other account's marks not.)
      ok(`again ${at}: the first account's mark there before the switch`, await watched() > 0);
      S.mark = false; await p.addInitScript(() => { localStorage.setItem('kt.anilist.token', 'OTHER-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9002, name: 'Other', scoreFormat: 'POINT_10' })); });
      s0 = S.n; await p.reload({ waitUntil: 'commit' });
      early = 0; for (let i = 0; i < 30 && early < 100; i++) { await sleep(30); early = await cards(); }
      ok(`again ${at}: another account, public rows kept`, early >= 100 && answeredSince(s0) === 0, [early, answeredSince(s0)]);
      ok(`again ${at}: another account, no mark of the first one`, await watched() === 0);
      await sleep(2000);
      ok(`again ${at}: another account, the page asked for again`, S.n > s0 && await watched() === 0);
      const c = await cls(p); ok(`again ${at}: layout shift < 0.05`, c < 0.05, c);
      ok(`again ${at}: no page errors`, !p.errors.length, p.errors);
      await ctx.close(); }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
