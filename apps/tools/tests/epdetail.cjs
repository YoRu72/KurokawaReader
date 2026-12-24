// node tests/epdetail.cjs [en|ar] [--shots <dir>]: the episode lists' tools on an anime's page and a series' page, on a
// phone (390 px) and a PC window (1258 px), against stand-ins only (made-up shows; AniList, the episode pictures' host
// and the TV catalogue answered by stubs — nothing reaches the network):
//   the rules on their own (src/tv/epLogic.ts: search by number or title, hidden keys, the spoiler mask, progress from
//   the player's memories, «ago», the scroll target); the search box — every episode, past the hundred-episode pages,
//   its count, cleared —; oldest/newest (the range chips too, kept in the settings); an episode hidden from its menu,
//   «Hidden (1)» showing it dimmed, shown again; the spoiler mask by parts (pictures, titles, the next one left clear,
//   a tap reveals; a series' sheet summary blurred until tapped); each episode's watched share (a bar on its picture,
//   «42% watched · 2 h ago») and «Watched … ago»; the list opened at the next episode (once); a random episode on the
//   anime page (unwatched, not hidden, its sheet opened); the show's other seasons as a row of chips.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const esbuild = require('esbuild');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
const digits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

// ---------- the rules on their own ----------
{
  const src = path.join(__dirname, '..', 'src');
  const out = esbuild.buildSync({ entryPoints: [path.join(src, 'tv/epLogic.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); const L = m.exports;
  ok('search: number holds the digits', L.matchEp('11', 110, '') && L.matchEp('11', 11, '') && !L.matchEp('11', 12, ''));
  ok('search: title words, case and accents ignored', L.matchEp('cafe', 3, 'The Café Fire') && L.matchEp('SMOKE', 3, 'Smoke Signals') && !L.matchEp('smoke', 4, 'Ash'));
  ok('search: Arabic-Indic digits read as plain', L.matchEp('١٢', 12, ''));
  ok('search: empty matches everything', L.matchEp('  ', 7, ''));
  const hl = L.withHidden(L.withHidden([], 'al:1', 1, 5, true), 'tt9', 2, 3, true);
  ok('hidden: keys per show', JSON.stringify([...L.hiddenKeys(hl, 'al:1')]) === '["1:5"]' && JSON.stringify([...L.hiddenKeys(hl, 'tt9')]) === '["2:3"]' && !L.hiddenKeys(hl, 'al:10').size);
  ok('hidden: shown again; twice hidden kept once', L.withHidden(hl, 'al:1', 1, 5, false).length === 1 && L.withHidden(hl, 'al:1', 1, 5, true).length === 2);
  const P = { on: true, thumb: true, title: false, desc: true, skipNext: true };
  ok('mask: off → clear', !L.masked(L.spoilerMaskFor({ ...P, on: false }, { watched: false, nextUp: false })));
  ok('mask: watched → clear; next up left clear', !L.masked(L.spoilerMaskFor(P, { watched: true, nextUp: false })) && !L.masked(L.spoilerMaskFor(P, { watched: false, nextUp: true })));
  ok('mask: the parts chosen', JSON.stringify(L.spoilerMaskFor(P, { watched: false, nextUp: false })) === '{"thumb":true,"title":false,"desc":true}');
  const pm = L.progressMap([{ pos: 100, duration: 1000, at: 5, anilistId: 1, episode: 2 }, { pos: 500, duration: 1000, at: 9, anilistId: 1, episode: 2 }, { pos: 950, duration: 1000, at: 3, anilistId: 1, episode: 3 }, { pos: 10, duration: 100, at: 1, anilistId: 2, episode: 2 }], (x) => (x.anilistId === 1 ? String(x.episode) : null));
  ok('progress: the latest memory wins; past 90 % watched; another show left out', pm.get('2').ratio === 0.5 && !pm.get('2').watched && pm.get('3').watched && pm.size === 2, [...pm]);
  ok('ago: minutes (at least one), hours, days', JSON.stringify([L.agoUnit(5e3), L.agoUnit(2 * 36e5), L.agoUnit(3 * 864e5)]) === '[{"unit":"min","n":1},{"unit":"h","n":2},{"unit":"d","n":3}]');
  ok('scroll target: never the first', L.scrollTarget(1, 1) === null && L.scrollTarget(104, 1) === 104 && L.scrollTarget(null, 1) === null);
}

// ---------- the pages ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAGklEQVR4nGNkYPjPQApgIkn1qIZRDaMahqMGAKpEARGVWzLnAAAAAElFTkSuQmCC', 'base64');
const ID = 7301; const PRE = 7300; const SEQ = 7302;
const rel = (relationType, id, title) => ({ relationType, node: { id, title: { userPreferred: title, romaji: title }, format: 'TV' } });
// (A long made-up show: 120 episodes, watched to 103; its first and third seasons around it.)
const SHOW = (id) => {
  const base = { idMal: null, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', season: 'FALL', genres: ['Drama'], averageScore: 70, popularity: 10, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, nextAiringEpisode: null, duration: 24, description: 'Made up.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [] };
  if (id === PRE) return { ...base, id, title: { romaji: 'Paper Harbor', english: 'Paper Harbor', userPreferred: 'Paper Harbor' }, episodes: 12, seasonYear: 2022, relations: { edges: [rel('SEQUEL', ID, 'Paper Harbor II')] }, mediaListEntry: null };
  if (id === SEQ) return { ...base, id, title: { romaji: 'Paper Harbor III', english: 'Paper Harbor III', userPreferred: 'Paper Harbor III' }, episodes: 12, seasonYear: 2026, relations: { edges: [rel('PREQUEL', ID, 'Paper Harbor II')] }, mediaListEntry: null };
  return { ...base, id, title: { romaji: 'Paper Harbor II', english: 'Paper Harbor II', userPreferred: 'Paper Harbor II' }, episodes: 120, seasonYear: 2024, relations: { edges: [rel('PREQUEL', PRE, 'Paper Harbor'), rel('SEQUEL', SEQ, 'Paper Harbor III'), { relationType: 'SIDE_STORY', node: { id: 7399, title: { userPreferred: 'Paper Harbor: Shore Leave' }, format: 'MOVIE' } }] }, mediaListEntry: { id: 9, status: 'CURRENT', progress: 103, score: 0 } };
};
const ART = (BASE) => ({ episodes: { 3: { image: `${BASE}/img.png`, title: { en: 'Smoke Signals' }, runtime: 24 }, 104: { image: `${BASE}/img.png`, title: { en: 'The Lighthouse Keeper' }, runtime: 24 }, 106: { image: `${BASE}/img.png`, title: { en: 'Low Tide' }, runtime: 24 } } });
const SERIES = { id: 'tt7700001', imdb_id: 'tt7700001', type: 'series', name: 'Glass Orchard', poster: '', releaseInfo: '2021–', imdbRating: '7.9', genres: ['Drama'], description: 'A made-up orchard.',
  videos: Array.from({ length: 8 }, (_, i) => ({ id: `tt7700001:1:${i + 1}`, season: 1, episode: i + 1, name: ['Seedling', 'Graft', 'First Frost', 'Pruning', 'Blossom', 'Bees', 'Hail', 'Harvest'][i], overview: `The orchard in week ${i + 1}.`, thumbnail: 'https://pics.example.invalid/e.png', released: `2021-01-0${i + 1}T00:00:00.000Z` }))
    .concat([{ id: 'tt7700001:2:1', season: 2, episode: 1, name: 'Dawn Orchard', overview: 'Spring again.', released: '2022-01-01T00:00:00.000Z' }]) };

(async () => {
  web.listen(0); const BASE = `http://127.0.0.1:${web.address().port}`;
  fs.writeFileSync(path.join(DIST, 'img.png'), PNG);
  const br = await chromium.launch();
  const now = Date.now();
  const mk = async (viewport, phone, extra = {}, mem = {}, tvSeen = {}) => {
    const ctx = await br.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark', ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
      const u = r.request().url();
      if (/pics\.example\.invalid/.test(u)) return r.fulfill({ contentType: 'image/png', body: PNG });
      if (/v3-cinemeta\.strem\.io/.test(u)) return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { meta: SERIES } });
      return r.fulfill({ status: 404, body: '' });
    });
    await p.exposeFunction('__http', (o) => {
      if (/graphql\.anilist\.co/.test(o.url)) {
        const b = JSON.parse(o.body || '{}'); const q = b.query || ''; const v = b.variables || {};
        if (/Media\(id/.test(q)) return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: SHOW(v.id ?? ID) } }) };
        const ids = v.ids ?? [ID]; return { status: 200, headers: {}, body: JSON.stringify({ data: { Page: { pageInfo: { hasNextPage: false }, media: ids.map(SHOW) }, MediaListCollection: { lists: [] } } }) };
      }
      if (/v3-cinemeta\.strem\.io/.test(o.url)) return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ meta: SERIES }) };
      if (new RegExp(`mappings\\?anilist_id=${ID}\\b`).test(o.url)) return { status: 200, headers: {}, body: JSON.stringify(ART(BASE)) };
      return { status: 404, headers: {}, body: '' };
    });
    await p.addInitScript(([lang, extra, mem, tvSeen]) => {
      if (location.protocol !== 'http:' || localStorage.getItem('kt.settings')) return;
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime', 'tv'], uiMode: 'dark', playerWith: 'app', ...extra }));
      localStorage.setItem('kt.anilist.token', 'MADE-UP'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'Test Viewer', scoreFormat: 'POINT_10' }));
      localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.memory', JSON.stringify(mem)); localStorage.setItem('kt.tv.seen', JSON.stringify(tvSeen));
      const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), httpRequest: async (o) => window.__http(o), listDir: async () => ({ exists: false, entries: [] }), filesList: async () => ({ exists: false, entries: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }) };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
    }, [LANG, extra, mem, tvSeen]);
    return p;
  };
  const settle = (p, fn, ms = 8000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const shot = async (p, n) => { if (!SHOTS) return; await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `${n}-${LANG}.png`) }); };
  const inView = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).catch(() => false);
  const eps = (p) => p.$$eval('.ep-row', (els) => els.map((e) => Number(e.dataset.ep)));
  const MEM = { a104: { pos: 605, duration: 1440, at: now - 2 * 36e5, anilistId: ID, episode: 104 }, a103: { pos: 1400, duration: 1440, watched: true, at: now - 3 * 864e5, anilistId: ID, episode: 103 },
    t6: { pos: 300, duration: 1200, at: now - 5 * 6e4, imdbId: SERIES.id, season: 1, episode: 6 } };
  const SEEN = Object.fromEntries([1, 2, 3, 4, 5].map((e) => [`${SERIES.id}:1:${e}`, now - 864e5]));

  for (const [vp, phone, name] of [[{ width: 390, height: 844 }, true, 'phone390'], [{ width: 1258, height: 860 }, false, 'pc1258']]) {
    // ===== the anime page =====
    const p = await mk(vp, phone, {}, MEM);
    await p.goto(`${BASE}/#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="104"]', { timeout: 20000 });
    ok(`${name}: opened on the next episode's page (101–120)`, JSON.stringify((await eps(p)).slice(0, 2)) === '[101,102]', (await eps(p)).slice(0, 3));
    await p.waitForTimeout(700); ok(`${name}: no jump by itself: the page at its top, the button names the next episode (104)`, await p.evaluate(() => document.querySelector('.view > .body').scrollTop === 0) && /104/.test(digits(await p.textContent('.tv-watch-main'))), await p.textContent('.tv-watch-main'));
    ok(`${name}: the season strip: a bar for each episode shown (101–120), 103 seen, 104 next and in part`, await p.$$eval('.ep-strip-bars > i', (e) => e.length === 20 && e.slice(0, 3).every((x) => x.classList.contains('seen')) && e[3].classList.contains('next') && e[3].classList.contains('part')), await p.$$eval('.ep-strip-bars > i', (e) => e.map((x) => x.className).join('|')).catch(() => ''));
    { const b = await (await p.$('.ep-strip-bars > i:nth-child(18)')).boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); ok(`${name}: a tap on its 18th bar brings episode 118`, await settle(p, () => { const r = document.querySelector('.ep-row[data-ep="118"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, 4000)); }
    ok(`${name}: 104's watched share — a bar on its picture, «42% watched · 2 h ago»`, await settle(p, () => /42/.test(document.querySelector('.ep-row[data-ep="104"] .ep-watch i')?.style.width ?? '')) && /42.*·/.test(digits(await p.$eval('.ep-row[data-ep="104"] .ep-when', (e) => e.textContent))), await p.$eval('.ep-row[data-ep="104"] .ep-when', (e) => e.textContent).catch(() => ''));
    ok(`${name}: 103 «Watched 3 d ago»`, /3/.test(digits(await p.$eval('.ep-row[data-ep="103"] .ep-when', (e) => e.textContent))) && !(await p.$('.ep-row[data-ep="103"] .ep-watch')));
    await settle(p, () => !!document.querySelector('.ep-season-pick'), 8000); await p.click('.ep-season-pick'); await p.waitForSelector('.sheet .dest-list .dest-row');
    { const seas = await p.$$eval('.sheet .dest-list .dest-row', (e) => e.map((x) => (x.classList.contains('on') ? '*' : ''))); ok(`${name}: the other seasons in the list's heading, this one (the second) marked, the film left out`, seas.join('|') === '|*|', seas); }
    await p.keyboard.press('Escape'); await settle(p, () => !document.querySelector('.sheet'), 3000);
    await shot(p, `anime-${name}`);
    if (SHOTS) { await p.$eval('.anime-episodes', (e) => e.scrollIntoView({ block: 'start' })); await shot(p, `anime-tools-${name}`); }
    // (The search: every episode, past the hundred-episode pages; the range picker gone while it is on.)
    await p.click('.ep-search-btn'); await p.fill('.ep-search-in', 'smoke');
    ok(`${name}: search by title finds 3 (on page 1), count 1, range picker gone`, await settle(p, () => [...document.querySelectorAll('.ep-row')].map((e) => e.dataset.ep).join() === '3') && digits(await p.$eval('.ep-search-n', (e) => e.textContent)).replace(/\D/g, '') === '1' && !(await p.$('.ep-range-pick')));
    ok(`${name}: the search box kept its focus through the redraw`, await p.evaluate(() => document.activeElement?.classList.contains('ep-search-in')));
    await p.fill('.ep-search-in', '11');
    ok(`${name}: search by number crosses the pages (11, 110–119)`, await settle(p, () => document.querySelectorAll('.ep-row').length === 11) && (await eps(p))[0] === 11 && (await eps(p))[10] === 119, await eps(p));
    await shot(p, `anime-search-${name}`);
    await p.click('.ep-search .icon-btn');
    ok(`${name}: cleared → the page back`, await settle(p, () => document.querySelectorAll('.ep-row').length === 20 && !!document.querySelector('.ep-range-pick')));
    // (Newest first: the rows turned round; kept in the settings.)
    const choice = async (pg, sel) => { await pg.click('.ep-filter-btn'); await pg.waitForSelector(`.ep-filter-sheet ${sel}`); await pg.click(`.ep-filter-sheet ${sel}`); if (await pg.$('.ep-filter-sheet')) await pg.keyboard.press('Escape'); await settle(pg, () => !document.querySelector('.ep-filter-sheet'), 3000); };
    const NEW = '[data-act="sort"] [data-v="newest"]', OLD = '[data-act="sort"] [data-v="oldest"]', HID = '.ep-hidden-sw';
    await choice(p, NEW);
    ok(`${name}: newest first — 120 on top, kept, the choices' button lit`, await settle(p, () => document.querySelector('.ep-row')?.dataset.ep === '120' && document.querySelector('.ep-filter-btn').classList.contains('on')) && await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).epSort === 'newest'));
    await choice(p, OLD);
    ok(`${name}: oldest first again`, await settle(p, () => document.querySelector('.ep-row')?.dataset.ep === '101'));
    // (Hidden from its menu; «Hidden (1)» shows it dimmed; shown again.)
    await p.click('.ep-row[data-ep="105"] .ep-actions button[data-icon="more"]:not(.ep-note-btn)'); await p.waitForSelector('.ep-menu [data-act="eyeOff"]'); await p.click('.ep-menu [data-act="eyeOff"]');
    ok(`${name}: 105 hidden`, await settle(p, () => !document.querySelector('.ep-row[data-ep="105"]')));
    await choice(p, HID);
    ok(`${name}: the hidden one shown dimmed on request`, await settle(p, () => document.querySelector('.ep-row[data-ep="105"]')?.classList.contains('hidden-ep')));
    await p.click('.ep-row[data-ep="105"] .ep-actions button[data-icon="more"]:not(.ep-note-btn)'); await p.waitForSelector('.ep-menu [data-act="eye"]'); await p.click('.ep-menu [data-act="eye"]');
    ok(`${name}: shown again`, await settle(p, () => !document.querySelector('.ep-row[data-ep="105"]')?.classList.contains('hidden-ep')));
    // (A random episode: unwatched (past 103), not hidden; its row shown and its sheet opened.)
    await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('kt.hiddenEps.v1') || '[]'); localStorage.setItem('kt.hiddenEps.v1', JSON.stringify([...l, ...Array.from({ length: 16 }, (_, i) => `al:7301|1|${105 + i}`)])); });
    await choice(p, NEW); await choice(p, OLD);   // (a redraw with the new hidden ones)
    await p.click('.ep-filter-btn'); await p.click('.ep-filter-sheet .ep-random');
    ok(`${name}: random → the only unwatched, not hidden one (104), its sheet open`, await settle(p, () => !!document.querySelector('.ep-sheet')) && /104/.test(digits(await p.$eval('.ep-sheet', (e) => e.textContent))));
    ok(`${name}: no page errors (anime)`, !p.errors.length, p.errors);
    await p.context().close();

    // ===== spoilers by parts (anime): pictures on, titles off, the next one clear; a tap reveals =====
    const q = await mk(vp, phone, { animeHideSpoilers: true, spoilerParts: { title: false, skipNext: true } });
    await q.goto(`${BASE}/#/anime/${ID}`); await q.waitForSelector('.ep-row[data-ep="106"]', { timeout: 20000 });
    const m = await q.$$eval('.ep-row', (els) => Object.fromEntries(els.map((e) => [e.dataset.ep, `${e.classList.contains('spoil-thumb') ? 'T' : ''}${e.classList.contains('spoil-title') ? 'N' : ''}`])));
    ok(`${name}: spoilers — 103 clear (watched), 104 clear (next up), 106 picture only`, m['103'] === '' && m['104'] === '' && m['106'] === 'T', m);
    // (Waited for, not read once: a late redraw — fillers, seasons, progress — puts in a fresh row whose picture comes a moment later.)
    ok(`${name}: the picture blurred, the title not`, await settle(q, () => { const e = document.querySelector('.ep-row[data-ep="106"]'); const img = e?.querySelector('.ep-pic img'); return !!img && /blur/.test(getComputedStyle(img).filter) && !/blur/.test(getComputedStyle(e.querySelector('.ep-name')).filter); }, 6000));
    if (phone) { await q.tap('.ep-row[data-ep="106"] .ep-pic'); ok(`${name}: a tap on the picture shows it (no sheet)`, await settle(q, () => document.querySelector('.ep-row[data-ep="106"]')?.classList.contains('revealed')) && !(await q.$('.ep-sheet'))); }
    ok(`${name}: no page errors (spoilers)`, !q.errors.length, q.errors);
    await q.context().close();

    // ===== the series page =====
    const r = await mk(vp, phone, { animeHideSpoilers: true }, MEM, SEEN);
    await r.goto(`${BASE}/#/tv/series/${SERIES.id}`); await r.waitForSelector('.ep-row[data-se="1:8"]', { timeout: 20000 }).catch(async (e) => { console.log('series page:', (await r.textContent('body')).slice(0, 300), r.errors); throw e; });
    ok(`${name}: series — no jump, the button names S1 E6 and its strip has it next`, /S1 E6/.test(digits(await r.textContent('.tv-watch-main'))) && await r.evaluate(() => document.querySelector('.view > .body').scrollTop === 0 && document.querySelectorAll('.ep-strip-bars > i')[5].classList.contains('next')), await r.textContent('.tv-watch-main'));
    ok(`${name}: series — S1E6 «25% watched · 5 min ago», its bar`, /25/.test(digits(await r.$eval('.ep-row[data-se="1:6"] .ep-seen-when', (e) => e.textContent).catch(() => ''))) && !!(await r.$('.ep-row[data-se="1:6"] .ep-watch')), await r.$eval('.ep-row[data-se="1:6"]', (e) => e.textContent));
    ok(`${name}: series — S1E5 «Watched 1 d ago»`, /1/.test(digits(await r.$eval('.ep-row[data-se="1:5"] .ep-seen-when', (e) => e.textContent).catch(() => ''))));
    const sm = await r.$$eval('.ep-row', (els) => Object.fromEntries(els.map((e) => [e.dataset.se, `${e.classList.contains('spoil-thumb') ? 'T' : ''}${e.classList.contains('spoil-title') ? 'N' : ''}`])));
    ok(`${name}: series — spoilers: watched clear, unwatched masked (picture, title)`, sm['1:5'] === '' && sm['1:7'] === 'TN' && sm['1:6'] === 'TN', sm);
    await shot(r, `series-${name}`);
    await r.click('.ep-row[data-se="1:7"] .ep-title');
    await r.waitForSelector('.ep-sheet .ep-overview');
    ok(`${name}: series — the sheet keeps the title and summary back`, await r.$eval('.ep-sheet', (e) => !/Hail/.test(e.querySelector('b').textContent) && e.querySelector('.ep-overview').classList.contains('spoil-text') && !e.querySelector('.ep-sheet-head img')));
    await shot(r, `series-sheet-${name}`);
    await r.click('.ep-sheet .ep-overview');
    ok(`${name}: series — a tap shows the summary`, await settle(r, () => !document.querySelector('.ep-sheet .ep-overview').classList.contains('spoil-text')));
    await r.keyboard.press('Escape'); await settle(r, () => !document.querySelector('.ep-sheet'), 3000);
    // (The search: every season at once.)
    await r.click('.ep-search-btn'); await r.fill('.ep-search-in', 'dawn');
    ok(`${name}: series — search finds S2E1 from season 1's page, the season told`, await settle(r, () => [...document.querySelectorAll('.ep-row')].map((e) => e.dataset.se).join() === '2:1') && /S2/.test(digits(await r.$eval('.ep-row .ep-title', (e) => e.textContent))));
    await r.fill('.ep-search-in', '');
    ok(`${name}: series — cleared`, await settle(r, () => document.querySelectorAll('.ep-row').length === 8));
    await choice(r, NEW);
    ok(`${name}: series — newest first`, await settle(r, () => document.querySelector('.ep-row')?.dataset.se === '1:8'));
    await choice(r, OLD);
    // (Hidden from the held menu; shown on request.)
    await r.click('.ep-row[data-se="1:3"] .ep-title', { button: 'right' }); await r.waitForSelector('.ep-menu .dest-row');
    await r.locator('.ep-menu .dest-row').filter({ hasText: LANG === 'ar' ? 'إخفاء الحلقة' : 'Hide episode' }).click();
    ok(`${name}: series — S1E3 hidden`, await settle(r, () => !document.querySelector('.ep-row[data-se="1:3"]')));
    await choice(r, HID);
    ok(`${name}: series — shown dimmed on request`, await settle(r, () => document.querySelector('.ep-row[data-se="1:3"]')?.classList.contains('hidden-ep')));
    ok(`${name}: no page errors (series)`, !r.errors.length, r.errors);
    await r.context().close();
  }
  // (The settings: the spoiler parts shown while «Hide spoilers» is on; the list opened at the next episode.)
  {
    const s = await mk({ width: 390, height: 844 }, true, {});
    await s.goto(`${BASE}/#/settings/anime`); await s.waitForSelector('.spoiler-parts', { state: 'attached', timeout: 15000 });
    ok('settings: the parts hidden while «Hide spoilers» is off', await s.$eval('.spoiler-parts', (e) => e.hidden));
    ok('settings: «Open lists at the next episode» off until it is turned on', !(await s.$eval('.ep-autoscroll-sw', (e) => e.checked)));
    await s.evaluate(() => { const lab = document.querySelector('.spoiler-parts').previousElementSibling; lab.querySelector('input').click(); });
    ok('settings: turned on → the parts shown', await settle(s, () => !document.querySelector('.spoiler-parts').hidden));
    await s.click('.spoiler-parts input[data-part="title"]');
    ok('settings: titles off kept', await s.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).spoilerParts?.title === false));
    if (SHOTS) { await s.$eval('.spoiler-parts', (e) => e.scrollIntoView({ block: 'center' })); await shot(s, 'settings-phone390'); }
    ok('no page errors (settings)', !s.errors.length, s.errors);
    await s.context().close();
  }
  await br.close(); web.close(); fs.rmSync(path.join(DIST, 'img.png'), { force: true });
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
