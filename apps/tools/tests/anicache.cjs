// node tests/anicache.cjs [en|ar] : the Anime catalogue against made-up stand-ins of AniList (GraphQL) and of the mirror
// (Jikan's REST): no real site is reached — every request of the page is answered here or refused.
//   · the queue and the batcher on their own (src/anime/rateQueue.ts, batcher.ts): de-duplication, the pace, a 429's
//     pause in the background, `quick`, the retry put back in the queue, many lookups made into few requests;
//   · how many requests one open of the Anime tab makes (a ceiling), and the same for the season chart and the schedule;
//   · the kept page painted at once on the next open (< 300 ms to the full first paint, in the app and after a reload);
//   · AniList 429 + Retry-After / 500 / unreachable: the page still shows (the mirror's answer, a quiet line, never a
//     «wait» card nor a countdown nor a Cancel), and AniList's answer replaces it by itself once AniList is free;
//   · «AniList only» never asks the mirror; «Mirror only» never asks AniList for the catalogue;
//   · signing in while AniList answers 429: never «Too Many Requests», signed in by itself;
//   · Arabic labels; shots (phone 412 + computer 1440, English and Arabic, dark) into AN1_SHOTS (KT_SHOTS_DIR); with neither set, a temp dir.
// Env: AN1_DIST=<another build> with AN1_MEASURE=1 only counts and times (no assertions): for the build before the change.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const url = require('node:url');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.AN1_DIST || path.join(ROOT, 'dist'); const MEASURE = !!process.env.AN1_MEASURE;
const SHOTS = process.env.AN1_SHOTS || process.env.KT_SHOTS_DIR || path.join(require('os').tmpdir(), 'kt-anicache-shots');
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
let fails = 0, passes = 0;
const ok = (name, c, x) => { if (MEASURE) return; if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOW = Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------- the stand-ins
const S = { al: 'ok', ra: 3, limit30: false, hits: [], refused: 0, alLat: 500, miLat: 250, alLog: [], miLog: [], viewer429: 0 };
const mk = (i) => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `Show ${i}`, english: `Show ${i}`, native: `作品${i}`, userPreferred: `Show ${i}` }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#2255aa' }, bannerImage: i <= 3 ? '' : null, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, endDate: null, genres: ['Action'], averageScore: i === 1 ? null : 70 + (i % 20), popularity: 10000 - i, isAdult: false, siteUrl: `https://anilist.co/anime/${1000 + i}`, nextAiringEpisode: { airingAt: NOW + 3600 * i, episode: 5 }, mediaListEntry: null, description: 'A made-up show.', studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, trailer: null, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } });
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
const jk = (i) => ({ mal_id: 5000 + i, url: `https://myanimelist.net/anime/${5000 + i}`, images: { jpg: { large_image_url: '' } }, title: `Mirror Show ${i}`, title_english: `Mirror Show ${i}`, title_japanese: `作品${i}`, title_synonyms: [], type: 'TV', episodes: 12, status: 'Currently Airing', aired: { from: new Date((NOW - 21 * 86400) * 1000).toISOString(), to: null }, duration: '24 min per ep', score: i === 1 ? 8.2 : 7, members: 9000 - i, season: 'fall', year: 2026, broadcast: { day: ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][i % 7], time: '23:30', timezone: 'Asia/Tokyo' }, synopsis: 'Made up.', genres: [{ name: 'Action' }], studios: [{ mal_id: 1, name: 'Test Studio' }], rating: 'PG-13' });
const jmany = (n, from = 1) => Array.from({ length: n }, (_, k) => jk(from + k));
function miAnswer(p) {
  const full = /^\/v4\/anime\/(\d+)\/full/.exec(p); if (full) return { data: jk(Number(full[1]) - 5000) };
  if (p.startsWith('/v4/schedules')) return { data: jmany(20), pagination: { has_next_page: false } };
  return { data: jmany(20), pagination: { has_next_page: false } };
}
async function route(r) {
  const u = new URL(r.request().url());
  if (u.host === 'graphql.anilist.co') {
    let q = {}; try { q = JSON.parse(r.request().postData() || '{}'); } catch { /* none */ }
    const k = kindOf(q.query || ''); S.alLog.push({ k, at: Date.now(), ids: q.variables && q.variables.ids });
    await sleep(S.alLat);
    // (AniList as the owner met it: degraded, a limit of 30 a minute, said in its X-RateLimit-Limit.)
    const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after, x-ratelimit-limit', 'content-type': 'application/json', 'x-ratelimit-limit': '30' };
    if (S.al === 'down') return r.abort('connectionrefused').catch(() => undefined);
    // (Degraded AniList for real: more than 30 in the last minute and it refuses, with Retry-After.)
    if (S.limit30) { const n = Date.now(); S.hits = S.hits.filter((x) => n - x < 60000); if (S.hits.length >= 30) { S.refused++; return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': String(Math.ceil((60000 - (n - S.hits[0])) / 1000)) }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }], data: null }) }).catch(() => undefined); } S.hits.push(n); }
    if (S.al === '429' || (k === 'viewer' && S.viewer429 > 0 && S.viewer429--)) return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': String(S.ra) }, body: JSON.stringify({ errors: [{ message: 'Too Many Requests.', status: 429 }], data: null }) }).catch(() => undefined);
    if (S.al === '500') return r.fulfill({ status: 500, headers: cors, body: JSON.stringify({ errors: [{ message: 'Internal Server Error', status: 500 }] }) }).catch(() => undefined);
    return r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ data: alAnswer(q.query || '', q.variables || {}) }) }).catch(() => undefined);
  }
  if (u.host === 'api.jikan.moe') {
    S.miLog.push({ p: u.pathname + u.search, at: Date.now() }); await sleep(S.miLat);
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify(miAnswer(u.pathname)) }).catch(() => undefined);
  }
  return r.abort('blockedbyclient').catch(() => undefined);
}
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

