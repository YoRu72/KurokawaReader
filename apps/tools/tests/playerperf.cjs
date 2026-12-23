// node tests/playerperf.cjs — cheap, steady guards for the player's work while it plays (PERF1; the full measuring tool
// is tests/perf-player.cjs, local only). On a made-up clip with a styled subtitle, playing with the controls hidden:
//  · no timer or frame callback set by the app fires more than 5 times a second (the page's own work is driven by
//    the video's events, not by polling);
//  · the time, the seek bar and its spoken value are not touched while the controls are hidden (no style, layout or
//    attribute work at every timeupdate), and they are right again the moment the controls come back;
//  · the media session is not told the position while the video simply plays (only on a jump, a stall, a start);
//  · opening the subtitle sheet blocks the page for no task longer than 200 ms.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-pperf-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '40', '-c:v', 'libvpx', '-b:v', '400k', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
catch { if (process.env.KT_REQUIRE_FFMPEG) { console.log('FAIL ffmpeg is required here (KT_REQUIRE_FFMPEG)'); process.exit(1); } console.log('ffmpeg not available — skipped'); process.exit(0); }
const ts = (s) => `0:00:${String(s).padStart(2, '0')}.00`;
const ass = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 640', 'PlayResY: 360', '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, Bold, Alignment, MarginV', 'Style: Default,Made Up Sans,28,&H00FFFFFF,&H00000000,0,2,20', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'];
for (let s = 0; s < 38; s += 2) ass.push(`Dialogue: 0,${ts(s)},${ts(s + 3)},Default,,0,0,0,,{\\fad(200,200)}A made-up line ${s}`, `Dialogue: 0,${ts(s + 1)},${ts(s + 2)},Default,,0,0,0,,{\\move(10,10,300,200)}سطر ${s}`);
fs.writeFileSync(path.join(MEDIA, 'clip.ass'), ass.join('\n') + '\n');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webm': 'video/webm', '.wasm': 'application/wasm', '.ass': 'text/plain' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 180000).unref();
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
}).listen(0, '127.0.0.1', async () => {
  const port = web.address().port; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const pc of [false, true]) {
    const L = pc ? 'pc:' : 'phone:';
    const ctx = await br.newContext({ viewport: pc ? { width: 1280, height: 800 } : { width: 412, height: 915 }, hasTouch: !pc, isMobile: !pc }); const p = await ctx.newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((port) => {
      const P = (window.__pp = { fires: {}, longs: [], pos: 0 });
      const site = () => ((new Error().stack || '').split('\n').slice(3).find((l) => /assets\//.test(l)) || '?').trim();
      const st = window.setTimeout, si = window.setInterval, raf = window.requestAnimationFrame; const c = (k) => { P.fires[k] = (P.fires[k] || 0) + 1; };
      window.setTimeout = function (f, ms, ...a) { if (typeof f !== 'function') return st(f, ms, ...a); const k = 'timeout ' + site(); return st(function (...x) { c(k); return f.apply(this, x); }, ms, ...a); };
      window.setInterval = function (f, ms, ...a) { if (typeof f !== 'function') return si(f, ms, ...a); const k = 'interval ' + site(); return si(function (...x) { c(k); return f.apply(this, x); }, ms, ...a); };
      window.requestAnimationFrame = function (f) { const k = 'raf ' + site(); return raf(function (t) { c(k); return f(t); }); };
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longs.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch { /* none */ }
      if (navigator.mediaSession) { const o = navigator.mediaSession.setPositionState?.bind(navigator.mediaSession); navigator.mediaSession.setPositionState = (x) => { P.pos++; try { o?.(x); } catch { /* none */ } }; }
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' })); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.player.hint', '1');
      const task = { id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now() };
      const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: ['/sdcard/Download/clip.ass'] }), packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: null, size: 0 }, mpv: { version: null, size: 0 } }) };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
    }, port);
    await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
    await p.evaluate(() => [...document.querySelectorAll('.task-card button')].find((b) => /Play/.test(b.getAttribute('aria-label') || ''))?.click());
    await p.waitForFunction(() => { const v = document.querySelector('.kt-video'); return v && v.currentTime > 1; }, null, { timeout: 30000 });
    await p.waitForFunction(() => document.querySelector('.kt-player')?.classList.contains('hide-ui'), null, { timeout: 15000 }).catch(() => undefined);
    ok(`${L} the controls hid by themselves while playing`, await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui')));
    // (Watched for 6 s: the bar and the time untouched, callbacks counted.)
    const r = await p.evaluate(() => new Promise((done) => {
      const P = window.__pp; const f0 = { ...P.fires }; const pos0 = P.pos; let touched = 0;
      const mo = new MutationObserver((l) => { touched += l.length; }); for (const q of ['.kt-time', '.kt-played', '.kt-knob', '.kt-seek', '.kt-buf']) for (const e of document.querySelectorAll(`.kt-player ${q}`)) mo.observe(e, { attributes: true, childList: true, characterData: true, subtree: true });
      const t0 = performance.now(); const v = document.querySelector('.kt-video'); const c0 = v.currentTime;
      setTimeout(() => { mo.disconnect(); const secs = (performance.now() - t0) / 1000; const per = {}; for (const [k, n] of Object.entries(P.fires)) { const d = n - (f0[k] || 0); if (d) per[k] = Math.round((d / secs) * 10) / 10; } done({ touched, per, pos: P.pos - pos0, played: v.currentTime - c0, hidden: document.querySelector('.kt-player').classList.contains('hide-ui') }); }, 6000);
    }));
    ok(`${L} it played the while, controls hidden (${r.played.toFixed(1)} s)`, r.played > 4 && r.hidden, r);
    const worst = Object.entries(r.per).sort((a, b) => b[1] - a[1])[0];
    ok(`${L} no timer or frame callback of the app fires more than 5 times a second`, !worst || worst[1] <= 5, r.per);
    ok(`${L} the time and the seek bar untouched while hidden`, r.touched === 0, r.touched);
    ok(`${L} the media session not told the position while it simply plays`, r.pos === 0, r.pos);
    // (The controls called back as a reader does: a tap on a phone, the mouse moved on a computer; Shift+O only says the time now.)
    if (pc) { await p.mouse.move(400, 300); await p.mouse.move(420, 320); } else await p.tap('.kt-stage', { position: { x: 200, y: 150 } }); await p.waitForTimeout(600);
    ok(`${L} the controls are back`, await p.evaluate(() => !document.querySelector('.kt-player').classList.contains('hide-ui')));
    const back = await p.evaluate(() => { const v = document.querySelector('.kt-video'); const s = Math.floor(v.currentTime); const txt = document.querySelector('.kt-time').textContent; const m = /(\d+):(\d\d)/.exec(txt); const shown = m ? Number(m[1]) * 60 + Number(m[2]) : -1; const w = parseFloat(document.querySelector('.kt-played').style.width); return { s, shown, w, want: (v.currentTime / v.duration) * 100, now: document.querySelector('.kt-seek').getAttribute('aria-valuenow') }; });
    ok(`${L} controls back: the time, the bar and its value right at once`, Math.abs(back.shown - back.s) <= 1 && Math.abs(back.w - back.want) < 3 && Math.abs(Number(back.now) - back.s) <= 1, back);
    const L0 = await p.evaluate(() => window.__pp.longs.length);
    await p.evaluate(() => document.querySelector('.kt-top [data-icon="subtitles"]').click()); await p.waitForSelector('.sheet, .pcx-pop', { timeout: 5000 }); await p.waitForTimeout(400);
    const longest = await p.evaluate((n) => Math.max(0, ...window.__pp.longs.slice(n)), L0);
    ok(`${L} the subtitle sheet opens with no task over 200 ms (${Math.round(longest)} ms)`, longest <= 200, longest);
    ok(`${L} no page errors`, !errors.length, errors);
    await ctx.close();
  }
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
});
