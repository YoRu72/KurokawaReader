// node tests/abmarks.cjs [en|ar] — the A/B marks that feed the cutter, on a stubbed phone (mpv): A set at one place,
// the player moved on, B pressed → B is the new place and A is unchanged — also while mpv is still seeking (a stream:
// the seek takes seconds, mpv's own time still says the old place and its stale events keep coming; the screen's
// watchdog read it back and B landed on A: «The end must come after the start»); B pressed before A (swapped, not an
// error); B with no A (asks for A); the clip sheet opened with those A and B; in Arabic the strip's A and B (left to right
// as the seek bar) still set A and B. The A/B rules alone too (src/player/abStrip.ts).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esbuild = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const LANGS = process.argv.includes('ar') ? ['ar'] : process.argv.includes('en') ? ['en'] : ['en', 'ar'];
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();

// The rules alone.
{
  const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/player/abStrip.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const m = { exports: {} }; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports); const AB = m.exports;
  let r = AB.setB({ a: 50, b: null }, 40); ok('rules: B before A → swapped (A 40, B 50), not refused', r.ok && r.marks.a === 40 && r.marks.b === 50, r);
  r = AB.setB({ a: 50, b: null }, 50.05); ok('rules: B on A itself → refused', !r.ok);
  r = AB.setB({ a: null, b: null }, 40); ok('rules: B with no A → refused (asks for A)', !r.ok);
  r = AB.setB({ a: 30, b: null }, 50); ok('rules: B after A → set, A unchanged', r.ok && r.marks.a === 30 && r.marks.b === 50);
}

