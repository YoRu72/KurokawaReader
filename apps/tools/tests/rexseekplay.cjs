// node tests/rexseekplay.cjs
// The phone player's seek bar and start taken from another player, in the browser (the Android plugin faked, a 40 s
// WebM made by ffmpeg and served here, nothing real reached):
// - a tap on the bar seeks when the finger lifts, not when it lands;
// - a drag counts from where playback was; brought back near where it began: «Release to cancel», the knob shrunk,
//   and letting go puts the video back and plays on; a drag farther lands where it was left;
// - Bookmarks: one sheet of chapters and bookmarks, «Add bookmark here» at its head; a bookmark held is renamed;
//   drawn on the bar; a tap within 8 px of it lands exactly on it;
// - the time left at 2× is half;
// - with «Seek only by dragging», «Show controls when a video starts» off, «Keep the screen on while paused»,
//   «Wavy», «Play when opened» off and a kept place: opened paused at the place with «Resumed from 0:20 · Restart»,
//   Restart goes to the start, the controls go once it plays, the wave drawn, a pause keeps the screen on, a tap on
//   the bar does nothing.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-rexseek-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '40', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg', '.webm': 'video/webm' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c || x === undefined ? '' : JSON.stringify(x)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const KEY = '/sdcard/Download/clip.webm';

