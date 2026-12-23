// MyAnimeList's own list (H18), against stand-in servers on loopback only (made-up shows and a made-up account;
// MyAnimeList's and AniList's addresses answered by this test's server through the browser's routing):
//   the tab — absent while not signed in; the whole list read page by page (MAL's «next» page followed), the statuses
//     as chips with their counts, the title filter and the kind chips; a card's progress, score and status set (Completed
//     fills the episodes), a refused save put back; «remove» with Undo (nothing sent) and then for good (DELETE);
//   the Anime home — one row per status from the list;
//   the show page — MyAnimeList's row (status set, removed), and progress lowered on AniList lowering MyAnimeList's
//     when it is ahead (H18c), a completed entry left alone;
//   Arabic: the tab mirrored. Screenshots at phone (390) and PC (1258) size, dark.
// node tests/animemal.cjs
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib');
const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = process.env.KT_SHOTS || path.join(__dirname, 'shots-animemal'); fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let fails = 0; const check = (what, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra).slice(0, 400))); if (!ok) fails++; };

// ---- a flat-coloured cover (a PNG made here) ----
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const png = (r, g, b) => { const w = 4, hh = 6; const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(hh, 4); ih[8] = 8; ih[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * hh); for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; const k = 1 - y * 0.06; raw[o] = r * k; raw[o + 1] = g * k; raw[o + 2] = b * k; } return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const COLORS = { 501: [70, 90, 160], 502: [60, 130, 140], 503: [120, 80, 150], 504: [150, 70, 100], 505: [70, 120, 90], 506: [90, 90, 110] };