// ---------------------------------------------------------------- the page
let br;
async function page(o = {}) {
  S.al = 'ok'; S.alLog = []; S.miLog = []; S.limit30 = !!o.limit30; S.hits = []; S.refused = 0; S.viewer429 = 0; S.alLat = o.alLat ?? 500; S.miLat = o.miLat ?? 250;
  const ctx = await br.newContext(o.pc ? { viewport: { width: o.w || 1440, height: 900 } } : { viewport: { width: o.w || 412, height: 915 }, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route);
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message)); p.toasts = [];
  await p.exposeFunction('__an1Toast', (s) => p.toasts.push(s));
  await p.addInitScript(([lang, linked, source]) => {
    if (!localStorage.getItem('kt.settings')) {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list', uiMode: 'dark', ...(source ? { animeSource: source } : {}) }));
      if (linked) { localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); }
      localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    }
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && /toast/.test(n.className || '')) window.__an1Toast(n.textContent || ''); }).observe(document, { childList: true, subtree: true });
  }, [o.lang ?? 'en', o.linked !== false, o.source]);
  p.base = `http://127.0.0.1:${web.address().port}/`;
  return { ctx, p };
}
const quiet = async (ms = 2000, max = 30000) => { const t0 = Date.now(); for (;;) { const last = Math.max(0, ...S.alLog.map((x) => x.at), ...S.miLog.map((x) => x.at)); if (Date.now() - last > ms + S.alLat || Date.now() - t0 > max) return; await sleep(200); } };
const state = (p) => p.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const note = [...document.querySelectorAll('.net-note')].filter(vis).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' | ');
  const titles = [...document.querySelectorAll('.dc-poster-title, .anime-card .anime-title, .sched-row .anime-title, .anime-head h1, .anime-head h2')].filter(vis).map((e) => e.textContent.trim());
  return { note, titles, cancel: [...document.querySelectorAll('.net-note .net-btn')].filter(vis).length, spinner: [...document.querySelectorAll('.view .spinner, .view .kc-grid-skel, .view .kc-rows')].filter(vis).length, ph: [...document.querySelectorAll('.dc-rail:not([hidden]) .dc-ph')].filter(vis).length, text: document.body.innerText };
});
const until = async (p, pred, ms = 10000) => { const t0 = Date.now(); for (;;) { const s = await state(p); if (pred(s)) return s; if (Date.now() - t0 > ms) return Object.assign(s, { timedOut: true }); await sleep(100); } };
const WAIT_CARD = /asked us to wait|طلب الفهرس منّا الانتظار|Too Many Requests/;
const shot = async (p, name) => { try { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `AN1-${name}.png`) }); } catch {} };
// The full first paint of Discover: every row filled (no placeholder left), the posters there, the continue row drawn.
// (Painted in full = no placeholder left on the screen; a row further down that waits to come near is not asked for yet.)
const FULL = `(() => { const vis = (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight; }; return document.querySelectorAll('.dc-poster').length >= 40 && ![...document.querySelectorAll('.dc-rail:not([hidden]) .dc-ph')].some(vis) && !!document.querySelector('.dc-cont .dc-poster-title, .dc-cont .dc-cont-text, .dc-rail .dc-cont'); })()`;
const timeTo = (p, hash) => p.evaluate(async ([h, full]) => { const t0 = performance.now(); location.hash = h; await new Promise((r) => { const f = () => { if (eval(full)) r(); else if (performance.now() - t0 > 15000) r(); else requestAnimationFrame(f); }; f(); }); return Math.round(performance.now() - t0); }, [hash, FULL]);

