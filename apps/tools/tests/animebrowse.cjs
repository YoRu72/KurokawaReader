// node tests/animebrowse.cjs: browsing without a word typed, and to the real end. (1) The empty search of Anime and of TV
// & Movies shows something at once — the searches made before, the genres, a grid of what is popular — and goes on as it
// is scrolled. (2) A tag opened from a show finds every show that carries it: AniList's lowest rank sent as 0, a filter
// left from before not narrowing it, a page refused in the middle (429) asked again by itself, a short page not the
// end, no show twice; a genre only the mirror knows sent under AniList's name. TV's Browse the same. (3) No placeholder
// stays for good: an AniList that never answers, one that asked to wait a minute, a browser store that never opens and a
// catalogue that hangs each end in a message with «Try again», and an answer that comes late still takes its place. A
// query of five aliased pages is paid for as five, so the app's own rows never meet AniList's limit.
// The catalogues are made-up stand-ins: no real site is reached. BROWSE_SHOTS=<dir>: screenshots.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist'); const SHOTS = process.env.BROWSE_SHOTS || ''; const REPO = path.join(ROOT, '..', '..', 'repo');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 280000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HUES = [205, 340, 160, 265, 15, 190, 300, 120]; const pic = (i) => `https://img.example/${i}.svg`;
const NAMES = ['Harbour of Paper Boats', 'The Clockmaker’s Garden', 'Night Ferry', 'Lantern Season', 'Tin Orchard', 'Salt and Snow', 'A Quiet Signal', 'Glass Meridian', 'The Last Tram', 'Cloud Atelier'];
const mk = (i) => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `${NAMES[i % 10]} ${i}`, english: null, native: null, userPreferred: `${NAMES[i % 10]} ${i}` }, synonyms: [], coverImage: { large: pic(i), extraLarge: pic(i), color: `hsl(${HUES[i % 8]},45%,40%)` }, bannerImage: null, format: 'TV', status: 'FINISHED', episodes: 12, season: 'FALL', seasonYear: 2010 + (i % 15), startDate: { year: 2010 }, genres: ['Drama'], averageScore: 60 + (i % 30), popularity: 9000 - i, isAdult: false, siteUrl: 'https://example.invalid', nextAiringEpisode: null, mediaListEntry: null });
const range = (a, n) => Array.from({ length: n }, (_, i) => mk(a + i));
const S = { log: [], hang: false, refuseTag: 0, held: false, limit: 0 };
const hanging = [];
/** (A tag of 118 shows over four pages: the second one short, the third with a show of the first again.) */
const TAG = [range(0, 50), range(50, 11), [mk(3), ...range(61, 40)], range(101, 17)];
function answer(q, v) {
  if (/trending: Page/.test(q)) return { trending: { media: range(0, 20) }, airing: { media: range(100, 20) }, season: { media: range(200, 20) }, top: { media: range(300, 20) }, movies: { media: range(400, 20) } };
  if (/MediaTagCollection/.test(q)) return { GenreCollection: ['Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'], MediaTagCollection: [{ name: 'Harbour', category: 'Setting-Scene', isAdult: false, isGeneralSpoiler: false, isMediaSpoiler: false }] };
  if (/studios\(sort: \[FAVOURITES_DESC\]\)/.test(q)) return { Page: { studios: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Made-up Studio ${i}`, isAnimationStudio: true, favourites: 100 - i, media: { nodes: [{ bannerImage: pic(i), coverImage: { extraLarge: pic(i), color: null } }] } })) } };
  if (/media\(search: \$q, id_in/.test(q)) {
    const pg = v.page || 1; if (v.tags) return { Page: { pageInfo: { hasNextPage: pg < 4 }, media: TAG[pg - 1] || [] } };
    return { Page: { pageInfo: { hasNextPage: true }, media: range(500 + (pg - 1) * 50, 50) } };
  }
  if (/works: media/.test(q)) return { Studio: { id: 3, name: 'Made-up Studio 3', isAnimationStudio: true, favourites: 9, media: { nodes: [] }, works: { pageInfo: { hasNextPage: false, total: 12 }, nodes: range(0, 12) } } };
  return { Page: { pageInfo: { hasNextPage: false }, media: [], airingSchedules: [], studios: [] } };
}
async function route(r) {
  const req = r.request(); const u = new URL(req.url()); const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'content-type': 'application/json' };
  if (u.host === 'img.example') { const i = Number(/(\d+)/.exec(u.pathname)[1]); return r.fulfill({ headers: { 'content-type': 'image/svg+xml' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="430"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${HUES[i % 8]},45%,55%)"/><stop offset="1" stop-color="hsl(${HUES[(i + 3) % 8]},50%,22%)"/></linearGradient></defs><rect width="300" height="430" fill="url(#g)"/><circle cx="${60 + (i * 37) % 180}" cy="${90 + (i * 53) % 200}" r="${30 + (i % 5) * 12}" fill="rgb(255 255 255 / .18)"/></svg>` }).catch(() => undefined); }
  if (u.host === 'raw.githubusercontent.com') { const f = path.join(REPO, u.pathname.split('/main/repo/')[1] || 'none'); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain' }) : r.fulfill({ status: 404 }); }
  if (u.host === 'cinemeta-catalogs.strem.io') {
    if (S.hang) { hanging.push(() => tvAnswer(r, u, cors)); return undefined; }
    return tvAnswer(r, u, cors);
  }
  if (u.host !== 'graphql.anilist.co') return r.abort('blockedbyclient').catch(() => undefined);
  let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { /* none */ } const q = b.query || ''; const v = b.variables || {}; S.log.push({ t: Date.now(), q, v });
  const say = () => r.fulfill({ status: 200, headers: { ...cors, ...(S.limit ? { 'x-ratelimit-limit': String(S.limit) } : {}) }, body: JSON.stringify({ data: answer(q, v) }) }).catch(() => undefined);
  if (S.held) return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '60' }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }] }) }).catch(() => undefined);
  if (S.hang) { hanging.push(say); return undefined; }
  if (v.tags && v.page === 2 && S.refuseTag > 0) { S.refuseTag--; return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '1' }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }] }) }).catch(() => undefined); }
  await sleep(60); return say();
}
/** (A catalogue whose pages are 40 long, one entry in each without an id the app can open; 130 titles of each kind.) */
function tvAnswer(r, u, cors) {
  const type = u.pathname.includes('/movie/') ? 'movie' : 'series'; const skip = Number(/skip=(\d+)/.exec(decodeURIComponent(u.pathname))?.[1] || 0); S.log.push({ tv: type, skip });
  const metas = Array.from({ length: Math.max(0, Math.min(40, 130 - skip)) }, (_, i) => { const n = skip + i; return i === 5 ? { id: `odd${n}`, type, name: 'Not a title' } : { id: `tt${type === 'movie' ? 7 : 8}${String(n).padStart(6, '0')}`, type, name: `${NAMES[n % 10]} ${n}`, poster: pic(n), releaseInfo: '2024', imdbRating: (6 + (n % 30) / 10).toFixed(1), genres: ['Drama'] }; });
  return r.fulfill({ headers: cors, json: { metas } }).catch(() => undefined);
}
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let br, base;
async function open(hash, o = {}) {
  const phone = !o.pc; const ctx = await br.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, deviceScaleFactor: phone && SHOTS ? 2 : 1, isMobile: phone, hasTouch: phone });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(({ lang, scale, store, noIdb }) => {
    window.__ktAlScale = scale; localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang, uiMode: 'dark' }));
    for (const [k, v] of Object.entries(store)) if (!localStorage.getItem(k)) localStorage.setItem(k, v);
    // (A store that never answers: held by another window, say.)
    if (noIdb) { const real = indexedDB.open.bind(indexedDB); indexedDB.open = (n, v) => (n === 'kt-blob-cache' ? {} : real(n, v)); }
  }, { lang: o.lang || 'en', scale: o.scale ?? 0.2, store: o.store || {}, noIdb: !!o.noIdb });
  await p.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded' }); return { p, ctx };
}
const waitFor = async (p, fn, ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(60); } return false; };
const toEnd = async (p, times = 1) => { for (let i = 0; i < times; i++) { await p.evaluate(() => { const b = document.querySelector('.anime-body'); let s = b; while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement; (s || document.scrollingElement).scrollTop = 1e7; }); await sleep(120); } };
const count = (p) => p.evaluate(() => Number(document.querySelector('.vgrid')?.dataset.count || 0));
const shot = async (p, n) => { if (SHOTS) { await sleep(500); await p.screenshot({ path: path.join(SHOTS, `${n}.png`) }); } };
const searches = () => S.log.filter((x) => x.q && /media\(search: \$q, id_in/.test(x.q));
/** (A computer's home with its trending row hidden.) */
const LAYOUT = { 'kt.home.layout': JSON.stringify({ v: 1, hidden: { anime: ['trending'] } }) };
const HIST = { 'kt.searchHistory.anime': '["night ferry","tin orchard"]', 'kt.searchHistory.tv': '["glass meridian"]' };

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${web.address().port}`; br = await chromium.launch();

  // ---- 1. the empty search: something at once, more as it is scrolled
  for (const [lang, pc] of [['en', false], ['ar', false], ['en', true]]) {
    const at = `${lang} ${pc ? 'computer' : 'phone'}`; S.log = [];
    const { p, ctx } = await open('#/anime?tab=search', { lang, pc, store: HIST });
    ok(`anime ${at}: shows there with nothing typed`, await waitFor(p, () => Number(document.querySelector('.vgrid')?.dataset.count || 0) >= 50), await count(p));
    const v = searches()[0]?.v; ok(`anime ${at}: what is trending asked for`, !!v && JSON.stringify(v.sort) === '["TRENDING_DESC"]' && !v.q && !v.genres && !v.tags, v);
    ok(`anime ${at}: the searches before and the genres above it`, await waitFor(p, () => document.querySelectorAll('.search-history .hist-chip').length === 2 && document.querySelectorAll('.genre-start .chip').length >= 8));
    const first = await p.evaluate(() => { const c = document.querySelector('.vgrid .anime-card').getBoundingClientRect(); return { top: c.top, h: innerHeight, over: document.documentElement.scrollWidth - innerWidth }; });
    ok(`anime ${at}: the first row on the first screen, nothing wider than it`, first.top < first.h * 0.6 && first.over <= 1, first);
    if (!pc) { const small = await p.evaluate(() => [...document.querySelectorAll('.genre-start .chip')].filter((c) => c.getBoundingClientRect().height < 47.5).length); ok(`anime ${at}: genre chips 48 px`, !small, small); ok(`anime ${at}: no keyboard over it`, await p.evaluate(() => document.activeElement !== document.querySelector('.search-input'))); }
    if (pc) { const g = await p.evaluate(() => { const x = document.querySelector('.genre-start'); return x.scrollWidth - x.clientWidth; }); ok(`anime ${at}: every genre in view, none past the edge where a mouse cannot swipe`, g <= 1, g); }
    await shot(p, `anime-search-empty-${lang}-${pc ? 'pc' : 'phone'}`);
    await toEnd(p); ok(`anime ${at}: more as it is scrolled`, await waitFor(p, () => Number(document.querySelector('.vgrid')?.dataset.count || 0) >= 100), await count(p));
    await toEnd(p); ok(`anime ${at}: … and more`, await waitFor(p, () => Number(document.querySelector('.vgrid')?.dataset.count || 0) >= 150), await count(p));
    if (!pc) {
      // (A show opened and Back: the list goes on where it was.)
      const n = await count(p); await p.evaluate(() => { location.hash = '#/anime/1000'; }); await sleep(500); await p.evaluate(() => history.back()); await sleep(400); await toEnd(p);
      let more = false; for (let i = 0; i < 40 && !more; i++) { await sleep(100); more = (await count(p)) > n; } ok(`anime ${at}: still goes on after a show was opened from it`, more, [n, await count(p)]);
      await p.fill('.search-input', 'ferry'); await waitFor(p, () => !document.querySelector('.genre-start')); await sleep(700); await p.fill('.search-input', '');
      ok(`anime ${at}: the words taken out, the shows back`, await waitFor(p, () => !!document.querySelector('.genre-start') && Number(document.querySelector('.vgrid')?.dataset.count || 0) >= 50));
    }
    ok(`anime ${at}: no page errors`, !p.errors.length, p.errors); await ctx.close();

    S.log = []; const b = await open('#/tv?tab=search', { lang, pc, store: HIST }); const q = b.p;
    ok(`tv ${at}: titles there with nothing typed`, await waitFor(q, () => Number(document.querySelector('.vgrid')?.dataset.count || 0) >= 70), await count(q));
    ok(`tv ${at}: series and films side by side`, await q.evaluate(() => { const f = [...document.querySelectorAll('.vgrid .anime-facts')].slice(0, 6).map((x) => x.textContent.split(' · ')[0]); return new Set(f).size === 2; }));
    ok(`tv ${at}: the search before and the genres kept`, await waitFor(q, () => document.querySelectorAll('.hist-chip').length === 1 && document.querySelectorAll('.tse-chip').length > 15));
    const tf = await q.evaluate(() => ({ top: document.querySelector('.vgrid .anime-card').getBoundingClientRect().top, h: innerHeight, over: document.documentElement.scrollWidth - innerWidth })); ok(`tv ${at}: the first row on the first screen, nothing wider than it`, tf.top < tf.h * 0.8 && tf.over <= 1, tf);
    // (The page cuts what is wider than itself, so the page's own width says nothing: the parts are measured.)
    { const wide = await q.evaluate(() => { const g = document.querySelector('.tse-chips'); return { out: [...document.querySelectorAll('.tse-genres, .tse-chips, .dc-surprise')].filter((x) => { const r = x.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }).length, last: g.scrollWidth - g.clientWidth }; }); ok(`tv ${at}: the genres and «Surprise me» inside the screen, the genres swiped in their own line`, !wide.out && (pc ? wide.last <= 1 : wide.last > 100), wide); }
    await shot(q, `tv-search-empty-${lang}-${pc ? 'pc' : 'phone'}`);
    for (let i = 0; i < 60 && (await count(q)) < 252; i++) await toEnd(q);
    ok(`tv ${at}: scrolled to the end of both lists, the odd entries left out, none twice`, (await count(q)) === 252 && await (async () => { await toEnd(q, 3); return waitFor(q, () => document.querySelector('.anime-more').hidden); })(), await count(q));
    ok(`tv ${at}: no page errors`, !q.errors.length, q.errors); await b.ctx.close();
  }

  // ---- 2. a tag to its real end
  { S.log = []; S.refuseTag = 1; const left = { 'kt.anime.search': JSON.stringify({ q: 'old words', genres: ['Comedy'], studios: [{ id: 7, name: 'Left Studio' }], from: 1990, to: 1999, sort: 'START_DATE', formats: ['OVA'] }) };
    const { p, ctx } = await open('#/anime?tab=search&tag=Harbour', { store: left });
    ok('tag: the first page', await waitFor(p, () => Number(document.querySelector('.vgrid')?.dataset.count || 0) >= 50));
    const v = searches()[0].v; ok('tag: by the tag alone, a leftover studio, decade, genre and order dropped', JSON.stringify(v.tags) === '["Harbour"]' && !v.ids && !v.from && !v.genres && !v.formats && !v.q && JSON.stringify(v.sort) === '["POPULARITY_DESC"]', v);
    ok('tag: the lowest rank sent as 0', v.minTagRank === 0, v.minTagRank);
    for (let i = 0; i < 90 && (await count(p)) < 118; i++) await toEnd(p);
    ok('tag: all 118 by scrolling — a page refused, a short page, a show given twice on the way', (await count(p)) === 118 && S.refuseTag === 0, [await count(p), searches().map((x) => x.v.page)]);
    ok('tag: the end is the end', await waitFor(p, () => document.querySelector('.anime-more').hidden));
    await shot(p, 'anime-tag-phone'); ok('tag: no page errors', !p.errors.length, p.errors); await ctx.close(); }
  { S.log = []; const { p, ctx } = await open('#/anime?tab=search&genre=Suspense'); await waitFor(p, () => !!document.querySelector('.vgrid .anime-card'));
    ok('genre: one only the mirror names so is sent as AniList names it', JSON.stringify(searches()[0]?.v.genres) === '["Thriller"]', searches()[0]?.v); await ctx.close(); }
  { S.log = []; const { p, ctx } = await open('#/tv?tab=browse', { store: { 'kt.tv.discover': JSON.stringify({ type: 'movie', cat: 'top', genre: 'Drama' }) } });
    for (let i = 0; i < 60 && (await count(p)) < 126; i++) await toEnd(p);
    ok('tv browse: a genre to its end by scrolling, the next page counted from all the page held', (await count(p)) === 126 && JSON.stringify([...new Set(S.log.filter((x) => x.tv === 'movie').map((x) => x.skip))].filter((x) => x % 40 === 0)) === '[0,40,80,120]', [await count(p), S.log.filter((x) => x.tv).map((x) => x.skip)]);
    await ctx.close(); }

  // ---- 3. nothing stays on placeholders
  const skel = () => !![...document.querySelectorAll('.kc-grid-skel, .kc-skel, .dc-hero.skeleton')].find((x) => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
  for (const [name, hash] of [['search', '#/anime?tab=search'], ['a tag', '#/anime?tab=search&tag=Harbour'], ['season', '#/anime?tab=season'], ['schedule', '#/anime?tab=schedule'], ['discover', '#/anime?tab=discover'], ['studio', '#/anime/studio/3']]) {
    S.hang = true; hanging.length = 0; const { p, ctx } = await open(hash, { scale: 0.1 });
    ok(`never answered, ${name}: «Try again» in place of the placeholders`, await waitFor(p, () => !!document.querySelector('.net-fail .net-btn, .kc-fail .kc-retry'), 12000) && await waitFor(p, () => !document.querySelector('.kc-grid-skel'), 3000));
    if (name === 'discover') { await shot(p, 'anime-discover-slow-phone'); }
    S.hang = false; hanging.length = 0;
    await p.click('.net-fail .net-btn, .kc-fail .kc-retry').catch(() => undefined);
    ok(`never answered, ${name}: … and pressed, it is asked again`, await waitFor(p, () => !document.querySelector('.net-fail') && !document.querySelector('.kc-grid-skel'), 9000));
    ok(`never answered, ${name}: no page errors`, !p.errors.length, p.errors); await ctx.close();
  }
  { S.hang = true; hanging.length = 0; const { p, ctx } = await open('#/anime?tab=discover', { pc: true, scale: 0.1, store: LAYOUT });
    ok('never answered, Discover with its first row hidden by the layout: the reason in the first row shown', await waitFor(p, () => { const b = document.querySelector('.net-fail .net-btn'); return !!b && b.getClientRects().length > 0; }, 12000)); S.hang = false; hanging.length = 0; await ctx.close(); }
  { S.held = true; const { p, ctx } = await open('#/anime?tab=search&tag=Harbour', { scale: 0.05 });
    ok('asked to wait a minute: said, with «Try again», not a minute of placeholders', await waitFor(p, () => !!document.querySelector('.net-fail .net-btn') && !document.querySelector('.kc-grid-skel'), 8000)); await shot(p, 'anime-tag-busy-phone'); S.held = false; await ctx.close(); }
  { const { p, ctx } = await open('#/anime?tab=season', { noIdb: true, scale: 1 });
    ok('a browser store that never opens: the season is asked for all the same', await waitFor(p, () => !document.querySelector('.kc-grid-skel') && !!document.querySelector('.anime-body .empty, .vgrid'), 12000)); await ctx.close(); }
  { S.limit = 30; S.log = []; const { p, ctx } = await open('#/anime?tab=discover', { scale: 1 }); await waitFor(p, () => document.querySelectorAll('.dc-rail[data-state="ready"] .dc-poster').length > 20);
    await p.evaluate(async () => { for (const r of document.querySelectorAll('.dc-rail')) { r.scrollIntoView(); await new Promise((f) => setTimeout(f, 200)); } }); await sleep(2500);
    const cost = (q) => { const m = [...q.matchAll(/(\w+): Page/g)].length; return m || 1; }; const n = S.log.filter((x) => x.q).reduce((a, x) => a + cost(x.q), 0);
    ok('Discover scrolled through: under AniList’s thirty a minute as AniList counts them', n > 5 && n <= 30, [n, S.log.filter((x) => x.q).map((x) => [cost(x.q), x.q.slice(0, 50)])]);
    ok('Discover: the studios and the genre pictures there', await waitFor(p, () => document.querySelectorAll('.dc-tile.square').length >= 10 && document.querySelectorAll('.dc-tile-img').length >= 10, 6000)); S.limit = 0; await ctx.close(); }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
