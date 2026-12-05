// node tests/perf-player.cjs [--out <file.json>] [--profile pc|phone|both] [--secs 60] [--soak 600] [--quick]
// The player's performance, measured the same way each time (a local tool, not in CI: tests/not-in-ci.json). Build the
// app first (NOMINIFY=1 node scripts/build.mjs gives readable names in the «where the time goes» table).
// Media: a made-up 1080p 24 fps H.264 clip (150 s) and a heavy styled subtitle track (overlapping lines, \move, \fad,
// \t, \blur, karaoke), made with the local ffmpeg in the system's temp folder (outside the repo, kept for the next run).
// KR_REAL_VIDEO=<a local video> (environment only, never written anywhere): its first styled subtitle track is read out
// and played over the made-up picture as a third case (the headless browser cannot decode every picture format).
// Two profiles: PC (1280×800) and phone (412×915, touch, the CPU slowed 4× through the DevTools protocol). For each:
//  (a) open → first frame, open → controls usable;
//  (b) 60 s of plain playback and 60 s with the heavy track, controls hidden: dropped frames
//      (getVideoPlaybackQuality) and late frames (requestVideoFrameCallback gaps over 1.5 frames);
//  (c) 10 seeks to random places: time to the next presented frame;
//  (d) main-thread busy time and long tasks (> 50 ms) per minute, timer/frame callbacks fired per second by where they
//      were set (setTimeout / setInterval / requestAnimationFrame), while playing with controls hidden;
//  (e) heap (after garbage collection) and DOM nodes over a soak with a seek every 20 s, and the live listeners on
//      window/document, intervals and observers at its start and end;
//  (f) where the main thread's time goes while playing (a sampling profile: self time per module chunk);
//  (g) each player sheet opened: time until it is drawn and the longest task meanwhile.
// Prints tables; --out writes everything as JSON.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const argv = process.argv.slice(2); const flag = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const QUICK = argv.includes('--quick'); const SECS = Number(flag('--secs', QUICK ? 15 : 60)); const SOAK = Number(flag('--soak', QUICK ? 60 : 600));
const PROFILES = { both: ['pc', 'phone'], pc: ['pc'], phone: ['phone'] }[flag('--profile', 'both')] ?? ['pc', 'phone'];
const OUT = flag('--out'); const REPEAT = Math.max(1, Number(flag('--repeat', 1))); const ONLY = flag('--only'); /* (--only start: open, seeks, sheets and a short plain window — no soak, no subtitle windows) */ const DIST = path.join(__dirname, '..', 'dist');
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('build first: node scripts/build.mjs'); process.exit(1); }
const MEDIA = path.join(os.tmpdir(), 'kt-perf-player'); fs.mkdirSync(MEDIA, { recursive: true });

/* ---------- the media ---------- */
function makeMedia() {
  const clip = path.join(MEDIA, 'synth.mp4');
  if (!fs.existsSync(clip)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '150', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', clip]);
  const ts = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const L = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', 'WrapStyle: 0', '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Made Up Sans,64,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1',
    'Style: Arabic,KFGQPC Uthman Taha Naskh,70,&H00FFFFFF,&H000000FF,&H00202020,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,120,1',
    'Style: Sign,Made Up Sign,48,&H0000E0FF,&H000000FF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,2,0,7,10,10,10,1',
    'Style: Kara,Made Up Sans,54,&H00FFFFFF,&H00FF8000,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,2,0,8,10,10,40,1', '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'];
  for (let t = 0; t < 150; t += 4) {
    L.push(`Dialogue: 0,${ts(t)},${ts(t + 3.5)},Default,,0,0,0,,{\\fad(200,200)}A made-up line of dialogue number ${t} with some words`);
    L.push(`Dialogue: 0,${ts(t + 0.3)},${ts(t + 3.8)},Arabic,,0,0,0,,{\\fad(150,150)}هذا سطرٌ مصنوعٌ للتجربة رقم ${t}`);
    for (let k = 0; k < 8; k++) L.push(`Dialogue: 1,${ts(t)},${ts(t + 4)},Sign,,0,0,0,,{\\move(${rnd(1800)},${rnd(900)},${rnd(1800)},${rnd(900)})\\fad(300,300)\\blur2\\frz${rnd(60) - 30}\\t(\\fscx130\\fscy130)}SIGN ${k} لافتة`);
    L.push(`Dialogue: 2,${ts(t)},${ts(t + 4)},Kara,,0,0,0,karaoke,{\\fad(100,100)}${'la la made up song words go here ra ra'.split(' ').map((w) => `{\\k25}${w} `).join('')}`);
  }
  fs.writeFileSync(path.join(MEDIA, 'heavy.ass'), L.join('\n') + '\n');
  // (The real video's own styled track, read out here; only its text is used.)
  const real = process.env.KR_REAL_VIDEO; let realAss = false;
  if (real && fs.existsSync(real)) { try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', real, '-map', '0:s:0', '-c:s', 'ass', '-f', 'ass', path.join(MEDIA, 'real.ass')]); realAss = true; } catch { realAss = false; } }
  return { realAss };
}

/* ---------- the server ---------- */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.ass': 'text/plain', '.wasm': 'application/wasm' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  // (Each case asks for the clip under its own name so the app finds that case's subtitle beside it.)
  const f = p.startsWith('/media/') ? path.join(MEDIA, /\.mp4$/.test(p) ? 'synth.mp4' : p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});

