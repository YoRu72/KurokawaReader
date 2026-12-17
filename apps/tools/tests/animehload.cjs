// node tests/animehload.cjs: how the Anime lists load. A long grid (My list of 500 shows) keeps only the rows near the
// screen in the page — the right ones as it is scrolled, the focused card kept, right to left in Arabic — and Back from
// a show finds it scrolled where it was. The kept lists live in IndexedDB: the list is painted before any answer after
// a restart, the old localStorage copies are moved there, and another account's lists are let go. A failed Discover is
// asked again by itself 5 s and 15 s after it was first asked (scaled down here), the failure said between the two. A
// card pointed at for a moment warms its show's page — never when it is only passed over, never while AniList is busy,
// at most a few a minute. A search's next page comes by scrolling, its button left for the keyboard. A show both in a
// status list and in a custom list is in My list once. A card with no colour of its own shows its plate until its
// picture comes. The catalogue is a made-up stand-in: no real site is reached.
// HLOAD_SHOTS=<dir>: screenshots (Season mid-scroll en + ar, a plate, a failed rail waiting, My list).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist'); const SHOTS = process.env.HLOAD_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (i, color = '#2255aa', cover = '') => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `Show ${i}`, english: `Show ${i}`, native: `作品${i}`, userPreferred: `Show ${i}` }, synonyms: [], coverImage: { large: cover, extraLarge: cover, color }, bannerImage: null, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Action'], averageScore: 70, popularity: 50000 - i, isAdult: false, siteUrl: `https://example.invalid/anime/${1000 + i}`, nextAiringEpisode: null, studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, mediaListEntry: null });
const many = (n, k = 0) => Array.from({ length: n }, (_, i) => mk(i + k));
const entry = (i) => ({ id: 70000 + i, status: 'CURRENT', progress: 1, score: 0, media: mk(i) });
const S = { lat: 150, listN: 500, dupe: false, failDiscover: false, plate: false, log: [] };
function answer(q, v) {
  if (/trending: Page/.test(q)) return { trending: { media: S.plate ? [mk(0, null, `${base}/slow.png`), ...many(19, 1)] : many(20) }, airing: { media: many(24, 100) }, season: { media: many(24, 200) }, top: { media: many(20, 300) }, movies: { media: many(20, 400) } };
  if (/Viewer/.test(q)) return { Viewer: { id: 9001, name: 'Test Viewer', avatar: null, mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (/MediaListCollection/.test(q)) {
    if (S.dupe) return { MediaListCollection: { lists: [{ entries: [entry(1), entry(2)] }, { entries: [entry(1)] }] } };
    return { MediaListCollection: { lists: v.status && v.status.includes('CURRENT') ? [{ entries: Array.from({ length: S.listN }, (_, i) => entry(i)) }] : [] } };
  }
  if (/Media\(id: \$id/.test(q)) return { Media: mk(v.id - 1000) };
  if (/\$q: String, \$page/.test(q)) { const pg = v.page || 1; return { Page: { pageInfo: { hasNextPage: pg < 3 }, media: many(50, pg * 50) } }; }
  if (/season: \$season/.test(q)) { const pg = v.page || 1; return { Page: { pageInfo: { hasNextPage: pg < 4 }, media: many(50, pg * 50) } }; }
  if (/Page/.test(q)) return { Page: { pageInfo: { hasNextPage: false }, media: [], airingSchedules: [], studios: [], activities: [] } };
  return {};
}
async function route(r) {
  const req = r.request(); const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after', 'content-type': 'application/json' };
  if (new URL(req.url()).host !== 'graphql.anilist.co') return r.abort('blockedbyclient').catch(() => undefined);
  let q = {}; try { q = JSON.parse(req.postData() || '{}'); } catch { q = {}; }
  S.log.push({ t: Date.now(), q: q.query || '', v: q.variables || {} });
  await sleep(S.slowPages && /season: \$season/.test(q.query || '') && (q.variables?.page || 1) > 1 ? 3500 : S.lat);
  if (S.failDiscover && /trending: Page/.test(q.query || '')) return r.abort('connectionreset').catch(() => undefined);
  return r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ data: answer(q.query || '', q.variables || {}) }) }).catch(() => undefined);
}
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/slow.png') { setTimeout(() => { res.writeHead(404); res.end(); }, 20000); return; }
  if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let br, base;
