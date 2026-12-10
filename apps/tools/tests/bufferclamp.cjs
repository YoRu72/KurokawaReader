// Buffering (src/player/buffer.ts, recoverRows.ts, engine.ts, desktop/extcmd.cjs): the defaults (off: mpv's own);
// every value clamped to its platform's range — a phone's read-ahead and cache 5..120 s in steps of 5, a computer's
// 5..1200 s in steps of 10, the cache at least the read-ahead, the size 50 MB .. the device's top (a phone a
// quarter of its memory, 512 MB unknown, 1024 at most; a computer 2048), never below 25 —; the values as the
// in-app mpv's options and as the outside mpv's request; the shell clamping and refusing that request again; and, in
// a browser, Settings → Player on a phone (the in-app mpv's ranges, no computer row) and on a computer (the outside
// mpv's ranges, no phone row), a value typed past its range kept at the edge, and the phone's mpv opened with them.
const { showGroup } = require('./playergroups.cjs');
const path = require('node:path'); const fs = require('node:fs'); const http = require('node:http'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  // ---- the rules alone
  const out = await esb.build({ entryPoints: [path.join(SRC, 'player/buffer.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const B = (() => { const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; })();
  ok('defaults: off, 45 s cache, 15 s read-ahead, 100 MB', eq(B.clampBuffer(undefined, 'phone'), { on: false, size: 'auto', cacheSecs: 45, readAhead: 15, cacheMb: 100 }));
  ok('phone: 200 s cache → 120 (its top)', B.clampBuffer({ cacheSecs: 200 }, 'phone').cacheSecs === 120);
  ok('computer: 2000 s cache → 1200 (its top)', B.clampBuffer({ cacheSecs: 2000 }, 'pc').cacheSecs === 1200);
  ok('computer: 300 s allowed (a phone keeps 120)', B.clampBuffer({ cacheSecs: 300 }, 'pc').cacheSecs === 300 && B.clampBuffer({ cacheSecs: 300 }, 'phone').cacheSecs === 120);
  ok('read-ahead below 5 → 5; above the top → the top', B.clampBuffer({ readAhead: 1 }, 'phone').readAhead === 5 && B.clampBuffer({ readAhead: 999, cacheSecs: 999 }, 'phone').readAhead === 120);
  ok('the cache is never shorter than the read-ahead', eq((({ cacheSecs, readAhead }) => [cacheSecs, readAhead])(B.clampBuffer({ readAhead: 60, cacheSecs: 20 }, 'phone')), [60, 60]));
  ok('steps: a phone 47 s → 45, a computer 47 s → 50', B.clampBuffer({ cacheSecs: 47 }, 'phone').cacheSecs === 45 && B.clampBuffer({ cacheSecs: 47 }, 'pc').cacheSecs === 50);
  ok('size: 10 MB → 50 (never below 25)', B.clampBuffer({ cacheMb: 10 }, 'phone').cacheMb === 50 && B.clampBuffer({ cacheMb: -5 }, 'pc').cacheMb >= 25);
  ok('size: a phone with 2 GB → at most 512 MB; unknown → 512; 8 GB → 1024 (the cap)', B.clampBuffer({ cacheMb: 4000 }, 'phone', 2).cacheMb === 512 && B.deviceMaxMb('phone') === 512 && B.clampBuffer({ cacheMb: 4000 }, 'phone', 8).cacheMb === 1024);
  ok('size: a computer up to 2048 MB', B.clampBuffer({ cacheMb: 9000 }, 'pc').cacheMb === 2048);
  ok('nonsense values → the defaults', eq(B.clampBuffer({ on: 'yes', cacheSecs: 'x', readAhead: NaN, cacheMb: null }, 'pc'), { on: false, size: 'auto', cacheSecs: 50, readAhead: 15, cacheMb: 100 }));
  ok('stored before the sizes: on → custom, off → auto; an unknown size → auto', B.clampBuffer({ on: true }, 'pc').size === 'custom' && B.clampBuffer({ on: false }, 'pc').size === 'auto' && B.clampBuffer({ size: 'huge' }, 'pc').size === 'auto');
  const med = B.mpvBufferOptions(B.clampBuffer({ size: 'medium' }, 'pc'), 'pc');
  ok('a size: Harbor\'s medium on a computer (300 s, 120 s ahead, 512 MiB, 64 MiB back, wait 4 s)', eq(med, { cache: 'yes', 'cache-secs': '300', 'demuxer-readahead-secs': '120', 'demuxer-max-bytes': '512MiB', 'demuxer-max-back-bytes': '64MiB', 'cache-pause-initial': 'yes', 'cache-pause-wait': '4' }), med);
  const small = B.mpvBufferOptions(B.clampBuffer({ size: 'small' }, 'pc'), 'pc');
  ok('small: no initial wait', small['cache-secs'] === '60' && small['demuxer-max-bytes'] === '150MiB' && small['cache-pause-initial'] === 'no' && small['cache-pause-wait'] === '0', small);
  const mx = B.mpvBufferOptions(B.clampBuffer({ size: 'max' }, 'pc'), 'pc'); const mxp = B.mpvBufferOptions(B.clampBuffer({ size: 'max' }, 'phone', 2), 'phone', 2);
  ok('max: a computer 1800 s and 2 GiB; a phone kept to its 120 s and its memory (2 GB → 512 MiB)', mx['cache-secs'] === '1800' && mx['demuxer-max-bytes'] === '2048MiB' && mxp['cache-secs'] === '120' && mxp['demuxer-max-bytes'] === '512MiB' && mxp['demuxer-max-back-bytes'] === '256MiB', [mx, mxp]);
  ok('auto: nothing sent', eq(B.mpvBufferOptions(B.clampBuffer({ size: 'auto', on: true }, 'pc'), 'pc'), {}));
  ok('a computer\'s mpv opens with a computer\'s ranges, a phone\'s with a phone\'s (engine.ts)', /clampBuffer\(getSettings\(\)\.playerBuffer, plat, mem\), plat, mem\)/.test(fs.readFileSync(path.join(SRC, 'player/engine.ts'), 'utf8')) && /nativePlatformIs\('desktop'\) \? 'pc' : 'phone'/.test(fs.readFileSync(path.join(SRC, 'player/engine.ts'), 'utf8')));
  ok('a size for the outside mpv: within its 1200 s', eq(B.extBufferRequest(B.clampBuffer({ size: 'max' }, 'pc')), { secs: 1200, readahead: 1200, mb: 2048 }));
  const L = B.bufferLimits('phone'); const LP = B.bufferLimits('pc');
  ok('limits as shown: phone 5..120 step 5, computer 5..1200 step 10', L.cacheSecs.max === 120 && L.cacheSecs.step === 5 && LP.cacheSecs.max === 1200 && LP.cacheSecs.step === 10);
  ok('off: no mpv options, no request', eq(B.mpvBufferOptions(B.clampBuffer({}, 'phone')), {}) && B.extBufferRequest(B.clampBuffer({}, 'pc')) === undefined);
  const on = B.clampBuffer({ on: true, cacheSecs: 90, readAhead: 20, cacheMb: 200 }, 'phone');
  ok('on: mpv options', eq(B.mpvBufferOptions(on), { cache: 'yes', 'cache-secs': '90', 'demuxer-readahead-secs': '20', 'demuxer-max-bytes': '200MiB' }), B.mpvBufferOptions(on));
  ok('on: the outside mpv request', eq(B.extBufferRequest(on), { secs: 90, readahead: 20, mb: 200 }));

  // ---- the shell checks and builds it again (desktop/extcmd.cjs; extplayer.rs's twin in relaylogic.rs has a test of its own)
  const X = require('../desktop/extcmd.cjs');
  const base = { target: 'https://cdn.test/a.mkv', title: 'A', subs: [] };
  const c1 = X.check({ ...base, cache: { secs: 5000, readahead: 1, mb: 99999 } }, []);
  ok('shell: past the ranges → clamped (1200 s, 5 s, 2048 MB)', c1.req && eq(c1.req.cache, { readahead: 5, secs: 1200, mb: 2048 }), c1);
  ok('shell: another key in it → refused', X.check({ ...base, cache: { secs: 10, readahead: 5, mb: 50, script: 'x' } }, []).error === 'cache');
  ok('shell: a word for a number → refused', X.check({ ...base, cache: { secs: '10; rm', readahead: 5, mb: 50 } }, []).error === 'cache');
  const a1 = X.build('mpv', X.check({ ...base, cache: { secs: 90, readahead: 20, mb: 200 } }, []).req, '').args;
  ok('shell: mpv gets the cache arguments before the address', ['--cache=yes', '--cache-secs=90', '--demuxer-readahead-secs=20', '--demuxer-max-bytes=200MiB'].every((x) => a1.includes(x)) && a1.indexOf('--cache=yes') < a1.indexOf('--'), a1);
  const a2 = X.build('mpv', X.check(base, []).req, '').args;
  ok('shell: none asked → no cache arguments', !a2.some((x) => /cache|demuxer/.test(x)), a2);
  const a3 = X.build('vlc', X.check({ ...base, cache: { secs: 90, readahead: 20, mb: 200 } }, []).req, '').args;
  ok('shell: another player gets none', !a3.some((x) => /cache|demuxer/.test(x)), a3);

  // ---- Settings → Player on a phone and on a computer; the phone's mpv opened with them
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const base2 = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const errors = [];
  // (Screenshots only with --shots <dir>.)
  const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  for (const kind of ['phone', 'pc']) {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 900 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind}: ${e.message}`));
    await ctx.route(/raw\.githubusercontent\.com|api\.github\.com/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript((k) => {
      window.__calls = [];
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {} }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else {
        const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
        const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
        const plugin = new Proxy({ addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
          mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); }, mpvClose: async () => undefined, localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }) },
        { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' })); }
    }, kind);
    await p.goto(base2 + '#/settings/player'); await p.waitForSelector('.kt-buffer-rows', { timeout: 15000 }).catch(() => undefined);
    if (await p.$('#player.collapsed')) await p.click('#player > h3').catch(() => undefined);
    await showGroup(p, 'buffer');
    const rows = await p.$('.kt-buffer-rows'); ok(`${kind}: Settings → Player has Buffering`, !!rows);
    if (!rows) { await ctx.close(); continue; }
    ok(`${kind}: it says it is mpv's buffer, nothing about another player`, /mpv reads ahead/.test(await rows.innerText()) && !/outside|in-app/.test(await rows.innerText()));
    const first = { rows: await rows.innerText(), pick: await p.$eval('.kt-buf-size', (e) => e.textContent).catch(() => null), nums: !!(await p.$('.kt-buffer-rows .kt-buf-num')) };
    ok(`${kind}: a size choice, auto at first, no custom numbers`, /Buffer size/.test(first.rows) && /Auto/.test(first.pick || '') && !first.nums, first);
    await p.click('.kt-buf-size'); await p.waitForTimeout(250);
    const opts = await p.$$eval('.sheet-body .dest-row .name', (es) => es.map((e) => e.textContent));
    ok(`${kind}: the sizes auto, small, medium, large, maximum, custom, with this platform's values`, opts.length === 6 && /^Auto$/.test(opts[0]) && (kind === 'pc' ? /Maximum · 1800 s · 2048 MB/ : /Maximum · 120 s/).test(opts[4]) && /^Custom$/.test(opts[5]), opts);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P06-buffer-sizes-${kind === 'pc' ? 'pc1280' : 'phone412'}.png`) });
    await p.locator('.sheet-body .dest-row').nth(5).click(); await p.waitForSelector('.kt-buffer-rows .kt-buf-num', { timeout: 4000 });
    const txt = await p.$eval('.kt-buffer-rows', (e) => e.innerText);
    ok(`${kind}: the ranges are this platform's (${kind === 'pc' ? '5–1200' : '5–120'} seconds)`, new RegExp(kind === 'pc' ? '5–1200 seconds' : '5–120 seconds').test(txt) && !new RegExp(kind === 'pc' ? '5–120 seconds' : '5–1200 seconds').test(txt), txt);
    const all = await p.$eval('.settings-body', (e) => e.textContent);
    if (kind === 'pc') ok('pc: no engine choice, no fallback to another player', !/Playback engine|Switch engine after an error|Engine for this title|Use mpv when the in-app player fails/.test(all));
    else ok('phone: no computer-only row (the outside mpv), no engine choice (mpv only)', !/Use mpv when the in-app player fails/.test(all) && !/Playback engine|Switch engine after an error/.test(all));
    // (A value typed past the top is kept at the top.)
    const cache = p.locator('.kt-buffer-rows .kt-buf-num').nth(1); await cache.fill('99999'); await cache.dispatchEvent('change'); await p.waitForTimeout(300);
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerBuffer);
    ok(`${kind}: a cache past the top kept at ${kind === 'pc' ? 1200 : 120} s`, stored && stored.on === true && stored.size === 'custom' && stored.cacheSecs === (kind === 'pc' ? 1200 : 120), stored);
    const sizes = await p.$$eval('.kt-buffer-rows .row, .kt-buffer-rows .kt-buf-num', (es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(`${kind}: rows and fields tall enough to touch (≥ ${kind === 'pc' ? 40 : 48} px)`, sizes.every((hh) => hh >= (kind === 'pc' ? 40 : 48)), sizes);
    const boxes = await p.$$eval('.kt-buffer-rows .kt-buf-num', (es) => es.map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }));
    ok(`${kind}: the number fields do not touch`, boxes.every((b, i) => i === 0 || b[0] - boxes[i - 1][1] >= 4), boxes);
    await p.locator('.kt-buffer-rows').scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P06-buffer-${kind === 'pc' ? 'pc1280' : 'phone412'}.png`) });
    if (kind === 'phone') {
      // (The phone's mpv opened with them: a download played in the app.)
      await p.goto(base2 + '#/'); await p.waitForSelector('.task-card', { timeout: 15000 }); await p.click('.task-card button[aria-label="Play"]');
      await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
      await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined);
      const open = (await p.evaluate(() => window.__calls)).find((x) => x[0] === 'open');
      ok('phone: mpv opened with the cache options (clamped)', open && open[2].cache === 'yes' && open[2]['cache-secs'] === '120' && open[2]['demuxer-readahead-secs'] === '15' && open[2]['demuxer-max-bytes'] === '100MiB', open && open[2]);
    }
    await ctx.close();
  }
  await br.close(); web.close();
  ok('no page errors', errors.length === 0, errors);
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
