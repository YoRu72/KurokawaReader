// node tests/epmenu.cjs en|ar [--shots dir] (EPMENU): a show's episode downloads in ONE button and its menu
// (src/views/epDownloadsMenu.ts), on an anime's page and a series' page, on a computer (1280×720, a menu under the
// button) and a phone (360×800, a sheet); the desktop bridge faked with downloads in each state, AniList and the
// catalogue stubbed, nothing reaching the network. Checked: the old loose buttons gone (no «Download episodes»,
// «Download the missing ones», «Download season», no bell); «Download this season» counting what is still to fetch
// (anime: the missing aired episodes; TV: the aired ones with no download or a failed one), off and «Season
// downloaded» when nothing is; «Only unwatched (n)» only when fewer; «Choose episodes…» opens the adding sheet;
// the season row opens the «Download season» sheet (anime) or hands each episode to the download, two at a time (TV);
// «Download new episodes» a switch (role=switch) that saves the rule or the follow, the button then in the accent's
// tone and «Schedule & options» offered; Arabic mirrored (the menu flush with the button's inline end); a phone's
// rings shown and ≥ 40 px, the titles keeping their room. Screenshots of each page's episodes, the menu closed and open.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
// (A series: season 1's six episodes, one per ring state — idle, waiting, running, paused, done, failed — and an
// episode not out yet; the first seen.)
const NAMES = ['Idle', 'Waiting', 'Running', 'Paused', 'Done', 'Failed'];
const SERIES = { id: 'tt1234567', imdb_id: 'tt1234567', type: 'series', name: 'Night Shift', poster: '', releaseInfo: '2020–', genres: ['Drama'], description: 'A hospital at night.',
  videos: NAMES.map((n, i) => ({ id: `tt1234567:1:${i + 1}`, season: 1, episode: i + 1, name: n, released: `2020-01-0${i + 1}T00:00:00.000Z` })).concat([{ id: 'tt1234567:1:7', season: 1, episode: 7, name: 'Later', released: '2099-01-01T00:00:00.000Z' }]) };
