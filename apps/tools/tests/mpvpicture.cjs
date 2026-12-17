// node tests/mpvpicture.cjs [shotsDir]: the picture tools ported from the other player (REX) on a stubbed phone with
// mpv (no real file, no network): a default zoom and pan applied at open; the direct decoder left for the copying one
// while a picture tool is on (said once); a pinch below 100 % and a two-finger move that pans with the zoom; the zoom
// sheet (50…800 %, − and +, offsets, «Advanced zoom» → video-scale-x/y, «Set as default»); the aspect ratios (REX's,
// your own checked and added, an override for mpv); the looks reaching mpv (temperature as a filter) with their line;
// the frame's number and count from mpv's estimates. With a folder: pictures of each, English and Arabic, upright and
// on its side.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.argv[2] || '';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
async function run(br, port, lang, vp) {
  const tag = `${lang} ${vp.width}x${vp.height}`; const ctx = await br.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 }); const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.addInitScript((lang) => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
    window.__props = { 'estimated-frame-number': '1234', 'estimated-frame-count': '34000', 'container-fps': '23.976', 'video-params/w': '1920', 'video-params/h': '800', duration: '1420', 'hwdec-current': 'mediacodec' };
    const task = { id: 't1', kind: 'http', name: 'Made up film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Made up film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    const plugin = new Proxy({
      addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }), mpvGet: async (o) => ({ value: window.__props[o.name] ?? null }),
      mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); },
      mpvSet: async (o) => { window.__calls.push(['set', o.name, String(o.value)]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
      localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kr.lang', lang); const st = JSON.parse(localStorage.getItem('kt.settings') || '{}'); st.playerWith = 'app'; localStorage.setItem('kt.settings', JSON.stringify(st));
    // (The reader's choices: the direct decoder, a default zoom of 150 % moved a little right.)
    localStorage.setItem('kt.player', JSON.stringify({ hwdec: 'direct', defaultZoom: 1.5, defaultPanX: 0.1, fabMode: 'frames' }));
  }, lang);
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card'); await p.click('.task-card button[aria-label]:is([aria-label="Play"], [aria-label="تشغيل"])').catch(async () => { await p.click('.task-card .btn.primary, .task-card button >> nth=0'); });
  await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 });
  await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 8000 }).catch(() => undefined);
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1420 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: true }); e('mpv', { prop: 'time-pos', value: 51.4 }); });
  await p.waitForTimeout(500);
  const calls = () => p.evaluate(() => window.__calls); const last = (c, n) => [...c].reverse().find((x) => x[0] === 'set' && x[1] === n)?.[2];
  const closeSheets = () => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
  let c = await calls();
  ok(`[${tag}] the default zoom and pan at open (150 %, +0.1)`, last(c, 'video-zoom') === Math.log2(1.5).toFixed(3) && last(c, 'video-pan-x') === '0.1000', [last(c, 'video-zoom'), last(c, 'video-pan-x')]);
  ok(`[${tag}] direct decoder + a zoom: the copying decoder and mpv's output, said once`, last(c, 'hwdec') === 'mediacodec-copy' && /^gpu/.test(last(c, 'vo') || '') && await p.evaluate(() => document.querySelectorAll('.toast').length >= 1), [last(c, 'hwdec'), last(c, 'vo')]);
  if (SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-1-open-default-zoom-toast.png`) }); }
  await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
  // pinch: fingers together (below 100 %), then apart while the pair moves right (the pan follows the midpoint)
  const box = await p.$eval('.kt-stage', (s) => { const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.36 }; }); // (above the paused picture's big play button)
  // (Real touches through the browser's own input, so the pointers are the browser's, as on a phone.)
  const cdp = await ctx.newCDPSession(p); const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const pinch = async (from, to, dx) => {
    await touch('touchStart', [[box.x - from / 2, box.y], [box.x + from / 2, box.y]]); await p.waitForTimeout(80);
    for (let i = 1; i <= 10; i++) { const d = from + ((to - from) * i) / 10, m = (dx * i) / 10; await touch('touchMove', [[box.x + m - d / 2, box.y], [box.x + m + d / 2, box.y]]); await p.waitForTimeout(16); }
    await touch('touchEnd', []); await p.waitForTimeout(100);
  };
  await p.evaluate(() => { window.__calls.length = 0; }); await pinch(200, 60, 0); c = await calls();
  const z1 = Number(last(c, 'video-zoom')); ok(`[${tag}] G10 a pinch goes below 100 % (video-zoom < 0, ≥ −1)`, z1 < 0 && z1 >= -1, last(c, 'video-zoom'));
  ok(`[${tag}] G12 below 100 % the pan is held at the centre`, last(c, 'video-pan-x') === '0.0000', last(c, 'video-pan-x'));
  await p.evaluate(() => { window.__calls.length = 0; }); await pinch(60, 300, 60); c = await calls();
  const z2 = Number(last(c, 'video-zoom')), px = Number(last(c, 'video-pan-x')), mx = (2 ** z2 - 1) / (2 * 2 ** z2);
  ok(`[${tag}] G11 apart while moving right: zoomed in and moved right, held inside the edges`, z2 > 0 && px > 0 && px <= mx + 1e-4, { z2, px, mx });
  await p.waitForTimeout(200);
  const mem = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /kt\.player\.memory/.test(x)); const m = k ? JSON.parse(localStorage.getItem(k)) : {}; return Object.values(m)[0] || {}; });
  ok(`[${tag}] G13 the pan kept with the zoom`, typeof mem.panX === 'number' && Math.abs(mem.panX - px) < 1e-3 && mem.zoom > 1, mem);
  // zoom sheet
  await p.click('.kt-bottom button[aria-label]:is([aria-label="Tools"], [aria-label="الأدوات"])').catch(() => undefined); await p.waitForSelector('.kt-tool-grid', { timeout: 4000 }).catch(() => undefined);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-tool-grid .kt-tool')].find((x) => x.querySelector('svg') && /zoom|تكبير|التكبير/i.test(x.textContent)); b && b.click(); });
  await p.waitForSelector('.sheet[data-menu="zoom"]', { timeout: 4000 });
  const z = await p.evaluate(() => { const s = document.querySelector('.sheet[data-menu="zoom"]'); const r = s.querySelectorAll('input[type=range]'); return { n: r.length, min: r[0].min, max: r[0].max, steps: s.querySelectorAll('.kt-zoom-step').length, adv: !!s.querySelector('.switch-row input[type=checkbox]'), axesHidden: s.querySelector('.kt-zoom-axes').hidden, stepW: Math.min(...[...s.querySelectorAll('.kt-zoom-step')].map((b) => b.getBoundingClientRect().width)) }; });
  ok(`[${tag}] zoom sheet: 50…800 %, − and + (48 px), two offsets, «Advanced zoom» off`, z.min === '50' && z.max === '800' && z.steps === 2 && z.stepW >= 47.5 && z.n >= 3 && z.adv && z.axesHidden, z);
  await p.evaluate(() => { window.__calls.length = 0; }); await p.click('.sheet[data-menu="zoom"] .kt-zoom-step >> nth=1'); c = await calls();
  ok(`[${tag}] + steps the zoom by 1 %`, !!last(c, 'video-zoom'));
  await p.locator('.sheet[data-menu="zoom"] .switch-row', { has: p.locator('small') }).first().click(); await p.waitForTimeout(100);
  ok(`[${tag}] «Advanced zoom» on: the two axes shown`, await p.evaluate(() => !document.querySelector('.sheet[data-menu="zoom"] .kt-zoom-axes').hidden));
  await p.evaluate(() => { window.__calls.length = 0; const r = document.querySelector('.sheet[data-menu="zoom"] .kt-zoom-axes input[type=range]'); r.value = '130'; r.dispatchEvent(new Event('input', { bubbles: true })); }); c = await calls();
  ok(`[${tag}] horizontal zoom 130 % → video-scale-x 1.3`, last(c, 'video-scale-x') === '1.300', last(c, 'video-scale-x'));
  await p.evaluate(() => { const r = document.querySelectorAll('.sheet[data-menu="zoom"] > .sheet-body input[type=range], .sheet[data-menu="zoom"] input[type=range]')[1]; r.value = '-20'; r.dispatchEvent(new Event('input', { bubbles: true })); }); c = await calls();
  ok(`[${tag}] horizontal offset slider −20 % → video-pan-x −0.2`, last(c, 'video-pan-x') === '-0.2000', last(c, 'video-pan-x'));
  if (SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-2b-zoom-sheet-advanced.png`) }); await p.evaluate(() => document.querySelector('.kt-zoom-row').scrollIntoView({ block: 'end' })); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-2a-zoom-sheet.png`) }); }
  await p.click('.sheet[data-menu="zoom"] [data-act="zoom-default"]'); await p.waitForTimeout(100);
  const pr = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')));
  ok(`[${tag}] «Set as default» keeps the zoom, pan and axes for every video`, Math.abs(pr.defaultPanX + 0.2) < 1e-6 && pr.defaultScaleX === 1.3 && pr.advancedZoom === true && pr.defaultZoom > 1, pr);
  ok(`[${tag}] «Set as default» then greyed (it is the default)`, await p.evaluate(() => document.querySelector('[data-act="zoom-default"]').disabled));
  await closeSheets();
  // More → Video: aspect ratios and looks
  { const r = await p.$eval('.kt-stage', (st) => { const q = st.getBoundingClientRect(); return { x: q.left, y: q.top + q.height * 0.36 }; }); const four = [0, 1, 2, 3].map((i) => [r.x + 60 + i * 40, r.y]); await touch('touchStart', four); await p.waitForTimeout(60); await touch('touchEnd', []); }
  await p.waitForSelector('.sheet .dest-row', { timeout: 4000 }).catch(() => undefined);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet .dest-row, .sheet button')].find((x) => /^(Picture|الصورة)/.test(x.textContent.trim())); b && b.click(); });
  await p.waitForSelector('.kt-aspects', { timeout: 4000 });
  const chips = await p.$$eval('.kt-aspects .chips .chip', (e) => e.map((x) => x.textContent));
  ok(`[${tag}] REX's ratios offered (16:10, 32:9, 2.35:1, 2.39:1)`, ['16:10', '32:9', '2.35:1', '2.39:1'].every((r) => chips.some((x) => x.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) === r)), chips);
  await p.evaluate(() => { window.__calls.length = 0; }); await p.locator('.kt-aspects .chip').nth(chips.findIndex((x) => /2[.٫]?35|٢[.٫]٣٥/.test(x))).click(); c = await calls();
  ok(`[${tag}] 2.35:1 forced on mpv (video-aspect-override)`, last(c, 'video-aspect-override') === '2.35:1', last(c, 'video-aspect-override'));
  await p.fill('.kt-aspects .kt-aspect-n >> nth=0', '40'); await p.fill('.kt-aspects .kt-aspect-n >> nth=1', '1'); await p.click('[data-act="aspect-add"]');
  ok(`[${tag}] a ratio past 10:1 refused, said`, (await p.textContent('.kt-aspect-err')).length > 3);
  if (SHOTS) { await p.evaluate(() => document.querySelector('.kt-aspects').scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-3-aspect-invalid.png`) }); }
  await p.fill('.kt-aspects .kt-aspect-n >> nth=0', '3'); await p.fill('.kt-aspects .kt-aspect-n >> nth=1', '2'); await p.evaluate(() => { window.__calls.length = 0; }); await p.click('[data-act="aspect-add"]'); c = await calls();
  ok(`[${tag}] your own 3:2 added, kept and forced`, last(c, 'video-aspect-override') === '3:2' && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).customAspects)).join() === '3:2' && !!(await p.$('.kt-aspect-own .kt-aspect-del')));
  if (SHOTS) { await p.waitForTimeout(200); await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-4-aspect-own.png`) }); }
  // a look: «Warm» reaches mpv; its line under the chips
  await p.evaluate(() => { window.__calls.length = 0; const b = [...document.querySelectorAll('.sheet .chips .chip')].find((x) => /^(Warm|دافئ|ウォーム|따뜻|暖)/.test(x.textContent.trim())); b && b.click(); }); c = await calls();
  ok(`[${tag}] «Warm» on mpv: its temperature as a filter`, /colorbalance/.test(last(c, 'vf') || ''), last(c, 'vf'));
  ok(`[${tag}] the look's line shown`, (await p.textContent('.kt-look-hint')).length > 3);
  const sharp = await p.evaluate(() => { const r = [...document.querySelectorAll('.sheet input[type=range]')].find((x) => x.min === '-100' && x.max === '100' && x.closest('label')?.textContent.match(/Sharp|حد|シャープ|선명|锐/)); return r ? r.min : null; });
  ok(`[${tag}] sharpness reaches below 0 (soften)`, sharp === '-100');
  if (SHOTS) { await p.evaluate(() => document.querySelector('.kt-look-hint').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-5-looks.png`) }); }
  await closeSheets();
  // frames: mpv's estimates
  await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-player button[aria-label]')].find((x) => /^(Frames and A\/B|الإطارات وA\/B)$/.test(x.getAttribute('aria-label'))); b && b.click(); });
  await p.waitForSelector('.kt-framepad .kt-fp-info', { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(300);
  const fi = await p.evaluate(() => document.querySelector('.kt-framepad .kt-fp-info')?.textContent || '');
  ok(`[${tag}] frame n / total from mpv (1234 / 34000)`, /1234 \/ 34000|١٢٣٤ \/ ٣٤٠٠٠/.test(fi.replace(/[\u2066\u2069]/g, '')), { fi, labels: await p.evaluate(() => [...document.querySelectorAll('.kt-player button[aria-label]')].map((x) => x.getAttribute('aria-label'))) });
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${lang}-${vp.width}x${vp.height}-6-frame-number.png`) });
  ok(`[${tag}] no page errors`, !errors.length, errors);
  await ctx.close();
}
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port; const br = await chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try { for (const lang of SHOTS ? ['en', 'ar'] : ['en']) for (const vp of SHOTS ? [{ width: 390, height: 844 }, { width: 844, height: 390 }] : [{ width: 390, height: 844 }]) await run(br, port, lang, vp); }
  catch (e) { ok('ran to the end', false, String(e && e.stack || e)); }
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
