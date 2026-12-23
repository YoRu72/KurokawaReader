// The pause overlay (src/player/pauseOverlay.ts): the time left at the speed, the clock time it ends at (HH:MM,
// digits 0-9), when it is due (5 s paused and 5 s with no input, nothing in the way). In a browser (a computer and a
// phone, English and Arabic): after 5 s paused the title, the episode, the time left, «ends at», the synopsis line
// (not on a phone: compact), the controls making way; a key, a pointer move or a touch takes it away and it comes
// back after another 5 s; playing takes it away; not before 5 s; with Settings' switch off, never. Its colours: the
// app's dark ones (no yellow, amber or orange). Shots only with --shots <dir>. KR_REAL_VIDEO=<file> (local only):
// the time left on a real episode, and the recovery not set off by it. The overlay's back: a smooth bottom scrim
// (the dark surface eased in, no band, no blur) — the clip is a fractal, a busy picture with no strip of its own.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }

(async () => {
  // ---- alone
  const O = await load('player/pauseOverlay.ts');
  const now = new Date(2026, 0, 2, 21, 58, 30).getTime();
  const a = O.pauseInfo(20, 60, 1, now); ok('time left 40 s; ends at 21:59 (21:58:30 + 40 s → 21:59)', a.left === 40 && a.endsAt === '21:59', a);
  const b = O.pauseInfo(20, 60, 2, now); ok('at 2×: 20 s left', b.left === 20 && b.endsAt === '21:58', b);
  ok('past midnight, padded: 23:59 + 10 min → 00:09', O.pauseInfo(0, 600, 1, new Date(2026, 0, 2, 23, 59).getTime()).endsAt === '00:09');
  ok('no length (a live stream) → nothing', O.pauseInfo(5, NaN, 1, now) === null && O.pauseInfo(5, 0, 1, now) === null);
  const due = (o) => O.pauseDue({ paused: true, pausedAt: 0, lastInput: 0, now: 5000, busy: false, ...o });
  ok('due: 5 s paused with no input; not at 4.9 s, not playing, not after input 1 s ago, not busy', due({}) && !due({ now: 4900 }) && !due({ paused: false }) && !due({ lastInput: 4000 }) && !due({ busy: true }));
  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-pauseoverlay-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine=frequency=440', '-map', '0:v', '-map', '1:a', '-t', '60', '-c:v', 'libvpx', '-b:v', '60k', '-g', '5', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped the browser part'); end(); return; }
  const MIME = { '.mkv': 'video/x-matroska', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : REAL && p === '/real/episode.mkv' ? REAL : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (kind, lang, o = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(([k, l, ex]) => {
      // (How many audio graphs the page made; none at all when asked.)
      window.__acs = 0; const AC = window.AudioContext;
      if (ex.noAudio) { window.AudioContext = undefined; window.webkitAudioContext = undefined; } else window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acs++; } };
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {} }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else { const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, ...(ex.prefs || {}) })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', playerPauseOverlay: false, ...(ex.settings || {}) })); }
    }, [kind, lang, o]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  const META = { imdbId: 'tt0000777', season: 1, episode: 1, title: 'Test Show' };
  const play = async (p, url = `${BASE}/media/clip.webm`) => {
    for (let i = 0; i < 5; i++) { await p.evaluate(([u, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Test Show · S01E01', meta: m } })), [url, META]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
  };

  const ov = (p) => p.evaluate(() => { const o = document.querySelector('.kt-pause-ov'); if (!o) return null; const cs = (sel) => { const e = o.querySelector(sel); return e ? getComputedStyle(e).color : null; }; return { text: o.innerText.replace(/\s+/g, ' '), compact: o.classList.contains('compact'), syn: !!o.querySelector('.kt-pause-syn'), hidden: document.querySelector('.kt-player').classList.contains('pause-ov') && getComputedStyle(document.querySelector('.kt-bottom')).opacity === '0', scrim: (() => { const c = getComputedStyle(o); const b = getComputedStyle(o, '::before'); const r = o.getBoundingClientRect(); return { own: c.backgroundImage, ownBf: c.backdropFilter, bf: b.backdropFilter, img: b.backgroundImage, bottom: b.bottom, h: parseFloat(b.height), full: r.height }; })(), colours: [cs('.kt-pause-title'), cs('.kt-pause-ep'), cs('.kt-pause-time'), cs('.kt-pause-label')] }; });
  // (A warm hue — yellow, amber, orange — strongly coloured: not allowed.)
  const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c || ''); if (!m) return false; const [r, g, b] = m.slice(1, 4).map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hh = 0; if (mx === r) hh = ((g - b) / (mx - mn)) * 60; else if (mx === g) hh = (2 + (b - r) / (mx - mn)) * 60; else hh = (4 + (r - g) / (mx - mn)) * 60; if (hh < 0) hh += 360; return hh >= 20 && hh <= 65; };
  const SYN = 'A quiet town keeps a secret.';
  const playM = async (p, url = `${BASE}/media/clip.webm`) => {
    for (let i = 0; i < 5; i++) { await p.evaluate(([u, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Test Show · S01E01', meta: m } })), [url, { ...META, synopsis: SYN }]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
  };
  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar'; const phone = kind === 'phone';
    const { p, ctx } = await page(kind, lang, { settings: { playerPauseOverlay: null } }); await playM(p);
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.currentTime = 20; v.pause(); }); await sleep(3000);
    ok(`${tag}: not before 5 s paused`, !(await ov(p)));
    await sleep(2800); const o = await ov(p); const left = ar ? /الوقت المتبقي: 0:40/ : /0:40 left/; const ends = ar ? /ينتهي الساعة \u2066?\d\d:\d\d/ : /Ends at \u2066?\d\d:\d\d/;
    ok(`${tag}: after 5 s: the title, ${ar ? 'الحلقة 1' : 'Episode 1'}, 0:40 left, «ends at HH:MM»`, !!o && /Test Show/.test(o.text) && (ar ? /الحلقة 1/ : /Episode 1/).test(o.text) && left.test(o.text) && ends.test(o.text), o);
    ok(`${tag}: digits 0-9 only`, !!o && !/[\u0660-\u0669\u06f0-\u06f9]/.test(o.text), o && o.text);
    ok(`${tag}: ${phone ? 'compact, no synopsis' : 'the synopsis line'}; the controls make way`, !!o && o.compact === phone && o.syn === !phone && (phone || o.text.includes(SYN)) && o.hidden, o);
    ok(`${tag}: its colours the app's own (no yellow, amber, orange)`, !!o && o.colours.every((c) => c && !warm(c)), o && o.colours);
    { const sc = o && o.scrim; const stops = sc ? (sc.img.match(/(?:rgba?\([^)]*\)|color\([^)]*\)|transparent)/g) || []) : [];
      ok(`${tag}: a smooth bottom scrim — no band of its own (no background, no blur), a gradient from the bottom, ${stops.length} stops ending transparent, over the lower part only`, !!sc && sc.own === 'none' && sc.ownBf === 'none' && sc.bf === 'none' && /^linear-gradient\(to top/.test(sc.img) && stops.length >= 6 && /(transparent|, 0\)|\/ 0\))$/.test(stops[stops.length - 1].trim()) && sc.bottom === '0px' && sc.h < sc.full * 0.8, sc); }
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P09-pause-${phone ? 'phone412' : 'pc1280'}-${lang}.png`) });
    if (phone) await p.touchscreen?.tap?.(200, 300).catch(() => undefined); else await p.mouse.move(400, 300);
    if (phone) await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    await sleep(300); ok(`${tag}: ${phone ? 'a touch' : 'the pointer moved'} → gone, the controls back`, !(await ov(p)) && !(await p.evaluate(() => document.querySelector('.kt-player').classList.contains('pause-ov'))));
    await sleep(5600); ok(`${tag}: …back after another 5 s with no input`, !!(await ov(p)));
    await p.keyboard.press('Shift'); await sleep(300); ok(`${tag}: a key → gone`, !(await ov(p)));
    await sleep(5600); await p.evaluate(() => void document.querySelector('.kt-video').play()); await sleep(400);
    ok(`${tag}: playing → gone`, !(await ov(p)) && !(await p.evaluate(() => document.querySelector('.kt-video').paused)));
    await sleep(5600); ok(`${tag}: never while playing`, !(await ov(p)));
    await ctx.close();
  }
  { // With a sheet open: not over it.
    const { p, ctx } = await page('pc', 'en', { settings: { playerPauseOverlay: null } }); await playM(p);
    await p.evaluate(() => { document.querySelector('.kt-video').pause(); document.querySelector('.kt-top [data-icon="music"]')?.click(); }); await sleep(6500);
    ok('a sheet or a computer'+"'s panel open: no overlay over it", !!(await p.$('.sheet, .pcx-pop')) && !(await ov(p)));
    await ctx.close();
  }
  { // Settings → Player → «Details while paused» off: never.
    const { p, ctx } = await page('pc', 'en', { settings: { playerPauseOverlay: false } }); await playM(p);
    await p.evaluate(() => document.querySelector('.kt-video').pause()); await sleep(6500);
    ok('switched off: no overlay', !(await ov(p)));
    await ctx.close();
  }
  if (REAL) {
    const { p, ctx } = await page('pc', 'en', { settings: { playerPauseOverlay: null } }); const t0 = Date.now(); await playM(p, `${BASE}/real/episode.mkv`);
    await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 600; }); await sleep(3000);
    await p.evaluate(() => document.querySelector('.kt-video').pause()); await sleep(6000);
    const o = await ov(p); const v = await p.evaluate(() => { const x = document.querySelector('.kt-video'); return { t: x.currentTime, d: x.duration, w: x.videoWidth }; });
    const want = Math.round(v.d - v.t); const m = /(\d+):(\d\d) left/.exec(o?.text || ''); const got = m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    console.log(`real: at ${v.t.toFixed(1)} of ${v.d.toFixed(1)} s, picture width ${v.w}; overlay «${o?.text ?? '(none)'}»`);
    ok('real: the overlay\'s time left matches the file (±2 s)', Math.abs(got - want) <= 2, { got, want });
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'P09-real-pause-pc1280.png') });
    await p.evaluate(() => void document.querySelector('.kt-video').play()); await sleep(15000);
    const rec = await p.evaluate(() => ({ sheet: document.querySelector('.sheet')?.innerText.slice(0, 120) ?? null, fail: !!document.querySelector('.kt-fail-tried'), toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText.slice(0, 80)), t: document.querySelector('.kt-video')?.currentTime ?? -1, open: !!document.querySelector('.kt-player') }));
    console.log(`real: after ${((Date.now() - t0) / 1000).toFixed(0)} s → ${JSON.stringify(rec)}`);
    ok('real: the recovery not set off (no failure screen, no sheet, the player still open and playing on)', rec.open && !rec.fail && !rec.sheet && rec.t > 610, rec);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors.slice(0, 5));
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); end();
})().catch((e) => { console.error(e); process.exit(1); });