(async () => {
  const web = serve().listen(0); const port = web.address().port;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const open = async (prefs, memory) => {
    const p = await br.newPage({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(([port, prefs, memory]) => {
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerPauseOverlay: false }));
      localStorage.setItem('kt.player', JSON.stringify(prefs)); if (memory) localStorage.setItem('kt.player.memory', JSON.stringify(memory));
      const task = { id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now() - 30e3 };
      window.__keep = [];
      const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: [] }), openWith: async () => {}, keepScreen: async (o) => { window.__keep.push(o.on); } };
      const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
    }, [port, prefs, memory]);
    await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
    await p.click('.task-card button[aria-label="Play"]'); await p.waitForSelector('.kt-player video.kt-video');
    await p.waitForFunction(() => document.querySelector('.kt-video').duration > 30, null, { timeout: 15000 });
    const cdp = await p.context().newCDPSession(p);
    const tp = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
    const bar = () => p.evaluate(() => { const b = document.querySelector('.kt-seek').getBoundingClientRect(); return { y: b.top + b.height / 2, l: b.left, w: b.width }; });
    const now = () => p.evaluate(() => document.querySelector('.kt-video').currentTime);
    const set = (at, play) => p.evaluate(([at, play]) => { const v = document.querySelector('.kt-video'); v.currentTime = at; if (play) void v.play(); else v.pause(); }, [at, play]);
    const showUi = async () => { if (await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui'))) { const r = await p.evaluate(() => { const s = document.querySelector('.kt-stage').getBoundingClientRect(); return { x: s.left + s.width * 0.5, y: s.top + s.height * 0.2 }; }); await tp('touchStart', [[9, r.x, r.y]]); await tp('touchEnd', []); await p.waitForTimeout(450); } };
    return { p, errors, tp, bar, now, set, showUi };
  };

  // ==== the defaults (the remaining time shown)
  { const { p, errors, tp, bar, now, set, showUi } = await open({ showRemaining: true });
    await set(2, true); await p.waitForTimeout(300); await showUi(); let b = await bar();
    // ---- a tap: nothing when the finger lands, the place when it lifts
    await tp('touchStart', [[1, b.l + b.w * 0.75, b.y]]); await p.waitForTimeout(250); const down = await now();
    await tp('touchEnd', []); await p.waitForTimeout(400); const up = await now();
    ok('tap: no seek when the finger lands', down < 5, { down });
    ok('tap: the place when it lifts', Math.abs(up - 30) < 1.2, { up });
    // ---- a drag brought back near where it began: «Release to cancel», back there and playing on
    await set(30, true); await p.waitForTimeout(300); await showUi(); b = await bar();
    await tp('touchStart', [[1, b.l + b.w * 0.2, b.y]]);
    for (let i = 1; i <= 4; i++) { await tp('touchMove', [[1, b.l + b.w * (0.2 + 0.03 * i), b.y]]); await p.waitForTimeout(50); }
    const mid = await p.evaluate(() => ({ text: document.querySelector('.kt-cancel-note')?.textContent, on: !document.querySelector('.kt-cancel-note')?.hidden, cancel: document.querySelector('.kt-seek').classList.contains('kt-cancel'), paused: document.querySelector('.kt-video').paused }));
    ok('drag: near where it began says «Release to cancel», the knob shrunk, the video waiting', mid.text === 'Release to cancel' && mid.on && mid.cancel && mid.paused, mid);
    await tp('touchEnd', []); await p.waitForTimeout(600);
    ok('drag: the words gone when it is let go', await p.evaluate(() => document.querySelector('.kt-cancel-note').hidden));
    const back = await p.evaluate(() => ({ t: document.querySelector('.kt-video').currentTime, paused: document.querySelector('.kt-video').paused }));
    ok('drag: let go there, back where it began and playing on', Math.abs(back.t - 30.3) < 1.5 && !back.paused, back);
    // ---- a drag farther: counted from the place (30 s), not from under the finger
    await set(30, true); await p.waitForTimeout(300); await showUi(); b = await bar();
    await tp('touchStart', [[1, b.l + b.w * 0.6, b.y]]);
    for (let i = 1; i <= 5; i++) { await tp('touchMove', [[1, b.l + b.w * (0.6 - 0.1 * i), b.y]]); await p.waitForTimeout(50); }
    await tp('touchEnd', []); await p.waitForTimeout(600); const far = await now();
    ok('drag: half the bar back from 30 s lands at 10 s (relative), not at 10 % under the finger', Math.abs(far - 10) < 1.5, { far });
    // ---- the stops sheet: add, hold to rename
    await set(20, false); await p.waitForTimeout(300); await showUi();
    await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Bookmarks' }).click();
    await p.waitForSelector('.sheet[data-menu="stops"] .kt-stop-add');
    ok('stops sheet: «Add bookmark here» at its head, with the time', /Add bookmark here\s*0:20/.test(await p.textContent('.kt-stop-add')), await p.textContent('.kt-stop-add'));
    await p.click('.kt-stop-add'); await p.waitForTimeout(200);
    ok('stops sheet: the bookmark listed (lit: it is where playback is) and drawn on the bar', (await p.$$('.kt-stops .kt-stop.bookmark.on')).length === 1 && (await p.$$('.kt-seek .kt-bm')).length === 1);
    const row = await p.evaluate(() => { const r = document.querySelector('.kt-stops .kt-stop.bookmark').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await tp('touchStart', [[2, row.x, row.y]]); await p.waitForTimeout(900); await tp('touchEnd', []);
    await p.waitForSelector('.sheet[data-menu="bookmark-edit"] input', { timeout: 3000 }).catch(() => undefined);
    const editing = !!(await p.$('.sheet[data-menu="bookmark-edit"] input'));
    ok('stops sheet: a bookmark held opens its name and Delete', editing && !!(await p.$('.sheet[data-menu="bookmark-edit"] .kt-bm-del')));
    if (editing) { await p.fill('.sheet[data-menu="bookmark-edit"] input', 'The sign'); await p.click('.sheet[data-menu="bookmark-edit"] .btn.primary'); await p.waitForTimeout(250); }
    const named = await p.evaluate((k) => ({ row: document.querySelector('.kt-stops .kt-stop.bookmark .name')?.textContent, kept: JSON.parse(localStorage.getItem('kt.player.memory'))[k]?.marks?.[0]?.label }), KEY);
    ok('stops sheet: renamed, in the list and kept', named.row === 'The sign' && named.kept === 'The sign', named);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    // ---- a tap 5 px off the bookmark lands on it
    await set(2, false); await p.waitForTimeout(300); await showUi(); b = await bar();
    await tp('touchStart', [[3, b.l + b.w * 0.5 + 5, b.y]]); await tp('touchEnd', []); await p.waitForTimeout(400);
    const snapped = await now(); ok('snap: a tap 5 px off the bookmark lands exactly on it', Math.abs(snapped - 20) < 0.06, { snapped });
    // ---- the time left at 2×
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.playbackRate = 2; v.currentTime = 20; }); await p.waitForTimeout(500); await showUi(); await p.waitForTimeout(200);
    const left = await p.textContent('.kt-time.end'); ok('remaining: half at 2× (20 s left reads 0:10)', /0:10/.test(left), left);
    ok('no page errors', errors.length === 0, errors); await p.close(); }

  // ==== the other choices, and a kept place
  { const { p, errors, tp, bar, now, showUi } = await open({ seekNoTap: true, controlsOnPlay: false, keepScreenPaused: true, seekStyle: 'wave', autoplayOnOpen: false, resume: 'always' }, { [KEY]: { pos: 20, duration: 40, at: Date.now() } });
    await p.waitForSelector('.kt-resume-pill', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(800);
    const st = await p.evaluate(() => ({ paused: document.querySelector('.kt-video').paused, t: document.querySelector('.kt-video').currentTime, ui: !document.querySelector('.kt-player').classList.contains('hide-ui'), pill: document.querySelector('.kt-resume-pill')?.textContent }));
    ok('«Play when opened» off: opened paused at the kept place, with its controls', st.paused && Math.abs(st.t - 20) < 0.5 && st.ui, st);
    ok('resume pill: «Resumed from 0:20 · Restart»', /Resumed from 0:20/.test(st.pill ?? '') && /Restart/.test(st.pill ?? ''), st.pill);
    await p.click('.kt-resume-pill .kt-resume-act'); await p.waitForTimeout(400);
    ok('resume pill: Restart goes to the start, the pill gone', (await now()) < 0.5 && !(await p.$('.kt-resume-pill')));
    // (Still paused well past recovery's 12 s first-frame wait: an open paused on purpose is never «kicked» into playing.)
    await p.waitForTimeout(13500);
    ok('«Play when opened» off: still paused 14 s later', await p.evaluate(() => document.querySelector('.kt-video').paused));
    // ---- the wave drawn (the controls showing, something played)
    await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 12; }); await p.waitForTimeout(500);
    const ink = await p.evaluate(() => { const c = document.querySelector('.kt-seek .kt-wave'); if (!c || !c.width) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
    ok('«Wavy»: the played part drawn on the bar\'s canvas', ink > 50, { ink });
    // ---- plays: the controls go
    await p.click('.kt-play'); await p.waitForFunction(() => !document.querySelector('.kt-video').paused, null, { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(700);
    ok('«Show controls when a video starts» off: hidden once it plays', await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui')));
    // ---- a pause keeps the screen on
    await p.evaluate(() => { window.__keep = []; document.querySelector('.kt-video').pause(); }); await p.waitForTimeout(300);
    ok('«Keep the screen on while paused»: not let go at a pause', !(await p.evaluate(() => window.__keep.includes(false))), await p.evaluate(() => window.__keep));
    // ---- a tap on the bar does nothing
    await showUi(); const b = await bar(); const before = await now();
    await tp('touchStart', [[1, b.l + b.w * 0.8, b.y]]); await tp('touchEnd', []); await p.waitForTimeout(400);
    ok('«Seek only by dragging»: a tap on the bar does not seek', Math.abs((await now()) - before) < 0.5, { before, after: await now() });
    ok('no page errors', errors.length === 0, errors); await p.close(); }

  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
