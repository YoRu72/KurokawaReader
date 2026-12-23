// The lane of extras in the app (one browser, every site answered by a stub with made-up titles; nothing reaches the
// network): a title rated from its page (the stars, the chip, the card mark), the ratings list and an IMDb CSV import, the
// year in review, a title page's sections arranged, the film lists row, an anime show's awards and an award's winners,
// parental controls (a place locked, the parent PIN opening it) and the screensaver's preview.
// SHOTS=<dir>: pictures at 390 px (phone) and 1258 px (PC); LANG_UI=ar: the same in Arabic.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const SHOTS = process.env.SHOTS; const LANG = process.env.LANG_UI || 'en';
const cors = { 'access-control-allow-origin': '*' };
// (A picture for every poster and backdrop: a small cool-toned gradient made here.)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAYAAAA7KqwyAAAAEklEQVR42mP8z8DwnxEPYBxVSAoA0KkFE3ZgS1AAAAAASUVORK5CYII=', 'base64');
const year = new Date().getFullYear();
const SERIES = { id: 'tt0900002', imdb_id: 'tt0900002', type: 'series', name: 'Lantern Street', poster: 'https://images.metahub.space/poster/small/tt0900002/img', background: 'https://images.metahub.space/background/medium/tt0900002/img', releaseInfo: '2021–', imdbRating: '8.1', genres: ['Drama', 'Mystery'], description: 'A night-shift postal worker follows letters that arrive a day before they are written.',
  videos: [1, 2, 3].map((e) => ({ id: `tt0900002:1:${e}`, season: 1, episode: e, name: `Letter ${e}`, released: `2021-01-0${e}T00:00:00.000Z` })) };