// ---- the stand-ins: the app, MyAnimeList's API, AniList's GraphQL ----
let BASE = ''; const mal = []; const gq = []; const flags = { refuseSave: 0 };
const now = Date.now(); const ago = (h) => new Date(now - h * 3600e3).toISOString();
const LIST = [
  { id: 501, title: 'Hoshizora Kissa', en: 'Starlit Cafe', eps: 12, mean: 7.91, type: 'tv', s: { status: 'watching', score: 7, num_episodes_watched: 5, is_rewatching: false, updated_at: ago(1) } },
  { id: 502, title: 'Kumo no Ressha', en: 'Cloud Train', eps: 24, mean: 8.12, type: 'tv', s: { status: 'watching', score: 0, num_episodes_watched: 2, is_rewatching: false, updated_at: ago(5) } },
  { id: 503, title: 'Ame no Toshokan', en: 'Rain Library', eps: 13, mean: 7.4, type: 'tv', s: { status: 'plan_to_watch', score: 0, num_episodes_watched: 0, is_rewatching: false, updated_at: ago(30) } },
  { id: 504, title: 'Tsuki Sanpo', en: 'Moon Walk', eps: 1, mean: 8.6, type: 'movie', s: { status: 'completed', score: 9, num_episodes_watched: 1, is_rewatching: false, updated_at: ago(60) } },
  { id: 505, title: 'Kaze Machi', en: 'Wind Town', eps: 10, mean: 6.9, type: 'tv', s: { status: 'on_hold', score: 6, num_episodes_watched: 3, is_rewatching: false, updated_at: ago(90) } },
  { id: 506, title: 'Yoru no Hashi', en: 'Night Bridge', eps: 12, mean: 6.2, type: 'tv', s: { status: 'dropped', score: 4, num_episodes_watched: 1, is_rewatching: false, updated_at: ago(200) } },
];
const node = (x) => ({ node: { id: x.id, title: x.title, main_picture: { medium: `${BASE}/img/${x.id}.png`, large: `${BASE}/img/${x.id}.png` }, alternative_titles: { en: x.en, ja: '', synonyms: [] }, num_episodes: x.eps, mean: x.mean, media_type: x.type }, list_status: { ...x.s } });
let show501 = { status: 'watching', score: 7, num_episodes_watched: 5, is_rewatching: false };
const MEDIA = (entry) => ({ id: 101, idMal: 501, title: { romaji: 'Hoshizora Kissa', english: 'Starlit Cafe', native: '星空喫茶', userPreferred: 'Starlit Cafe' }, synonyms: [], coverImage: { large: `${BASE}/img/501.png`, extraLarge: `${BASE}/img/501.png`, color: '#465aa0' }, format: 'TV', status: 'RELEASING', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Slice of Life'], averageScore: 77, popularity: 1000, isAdult: false, siteUrl: 'https://anilist.co/anime/101', nextAiringEpisode: { airingAt: Math.floor(now / 1000) + 90000, episode: 7 }, mediaListEntry: entry, duration: 24, description: 'A made-up show.', studios: { nodes: [{ id: 1, name: 'Made-up Studio' }] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, bannerImage: null, trailer: null });
let alEntry = { id: 77, status: 'CURRENT', progress: 5, score: 0, startedAt: { year: 2026, month: 10, day: 2 }, completedAt: {} };
const answer = (q, v) => {
  if (/SaveMediaListEntry/.test(q)) { alEntry = { ...alEntry, progress: v.progress ?? alEntry.progress, status: v.status ?? alEntry.status }; return { SaveMediaListEntry: alEntry }; }
  if (/Viewer/.test(q)) return { Viewer: { id: 9001, name: 'Test Viewer', mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (/Media\(idMal/.test(q)) return { Media: { id: v.mal === 501 ? 101 : 100 + (v.mal - 500) } };
  if (/Media\(id/.test(q)) return { Media: MEDIA(alEntry) };
  if (/trending: Page/.test(q)) { const p = { media: [MEDIA(null)] }; return { trending: p, airing: p, season: p, top: p, movies: p }; }
  if (/GenreCollection/.test(q)) return { GenreCollection: ['Slice of Life'], MediaTagCollection: [] };
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [] } };
  return { Page: { pageInfo: { hasNextPage: false }, media: [], studios: [], activities: [] } };
};
const read = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => ok(b)); });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const send = (status, body, type = 'application/json') => { const b = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body); res.writeHead(status, { 'access-control-allow-origin': '*', 'content-type': type, 'content-length': Buffer.byteLength(b) }); res.end(b); };
  if (req.method === 'OPTIONS') return send(204, '');
  if (u.pathname === '/graphql') { const body = JSON.parse(await read(req)); gq.push(body); return send(200, { data: answer(body.query, body.variables || {}) }); }
  const im = /^\/img\/(\d+)\.png$/.exec(u.pathname); if (im) return send(200, png(...(COLORS[im[1]] ?? [80, 80, 80])), 'image/png');
  if (u.pathname === '/v2/users/@me/animelist') {
    const off = Number(u.searchParams.get('offset') || 0); mal.push({ list: off, auth: req.headers.authorization, fields: u.searchParams.get('fields') });
    const page = LIST.slice(off, off + 3).map(node);
    return send(200, { data: page, paging: off + 3 < LIST.length ? { next: `https://api.myanimelist.net/v2/users/@me/animelist?offset=${off + 3}&fields=list_status&limit=3` } : {} });
  }
  const one = /^\/v2\/anime\/(\d+)$/.exec(u.pathname);
  if (one) { mal.push({ get: Number(one[1]), q: u.search }); return send(200, { id: Number(one[1]), num_episodes: 12, my_list_status: Number(one[1]) === 501 && show501 ? show501 : null }); }
  const st = /^\/v2\/anime\/(\d+)\/my_list_status$/.exec(u.pathname);
  if (st) {
    const id = Number(st[1]);
    if (req.method === 'DELETE') { mal.push({ del: id }); if (id === 501) show501 = null; else { const i = LIST.findIndex((x) => x.id === id); if (i >= 0) LIST.splice(i, 1); } return send(200, '[]'); }
    const f = Object.fromEntries(new URLSearchParams(await read(req))); mal.push({ set: id, f, method: req.method });
    if (flags.refuseSave) { flags.refuseSave--; return send(500, { error: 'made-up failure' }); }
    const was = LIST.find((x) => x.id === id)?.s ?? {}; const base = id === 501 && show501 ? show501 : was;
    const out = { ...base, ...(f.status ? { status: f.status } : {}), ...(f.score ? { score: Number(f.score) } : {}), ...(f.num_watched_episodes ? { num_episodes_watched: Number(f.num_watched_episodes) } : {}), updated_at: new Date().toISOString() };
    if (id === 501) show501 = { ...out }; else { const x = LIST.find((y) => y.id === id); if (x) x.s = { ...out }; }
    return send(200, out);
  }
  let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html'; const fp = path.join(DIST, p);
  if (!fp.startsWith(DIST) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) return send(404, 'no', 'text/plain');
  res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); fs.createReadStream(fp).pipe(res);
});
const sets = (id) => mal.filter((x) => x.set === id);

