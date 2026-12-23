// node tests/localcomplete.cjs — PLY2 F1: a file complete on disk is ALWAYS played as a local file. On a stubbed phone
// (mpv): a torrent stopped after it finished («paused», not seeding — state is not «done») whose video is whole on
// disk opens by its PATH, never through the torrent stream, and a stall shows no «Waiting for peers»; a video still
// coming from an active torrent streams as before and may say «Waiting for peers»; once the file completes while it
// plays, the peers line goes without reopening. Alone: the completeness rule.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
globalThis.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const task = (state, done) => ({ id: 't1', kind: 'torrent', name: 'Show', source: { magnet: 'magnet:?xt=urn:btih:x' }, dir: '/sdcard/Download', state, done, total: 1000, downSpeed: 0, upSpeed: 0, peers: 0, files: [{ index: 0, path: 'Show/Show 04.mkv', size: 1000, done, priority: 1 }], addedAt: 1, engine: 'native' });

(async () => {
  try {
    const S = await load('player/source.ts');
    ok('alone: a whole file of a stopped torrent is complete', S.fileComplete?.(task('paused', 1000), 0) === true);
    ok('alone: a part file is not', S.fileComplete?.(task('downloading', 400), 0) === false);
    ok('alone: a done task is', S.fileComplete?.({ ...task('done', 0), files: [{ index: 0, path: 'a.mkv', size: 0, done: 0, priority: 1 }] }, 0) === true);
  } catch (e) { ok('alone: module', false, String(e.message).slice(0, 200)); }
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const run = async (name, tk, after) => {
    const ctx = await br.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript((tk) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__task = tk;
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
        addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [window.__task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
        mpvOpen: async (o) => { window.__calls.push(['open', o.url]); }, mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async () => undefined, mpvClose: async () => undefined,
        localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }), streamUrl: async () => { window.__calls.push(['streamUrl']); return { url: 'http://127.0.0.1:9/t1/0' }; },
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    }, tk);
    const r0 = {}; const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    // (The download's page: its Play / Stream button — where the owner opened the finished torrent. On a phone the button
    // of a video whole on disk is the strip on top (src/views/readyStrip.ts), named «Play · …»; it stands alone.)
    const buttons = () => p.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => (b.getAttribute('aria-label') || b.textContent).trim()).filter((x) => /^(Play|Play while downloading|Stream)( ·|$)/.test(x)));
    await p.goto(`http://127.0.0.1:${port}/#/task/t1`); for (let i = 0; i < 75 && !(await buttons()).length; i++) await p.waitForTimeout(200);
    r0.labels = await buttons(); r0.label = r0.labels[0];
    await p.evaluate((l) => [...document.querySelectorAll('button')].find((b) => b.offsetParent && (b.getAttribute('aria-label') || b.textContent).trim() === l)?.click(), r0.label);
    await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 5 }); e('mpv', { prop: 'paused-for-cache', value: true }); });
    await p.waitForTimeout(2800);
    const r = { labels: r0.labels, calls: await p.evaluate(() => window.__calls.filter((x) => x[0] !== 'set')), wait: await p.evaluate(() => { const w = document.querySelector('.kt-wait'); return w && !w.hidden ? w.textContent : ''; }) };
    await after(r, p); ok(`${name}: no page errors`, !errs.length, errs); await ctx.close();
  };
  await run('stopped, whole on disk', task('paused', 1000), async (r) => {
    const open = r.calls.find((x) => x[0] === 'open');
    ok('stopped, whole on disk: opened by its path', open && open[1] === '/sdcard/Download/Show/Show 04.mkv', r.calls);
    ok('stopped, whole on disk: no torrent stream asked', !r.calls.some((x) => x[0] === 'streamUrl'), r.calls);
    ok('stopped, whole on disk: no «Waiting for peers»', !/peers/i.test(r.wait), r.wait);
    ok('stopped, whole on disk: its button says Play, not Stream', r.labels.length > 0 && r.labels.every((l) => /^Play( ·|$)/.test(l)), r.labels);
  });
  await run('still coming', task('downloading', 400), async (r, p) => {
    const open = r.calls.find((x) => x[0] === 'open');
    ok('still coming: streamed', open && /\/t1\/0$/.test(open[1]) && r.calls.some((x) => x[0] === 'streamUrl'), r.calls);
    ok('still coming: a stall may say «Waiting for peers»', /peers/i.test(r.wait), r.wait);
    await p.evaluate(() => { window.__task = { ...window.__task, state: 'seeding', done: 1000, files: [{ ...window.__task.files[0], done: 1000 }] }; }); await p.waitForTimeout(2500);
    const w2 = await p.evaluate(() => { const w = document.querySelector('.kt-wait'); return w && !w.hidden ? w.textContent : ''; });
    ok('completed while playing: the peers line gone without reopening', !/peers/i.test(w2) && (await p.evaluate(() => window.__calls.filter((x) => x[0] === 'open').length)) === 1, w2);
  });
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