// ---------------------------------------------------------------- 1. the queue and the batcher on their own
async function unit() {
  const Q = await import(url.pathToFileURL(path.join(ROOT, 'src/anime/rateQueue.ts')).href); const B = await import(url.pathToFileURL(path.join(ROOT, 'src/anime/batcher.ts')).href);
  { const q = Q.makeQueue({ name: 'T', perMin: 6000, burst: 10, concurrency: 2 }); let n = 0; const f = () => sleep(50).then(() => ++n); const r = await Promise.all([q.run('a', f), q.run('a', f), q.run('a', f), q.run('b', f)]); ok(`queue: the same request three times at once is sent once (${n} sent for 4 asks)`, n === 2 && r[0] === r[1] && r[1] === r[2], [n, r]); }
  { const q = Q.makeQueue({ name: 'T', perMin: 600, burst: 3, concurrency: 5 }); const at = []; const t0 = Date.now(); await Promise.all(Array.from({ length: 6 }, (_, i) => q.run(null, async () => { at.push(Date.now() - t0); }))); ok(`queue: the bucket lets 3 go at once, then one each 100 ms (${at.join(',')})`, at.slice(0, 3).every((x) => x < 40) && at[5] >= 250, at); }
  { const q = Q.makeQueue({ name: 'T', perMin: 6000, burst: 1, concurrency: 1 }), real = Date.now; try { Date.now = () => real() + 31 * 864e5; await q.run(null, async () => 1); q.pause(40); Date.now = real; const t0 = real(); await Promise.race([Promise.all([1, 2, 3].map(() => q.run(null, async () => 1))), sleep(3000)]); const took = real() - t0; ok(`queue: a clock that is set back by a month holds nothing up (${took} ms)`, took < 1500 && q.paused() < 100, [took, q.paused()]); } finally { Date.now = real; } }
  { const q = Q.makeQueue({ name: 'T', perMin: 6000, burst: 5, concurrency: 1 }); let k = 0; const t0 = Date.now();
    const v = await q.run('x', async () => { if (k++ === 0) { q.pause(400); throw Q.requeue(new Error('429')); } return 'done'; });
    ok(`queue: a 429 pauses the queue and the request goes on by itself after it (${Date.now() - t0} ms, ${q.started} started)`, v === 'done' && Date.now() - t0 >= 380 && q.started === 2, [v, q.started]);
    q.pause(300); let e1 = null; try { await q.run('y', async () => 1, { quick: true }); } catch (e) { e1 = e; } ok('queue: while paused, a `quick` request is told at once (limited), not made to wait', Q.isLimited(e1), String(e1));
    const t1 = Date.now(); const w = await q.run('z', async () => 2); ok(`queue: while paused, a normal request waits quietly and then runs (${Date.now() - t1} ms)`, w === 2 && Date.now() - t1 >= 250, Date.now() - t1);
    const ac = new AbortController(); q.pause(300); const pr = q.run('c', async () => 3, { signal: ac.signal }); ac.abort(); let e2; try { await pr; } catch (e) { e2 = e; } await sleep(350); ok('queue: a waiting request whose screen left is dropped, not sent', e2 && e2.kind === 'cancelled' && q.started === 3, [e2 && e2.kind, q.started]); }
  { const q = Q.makeQueue({ name: 'T', perMin: 6000, burst: 40, concurrency: 5 }); q.limit(30); await q.run(null, async () => 1, { cost: 30 }); let sent = false; void q.run('next', async () => { sent = true; }); await sleep(30);
    ok('queue: the service’s minute used up, the next request held and the queue saying so', !sent && q.heldFor() > 50000 && q.paused() === 0, [sent, q.heldFor()]);
    q.limit(30, 0); q.pause(200); await sleep(300); ok('queue: refused, it goes on when the service said it would be free, not a minute after that', sent && q.heldFor() === 0, [sent, q.heldFor()]); }
  { const q = Q.makeQueue({ name: 'T', perMin: 60000, burst: 60, concurrency: 1 }); q.limit(30); await q.run(null, async () => 1, { cost: 26 }); await q.run(null, async () => q.limit(30, 29)); let sent = false; void q.run(null, async () => { sent = true; }, { cost: 20 }); await sleep(30);
    ok('queue: the service’s minute begun anew, its own count followed: nothing held for what no longer counts', sent, [sent, q.heldFor()]); }
  { const runs = []; const b = B.makeBatcher(async (keys) => { runs.push(keys); return new Map(keys.map((k) => [k, k * 10])); }, { wait: 20, max: 5, missing: () => new Error('none'), cancelled: () => new Error('c') });
    const r = await Promise.all([1, 2, 3, 3, 4, 5, 6, 7].map((k) => b(k))); ok(`batcher: 8 lookups (7 shows, one twice) made into ${runs.length} requests (${runs.map((x) => x.length).join('+')})`, runs.length === 2 && runs[0].length === 5 && runs[1].length === 2 && r[2] === 30 && r[3] === 30, runs); }
}

