// node tests/batchwalk.cjs [en|ar]
// Streaming an episode from a batch, walked in a browser for an anime and for a series: the batches that hold the episode
// first in the list; the next episode (the player's own button) from the same torrent, its own file and nothing fetched
// again; «Watch now · same batch» on the page with a way to another source; an episode the batch lacks said and looked
// for elsewhere; nothing fetched ahead unless switched on, and then the batch's next file only; a stream come in full a
// small line for four seconds, no download card. Everything is on 127.0.0.1 with made-up data: a stand-in engine in the
// place of the phone's (no torrent traffic), a made-up source and add-on, a clip made here. Phone 412x915, PC 1440x900.
// Env: BATCH_SIZES=412,1440  BATCH_SHOTS=<dir>
const { chromium, devices } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en'; const DIST = path.join(__dirname, '..', 'dist');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-batch-')); const SHOTS = process.env.BATCH_SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true }); const CLIP = path.join(MEDIA, 'clip.webm');
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '90', '-c:v', 'libvpx', '-b:v', '80k', '-g', '15', '-c:a', 'libopus', '-b:a', '16k', CLIP]); }
catch { if (process.env.KT_REQUIRE_FFMPEG) { console.log('FAIL ffmpeg is required here (KT_REQUIRE_FFMPEG)'); process.exit(1); } console.log('ffmpeg not available - skipped'); process.exit(0); }
const SIZE = fs.statSync(CLIP).size; const ID = 4242; const TT = 'tt0000888'; const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40), D = 'd'.repeat(40);
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const web = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = p === '/media/clip.webm' ? CLIP : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  const m = /bytes=(\d*)-(\d*)/.exec(q.headers.range || ''); const size = fs.statSync(f).size; if (!size) { r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'content-length': 0 }); r.end(); return; } /* (a part of the app with nothing in it) */ const a = m && m[1] ? Number(m[1]) : 0; const b = m && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  r.writeHead(m ? 206 : 200, { 'content-type': f === CLIP ? 'video/webm' : MIME[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) }); fs.createReadStream(f, { start: a, end: b }).pipe(r);
});
const AL = { id: ID, idMal: 4343, title: { romaji: 'Hoshizora Kissa', english: 'Starlit Cafe', native: '星空喫茶', userPreferred: 'Starlit Cafe' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Slice of Life'], averageScore: 70, popularity: 10, isAdult: false, siteUrl: `https://anilist.co/anime/${ID}`, nextAiringEpisode: null, duration: 24, description: 'Made up.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, mediaListEntry: null };
// (The anime source: one episode's releases when asked for an episode, the show's when asked for all of it.)
const SOURCE = `const G = 1073741824; const r = (title, h, seeders, size, o = {}) => ({ title, link: 'magnet:?xt=urn:btih:' + h.repeat(40), hash: h.repeat(40), seeders, leechers: 1, downloads: 5, size, accuracy: 'medium', ...o });
export default { async test() { return true; }, async single(q) { (globalThis.__asked ||= []).push(q.episode); const e = String(q.episode).padStart(2, '0'); return [r('[Solo] Starlit Cafe - ' + e + ' [1080p][Web].mkv', 'c', 900, 1.4 * G), r('[Solo] Starlit Cafe - ' + e + ' [720p][Web].mkv', 'e', 300, 0.7 * G)]; },
  async batch() { return [r('[Group] Starlit Cafe (01-04) [1080p][BD]', 'a', 120, 6 * G, { type: 'batch', accuracy: 'high' }), r('[Other] Starlit Cafe (01-12) [720p][Batch]', 'f', 60, 8 * G, { type: 'batch' }), r('[Late] Starlit Cafe (05-12) [1080p]', '9', 80, 9 * G, { type: 'batch' }), r('[Solo] Starlit Cafe - 07 [1080p].mkv', '8', 80, 1 * G)]; } };`;
const tvStreams = (e) => [{ name: 'Mock 1080p', title: `Test.Show.S01E0${e}.1080p.WEB-DL\n👤 500 💾 2 GB`, infoHash: D, behaviorHints: { filename: `Test.Show.S01E0${e}.1080p.WEB-DL.mkv` } },
  ...(e <= 3 ? [{ name: 'Mock 1080p', title: `Test Show S01 COMPLETE 1080p BluRay\nTest.Show.S01E0${e}.mkv\n👤 90 💾 3 GB`, infoHash: B, fileIdx: e - 1, behaviorHints: { filename: `Test.Show.S01E0${e}.mkv` } }] : [])];
const http_ = (o) => {
  const j = (x, status = 200) => ({ status, headers: {}, body: JSON.stringify(x) }); const u = decodeURIComponent(o.url);
  if (/graphql\.anilist\.co/.test(u)) return /Media\(id/.test(JSON.parse(o.body || '{}').query || '') ? j({ data: { Media: AL } }) : j({ data: { Page: { pageInfo: { hasNextPage: false }, media: [AL] }, MediaListCollection: { lists: [] } } });
  if (u.includes(`/meta/series/${TT}.json`)) return j({ meta: { id: TT, imdb_id: TT, type: 'series', name: 'Test Show', genres: ['Drama'], year: '2020–', videos: [1, 2, 3, 4, 5].map((e) => ({ id: `${TT}:1:${e}`, season: 1, episode: e, name: `Part ${e}`, released: `2020-01-0${e}T00:00:00.000Z` })) } });
  const m = new RegExp(`mock\\.example\\.test/stream/series/${TT}:1:(\\d+)\\.json`).exec(u); if (m) return j({ streams: tvStreams(Number(m[1])) });
  return j({}, 404);
};
const PROVIDERS = [{ id: 'kurokawa:mock', name: 'Mock index', version: '1', format: 'hayase', code: 'mock', enabled: true, options: {} },
  { id: 'stremio:mock', name: 'Mock add-on', version: '1.0.0', format: 'stremio', code: 'https://mock.example.test', repo: 'https://mock.example.test/manifest.json', media: 'tt', enabled: true, serves: ['stream'], streamRes: { types: ['series', 'movie'], idPrefixes: ['tt'] }, hints: {} }];

const FIXTURE = (lang, port, size, pc) => {
  const FILES = { a: [1, 2, 3, 4].map((n) => `[Group] Starlit Cafe [1080p]/Starlit Cafe - 0${n}.webm`), b: [1, 2, 3].map((n) => `Test Show S01/Test.Show.S01E0${n}.webm`) };
  const E = window.__eng = { tasks: [], removed: [], adds: [], sets: [], subs: [], notes: [], step: 6 };
  const emit = () => { E.tasks = E.tasks.map((x) => ({ ...x, files: x.files.map((f) => ({ ...f })) })); for (const cb of E.subs) cb({ tasks: E.tasks }); };
  const hash = (m) => (/btih:([a-f0-9]{40})/i.exec(m || '') || [])[1] || '';
  setInterval(() => { let moved = false; for (const x of E.tasks) { if (x.state !== 'downloading') continue; for (const f of x.files) if (f.priority) f.done = Math.min(f.size, f.done + Math.ceil(f.size / E.step)); x.total = x.files.filter((f) => f.priority).reduce((n, f) => n + f.size, 0); x.done = x.files.filter((f) => f.priority).reduce((n, f) => n + f.done, 0); x.downSpeed = 1e6; if (x.total && x.done >= x.total) { x.state = 'done'; x.downSpeed = 0; } moved = true; } if (moved) emit(); }, 400);
  const api = {
    addListener: (ev, cb) => { if (ev === 'tasksChanged') E.subs.push(cb); return Promise.resolve({ remove() { E.subs = E.subs.filter((x) => x !== cb); } }); },
    list: async () => ({ tasks: E.tasks }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
    add: async (o) => {
      const h = hash(o.source.magnet); const id = `t${E.adds.length + 1}`; E.adds.push({ id, hash: h, files: o.files ?? null, meta: o.meta });
      const names = FILES[h[0]] || [`Solo/Solo - 0${o.meta?.episode ?? 1}.webm`];
      const t = { id, kind: 'torrent', name: names[0].split('/')[0], source: o.source, infoHash: h, dir: '/sdcard/Download', state: 'metadata', done: 0, total: 0, downSpeed: 0, upSpeed: 0, peers: 3, files: [], meta: o.meta, addedAt: Date.now() };
      E.tasks = [...E.tasks, t]; emit();
      setTimeout(() => { const x = E.tasks.find((y) => y.id === id); if (!x) return; x.files = names.map((p, i) => ({ index: i, path: p, size, done: 0, priority: !o.files || o.files.includes(i) ? 1 : 0 })); x.state = 'downloading'; emit(); }, 500);
      return { task: t };
    },
    setFiles: async (o) => { E.sets.push({ id: o.id, p: [...o.priorities] }); const x = E.tasks.find((y) => y.id === o.id); if (x) { x.files.forEach((f, i) => { f.priority = o.priorities[i] ?? f.priority; }); if (x.files.some((f) => f.priority && f.done < f.size) && x.state === 'done') x.state = 'downloading'; emit(); } return {}; },
    remove: async (o) => { E.removed.push(o.id); E.tasks = E.tasks.filter((x) => x.id !== o.id); emit(); return {}; },
    streamUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/clip.webm?task=${o.id}&f=${o.fileIndex}` }),
    resume: async () => ({}), siblings: async () => ({ paths: [] }), orientation: async () => ({}), pip: async () => ({ ok: true }), pipAuto: async () => ({}), httpRequest: async (o) => window.__http(o),
  };
  const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async (o) => { if (/notif/i.test(String(k))) E.notes.push([k, o]); return {}; }) });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  try {
    localStorage.setItem('kr.lang', lang);
    if (!sessionStorage.getItem('batch-init')) {
      sessionStorage.setItem('batch-init', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime', 'tv'], playerWith: 'app', playerEngine: 'web', subLangs: ['en'], streamKeep: 'keep', animeWatchAuto: true }));
      localStorage.setItem('kt.player', JSON.stringify({ controlsTimeout: 60, autoSubs: false, resume: 'never', autoplayNext: true }));
      localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      localStorage.setItem('kt.anilist.token', 'MADE-UP'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'Test Viewer', scoreFormat: 'POINT_10' }));
    }
  } catch { /* blank */ }
  window.__pills = []; window.__cards = 0;
  new MutationObserver((ms) => { for (const m of ms) { for (const n of m.addedNodes) if (n.classList?.contains('kt-loaded')) window.__pills.push({ at: performance.now(), text: n.textContent }); else if (n.classList?.contains('done-card')) window.__cards++; for (const n of m.removedNodes) if (n.classList?.contains('kt-loaded')) window.__pills[window.__pills.length - 1].gone = performance.now(); } }).observe(document, { childList: true, subtree: true });
  if (pc) document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('pc'));
};

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); const port = web.address().port; const base = `http://127.0.0.1:${port}/`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const W of (process.env.BATCH_SIZES || '412,1440').split(',').map(Number)) {
    const pc = W >= 1000; const H = pc ? 900 : 915; const tag = `${W}x${H} ${LANG}`; const T = (n, c, x) => ok(`[${tag}] ${n}`, c, x);
    const ctx = await br.newContext(pc ? { viewport: { width: W, height: H } } : { ...devices['Pixel 7'], viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.exposeFunction('__http', http_);
    await p.addInitScript(`(${FIXTURE.toString()})(${JSON.stringify(LANG)}, ${port}, ${SIZE}, ${pc})`);
    const shot = async (n) => { if (SHOTS) { await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${n}-${pc ? 'pc' : 'phone'}-${LANG}.png`) }).catch(() => undefined); } };
    const until = (fn, arg, ms = 12000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
    const plays = (id, f) => until(([id, f]) => { const v = document.querySelector('.kt-player:not(.kt-start) video.kt-video'); const s = v && (v.currentSrc || v.src); return !!s && v.readyState >= 1 && new RegExp(`f=${f}$`).test(s) && (!id || s.includes(`task=${id}&`)); }, [id, f], 20000);
    const src = () => p.evaluate(() => { const v = document.querySelector('.kt-player:not(.kt-start) video.kt-video'); return { s: v && (v.currentSrc || v.src), start: document.querySelector('.kt-start')?.innerText, toasts: [...document.querySelectorAll('.toast')].map((x) => x.textContent), sheets: [...document.querySelectorAll('.sheet')].map((x) => x.innerText.slice(0, 160)), adds: window.__eng.adds.map((x) => [x.id, x.hash[0], x.files]) }; });
    const eng = (f) => p.evaluate(f); const clean = () => p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
    const seek = (left) => p.evaluate((left) => { const v = document.querySelector('.kt-player:not(.kt-start) video.kt-video'); v.currentTime = left < 1 ? v.duration * left : v.duration - left; void v.play(); }, left);
    // (The controls' «Next episode», or the playlist's «Next» when the next file is there already.)
    const next = () => p.evaluate(() => { const l = [...document.querySelectorAll('.kt-player:not(.kt-start) button')].filter((b) => !b.hidden && !b.disabled && b.getBoundingClientRect().width); const b = l.find((x) => x.dataset.icon === 'skipNext' || /^(Next episode|Next|الحلقة التالية|التالي)$/.test(x.getAttribute('aria-label') || '')); b?.click(); return b ? b.getAttribute('aria-label') : `none of ${l.length}`; });
    const leave = async () => { await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player:not(.kt-start) .kt-top button[data-icon="back"]')?.click(); }); await p.waitForSelector('.kt-player', { state: 'detached', timeout: 8000 }).catch(() => undefined); await clean(); };
    const groups = () => p.evaluate(() => [...document.querySelectorAll('.stream-list .stream-group')].map((g) => ({ id: g.dataset.source, rows: [...g.querySelectorAll('.result-title')].map((x) => x.textContent) })));
    const setting = (o) => p.evaluate((o) => { const s = JSON.parse(localStorage.getItem('kt.settings')); localStorage.setItem('kt.settings', JSON.stringify({ ...s, ...o })); }, o);
    try {
      await p.goto(base); await p.waitForTimeout(500);
      await p.evaluate(([recs, code]) => new Promise((res, rej) => { const o = indexedDB.open('kurokawa-tools', 1); o.onupgradeneeded = () => { for (const s of ['meta', 'files']) if (!o.result.objectStoreNames.contains(s)) o.result.createObjectStore(s); if (!o.result.objectStoreNames.contains('history')) o.result.createObjectStore('history', { keyPath: 'id' }); }; o.onsuccess = () => { const tx = o.result.transaction(['meta', 'files'], 'readwrite'); tx.objectStore('meta').put(recs, 'anime:providers'); tx.objectStore('files').put(new Blob([code], { type: 'text/javascript' }), 'provider:kurokawa:mock'); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }; o.onerror = () => rej(o.error); }), [PROVIDERS, SOURCE]);

      // ===== an anime =====
      const anime = async () => { await p.goto('about:blank'); await p.goto(`${base}#/anime/${ID}`); await p.waitForSelector('.ep-row[data-ep="2"]', { timeout: 15000 }); await p.waitForTimeout(400); };
      const sheet = async (n) => { await p.evaluate((n) => document.querySelector(`.ep-row[data-ep="${n}"] .ep-title`).click(), n); await p.waitForSelector('.ep-sheet .dest-row.primary'); await p.waitForTimeout(500); return p.evaluate(() => [...document.querySelectorAll('.ep-sheet .dest-row')].map((r) => r.innerText.replace(/\n+/g, ' | '))); };
      await anime(); const s0 = await sheet(1); T('nothing streamed yet: «Watch now» alone', !/same batch|الحزمة نفسها/.test(s0[0]), s0);
      await p.locator('.ep-sheet .dest-row').filter({ hasText: /Choose a release|اختيار إصدار/ }).click(); await p.waitForSelector('.stream-list .stream-group[data-source="batches"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
      const g = await groups(); await shot('1-anime-batches-first');
      T('the list for one episode: the batches that hold it come first of all', g[0]?.id === 'batches' && g[0].rows.length === 2 && g[0].rows.some((x) => x.startsWith('[Group]')) && g[0].rows.some((x) => x.startsWith('[Other]')), g);
      T('…a batch of other episodes and single releases are not in it', !g[0]?.rows.some((x) => /05-12|Solo/.test(x)) && g.some((x) => x.id === 'kurokawa:mock' && x.rows.some((y) => /Solo/.test(y))), g);
      await p.evaluate(() => [...document.querySelectorAll('.stream-group[data-source="batches"] .result-row')].find((x) => x.textContent.includes('[Group]')).click());
      T('episode 1 plays, from its own file of the batch', await plays('t1', 0), await src());
      const e1 = await eng(() => ({ adds: window.__eng.adds, f: window.__eng.tasks[0].files.map((x) => (x.priority ? 1 : 0)) })); T('…only that file is fetched', e1.adds.length === 1 && e1.adds[0].hash[0] === 'a' && e1.f.join() === '1,0,0,0', e1);
      T('the stream come in full: a small line in the player', await until(() => window.__pills.length > 0, null, 15000) && await p.evaluate(() => !!document.querySelector('.kt-player .kt-loaded'))); await shot('2-loaded-line');
      await p.waitForTimeout(4700); const pill = await p.evaluate(() => ({ p: window.__pills, c: window.__cards, n: window.__eng.notes })); T('…gone by itself after four seconds; no download card, no notice', pill.p.length === 1 && pill.p[0].gone - pill.p[0].at > 3800 && pill.p[0].gone - pill.p[0].at < 4800 && pill.c === 0 && !pill.n.length, pill);
      await seek(0.7); await p.waitForTimeout(3000); const off = await eng(() => ({ a: window.__eng.adds.length, f: window.__eng.tasks[0].files.map((x) => (x.priority ? 1 : 0)) }));
      T('past the middle, the switch never touched: nothing is fetched ahead', off.a === 1 && off.f.join() === '1,0,0,0', off);
      const asked0 = await p.evaluate(() => (globalThis.__asked || []).length); const lbl = await next();
      T(`the player's next («${lbl}») goes on in the same batch: episode 2, its own file, the same torrent`, await plays(null, 1) && (await eng(() => window.__eng.adds.every((x) => x.hash[0] === 'a'))), { lbl, ...(await src()) });
      T('…no source was asked for it', (await p.evaluate(() => (globalThis.__asked || []).length)) === asked0); await leave();
      await anime(); const s3 = await sheet(3); await shot('3-anime-watch-now-same-batch');
      T('the page: «Watch now · same batch» with the batch named, and «Choose a release» for another', /Watch now · same batch|المشاهدة الآن · الحزمة نفسها/.test(s3[0]) && /\[Group\]/.test(s3[0]) && s3.slice(1).some((x) => /Choose a release|اختيار إصدار/.test(x)), s3);
      await p.click('.ep-sheet .dest-row.primary'); T('…it plays episode 3 from the batch', await plays(null, 2) && (await eng(() => window.__eng.adds.every((x) => x.hash[0] === 'a'))), await src()); await leave();
      // The switch on: the batch's own next file, never another release.
      await setting({ animePreloadNext: true }); await anime(); await eng(() => { window.__eng.adds = []; }); await sheet(2); await p.click('.ep-sheet .dest-row.primary'); await plays(null, 1); await seek(0.7);
      T('switched on: the next episode is fetched ahead from the batch itself', await until(() => window.__eng.tasks.some((x) => x.infoHash[0] === 'a' && x.files[2]?.priority && x.files[1]?.priority)) && (await eng(() => window.__eng.adds.every((x) => x.hash[0] === 'a'))), await eng(() => ({ adds: window.__eng.adds, t: window.__eng.tasks.map((x) => [x.id, x.state, x.files.map((f) => f.priority)]) }))); await setting({ animePreloadNext: false }); await leave();
      // An episode the batch lacks.
      await anime(); const s5 = await sheet(5); T('an episode the batch lacks: «Watch now» alone', !/same batch|الحزمة نفسها/.test(s5[0]), s5);
      await p.click('.ep-sheet .dest-row.primary'); T('…it is said, and another release is found', await until(() => [...document.querySelectorAll('.toast')].some((x) => /batch|الحزمة/i.test(x.textContent)), null, 8000) && await until(() => window.__eng.adds.some((x) => x.hash[0] !== 'a')), await src()); await shot('4-batch-lacks'); await leave(); await leave();

      // ===== a series =====
      await eng(() => { window.__eng.tasks = []; window.__eng.adds = []; });
      const show = async () => { await p.goto('about:blank'); await p.goto(`${base}#/tv/series/${TT}`); await p.waitForSelector('.ep-row[data-se="1:2"]', { timeout: 15000 }); await p.waitForTimeout(400); };
      const tvSheet = async (n) => { await p.evaluate((n) => document.querySelector(`.ep-row[data-se="1:${n}"] .ep-title`).click(), n); await p.waitForSelector('.ep-sheet .dest-row.primary'); await p.waitForTimeout(300); return p.evaluate(() => [...document.querySelectorAll('.ep-sheet .dest-row')].map((r) => r.innerText.replace(/\n+/g, ' | '))); };
      await show(); await tvSheet(1); await p.locator('.ep-sheet .dest-row').filter({ hasText: /Choose a release|اختيار إصدار/ }).click(); await p.waitForSelector('.stream-list .stream-group[data-source="batches"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
      const tg = await groups(); await shot('5-tv-batches-first'); T('a series: the season pack first of all by its own name, the single release under it', tg[0]?.id === 'batches' && tg[0].rows.length === 1 && /S01 COMPLETE/.test(tg[0].rows[0]) && tg.some((x) => x.id === 'stremio:mock' && x.rows.length === 2), tg);
      await p.click('.stream-group[data-source="batches"] .result-play'); T('…episode 1 plays from it', await plays(null, 0) && (await eng(() => window.__eng.adds.at(-1).hash[0] === 'b')), await src());
      await p.waitForTimeout(1500); const tl = await next(); T(`the player's next («${tl}»): the same pack, episode 2's file`, await plays(null, 1) && (await eng(() => window.__eng.adds.every((x) => x.hash[0] === 'b'))), { tl, ...(await src()) }); await leave();
      await show(); const hero = await p.evaluate(() => ({ t: document.querySelector('.tv-watch-main')?.innerText, say: document.querySelector('.tv-watch-main')?.title, cut: (() => { const s = document.querySelector('.tv-watch-main span'); return s && s.scrollWidth > s.clientWidth + 1; })() })); await shot('6-tv-page-same-batch');
      T('the page\'s own button names the episode, whole, and says it is the same batch', /E1|E2|E3|٢|١|٣/.test(hero.t) && /same batch|الحزمة نفسها/.test(hero.say) && !hero.cut, hero);
      const t3 = await tvSheet(3); await shot('7-tv-watch-now-same-batch'); T('the episode\'s sheet too', /same batch|الحزمة نفسها/.test(t3[0]) && /Test Show S01(?!E)/.test(t3[0]) && /Choose a release|اختيار إصدار/.test(t3[1]), t3);
      await p.click('.ep-sheet .dest-row.primary'); T('…it plays episode 3 from the pack', await plays(null, 2) && (await eng(() => window.__eng.adds.every((x) => x.hash[0] === 'b'))), await src()); await leave();
      T('no page error', errs.length === 0, errs);
    } catch (e) { ok(`[${tag}] the walk ended by itself: ${String(e.message || e).split('\n')[0]}`, false); console.log(String(e.stack).split('\n').filter((l) => /batchwalk/.test(l)).join('\n'), JSON.stringify(await src().catch(() => ''))); await shot('fail'); }
    await ctx.close();
  }
  await br.close(); web.close(); web.closeAllConnections?.(); fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