const fmt = (s) => { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };
(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of LANGS) {
    const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript((lang) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__seeks = [];
      window.__mpv = { 'time-pos': '30.000000', duration: '1420.000000', pause: 'yes', sid: '0', 'secondary-sid': 'no', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }]) };
      // (A slow seek, as on a stream: mpv answers the old place until __finishSeek(); its stale time-pos event comes too.)
      window.__finishSeek = () => { const s = window.__seeks[window.__seeks.length - 1]; if (s === undefined) return; window.__mpv['time-pos'] = String(s); window.__emit('mpv', { prop: 'time-pos', value: s }); window.__emit('mpv', { event: 'restart' }); };
      const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
        addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
        mpvOpen: async () => { setTimeout(() => window.__emit('mpv', { event: 'loaded' }), 100); }, mpvSet: async () => undefined, mpvClose: async () => undefined,
        mpvCommand: async (o) => { const a = o.args || o.command || []; if (a[0] === 'seek') { const old = Number(window.__mpv['time-pos']); window.__seeks.push(Number(a[1])); setTimeout(() => window.__emit('mpv', { prop: 'time-pos', value: old }), 50); } },
        mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
        localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }), ffmpeg: async () => ({ code: 1, log: '' }), ffprobe: async () => ({ json: '{}' }),
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.player', JSON.stringify({ abSeparate: true })); // (the A/B chip used below: «Separate A/B button») localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    }, lang);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
    await p.click(`.task-card button[aria-label="${lang === 'ar' ? await p.evaluate(() => document.querySelector('.task-card button[aria-label]')?.getAttribute('aria-label')) : 'Play'}"]`);
    await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(1500);
    const marks = () => p.evaluate(() => ({ a: document.querySelector('.kt-abpill [data-id="a"] .kt-fs-sub')?.textContent ?? '', b: document.querySelector('.kt-abpill [data-id="b"] .kt-fs-sub')?.textContent ?? '', flash: document.querySelector('.kt-hpill.kt-say')?.textContent ?? '' }));
    const tap = async (id) => { await p.evaluate((id) => document.querySelector(`.kt-abpill [data-id="${id}"]`).click(), id); await p.waitForTimeout(150); };
    // The player's own seek (what the seek bar and the keys call): the adapter's currentTime set.
    const seekTo = async (s) => { await p.evaluate((s) => { const v = document.querySelector('.kt-mpv-video'); v.currentTime = s; v.dispatchEvent(new Event('timeupdate')); }, s); await p.waitForTimeout(120); };
    // The A/B strip: opened from the bar's A/B chip (which sets A at once), then cleared.
    await p.evaluate((l) => [...document.querySelectorAll('.kt-chip')].find((x) => x.getAttribute('aria-label') === l)?.click(), lang === 'ar' ? 'التحكّم في «أ/ب»' : 'A/B controls');
    await p.waitForTimeout(300); const hasStrip = !!(await p.$('.kt-abpill')); ok(`${lang}: the A/B strip is open`, hasStrip);
    if (!hasStrip) { await ctx.close(); continue; }
    await tap('clear'); await p.waitForTimeout(100);
    // Left to right in every language, as the seek bar: A on the left in Arabic too. Its labels and actions match.
    const order = await p.evaluate(() => [...document.querySelectorAll('.kt-abpill .kt-fs-btn')].map((b) => ({ id: b.dataset.id, text: b.querySelector('b')?.textContent ?? '', x: b.getBoundingClientRect().x })));
    const A0 = order.find((o) => o.id === 'a'), B0 = order.find((o) => o.id === 'b');
    ok(`${lang}: the strip's A says «A» and B says «B», A on the left (left to right in every language)`, A0.text === 'A' && B0.text === 'B' && A0.x < B0.x, order);
    // 1) A at 0:30 (paused), the player moved to 0:50 — mpv still seeking, its stale time arriving —, B pressed after the watchdog ran.
    await tap('a'); let m = await marks(); ok(`${lang}: A set at 0:30`, m.a === '0:30', m);
    await seekTo(50); await p.waitForTimeout(1600); // (the watchdog reads mpv's place every second)
    await tap('b'); m = await marks();
    ok(`${lang}: B pressed at 0:50 while mpv still seeks → B 0:50, A unchanged, no «end must come after the start»`, m.b === '0:50' && m.a === '0:30', m);
    await p.evaluate(() => window.__finishSeek()); await p.waitForTimeout(300);
    const time = await p.evaluate(() => document.querySelector('.kt-mpv-video').currentTime); ok(`${lang}: after the seek the player is at 0:50`, Math.abs(time - 50) < 0.6, time);
    // 2) B before A: A at 0:50, the player at 0:40, B → swapped.
    await tap('clear'); await tap('a'); await seekTo(40); await p.evaluate(() => window.__finishSeek()); await p.waitForTimeout(300); await tap('b'); m = await marks();
    ok(`${lang}: B before A → swapped (A 0:40, B 0:50)`, m.a === '0:40' && m.b === '0:50', m);
    // 3) B with no A: asks for A, sets nothing.
    await tap('clear'); await tap('b'); m = await marks(); ok(`${lang}: B with no A → asks for A, nothing set`, !m.a && !m.b, m);
    // 4) Playing: A, the picture runs on (mpv's time moves), B.
    await seekTo(100); await p.evaluate(() => window.__finishSeek()); await p.waitForTimeout(200); await tap('a');
    await p.evaluate(() => { window.__mpv.pause = 'no'; window.__emit('mpv', { prop: 'pause', value: false }); window.__mpv['time-pos'] = '112.000000'; window.__emit('mpv', { prop: 'time-pos', value: 112 }); }); await p.waitForTimeout(300);
    await tap('b'); m = await marks(); ok(`${lang}: while playing → A 1:40, B 1:52`, m.a === '1:40' && m.b === '1:52', m);
    // 5) The clip sheet opens with them.
    await tap('cut'); await p.waitForTimeout(800);
    const sheet = await p.evaluate(() => [...document.querySelectorAll('.cut-time')].map((x) => x.value));
    ok(`${lang}: the clip sheet opens with A 00:01:40 and B 00:01:52`, sheet[0]?.startsWith('00:01:40') && sheet[1]?.startsWith('00:01:52'), sheet);
    ok(`${lang}: no page error`, errs.length === 0, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  if (fails) { console.log(`${fails} failed`); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
