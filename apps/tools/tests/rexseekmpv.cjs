// node tests/rexseekmpv.cjs
// The phone player on mpv (the Android plugin and mpv faked, nothing real reached) with choices taken from another
// player: «Play when opened» off — mpv opened paused and never told to play —; «Ask» that does not resume by itself —
// opened at the start, «Watched up to 0:40 · Resume» over the picture, Resume seeking there —; «Precise seeking» —
// mpv's hr-seek=yes and a drag on the seek bar seeking exact frames —; mpv waiting for its cache — the ring with
// mpv's cache-buffering-state, «42%», gone when it plays —; «Loading circle» off hides the ring.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c || x === undefined ? '' : JSON.stringify(x)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();

(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch();
  const run = async (prefs) => {
    const p = await br.newPage({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((prefs) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__cache = 42;
      const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      const plugin = new Proxy({
        addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }),
        mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); },
        mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
        mpvGet: async (o) => ({ value: o.name === 'cache-buffering-state' ? String(window.__cache) : null }),
        localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }),
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ playerWith: 'app', playerPauseOverlay: false }));
      localStorage.setItem('kt.player', JSON.stringify(prefs)); localStorage.setItem('kt.player.memory', JSON.stringify({ '/sdcard/Download/Film.mkv': { pos: 40, duration: 90, at: Date.now() } }));
    }, prefs);
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card'); await p.click('.task-card button[aria-label="Play"]');
    await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 10000 }).catch(() => undefined);
    const calls = () => p.evaluate(() => window.__calls);
    return { p, errors, calls };
  };

  { const { p, errors, calls } = await run({ autoplayOnOpen: false, preciseSeek: true, resume: 'ask', autoResumeAsk: false });
    const open = (await calls()).find((x) => x[0] === 'open');
    ok('«Play when opened» off: mpv opened paused', open && open[2].paused === true, open && open[2]);
    ok('«Ask» that does not resume: mpv opened at the start', open && !('start' in open[2]), open && open[2]);
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: true }); e('mpv', { prop: 'time-pos', value: 0 }); });
    await p.waitForSelector('.kt-resume-pill', { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(300);
    let c = await calls();
    ok('«Play when opened» off: never told to play', !c.some((x) => x[0] === 'set' && x[1] === 'pause' && (x[2] === 'no' || x[2] === false)), c.filter((x) => x[1] === 'pause'));
    ok('«Precise seeking»: hr-seek=yes', c.some((x) => x[0] === 'set' && x[1] === 'hr-seek' && x[2] === 'yes'));
    const pill = await p.textContent('.kt-resume-pill').catch(() => '');
    ok('«Watched up to 0:40 · Resume» over the picture', /Watched up to 0:40/.test(pill) && /Resume/.test(pill), pill);
    await p.click('.kt-resume-pill .kt-resume-act').catch(() => undefined); await p.waitForTimeout(300); c = await calls();
    ok('Resume: sought to 0:40', c.some((x) => x[0] === 'cmd' && x[1] === 'seek' && Math.abs(Number(x[2]) - 40) < 0.01), c.filter((x) => x[1] === 'seek'));
    // ---- a drag on the seek bar: exact seeks
    await p.evaluate(() => { window.__emit('mpv', { event: 'restart' }); window.__emit('mpv', { prop: 'time-pos', value: 40 }); });
    const b = await p.evaluate(() => { const r = document.querySelector('.kt-seek').getBoundingClientRect(); return { y: r.top + r.height / 2, l: r.left, w: r.width }; });
    const n0 = (await calls()).length;
    await p.mouse.move(b.l + b.w * 0.3, b.y); await p.mouse.down(); for (let i = 1; i <= 6; i++) { await p.mouse.move(b.l + b.w * (0.3 + 0.05 * i), b.y); await p.waitForTimeout(120); } await p.mouse.up(); await p.waitForTimeout(300);
    const drags = (await calls()).slice(n0).filter((x) => x[0] === 'cmd' && x[1] === 'seek' && x[3] && x[3] !== 'absolute');
    ok('«Precise seeking»: a drag on the bar seeks exact frames', drags.length > 0 && drags.every((x) => x[3] === 'absolute+exact'), drags);
    // ---- waiting for the cache: the percent in the ring (the drag's last seek landed first)
    await p.evaluate(() => window.__emit('mpv', { event: 'restart' }));
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'paused-for-cache', value: true }); });
    await p.waitForSelector('.kt-centre.busy .kt-loadpct:not([hidden])', { timeout: 5000 }).catch(() => undefined);
    const pct = await p.evaluate(() => { const e = document.querySelector('.kt-loadpct'); return e && !e.hidden ? { text: e.textContent, shown: getComputedStyle(e).display !== 'none' } : null; });
    ok('waiting for its cache: «42%» in the ring', pct && pct.text === '42%' && pct.shown, pct);
    await p.evaluate(() => { window.__cache = 77; }); await p.waitForTimeout(700);
    ok('…following mpv as it loads', (await p.textContent('.kt-loadpct')) === '77%');
    await p.evaluate(() => { window.__emit('mpv', { event: 'restart' }); window.__emit('mpv', { prop: 'paused-for-cache', value: false }); }); await p.waitForTimeout(400);
    ok('…gone once it plays', await p.evaluate(() => document.querySelector('.kt-loadpct').hidden && !document.querySelector('.kt-centre').classList.contains('busy')));
    ok('no page errors', errors.length === 0, errors); await p.close(); }

  { const { p, errors } = await run({ loadingCircle: false });
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 40 }); e('mpv', { prop: 'paused-for-cache', value: true }); });
    await p.waitForSelector('.kt-centre.busy', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(800);
    const ring = await p.evaluate(() => ({ busy: document.querySelector('.kt-centre').classList.contains('busy'), ring: getComputedStyle(document.querySelector('.kt-centre'), '::after').display, pct: getComputedStyle(document.querySelector('.kt-loadpct')).display }));
    ok('«Loading circle» off: no ring and no percent while it waits', ring.busy && ring.ring === 'none' && ring.pct === 'none', ring);
    ok('…and «Resumed from 0:40 · Restart» when «Always» resumes', /Resumed from 0:40/.test(await p.textContent('.kt-resume-pill').catch(() => '')));
    ok('no page errors', errors.length === 0, errors); await p.close(); }

  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