/* ---------- in the page: the counters ---------- */
function instrument() {
  const P = (window.__perf = { fires: {}, live: { listeners: 0, intervals: 0, observers: 0 }, longs: [], frames: [] });
  const site = () => { const s = (new Error().stack || '').split('\n').slice(3).find((l) => /assets\//.test(l)) || '?'; const m = /assets\/([^?:)]+)(?:\?[^:)]*)?:(\d+)/.exec(s); const fn = /at ([^\s(]+) \(/.exec(s); return m ? `${m[1].replace(/-[A-Z0-9]{8}\.js$/, '')}:${m[2]}${fn ? ' ' + fn[1] : ''}` : '?'; };
  const count = (k) => { P.fires[k] = (P.fires[k] || 0) + 1; };
  const st = window.setTimeout, si = window.setInterval, ci = window.clearInterval, raf = window.requestAnimationFrame; const liveIv = new Set();
  window.setTimeout = function (f, ms, ...a) { if (typeof f !== 'function') return st(f, ms, ...a); const k = 'timeout ' + site(); return st(function (...x) { count(k); return f.apply(this, x); }, ms, ...a); };
  window.setInterval = function (f, ms, ...a) { if (typeof f !== 'function') return si(f, ms, ...a); const k = `interval(${ms}) ` + site(); const id = si(function (...x) { count(k); return f.apply(this, x); }, ms, ...a); liveIv.add(id); P.live.intervals = liveIv.size; return id; };
  window.clearInterval = function (id) { liveIv.delete(id); P.live.intervals = liveIv.size; return ci(id); };
  window.requestAnimationFrame = function (f) { const k = 'raf ' + site(); return raf(function (t) { count(k); return f(t); }); };
  for (const target of [window, document]) { const add = target.addEventListener.bind(target), rem = target.removeEventListener.bind(target); target.addEventListener = (t, f, o) => { P.live.listeners++; return add(t, f, o); }; target.removeEventListener = (t, f, o) => { P.live.listeners--; return rem(t, f, o); }; }
  for (const K of ['IntersectionObserver', 'MutationObserver', 'ResizeObserver']) { const O = window[K]; if (!O) continue; window[K] = class extends O { constructor(...a) { super(...a); P.live.observers++; } disconnect() { P.live.observers--; return super.disconnect(); } }; }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longs.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch { /* none */ }
  // (Every presented frame of the app's video: its time and media time — first frame, late frames, seeks.)
  const watch = () => { const v = document.querySelector('video.kt-video'); if (!v || v.__perfWatched) return; v.__perfWatched = true; const cb = (now, m) => { P.frames.push([now, m.mediaTime, m.presentedFrames]); if (P.frames.length > 40000) P.frames.splice(0, 20000); if (v.isConnected) v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); };
  new MutationObserver(watch).observe(document, { childList: true, subtree: true }); P.live.observers--;
}

const r1 = (x) => Math.round(x * 10) / 10; const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

async function profile(br, port, form, cases) {
  const pc = form === 'pc'; const out = { form };
  const ctx = await br.newContext({ viewport: pc ? { width: 1280, height: 800 } : { width: 412, height: 915 }, hasTouch: !pc, isMobile: !pc, deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(p); await cdp.send('Performance.enable'); await cdp.send('HeapProfiler.enable');
  if (!pc) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.addInitScript(instrument);
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  const perf = () => p.evaluate(() => ({ fires: { ...window.__perf.fires }, live: { ...window.__perf.live }, longs: window.__perf.longs.slice(), frames: window.__perf.frames.length }));
  const vq = () => p.evaluate(() => { const v = document.querySelector('video.kt-video'); const q = v.getVideoPlaybackQuality(); return { total: q.totalVideoFrames, dropped: q.droppedVideoFrames, t: v.currentTime, paused: v.paused }; });
  /** Opens the player on «<name>.mp4» with these subtitle files beside it. */
  const open = async (name, subs) => {
    await p.addInitScript(([port, name, subs]) => {
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', uiMode: 'dark', lang: 'en' })); localStorage.setItem('kt.firstrun', '1');
      const task = { id: 'v', kind: 'http', name: `${name}.mp4`, source: { url: `https://x/${name}.mp4` }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: `${name}.mp4`, size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now() - 30e3 };
      const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: subs.map((s) => `/sdcard/Download/${s}`) }), packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: null, size: 0 }, mpv: { version: null, size: 0 } }), httpRequest: async (o) => { const r = await fetch(o.url); return { status: r.status, headers: {}, body: await r.text() }; } };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
    }, [port, name, subs]);
    await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card'); await p.waitForTimeout(800);
    const t0 = await p.evaluate(() => { const t = performance.now(); [...document.querySelectorAll('.task-card button')].find((b) => /Play/.test(b.getAttribute('aria-label') || ''))?.click(); return t; });
    await p.waitForFunction(() => window.__perf.frames.length > 0, null, { timeout: 60000 });
    const first = await p.evaluate(() => window.__perf.frames[0][0]);
    await p.waitForFunction(() => { const b = document.querySelector('.kt-player button[data-tool]'); const pl = document.querySelector('.kt-player'); return !!b && !!pl && !pl.querySelector('.kt-starting:not([hidden])'); }, null, { timeout: 30000 });
    const usable = await p.evaluate(() => performance.now());
    return { firstFrameMs: Math.round(first - t0), controlsMs: Math.round(usable - t0) };
  };
  const ensurePlaying = () => p.evaluate(async () => { const v = document.querySelector('video.kt-video'); v.loop = true; if (v.paused) await v.play().catch(() => undefined); });
  const hideUi = async () => { await p.mouse.move(2, 2).catch(() => undefined); await p.waitForFunction(() => document.querySelector('.kt-player')?.classList.contains('hide-ui'), null, { timeout: 15000 }).catch(() => undefined); };
  /** A window of playback with controls hidden: dropped/late frames, busy time, long tasks, callbacks per second, and
   *  (once) a sampling profile. */
  const window_ = async (secs, prof) => {
    await ensurePlaying(); await hideUi(); await p.waitForTimeout(1500);
    const m0 = await metrics(); const q0 = await vq(); const s0 = await perf(); const f0 = await p.evaluate(() => window.__perf.frames.length);
    if (prof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
    const tt = Date.now(); await p.waitForTimeout(secs * 1000); const wall = (Date.now() - tt) / 1000;
    let top = null;
    if (prof) {
      const { profile: pr } = await cdp.send('Profiler.stop'); await cdp.send('Profiler.disable');
      const dt = {}; const byId = new Map(pr.nodes.map((n) => [n.id, n])); const idx = pr.samples; const d = pr.timeDeltas;
      for (let i = 0; i < idx.length; i++) { const n = byId.get(idx[i]); const cf = n.callFrame; let k = cf.url ? cf.url.replace(/^.*assets\//, '').replace(/-[A-Z0-9]{8}\.js$/, '') : `(${cf.functionName || 'native'})`; if (cf.url && cf.functionName) k += ` ${cf.functionName}`; dt[k] = (dt[k] || 0) + (d[i] || 0) / 1000; }
      top = Object.entries(dt).filter(([k]) => !/^\(\((idle|program|garbage collector|root)\)\)$/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, ms]) => [k, r1((ms * 60) / wall)]);
    }
    const m1 = await metrics(); const q1 = await vq(); const s1 = await perf();
    const frames = await p.evaluate((f0) => window.__perf.frames.slice(f0), f0);
    let late = 0; for (let i = 1; i < frames.length; i++) { const gap = frames[i][0] - frames[i - 1][0]; const dm = frames[i][1] - frames[i - 1][1]; if (dm > 0 && dm < 1 && gap > 1.5 * 1000 / 24 && gap > dm * 1000 * 1.5) late++; }
    const subsOnScreen = await p.evaluate(() => document.querySelectorAll('.kt-cue').length);
    const fires = {}; for (const [k, v] of Object.entries(s1.fires)) { const n = v - (s0.fires[k] || 0); if (n) fires[k] = r1(n / wall); }
    const longs = s1.longs.slice(s0.longs.length);
    return {
      secs: r1(wall), subsOnScreen, frames: q1.total - q0.total, dropped: q1.dropped - q0.dropped, droppedPct: r1(((q1.dropped - q0.dropped) / Math.max(1, q1.total - q0.total)) * 100), late, presented: frames.length,
      busyMsPerMin: Math.round(((m1.TaskDuration - m0.TaskDuration) * 1000 * 60) / wall), scriptMsPerMin: Math.round(((m1.ScriptDuration - m0.ScriptDuration) * 1000 * 60) / wall), layoutMsPerMin: Math.round(((m1.LayoutDuration - m0.LayoutDuration) * 1000 * 60) / wall), styleMsPerMin: Math.round(((m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000 * 60) / wall),
      longTasksPerMin: r1((longs.length * 60) / wall), longestMs: Math.round(Math.max(0, ...longs.map((x) => x.d))),
      callbacksPerSec: r1(Object.values(fires).reduce((a, b) => a + b, 0)), topCallbacks: Object.entries(fires).sort((a, b) => b[1] - a[1]).slice(0, 8), top,
    };
  };
  /** Seeks: time from setting the time to the next presented frame at the new place. */
  const seeks = async () => {
    const out = []; let seed = 3; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < 10; i++) {
      const to = 5 + rnd() * 135;
      const ms = await p.evaluate((to) => new Promise((res) => { const v = document.querySelector('video.kt-video'); const t0 = performance.now(); const n0 = window.__perf.frames.length; v.currentTime = to; const tick = () => { const f = window.__perf.frames; for (let k = n0; k < f.length; k++) if (Math.abs(f[k][1] - to) < 1.5) return res(f[k][0] - t0); if (performance.now() - t0 > 15000) return res(15000); setTimeout(tick, 5); }; tick(); }), to);
      out.push(Math.round(ms)); await p.waitForTimeout(700);
    }
    return { medianMs: med(out), maxMs: Math.max(...out), all: out };
  };
  /** Each player sheet: from the tap to drawn (two frames after it appears), and the longest task meanwhile. */
  const sheets = async () => {
    const res = {}; const sel = { subtitles: '.kt-top [data-icon="subtitles"]', audio: '.kt-top [data-icon="music"]', more: '.kt-top [data-icon="more"]', shot: '.kt-player [data-tool="shot"]', cut: '.kt-player [data-tool="cut"]', chapters: '.kt-player [data-tool="chapters"]' };
    for (const [id, q] of Object.entries(sel)) {
      await p.mouse.move(400, 300).catch(() => undefined); await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))); await p.waitForTimeout(300);
      const r = await p.evaluate((q) => new Promise((done) => {
        const b = document.querySelector(q); if (!b) return done(null);
        const L0 = window.__perf.longs.length; const before = new Set(document.querySelectorAll('.sheet, .kt-sheet, .kt-panel, .kt-shotpad, [role=dialog]'));
        const t0 = performance.now(); b.click();
        const look = () => { const s = [...document.querySelectorAll('.sheet, .kt-sheet, .kt-panel, .kt-shotpad, [role=dialog]')].find((x) => !before.has(x)); if (s) { requestAnimationFrame(() => requestAnimationFrame(() => { const l = window.__perf.longs.slice(L0); done({ ms: Math.round(performance.now() - t0), longest: Math.round(Math.max(0, ...l.map((x) => x.d))) }); })); return; } if (performance.now() - t0 > 3000) return done({ ms: -1, longest: Math.round(Math.max(0, ...window.__perf.longs.slice(L0).map((x) => x.d))) }); setTimeout(look, 4); };
        look();
      }), q);
      if (r) res[id] = r;
      await p.keyboard.press('Escape'); await p.waitForTimeout(500);
      await p.evaluate(() => { for (const b of document.querySelectorAll('.sheet .sheet-head button')) b.click(); }); await p.waitForTimeout(300);
    }
    return res;
  };
  /** The soak: playing, a seek every 20 s; heap after GC and DOM nodes at the start and the end. */
  const soak = async (secs) => {
    await ensurePlaying(); await hideUi();
    const gc = async () => { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); const m = await metrics(); const live = (await perf()).live; return { heapMB: r1(m.JSHeapUsedSize / 1048576), nodes: m.Nodes, jsListeners: m.JSEventListeners, ...live }; };
    const a = await gc(); const tt = Date.now(); let i = 0;
    while (Date.now() - tt < secs * 1000) { await p.waitForTimeout(Math.min(20000, secs * 1000 - (Date.now() - tt))); await p.evaluate((x) => { const v = document.querySelector('video.kt-video'); v.currentTime = 5 + ((x * 37) % 130); if (v.paused) void v.play().catch(() => undefined); }, i++); }
    const b = await gc(); return { start: a, end: b, heapGrowMB: r1(b.heapMB - a.heapMB), nodesGrow: b.nodes - a.nodes };
  };

  out.open = await open('plain', []);
  out.plain = await window_(SECS, false);
  out.seek = await seeks();
  if (ONLY === 'start') { out.sheets = await sheets(); out.errors = [...new Set(errors)].slice(0, 10); await ctx.close(); return out; }
  out.soak = await soak(SOAK);
  out.open_heavy = await open('heavy', ['heavy.ass']);
  out.heavy = await window_(SECS, true);
  out.toolIds = await p.evaluate(() => [...document.querySelectorAll('.kt-player [data-tool]')].map((b) => b.dataset.tool));
  out.sheets = await sheets();
  if (cases.realAss) { await open('real', ['real.ass']); out.realAss = await window_(SECS, false); }
  out.errors = [...new Set(errors)].slice(0, 10);
  await ctx.close(); return out;
}