const TV_STATES = [null, 'queued', 'downloading', 'paused', 'done', 'failed'];
// (An anime airing: 12 episodes, 8 out, 6 watched; 1 downloaded, 2 at 40 %, 3 paused, 4 waiting; 5–8 missing.)
const ID = 6262;
const MEDIA = { id: ID, idMal: null, title: { romaji: 'Lantern Keeper', english: 'Lantern Keeper', native: '灯守', userPreferred: 'Lantern Keeper' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'RELEASING', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Drama'], averageScore: 80, popularity: 10, isAdult: false,
  siteUrl: `https://anilist.co/anime/${ID}`, nextAiringEpisode: { episode: 9, airingAt: Math.floor(Date.now() / 1000) + 3 * 86400 }, duration: 24, description: 'A stand-in.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, mediaListEntry: { id: 9, status: 'CURRENT', progress: 6, score: 0 } };
const AN_STATES = { 1: ['done', 5, 5], 2: ['downloading', 40, 100], 3: ['paused', 30, 100], 4: ['queued', 0, 100] };
const STREAM = (e) => ({ streams: [{ name: 'Torrentio\n1080p', title: `Night.Shift.S01E0${e}.1080p.WEB.x264\n👤 12 💾 1.2 GB`, infoHash: String(e).repeat(40).slice(0, 40), fileIdx: 0, behaviorHints: { filename: `Night.Shift.S01E0${e}.1080p.mkv` } }] });

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no dist (npm run build first)'); process.exit(1); }
  web.listen(0); const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch();
  const page = async (vp, phone) => {
    const ctx = await br.newContext({ viewport: vp, colorScheme: 'dark', ...(phone ? { isMobile: true, hasTouch: true } : {}) }); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    p.streamAsks = 0;
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const u = r.request().url(); if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (/graphql\.anilist\.co/.test(u)) { const q = JSON.parse(r.request().postData() || '{}').query || ''; return r.fulfill({ headers: cors, json: /Media\(id/.test(q) ? { data: { Media: MEDIA } } : { data: { Page: { pageInfo: { hasNextPage: false }, media: [] }, MediaListCollection: { lists: [] } } } }); }
      if (/v3-cinemeta\.strem\.io/.test(u)) return r.fulfill({ headers: cors, json: { meta: SERIES } });
      const st = /torrentio[^]*\/stream\/series\/tt1234567(?:%3A|:)1(?:%3A|:)(\d+)\.json/.exec(u); if (st) { p.streamAsks++; await new Promise((res) => setTimeout(res, 150)); return r.fulfill({ headers: cors, json: STREAM(Number(st[1])) }); }
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    await p.addInitScript(([lang, TV_STATES, AN_STATES, ID]) => {
      if (!sessionStorage.getItem('em-seeded')) {
        sessionStorage.setItem('em-seeded', '1');
        localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
        if (lang === 'ar') localStorage.setItem('kr.visual', JSON.stringify({ arDigits: 'eastern' }));
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['tv', 'anime'], uiMode: 'dark', animeQuality: '1080' }));
        localStorage.setItem('kt.tv.seen', JSON.stringify({ 'tt1234567:1:1': Date.now() }));
        localStorage.setItem('kt.anilist.token', 'MADE-UP'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'Test Viewer', scoreFormat: 'POINT_10' }));
      }
      const task = (id, state, done, total, meta, name) => ({ id, kind: 'torrent', name, source: { magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40) }, dir: '/d', state, done, total, downSpeed: state === 'downloading' ? 2e6 : 0, upSpeed: 0, files: [{ index: 0, path: name, size: total, done, priority: 1 }], addedAt: Date.now() - 6e4, meta });
      const all = sessionStorage.getItem('em-all') === '1'; const tasks = TV_STATES.map((s0, i) => [all && (!s0 || s0 === 'failed') ? 'done' : s0, i]).map(([s, i]) => (s ? task('t' + (i + 1), s, s === 'done' ? 100 : 42, 100, { imdbId: 'tt1234567', title: 'Night Shift', season: 1, episode: i + 1 }, `Night.Shift.S01E0${i + 1}.mkv`) : null)).filter(Boolean);
      for (const [e, [s, d, tot]] of Object.entries(AN_STATES)) tasks.push(task('a' + e, s, d, tot, { anilistId: ID, episode: Number(e), title: 'Lantern Keeper' }, `[Made Up] Lantern Keeper - 0${e} [1080p].mkv`));
      window.__added = []; window.__resumed = [];
      const api = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => tasks, add: async (o) => { window.__added.push(o); return { id: 'n' + window.__added.length, name: 'x', state: 'metadata', done: 0, total: 0, files: [], ...o }; }, resume: async (id) => { window.__resumed.push(id); }, defaultDir: async () => '/d', onTasks: (cb) => { cb(tasks); return () => {}; }, siblings: async () => [], ffprobe: async () => ({ streams: [] }) };
      window.kurokawaTools = new Proxy(api, { get: (t, x) => (x in t ? t[x] : x === 'then' || x === 'http' ? undefined : /^on[A-Z]/.test(String(x)) ? () => () => {} : async () => undefined) });
    }, [LANG, TV_STATES, AN_STATES, ID]);
    return p;
  };
  const settle = (p, fn, ms = 15000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const clean = (p) => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim, .toast').forEach((e) => e.remove()));
  const shot = async (p, n) => { if (!SHOTS) return; await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `epmenu-${n}-${LANG}.png`) }); };
  const menuRows = (p) => p.$$eval('.ep-menu-dl .menu-card > :is(button, label)', (r) => r.map((x) => ({ cls: x.className.replace(/\s*dest-row\s*/, ' ').trim(), text: x.innerText.replace(/\s+/g, ' ').trim(), off: !!x.disabled, sw: x.querySelector('[role=switch]')?.checked ?? null })));
  // (How many episodes a choice says, its size after the dot aside; Arabic says one in words.)
  const count = (s) => { const c = digits(s.split(' · ')[0]); return Number(/\d+/.exec(c)?.[0] ?? (/واحدة/.test(c) ? 1 : 0)); };
  // (The adding sheet's choices: which, how many episodes it would fetch, whether it is the one chosen.)
  const adding = async (p) => { await settle(p, () => !!document.querySelector('.sheet.stg-add .stg-opt'), 8000); return (await p.$$eval('.sheet.stg-add .stg-opt', (e) => e.map((x) => [x.dataset.kind, x.querySelector('.c').textContent, x.getAttribute('aria-checked') === 'true']))).map(([k, c, on]) => [k, count(c), on]); };
  const open = async (p) => { await clean(p); await p.click('.ep-dl-menu'); return settle(p, () => !!document.querySelector('.sheet.ep-menu-dl .dest-row'), 4000); };

  for (const [kind, vp, phone] of [['pc', { width: 1280, height: 720 }, false], ['phone', { width: 360, height: 800 }, true]]) {
    const tag = `${kind} ${LANG}`;
    // ---------- The anime ----------
    let p = await page(vp, phone);
    await p.goto(`${BASE}/#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="8"]', { timeout: 30000 });
    await settle(p, () => document.querySelector('.ep-row[data-ep="2"]')?.dataset.state === 'downloading');
    const old = await p.$$eval('.anime-episodes button', (b) => b.filter((x) => /ep-get-missing|ep-season-dl/.test(x.className) || x.closest('.ep-main-actions') || (x.querySelector('svg') && x.dataset.icon === 'bell')).length);
    ok(`${tag} anime: the old loose buttons gone`, old === 0 && !(await p.$('.ep-main-actions')), old);
    ok(`${tag} anime: one «Download» button among the title's actions`, (await p.$$('.tv-actions .ep-dl-menu')).length === 1 && (await p.$$('.ep-dl-menu')).length === 1);
    const rings = await p.$$eval('.ep-row', (r) => r.map((x) => { const b = x.querySelector('.ep-actions > .ep-dl'); const rc = b?.getBoundingClientRect(); return { n: Number(x.dataset.ep), st: b?.dataset.st ?? null, play: !!x.querySelector('.ep-actions > [data-icon=play]'), o: b ? getComputedStyle(b).opacity : null, w: rc?.width ?? 0, h: rc?.height ?? 0, right: rc ? Math.max(rc.right, innerWidth - rc.left) : 0, title: x.querySelector('.ep-text').getBoundingClientRect().width }; }));
    const by = Object.fromEntries(rings.map((x) => [x.n, x]));
    ok(`${tag} anime: rows' rings — 1 Play, 2 downloading, 3 paused, 4 waiting, 5–8 idle`, by[1].play && !by[1].st && by[2].st === 'downloading' && by[3].st === 'paused' && by[4].st === 'queued' && [5, 6, 7, 8].every((n) => by[n].st === 'none'), rings.slice(0, 8));
    ok(`${tag} anime: no ring on an episode not out yet`, [9, 10, 11, 12].every((n) => !by[n].st), rings.slice(8));
    ok(`${tag} anime: 40 % in the ring`, digits(await p.$eval('.ep-row[data-ep="2"] .ep-dl-pct', (e) => e.textContent)) === '40');
    if (phone) {
      ok(`${tag} anime: every ring shown (no hover on a phone), ≥ 40 px, inside the screen`, rings.filter((x) => x.st).every((x) => x.o === '1' && x.w >= 40 && x.h >= 40 && x.right <= 360), rings.filter((x) => x.st));
      ok(`${tag} anime: the titles keep their room (≥ 110 px)`, rings.every((x) => x.title >= 110), rings.map((x) => x.title));
    }
    await p.$eval('.anime-episodes', (e) => e.scrollIntoView({ block: 'start' })); await shot(p, `anime-${kind}-closed`);
    ok(`${tag} anime: the button says the menu is closed`, await p.$eval('.ep-dl-menu', (b) => b.getAttribute('aria-expanded') === 'false' && b.getAttribute('aria-haspopup') === 'menu'));
    ok(`${tag} anime: the menu opens`, await open(p));
    // (Measured once it has grown in: a computer's menu opens from a little smaller.)
    await p.waitForFunction(() => document.querySelector('.ep-menu-dl')?.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => undefined);
    let rows = await menuRows(p);
    ok(`${tag} anime: season (4 episodes), only unwatched (2), choose, a whole release, new episodes (off)`, rows.length === 5 && /ep-menu-season/.test(rows[0].cls) && /4/.test(digits(rows[0].text)) && !rows[0].off && /ep-menu-unwatched/.test(rows[1].cls) && /2/.test(digits(rows[1].text)) && /ep-menu-choose/.test(rows[2].cls) && /ep-menu-release/.test(rows[3].cls) && /ep-menu-auto/.test(rows[4].cls) && rows[4].sw === false, rows);
    ok(`${tag} anime: «Download new episodes» is a switch`, await p.$$eval('.ep-menu-dl [role=switch]', (s) => s.length === 1 && s[0].type === 'checkbox'));
    // (Laid-out height: the menu still grows from 96 % as it opens, and a computer's rows are 40 px sharp.)
    ok(`${tag} anime: menu rows ≥ 40 px`, await p.$$eval('.ep-menu-dl .menu-card > :is(button, label)', (r) => r.every((x) => x.offsetHeight >= 40)));
    if (!phone) {
      const g = await p.evaluate(() => { const m = document.querySelector('.sheet.ep-menu-dl').getBoundingClientRect(); const b = document.querySelector('.ep-dl-menu').getBoundingClientRect(); return { menu: !!document.querySelector('.sheet.ep-menu-dl.as-menu'), below: m.top >= b.bottom - 1, end: document.documentElement.dir === 'rtl' ? Math.abs(m.left - b.left) : Math.abs(m.right - b.right) }; });
      ok(`${tag} anime: a menu under the button, flush with its inline end`, g.menu && g.below && g.end <= 9, g);
    }
    await shot(p, `anime-${kind}-open`);
    // (Choose → the adding sheet: the next unwatched, a range from it, the unwatched, all — what is here never counted.
    // The range goes on to its releases, shown before anything is added.)
    await p.click('.ep-menu-choose'); let add = await adding(p);
    ok(`${tag} anime: «Choose episodes…» → episode 7, a range, the 2 unwatched, all 4 missing`, JSON.stringify(add) === '[["one",1,true],["part",2,false],["new",2,false],["all",4,false]]', add);
    await p.click('.stg-add .stg-opt[data-kind=part]'); const span = await p.$$eval('.stg-add .stg-nums input', (e) => e.filter((x) => x.offsetParent).map((x) => x.value));
    ok(`${tag} anime: …the range is asked from episode 7 to 8`, JSON.stringify(span.map((x) => Number(digits(x)))) === '[7,8]', span);
    await p.click('.stg-add .btn.primary'); const planned = await settle(p, () => document.querySelectorAll('.sheet .range-log .range-row').length === 2, 20000);
    ok(`${tag} anime: …and its releases are looked for, nothing added unasked`, planned && !(await p.$('.stg-add')) && JSON.stringify(await p.$$eval('.sheet .range-log .range-row > b', (e) => e.map((x) => x.textContent)).then((x) => x.map((y) => Number(digits(y))))) === '[7,8]' && (await p.evaluate(() => window.__added.length)) === 0, await p.evaluate(() => [...document.querySelectorAll('.sheet')].map((x) => x.innerText.slice(0, 200))));
    await open(p); await p.click('.ep-menu-unwatched'); ok(`${tag} anime: «Only unwatched» → 7 to 8, the missing only`, await settle(p, () => !!document.querySelector('.sheet .num-row input'), 4000) && JSON.stringify(await p.$$eval('.sheet .num-row input', (e) => e.map((x) => Number(x.value)))) === '[7,8]');
    await open(p); await p.click('.ep-menu-season'); ok(`${tag} anime: «Download this season» opens the «Download season» sheet`, await settle(p, () => !!document.querySelector('.sheet.sp-sheet'), 8000));
    // (The switch: the rule saved, the button in the accent's tone, the options offered.)
    await open(p); await p.click('.ep-menu-auto [role=switch]');
    ok(`${tag} anime: the switch on → the rule saved, the button toned`, await settle(p, (id) => { try { return JSON.parse(localStorage.getItem('kt.settings')).animeAuto?.some((r) => r.anilistId === id && r.enabled) || Object.keys(localStorage).some((k) => /auto/i.test(k) && (localStorage.getItem(k) || '').includes(String(id))); } catch { return false; } }, 4000, ID) && await settle(p, () => document.querySelector('.ep-dl-menu')?.classList.contains('on'), 4000));
    await open(p); rows = await menuRows(p);
    ok(`${tag} anime: then on, «Schedule & options» offered`, rows.some((r) => r.sw === true) && /ep-menu-options/.test(rows[rows.length - 1].cls), rows);
    await shot(p, `anime-${kind}-open-auto`);
    await p.click('.ep-menu-options'); ok(`${tag} anime: «Schedule & options» opens the rule's sheet`, await settle(p, () => !!document.querySelector('.sheet .auto-more'), 4000));
    await open(p); await p.click('.ep-menu-auto [role=switch]'); ok(`${tag} anime: the switch off → the button plain again`, await settle(p, () => !document.querySelector('.ep-dl-menu')?.classList.contains('on'), 4000));
    // (A ring's tap: idle → the best release looked for; running → the delete sheet; paused → resumed.)
    await clean(p); await p.click('.ep-row[data-ep="3"] .ep-dl'); ok(`${tag} anime: paused ring → resumed`, await settle(p, () => window.__resumed.includes('a3'), 4000), await p.evaluate(() => window.__resumed));
    await clean(p); await p.click('.ep-row[data-ep="2"] .ep-dl'); ok(`${tag} anime: running ring → the delete sheet`, await settle(p, () => [...document.querySelectorAll('.sheet')].some((s) => s.querySelector('.danger')), 4000));
    ok(`${tag} anime: no page errors`, !p.errors.length, p.errors);
    await p.context().close();

    // ---------- The series ----------
    p = await page(vp, phone);
    await p.goto(`${BASE}/#/tv/series/tt1234567`); await p.waitForSelector('.ep-row .ep-dl', { timeout: 20000 }); await p.waitForTimeout(300);
    ok(`${tag} tv: one «Download» button among the title's actions`, (await p.$$('.tv-actions .ep-dl-menu')).length === 1 && (await p.$$('.ep-dl-menu')).length === 1);
    await p.$eval('.anime-episodes', (e) => e.scrollIntoView({ block: 'start' })); await shot(p, `tv-${kind}-closed`);
    ok(`${tag} tv: the menu opens`, await open(p));
    rows = await menuRows(p);
    ok(`${tag} tv: season (2: idle + failed), only unwatched (1), choose, new episodes (off)`, rows.length === 4 && /ep-menu-season/.test(rows[0].cls) && /2|حلقتان/.test(digits(rows[0].text)) && /ep-menu-unwatched/.test(rows[1].cls) && /1/.test(digits(rows[1].text)) && /ep-menu-choose/.test(rows[2].cls) && /ep-menu-auto/.test(rows[3].cls) && rows[3].sw === false, rows);
    await shot(p, `tv-${kind}-open`);
    // (Choose → the same adding sheet: episode 6, a range (the season), the unwatched, the whole series.)
    await p.click('.ep-menu-choose'); add = await adding(p);
    ok(`${tag} tv: «Choose episodes…» → episode 6, a range, the unwatched, the whole series, nothing added yet`, JSON.stringify(add) === '[["one",1,true],["part",2,false],["new",1,false],["all",2,false]]' && (await p.evaluate(() => window.__added.length)) === 0, add);
    await open(p);
    await p.click('.ep-menu-season');
    ok(`${tag} tv: «Download this season» → episodes 1 and 6 added`, await settle(p, () => window.__added.length === 2, 20000) && JSON.stringify((await p.evaluate(() => window.__added.map((a) => a.meta.episode))).sort()) === '[1,6]', await p.evaluate(() => window.__added.map((a) => a.meta)));
    ok(`${tag} tv: …and said`, await settle(p, () => document.querySelectorAll('.toast').length > 0, 4000));
    await open(p); await p.click('.ep-menu-auto [role=switch]');
    ok(`${tag} tv: the switch on → followed from the episode after the last seen, the button toned`, await settle(p, () => { const f = JSON.parse(localStorage.getItem('kt.settings')).tvFollows ?? []; return f.some((x) => x.id === 'tt1234567' && x.enabled && x.episode === 2); }, 4000) && await settle(p, () => document.querySelector('.ep-dl-menu')?.classList.contains('on'), 4000), await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).tvFollows));
    await open(p); rows = await menuRows(p); ok(`${tag} tv: «Schedule & options» offered`, /ep-menu-options/.test(rows[rows.length - 1].cls), rows);
    await p.click('.ep-menu-options'); ok(`${tag} tv: …opens the follow sheet`, await settle(p, () => [...document.querySelectorAll('.sheet .num-row')].length > 0, 4000));
    await clean(p);
    // (Nothing left to fetch: the row off and «Season downloaded».)
    await p.evaluate(() => sessionStorage.setItem('em-all', '1'));   // (every out episode given a download)
    await p.reload(); await p.waitForSelector('.ep-row .ep-dl'); await p.waitForTimeout(300);
    await open(p); rows = await menuRows(p);
    ok(`${tag} tv: all fetched → «Season downloaded», off; no unwatched row`, rows[0].off && !/\d/.test(digits(rows[0].text).replace(/\s/g, '')) && !rows.some((r) => /unwatched/.test(r.cls)), rows);
    ok(`${tag} tv: no page errors`, !p.errors.length, p.errors);
    await p.context().close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
