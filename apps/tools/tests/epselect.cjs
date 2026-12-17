// node tests/epselect.cjs [en|ar] [--shots <dir>]: several downloaded episodes of a show selected and deleted together,
// on a stubbed phone (360 px) and a PC window, against stand-ins only (a made-up show; nothing reaches the network):
//   «Delete the download» on an episode of a batch offers «Select episodes…», «Only this episode», «The whole download»,
//   in that order (the two deletes together at the foot, this episode's directly above the whole download's), and «Select episodes…» starts the selection with that episode; a hold on the phone starts it too;
//   Ctrl+click on a computer starts it, Shift+click picks a run, Ctrl+A all, Delete asks once («N episodes · size?»);
//   an episode with no downloaded file is dimmed and never picked; Back / Esc / the bar's X leave it; the delete takes
//   exactly the files picked — a batch's files left out in one change and trashed, a single download removed, the whole
//   batch removed when every file of it went — and says it in one line.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 180000).unref();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const ID = 6161;
const MEDIA_AL = { id: ID, idMal: null, title: { romaji: 'Paper Harbor', english: 'Paper Harbor', native: '紙の港', userPreferred: 'Paper Harbor' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 10, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Drama'], averageScore: 70, popularity: 100, isAdult: false, siteUrl: 'https://example.invalid/anime/6161', nextAiringEpisode: null, studios: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, mediaListEntry: { id: 9, status: 'CURRENT', progress: 1, score: 0 } };
// (The batch: episodes 2–6, each its own file, all done.)
const BATCH = Array.from({ length: 5 }, (_, i) => ({ index: i, path: `[Made Up] Paper Harbor (02-06)/[Made Up] Paper Harbor - ${String(i + 2).padStart(2, '0')} [1080p].mkv`, size: 1.1e9, done: 1.1e9, priority: 1 }));

(async () => {
  web.listen(0); const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch();
  const mk = async (viewport, phone) => {
    const ctx = await br.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.exposeFunction('__http', (o) => {
      if (/graphql\.anilist\.co/.test(o.url)) { const q = JSON.parse(o.body || '{}').query || ''; if (/Media\(id/.test(q)) return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: MEDIA_AL } }) }; return { status: 200, headers: {}, body: JSON.stringify({ data: { Page: { pageInfo: { hasNextPage: false }, media: [MEDIA_AL] }, MediaListCollection: { lists: [] } } }) }; }
      return { status: 404, headers: {}, body: '' };
    });
    await p.addInitScript(([lang, ID, BATCH]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('kt.settings')) {
        localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime'], uiMode: 'dark', playerWith: 'app', animeQuality: '1080' }));
        localStorage.setItem('kt.anilist.token', 'MADE-UP'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'Test Viewer', scoreFormat: 'POINT_10' }));
        localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      }
      const D = '/sdcard/Download'; const now = Date.now();
      const one = (id, e, name, state, done, total) => ({ id, kind: 'http', name, source: { url: `https://x/${id}` }, dir: D, state, done, total, downSpeed: state === 'downloading' ? 1e6 : 0, upSpeed: 0, files: [{ index: 0, path: name, size: total, done, priority: 1 }], addedAt: now - 6e4, meta: { anilistId: ID, episode: e, title: 'Paper Harbor' } });
      window.__tasks = [
        one('e1', 1, 'Paper Harbor 01.mkv', 'done', 9e8, 9e8),
        { id: 'b1', kind: 'torrent', name: '[Made Up] Paper Harbor (02-06)', source: { magnet: `magnet:?xt=urn:btih:${'d'.repeat(40)}` }, dir: D, state: 'seeding', done: 5.5e9, total: 5.5e9, downSpeed: 0, upSpeed: 0, files: BATCH.map((f) => ({ ...f })), addedAt: now - 6e4, meta: { anilistId: ID, batch: true, title: 'Paper Harbor' } },
        one('e8', 8, 'Paper Harbor 08.mkv', 'downloading', 2e8, 9e8),
      ];
      window.__calls = []; window.__subs = {};
      const api = {
        addListener: (ev, cb) => { (window.__subs[ev] ??= []).push(cb); return Promise.resolve({ remove() {} }); }, list: async () => ({ tasks: window.__tasks }),
        httpRequest: async (o) => window.__http(o), listDir: async () => ({ exists: false, entries: [] }), filesList: async () => ({ exists: false, entries: [] }), defaultDir: async () => ({ dir: D }),
        setFiles: async (o) => { window.__calls.push(['setFiles', o.id, o.priorities.join('')]); window.__tasks = window.__tasks.map((t) => (t.id === o.id ? { ...t, files: t.files.map((f, i) => ({ ...f, priority: o.priorities[i] })) } : t)); },
        remove: async (o) => { window.__calls.push(['remove', o.id, !!o.deleteFiles]); window.__tasks = window.__tasks.filter((t) => t.id !== o.id); },
        filesTrash: async (o) => { window.__calls.push(['trash', ...o.paths.map((x) => x.split('/').pop())]); return {}; },
      };
      const App = { addListener: (ev, fn) => { if (ev === 'backButton') window.__back = fn; return Promise.resolve({ remove() {} }); }, minimizeApp: () => {}, exitApp: () => {} };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App }, PluginHeaders: [] };
    }, [LANG, ID, BATCH]);
    return p;
  };
  const settle = (p, fn, ms = 8000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const picked = (p) => p.$$eval('.ep-row.picked', (e) => e.map((x) => Number(x.dataset.ep)));
  const digits = (s) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const count = async (p) => Number(digits(await p.$eval('.ep-selbar .grow', (e) => e.textContent)).replace(/\D/g, ''));
  const shot = async (p, n) => { if (!SHOTS) return; await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `epselect-${n}-${LANG}.png`) }); };
  const open = async (p) => { await p.goto(`${BASE}/#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="10"]', { timeout: 20000 }); return settle(p, () => [1, 2, 3, 4, 5, 6].every((n) => document.querySelector(`.ep-row[data-ep="${n}"]`)?.dataset.state === 'downloaded')); };
  const calls = (p) => p.evaluate(() => window.__calls);
  const confirm = async (p) => { await p.waitForSelector('.confirm-sheet'); const title = digits(await p.$eval('.confirm-sheet', (e) => e.textContent)); await shot(p, `confirm-${p.__name}`); await p.click('.confirm-sheet .btn.primary.danger'); return title; };

  // ---------- The phone ----------
  {
    const p = await mk({ width: 360, height: 800 }, true); p.__name = 'phone';
    ok('phone: rows 1–6 downloaded', await open(p));
    // From the delete menu of a batch's episode.
    await p.click('.ep-row[data-ep="3"] .ep-actions button[data-icon="more"]:not(.ep-note-btn)'); await p.click('.ep-menu .dest-row[data-act="trash"]');
    await p.waitForSelector('.sheet .dest-row[data-act="select"]');
    const order = await p.$$eval('.sheet .dest-row[data-act]', (e) => e.map((x) => x.dataset.act).filter((a) => ['file', 'select', 'whole'].includes(a)));
    ok('phone: the delete menu — select episodes, only this episode, the whole download', JSON.stringify(order) === '["select","file","whole"]', order);
    await shot(p, 'menu-phone');
    await p.click('.sheet .dest-row[data-act="select"]');
    ok('phone: «Select episodes…» starts the selection with episode 3', await settle(p, () => document.querySelector('.anime-entry-view.ep-selecting') && !document.querySelector('.ep-selbar').hidden) && JSON.stringify(await picked(p)) === '[3]', await picked(p));
    await p.click('.ep-row[data-ep="5"]'); await p.click('.ep-row[data-ep="7"]'); await p.click('.ep-row[data-ep="8"]');
    ok('phone: a tap picks; no file (7) or still coming (8) never picked', JSON.stringify(await picked(p)) === '[3,5]' && await count(p) === 2, await picked(p));
    ok('phone: those without a file dimmed', await p.$eval('.ep-row[data-ep="7"]', (e) => e.classList.contains('nosel') && Number(getComputedStyle(e).opacity) < 0.6));
    ok('phone: the row\'s buttons put away while selecting', await p.$eval('.ep-row[data-ep="3"] .ep-actions', (e) => getComputedStyle(e).display === 'none'));
    const bar = await p.evaluate(() => { const b = document.querySelector('.ep-selbar'); const r = b.getBoundingClientRect(); const bs = [...b.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); const acts = [...b.querySelectorAll('.ep-sel-acts .btn')].map((x) => x.getBoundingClientRect()); const nav = document.querySelector('.bottom-nav')?.getBoundingClientRect(); return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, minH: Math.min(...bs.map((x) => x.height)), minW: Math.min(...bs.map((x) => x.width)), eq: Math.abs(acts[0].width - acts[1].width) < 1, gap: Math.abs(acts[1].left - acts[0].right) >= 7.5 || Math.abs(acts[0].left - acts[1].right) >= 7.5, aboveNav: !nav || !nav.height || r.bottom <= nav.top + 0.5, del: getComputedStyle(b.querySelector('.ep-sel-acts .btn.danger')).color }; });
    ok('phone: the bar on screen, above the bottom bar, buttons ≥ 48 px, equal, ≥ 8 px apart', bar.inside && bar.aboveNav && bar.minH >= 47.5 && bar.minW >= 47.5 && bar.eq && bar.gap, bar);
    await shot(p, 'select-phone');
    // Back leaves.
    await p.evaluate(() => (window.__back ? window.__back() : window.__ktBack.goBack()));
    ok('phone: Back leaves the selection (still on the show)', await settle(p, () => !document.querySelector('.anime-entry-view.ep-selecting')) && /anime\/6161/.test(await p.evaluate(() => location.hash)) && !(await picked(p)).length);
    // A hold starts it with that episode; a hold on one with no file does not.
    const hold = async (n) => { const b = await p.$eval(`.ep-row[data-ep="${n}"] .ep-text`, (e) => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await p.mouse.move(b.x, b.y); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); await p.waitForTimeout(150); };
    await hold(4);
    ok('phone: a hold starts the selection with episode 4', JSON.stringify(await picked(p)) === '[4]' && await count(p) === 1, await picked(p));
    await p.click('.ep-selbar .ep-sel-acts .btn:not(.danger)');
    ok('phone: «Select all» → 1–6', JSON.stringify(await picked(p)) === '[1,2,3,4,5,6]', await picked(p));
    await p.click('.ep-selbar > .icon-btn');
    ok('phone: the bar\'s X leaves', await settle(p, () => !document.querySelector('.ep-selecting')));
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    // Delete 2, 3 (batch) and 1 (single): one confirmation, one pass.
    await hold(2); await p.click('.ep-row[data-ep="3"]'); await p.click('.ep-row[data-ep="1"]');
    await p.evaluate(() => { window.__calls = []; });
    await p.click('.ep-selbar .btn.danger');
    const title = await confirm(p);
    ok('phone: asked once — «3 episodes · 2.9 GB»', /3/.test(title) && /2[.,]9\s*(GB|غ)/.test(title), title);
    await settle(p, () => window.__calls.length >= 4);
    const c = await calls(p);
    ok('phone: exactly those files — the batch\'s 2 and 3 left out in one change and trashed, episode 1\'s download removed', JSON.stringify(c.filter((x) => x[0] === 'setFiles')) === '[["setFiles","b1","00111"]]' && c.filter((x) => x[0] === 'trash').map((x) => x[1]).sort().join() === '[Made Up] Paper Harbor - 02 [1080p].mkv,[Made Up] Paper Harbor - 03 [1080p].mkv' && JSON.stringify(c.filter((x) => x[0] === 'remove')) === '[["remove","e1",true]]', c);
    const toast = digits(await p.$eval('.toast', (e) => e.textContent).catch(() => ''));
    ok('phone: one line — «3 episodes deleted»', /3/.test(toast) && !(await p.$('.toast.error')), toast);
    ok('phone: the selection left after the delete', await settle(p, () => !document.querySelector('.ep-selecting')));
    ok('phone: no page errors', !p.errors.length, p.errors);
    await p.context().close();
  }
  // ---------- The computer ----------
  {
    const p = await mk({ width: 1280, height: 720 }, false); p.__name = 'pc';
    ok('pc: rows 1–6 downloaded', await open(p));
    await p.click('.ep-row[data-ep="2"] .ep-text');
    ok('pc: a plain click keeps its way (the episode\'s sheet, no selection)', await settle(p, () => !!document.querySelector('.sheet')) && !(await p.$('.ep-selecting')));
    await p.keyboard.press('Escape'); await settle(p, () => !document.querySelector('.sheet'));
    await p.click('.ep-row[data-ep="2"] .ep-text', { modifiers: ['Control'] });
    ok('pc: Ctrl+click starts the selection with episode 2', JSON.stringify(await picked(p)) === '[2]' && !(await p.$('.sheet')), await picked(p));
    await p.click('.ep-row[data-ep="5"] .ep-text', { modifiers: ['Shift'] });
    ok('pc: Shift+click picks the run 2–5', JSON.stringify(await picked(p)) === '[2,3,4,5]', await picked(p));
    await p.click('.ep-row[data-ep="3"] .ep-text', { modifiers: ['Control'] });
    ok('pc: Ctrl+click lets one go', JSON.stringify(await picked(p)) === '[2,4,5]', await picked(p));
    await p.click('.ep-row[data-ep="9"] .ep-text', { modifiers: ['Control'] });
    ok('pc: an episode with no file is not picked', JSON.stringify(await picked(p)) === '[2,4,5]', await picked(p));
    const bar = await p.evaluate(() => { const b = document.querySelector('.ep-selbar'); const bs = [...b.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); const r = b.getBoundingClientRect(); return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, minH: Math.min(...bs.map((x) => x.height)) }; });
    ok('pc: the bar on screen, buttons ≥ 40 px', bar.inside && bar.minH >= 39.5, bar);
    await shot(p, 'select-pc');
    await p.keyboard.press('Escape');
    ok('pc: Esc leaves (still on the show)', await settle(p, () => !document.querySelector('.ep-selecting')) && /anime\/6161/.test(await p.evaluate(() => location.hash)));
    await p.click('.ep-row[data-ep="6"] .ep-text', { modifiers: ['Control'] }); await p.keyboard.press('Control+a');
    ok('pc: Ctrl+A picks every downloaded episode', JSON.stringify(await picked(p)) === '[1,2,3,4,5,6]', await picked(p));
    await p.click('.ep-row[data-ep="1"] .ep-text');
    ok('pc: a plain click while selecting picks (no sheet)', JSON.stringify(await picked(p)) === '[2,3,4,5,6]' && !(await p.$('.sheet:not(.confirm-sheet)')), await picked(p));
    // Every file of the batch: the whole download removed, as «The whole download» does.
    await p.evaluate(() => { window.__calls = []; });
    await p.keyboard.press('Delete');
    const title = await confirm(p);
    ok('pc: Delete asks once — «5 episodes · 5.1 GB»', /5/.test(title) && /5[.,]1\s*(GB|غ)/.test(title), title);
    await settle(p, () => window.__calls.length >= 1);
    await p.waitForTimeout(300);
    const c = await calls(p);
    ok('pc: every file of the batch picked → the whole download removed, nothing else', JSON.stringify(c) === '[["remove","b1",true]]', c);
    ok('pc: episode 1 kept', await settle(p, () => document.querySelector('.ep-row[data-ep="1"]')?.dataset.state === 'downloaded'));
    ok('pc: no page errors', !p.errors.length, p.errors);
    await p.context().close();
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
