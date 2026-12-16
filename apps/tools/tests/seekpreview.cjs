// Seek-bar previews (src/player/seekSprite.ts, thumbs.ts) and intros found by sound on the bar and in Settings
// (introFind.ts, skipRows.ts). Pure: the pictures' plan (every 10 s, at most 180 — a long video's further apart), the
// picture for a time, the nearest made one, the order sheets are made in, the cache's eviction (oldest first, the one
// playing kept), ffmpeg's arguments (key frames only, 160 px, 10 × 3). In a browser (a computer 1280 and a phone 412,
// English and Arabic) with ffmpeg stubbed (a made-up sheet): hover (computer) / drag (phone) shows the time at once and
// the picture once its sheet is made, the nearest made picture meanwhile; a phone makes none on battery until «Also on
// battery»; a stream's frames asked on hover (the time alone until one is made); an intro found by sound drawn on the bar; Settings → Player rows (the
// switches, the cache's size and «Clear», «Forget found intros» with Undo), targets ≥ 40 / 48 px, no yellow, amber or
// orange. P15: a file's chapters as ticks, every known part as a span in its kind's style, the chapter named in the
// pill; none of it for a file without chapters. Shots only with --shots <dir>.
const { showGroup } = require('./playergroups.cjs');
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// (A real episode for a local check only: KR_REAL_VIDEO=<file>; read where it is, never copied; the tests pass without it.)
const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /^\.\/(subsyncRun|files|prefs)$/ }, (a) => ({ path: a.path, namespace: 's' })); b.onLoad({ filter: /.*/, namespace: 's' }, () => ({ contents: 'export const audioRoute = () => null, readLocal = async () => null, getPrefs = () => ({});', loader: 'js' })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  // ---- pure
  const S = await load('player/seekSprite.ts');
  let p = S.spritePlan(1420); ok('24 min: every 10 s, 142 pictures, 5 sheets of 30', p.step === 10 && p.tiles === 142 && p.sheets === 5 && p.perSheet === 30, p);
  p = S.spritePlan(3 * 3600); ok('3 h: further apart (60 s), 180 pictures at most', p.step === 60 && p.tiles === 180, p);
  ok('never past 180 for any length', [100, 1800, 1801, 5000, 99999].every((d) => S.spritePlan(d).tiles <= 180 && S.spritePlan(d).tiles * S.spritePlan(d).step >= d));
  ok('nothing for no length', S.spritePlan(0).tiles === 0 && S.tileIndex(5, S.spritePlan(0)) === -1);
  p = S.spritePlan(1420);
  ok('tile index: 0 s → 0, 14 s → 1, 16 s → 2, past the end → the last', S.tileIndex(0, p) === 0 && S.tileIndex(14, p) === 1 && S.tileIndex(16, p) === 2 && S.tileIndex(5000, p) === 141 && S.tileIndex(-3, p) === 0);
  ok('tile place: 0 → sheet 0 col 0 row 0; 37 → sheet 1 col 7 row 0; 59 → sheet 1 col 9 row 2', JSON.stringify([S.tilePlace(0, p), S.tilePlace(37, p), S.tilePlace(59, p)]) === JSON.stringify([{ sheet: 0, col: 0, row: 0 }, { sheet: 1, col: 7, row: 0 }, { sheet: 1, col: 9, row: 2 }]));
  ok('nearest made: none made → none; sheet 2 made, asked 10 → 60 (its first)', S.nearestReady(10, p, new Set()) === -1 && S.nearestReady(10, p, new Set([2])) === 60);
  ok('nearest made: sheet 0 made, asked 100 → 29 (its last)', S.nearestReady(100, p, new Set([0])) === 29);
  ok('its own sheet made → itself', S.nearestReady(75, p, new Set([2])) === 75);
  ok('sheets made from where playback is, outward', JSON.stringify(S.sheetOrder(p, 700)) === JSON.stringify([2, 3, 1, 4, 0]) && JSON.stringify(S.sheetOrder(p, 0)) === JSON.stringify([0, 1, 2, 3, 4]));
  const MB = 1048576;
  ok('eviction: the least recently used first, until it fits', JSON.stringify(S.evict([{ key: 'a', bytes: 80 * MB, at: 3 }, { key: 'b', bytes: 90 * MB, at: 1 }, { key: 'c', bytes: 60 * MB, at: 2 }], 200 * MB)) === JSON.stringify(['b']));
  ok('eviction: the one playing kept even when oldest', JSON.stringify(S.evict([{ key: 'a', bytes: 150 * MB, at: 1 }, { key: 'b', bytes: 100 * MB, at: 2 }], 200 * MB, 'a')) === JSON.stringify(['b']));
  ok('eviction: under the limit → nothing', S.evict([{ key: 'a', bytes: 10, at: 1 }], 200 * MB).length === 0);
  ok('the default limit is 200 MB', S.SPRITE.cap === 200 * MB);
  const a = S.sheetArgs('/v/x.mkv', p, 1, '/tmp/o.jpg');
  ok('ffmpeg: key frames only, from the sheet\'s start for its 30 pictures, 160 px, 10 × 3, one picture', a.includes('-skip_frame') && a[a.indexOf('-ss') + 1] === '300' && a[a.indexOf('-t') + 1] === '300' && /fps=1\/10.*scale=160:-2,tile=10x3/.test(a[a.indexOf('-vf') + 1]) && a[a.indexOf('-frames:v') + 1] === '1' && a[a.length - 1] === '/tmp/o.jpg', a);
  const last = S.sheetArgs('/v/x.mkv', p, 4, '/tmp/o.jpg'); ok('the last sheet: only the pictures left', last[last.indexOf('-t') + 1] === String((142 - 120) * 10));
  const hv = S.sheetArgs('/v/x.mkv', p, 1, '/tmp/o.jpg', true); const hvf = hv[hv.indexOf('-vf') + 1];
  ok('an HDR video: tone-mapped (linear, BT.709, Hable) after the pick and before the scale', hvf.startsWith('fps=1/10:round=down,zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,scale=160:-2,tile=10x3'), hvf);
  // (This ffmpeg runs the HDR sheet on a PQ / BT.2020 clip: a picture comes out (the plain one too). No ffmpeg here: skipped.)
  let haveFf = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { haveFf = false; console.log('ffmpeg not available — the HDR sheet check skipped'); }
  if (haveFf) try {
    const T = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-hdr-')); const clip = path.join(T, 'hdr.mkv');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=1', '-t', '30', '-pix_fmt', 'yuv420p10le', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-c:v', 'ffv1', clip]);
    const pl = S.spritePlan(30); const o1 = path.join(T, 'tm.jpg'); const o0 = path.join(T, 'raw.jpg');
    execFileSync('ffmpeg', S.sheetArgs(clip, pl, 0, o1, true)); execFileSync('ffmpeg', S.sheetArgs(clip, pl, 0, o0, false));
    ok('ffmpeg: the HDR sheet made by this ffmpeg', fs.existsSync(o1) && fs.statSync(o1).size > 1000 && fs.existsSync(o0));
    fs.rmSync(T, { recursive: true, force: true });
  } catch (e) { ok('ffmpeg: the HDR sheet made by this ffmpeg', false, String(e.message).slice(0, 300)); }

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-seekprev-'));
  try {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=2', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-map', '0:v', '-map', '1:a', '-t', '600', '-c:v', 'libvpx', '-b:v', '30k', '-g', '20', '-c:a', 'libopus', '-b:a', '8k', path.join(MEDIA, 'clip.webm')]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=1', '-frames:v', '1', '-vf', 'tile=10x3', path.join(MEDIA, 'sheet.jpg')]);
  } catch { console.log('ffmpeg not available — skipped'); end(); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.jpg': 'image/jpeg' };
  const web = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let q = decodeURIComponent(u.pathname); if (q === '/') q = '/index.html';
    const f = q === '/real/episode.mkv' && REAL ? REAL : q.startsWith('/media/') ? path.join(MEDIA, q.slice(7)) : path.join(DIST, q);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const x = Number(range[1]), y = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${x}-${y}/${size}`, 'accept-ranges': 'bytes', 'content-length': y - x + 1 }); fs.createReadStream(f, { start: x, end: y }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const FILE = '/videos/Lantern Grove - 02.webm'; const ENTRY = { name: 'Lantern Grove - 02.webm', path: FILE, dir: false, size: 123456, mtime: 1700000000000 };

  const page = async (kind, lang, o = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark', hasTouch: kind !== 'pc' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await pg.addInitScript(([k, l, base, ex, entry]) => {
      // (ffmpeg stubbed: a sheet asked for is the test's made-up one, after `__sheetWait` ms; a sheet listed in `__holdSheets` waits until released.)
      const files = new Map(); window.__ff = []; window.__holdSheets = new Set(ex.hold || []); window.__release = {};
      const ffmpeg = async (o) => { const a = o.args; window.__ff.push(a); const out = a[a.length - 1];
        // (A stream's frame — streamFrames.ts, one picture from the link —: the same made-up picture.)
        if (a.includes('-rw_timeout')) files.set(out, new Uint8Array(await (await fetch(`${base}/media/sheet.jpg`)).arrayBuffer()));
        if (a.some((x) => /tile=10x3/.test(x))) { const from = Number(a[a.indexOf('-ss') + 1]); if (window.__holdSheets.has(from)) await new Promise((r) => { window.__release[from] = r; }); files.set(out, new Uint8Array(await (await fetch(`${base}/media/sheet.jpg`)).arrayBuffer())); }
        return { code: 0, log: '' }; };
      const writeTemp = async (n) => `/tmp/kt/${n}`; const listing = { entries: [entry] };
      navigator.getBattery = async () => ({ charging: !!ex.charging, level: 0.8, addEventListener() {} });
      if (k === 'pc') {
        localStorage.setItem('kt.pc.starter', '1');
        window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffmpeg, writeTemp, ffprobe: async () => ({ streams: [], chapters: ex.chapters || [] }), ffmpegAvailable: async () => ({ ok: true }), siblings: async () => [], listDir: async () => listing, removeFile: async (x) => { files.delete(x); },
          readFile: async (x) => { if (files.has(x)) return files.get(x).buffer; throw new Error('none'); } }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
      } else {
        const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }), ffmpeg, writeTemp: async (o) => ({ path: await writeTemp(o.name) }), ffprobe: async () => ({ json: JSON.stringify({ streams: [], chapters: ex.chapters || [] }) }),
          packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: null, size: 0 }, abi: 'arm64-v8a' }), siblings: async () => ({ paths: [] }), listDir: async () => listing,
          localUrl: async (o) => (files.has(o.path) ? { url: URL.createObjectURL(new Blob([files.get(o.path)])) } : { url: /Real episode/.test(o.path) ? `${base}/real/episode.mkv` : `${base}/media/clip.webm` }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
        localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, ...(ex.prefs || {}) }));
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', playerPauseOverlay: false, playerEngine: 'web', ...(ex.settings || {}) }));
        if (ex.found) localStorage.setItem('kt.player.introprint', JSON.stringify({ [`${entry.path}|${entry.size}|${Math.round(entry.mtime)}`]: { intro: [30, 120], outro: [100, 10], n: 2, at: 1 } }));
        if (ex.cache) localStorage.setItem('kt.player.seekprev', JSON.stringify({ '/videos/old.mkv|1400': { sheets: { 0: { path: '/tmp/kt/old0.jpg', bytes: 3 * 1048576 + 400000 } }, at: 1 } })); }
    }, [kind, lang, BASE, o, ENTRY]);
    await pg.goto(`${BASE}/#/`); await pg.waitForTimeout(800);
    return { p: pg, ctx };
  };
  const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(c); if (!m || (m[4] !== undefined && Number(m[4]) < 0.05)) return false; const [r, g, b] = [+m[1], +m[2], +m[3]]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; if (hue < 0) hue += 360; return hue >= 20 && hue <= 65; };
  const play = async (pg, url, file) => { for (let i = 0; i < 5; i++) { await pg.evaluate(([u, f]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Lantern Grove - 02', ...(f ? { path: f } : {}) } })), [url, file]); if (await pg.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) break; }
    await pg.waitForFunction(() => document.querySelector('.kt-video')?.duration > 500, null, { timeout: 15000 }).catch(() => undefined); };
  const at = async (pg, frac) => { await pg.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()); document.querySelector('.kt-player')?.classList.remove('hide-ui'); }); const b = await pg.$eval('.kt-seek', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, rtl: getComputedStyle(e).direction === 'rtl' }; }); return { x: b.x + (b.rtl ? 1 - frac : frac) * b.w, y: b.y + b.h / 2 }; };
  const view = (pg) => pg.evaluate(() => { const e = document.querySelector('.kt-preview'); const pic = e?.querySelector('.kt-preview-pic'); const bub = document.querySelector('.kt-bubble:not([hidden]), .pcx-pill:not([hidden])');   // (a computer's pill: pc/seekBar.ts)
    return { shown: !!e && !e.hidden, label: e?.querySelector('b')?.textContent, pic: !!pic && !pic.hidden, exact: pic?.dataset.exact, picW: pic && !pic.hidden ? pic.clientWidth : 0, bg: pic?.style.backgroundImage ?? '', pos: pic?.style.backgroundPosition, bubble: !!bub && !bub.hidden && bub.textContent }; });

  for (const kind of ['pc', 'phone']) for (const lang of ['en', 'ar']) {
    const tag = `${kind} ${lang}`; const W = kind === 'pc' ? 'pc1280' : 'phone412'; const MIN = kind === 'pc' ? 40 : 48;
    const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `P11-${name}-${W}-${lang}.png`) }); };
    // (A local file: the second sheet (from 300 s) held back until released; a found intro kept for this file.)
    { const { p: pg, ctx } = await page(kind, lang, { hold: [300], found: true, charging: true, settings: kind === 'phone' ? { playerSkip: { sound: true } } : {} });
      await play(pg, `${BASE}/media/clip.webm`, FILE);
      const pos = async (f) => { const q = await at(pg, f); if (kind === 'pc') await pg.mouse.move(q.x, q.y); else { await pg.mouse.move(q.x, q.y); await pg.mouse.down(); await pg.mouse.move(q.x + 1, q.y); } await sleep(150); return q; };
      const leave = async () => { if (kind === 'pc') await pg.mouse.move(5, 5); else await pg.mouse.up(); await sleep(100); };
      // (Before any sheet: the time alone, at once.)
      await pos(0.75); let v = await view(pg); ok(`${tag}: at once — the time shown (${v.label})`, v.shown && /7:30|7:2\d|7:3\d/.test(v.label || ''), v); await leave();
      // (A drag on the phone moved playback there: back to the start, where the sheets begin.)
      await pg.evaluate(() => { const vd = document.querySelector('.kt-video'); vd.currentTime = 0; });
      await pg.waitForFunction(() => window.__ff.some((a) => a.some((x) => /tile=10x3/.test(x))), null, { timeout: 12000 }).catch(() => undefined); await sleep(500);
      const sheetsAsked = await pg.evaluate(() => window.__ff.filter((a) => a.some((x) => /tile=10x3/.test(x))).map((a) => a[a.indexOf('-ss') + 1]));
      ok(`${tag}: sheets made after start, from where playback is (${sheetsAsked.join(',')})`, sheetsAsked[0] === '0' && sheetsAsked.includes('300'), sheetsAsked);
      await pos(0.75); v = await view(pg); ok(`${tag}: its sheet not made yet → the nearest made picture (the first sheet's last), the time exact`, v.pic && v.exact === 'false' && /blob:/.test(v.bg) && /7:30|7:2\d|7:3\d/.test(v.label || ''), v);
      await shot(pg, 'seek-nearest'); await leave();
      await pg.evaluate(() => window.__release[300]?.()); await sleep(600);
      await pos(0.75); v = await view(pg); ok(`${tag}: its sheet made → its own picture (160 px)`, v.pic && v.exact === 'true' && Math.round(v.picW) === 160, v);
      await shot(pg, 'seek-preview');
      // (The intro found by sound, drawn on the bar.)
      const found = await pg.$$eval('.kt-seek .kt-sb-found', (es) => es.map((e) => [e.dataset.kind, e.style.insetInlineStart, e.style.width]));
      ok(`${tag}: the intro and credits found by sound drawn on the bar (${JSON.stringify(found)})`, found.length === 2 && found[0][0] === 'intro' && Math.abs(parseFloat(found[0][1]) - 5) < 0.05 && Math.abs(parseFloat(found[0][2]) - 15) < 0.05, found);
      const cols = await pg.$$eval('.kt-preview, .kt-preview *, .kt-sb-found', (es) => es.flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopColor]));
      ok(`${tag}: nothing yellow, amber or orange`, !cols.some(warm), cols.filter(warm));
      await leave(); await shot(pg, 'seekbar-found');
      await pg.evaluate(() => document.querySelector('.kt-player .kt-top button')?.click()); await sleep(300);
      // (Settings → Player rows: the cache now holds the sheets.)
      await pg.goto(`${BASE}/#/settings/player`); await pg.waitForSelector('.kt-prev-rows', { state: 'attached', timeout: 15000 }).catch(() => undefined); await showGroup(pg, 'prev'); await sleep(500);
      // (The rows sit in two sub-groups — Seek bar, Skipping —: each read while it is shown; a phone shows one at a time.)
      const read = () => pg.evaluate(() => { const r = (sel) => document.querySelector(sel); const box = (e) => (e ? e.getBoundingClientRect() : null);
        const sw = (id) => { const l = document.querySelector(`[data-skip="${id}"]`); const i = l?.querySelector('input'); return l ? { on: i.checked, role: i.getAttribute('role'), h: box(l).height } : null; };
        const clear = r('.kt-prev-clear'); const forget = r('.kt-found-forget');
        return { seek: sw('seekprev'), bat: sw('seekbat'), sound: sw('sound'), clear: clear && { dis: clear.disabled, h: box(clear).height, text: clear.textContent }, size: clear?.closest('.row')?.querySelector('small')?.textContent, forget: forget && { dis: forget.disabled, h: box(forget).height } }; });
      const ex = await read(); await showGroup(pg, 'skip'); const sk = await read();
      const rows = { seek: ex.seek, bat: ex.bat, clear: ex.clear, size: ex.size, sound: sk.sound, forget: sk.forget };
      ok(`${tag}: «Seek previews» a switch, on`, rows.seek && rows.seek.on && rows.seek.role === 'switch', rows);
      ok(`${tag}: «Also on battery» only on the phone, off`, kind === 'pc' ? !rows.bat : rows.bat && !rows.bat.on, rows.bat);
      ok(`${tag}: «Find intros by sound» a switch (${kind === 'pc' ? 'on by default' : 'turned on here'})`, rows.sound && rows.sound.on && rows.sound.role === 'switch', rows.sound);
      ok(`${tag}: the preview cache's size shown, «Clear» on, ≥ ${MIN} px`, rows.clear && !rows.clear.dis && rows.clear.h >= MIN - 0.5 && /\d/.test(rows.size || ''), rows);
      ok(`${tag}: «Forget found intros» on, ≥ ${MIN} px`, rows.forget && !rows.forget.dis && rows.forget.h >= MIN - 0.5, rows.forget);
      await pg.evaluate(() => document.querySelector('[data-skip="sound"]')?.scrollIntoView({ block: 'center' })); await sleep(200); await shot(pg, 'settings-skip');
      await showGroup(pg, 'prev'); await pg.evaluate(() => document.querySelector('.kt-prev-rows')?.scrollIntoView({ block: 'center' })); await sleep(200); await shot(pg, 'settings-previews');
      const scols = await pg.$$eval('.kt-prev-rows *, .kt-skip-rows *', (es) => es.flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]));
      ok(`${tag}: settings rows — nothing yellow, amber or orange`, !scols.some(warm), scols.filter(warm));
      await showGroup(pg, 'skip'); await pg.click('.kt-found-forget'); await sleep(300);
      ok(`${tag}: forgotten — the button off, a toast with Undo`, await pg.evaluate(() => !!document.querySelector('.kt-found-forget')?.disabled && !localStorage.getItem('kt.player.introprint') && !!document.querySelector('.toast button')));
      await pg.evaluate(() => document.querySelector('.toast button')?.click()); await sleep(300);
      ok(`${tag}: …Undo brings them back`, await pg.evaluate(() => !!localStorage.getItem('kt.player.introprint') && !document.querySelector('.kt-found-forget')?.disabled));
      await showGroup(pg, 'prev'); await pg.click('.kt-prev-clear'); await sleep(400);
      ok(`${tag}: «Clear» — the cache emptied, the button off`, await pg.evaluate(() => !localStorage.getItem('kt.player.seekprev') && !!document.querySelector('.kt-prev-clear')?.disabled));
      await ctx.close(); }
    // (A phone on battery: no sheets until «Also on battery».)
    if (kind === 'phone') { const { p: pg, ctx } = await page(kind, lang, { charging: false });
      await play(pg, `${BASE}/media/clip.webm`, FILE); await sleep(3500);
      ok(`${tag}: on battery — no sheets made`, (await pg.evaluate(() => window.__ff.filter((a) => a.some((x) => /tile=10x3/.test(x))).length)) === 0);
      await ctx.close();
      const b2 = await page(kind, lang, { charging: false, prefs: { seekPreviewBattery: true } }); await play(b2.p, `${BASE}/media/clip.webm`, FILE); await sleep(3500);
      ok(`${tag}: «Also on battery» on — sheets made`, (await b2.p.evaluate(() => window.__ff.filter((a) => a.some((x) => /tile=10x3/.test(x))).length)) > 0);
      await b2.ctx.close(); }
    // (P15: a local file with chapters — named ones, an opening, a sponsor stretch —: ticks at each chapter, every known
    // part drawn as a span in its kind's plain style, the chapter's name in the time pill; a file with none (the first
    // block above) has no tick and no part but the ones found by sound.)
    { const ch = (a, b, title) => ({ start_time: String(a), end_time: String(b), tags: { title } });
      const { p: pg, ctx } = await page(kind, lang, { charging: true, prefs: { seekPreview: false }, chapters: [ch(0, 30, 'Cold open'), ch(30, 120, 'Opening'), ch(120, 300, 'Part A'), ch(300, 330, '[SponsorBlock]: Sponsor'), ch(330, 540, 'Part B'), ch(540, 600, '')] });
      await play(pg, `${BASE}/media/clip.webm`, FILE); await pg.waitForFunction(() => document.querySelectorAll('.kt-seek .kt-segmark').length >= 2, null, { timeout: 15000 }).catch(() => undefined); await sleep(300);
      const marks = await pg.$$eval('.kt-seek .kt-segmark', (es) => es.map((e) => ({ k: e.dataset.k, kind: e.dataset.kind, src: e.dataset.src, s: parseFloat(e.style.insetInlineStart), w: parseFloat(e.style.width), bg: getComputedStyle(e).backgroundColor })));
      ok(`${tag}: chapters — the opening (from the chapters) drawn as an opening-side span`, marks.some((m) => m.k === 'open' && m.kind === 'intro' && m.src === 'chapters' && Math.abs(m.s - 5) < 0.1 && Math.abs(m.w - 15) < 0.1), marks);
      ok(`${tag}: chapters — the sponsor stretch drawn in its own style`, marks.some((m) => m.k === 'sponsor' && Math.abs(m.s - 50) < 0.1 && Math.abs(m.w - 5) < 0.1) && new Set(marks.map((m) => m.bg)).size === new Set(marks.map((m) => m.k)).size, marks);
      ok(`${tag}: chapters — the marks' colours: nothing yellow, amber or orange`, !marks.some((m) => warm(m.bg)), marks.map((m) => m.bg));
      const ticks = await pg.$$eval('.kt-seek .kt-chapter', (es) => es.map((e) => Math.round(parseFloat(e.style.insetInlineStart))));
      ok(`${tag}: chapters — a tick at each chapter after the first (sponsor marker left out): ${ticks.join(',')}`, JSON.stringify(ticks) === JSON.stringify([5, 20, 55, 90]), ticks);
      const pill = async (f) => { const q = await at(pg, f); await pg.mouse.move(q.x, q.y); if (kind !== 'pc') { await pg.mouse.down(); await pg.mouse.move(q.x + 1, q.y); } await sleep(200); const v = await pg.evaluate(() => { const b = [...document.querySelectorAll('.kt-preview:not([hidden]) b, .kt-bubble:not([hidden]), .pcx-pill:not([hidden])')][0]; return b ? { all: b.textContent, chap: b.querySelector('.kt-pill-chap')?.textContent ?? '' } : null; }); if (kind !== 'pc') await pg.mouse.up(); else await pg.mouse.move(5, 5); await sleep(100); return v; };
      let v = await pill(0.35); ok(`${tag}: the pill over «Part A» names it under the time (${v && v.all})`, !!v && v.chap === 'Part A' && /\d:\d\d/.test(v.all.replace(/[٠-٩]/g, '0')), v);
      if (SHOTS) { const q = await at(pg, 0.35); await pg.mouse.move(q.x, q.y); if (kind !== 'pc') { await pg.mouse.down(); await pg.mouse.move(q.x + 1, q.y); } await sleep(250); await pg.screenshot({ path: path.join(SHOTS, `P15-seek-marks-${W}-${lang}.png`) }); if (kind !== 'pc') await pg.mouse.up(); }
      v = await pill(0.95); ok(`${tag}: an untitled chapter — «${lang === 'ar' ? 'الفصل' : 'Chapter'} 5» (the sponsor marker not counted)`, !!v && /5|٥/.test(v.chap) && v.chap.includes(lang === 'ar' ? 'الفصل' : 'Chapter'), v);
      await ctx.close(); }
    // (A file with no chapters: no tick, no part but what sound found, the pill the time alone.)
    { const { p: pg, ctx } = await page(kind, lang, { charging: true, prefs: { seekPreview: false } }); await play(pg, `${BASE}/media/clip.webm`, FILE); await sleep(2500);
      const q = await at(pg, 0.4); await pg.mouse.move(q.x, q.y); if (kind !== 'pc') { await pg.mouse.down(); await pg.mouse.move(q.x + 1, q.y); } await sleep(200);
      const r = await pg.evaluate(() => ({ ticks: document.querySelectorAll('.kt-seek .kt-chapter').length, marks: document.querySelectorAll('.kt-seek .kt-segmark').length, chap: document.querySelectorAll('.kt-pill-chap').length, txt: [...document.querySelectorAll('.kt-preview:not([hidden]) b, .kt-bubble:not([hidden]), .pcx-pill:not([hidden])')].map((b) => b.textContent).join('|') }));
      ok(`${tag}: no chapters — no tick, no mark, the pill the time alone (${r.txt})`, r.ticks === 0 && r.marks === 0 && r.chap === 0 && /^\d+:\d\d$/.test(r.txt.replace(/[٠-٩]/g, '0')), r);
      if (kind !== 'pc') await pg.mouse.up(); await ctx.close(); }
    // (A stream — streamFrames.ts: no sheets made ahead; the frame under the pointer or the finger asked of ffmpeg from
    // the link on hover, the time alone in the pill or the bubble meanwhile, the picture — a single one — once made.)
    { const { p: pg, ctx } = await page(kind, lang, { charging: true }); const url = `${BASE}/media/clip.webm`; await play(pg, url, null); await sleep(2800);
      const q = await at(pg, 0.5); await pg.mouse.move(q.x, q.y); if (kind !== 'pc') { await pg.mouse.down(); await pg.mouse.move(q.x + 1, q.y); } await sleep(200);
      const v = await view(pg); ok(`${tag}: a stream — the time at once (${v.bubble || v.label})`, !!(v.bubble || v.label), v);
      await pg.waitForFunction(() => { const p = document.querySelector('.kt-preview:not([hidden]) .kt-preview-pic'); return !!p && !p.hidden; }, null, { timeout: 8000 }).catch(() => undefined);
      const ff = await pg.evaluate(() => window.__ff); const w = await view(pg);
      ok(`${tag}: a stream — no sheets, one frame at a time asked of the link`, ff.length > 0 && !ff.some((a) => a.some((x) => /tile=10x3/.test(x))) && ff.every((a) => a[a.indexOf('-i') + 1] === url && a[a.indexOf('-frames:v') + 1] === '1'), ff);
      ok(`${tag}: a stream — the frame's picture once made, a single picture (the pill gone)`, w.shown && w.pic && /^160px/.test(await pg.$eval('.kt-preview-pic', (e) => e.style.backgroundSize)) && !(await pg.$('.kt-bubble:not([hidden]), .pcx-pill:not([hidden])')), w);
      await shot(pg, 'seek-stream'); if (kind !== 'pc') await pg.mouse.up(); await ctx.close(); }
  }
  // ---- KR_REAL_VIDEO=<a real episode> (local only; never part of CI): played as a local file, its own chapters (as
  // ffprobe reads them) given to the player — the bar's ticks and marks exactly what they say (none for a file without
  // chapters), and the pill the time alone unless there are chapters.
  if (REAL) {
    const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_chapters', '-show_format', REAL]).toString());
    const chs = pr.chapters || []; console.log(`real: length ${Number(pr.format.duration).toFixed(1)} s; chapters ${chs.length}`);
    for (const kind of ['pc', 'phone']) {
      const tag = `real ${kind}`; const { p: pg, ctx } = await page(kind, 'en', { charging: true, prefs: { seekPreview: false }, chapters: chs });
      await pg.evaluate((b) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/real/episode.mkv`, name: 'Real episode', path: '/videos/Real episode.mkv' } })), BASE);
      const fr = await pg.waitForFunction(() => { const v = document.querySelector('.kt-player video.kt-video'); return v && v.duration > 100 ? v.duration : null; }, null, { timeout: 35000 }).then((x) => x.jsonValue(), () => 0);
      await sleep(3000);
      const q = await at(pg, 0.4); await pg.mouse.move(q.x, q.y); if (kind !== 'pc') { await pg.mouse.down(); await pg.mouse.move(q.x + 1, q.y); } await sleep(250);
      const r = await pg.evaluate(() => ({ ticks: document.querySelectorAll('.kt-seek .kt-chapter').length, marks: [...document.querySelectorAll('.kt-seek .kt-segmark')].map((e) => e.dataset.kind + ':' + e.dataset.src), chap: document.querySelectorAll('.kt-pill-chap').length, txt: [...document.querySelectorAll('.kt-preview:not([hidden]) b, .kt-bubble:not([hidden]), .pcx-pill:not([hidden])')].map((b) => b.textContent).join('|') }));
      console.log(`${tag}: duration ${Number(fr).toFixed(1)} s → ${JSON.stringify(r)}`);
      ok(`${tag}: the file played (its length known)`, fr > 100, fr);
      if (!chs.length) ok(`${tag}: no chapters in the file — no false tick or mark on the bar, the pill the time alone`, r.ticks === 0 && r.marks.length === 0 && r.chap === 0 && /^\d+:\d\d$/.test(r.txt), r);
      else ok(`${tag}: its ${chs.length} chapters — ticks for all but the first, the chapter named in the pill`, r.ticks >= 1 && r.chap === 1, r);
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `P15-seek-real-${kind === 'pc' ? 'pc1280' : 'phone412'}.png`) });
      if (kind !== 'pc') await pg.mouse.up(); await ctx.close();
    }
  }
  ok('no page errors', !errors.length, errors);
  await br.close(); web.close(); end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