async function open(hash, o = {}) {
  const ctx = await br.newContext({ viewport: { width: o.w || 1280, height: o.h || 800 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route);
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(([lang, scale]) => {
    if (sessionStorage.getItem('hl.init')) return; sessionStorage.setItem('hl.init', '1');
    window.__ktAlScale = scale;
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list' }));
    localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, [o.lang || 'en', o.scale || 1]);
  await p.addInitScript((scale) => { window.__ktAlScale = scale; }, o.scale || 1);
  await p.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded' });
  return { p, ctx };
}
const scrollerJs = `(() => { let r = document.querySelector('.vgrid'); while (r && !/(auto|scroll)/.test(getComputedStyle(r).overflowY)) r = r.parentElement; return r || document.scrollingElement; })()`;
const visibleTitles = (p) => p.evaluate(() => [...document.querySelectorAll('.vgrid .anime-card')].filter((c) => { const b = c.getBoundingClientRect(); return b.bottom > 60 && b.top < innerHeight && b.width > 0; }).map((c) => Number(/\d+/.exec(c.querySelector('.anime-title').textContent)[0])));
const waitFor = async (p, fn, arg, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await sleep(60); } return false; };
const idb = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kt-blob-cache', 1); r.onsuccess = () => { try { const q = r.result.transaction('entries', 'readonly').objectStore('entries').getAllKeys(); q.onsuccess = () => res(q.result.map(String)); q.onerror = () => res([]); } catch { res([]); } }; r.onerror = () => res([]); }));

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${web.address().port}`;
  br = await chromium.launch();

  // ---- a long grid: My list of 500
  { const { p, ctx } = await open('#/anime?tab=list');
    ok('grid: the 500 shows counted', await waitFor(p, () => document.querySelector('.vgrid')?.dataset.count === '500'));
    await sleep(300);
    const inDom = await p.evaluate(() => document.querySelectorAll('.vgrid .anime-card').length);
    ok(`grid: cards in the page stay few (${inDom} of 500)`, inDom > 0 && inDom <= 120, inDom);
    const tall = await p.evaluate(`(() => { const s = ${scrollerJs}; return s.scrollHeight > 8000; })()`); ok('grid: as tall as the whole list', tall);
    await p.evaluate(`(() => { const s = ${scrollerJs}; s.scrollTop = s.scrollHeight / 2; })()`); await sleep(400);
    const mid = await visibleTitles(p); const inDom2 = await p.evaluate(() => document.querySelectorAll('.vgrid .anime-card').length);
    ok(`grid: mid-scroll shows the middle of the list (${mid[0]}…${mid[mid.length - 1]})`, mid.length >= 4 && mid[0] > 150 && mid[mid.length - 1] < 350 && mid.every((x, i) => !i || x === mid[i - 1] + 1), mid);
    ok('grid: still few cards in the page mid-scroll', inDom2 <= 120, inDom2);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'mylist-midscroll-en.png') });
    // (Back from a show: where it was.)
    const y = await p.evaluate(`${scrollerJs}.scrollTop`); const first = mid[0];
    await p.evaluate(() => { location.hash = '#/anime/1000'; }); await sleep(700); await p.evaluate(() => history.back()); await sleep(500);
    const y2 = await p.evaluate(`${scrollerJs}.scrollTop`); const back = await visibleTitles(p);
    ok('grid: back from a show, scrolled where it was', Math.abs(y2 - y) <= 2 && back[0] === first, [y, y2, first, back[0]]);
    // (The focused card kept in the page while it is scrolled far away.)
    await p.evaluate(() => { const c = [...document.querySelectorAll('.vgrid .anime-card')].find((x) => x.getBoundingClientRect().top > 100); c.focus(); window.__f = c; });
    await p.evaluate(`(() => { const s = ${scrollerJs}; s.scrollTop = 0; })()`); await sleep(400);
    ok('grid: the focused card stays in the page scrolled away', await p.evaluate(() => window.__f.isConnected && document.activeElement === window.__f));
    // (Restarted: painted from IndexedDB before any answer; nothing of the lists left in localStorage.)
    const keys = await idb(p); ok('idb: the list kept in IndexedDB', keys.includes('list:9001:CURRENT'), keys);
    ok('idb: no list in localStorage', await p.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('kt.cache.animeList'))));
    S.lat = 2500; const n0 = S.log.length; await p.reload({ waitUntil: 'commit' });
    let early = false; for (let i = 0; i < 25 && !early; i++) { await sleep(40); early = await p.evaluate(() => document.querySelector('.vgrid')?.dataset.count === '500' && !!document.querySelector('.vgrid .anime-card')).catch(() => false); }
    ok('idb: restarted, the list painted from what was kept before any answer', early && S.log.length - n0 <= 2, [early, S.log.length - n0]);
    S.lat = 150; await sleep(2800);
    ok('grid: no page errors', !p.errors.length, p.errors);
    await ctx.close(); }

  // ---- old localStorage copies moved; another account's lists let go
  { const { p, ctx } = await open('#/settings');
    await p.evaluate(() => { localStorage.setItem('kt.cache.animeIdx', JSON.stringify({ 'list:9001:CURRENT': { at: Date.now(), n: 10 }, 'discover:v2:0': { at: Date.now(), n: 10 } })); localStorage.setItem('kt.cache.animeList.list:9001:CURRENT', JSON.stringify({ at: Date.now(), v: [] })); localStorage.setItem('kt.cache.animeList.discover:v2:0', JSON.stringify({ at: Date.now(), v: { trending: [] } })); localStorage.setItem('kt.cache.animeUid', '9001'); });
    await p.evaluate(() => { location.hash = '#/anime?tab=list'; }); await sleep(1500);
    const keys = await idb(p);
    ok('idb: the old localStorage lists moved into IndexedDB', keys.includes('list:9001:CURRENT') && keys.includes('discover:v2:0') && await p.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('kt.cache.animeList.'))), keys);
    await p.evaluate(() => { localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9002, name: 'Other', scoreFormat: 'POINT_10' })); }); await p.reload(); await sleep(1500);
    const k2 = await idb(p); const ix = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('kt.cache.animeIdx') || '{}')));
    ok('idb: another account, the first one\'s lists let go (Discover kept)', !k2.includes('list:9001:CURRENT') && !ix.includes('list:9001:CURRENT') && k2.includes('discover:v2:0'), [k2, ix]);
    await ctx.close(); }

  // ---- a show both in a status list and in a custom list: once
  { S.dupe = true; const { p, ctx } = await open('#/anime?tab=list');
    await waitFor(p, () => !!document.querySelector('.vgrid .anime-card'));
    const n = await p.evaluate(() => document.querySelectorAll('.vgrid .anime-card').length);
    ok('my list: a show also in a custom list is there once', n === 2, n);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'mylist-en.png') });
    S.dupe = false; await ctx.close(); }

  // ---- Season mid-scroll, English and Arabic (right to left)
  for (const lang of ['en', 'ar']) {
    const { p, ctx } = await open('#/anime?tab=season', { lang });
    await waitFor(p, () => document.querySelector('.vgrid')?.dataset.count === '200');
    await p.evaluate(`(() => { const s = ${scrollerJs}; s.scrollTop = s.scrollHeight * 0.45; })()`); await sleep(500);
    const row = await p.evaluate(() => { const r = [...document.querySelectorAll('.vgrid-row')].find((x) => x.getBoundingClientRect().top > 80); const cs = [...r.querySelectorAll('.anime-card')]; return cs.slice(0, 2).map((c) => c.getBoundingClientRect().left); });
    ok(`season ${lang}: a row's cards in the reading order`, lang === 'ar' ? row[0] > row[1] : row[0] < row[1], row);
    const vis = await visibleTitles(p); ok(`season ${lang}: mid-scroll shows the middle of the chart`, vis.length >= 4 && vis[0] > 100 && vis[0] < 200, vis);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `season-midscroll-${lang}.png`) });
    ok(`season ${lang}: no page errors`, !p.errors.length, p.errors);
    await ctx.close();
  }

  // ---- a card pointed at warms its page
  { S.slowPages = true; S.log = []; const { p, ctx } = await open('#/anime?tab=season');
    // (The show's own request — not its page's further facts, anime/alDetail.ts, asked once the page is up.)
    const media = () => S.log.filter((x) => /Media\(id: \$id/.test(x.q) && !/tags \{ name rank/.test(x.q)).map((x) => x.v.id);
    const at = (i) => p.evaluate((k) => { const c = document.querySelectorAll('.vgrid .anime-card')[k]; const b = c.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 3, Number(c.dataset.key)]; }, i);
    // (AniList busy with what the screen asked — the season's later pages —: nothing asked ahead.)
    await waitFor(p, () => document.querySelectorAll('.vgrid .anime-card').length >= 10); await sleep(300);
    const [x4, y4] = await at(4); await p.mouse.move(x4, y4); await sleep(600);
    ok('hover: nothing asked ahead while AniList is busy', media().length === 0, media());
    await p.mouse.move(5, 790); S.slowPages = false;
    await waitFor(p, () => document.querySelector('.vgrid')?.dataset.count === '200', null, 12000); await sleep(800); S.log = [];
    const [x0, y0, id0] = await at(0); await p.mouse.move(x0, y0); await sleep(500);
    ok('hover: a card pointed at asks for its show once', media().length === 1 && media()[0] === id0, media());
    for (let i = 1; i <= 3; i++) { const [x, y] = await at(i); await p.mouse.move(x, y); await sleep(40); } await p.mouse.move(5, 790); await sleep(400);
    ok('hover: cards only passed over ask nothing', media().length === 1, media());
    for (let i = 5; i < 15; i++) { const [x, y] = await at(i); await p.mouse.move(x, y); await sleep(350); await p.mouse.move(5, 790); await sleep(60); }
    ok(`hover: at most 6 a minute (${media().length})`, media().length <= 6 && media().length >= 3, media());
    // (The warmed show's page opens from it: not asked again.)
    const n0 = media().length; await p.evaluate((id) => { location.hash = `#/anime/${id}`; }, id0); await p.waitForSelector('.anime-head', { timeout: 8000 }).catch(() => null);
    ok('hover: the warmed show\'s page opens without asking for it again', media().length === n0 && await p.evaluate(() => !!document.querySelector('.anime-head')), media());
    ok('hover: no page errors', !p.errors.length, p.errors);
    await ctx.close(); }

  // ---- a search's next page by scrolling
  { const { p, ctx } = await open('#/anime?tab=search&q=Show');
    // (The best match stands above the grid — the top box —: the shows are the grid's and that one.)
    const shows = (n) => `Number(document.querySelector('.vgrid')?.dataset.count) + (document.querySelector('.top-box')?.dataset.id ? 1 : 0) === ${n}`;
    const pages = () => S.log.filter((x) => /\$q: String, \$page/.test(x.q)).map((x) => x.v.page || 1);
    await waitFor(p, shows(50)); await sleep(500);
    ok('scroll: the first page alone at first', Math.max(...pages()) === 1, pages());
    await p.evaluate(`(() => { const s = ${scrollerJs}; s.scrollTop = s.scrollHeight; })()`);
    ok('scroll: the next page asked by scrolling, no click', await waitFor(p, shows(100)), pages());
    ok('scroll: the button kept for the keyboard', await p.evaluate(() => { const b = document.querySelector('.anime-more'); return !!b && b.tagName === 'BUTTON' && !b.hidden; }));
    await p.focus('.anime-more'); await p.keyboard.press('Enter');
    ok('scroll: the last page reached, the button gone', await waitFor(p, `${shows(150)} && document.querySelector('.anime-more').hidden`), pages());
    ok('scroll: no page asked twice', new Set(pages()).size === pages().length, pages());
    await ctx.close(); }

  // ---- Discover failing: asked again at 5 s and 15 s (scaled ×0.2: 1 s and 3 s), said in between
  { S.failDiscover = true; S.lat = 50; S.log = []; const { p, ctx } = await open('#/anime?tab=discover', { scale: 0.2 });
    const asks = () => { const ts = S.log.filter((x) => /trending: Page/.test(x.q)).map((x) => x.t); return ts.filter((x, i) => !i || x - ts[i - 1] > 400); };
    // (A failed try is a burst: the query and its one retry in the queue; the mirror is asked beside it.)
    const said = await waitFor(p, () => !!document.querySelector('.dc-rail .net-fail'), null, 12000); const atSaid = asks().length;
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'rail-failed-waiting.png') });
    const t1 = Date.now(); while (Date.now() - t1 < 12000 && asks().length < 3) await sleep(100); await sleep(4000);
    const a = asks(); const rel = a.map((x) => x - a[0]);
    ok(`reask: asked three times in all, the second no sooner than 1 s and the third no sooner than 3 s after the first (${rel.join(', ')} ms)`, a.length === 3 && rel[1] >= 700 && rel[2] >= 2600, rel);
    ok('reask: nothing said after the first failure; said after the second, while the last is waited for', said && atSaid === 2, [said, atSaid]);
    ok('reask: said again once the last failed, and no more asked', await waitFor(p, () => !!document.querySelector('.dc-rail .net-fail'), null, 12000) && asks().length === 3, asks().length);
    S.failDiscover = false; S.lat = 150; await ctx.close(); }

  // ---- a card with no colour: its plate until the picture comes
  { S.plate = true; const { p, ctx } = await open('#/anime?tab=discover');
    await waitFor(p, () => !!document.querySelector('.dc-rail[data-state="ready"] .dc-poster'));
    const pl = await p.evaluate(() => { const c = document.querySelector('.dc-poster[data-key="1000"] .dc-poster-pic'); return c ? { plate: c.classList.contains('plate'), bg: getComputedStyle(c).backgroundImage.includes('gradient') } : null; });
    ok('plate: shown while the picture is coming', !!pl && pl.plate && pl.bg, pl);
    if (SHOTS) { await p.evaluate(() => document.querySelector('.dc-poster[data-key="1000"]').scrollIntoView({ block: 'center' })); await sleep(200); await p.screenshot({ path: path.join(SHOTS, 'poster-plate.png') }); }
    S.plate = false; await ctx.close(); }

  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