(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); BASE = `http://127.0.0.1:${server.address().port}`;
  const br = await chromium.launch();
  const newPage = async (viewport, phone, lang = 'en', signedIn = true) => {
    const ctx = await br.newContext({ viewport, colorScheme: 'dark', deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    // (MyAnimeList and AniList answered by this test's server; every other outside address refused — never the real sites.)
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const u = new URL(r.request().url()); const to = u.host === 'graphql.anilist.co' ? '/graphql' : u.host === 'api.myanimelist.net' ? u.pathname + u.search : null;
      if (!to) return r.fulfill({ status: 404, body: '' });
      const q = r.request(); const resp = await fetch(BASE + to, { method: q.method(), headers: q.headers(), body: ['GET', 'HEAD', 'DELETE'].includes(q.method()) ? undefined : q.postDataBuffer() ?? undefined });
      const headers = {}; resp.headers.forEach((v, k) => { headers[k] = v; }); r.fulfill({ status: resp.status, headers, body: Buffer.from(await resp.arrayBuffer()) });
    });
    const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await p.addInitScript(([lang, signedIn]) => {
      if (localStorage.getItem('kt.settings')) return;
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list', animeTitleLang: 'english' }));
      localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' }));
      localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
      if (signedIn) localStorage.setItem('kt.mal.token', JSON.stringify({ access: 'MAL-ACCESS', refresh: 'MAL-REFRESH', exp: Date.now() + 864e5, name: 'mal_tester' }));
    }, [lang, signedIn]);
    p.ctx = ctx; return p;
  };
  const pick = async (p, text) => { await p.locator('.dest-row', { hasText: text }).first().click(); };
  const card = (p, id) => p.locator(`.mal-card[data-key="${id}"]`);
  const counts = (p) => p.$$eval('.mal-status .chip', (xs) => Object.fromEntries(xs.map((x) => [x.dataset.s, x.querySelector('.chip-count').textContent])));
  const until = async (f, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };

  // ================= not signed in: no tab, no rows =================
  { const p = await newPage({ width: 390, height: 844 }, true, 'en', false); await p.goto(`${BASE}/#/anime?tab=discover`); await p.waitForSelector('.anime-view .filter-chips .chip');
    await p.waitForTimeout(800);
    check('not signed in: no MyAnimeList tab and no MyAnimeList rows', !(await p.$$eval('.filter-chips .chip', (xs) => xs.some((x) => /MyAnimeList/.test(x.textContent)))) && !(await p.$('.mal-rail')));
    check('not signed in: nothing asked of MyAnimeList', mal.length === 0, mal);
    await p.ctx.close(); }

  // ================= the phone =================
  const p = await newPage({ width: 390, height: 844 }, true);
  await p.goto(`${BASE}/#/anime?tab=mal`); await p.waitForSelector('.mal-card', { timeout: 15000 });
  check('the tab is in the row of tabs', await p.$$eval('.filter-chips .chip', (xs) => xs.some((x) => /MyAnimeList/.test(x.textContent) && x.classList.contains('on'))));
  const lists = mal.filter((x) => x.list !== undefined);
  check('the list read page by page: MAL\'s next page followed', lists.length === 2 && lists[0].list === 0 && lists[1].list === 3 && lists[0].auth === 'Bearer MAL-ACCESS' && /list_status/.test(lists[0].fields), lists);
  let c = await counts(p);
  check('the statuses as chips with their counts (all six shows, from both pages)', c.watching === '2' && c.plan_to_watch === '1' && c.completed === '1' && c.on_hold === '1' && c.dropped === '1' && c.all === '6', c);
  check('Watching first: its two shows, the latest changed first, English titles as asked', JSON.stringify(await p.$$eval('.mal-card .anime-title', (xs) => xs.map((x) => x.textContent))) === JSON.stringify(['Starlit Cafe', 'Cloud Train']));
  check('a card: status, progress and score', (await card(p, 501).locator('.mal-st').textContent()).includes('Watching') && (await card(p, 501).locator('.progress-num').textContent()) === '5 / 12' && (await card(p, 501).locator('.mal-score').textContent()).includes('7'));
  const tapOk = await p.$$eval('.mal-card button', (xs) => xs.filter((x) => x.offsetParent && !x.classList.contains('mal-cover')).every((x) => { const r = x.getBoundingClientRect(); return r.height >= 47.5 && r.width >= 47.5; }));
  check('phone: every control on a card at least 48 px', tapOk);
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, 'mal-tab-phone-en.png') });

  // progress
  await card(p, 502).locator('.mal-prog .icon-btn').last().click();
  await until(() => sets(502).length > 0);
  check('+ on a card: the progress sent (3) and shown', sets(502)[0]?.f.num_watched_episodes === '3' && (await card(p, 502).locator('.progress-num').textContent()) === '3 / 24', sets(502));
  await card(p, 501).locator('.mal-prog .icon-btn').first().click(); await until(() => sets(501).length > 0);
  check('− on a card: the progress lowered (4)', sets(501)[0]?.f.num_watched_episodes === '4', sets(501));
  // score
  await card(p, 501).locator('.mal-score').click(); await pick(p, '★ 8'); await until(() => sets(501).length > 1);
  check('the score picked (8) sent and shown', sets(501)[1]?.f.score === '8' && (await card(p, 501).locator('.mal-score').textContent()).includes('8'), sets(501));
  // a refused save put back
  flags.refuseSave = 1; await card(p, 501).locator('.mal-score').click(); await pick(p, '★ 3'); await until(() => sets(501).length > 2);
  await p.waitForTimeout(400);
  check('a refused save: the card put back as it was, the failure said', (await card(p, 501).locator('.mal-score').textContent()).includes('8') && !!(await p.$('.toast')));
  // status
  await card(p, 502).locator('.mal-st').click(); await pick(p, 'Completed'); await until(() => sets(502).length > 1);
  const done = sets(502)[1]?.f ?? {};
  check('status Completed: sent with every episode watched', done.status === 'completed' && done.num_watched_episodes === '24', done);
  await p.waitForTimeout(300); c = await counts(p);
  check('it leaves Watching for Completed (the counts too)', c.watching === '1' && c.completed === '2' && !(await card(p, 502).count()), c);
  // filters
  await p.click('.mal-status .chip[data-s="all"]'); await p.fill('.mal-search', 'library');
  await until(async () => (await p.$$('.mal-card')).length === 1);
  check('the title filter', JSON.stringify(await p.$$eval('.mal-card .anime-title', (xs) => xs.map((x) => x.textContent))) === '["Rain Library"]');
  await p.fill('.mal-search', ''); await p.click('.mal-kinds .chip[data-k="movie"]');
  await until(async () => (await p.$$('.mal-card')).length === 1);
  check('the kind chips: films only', JSON.stringify(await p.$$eval('.mal-card .anime-title', (xs) => xs.map((x) => x.textContent))) === '["Moon Walk"]');
  await p.click('.mal-kinds .chip[data-k="movie"]'); await until(async () => (await p.$$('.mal-card')).length === 6);
  // remove: Undo first, then for good
  await card(p, 503).locator('.mal-row .icon-btn').click();
  await until(async () => !(await card(p, 503).count()));
  check('remove: the card goes at once, Undo offered, nothing sent yet', !(await card(p, 503).count()) && !!(await p.$('.undo-snack')) && !mal.some((x) => x.del));
  await p.click('.undo-snack .toast-act'); await until(async () => (await card(p, 503).count()) === 1);
  check('Undo: the card back, nothing sent', (await card(p, 503).count()) === 1 && !mal.some((x) => x.del));
  await card(p, 503).locator('.mal-row .icon-btn').click();
  check('kept removed: DELETE sent once the Undo is over', await until(() => mal.some((x) => x.del === 503), 15000), mal.filter((x) => x.del));
  c = await counts(p); check('the counts after it', c.plan_to_watch === '0' && c.all === '5', c);

  // ================= the Anime home's rows =================
  await p.goto(`${BASE}/#/anime?tab=discover`); await p.waitForSelector('.mal-rail[data-mal="watching"] .dc-poster', { timeout: 15000 });
  const rails = await p.$$eval('.mal-rail', (xs) => xs.filter((x) => !x.hidden).map((x) => [x.dataset.mal, x.querySelectorAll('.dc-poster').length]));
  check('home: a row per status with shows (the emptied one hidden)', JSON.stringify(rails) === JSON.stringify([['watching', 1], ['completed', 2], ['on_hold', 1], ['dropped', 1]]), rails);
  check('home: the rows under Continue watching', await p.evaluate(() => { const a = document.querySelector('.mal-rail[data-mal="watching"]'); const t = [...document.querySelectorAll('.dc-rail')].find((x) => /Trending/.test(x.getAttribute('aria-label') || '')); return !!a && !!t && !!(a.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  await p.evaluate(() => document.querySelector('.mal-rail[data-mal="watching"]').scrollIntoView({ block: 'start' })); await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(SHOTS, 'mal-home-phone-en.png') });
  await p.click('.mal-rail[data-mal="completed"] .dc-all');
  await p.waitForSelector('.mal-card'); await p.waitForTimeout(300);
  check('a row\'s «See all»: the tab on that status', await p.$eval('.mal-status .chip.on', (x) => x.dataset.s) === 'completed');
  await p.locator('.mal-status .chip[data-s="watching"]').click(); await p.click('.mal-card[data-key="501"] .mal-cover');
  check('a card opens the show\'s page (its AniList id found)', await until(() => p.evaluate(() => location.hash.startsWith('#/anime/101'))));

  // ================= the show page =================
  await p.goto(`${BASE}/#/anime/101`); await p.click('.wl-btn.on'); await p.waitForSelector('.mal-track .mal-st', { timeout: 15000 });
  check('the show page: MyAnimeList\'s row with the status', (await p.textContent('.mal-track .mal-st')).includes('Watching'));
  const before = sets(501).length;
  await p.click('.mal-track .mal-st'); await pick(p, 'On hold'); await until(() => sets(501).length > before);
  const held = await until(async () => (await p.textContent('.mal-track .mal-st')).includes('On hold'), 5000);
  check('the show page: status set', sets(501).at(-1)?.f.status === 'on_hold' && held, [sets(501).at(-1), await p.$$eval('.mal-track', (xs) => xs.map((x) => x.textContent))]);
  await p.evaluate(() => document.querySelector('.mal-track').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(SHOTS, 'mal-show-phone-en.png') });
  // (H18c) progress lowered on AniList: MyAnimeList's lowered with it when ahead
  show501 = { status: 'watching', score: 8, num_episodes_watched: 5, is_rewatching: false }; alEntry.progress = 5;
  await p.keyboard.press('Escape'); await p.waitForSelector('.track-sheet', { state: 'detached' });
  await p.goto(`${BASE}/#/anime/101?x=1`); await p.click('.wl-btn.on'); await p.waitForSelector('.track-sheet .progress-ctl');
  let n = sets(501).length;
  await p.click('.track-sheet .track-row .progress-ctl .icon-btn >> nth=0');
  check('lowered on AniList: MyAnimeList lowered to 4 too', await until(() => sets(501).slice(n).some((x) => x.f.num_watched_episodes === '4')), sets(501).slice(n));
  show501 = { status: 'completed', score: 8, num_episodes_watched: 12, is_rewatching: false };
  n = sets(501).length; await p.waitForTimeout(500);
  await p.click('.track-sheet .track-row .progress-ctl .icon-btn >> nth=0'); await p.waitForTimeout(1500);
  check('a completed MyAnimeList entry left alone', !sets(501).slice(n).length, sets(501).slice(n));
  // removed from the show page (Undo window over)
  show501 = { status: 'watching', score: 8, num_episodes_watched: 4, is_rewatching: false };
  await p.keyboard.press('Escape'); await p.waitForSelector('.track-sheet', { state: 'detached' });
  await p.goto(`${BASE}/#/anime/101?x=2`); await p.click('.wl-btn.on'); await p.waitForSelector('.mal-track .icon-btn');
  await p.waitForTimeout(300); await p.click('.mal-track .icon-btn');
  check('the show page: removed, then «Add to MyAnimeList»', await until(() => mal.some((x) => x.del === 501), 15000) && !!(await p.waitForSelector('.mal-track .mal-add', { timeout: 5000 }).catch(() => null)));
  await p.click('.mal-track .mal-add'); await until(() => sets(501).at(-1)?.f.status === 'plan_to_watch');
  check('added back as Plan to watch', sets(501).at(-1)?.f.status === 'plan_to_watch');
  check('phone: no page errors', !p.errors.length, p.errors);
  await p.ctx.close();

  // ================= the PC =================
  const q = await newPage({ width: 1258, height: 820 }, false);
  await q.goto(`${BASE}/#/anime?tab=mal`); await q.waitForSelector('.mal-card', { timeout: 15000 }); await q.click('.mal-status .chip[data-s="all"]'); await q.waitForTimeout(600);
  check('PC: the list in columns', await q.$$eval('.mal-grid', (xs) => getComputedStyle(xs[0]).gridTemplateColumns.split(' ').length >= 4));
  await q.screenshot({ path: path.join(SHOTS, 'mal-tab-pc-en.png') });
  await q.goto(`${BASE}/#/anime?tab=discover`); await q.waitForSelector('.mal-rail[data-mal="watching"] .dc-poster', { timeout: 15000 });
  await q.evaluate(() => document.querySelector('.mal-rail[data-mal="watching"]').scrollIntoView({ block: 'start' })); await q.waitForTimeout(600);
  await q.screenshot({ path: path.join(SHOTS, 'mal-home-pc-en.png') });
  await q.goto(`${BASE}/#/anime/101`); await q.waitForSelector('.th-side .mal-track .mal-st', { timeout: 15000 });
  await q.evaluate(() => document.querySelector('.anime-track').scrollIntoView({ block: 'center' })); await q.waitForTimeout(400);
  await q.screenshot({ path: path.join(SHOTS, 'mal-show-pc-en.png') });
  check('PC: no page errors', !q.errors.length, q.errors);
  await q.ctx.close();

  // ================= Arabic =================
  const r = await newPage({ width: 390, height: 844 }, true, 'ar');
  await r.goto(`${BASE}/#/anime?tab=mal`); await r.waitForSelector('.mal-card', { timeout: 15000 }); await r.click('.mal-status .chip[data-s="all"]'); await r.waitForTimeout(500);
  check('Arabic: right to left, its own words', await r.evaluate(() => document.documentElement.dir === 'rtl') && /أنوي مشاهدته/.test(await r.textContent('.mal-status')));
  const order = await r.$$eval('.mal-card', (xs) => xs.slice(0, 2).map((x) => x.getBoundingClientRect().left));
  check('Arabic: the first card on the right', order.length === 2 && order[0] > order[1], order);
  await r.screenshot({ path: path.join(SHOTS, 'mal-tab-phone-ar.png') });
  check('Arabic: no page errors', !r.errors.length, r.errors);
  await r.ctx.close();

  await br.close(); server.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