// ---------------------------------------------------------------- 2. how many requests one open makes; the next open's paint
async function counts(lang) {
  const out = {};
  const { ctx, p } = await page({ lang, limit30: true });
  try {
    await p.goto(p.base + '#/anime?tab=discover'); await until(p, (s) => s.titles.length >= 20, 15000); await quiet();
    out.discover = { al: S.alLog.length, kinds: S.alLog.map((x) => x.k).join(','), mirror: S.miLog.length };
    const t1 = await timeTo(p, '#/settings'); void t1; await sleep(300);
    S.alLog = []; S.miLog = []; out.secondInApp = await timeTo(p, '#/anime?tab=discover'); await quiet();
    out.secondAl = S.alLog.length;
    await p.reload(); await sleep(50); const t0 = Date.now(); await p.waitForFunction(FULL, null, { timeout: 15000 }).catch(() => undefined); out.afterReload = Date.now() - t0; await quiet();
    for (const tab of ['season', 'schedule']) { S.alLog = []; S.miLog = []; await p.evaluate((h) => { location.hash = h; }, `#/anime?tab=${tab}`); await until(p, (s) => s.titles.length >= 10, 15000); await quiet(); out[tab] = { al: S.alLog.length, kinds: S.alLog.map((x) => x.k).join(','), mirror: S.miLog.length }; }
    // (The storm: words typed into the search one letter at a time, show pages opened (three of them twice), the tabs
    // switched — against an AniList that refuses past 30 a minute; every AniList request of the next 20 s counted.)
    S.alLog = []; S.miLog = []; S.refused = 0; const s0 = Date.now(); await p.evaluate(() => { location.hash = '#/anime?tab=search'; }); await p.waitForSelector('.search-input', { timeout: 8000 });
    for (const ch of 'Frieren!') { await p.type('.search-input', ch); await sleep(350); }
    for (const id of [1001, 1002, 1003, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009]) { await p.evaluate((h) => { location.hash = h; }, `#/anime/${id}`); await sleep(500); }
    for (const tab of ['season', 'schedule', 'list', 'discover', 'season', 'schedule']) { await p.evaluate((h) => { location.hash = h; }, `#/anime?tab=${tab}`); await sleep(400); }
    while (Date.now() - s0 < 20000) await sleep(200);
    out.storm = { refused: S.refused, al: S.alLog.length, kinds: [...S.alLog.reduce((m, x) => m.set(x.k, (m.get(x.k) || 0) + 1), new Map())].map(([k, n]) => `${k}×${n}`).join(' '), perMin: Math.round(S.alLog.length * 60000 / 20000) };
    await quiet();
    if (!MEASURE && lang === 'en') { await p.evaluate(() => { location.hash = '#/anime?tab=discover'; }); await sleep(600); await shot(p, 'discover-cache-phone-en'); }
    ok(`${lang}: no page error`, p.errors.length === 0, p.errors);
  } finally { await ctx.close(); }
  console.log(`count ${lang}: Anime tab (Discover) first open: ${out.discover.al} AniList requests [${out.discover.kinds}], ${out.discover.mirror} mirror; second open in the app: ${out.secondAl} AniList, full paint ${out.secondInApp} ms; after a reload: full paint ${out.afterReload} ms; season: ${out.season.al} [${out.season.kinds}] + ${out.season.mirror} mirror; schedule: ${out.schedule.al} [${out.schedule.kinds}] + ${out.schedule.mirror} mirror; busy use (8 letters typed, 12 show pages, 6 tab switches) against AniList degraded to 30 a minute — ${out.storm.al} AniList requests in 20 s (${out.storm.kinds}; a pace of ${out.storm.perMin}/min), ${out.storm.refused} refused with 429`);
  ok(`${lang}: busy use never runs into AniList's degraded limit (${out.storm.refused} answers of 429; ${out.storm.al} requests in 20 s)`, out.storm.refused === 0, out.storm);
  ok(`${lang}: one open of the Anime tab makes at most 4 AniList requests (${out.discover.al})`, out.discover.al <= 4, out.discover);
  ok(`${lang}: the second open paints in full from what is kept in < 300 ms (${out.secondInApp} ms)`, out.secondInApp < 300, out.secondInApp);
  ok(`${lang}: the schedule is one batched AniList request (${out.schedule.al}: ${out.schedule.kinds})`, out.schedule.al === 1, out.schedule);
  ok(`${lang}: AniList answering in time, the first open asks the mirror nothing (${out.discover.mirror} mirror requests)`, out.discover.mirror === 0, out.discover);
  ok(`${lang}: the season chart opens with at most 2 AniList requests (${out.season.al}), the schedule with at most 2 (${out.schedule.al})`, out.season.al <= 2 && out.schedule.al <= 2, out);
  return out;
}

