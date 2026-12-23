// node tests/playerdl.cjs [en|ar] (needs a build with KR_META=1, as the preflight's and the release's are): «Download this video» in the player (D14,
// src/player/dlNow.ts) on a stubbed phone with the in-app mpv faked. An online video (opened with its own address and
// headers, as a stream is) has the tool in the tools grid — not on the bar —; its menu starts the download (the
// engine given the address, its headers, a name with the extension, sequential), then shows the percentage with
// Cancel, then «Show in folder» once done. A video of the app's own downloads (no online address) has no such tool.
// KT_SHOTS=<dir>: pictures. No network.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const A = require('./uiaudit.cjs');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en'; const SHOTS = process.env.KT_SHOTS; const DIST = path.join(__dirname, '..', 'dist');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 180000).unref();
(async () => {
  const meta = path.join(__dirname, '..', 'meta.json'); if (!fs.existsSync(meta)) { console.log('FAIL no meta.json (build with KR_META=1)'); process.exit(1); }
  const out = Object.entries(JSON.parse(fs.readFileSync(meta, 'utf8')).outputs).find(([, o]) => o.entryPoint === 'src/views/player.ts'); if (!out) { console.log('FAIL no chunk for views/player.ts'); process.exit(1); }
  const CHUNK = '/' + out[0].replace(/^dist\//, '');
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-playerdl-'));
  // (the committed 30 s VP8 fixture — no ffmpeg needed, so the preflight's machines run this too)
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'clip-320x180.webm'), path.join(MEDIA, 'clip.webm'));
  const web = http.createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html'; const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': A.mime(f) }); fs.createReadStream(f).pipe(res); }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`; const URL_ = `${BASE}/media/clip.webm`;
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, colorScheme: 'dark', hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  await A.stubShell(ctx, { pc: false, lang: LANG, base: BASE, theme: 'dark' });
  await ctx.addInitScript(() => { window.__added = []; window.__tasks = []; const C = window.Capacitor; const k = C.Plugins.KurokawaTools;
    C.Plugins.KurokawaTools = new Proxy(k, { get: (t, x) => (x === 'add' ? async (o) => { window.__added.push(o); const task = { id: 'v1', kind: 'http', name: o.name, source: o.source, dir: '/d', state: 'queued', done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: Date.now(), meta: o.meta }; window.__tasks = [task]; return { task }; } : x === 'list' ? async () => ({ tasks: window.__tasks }) : t[x]) }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${BASE}/#/`); await p.waitForSelector('.view', { timeout: 15000 }); await sleep(500);
  const open = async (opts) => {
    await p.evaluate(([chunk, url, opts]) => import(chunk).then((m) => m.openPlayer(opts.origin ? '' : url, 'Lantern Grove 01', { ...opts, ...(opts.origin ? { inAppUrl: async () => url } : {}) })), [CHUNK, URL_, opts]);
    await p.waitForSelector('.kt-player', { timeout: 10000 }); await sleep(700);
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1420 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 312 }); }); await sleep(300);
  };
  const grid = async () => { await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player [data-icon="grid"]')?.click(); }); await sleep(600); };
  const tool = () => p.$('.kt-tool-grid [data-tool="download"]');
  // ---- an online video
  await open({ origin: { url: URL_, headers: { Referer: 'https://site.example/' } }, meta: { title: 'Lantern Grove', anilistId: 4242, episode: 1 } });
  ok('not on the bar', !(await p.$('.kt-player [data-tool="download"]')));
  await grid(); ok('online video: «Download this video» in the tools grid', !!(await tool()));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `playerdl-grid-${LANG}.png`) });
  await (await tool()).click(); await p.waitForSelector('.kt-dlnow [data-act="download"]', { timeout: 5000 }).catch(() => undefined);
  ok('its menu: idle, one Download button', await p.$eval('.kt-dlnow', (e) => e.dataset.state).catch(() => '') === 'idle' && !!(await p.$('.kt-dlnow [data-act="download"]')));
  if (SHOTS) { await sleep(400); await p.screenshot({ path: path.join(SHOTS, `playerdl-idle-${LANG}.png`) }); }
  await p.click('.kt-dlnow [data-act="download"]'); await sleep(500);
  const add = await p.evaluate(() => window.__added[0]);
  ok('started: the address, its headers, the name with its extension, in order', !!add && add.source.url.endsWith('/media/clip.webm') && add.source.headers?.Referer === 'https://site.example/' && add.name === 'Lantern Grove 01.webm' && add.sequential === true && add.meta?.anilistId === 4242, add);
  await p.evaluate(() => { const x = { ...window.__tasks[0], state: 'downloading', done: 40e6, total: 100e6, downSpeed: 2e6 }; window.__tasks = [x]; window.__emit('tasksChanged', { tasks: [x] }); }); await sleep(300);
  const dl = await p.evaluate(() => ({ state: document.querySelector('.kt-dlnow')?.dataset.state, line: document.querySelector('.kt-dlnow-line')?.textContent, cancel: !!document.querySelector('.kt-dlnow [data-act="close"]') }));
  ok('downloading: the percentage and Cancel', dl.state === 'downloading' && /40|٤٠/.test(dl.line ?? '') && dl.cancel, dl);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `playerdl-downloading-${LANG}.png`) });
  await p.evaluate(() => { const x = { ...window.__tasks[0], state: 'done', done: 100e6, total: 100e6, downSpeed: 0 }; window.__tasks = [x]; window.__emit('tasksChanged', { tasks: [x] }); }); await sleep(300);
  ok('done: «Show in folder»', await p.$eval('.kt-dlnow', (e) => e.dataset.state).catch(() => '') === 'done' && !!(await p.$('.kt-dlnow [data-act="folder"]')));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `playerdl-done-${LANG}.png`) });
  // («Show in folder» on a phone is the app's own Files: the video lets go, or Files would open unseen under it.)
  await p.evaluate(() => { const k = window.Capacitor.Plugins.KurokawaTools; k.filesRoots ??= async () => ({ roots: [] }); document.querySelector('.kt-dlnow [data-act="folder"]').click(); }); await p.waitForFunction(() => location.hash.startsWith('#/files') && !document.querySelector('.kt-player'), null, { timeout: 8000 }).catch(() => undefined);
  const inFiles = await p.evaluate(() => ({ h: decodeURIComponent(location.hash), player: !!document.querySelector('.kt-player'), sheet: !!document.querySelector('.sheet') })); ok('its tap: Files at the folder, the player gone from over it', inFiles.h.startsWith('#/files?p=/d&f=Lantern Grove 01.webm') && !inFiles.player && !inFiles.sheet, inFiles);
  await p.evaluate(() => window.__ktBack.goBack()); await sleep(600); ok('Back: the page the video was opened from', await p.evaluate(() => (location.hash || '#/') === '#/' && !document.querySelector('.kt-player')));
  // ---- a video of the app's own (no online address): no such tool
  await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()); document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close')); }); await p.waitForFunction(() => !document.querySelector('.kt-player'), null, { timeout: 5000 }).catch(() => undefined);
  await open({ localPath: '/videos/Lantern Grove 01.webm' }); await grid();
  ok('a file of its own: no «Download this video»', !!(await p.$('.kt-tool-grid')) && !(await tool()));
  ok('no page errors', !errs.length, errs.slice(0, 3));
  await br.close(); web.close(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