(async () => {
  const cases = makeMedia();
  const web = serve(); await new Promise((r) => web.listen(0, '127.0.0.1', r)); const port = web.address().port;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const all = { when: new Date().toISOString(), secs: SECS, soak: SOAK, chromium: br.version(), cpus: os.cpus().length, profiles: {} };
  if (REPEAT > 1 || ONLY === 'start') {
    // (Repeated: each metric's median and range over the runs, the profiles taken in turn so drift hits both alike.)
    const runs = Object.fromEntries(PROFILES.map((f) => [f, []]));
    for (let i = 0; i < REPEAT; i++) for (const f of PROFILES) runs[f].push(await profile(br, port, f, cases));
    await br.close(); web.close();
    const M = { 'open → first frame (ms)': (x) => x.open.firstFrameMs, 'open → controls usable (ms)': (x) => x.open.controlsMs, 'seek → frame median (ms)': (x) => x.seek.medianMs, 'seek → frame max (ms)': (x) => x.seek.maxMs, 'plain: long tasks/min': (x) => x.plain.longTasksPerMin, 'plain: longest task (ms)': (x) => x.plain.longestMs, 'plain: busy ms/min': (x) => x.plain.busyMsPerMin, 'sheet subtitles (ms)': (x) => x.sheets.subtitles?.ms, 'sheet subtitles longest task (ms)': (x) => x.sheets.subtitles?.longest, 'sheet more (ms)': (x) => x.sheets.more?.ms, 'sheet audio (ms)': (x) => x.sheets.audio?.ms, 'sheet shot (ms)': (x) => x.sheets.shot?.ms };
    const stats = {}; const rows = [['', ...PROFILES.map((f) => `${f}: median [min–max]`)]];
    for (const [k, fn] of Object.entries(M)) { const row = [k]; for (const f of PROFILES) { const v = runs[f].map((x) => { try { return fn(x); } catch { return undefined; } }).filter((n) => typeof n === 'number'); const st = { median: med(v), min: Math.min(...v), max: Math.max(...v), all: v }; (stats[f] ??= {})[k] = st; row.push(v.length ? `${st.median} [${st.min}–${st.max}]` : '-'); } rows.push(row); }
    const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
    for (const r of rows) console.log(r.map((c, i) => String(c).padEnd(w[i])).join(' | '));
    if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...all, repeat: REPEAT, only: ONLY, stats, errors: Object.fromEntries(PROFILES.map((f) => [f, [...new Set(runs[f].flatMap((x) => x.errors))]])) }, null, 1));
    process.exit(0);
  }
  for (const f of PROFILES) all.profiles[f] = await profile(br, port, f, cases);
  await br.close(); web.close();
  // ---- the tables
  const rows = [['', ...PROFILES]];
  const g = (fn) => PROFILES.map((f) => { try { const v = fn(all.profiles[f]); return v === undefined ? '-' : String(v); } catch { return '-'; } });
  rows.push(['open → first frame (ms)', ...g((x) => x.open.firstFrameMs)], ['open → controls usable (ms)', ...g((x) => x.open.controlsMs)], ['open heavy ASS → first frame (ms)', ...g((x) => x.open_heavy.firstFrameMs)]);
  for (const k of ['plain', 'heavy', 'realAss']) {
    if (!PROFILES.some((f) => all.profiles[f][k])) continue;
    rows.push([`${k}: dropped frames (%)`, ...g((x) => `${x[k].dropped} (${x[k].droppedPct})`)], [`${k}: late frames`, ...g((x) => x[k].late)], [`${k}: busy ms/min`, ...g((x) => x[k].busyMsPerMin)], [`${k}: script ms/min`, ...g((x) => x[k].scriptMsPerMin)], [`${k}: layout+style ms/min`, ...g((x) => x[k].layoutMsPerMin + x[k].styleMsPerMin)], [`${k}: long tasks/min (longest ms)`, ...g((x) => `${x[k].longTasksPerMin} (${x[k].longestMs})`)], [`${k}: callbacks/s`, ...g((x) => x[k].callbacksPerSec)]);
  }
  rows.push(['seek → frame median (ms)', ...g((x) => x.seek.medianMs)], ['seek → frame max (ms)', ...g((x) => x.seek.maxMs)]);
  rows.push(['soak heap grow (MB)', ...g((x) => `${x.soak.heapGrowMB} (${x.soak.start.heapMB}→${x.soak.end.heapMB})`)], ['soak DOM nodes grow', ...g((x) => `${x.soak.nodesGrow} (${x.soak.start.nodes}→${x.soak.end.nodes})`)], ['soak listeners/intervals/observers end', ...g((x) => `${x.soak.end.listeners}/${x.soak.end.intervals}/${x.soak.end.observers}`)]);
  for (const id of Object.keys(all.profiles[PROFILES[0]].sheets)) rows.push([`sheet ${id}: drawn ms (longest task)`, ...g((x) => (x.sheets[id] ? `${x.sheets[id].ms} (${x.sheets[id].longest})` : '-'))]);
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  for (const r of rows) console.log(r.map((c, i) => String(c).padEnd(w[i])).join(' | '));
  for (const f of PROFILES) {
    console.log(`\n${f}: callbacks/s while playing plain (top):`); for (const [k, v] of all.profiles[f].plain.topCallbacks) console.log(`  ${v}/s  ${k}`);
    console.log(`${f}: callbacks/s with the heavy track (top):`); for (const [k, v] of all.profiles[f].heavy.topCallbacks) console.log(`  ${v}/s  ${k}`);
    console.log(`${f}: main-thread self time with the heavy track, ms/min (top):`); for (const [k, v] of all.profiles[f].heavy.top || []) console.log(`  ${v}  ${k}`);
    if (all.profiles[f].errors.length) console.log(`${f}: page errors:`, all.profiles[f].errors);
  }
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(all, null, 1));
  process.exit(0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
