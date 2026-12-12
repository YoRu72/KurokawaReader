// node tests/assrender.cjs [en|ar] [--shots <dir>] — styled ASS subtitles on a computer (src/player/subs.ts
// createAssRenderer, src/player/subtitles.ts useTrack), in the built app with the desktop bridge stubbed:
//  · the renderer ships: dist/assets/jassub (JASSUB: script, worker, wasm, default font), and none of it is in the start;
//  · a positioned sign («{\an8\pos(480,40)}» on a 640x360 script) is drawn by libass on the renderer's canvas near that
//    place (top right), not at the bottom as plain text — chosen while the video is paused, drawn at once;
//  · a plain subtitle chosen while paused shows its line at once (no play or seek needed);
//  · fallback: the renderer's files not there (404) → the sign drawn as plain text and a toast says so, once.
const path = require('node:path'); const fs = require('node:fs'); const http = require('node:http');
const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar'];
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

const SRT = '1\n00:00:00,000 --> 00:00:29,000\nPlain line here\n';
const ASS = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 640', 'PlayResY: 360', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Sign,Liberation Sans,40,&H0000FFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,8,10,10,10,1', '', '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:00.00,0:00:29.00,Sign,,0,0,0,,{\\an8\\pos(480,40)}SIGN'].join('\n');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); process.exit(0); }
  // ---- the build carries the renderer, and the start does not
  const J = path.join(DIST, 'assets', 'jassub'); const need = ['jassub.es.js', 'jassub-worker.js', 'jassub-worker.wasm', 'default.woff2'];
  ok('dist/assets/jassub has the script, the worker, the wasm and the default font', need.every((f) => fs.existsSync(path.join(J, f)) && fs.statSync(path.join(J, f)).size > 1000), need.filter((f) => !fs.existsSync(path.join(J, f))));
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8'); const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
  ok('nothing of it preloaded at the start, nor precached', !/jassub/.test(html) && !/jassub/.test(sw));
  ok('no start chunk imports it', !fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js')).some((f) => /from\s*["'][^"']*jassub/.test(fs.readFileSync(path.join(DIST, 'assets', f), 'utf8'))));

  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.wasm': 'application/wasm' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const f = p === '/media/clip.webm' ? CLIP : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  for (const lang of LANGS) for (const broken of [false, true]) {
    const tag = `${lang}${broken ? ' (no renderer)' : ''}`;
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    if (broken) await ctx.route(/\/assets\/jassub\//, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(([l, srt, ass]) => {
      const text = { '/videos/Clip.en.srt': srt, '/videos/Clip.signs.ass': ass };
      localStorage.setItem('kt.pc.starter', '1');
      window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffprobe: async () => ({ streams: [] }), ffmpegAvailable: async () => ({ ok: false }),
        siblings: async () => Object.keys(text), readFile: async (f) => { if (text[f] !== undefined) return new TextEncoder().encode(text[f]).buffer; throw new Error('none'); } },
      { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30 })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerPauseOverlay: false, subLangs: ['en'] })); }
    }, [lang, SRT, ASS]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Clip', path: '/videos/Clip.webm' } })), `${BASE}/media/clip.webm`); if (await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.readyState >= 2, null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(async () => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 5; await new Promise((r) => v.addEventListener('seeked', r, { once: true })); });
    await sleep(800);
    const state = () => p.evaluate(() => { const v = document.querySelector('.kt-video'); const cv = document.querySelector('.kt-ass'); const box = document.querySelector('.kt-subs:not(.top)'); const top = document.querySelector('.kt-subs.top');
      return { paused: v.paused, t: v.currentTime, text: [box?.textContent ?? '', top?.textContent ?? ''].join('|'), canvas: cv && !cv.hidden ? { w: cv.width, h: cv.height } : null, toasts: [...document.querySelectorAll('.toast')].map((x) => x.textContent) }; });
    // (The ink on the renderer's canvas in a box given as fractions of it: how many pixels are not transparent.)
    const ink = (x0, y0, x1, y1) => p.evaluate(([a, b, c, d]) => { const cv = document.querySelector('.kt-ass'); if (!cv || cv.hidden || !cv.width) return -1; const g = cv.getContext('2d'); const X = Math.floor(a * cv.width), Y = Math.floor(b * cv.height); const W = Math.max(1, Math.floor((c - a) * cv.width)), H = Math.max(1, Math.floor((d - b) * cv.height)); const px = g.getImageData(X, Y, W, H).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 40) n++; return n; }, [x0, y0, x1, y1]);
    const press = async () => { await p.evaluate(() => document.querySelector('.kt-player')?.focus()); await p.keyboard.press('v'); await sleep(300); };
    // ---- the plain subtitle, chosen while paused
    let s = await state(); let tries = 0;
    while (!/Plain line here/.test(s.text) && tries++ < 4) { await press(); await sleep(600); s = await state(); if (/SIGN/.test(s.text) || s.canvas) { /* (the styled one first: on to the next) */ } }
    ok(`${tag}: a plain subtitle chosen while paused shows its line at once`, s.paused && /Plain line here/.test(s.text), s);
    // ---- the styled one
    tries = 0; do { await press(); await p.waitForFunction(() => { const cv = document.querySelector('.kt-ass'); return (cv && !cv.hidden) || /SIGN/.test(document.querySelector('.kt-subs:not(.top)')?.textContent ?? '') || /SIGN/.test(document.querySelector('.kt-subs.top')?.textContent ?? ''); }, null, { timeout: 6000 }).catch(() => undefined); s = await state(); } while (!s.canvas && !/SIGN/.test(s.text) && tries++ < 4);
    if (!broken) {
      await p.waitForFunction(() => { const cv = document.querySelector('.kt-ass'); if (!cv || cv.hidden || !cv.width) return false; const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) return true; return false; }, null, { timeout: 15000 }).catch(() => undefined);
      s = await state(); const near = await ink(0.55, 0, 0.95, 0.35); const bottom = await ink(0.05, 0.6, 0.95, 1); const left = await ink(0, 0, 0.45, 1);
      ok(`${tag}: the styled renderer's canvas is up, the sign not drawn as text`, !!s.canvas && s.canvas.w > 0 && !/SIGN/.test(s.text), s);
      ok(`${tag}: the \\pos sign drawn near its place (top right: ${near} px), nothing at the bottom (${bottom}) or left (${left}) — paused`, s.paused && near > 200 && bottom === 0 && left === 0, { near, bottom, left, s });
      ok(`${tag}: no toast about plain text`, !s.toasts.some((x) => /plain|عادي|通常|일반|纯文本/i.test(x)), s.toasts);
    } else {
      ok(`${tag}: no renderer — the sign drawn as plain text, the canvas hidden`, !s.canvas && /SIGN/.test(s.text), s);
      const said = s.toasts.filter((x) => /plain|عادي/i.test(x));
      ok(`${tag}: a toast says styled subtitles are shown as plain text`, said.length === 1, s.toasts);
      await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
      tries = 0; do { await press(); await sleep(700); s = await state(); } while (!/SIGN/.test(s.text) && tries++ < 5);
      ok(`${tag}: said once only (chosen again: drawn as text, no second toast)`, /SIGN/.test(s.text) && !s.toasts.some((x) => /plain|عادي/i.test(x)), s);
    }
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `assrender-${lang}${broken ? '-fallback' : ''}.png`) });
    ok(`${tag}: no page errors`, !errors.length, errors);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