// ---------------------------------------------------------------- 3. AniList limited / failing: the page still shows
async function limited(lang, pc) {
  const tag = `${pc ? 'pc' : 'phone'}-${lang}`;
  for (const [mode, tab] of [['429', 'season'], ['429', 'discover'], ['500', 'schedule'], ['down', 'season']]) {
    if (pc && mode !== '429') continue;
    const name = `${lang}${pc ? ' pc' : ''}: AniList ${mode} on ${tab}`;
    const { ctx, p } = await page({ lang, pc, alLat: 150, miLat: 150 });
    try {
      S.al = mode; S.ra = 3; const t0 = Date.now();
      await p.goto(p.base + `#/anime?tab=${tab}`);
      const s = await until(p, (x) => x.titles.some((y) => /Mirror Show/.test(y)), 6000);
      ok(`${name}: the mirror's shows are on screen in ${Date.now() - t0} ms`, !s.timedOut, s.titles.slice(0, 3));
      ok(`${name}: no wait card, no countdown, no Cancel; a quiet line (${s.note})`, !WAIT_CARD.test(s.text) && !/\d+\s*(s|ث)\b/.test(s.note) && s.cancel === 0 && !!s.note, [s.note, s.cancel]);
      if (mode === '429' && tab === 'season') await shot(p, `season-limited-${tag}`);
      if (mode === '429' && tab === 'discover') await shot(p, `discover-limited-${tag}`);
      if (mode === '429') {
        S.al = 'ok'; const s2 = await until(p, (x) => x.titles.some((y) => /^Show \d/.test(y)) && !x.titles.some((y) => /Mirror Show/.test(y)), 9000);
        ok(`${name}: once AniList is free again its list replaces the mirror's by itself (${Date.now() - t0} ms in all)`, !s2.timedOut, s2.titles.slice(0, 3));
        const busyAsks = S.alLog.filter((x) => x.at < t0 + 2500).length;
        ok(`${name}: AniList was not asked over and over while it was limited (${busyAsks} asks in the first 2.5 s)`, busyAsks <= 4, busyAsks);
        if (tab === 'discover') { const sc = await p.evaluate(() => { const t = [...document.querySelectorAll('.dc-poster-title')].find((e) => e.textContent.trim() === 'Show 1'); return t ? t.closest('.dc-poster').textContent : ''; }); ok(`${name}: a gap of AniList's (no score for Show 1) filled from the mirror (${sc.trim().slice(0, 60)})`, /8[.,٫]2|٨٫٢/.test(sc), sc); }
      } else { S.al = 'ok'; }
      ok(`${name}: no page error`, p.errors.length === 0, p.errors);
    } finally { await ctx.close(); }
  }
}

// ---------------------------------------------------------------- 4. the choice in Settings respected
async function choices(lang) {
  { const { ctx, p } = await page({ lang, source: 'anilist', alLat: 150 }); try {
    S.al = '429'; S.ra = 2; const t0 = Date.now(); await p.goto(p.base + '#/anime?tab=season');
    await sleep(1200); const s = await state(p); ok(`${lang}: AniList only, AniList limited, nothing kept: only the spinner — no message, no countdown, no Cancel (note «${s.note}»)`, s.spinner > 0 && !s.note && !WAIT_CARD.test(s.text) && s.cancel === 0, [s.note, s.cancel, s.spinner]);
    await sleep(800); S.al = 'ok'; const s2 = await until(p, (x) => x.titles.length >= 10, 10000);
    ok(`${lang}: AniList only: the list comes by itself after the pause (${Date.now() - t0} ms)`, !s2.timedOut, s2.titles.length);
    ok(`${lang}: AniList only: the mirror never asked (${S.miLog.length})`, S.miLog.length === 0, S.miLog.map((x) => x.p));
  } finally { await ctx.close(); } }
  { const { ctx, p } = await page({ lang, source: 'mirror' }); try {
    await p.goto(p.base + '#/anime?tab=season'); const s = await until(p, (x) => x.titles.length >= 10, 8000); await quiet(1000);
    const cat = S.alLog.filter((x) => x.k !== 'list' && x.k !== 'viewer');
    ok(`${lang}: Mirror only: the season from the mirror (${s.titles[0]}), AniList not asked for the catalogue (${cat.length})`, /Mirror Show/.test(s.titles[0] || '') && cat.length === 0, cat.map((x) => x.k));
  } finally { await ctx.close(); } }
}

