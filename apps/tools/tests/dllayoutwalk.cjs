// node tests/dllayoutwalk.cjs [en|ar] [--shots <dir>] (AN3-E): Settings → Downloads on a computer (the desktop bridge
// faked, Windows-style paths, a made-up show; nothing reaches the network):
//   the layout's rows — the download folder picked with the system chooser, the four sections under KurokawaTools, an
//   override and its Reset, the line saying where the next episode lands, the generic downloads' folder following
//   the «Downloads» section —; «Move existing downloads into this layout»: the dry run (files, size, from → to, a
//   seeding torrent kept where it is), the move (paths remembered), Undo; a show's batch saved into its own folder;
//   the root gone (an unplugged drive): nothing downloaded, «Choose another folder» said. A phone: only the note.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const ID = 5252; const HASH = 'd'.repeat(40);
const MEDIA_AL = { id: ID, idMal: null, title: { romaji: 'Lantern Keeper', english: 'Lantern Keeper', native: '灯守', userPreferred: 'Lantern Keeper' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 2, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Drama'], averageScore: 70, popularity: 10, isAdult: false, siteUrl: `https://anilist.co/anime/${ID}`, nextAiringEpisode: null, duration: 24, description: 'Made up.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, mediaListEntry: null };
const FILES = [{ index: 0, path: '[Made Up] Lantern Keeper (01-02)/[Made Up] Lantern Keeper - 01 [1080p].mkv', size: 1.2e9 }, { index: 1, path: '[Made Up] Lantern Keeper (01-02)/[Made Up] Lantern Keeper - 02 [1080p].mkv', size: 1.2e9 }];
const MOD = `export default { async test() { return true; }, async single() { return []; }, async movie() { return []; }, async batch() { return [{ title: '[Made Up] Lantern Keeper (01-02) [1080p] [Batch]', link: 'magnet:?xt=urn:btih:${HASH}', hash: '${HASH}', size: 2.4e9, seeders: 50, leechers: 1, downloads: 9, date: new Date(), accuracy: 'high', type: 'batch' }]; } };`;

(async () => {
  web.listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'index.json'), 'utf8'));
  ix.addons = ix.addons.filter((a) => a.kind !== 'anime-provider'); ix.addons.find((a) => a.id === 'anime').children = ['anime-standin'];
  ix.addons.push({ id: 'anime-standin', kind: 'anime-provider', parent: 'anime', name: 'Stand-in', description: 'A test source.', version: '1.0.0', module: 'anime/standin.mjs', sha256: crypto.createHash('sha256').update(MOD).digest('hex'), size: Buffer.byteLength(MOD), icon: 'magnet' });
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 1280, height: 860 } }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { const m = /\/main\/repo\/(.*)$/.exec(r.request().url()); if (m && m[1] === 'tools/index.json') return r.fulfill({ json: ix }); if (m && m[1] === 'tools/anime/standin.mjs') return r.fulfill({ body: MOD, contentType: 'text/plain' }); if (m) { const f = path.join(REPO, m[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); } return r.fulfill({ status: 404, body: '' }); });
  await p.exposeFunction('__al', () => JSON.stringify({ data: { Media: MEDIA_AL, Page: { pageInfo: { hasNextPage: false }, media: [MEDIA_AL] } } }));
  await p.addInitScript(([lang, ID, FILES, HASH]) => {
    if (location.protocol !== 'http:') return;
    if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], uiMode: 'dark', downloadDir: 'C:\\Users\\u\\Downloads' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
    // (A fake disk: the old download folder with two finished downloads; drives D: and E: there, F: unplugged.)
    const disk = JSON.parse(sessionStorage.getItem('fakeDisk') || 'null') || { 'C:\\Users\\u\\Downloads\\Lantern Keeper 01.mkv': 900, 'C:\\Users\\u\\Downloads\\manual.pdf': 30, 'C:\\Users\\u\\Downloads\\seed\\x.mkv': 9 };
    const save = () => sessionStorage.setItem('fakeDisk', JSON.stringify(disk)); window.__disk = disk; window.__picks = []; window.__added = [];
    const dirs = new Set(['C:\\Users\\u\\Downloads', 'D:\\Media', 'E:\\Anime']);
    const D = 'C:\\Users\\u\\Downloads'; const now = Date.now();
    const tasks = [
      { id: 't1', kind: 'http', name: 'Lantern Keeper 01.mkv', source: { url: 'https://x/1' }, dir: D, state: 'done', done: 900, total: 900, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Lantern Keeper 01.mkv', size: 900, done: 900, priority: 1 }], addedAt: now - 9e4, meta: { anilistId: ID, episode: 1, title: 'Lantern Keeper' }, engine: 'native' },
      { id: 't2', kind: 'http', name: 'manual.pdf', source: { url: 'https://x/2' }, dir: D, state: 'done', done: 30, total: 30, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'manual.pdf', size: 30, done: 30, priority: 1 }], addedAt: now - 8e4, engine: 'native' },
      { id: 't3', kind: 'torrent', name: 'seed', source: { magnet: 'magnet:?xt=urn:btih:' + 'e'.repeat(40) }, dir: D, state: 'seeding', done: 9, total: 9, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'seed/x.mkv', size: 9, done: 9, priority: 1 }], addedAt: now - 7e4, engine: 'native' },
    ];
    const subs = []; const emit = (e) => subs.forEach((f) => f(e));
    const has = (p) => p in disk || dirs.has(p) || Object.keys(disk).some((k) => k.startsWith(p + '\\'));
    window.kurokawaTools = { platform: 'desktop', available: true, os: 'win32', ready: async () => ({}), list: async () => tasks, add: async (o) => { window.__added.push(o); return { id: `n${window.__added.length}`, name: 'Added', state: 'metadata', done: 0, total: 0, files: [], ...o }; }, pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {},
      torrentInfo: async () => ({ name: '[Made Up] Lantern Keeper (01-02)', infoHash: HASH, total: 2.4e9, files: FILES }), onTasks: (cb) => { cb(tasks); return () => {}; },
      http: async (o) => (/graphql\.anilist\.co/.test(o.url) ? { status: 200, headers: {}, body: await window.__al() } : { status: 404, headers: {}, body: '' }),
      defaultDir: async () => D, pickDir: async () => window.__picks.shift() ?? null, openPath: async () => {},
      listDir: async (p) => { if (/^F:/i.test(p)) throw new Error('not there'); if (!has(p)) throw new Error('not there'); return { entries: Object.keys(disk).filter((k) => k.startsWith(p + '\\') && !k.slice(p.length + 1).includes('\\')).map((k) => ({ name: k.slice(p.length + 1), path: k, dir: false, size: disk[k], mtime: 0 })) }; },
      filesStat: async ({ path }) => (path in disk ? { exists: true, size: disk[path] } : dirs.has(path) ? { exists: true, dir: true } : { exists: false }),
      filesMkdir: async ({ path }) => { dirs.add(path); return { ok: true, path }; },
      filesRename: async ({ path, name }) => { const to = path.slice(0, path.lastIndexOf('\\') + 1) + name; disk[to] = disk[path]; delete disk[path]; save(); return { ok: true, path: to }; },
      filesJob: async (o) => { setTimeout(() => { for (const f of o.paths) { const to = `${o.dest}\\${f.slice(f.lastIndexOf('\\') + 1)}`; if (to in disk) continue; disk[to] = disk[f]; delete disk[f]; } save(); emit({ id: o.id, status: 'done' }); }, 30); return { id: o.id }; },
      filesCancel: async () => {}, filesAnswer: async () => {}, onFilesJob: (cb) => { subs.push(cb); return () => { const i = subs.indexOf(cb); if (i >= 0) subs.splice(i, 1); }; } };
  }, [LANG, ID, FILES, HASH]);
  const shot = async (n) => { if (!SHOTS) return; await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `AN3-paths-pc-${n}-${LANG}.png`) }); };
  const settle = (fn, ms = 8000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const S = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')));
  const toSettings = async () => { await p.goto(`${BASE}/#/settings/downloads`); await p.waitForSelector('.dl-layout .dl-root', { timeout: 15000 }); await p.$eval('.dl-layout', (e) => e.scrollIntoView({ block: 'start' })); };
  // (The Anime add-on installed as a user would — its stand-in torrent source with it.)
  await p.goto(`${BASE}/#/settings/addons`); await p.waitForSelector('.addon-row[data-id="anime"] .btn', { timeout: 15000 }); await p.click('.addon-row[data-id="anime"] .btn');
  await settle(() => JSON.parse(localStorage.getItem('kt.settings')).addons.includes('anime-standin'), 20000);
  await toSettings();
  ok('no layout yet: the root row says so, no section rows', !(await p.$('.dl-sec')) && /—/.test(await p.$eval('.dl-root .dl-path', (e) => e.textContent)));
  await p.evaluate(() => window.__picks.push('D:\\Media')); await p.click('.dl-root .btn.tonal');
  await p.waitForSelector('.dl-sec-anime');
  const rows = await p.$$eval('.dl-sec .dl-path', (e) => e.map((x) => x.textContent));
  ok('four sections under D:\\Media\\KurokawaTools', JSON.stringify(rows) === JSON.stringify(['D:\\Media\\KurokawaTools\\Anime', 'D:\\Media\\KurokawaTools\\TV', 'D:\\Media\\KurokawaTools\\Movies', 'D:\\Media\\KurokawaTools\\Downloads']), rows);
  ok('other downloads now go to the Downloads section', (await S()).downloadDir === 'D:\\Media\\KurokawaTools\\Downloads');
  ok('the preview line: the next episode straight in the show folder', await settle(() => /D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper\\Lantern Keeper - 05 \[1080p\]\.mkv/.test(document.querySelector('.dl-preview')?.textContent ?? '')), await p.$eval('.dl-preview', (e) => e.textContent).catch(() => ''));
  const btns = await p.$$eval('.dl-layout .btn', (e) => e.map((b) => b.getBoundingClientRect().toJSON()));
  ok('buttons ≥ 40 px, not touching', btns.every((a) => a.height >= 39.5) && !btns.some((a, i) => btns.some((b, j) => j > i && a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2)));
  await shot('rows');
  // An override and its Reset.
  await p.evaluate(() => window.__picks.push('E:\\Anime')); await p.click('.dl-sec-anime .btn.tonal'); await p.waitForSelector('.dl-sec-anime .btn.text'); await p.waitForSelector('.dl-sec-anime .dl-path');
  ok('Anime overridden', (await p.$eval('.dl-sec-anime .dl-path', (e) => e.textContent)) === 'E:\\Anime' && (await S()).dlLayout.anime === 'E:\\Anime');
  await p.click('.dl-sec-anime .btn.text'); await settle(() => document.querySelector('.dl-sec-anime .dl-path')?.textContent === 'D:\\Media\\KurokawaTools\\Anime');
  ok('Reset: back under the root', (await p.$eval('.dl-sec-anime .dl-path', (e) => e.textContent)) === 'D:\\Media\\KurokawaTools\\Anime' && !(await S()).dlLayout.anime);
  // The move: dry run, run, Undo.
  await p.click('.dl-move-btn'); await p.waitForSelector('.dl-move-sheet .dl-move-sum');
  await settle(() => document.querySelectorAll('.dl-move-item').length > 0);
  const items = await p.$$eval('.dl-move-item', (e) => e.map((x) => x.textContent));
  ok('dry run: two finished files, from → to', items.length === 2 && items.some((x) => x.includes('C:\\Users\\u\\Downloads\\Lantern Keeper 01.mkv') && x.includes('D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper\\Lantern Keeper 01.mkv')) && items.some((x) => x.includes('D:\\Media\\KurokawaTools\\Downloads\\manual.pdf')), items);
  ok('dry run: the seeding torrent kept where it is, said', (await p.$$eval('.dl-move-sheet .hint', (e) => e.length)) >= 1);
  ok('dry run moved nothing', await p.evaluate(() => 'C:\\Users\\u\\Downloads\\manual.pdf' in window.__disk));
  await shot('move');
  await p.click('.dl-move-sheet .btn.primary');
  ok('moved: the files in their new places', await settle(() => 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper\\Lantern Keeper 01.mkv' in window.__disk && 'D:\\Media\\KurokawaTools\\Downloads\\manual.pdf' in window.__disk));
  ok('the download\'s new path remembered (the index and the player find it)', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.dl.relocated') || '{}')['t1:0'] === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper\\Lantern Keeper 01.mkv'));
  ok('the seeding torrent untouched', await p.evaluate(() => 'C:\\Users\\u\\Downloads\\seed\\x.mkv' in window.__disk));
  await p.waitForSelector('.toast button'); await p.click('.toast button');
  ok('Undo: moved back, the path forgotten', await settle(() => 'C:\\Users\\u\\Downloads\\manual.pdf' in window.__disk && 'C:\\Users\\u\\Downloads\\Lantern Keeper 01.mkv' in window.__disk && !JSON.parse(localStorage.getItem('kt.dl.relocated') || '{}')['t1:0']));
  // A show's batch saved into its own folder; then the root unplugged.
  const batch = async () => { await p.goto(`${BASE}/#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="2"]', { timeout: 20000 }); await p.click('.anime-episodes .card-head .btn.tonal'); await p.waitForSelector('.sheet .result-row', { timeout: 20000 }); await p.click('.sheet .result-row'); await p.waitForSelector('.pick-files .btn.primary', { timeout: 10000 }); await p.click('.pick-files .btn.primary'); };
  await batch(); await settle(() => window.__added.length > 0);
  ok('a batch saved into the show\'s own folder', await p.evaluate(() => window.__added[0]?.dir) === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper', await p.evaluate(() => window.__added[0]?.dir));
  await toSettings(); await p.evaluate(() => window.__picks.push('F:\\Gone')); await p.click('.dl-root .btn.tonal'); await settle(() => /F:/.test(document.querySelector('.dl-root .dl-path')?.textContent ?? ''));
  await batch();
  ok('root gone: nothing downloaded, «Choose another folder» offered', await settle(() => /F:\\Gone/.test(document.querySelector('.toast')?.textContent ?? '') && !!document.querySelector('.toast button')) && (await p.evaluate(() => window.__added.length)) === 1);
  await shot('rootgone');
  ok('no page errors (pc)', !errors.length, errors);
  // A phone: only the note under its own folder setting.
  const ph = await (await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true })).newPage();
  await ph.addInitScript((lang) => { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }, LANG);
  await ph.goto(`${BASE}/#/settings/downloads`); await ph.waitForSelector('.dl-layout', { timeout: 15000 });
  ok('phone: the layout note, no PC rows', !!(await ph.$('.dl-layout-note')) && !(await ph.$('.dl-root')));
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
