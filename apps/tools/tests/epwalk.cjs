// node tests/epwalk.cjs [en|ar] [--shots <dir>] (AN3): a show's episode list driven by the episode index, on a stubbed
// phone (360 and 412 px) and a PC window, against stand-ins only (a made-up show, made-up groups; every outside
// address answered by the page's own stub of the phone's HTTP — nothing reaches the network):
//   each row's state from the index — a single download, a batch with each file's own progress (done, 40 %, waiting,
//   left out), paused, two versions («2 copies», v2 played), a file deleted outside the app («Download again»), a
//   file found on the disk only, extras apart —; the header's count and the episode downloads menu (the season's
//   missing count, «Choose episodes…» → the adding sheet); the filters; the row's menu; the batch picker ticking only
//   the missing episodes and saying how many were skipped; the pictures in their order (the episode host's, a
//   streaming picture only by its own number, a local frame, the number tile), lazy, blurred with «Hide spoilers»;
//   a row in one piece (row height ≤ picture + 24 px at 360/412, a long name's second line aside, no stray icon on a line of its own), the docked
//   download bar above the bottom bar with the page's room for it, «Starting…» before progress; the PC grid view.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const crypto = require('node:crypto');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-epwalk-'));
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
// (The disk: the download folder with the files that exist — episode 8's is gone —, and a library folder with episode 10 only there.)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAGklEQVR4nGNkYPjPQApgIkn1qIZRDaMahqMGAKpEARGVWzLnAAAAAElFTkSuQmCC', 'base64');
fs.mkdirSync(path.join(MEDIA, 'Download', '[Made Up] Lantern Keeper (01-12)'), { recursive: true }); fs.mkdirSync(path.join(MEDIA, 'Anime', 'Lantern Keeper'), { recursive: true }); fs.mkdirSync(path.join(MEDIA, 'img'));
for (const n of ['Lantern Keeper 01.webm', 'Lantern Keeper 06.webm', '[Lumen Fansubs] Lantern Keeper - 07 [720p].webm', '[Made Up] Lantern Keeper - 07v2 [1080p].webm']) fs.writeFileSync(path.join(MEDIA, 'Download', n), 'x');
for (const n of ['01', '02', '03', '04']) fs.writeFileSync(path.join(MEDIA, 'Download', '[Made Up] Lantern Keeper (01-12)', `[Made Up] Lantern Keeper - ${n} [1080p].mkv`), 'x');
{ const f = path.join(MEDIA, 'Anime', 'Lantern Keeper', '[Lumen Fansubs] Lantern Keeper - 10 [1080p].mkv'); fs.writeFileSync(f, ''); fs.truncateSync(f, 6 << 20); }
for (const n of ['art1', 'art2', 'stream4', 'bonus', 'frame']) fs.writeFileSync(path.join(MEDIA, 'img', `${n}.png`), PNG);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let artAsks = 0; const ID = 5151; const HASH = 'b'.repeat(40);
const MEDIA_AL = (BASE) => ({ id: ID, idMal: null, title: { romaji: 'Lantern Keeper', english: 'Lantern Keeper', native: '灯守', userPreferred: 'Lantern Keeper' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Drama'], averageScore: 70, popularity: 10, isAdult: false, siteUrl: `https://anilist.co/anime/${ID}`, nextAiringEpisode: null, duration: 24, description: 'Made up.', studios: { nodes: [] }, airingSchedule: { nodes: [] },
  // (Twelve streaming items, as many as the episodes: the fifth is a bonus clip with no number — never taken for episode 5 by its place.)
  streamingEpisodes: Array.from({ length: 12 }, (_, i) => i === 3 ? { title: 'Episode 4 - The Keeper\'s Lamp', thumbnail: `${BASE}/media/img/stream4.png`, url: 'x', site: 'x' } : i === 4 ? { title: 'Bonus clip', thumbnail: `${BASE}/media/img/bonus.png`, url: 'x', site: 'x' } : { title: 'Untitled', url: 'x', site: 'x' }),
  externalLinks: [], relations: { edges: [] }, mediaListEntry: { id: 9, status: 'CURRENT', progress: 2, score: 0 } });
const ART = (BASE) => ({ episodes: { 1: { image: `${BASE}/media/img/art1.png`, title: { en: 'Lantern Lit' }, runtime: 24, absoluteEpisodeNumber: 1 }, 2: { image: `${BASE}/media/img/art2.png`, title: { en: 'The First Flame' }, runtime: 23 }, 3: { title: { en: 'Smoke Signals' } }, '1.5': { title: { en: 'Recap' } } } });
const BATCH_FILES = [...Array.from({ length: 12 }, (_, i) => ({ index: i, path: `[Made Up] Lantern Keeper (01-12)/[Made Up] Lantern Keeper - ${String(i + 1).padStart(2, '0')} [1080p].mkv`, size: 1.2e9 })), { index: 12, path: '[Made Up] Lantern Keeper (01-12)/Extras/[Made Up] Lantern Keeper - NCOP1 [1080p].mkv', size: 1e8 }];
const MOD = `export default { async test() { return true; }, async single() { return []; }, async movie() { return []; }, async batch() { return [{ title: '[Made Up] Lantern Keeper (01-12) [1080p] [Batch]', link: 'magnet:?xt=urn:btih:${HASH}', hash: '${HASH}', size: 15e9, seeders: 50, leechers: 1, downloads: 9, date: new Date(), accuracy: 'high', type: 'batch' }]; } };`;

(async () => {
  web.listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'index.json'), 'utf8'));
  ix.addons = ix.addons.filter((a) => a.kind !== 'anime-provider');
  ix.addons.find((a) => a.id === 'anime').children = ['anime-standin'];
  ix.addons.push({ id: 'anime-standin', kind: 'anime-provider', parent: 'anime', name: 'Stand-in', description: 'A test source.', version: '1.0.0', module: 'anime/standin.mjs', sha256: crypto.createHash('sha256').update(MOD).digest('hex'), size: Buffer.byteLength(MOD), icon: 'magnet' });
  const br = await chromium.launch();
  const mk = async (viewport, phone, extra = {}) => {
    const ctx = await br.newContext({ viewport, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
      const m = /\/main\/repo\/(.*)$/.exec(r.request().url());
      if (m && m[1] === 'tools/index.json') return r.fulfill({ json: ix });
      if (m && m[1] === 'tools/anime/standin.mjs') return r.fulfill({ body: MOD, contentType: 'text/plain' });
      if (m) { const f = path.join(REPO, m[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); }
      return r.fulfill({ status: 404, body: '' });
    });
    await p.exposeFunction('__http', (o) => {
      if (/graphql\.anilist\.co/.test(o.url)) { const q = JSON.parse(o.body || '{}').query || ''; if (/Media\(id/.test(q)) return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: MEDIA_AL(BASE) } }) }; return { status: 200, headers: {}, body: JSON.stringify({ data: { Page: { pageInfo: { hasNextPage: false }, media: [MEDIA_AL(BASE)] }, MediaListCollection: { lists: [] } } }) }; }
      if (/mappings\?anilist_id=5151/.test(o.url)) { artAsks++; } if (/mappings\?anilist_id=5151/.test(o.url)) return { status: 200, headers: {}, body: JSON.stringify(ART(BASE)) };
      return { status: 404, headers: {}, body: '' };
    });
    await p.exposeFunction('__ls', (dir) => { const d = path.join(MEDIA, dir.replace(/^\/sdcard\/?/, '')); if (!fs.existsSync(d)) return { exists: false, entries: [] }; return { exists: true, entries: fs.readdirSync(d).map((n) => { const st = fs.statSync(path.join(d, n)); return { name: n, path: `${dir.replace(/\/$/, '')}/${n}`, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs }; }) }; });
    await p.addInitScript(([lang, ID, BASE, BATCH_FILES, HASH, extra]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('kt.settings')) {
        localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], uiMode: 'dark', playerWith: 'app', animeQuality: '1080', animeLibraryDirs: ['/sdcard/Anime'], ...extra }));
        localStorage.setItem('kt.anilist.token', 'MADE-UP'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'Test Viewer', scoreFormat: 'POINT_10' }));
        localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      }
      const D = '/sdcard/Download'; const now = Date.now();
      const one = (id, e, name, state, done, total, extraMeta = {}) => ({ id, kind: 'http', name, source: { url: `https://x/${id}` }, dir: D, state, done, total, downSpeed: state === 'downloading' ? 1e6 : 0, upSpeed: 0, files: [{ index: 0, path: name, size: total, done, priority: 1 }], addedAt: now - 6e4, meta: { anilistId: ID, episode: e, title: 'Lantern Keeper', ...extraMeta } });
      const bf = BATCH_FILES.map((f, i) => ({ ...f, done: i === 1 ? f.size : i === 2 ? f.size * 0.4 : 0, priority: i <= 3 || i === 12 ? 1 : 0 }));
      bf[12].done = bf[12].size;
      bf[0].done = bf[0].size;   // (episode 1's file in the batch too: a second copy)
      window.__tasks = [
        one('e1', 1, 'Lantern Keeper 01.webm', 'done', 5, 5),
        { id: 'b1', kind: 'torrent', name: '[Made Up] Lantern Keeper (01-12)', source: { magnet: `magnet:?xt=urn:btih:${'c'.repeat(40)}` }, dir: D, state: 'downloading', done: 3e9, total: 4.8e9, downSpeed: 2e6, upSpeed: 0, files: bf, addedAt: now - 6e4, meta: { anilistId: ID, batch: true, title: 'Lantern Keeper' } },
        one('e6', 6, 'Lantern Keeper 06.webm', 'paused', 2, 10),
        one('e7a', 7, '[Lumen Fansubs] Lantern Keeper - 07 [720p].webm', 'done', 5, 5),
        one('e7b', 7, '[Made Up] Lantern Keeper - 07v2 [1080p].webm', 'done', 5, 5),
        one('e8', 8, 'Lantern Keeper 08.webm', 'done', 5, 5),
      ];
      window.__subs = {}; window.__added = [];
      const api = {
        addListener: (ev, cb) => { (window.__subs[ev] ??= []).push(cb); return Promise.resolve({ remove() {} }); }, list: async () => ({ tasks: window.__tasks }),
        add: async (o) => { window.__added.push(o); const t = { id: `n${window.__added.length}`, kind: 'torrent', name: '[Made Up] Lantern Keeper (01-12) [1080p]', source: o.source, dir: D, state: 'metadata', done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: Date.now(), meta: o.meta }; window.__tasks = [...window.__tasks, t]; return { task: t }; },
        torrentInfo: async () => { await new Promise((r) => setTimeout(r, 120)); return { info: { name: '[Made Up] Lantern Keeper (01-12)', infoHash: HASH, total: 15e9, files: BATCH_FILES } }; },
        httpRequest: async (o) => window.__http(o), listDir: async (o) => window.__ls(o.path), filesList: async (o) => window.__ls(o.path),
        setFiles: async (o) => { window.__setFiles = o; }, filesThumb: async () => ({ url: `${BASE}/media/img/frame.png` }), defaultDir: async () => ({ dir: D }),
      };
      window.__emit = (tasks) => { window.__tasks = tasks; for (const cb of window.__subs.tasksChanged ?? []) cb({ tasks }); };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
    }, [LANG, ID, BASE, BATCH_FILES, HASH, extra]);
    return p;
  };
  // (The Anime add-on installed as a user would — its stand-in torrent source comes with it.)
  const install = async (p) => { await p.goto(`${BASE}/#/settings/addons`); await p.waitForSelector('.addon-row[data-id="anime"] .btn', { timeout: 15000 }); await p.click('.addon-row[data-id="anime"] .btn'); if (!(await settle(p, () => JSON.parse(localStorage.getItem('kt.settings')).addons.includes('anime-standin'), 20000))) throw new Error('the Anime add-on did not install'); };
  const shot = async (p, n) => { if (!SHOTS) return; await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `AN3-${n}-${LANG}.png`) }); };
  const settle = (p, fn, ms = 8000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const rows = (p) => p.$$eval('.ep-row', (els) => els.map((e) => ({ n: Number(e.dataset.ep), st: e.dataset.state, chip: e.querySelector('.ep-chip')?.textContent ?? '', line: e.querySelector('.ep-when')?.textContent ?? '', acts: [...e.querySelectorAll('.ep-actions > :is(.icon-btn, .ep-dl)')].filter((b) => b.offsetParent).map((b) => (b.classList.contains('ep-dl') ? `ring:${b.dataset.st}` : b.dataset.icon)), img: e.querySelector('.ep-pic img')?.getAttribute('src') ?? '', spoil: e.classList.contains('spoil') })));
  // (How many episodes a choice says, its size after the dot aside; Arabic says one in words.)
  const count = (s) => { const c = digits(s.split(' · ')[0]); return Number(/\d+/.exec(c)?.[0] ?? (/واحدة/.test(c) ? 1 : 0)); };
  const digits = (s) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

  for (const [vp, phone, name] of [[{ width: 360, height: 760 }, true, 'phone360'], [{ width: 412, height: 900 }, true, 'phone412'], [{ width: 1280, height: 860 }, false, 'pc']]) {
    const p = await mk(vp, phone);
    await install(p);
    await p.goto(`${BASE}/#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="12"]', { timeout: 20000 });
    // (The disk read behind the page; the gone check after it.)
    ok(`${name}: the disk's file found without opening the library`, await settle(p, () => document.querySelector('.ep-row[data-ep="10"]')?.dataset.state === 'ondisk'));
    ok(`${name}: the deleted file found gone`, await settle(p, () => document.querySelector('.ep-row[data-ep="8"]')?.dataset.state === 'gone'));
    const r = Object.fromEntries((await rows(p)).map((x) => [x.n, x]));
    ok(`${name}: single download → downloaded, Play`, r[1].st === 'downloaded' && r[1].acts[0] === 'play', r[1]);
    ok(`${name}: batch file complete → downloaded at once`, r[2].st === 'downloaded', r[2]);
    ok(`${name}: batch file at its own 40 %`, r[3].st === 'downloading' && /40/.test(digits(r[3].chip)) && r[3].acts[0] === 'ring:downloading', r[3]);
    ok(`${name}: batch file not begun → waiting in the batch, «Download this first» (never Play)`, r[4].st === 'queued' && r[4].chip.length > 3 && r[4].acts[0] === 'top' && !r[4].acts.includes('play'), r[4]);
    await p.click('.ep-row[data-ep="4"] .ep-actions button[data-icon="top"]');
    ok(`${name}: «Download this first» raises that file in its batch`, await settle(p, () => window.__setFiles?.id === 'b1' && window.__setFiles.priorities[3] === 2 && window.__setFiles.priorities[4] === 0), await p.evaluate(() => window.__setFiles));
    if (phone) { const lay = await p.$eval('.ep-row[data-ep="7"]', (e) => { const c = e.querySelector('.ep-chip').getBoundingClientRect(); const w = e.querySelector('.ep-when'); const wr = w.getBoundingClientRect(); return { chipLine: wr.top >= c.bottom - 1, whole: w.scrollWidth <= w.clientWidth + 1 || /1080p · Made Up/.test(w.textContent) }; }); ok(`${name}: the chip on its own line, the quality · group · size line under it`, lay.chipLine && /1080p · Made Up/.test(r[7].line), lay); }
    ok(`${name}: a file left out of the batch → none, the download ring`, r[5].st === 'none' && r[5].acts[0] === 'ring:none', r[5]);
    ok(`${name}: paused → the ring, paused (a tap resumes)`, r[6].st === 'paused' && r[6].acts[0] === 'ring:paused', r[6]);
    await p.evaluate(() => window.__emit(window.__tasks.map((t) => (t.id === 'e6' ? { ...t, done: 7, files: t.files.map((f) => ({ ...f, done: 7 })) } : t))));
    ok(`${name}: the ring's percentage moves in place`, await settle(p, () => /70|٧٠/.test(document.querySelector('.ep-row[data-ep="6"] .ep-dl')?.getAttribute('aria-label') ?? ''), 4000));
    ok(`${name}: two groups → «2 copies», the preferred quality's (1080p, v2) first`, r[7].st === 'downloaded' && /2/.test(digits(r[7].line.replace(/1080|720/g, ''))) && /1080p · Made Up/.test(r[7].line), r[7]);
    ok(`${name}: gone → Download again`, r[8].acts[0] === 'refresh', r[8]);
    ok(`${name}: on the disk → Play`, r[10].acts[0] === 'play', r[10]);
    ok(`${name}: extras apart (1)`, /1/.test(digits(await p.$eval('.ep-extras summary', (e) => e.textContent).catch(() => ''))));
    const sum = digits(await p.$eval('.ep-summary', (e) => e.textContent));
    ok(`${name}: the list's count 4 of 12 · 3 coming`, /4\D+12/.test(sum) && /\b3\b/.test(sum), sum);
    // (Pictures: the host's, the streaming one only by its number, a local frame, the number tile; lazy — scrolled in.)
    for (const n of [1, 4, 5, 10]) { await p.$eval(`.ep-row[data-ep="${n}"]`, (e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); }
    await settle(p, () => !!document.querySelector('.ep-row[data-ep="10"] .ep-pic img'), 4000);
    const r2 = Object.fromEntries((await rows(p)).map((x) => [x.n, x]));
    ok(`${name}: picture order — host, streaming by number, local frame, tile`, /art1/.test(r2[1].img) && /stream4/.test(r2[4].img) && !/bonus/.test(r2[5].img) && /frame/.test(r2[10].img) && !r2[11].img, [r2[1].img, r2[4].img, r2[5].img, r2[10].img, r2[11].img]);
    ok(`${name}: the title known → «1. Lantern Lit»`, /Lantern Lit/.test(await p.$eval('.ep-row[data-ep="1"] .ep-name', (e) => e.textContent)) && /1/.test(digits(await p.$eval('.ep-row[data-ep="1"] .ep-name', (e) => e.textContent))));
    // (One line per row: never a line holding a stray icon; the row's height within the picture's + 24 px on a phone.)
    const geo = await p.$$eval('.ep-row', (els) => els.map((e) => { const pic = e.querySelector('.ep-pic').getBoundingClientRect(); const row = e.getBoundingClientRect(); const bs = [...e.querySelectorAll('.ep-actions > :is(.icon-btn, .ep-dl)')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()); return { n: e.dataset.ep, h: row.height, pic: pic.height, more: (() => { const x = e.querySelector('.ep-name'); const lh = parseFloat(getComputedStyle(x).lineHeight) || 19; return Math.max(0, Math.round(x.clientHeight / lh) - 1) * lh; })(), oneLine: bs.every((b) => b.top < pic.bottom && b.bottom > pic.top), touch: bs.some((a, i) => bs.some((b, j) => j > i && a.left < b.right + 1 && b.left < a.right + 1)), fits: bs.every((b) => b.right <= innerWidth && b.left >= 0), w: Math.min(...bs.map((b) => b.width)) }; }));
    // (A long name goes on to a second line, never a third: that line's own height, and no more, on top.)
    if (phone) ok(`${name}: every row ≤ picture + 24 px, a second line of its name aside`, geo.every((g) => g.h <= g.pic + g.more + 24 + 0.5 && g.more < 20), geo.filter((g) => g.h > g.pic + g.more + 24.5 || g.more >= 20));
    ok(`${name}: the buttons on the row's own line, not touching, on screen, ≥ ${phone ? 48 : 40} px`, geo.every((g) => g.oneLine && !g.touch && g.fits && g.w >= (phone ? 47.5 : 39.5)), geo.filter((g) => !g.oneLine || g.touch || !g.fits || g.w < (phone ? 47.5 : 39.5)));
    ok(`${name}: nothing wider than the screen`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.$eval('.anime-episodes', (e) => e.scrollIntoView({ block: 'start' })); await shot(p, `list-${name}`);
    // Filters.
    const showOnly = async (v) => { await p.click('.ep-filter-btn'); await p.click(`.ep-filter-sheet [data-act="show"] [data-v="${v}"]`); await p.keyboard.press('Escape'); await settle(p, () => !document.querySelector('.ep-filter-sheet'), 3000); };
    await showOnly('missing'); const miss = (await rows(p)).map((x) => x.n);
    ok(`${name}: «Missing» → 5, 8, 9, 11, 12`, JSON.stringify(miss) === '[5,8,9,11,12]', miss);
    await showOnly('have'); const have = (await rows(p)).map((x) => x.n);
    ok(`${name}: «Downloaded» → 1, 2, 7, 10`, JSON.stringify(have) === '[1,2,7,10]', have);
    await showOnly('all');
    // The row's menu.
    await p.click('.ep-row[data-ep="7"] .ep-actions button[data-icon="more"]:not(.ep-note-btn)'); await p.waitForSelector('.ep-menu .dest-row');
    const acts = await p.$$eval('.ep-menu .dest-row', (e) => e.map((x) => x.dataset.act));
    ok(`${name}: the menu — play, play with, another version, show in Files, delete, mark watched, note`, ['play', 'external', 'magnet', 'folder', 'trash', 'check', 'note'].every((a) => acts.includes(a)), acts);
    await shot(p, `menu-${name}`);
    await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    // The episode downloads menu (the old loose buttons gone): the season's 5 missing, no «only unwatched» (the same
    // five), «Choose episodes…» → the adding sheet: the next to watch that is not here (5), a range from it to the last (12),
    // the unwatched, all; what is here or coming never counted.)
    ok(`${name}: the old loose buttons gone, one «Download» menu button`, !(await p.$('.ep-main-actions, .ep-get-missing, .ep-season-dl')) && (await p.$$('.tv-actions .ep-dl-menu')).length === 1);
    await p.click('.ep-dl-menu'); await p.waitForSelector('.ep-menu-dl .dest-row');
    const mrows = await p.$$eval('.ep-menu-dl .menu-card > :is(button, label)', (r) => r.map((x) => x.className + ' ' + x.innerText.replace(/\s+/g, ' ')));
    ok(`${name}: menu — the season (5), choose, a whole release; no unwatched row (the same), no switch (finished)`, mrows.length === 3 && /ep-menu-release/.test(mrows[2]) && /ep-menu-season/.test(mrows[0]) && /5/.test(digits(mrows[0])) && /ep-menu-choose/.test(mrows[1]), mrows);
    await p.click('.ep-menu-choose'); await p.waitForSelector('.sheet.stg-add .stg-opt[data-kind=part]'); await p.click('.stg-add .stg-opt[data-kind=part]');
    const nums = await p.$$eval('.stg-add .stg-nums input', (e) => e.filter((x) => x.offsetParent).map((x) => x.value)).then((x) => x.map((y) => Number(digits(y))));
    const adds = await p.$$eval('.stg-add .stg-opt', (e) => e.map((x) => [x.dataset.kind, x.querySelector('.c').textContent])).then((x) => x.map(([k, c]) => `${k} ${count(c)}`));
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    ok(`${name}: «Choose episodes…» → episode 5, or 5 to 12, only what is not here counted (5)`, JSON.stringify(nums) === '[5,12]' && JSON.stringify(adds) === '["one 1","part 5","new 5","all 5"]', { nums, adds });
    if (name === 'phone412' || name === 'pc') {
      // The batch picker: only the missing episodes ticked, the rest said. (The stand-in source installed as a user would.)
      await p.click('.ep-dl-menu'); await p.click('.ep-menu-release'); await p.waitForSelector('.sheet .result-row', { timeout: 20000 }).catch(async (e) => { throw new Error(e.message + ' ' + await p.evaluate(() => document.querySelector('.sheet')?.textContent?.slice(0, 400))); });
      await p.click('.sheet .result-row'); await p.waitForSelector('.pick-files .pick-row', { timeout: 10000 });
      const picked = await p.$$eval('.pick-files .pick-row', (e) => e.filter((x) => x.querySelector('input').checked).map((x) => x.querySelector('.pick-name').textContent));
      const said = digits(await p.$eval('.pick-files .pick-skipped', (e) => e.textContent).catch(() => ''));
      ok(`${name}: batch picker ticks only 5, 8, 9, 11, 12`, picked.length === 5 && ['05', '08', '09', '11', '12'].every((n) => picked.some((x) => x.includes(` ${n} `))), picked);
      ok(`${name}: …and says 7 were skipped (had or coming)`, /\b7\b/.test(said), said);
      await shot(p, `picker-${name}`);
      await p.click('.pick-files .btn.primary'); await settle(p, () => window.__added.length > 0);
      const add = await p.evaluate(() => window.__added[0]);
      ok(`${name}: added with only those files and its episode map`, JSON.stringify(add.files) === '[4,7,8,10,11]' && add.meta.fileEps && JSON.stringify(add.meta.fileEps['12']) === '[]' && JSON.stringify(add.meta.fileEps['4']) === '[5]', { files: add.files, fe: add.meta.fileEps });
      // The docked bar: above the bottom bar, the page given room, «Starting…» before any progress.
      await p.waitForSelector('.dl-float'); const fb = await p.$eval('.dl-float', (e) => e.getBoundingClientRect().toJSON()); const nb = await p.$eval('.bottom-nav', (e) => e.getBoundingClientRect().toJSON()).catch(() => null);
      ok(`${name}: download bar docked above the bottom bar`, !phone || (nb && fb.bottom <= nb.top - 8 && fb.height <= 72), { fb, nb });
      ok(`${name}: «Starting…», not «0 %»`, !/\b0\s*%|٠\s*٪/.test(await p.$eval('.dl-float .dlf-pct', (e) => e.textContent)) && (await p.$eval('.dl-float .dlf-pct', (e) => e.textContent)).length > 2);
      ok(`${name}: the page keeps room for it at its end`, await p.evaluate(() => document.body.classList.contains('has-dl-float') && parseFloat(getComputedStyle(document.querySelector('.view > .body'), '::after').height) >= 40));
      // (The list's last row never under the bar: scrolled to the end, it sits above it.)
      await p.evaluate(() => { const sc = document.querySelector('.view > .body'); sc.scrollTop = sc.scrollHeight; window.scrollTo(0, document.body.scrollHeight); }); await p.waitForTimeout(200);
      const lastBottom = await p.$eval('.anime-episodes', (e) => e.getBoundingClientRect().bottom); const fb2 = await p.$eval('.dl-float', (e) => e.getBoundingClientRect().top);
      ok(`${name}: the end of the list clears the bar`, lastBottom <= fb2 + 1 || !phone, { lastBottom, fb2 });
      await p.$eval('.ep-row[data-ep="3"]', (e) => e.scrollIntoView({ block: 'center' })); await shot(p, `toast-${name}`);
      await p.evaluate(() => window.__emit(window.__tasks.map((t) => (t.id === 'n1' ? { ...t, state: 'downloading', done: 12 * 1048576, total: 280 * 1048576 } : t))));
      ok(`${name}: then «4 % · 12 MB of 280 MB»`, await settle(p, () => /4/.test(document.querySelector('.dl-float .dlf-pct')?.textContent ?? '') && /280/.test(document.querySelector('.dl-float .dlf-pct')?.textContent ?? '')));
    }
    if (name === 'pc') {
      await p.click('.ep-filter-btn'); await p.click('.ep-filter-sheet .ep-grid-sw'); await p.keyboard.press('Escape'); await p.waitForSelector('.ep-list.ep-grid');
      ok('pc: grid view, remembered', await p.evaluate(() => localStorage.getItem('kt.anime.epGrid') === '1'));
      await p.$eval('.anime-episodes', (e) => e.scrollIntoView({ block: 'start' })); await shot(p, 'grid-pc');
      await settle(p, () => [...document.querySelectorAll('.ep-row[data-ep="5"] .ep-actions > .icon-btn')].filter((b) => b.offsetParent).length >= 3, 5000);
      { const vis = await p.$$eval('.ep-row[data-ep="5"] .ep-actions > .icon-btn', (e) => e.map((b) => [b.dataset.icon, !!b.offsetParent, b.className])); ok('pc: review and seen beside the row\'s first button', vis.filter((x) => x[1]).length >= 3, [vis, await p.evaluate(() => [location.hash, document.querySelectorAll('.anime-entry-view').length, [...document.querySelectorAll('.view')].map((v) => v.className + (v.hidden ? ' H' : '')).join('|'), getComputedStyle(document.querySelector('.ep-row[data-ep="5"]')).display, document.querySelector('.ep-row[data-ep="5"]').getBoundingClientRect().height])]); }
      await p.reload(); await p.waitForSelector('.ep-list.ep-grid', { timeout: 15000 }); ok('pc: the grid kept after a reload', true);
    }
    ok(`${name}: no page errors`, !p.errors.length, p.errors);
    await p.context().close();
  }
  // «Hide spoilers»: pictures and titles blurred past what was watched (2), dimmed when watched.
  {
    const p = await mk({ width: 412, height: 900 }, true, { animeHideSpoilers: true }); await install(p);
    await p.goto(`${BASE}/#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="12"]', { timeout: 20000 });
    await p.$eval('.ep-row[data-ep="1"]', (e) => e.scrollIntoView({ block: 'center' })); await settle(p, () => !!document.querySelector('.ep-row[data-ep="3"] .ep-pic img, .ep-row[data-ep="2"] .ep-pic img'), 4000);
    await settle(p, () => /blur/.test(getComputedStyle(document.querySelector('.ep-row[data-ep="3"] .ep-name')).filter), 5000);
    // (Read in one go: a row drawn anew between finding it and reading it has no style to read.)
    const sp = await p.evaluate(() => [...document.querySelectorAll('.ep-row')].slice(0, 4).map((e) => ({ n: e.dataset.ep, spoil: e.classList.contains('spoil'), blur: getComputedStyle(e.querySelector('.ep-name')).filter })));
    ok('spoilers: 1–2 clear, 3 on blurred (title too)', !sp[0].spoil && !sp[1].spoil && sp[2].spoil && /blur/.test(sp[2].blur) && !/blur/.test(sp[0].blur), sp);
    ok('spoilers: a watched episode\'s picture dimmed', await p.$eval('.ep-row[data-ep="1"]', (e) => e.classList.contains('seen')));
    await shot(p, 'spoilers-phone412');
    ok('spoilers: no page errors', !p.errors.length, p.errors);
    // The kept art: a second page opens with it without asking the host again.
    const rec = (age) => p.evaluate((age) => new Promise((ok) => { const q = indexedDB.open('kurokawa-tools'); q.onerror = () => ok(null); q.onsuccess = () => { const d = q.result; const s = d.transaction('meta', 'readwrite').objectStore('meta'); const g = s.get('ainfo:5151'); g.onsuccess = () => { const r = g.result; const v = r?.by ? r : r?.value ?? r?.v; if (age && v?.by) { v.by.anizip.at = Date.now() - age; s.put(r, ...(s.keyPath ? [] : ['ainfo:5151'])).onsuccess = () => { d.close(); ok(true); }; return; } d.close(); ok(v?.by?.anizip?.eps ? Object.keys(v.by.anizip.eps).length : null); }; g.onerror = () => { d.close(); ok(null); }; }; }), age);
    const kept = await rec(0);
    ok('episode art kept on the device (addresses and words)', kept === 3, kept);
    // (A week: a fresh copy is used without asking again; an older one is asked for again.)
    const before = artAsks; await p.reload(); await p.waitForSelector('.ep-row[data-ep="1"] .ep-name'); await p.waitForTimeout(400);
    ok('art cache: fresh → the host not asked again', artAsks === before && /Lantern Lit/.test(await p.$eval('.ep-row[data-ep="1"] .ep-name', (e) => e.textContent)), { before, artAsks });
    await rec(8 * 86400000);
    await p.reload(); await p.waitForSelector('.ep-row[data-ep="1"] .ep-name'); ok('art cache: older than a week → asked again', await settle(p, () => true) && await (async () => { for (let i = 0; i < 20 && artAsks === before; i++) await p.waitForTimeout(150); return artAsks > before; })(), { before, artAsks });
    await p.context().close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