// ---------------------------------------------------------------- 5. signing in while AniList answers 429
async function signIn(lang) {
  const { ctx, p } = await page({ lang, linked: false, alLat: 100 });
  try {
    S.viewer429 = 1; S.ra = 2;
    await p.goto(p.base + '#/settings/anime'); await p.waitForSelector('.anime-source', { timeout: 10000 });
    const clicked = await p.evaluate(() => { const b = [...document.querySelectorAll('button.btn.primary')].find((x) => /AniList/.test(x.textContent)); if (b) b.click(); return b ? b.textContent : null; }); void clicked;
    await p.waitForSelector('.al-token', { state: 'attached', timeout: 8000 });
    await p.evaluate(() => { const ta = document.querySelector('.al-token'); ta.closest('.al-paste').hidden = false; ta.value = 'MADE-UP-TOKEN'; document.querySelector('.al-paste .btn.primary').click(); });
    const t0 = Date.now(); let linked = false; while (Date.now() - t0 < 9000) { linked = await p.evaluate(() => !!localStorage.getItem('kt.anilist.user')); if (linked) break; await sleep(200); }
    await sleep(500); const st = await state(p);
    ok(`${lang}: sign-in while AniList answers 429: signed in by itself (${Date.now() - t0} ms)`, linked, S.alLog.map((x) => x.k));
    ok(`${lang}: sign-in: never «Too Many Requests» (toasts: ${p.toasts.join(' / ') || 'none'})`, !p.toasts.some((x) => WAIT_CARD.test(x)) && !WAIT_CARD.test(st.text), p.toasts);
    ok(`${lang}: sign-in: the token kept through the busy answer`, await p.evaluate(() => localStorage.getItem('kt.anilist.token') === 'MADE-UP-TOKEN'));
  } finally { await ctx.close(); }
}

// ---------------------------------------------------------------- 6. Settings → Anime: the source choice, its words
async function settings(lang, pc) {
  const { ctx, p } = await page({ lang, pc });
  try {
    await p.goto(p.base + '#/settings/anime'); await p.waitForSelector('.anime-source', { timeout: 10000 });
    await p.evaluate(() => document.querySelector('.anime-source').scrollIntoView({ block: 'center' })); await sleep(300);
    const txt = await p.evaluate(() => document.querySelector('.anime-source').innerText);
    const want = lang === 'ar' ? [/مصدر الفهرس/, /تلقائي/, /AniList/, /للقراءة فقط/] : [/Catalogue source/, /Automatic/, /read-only/];
    ok(`${lang}${pc ? ' pc' : ''}: Settings → Anime shows the source choice and its hint (${txt.replace(/\s+/g, ' ').slice(0, 90)})`, want.every((r) => r.test(txt)), txt);
    await shot(p, `settings-source-${pc ? 'pc' : 'phone'}-${lang}`);
    await p.evaluate(() => document.querySelector('.anime-source .pick-btn').click()); await sleep(400); // (a phone's long hint has a «More» of its own before it)
    const opts = await p.evaluate(() => document.body.innerText);
    ok(`${lang}${pc ? ' pc' : ''}: the three choices offered`, lang === 'ar' ? /AniList فقط/.test(opts) && /الخادم البديل فقط/.test(opts) : /AniList only/.test(opts) && /Mirror only/.test(opts), opts.slice(-300));
    await shot(p, `settings-source-open-${pc ? 'pc' : 'phone'}-${lang}`);
    ok(`${lang}${pc ? ' pc' : ''}: settings: no page error`, p.errors.length === 0, p.errors);
  } finally { await ctx.close(); }
}