const FILM = { id: 'tt0900001', imdb_id: 'tt0900001', type: 'movie', name: 'Glass Harbour', poster: 'https://images.metahub.space/poster/small/tt0900001/img', releaseInfo: '2019', imdbRating: '7.1', genres: ['Drama'], description: 'Two ferry pilots.' };
// (The anime show's title: the oldest «of the year» winner in the awards data the app ships — read from that file, not written here.)
const AW = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'anime', 'awardsData.json'), 'utf8'));
const WIN = AW.crunchyroll.anime_of_the_year[1].slice(-1)[0];
const MEDIA = { id: 4242, idMal: 4242, title: { romaji: WIN[1], english: WIN[1], native: null, userPreferred: WIN[1] }, synonyms: [], coverImage: { large: 'https://s4.anilist.co/c.png', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 12, season: 'SPRING', seasonYear: WIN[0] - 1, startDate: { year: WIN[0] - 1, month: 4, day: 1 }, genres: ['Adventure'], averageScore: 84, popularity: 1000, isAdult: false, siteUrl: 'https://anilist.co/anime/4242', nextAiringEpisode: null, mediaListEntry: null, duration: 24, description: 'A made-up synopsis.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, trailer: null, bannerImage: null, tags: [] };
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const errors = [];
  const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  const page = async (w, h) => {
    const ctx = await br.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark', acceptDownloads: true }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    // (Every site answered here; a request the stubs below do not know gets a 404 — never the real network.)
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, headers: cors, body: '' }));
    await p.route(/images\.metahub\.space|s4\.anilist\.co/, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
    await p.route('https://cinemeta-catalogs.strem.io/**', (r) => r.fulfill({ headers: cors, json: { metas: [SERIES, FILM] } }));
    await p.route('https://v3-cinemeta.strem.io/**', (r) => { const u = r.request().url(); if (/search=/.test(u)) return r.fulfill({ headers: cors, json: { metas: /movie/.test(u) ? [{ ...FILM, id: 'tt0900005', imdb_id: 'tt0900005', name: 'Paper Moons', releaseInfo: '2018' }] : [] } }); r.fulfill({ headers: cors, json: { meta: /tt0900001/.test(u) ? FILM : SERIES } }); });
    await p.route('https://graphql.anilist.co/**', (r) => { const q = JSON.parse(r.request().postData() || '{}').query || ''; const data = { Media: MEDIA, Page: { pageInfo: { hasNextPage: false }, media: [], airingSchedules: [] } }; for (const m of q.matchAll(/(\w+): Media\(/g)) data[m[1]] = MEDIA; r.fulfill({ json: { data } }); });
    await p.addInitScript(([lang, yr]) => {
      if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player'], lang, uiMode: 'dark' }));
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun.done', '1');
      if (!localStorage.getItem('kt.tv.seen')) {
        const at = (m, d, hh = 20) => new Date(yr, m, d, hh).getTime();
        localStorage.setItem('kt.tv.seen', JSON.stringify({ 'tt0900001': at(1, 3), 'tt0900002:1:1': at(2, 7), 'tt0900002:1:2': at(2, 7, 21), 'tt0900002:1:3': at(2, 8), 'tt0900003': at(4, 2), 'tt0900004:1:1': at(5, 9), 'tt0900004:1:2': at(5, 9, 22) }));
        localStorage.setItem('kt.tv.watchlist', JSON.stringify([{ id: 'tt0900002', type: 'series', name: 'Lantern Street', added: 1 }, { id: 'tt0900001', type: 'movie', name: 'Glass Harbour', added: 2 }, { id: 'tt0900003', type: 'movie', name: 'Quiet Ferry', added: 3 }, { id: 'tt0900004', type: 'series', name: 'Saltwater Clocks', added: 4 }]));
      }
    }, [LANG, year]);
    return { ctx, p };
  };
  // (Every icon is sized by its place; one left unsized fills its row — checked at each picture, taken or not.)
  const bigIcon = (p) => p.evaluate(() => [...document.querySelectorAll('svg')].filter((s) => { const r = s.getBoundingClientRect(); return r.width > 80 && !s.closest('.screensaver'); }).map((s) => s.parentElement.className)[0] ?? '');
  const wideSheet = (p) => p.evaluate(() => [...document.querySelectorAll('.sheet-body')].some((b) => b.scrollWidth > b.clientWidth + 2));
  const shot = async (p, name) => { const big = await bigIcon(p); check(`${name}: no icon drawn oversized${big ? ` (in .${big})` : ''}`, !big); check(`${name}: nothing wider than its sheet`, !(await wideSheet(p))); if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${name}-${LANG}.png`) }); };
  const shotSheet = async (p, name) => shot(p, name);
  // (Sheets closed as their own close button would, before going elsewhere.)
  const closeAll = async (p) => { const n = await p.evaluate(() => { const b = document.querySelectorAll('.sheet, .scrim').length; [...document.querySelectorAll('.sheet')].reverse().forEach((s) => s.__close?.()); return [b, document.querySelectorAll('.sheet, .scrim').length, [...document.querySelectorAll('.scrim')].map((x) => x.className).join('|')]; }); if (n[1]) console.log('left after closing:', JSON.stringify(n)); };

  for (const [w, hgt, tag] of [[390, 844, 'phone'], [1258, 860, 'pc']]) {
    if (LANG !== 'en' && tag === 'pc') continue;
    const { ctx, p } = await page(w, hgt);
    // ---------- rate a title from its page
    await p.goto(`http://127.0.0.1:${port}/#/tv/series/tt0900002`); await p.waitForSelector('.rate-btn');
    await p.click('.rate-btn'); await p.waitForSelector('.rate-sheet .rate-stars');
    const box = await p.$eval('.rate-stars', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, rtl: getComputedStyle(e).direction === 'rtl' }; });
    const frac = 0.75; await p.mouse.click(box.rtl ? box.x + box.w * (1 - frac) : box.x + box.w * frac, box.y + box.h / 2);
    check(`${tag}: a tap at three quarters of the stars is 8`, await p.$eval('.rate-stars', (e) => e.getAttribute('aria-valuenow')) === '8');
    if (tag === 'phone') check(`${tag}: each star is a 48 px tall target`, box.h >= 48);
    await p.fill('.rate-review', 'The letters scene at the end.'); await shotSheet(p, `rate-sheet-${tag}`);
    await p.click('.rate-save'); await p.waitForSelector('.rate-btn.on');
    check(`${tag}: rated: the button says 8`, /[8٨]/.test(await p.textContent('.rate-btn.on')));
    check(`${tag}: kept in the profile's ratings`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.ratings')).tt0900002.score === 8));
    await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, `title-rated-${tag}`);
    // ---------- arrange the page: the synopsis hidden, then back
    await p.click('.tv-more-btn'); await p.click('.dl-open'); await p.waitForSelector('.detail-layout-sheet .dl-row');
    await p.click('.dl-row[data-key="syn"] .switch'); await shotSheet(p, `layout-sheet-${tag}`);
    await p.click('.detail-layout-sheet .btn.primary'); await p.waitForTimeout(200);
    check(`${tag}: a hidden section is gone from the page`, !(await p.$('.tv-entry .anime-synopsis')));
    await p.click('.tv-more-btn'); await p.click('.dl-open'); await p.click('.dl-row[data-key="syn"] .switch'); await p.click('.detail-layout-sheet .btn.primary'); await p.waitForTimeout(200);
    check(`${tag}: shown again`, !!(await p.$('.tv-entry .anime-synopsis')));
    // ---------- the library: ratings and the import; the year in review
    await p.goto(`http://127.0.0.1:${port}/#/tv?tab=watchlist`); await p.waitForSelector('.lib-ratings-btn');
    check(`${tag}: the card of a rated title wears its mark`, await p.waitForSelector('.tv-card .my-rate', { timeout: 4000 }).then(() => true).catch(() => false));
    await p.click('.lib-ratings-btn'); await p.waitForSelector('.ratings-sheet .rating-row');
    await shotSheet(p, `ratings-list-${tag}`);
    await p.click('.ratings-import-btn'); await p.waitForSelector('.ratings-import .src-imdb');
    const csv = 'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year\ntt0900001,9,2024-03-02,Glass Harbour,,x,Movie,7.1,100,2019\ntt0900003,6,2024-03-04,Quiet Ferry,,x,Movie,6.0,90,2020\ntt0900002,7,2020-01-01,Lantern Street,,x,TV Series,8,50,2021\n';
    await p.setInputFiles('.ratings-import input[type=file] >> nth=0', { name: 'ratings.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await p.waitForFunction(() => /2/.test(document.querySelector('.ratings-status')?.textContent ?? '') && !document.querySelector('.ratings-import .busy'), null, { timeout: 8000 }).catch(() => undefined);
    const st = await p.textContent('.ratings-status'); console.log('import:', st);
    const after = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.ratings')));
    check(`${tag}: IMDb CSV: two new, the newer rating here kept`, Object.keys(after).length === 3 && after.tt0900001.score === 9 && after.tt0900002.score === 8);
    await shotSheet(p, `ratings-import-${tag}`);
    await closeAll(p); await p.goto(`http://127.0.0.1:${port}/#/tv?tab=watchlist`); await p.waitForSelector('.lib-wrapped-btn'); await p.click('.lib-wrapped-btn');
    await p.waitForSelector('.wrapped-sheet .wrap-type');
    check(`${tag}: year in review: 7 plays this year, 4 titles`, await p.$$eval('.wrapped-sheet .stat b', (b) => b.slice(0, 2).map((x) => x.textContent).join()) .then((x) => /^[7٧],[4٤]$/.test(x)));
    await shotSheet(p, `wrapped-${tag}`);
    if (!LANG || LANG === 'en') { const dl = p.waitForEvent('download', { timeout: 15000 }).catch(() => null); await p.click('.wrap-save'); const d = await dl; check(`${tag}: the summary saved as a PNG picture`, !!d && /\.png$/.test(d.suggestedFilename())); }
    await closeAll(p);
    if (LANG !== 'en') { await ctx.close(); continue; }
    // ---------- the film lists row and a list
    await p.goto(`http://127.0.0.1:${port}/#/tv?tab=discover`); await p.waitForSelector('.fl-row [data-key="list:afi-100-1998"], .fl-row .tile, .fl-row button', { timeout: 8000 });
    await p.locator('.fl-row button').first().scrollIntoViewIfNeeded(); await shot(p, `lists-row-${tag}`);
    await p.click('.fl-row button >> nth=1'); await p.waitForSelector('.fl-sheet .fl-card');
    check(`${tag}: a list: sixty posters at first, more on asking`, (await p.$$('.fl-card')).length === 60);
    await p.fill('.fl-find', 'zzzz-no-such'); check(`${tag}: find in a list`, (await p.$$('.fl-card')).length === 0); await p.fill('.fl-find', '');
    await shotSheet(p, `list-sheet-${tag}`);
    await closeAll(p);
    // ---------- an anime show's awards, and an award's winners
    await p.goto(`http://127.0.0.1:${port}/#/anime/4242`); await p.waitForSelector('.anime-awards', { timeout: 8000 });
    check(`${tag}: the show's awards card (its «of the year» marked)`, !!(await p.$('.anime-awards .award-chip.top')));
    await p.evaluate(() => document.querySelector('.anime-awards').scrollIntoView({ block: 'center' })); /* (in one step: the card is made anew when a late part comes) */ await shot(p, `awards-card-${tag}`);
    await p.click('.anime-awards .award-chip.top'); await p.waitForSelector('.award-sheet .award-row');
    check(`${tag}: the award's winners that year, the show among them`, (await p.textContent('.award-sheet .award-list')).includes(WIN[1]));
    await shotSheet(p, `award-sheet-${tag}`);
    await closeAll(p);
    // ---------- the show's page arranged by a layout saved before its further parts were named: those parts (the
    // discussions, …) keep their place before the links instead of going last, and the sheet lists them by name.
    await p.evaluate(() => localStorage.setItem('kt.detail.layout', JSON.stringify({ anime: { order: ['eps', 'track', 'syn', 'awards', 'notes', 'rel', 'links'], hidden: [] } })));
    await p.reload(); await p.waitForSelector('.anime-threads', { timeout: 8000 });
    const order = await p.evaluate(() => { const at = document.querySelector('.anime-threads').parentElement; /* (a wide window has two columns under the head) */ const secs = [...(at.closest('.th-cols')?.parentElement ?? at).children].flatMap((e) => (e.matches('.th-cols') ? [...e.children].flatMap((c) => [...c.children]) : [e])).filter((e) => !e.matches('.entry-net') && !e.hidden); /* (the line that says the network is slow stands over everything, empty, and so does the hidden place of «where you left off») */ const links = secs.findIndex((e) => e.querySelector('a.chip[href*="anilist.co/anime"]')); return { threads: secs.indexOf(document.querySelector('.anime-threads')), links, eps: secs.indexOf(document.querySelector('.anime-episodes')), n: secs.length }; });
    check(`${tag}: a late section keeps its place before the links after a reorder (not last)`, order.links > order.threads && order.eps === 1, order);
    await p.click('.tv-more-btn'); await p.click('.dl-open'); await p.waitForSelector('.detail-layout-sheet .dl-row');
    const rows = await p.$$eval('.detail-layout-sheet .dl-row', (e) => e.map((x) => [x.dataset.key, x.querySelector('.grow').textContent]));
    check(`${tag}: the sheet lists the further parts by name, no section by its index`, rows.some(([k, l]) => k === 'threads' && l && l !== k) && rows.every(([k]) => /^[a-z]{2,16}$/.test(k)) && rows[0][0] === 'eps', rows);
    const tap = await p.$eval('.detail-layout-sheet .dl-row[data-key="threads"]', (row) => { const sw = row.querySelector('.switch'); const r = sw.getBoundingClientRect(); const at = (y) => sw.contains(document.elementFromPoint(r.left + r.width / 2, y)); const btn = row.querySelector('.icon-btn').getBoundingClientRect(); return { top: at(r.top + r.height / 2 - 23.5), bottom: at(r.top + r.height / 2 + 23.5), btn: [btn.width, btn.height] }; });
    check(`${tag}: every row of the sheet one line of controls (the switch beside its name)`, await p.$$eval('.detail-layout-sheet .dl-row', (e) => e.every((r) => { const a = r.querySelector('.grow').getBoundingClientRect(); const b = r.querySelector('.switch').getBoundingClientRect(); return b.top < a.bottom && a.top < b.bottom; })));
    if (tag === 'phone') check(`${tag}: the sheet's switches and move buttons are 48 px targets`, tap.top && tap.bottom && tap.btn[0] >= 47.5 && tap.btn[1] >= 47.5, tap);
    await p.click('.dl-row[data-key="threads"] .switch'); await shotSheet(p, `layout-sheet-anime-${tag}`);
    await p.click('.detail-layout-sheet .btn.primary'); await p.waitForTimeout(200);
    check(`${tag}: the discussions hidden through the sheet`, !(await p.$('.anime-threads')));
    await p.evaluate(() => localStorage.removeItem('kt.detail.layout'));
    // ---------- the screensaver's preview
    await p.goto(`http://127.0.0.1:${port}/#/settings/appearance`); await p.waitForSelector('.ss-set');
    await p.click('.ss-set .switch-row'); await p.waitForSelector('.ss-preview');
    check(`${tag}: screensaver on`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).screensaver === true));
    await p.click('.ss-preview'); await p.waitForSelector('.screensaver.on .ss-pic.in', { timeout: 6000 });
    check(`${tag}: the screensaver shows a title's picture and the time`, !!(await p.textContent('.ss-time')));
    await shot(p, `screensaver-${tag}`);
    await p.waitForTimeout(800); await p.keyboard.press('Space'); await p.waitForTimeout(700);
    check(`${tag}: a key ends it`, !(await p.$('.screensaver')));
    // ---------- parental controls: the TV tab locked behind a parent PIN
    await p.goto(`http://127.0.0.1:${port}/#/settings/library`); await p.waitForSelector('.prof-manage-btn'); await p.click('.prof-manage-btn');
    await p.waitForSelector('.prof-row[data-prof="p1"] .icon-btn'); await p.click('.prof-row[data-prof="p1"] .icon-btn >> nth=0');
    await p.waitForSelector('.prof-parental'); await p.click('.prof-parental'); await p.waitForSelector('.par-on'); await shotSheet(p, `parental-intro-${tag}`);
    await p.click('.par-on'); await p.waitForSelector('.prof-pin'); for (const k of '13571357') await p.keyboard.press(k);
    await p.waitForSelector('.par-place-tv'); await p.click('.par-place-tv .switch'); await p.click('.par-limits [data-min="60"]');
    check(`${tag}: the parent PIN kept hashed, the TV tab locked, an hour a day`, await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('kt.parental')).p1; return !JSON.stringify(r).includes('1357') && r.tabs.includes('tv') && r.limit === 60; }));
    await shotSheet(p, `parental-sheet-${tag}`);
    await p.evaluate(() => sessionStorage.removeItem('kt.parental.open'));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.reload(); await p.waitForSelector('[data-dest="downloads"]');
    check(`${tag}: the locked place is gone from the bar`, !(await p.$('[data-dest="tv"]')));
    await p.goto(`http://127.0.0.1:${port}/#/tv/series/tt0900002`); await p.waitForSelector('.par-locked');
    await shot(p, `parental-locked-${tag}`);
    await p.click('.par-unlock'); await p.waitForSelector('.prof-pin'); for (const k of '1357') await p.keyboard.press(k);
    await p.waitForSelector('.tv-entry .rate-btn', { timeout: 8000 }); check(`${tag}: the parent PIN opens it for this run`, true);
    await ctx.close();
  }
  await br.close(); web.close();
  const real = errors.filter((e) => !/ResizeObserver/.test(e));
  console.log(real.length ? `${real.length} FAILED\n${real.join('\n')}` : 'all ok'); process.exit(real.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