// ---------------------------------------------------------------- 7. never made to wait (AN2)
//   · a 429 with rows on screen: no message (only the quiet mark), no mirror, refreshed by itself after the pause;
//   · a 429 with nothing kept: the mirror's rows; AniList slow: the mirror only after the short budget;
//   · a filtered search under a pause: its kept answer at once, no message; nothing kept: the spinner only, then the answer;
//   · the user's own save goes past a pause (the queue on its own); Retry-After read whatever the case of its name.
const QUIET = /refreshing|Mirror|خادم بديل|الخادم البديل|التحديث/;
async function never(lang) {
  const AR = lang === 'ar';
  // (a) Discover kept, then AniList limited
  for (const [tag, o] of [['phone360', { w: 360 }], ['phone412', { w: 412 }], ['pc1280', { pc: true, w: 1280 }]]) {
    const { ctx, p } = await page({ lang, ...o, alLat: 150, miLat: 150 });
    try {
      await p.goto(p.base + '#/anime?tab=discover'); await until(p, (x) => x.titles.length >= 20, 10000); await quiet(1000);
      S.al = '429'; S.ra = 4; S.miLog = []; S.alLog = [];
      await p.reload(); const t0 = Date.now(); const s0 = await until(p, (x) => x.titles.some((y) => /^Show \d/.test(y)), 3000);
      ok(`${lang} ${tag}: 429 with a kept Discover: the kept rows painted at once (${Date.now() - t0} ms)`, !s0.timedOut, s0.titles.slice(0, 2));
      let worst = ''; const tEnd = Date.now() + 2500; while (Date.now() < tEnd) { const x = await state(p); if (x.note && !QUIET.test(x.note)) worst = x.note; if (x.cancel) worst = worst || 'a button'; if (WAIT_CARD.test(x.text)) worst = 'wait card'; await sleep(150); }
      ok(`${lang} ${tag}: 429 with rows on screen shows no message (only the quiet mark) — ${worst || 'none'}`, !worst, worst);
      ok(`${lang} ${tag}: 429 with a kept copy: the mirror not asked (${S.miLog.length})`, S.miLog.length === 0, S.miLog.map((x) => x.p));
      await shot2(p, `discover-limited-kept-${tag}-${lang}`);
      S.al = 'ok'; const s2 = await until(p, (x) => !x.note && x.titles.length >= 20, 12000);
      ok(`${lang} ${tag}: once the pause is over, refreshed by itself, the mark gone (${Date.now() - t0} ms)`, !s2.timedOut, s2.note);
      ok(`${lang} ${tag}: no page error`, p.errors.length === 0, p.errors);
    } finally { await ctx.close(); }
    // (b) nothing kept, AniList limited: the mirror's rows
    { const { ctx, p } = await page({ lang, ...o, alLat: 150, miLat: 150 }); try {
      S.al = '429'; S.ra = 4; const t0 = Date.now(); await p.goto(p.base + '#/anime?tab=discover');
      const s = await until(p, (x) => x.titles.some((y) => /Mirror Show/.test(y)), 6000);
      ok(`${lang} ${tag}: 429 with nothing kept falls to the mirror (${Date.now() - t0} ms)`, !s.timedOut && !WAIT_CARD.test(s.text) && s.cancel === 0, [s.note, s.titles.slice(0, 2)]);
      await sleep(400); await shot2(p, `discover-limited-empty-${tag}-${lang}`); S.al = 'ok';
    } finally { await ctx.close(); } }
  }
  // (c) AniList slow, nothing kept: the mirror asked only after the short budget, its rows shown meanwhile
  { const { ctx, p } = await page({ lang, alLat: 4000, miLat: 100 }); try {
    const t0 = Date.now(); await p.goto(p.base + '#/anime?tab=discover');
    const s = await until(p, (x) => x.titles.some((y) => /Mirror Show/.test(y)), 6000); const first = S.miLog.length ? S.miLog[0].at - t0 : -1;
    ok(`${lang}: AniList slow: the mirror asked after the short budget (${first} ms), its rows shown in ${Date.now() - t0} ms`, !s.timedOut && first >= 1200, first);
    const s2 = await until(p, (x) => x.titles.some((y) => /^Show \d/.test(y)), 9000); ok(`${lang}: AniList slow: its rows replace the mirror's when they come`, !s2.timedOut, s2.titles.slice(0, 2));
  } finally { await ctx.close(); } }
  // (d) a filtered search (a genre) under a pause
  { const { ctx, p } = await page({ lang, alLat: 150, miLat: 150 }); try {
    await p.addInitScript(() => localStorage.setItem('kt.anime.search', JSON.stringify({ genres: ['Action'] })));
    await p.goto(p.base + '#/anime?tab=search'); let s = await until(p, (x) => x.titles.length >= 10, 8000); ok(`${lang}: filtered search answers (${s.titles.length})`, !s.timedOut, s.titles.length);
    await quiet(800); S.al = '429'; S.ra = 4; S.alLog = []; S.miLog = [];
    await p.reload(); const t0 = Date.now(); s = await until(p, (x) => x.titles.length >= 10, 2000);
    ok(`${lang}: filtered search under a pause: its kept answer at once (${Date.now() - t0} ms)`, !s.timedOut, s.titles.length);
    let bad = ''; const tEnd = Date.now() + 2000; while (Date.now() < tEnd) { const x = await state(p); if ((x.note && !QUIET.test(x.note)) || /net-fail/.test(await p.evaluate(() => document.querySelector('.net-fail') ? 'net-fail' : ''))) bad = x.note || 'fail block'; await sleep(150); }
    ok(`${lang}: filtered search under a pause: no message (${bad || 'none'})`, !bad, bad);
    S.al = 'ok'; s = await until(p, (x) => !x.note && x.titles.length >= 10, 10000); ok(`${lang}: filtered search: refreshed by itself after the pause`, !s.timedOut, s.note);
    // nothing kept: another genre
    await p.evaluate(() => { localStorage.setItem('kt.anime.search', JSON.stringify({ genres: ['Drama'] })); }); await p.addInitScript(() => localStorage.setItem('kt.anime.search', JSON.stringify({ genres: ['Drama'] })));
    S.al = '429'; S.ra = 3; await p.reload(); await sleep(1500); const w = await state(p); const fb = await p.evaluate(() => !!document.querySelector('.net-fail'));
    ok(`${lang}: filtered search, nothing kept, under a pause: the spinner only, no message (note «${w.note}»)`, !fb && !w.note && !WAIT_CARD.test(w.text), [w.note, fb]);
    S.al = 'ok'; s = await until(p, (x) => x.titles.length >= 10, 12000); ok(`${lang}: filtered search, nothing kept: the answer comes by itself after the pause`, !s.timedOut, s.titles.length);
    ok(`${lang}: search: no page error`, p.errors.length === 0, p.errors);
  } finally { await ctx.close(); } }
}
async function unit2() {
  const Q = await import(url.pathToFileURL(path.join(ROOT, 'src/anime/rateQueue.ts')).href + '?an2');
  { const q = Q.makeQueue({ name: 'T', perMin: 6000, burst: 5, concurrency: 2 }); q.pause(3000); const t0 = Date.now(); let bg = 0;
    const view = q.run('v', async () => 'view'); const back = q.run('b', async () => { bg = Date.now() - t0; return 'bg'; }, { prio: 2 });
    const save = await q.run(null, async () => 'saved', { prio: 0 }); const ms = Date.now() - t0;
    ok(`queue: a save during a pause goes at once (${ms} ms), not behind the pause`, save === 'saved' && ms < 200, ms);
    let e1 = null; try { await q.run('vq', async () => 1, { quick: true }); } catch (e) { e1 = e; } ok('queue: a visible row asked during a pause is told at once (it shows its kept copy or the mirror)', Q.isLimited(e1));
    let n = 0; const t1 = Date.now(); const second = await q.run(null, async () => { if (n++ === 0) { q.pause(400); throw Q.requeue(new Error('429')); } return 'again'; }, { prio: 0, maxTries: 1 }).catch((e) => e);
    ok(`queue: a save refused with a 429 is answered at once (${Date.now() - t1} ms) — kept and sent later, never a silent wait`, second instanceof Error && Date.now() - t1 < 200 && n === 1, String(second));
    const [v, b] = await Promise.all([view, back]); ok(`queue: the held screen and background requests still go on after the pause (background after ${bg} ms)`, v === 'view' && b === 'bg' && bg >= 2900, [v, b, bg]); }
  { const src = fs.readFileSync(path.join(ROOT, 'src/http.ts'), 'utf8'); const m = /export function header\([\s\S]*?\n}\n/.exec(src); const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'kt-an2-')); const f = path.join(dir, 'h.ts'); fs.writeFileSync(f, m ? m[0] : 'export function header() {}');
    const H = await import(url.pathToFileURL(f).href); const r1 = { headers: { 'Retry-After': '7', 'X-RateLimit-Limit': '30' } }; const r2 = { headers: { 'retry-after': '5' } };
    ok(`header case: Retry-After read whatever the case of its name (${H.header(r1, 'retry-after')}, ${H.header(r1, 'x-ratelimit-limit')}, ${H.header(r2, 'Retry-After')})`, H.header(r1, 'retry-after') === '7' && H.header(r1, 'x-ratelimit-limit') === '30' && H.header(r2, 'Retry-After') === '5' && H.header(r2, 'none') === undefined);
    const al = fs.readFileSync(path.join(ROOT, 'src/anilist.ts'), 'utf8') + fs.readFileSync(path.join(ROOT, 'src/anime/mirror.ts'), 'utf8');
    ok('header case: no answer header read by a lowercase key alone (anilist.ts, mirror.ts)', !/r\.headers\[['"]/.test(al), (al.match(/r\.headers\[['"][^\]]+\]/g) || []).join()); }
}
const SHOTS2 = process.env.AN2_SHOTS || '/home/claude/shots';
const shot2 = async (p, name) => { try { fs.mkdirSync(SHOTS2, { recursive: true }); await p.screenshot({ path: path.join(SHOTS2, `AN2-${name}.png`) }); } catch {} };

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); br = await chromium.launch();
  try {
    if (!MEASURE) { await unit(); await unit2(); }
    for (const lang of LANGS) {
      await counts(lang); if (MEASURE) continue;
      await limited(lang, false); await limited(lang, true);
      await never(lang); await choices(lang); await signIn(lang); await settings(lang, false); await settings(lang, true);
      if (lang === 'en' || lang === 'ar') { const { ctx, p } = await page({ lang, pc: true }); try { await p.goto(p.base + '#/anime?tab=discover'); await until(p, (s) => s.titles.length >= 20, 10000); await quiet(); await p.evaluate(() => { location.hash = '#/settings'; }); await sleep(300); await p.evaluate(() => { location.hash = '#/anime?tab=discover'; }); await sleep(500); await shot(p, `discover-cache-pc-${lang}`); } finally { await ctx.close(); } }
      if (lang === 'ar') { const { ctx, p } = await page({ lang }); try { await p.goto(p.base + '#/anime?tab=discover'); await until(p, (s) => s.titles.length >= 20, 10000); await quiet(); await p.evaluate(() => { location.hash = '#/settings'; }); await sleep(300); await p.evaluate(() => { location.hash = '#/anime?tab=discover'; }); await sleep(500); await shot(p, 'discover-cache-phone-ar'); } finally { await ctx.close(); } }
    }
  } catch (e) { ok('ran', false, String(e && e.stack || e)); }
  await br.close(); web.close();
  if (MEASURE) { console.log('measured (no assertions)'); process.exit(0); }
  console.log(`${passes} passed, ${fails} failed`); console.log(fails ? 'FAIL anicache' : 'ok   anicache'); process.exit(fails ? 1 : 0);
})();
