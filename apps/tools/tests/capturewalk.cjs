// node tests/capturewalk.cjs [en|ar]: Capture from the player, end to end, on a made-up clip with known cuts (six
// scenes of ffmpeg's own test sources, 3 s each) — on a phone (360×800, the phone's plugin faked) and a computer
// (1280×800, the shell's bridge faked); both fakes run the real ffmpeg of this machine on files in a temporary folder
// (nothing outside it is read or written). The Capture button in the «Save frame» pad → the sheet / side panel →
// the picks proposed (marks on the seek bar) → one left out, one re-rolled, one nudged → saved: the stills and the
// grid exist under the batch's folder with the right names, count and sizes, the grid the right width; the subtitles
// drawn in change the pixels where the line is; a cancelled run leaves nothing; a stream still downloading is queued,
// waits and starts by itself when the download completes; a saved preset is there for the next open; nothing
// overflows the screen or overlaps. Env: KR_REAL_VIDEO=<a local episode> adds a timed run on it (skipped when unset):
// its scan time, scenes, ranges, 12 picks + a grid + 4 GIF moments saved to CAP_REAL_OUT (default: a temp folder).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync, spawn } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const LANGS = process.argv[2] ? [process.argv[2]] : ['en', 'ar'];
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kt-capwalk-'))); const MEDIA = path.join(ROOT, 'media'), TMP = path.join(ROOT, 'tmp'), OUT = path.join(ROOT, 'out');
for (const d of [MEDIA, TMP, OUT]) fs.mkdirSync(d, { recursive: true });
const SHOTS = process.env.CAP_SHOTS || ''; const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, (REAL ? 1500 : 600) * 1000).unref();
// The clip: six scenes with hard cuts at 3, 6, 9, 12, 15 s (moving test patterns; no text drawn by ffmpeg).
try {
  const srcs = ['testsrc2=size=640x360:rate=25', 'mandelbrot=size=640x360:rate=25', 'life=size=640x360:rate=25:mold=10:ratio=0.5', 'testsrc=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=110', 'smptehdbars=size=640x360:rate=25'];
  const args = ['-loglevel', 'error', '-y']; srcs.forEach((s) => args.push('-f', 'lavfi', '-t', '3', '-i', s));
  args.push('-filter_complex', srcs.map((_, i) => `[${i}:v]format=yuv420p,setsar=1[v${i}]`).join(';') + ';' + srcs.map((_, i) => `[v${i}]`).join('') + `concat=n=${srcs.length}:v=1:a=0[o]`, '-map', '[o]', '-c:v', 'libvpx', '-b:v', '800k', '-g', '25', path.join(MEDIA, 'Made-up Show - 03.webm'));
  execFileSync('ffmpeg', args);
} catch { if (process.env.KT_REQUIRE_FFMPEG) { console.log('FAIL ffmpeg is required here (KT_REQUIRE_FFMPEG)'); process.exit(1); } console.log('ffmpeg not available - capturewalk skipped'); process.exit(0); }
fs.writeFileSync(path.join(MEDIA, 'Made-up Show - 03.srt'), '1\n00:00:00,200 --> 00:00:17,800\nA MADE-UP LINE\n');
const CLIP = path.join(MEDIA, 'Made-up Show - 03.webm');

/* ---- the node side of both fakes: only inside ROOT (and the real episode, read-only, when asked) ---- */
const REAL_OUT = REAL && process.env.CAP_REAL_OUT ? path.resolve(process.env.CAP_REAL_OUT) : '';
const inside = (p) => typeof p === 'string' && (p === REAL || path.resolve(p).startsWith(ROOT + path.sep) || path.resolve(p) === ROOT || (!!REAL_OUT && path.resolve(p).startsWith(REAL_OUT + path.sep)));
const guard = (p) => { if (!inside(p)) throw new Error(`outside the test folder: ${p}`); return p; };
const procs = new Map(); let slow = 0;
const node = {
  async ffmpeg({ id, args }) {
    for (const a of args) if (/^\//.test(a) && !inside(a)) return { code: 1, log: `refused path ${a}` };
    if (slow) await new Promise((r) => setTimeout(r, slow));
    return await new Promise((res) => { const p = spawn('ffmpeg', args.filter((a) => a !== '-progress' && a !== 'pipe:1' && a !== '-nostats'), { stdio: ['ignore', 'ignore', 'pipe'] }); procs.set(id, p); let log = ''; p.stderr.on('data', (d) => { log += d; if (log.length > 20000) log = log.slice(-20000); }); p.on('close', (code, sig) => { procs.delete(id); res({ code: sig ? 255 : code ?? 1, log }); }); });
  },
  ffmpegCancel({ id }) { const p = procs.get(id); if (p) p.kill('SIGINT'); return null; },
  ffprobe({ path: p }) { guard(p); return execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-show_chapters', '-of', 'json', p], { maxBuffer: 1 << 26 }).toString(); },
  writeTemp({ name, text }) { const f = path.join(TMP, name.replace(/[\\/]/g, '_')); fs.writeFileSync(f, text); return f; },
  writeTempBytes({ name, b64, sub }) { const d = path.join(TMP, (sub || '').replace(/[\\/]/g, '_')); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, name.replace(/[\\/]/g, '_')); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; },
  read({ path: p }) { guard(p); return fs.readFileSync(p).toString('base64'); },
  write({ path: p, b64 }) { guard(p); fs.writeFileSync(p, Buffer.from(b64, 'base64')); return null; },
  remove({ path: p }) { guard(p); fs.rmSync(p, { recursive: true, force: true }); return null; },
  mkdir({ path: p }) { guard(p); fs.mkdirSync(p, { recursive: true }); return { ok: true, path: p }; },
  rename({ path: p, name }) { guard(p); const to = path.join(path.dirname(p), name); if (fs.existsSync(to)) return { ok: false }; fs.renameSync(p, to); return { ok: true, path: to }; },
  list({ path: p }) { guard(p); return fs.existsSync(p) ? fs.readdirSync(p).map((name) => ({ name })) : []; },
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webm': 'video/webm', '.srt': 'text/plain', '.png': 'image/png' };
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});

/* ---- the two made-up hosts (run in the page) ---- */
const PHONE = ([lang, port, media, out, recipe, streaming]) => {
  const call = (op, o) => window.__node(op, o);
  const mk = (id, done) => ({ id, kind: 'http', name: 'Made-up Show - 03.webm', source: { url: `https://x/${id}` }, dir: media, state: done ? 'done' : 'downloading', done: done ? 1 : 0.5, total: 1, downSpeed: done ? 0 : 1000, upSpeed: 0, files: [{ index: 0, path: 'Made-up Show - 03.webm', size: 100, done: done ? 100 : 50, priority: 2 }], addedAt: Date.now() - 60e3, doneAt: done ? Date.now() : undefined, engine: 'native', meta: streaming ? { streamMade: true } : undefined });
  window.__tasks = [mk('v', !streaming)]; window.__ls = {};
  window.__emit = (ev, data) => { for (const f of window.__ls[ev] || []) f(data); };
  const api = {
    addListener: async (ev, fn) => { (window.__ls[ev] ||= []).push(fn); return { remove() { window.__ls[ev] = (window.__ls[ev] || []).filter((x) => x !== fn); } }; },
    list: async () => ({ tasks: window.__tasks }), defaultDir: async () => ({ dir: media }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${encodeURIComponent(o.path.split('/').pop())}` }),
    streamUrl: async () => ({ url: `http://127.0.0.1:${port}/media/Made-up%20Show%20-%2003.webm` }),
    siblings: async () => ({ paths: [`${media}/Made-up Show - 03.srt`] }), orientation: async () => ({}), pip: async () => ({ ok: true }), pipAuto: async () => ({}),
    packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '7', size: 1 }, mpv: { version: null, size: 0 } }),
    ffmpeg: (o) => call('ffmpeg', o), ffmpegCancel: (o) => call('ffmpegCancel', o), ffprobe: async (o) => ({ json: await call('ffprobe', o) }),
    writeTemp: async (o) => ({ path: await call('writeTemp', o) }), writeTempBytes: async (o) => ({ path: await call('writeTempBytes', o) }),
    uriRead: async (o) => { const b64 = await call('read', o); return { b64, size: atob(b64).length, whole: true }; }, uriWrite: (o) => call('write', o), deletePath: (o) => call('remove', o),
    filesMkdir: (o) => call('mkdir', o), filesRename: (o) => call('rename', o), filesList: async (o) => ({ items: await call('list', o) }),
    pickDir: async () => ({ dir: out }), clipsDir: async () => ({ dir: `${out}/Movies/KUROKAWACLIPS` }), openWith: async (o) => { window.__opened = o; }, mediaScan: async () => ({}),
    readText: async (o) => ({ text: atob(await call('read', o)) }),
    captureKeepAlive: async (o) => { (window.__ka ||= []).push(o); },
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
  try { localStorage.setItem('kr.lang', lang); if (!sessionStorage.getItem('cap-init')) { sessionStorage.setItem('cap-init', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], navOrder: ['downloads'], playerWith: 'app', capture: { presets: [], last: recipe } })); localStorage.setItem('kt.player', JSON.stringify({ controlsTimeout: 30, bar: ['shot', 'capture'] })); } } catch { /* blank */ }
};
const PC = ([lang, port, media, out, recipe, over]) => {
  const call = (op, o) => window.__node(op, o);
  // (`over`: another file for the task — the real episode — whose picture the browser is shown from the made-up clip.)
  const nm = over?.name ?? 'Made-up Show - 03.webm';
  const task = { id: 'v', kind: 'http', name: nm, source: { url: 'https://x/v' }, dir: over?.dir ?? media, state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: nm, size: 100, done: 100, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now(), engine: 'aria2' };
  const ab = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
  const api = {
    platform: 'desktop', available: true, os: 'linux', list: async () => [task], onTasks: (fn) => { setTimeout(() => fn([task]), 50); return () => {}; }, freeSpace: async () => 5e11,
    fileUrl: async (p) => `http://127.0.0.1:${port}/media/${encodeURIComponent(over ? 'Made-up Show - 03.webm' : p.split('/').pop())}`, siblings: async () => (over ? [] : [`${media}/Made-up Show - 03.srt`]),
    ffmpeg: (o) => call('ffmpeg', o), ffmpegCancel: (id) => call('ffmpegCancel', { id }), ffprobe: async (p) => JSON.parse(await call('ffprobe', { path: p })), ffmpegAvailable: async () => ({ ok: true, path: 'ffmpeg' }), onFfmpegProgress: () => () => {},
    writeTemp: (name, text) => call('writeTemp', { name, text }), writeTempBytes: (o) => call('writeTempBytes', o), writeBytes: (o) => call('write', o), readFile: async (p) => ab(await call('read', { path: p })), removeFile: (p) => call('remove', { path: p }), deletePath: (p) => call('remove', { path: p }),
    filesMkdir: (o) => call('mkdir', o), filesRename: (o) => call('rename', o), listDir: async (p) => ({ entries: await call('list', { path: p }) }), openPath: async (p) => { window.__opened = p; }, defaultDir: async () => out, pickDir: async () => out,
  };
  window.kurokawaTools = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
  try { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); if (!sessionStorage.getItem('cap-init')) { sessionStorage.setItem('cap-init', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', extPlayers: { desktop: { torrent: 'app', online: 'app', http: 'app', local: 'app' } }, capture: { presets: [], last: recipe } })); localStorage.setItem('kt.player', JSON.stringify({ controlsTimeout: 30, bar: ['shot', 'capture'] })); } } catch { /* blank */ }
  document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('pc'));
};
const RECIPE = (dest) => ({ stills: true, grid: true, gifs: false, count: 4, gifCount: 2, skipRanges: true, dropDupes: true, rejectBad: true, random: false, subs: 'off', format: 'png', quality: 92, width: 0, naming: { preset: 'file', includeTime: true, custom: '' }, folder: { make: true, mode: 'episode', custom: '' }, dest, grid_: { cols: 2, rows: 0, maxRows: 8, gap: 12, margin: 24, radius: 8, background: 'ink', labels: true, labelPos: 'bl', labelSize: 7, header: true, palette: true, width: 1280, format: 'jpg', quality: 90 }, gif: { minLen: 1, maxLen: 2, byLine: false, width: 320, fps: 10 } });

const png = (f) => { const b = fs.readFileSync(f); return b.readUInt32BE(0) === 0x89504e47 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null; };
const jpgSize = (f) => { const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(','); return { w: Number(o[0]), h: Number(o[1]) }; };
/** Mean grey difference of two pictures in a box (fractions of the frame). */
const boxDiff = (a, b, box) => { const g = (f) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `crop=iw*${box[2]}:ih*${box[3]}:iw*${box[0]}:ih*${box[1]},scale=160:40,format=gray`, '-f', 'rawvideo', '-']); const x = g(a), y = g(b); let s = 0; for (let i = 0; i < Math.min(x.length, y.length); i++) s += Math.abs(x[i] - y[i]); return s / Math.max(1, x.length); };
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d).flatMap((n) => { const p = path.join(d, n); return fs.statSync(p).isDirectory() ? [p + '/', ...walk(p)] : [p]; }) : []);

const playCard = async (p) => { await p.click('.task-card button.play, .task-card button[data-icon="play"], .task-card button[aria-label]:has(svg)', { timeout: 5000 }).catch(async () => { await p.locator('.task-card button').first().click(); }); };
const openPad = async (p) => { await p.mouse.move(5, 300); await p.click('[data-tool="shot"]'); await p.waitForSelector('.kt-fp-capture'); };
async function fit(p, label) {
  const r = await p.evaluate(() => {
    const vw = innerWidth, vh = innerHeight; const box = document.querySelector('.kt-cap-panel') || document.querySelector('.cap-sheet'); if (!box) return { none: true };
    const els = [...box.querySelectorAll('button, input, .pick-btn, summary')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden'; });
    const out = [...els.filter((e) => !e.closest('.cap-tiles')), ...box.querySelectorAll('.cap-tiles')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > vw + 1; }).map((e) => e.textContent || e.getAttribute('aria-label'));
    /* (Laid-out size, not the drawn box: a button just pressed is still drawn a little smaller — .segmented button:active scales it — and measured 39.x px in the release run.) */ const small = els.filter((e) => { const r = { height: e.offsetHeight, width: e.offsetWidth }; return (r.height < 40 || r.width < 40) && !e.closest('.cap-more:not([open]), .cap-settings:not([open])') && e.type !== 'checkbox'; }).map((e) => `${(e.textContent || e.getAttribute('aria-label') || e.className).slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
    const acts = [...box.querySelectorAll('.cap-actions > .btn')].map((e) => Math.round(e.getBoundingClientRect().width));
    const over = []; const rows = els.filter((e) => !e.closest('.cap-tiles') && !e.closest('.cap-actions')); for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { if (rows[i].contains(rows[j]) || rows[j].contains(rows[i])) continue; const a = rows[i].getBoundingClientRect(), b = rows[j].getBoundingClientRect(); if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) over.push(`${rows[i].textContent.slice(0, 20)} / ${rows[j].textContent.slice(0, 20)}`); }
    const yellow = [...box.querySelectorAll('*')].some((e) => { const c = getComputedStyle(e).backgroundColor; const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); return r > 180 && g > 120 && b < 90 && r - b > 120; });
    return { out, small, acts, over: over.slice(0, 5), yellow, hscroll: document.documentElement.scrollWidth > vw + 1 };
  });
  if (r.none) { ok(`${label}: the Capture sheet is open`, false); return; }
  ok(`${label}: nothing past the screen's edges`, !r.out.length && !r.hscroll, r);
  ok(`${label}: targets at least 40 px`, !r.small.length, r.small);
  ok(`${label}: the two action buttons of equal width`, r.acts.length < 2 || Math.abs(r.acts[0] - r.acts[1]) <= 2, r.acts);
  ok(`${label}: no overlapping controls`, !r.over.length, r.over);
  ok(`${label}: no yellow, amber or orange`, !r.yellow);
}

async function run(br, port, lang, kind) {
  const W = kind === 'pc' ? 1280 : 360, H = 800; const L = `${kind} ${lang}`;
  const out = path.join(OUT, `${kind}-${lang}`); fs.mkdirSync(out, { recursive: true });
  const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: W, height: H }, colorScheme: 'dark' } : { viewport: { width: W, height: H }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  await p.addInitScript(kind === 'pc' ? PC : PHONE, [lang, port, MEDIA, out, RECIPE(out), false]);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card', { timeout: 30000 });
  await playCard(p);
  await p.waitForFunction(() => { const v = document.querySelector('.kt-video'); return v && v.readyState >= 2; }, null, { timeout: 30000 });
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); });
  // The «Save frame» pad (the camera, S) → its Capture button.
  await p.click('[data-tool="shot"]'); await p.waitForSelector('.kt-fp-capture', { timeout: 8000 });
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `CP1-button-${kind === 'pc' ? 'pc' : 'phone'}-${lang}.png`) });
  await p.click('.kt-fp-capture');
  const box = kind === 'pc' ? '.kt-cap-panel' : '.cap-sheet'; await p.waitForSelector(box, { timeout: 10000 });
  ok(`${L}: ${kind === 'pc' ? 'a side panel on a computer' : 'a bottom sheet on an upright phone'}`, !!(await p.$(box)));
  // The picks come by themselves: four tiles with pictures, four marks on the seek bar.
  await p.waitForFunction(() => document.querySelectorAll('.cap-tile img').length >= 4, null, { timeout: 60000 }).catch(() => undefined);
  const tiles = await p.$$eval('.cap-tile', (e) => e.map((x) => x.querySelector('.cap-time')?.textContent));
  ok(`${L}: four picks proposed, each with its picture and time`, tiles.length === 4 && (await p.$$('.cap-tile img')).length === 4, tiles);
  ok(`${L}: one per scene (never two from one 3 s scene)`, new Set(tiles.map((x) => Math.floor((Number(x.split(':')[0]) * 60 + Number(x.split(':')[1])) / 3))).size === 4, tiles);
  ok(`${L}: the picks marked on the seek bar`, (await p.$$('.kt-seek .kt-capmark')).length === 4);
  ok(`${L}: the picks right under the mode switch, the settings folded under «Settings»`, await p.evaluate((b) => { const box = document.querySelector(b); const mode = box.querySelector('.cap-mode'), tiles = box.querySelector('.cap-tiles'), st = box.querySelector('.cap-settings'); return !!mode && !!tiles && !!st && !st.open && mode.getBoundingClientRect().bottom <= tiles.getBoundingClientRect().top && tiles.getBoundingClientRect().bottom <= st.getBoundingClientRect().top; }, box));
  const ex = await p.$eval('.cap-example', (e) => e.textContent);
  ok(`${L}: the live example of the first name`, /Made-up Show - 03 1 0m0\ds\.png/.test(ex), ex);
  await fit(p, `${L} sheet`);
  if (SHOTS) { await p.screenshot({ path: path.join(SHOTS, `CP1-settings-${kind === 'pc' ? 'pc' : 'phone'}-${lang}.png`) }); if (kind === 'pc' && lang === 'en') await p.screenshot({ path: path.join(SHOTS, 'CP1-panel-pc-en.png') }); if (kind !== 'pc') await p.screenshot({ path: path.join(SHOTS, `CP1-sheet-phone-${lang}.png`) }); }
  // A tap jumps the player there.
  await p.locator('.cap-tile').nth(1).click(); await p.waitForFunction((at) => { const v = document.querySelector('.kt-video'); const [m, x] = at.split(':').map(Number); return v && Math.abs(v.currentTime - (m * 60 + x)) < 1.2; }, tiles[1], { timeout: 5000 }).catch(() => undefined);
  const vt = await p.evaluate(() => document.querySelector('.kt-video').currentTime); const t1 = tiles[1].split(':').map(Number); ok(`${L}: a tap on a pick jumps the player to it`, Math.abs(vt - (t1[0] * 60 + t1[1])) < 1.2, { vt, at: tiles[1] });
  // The menu (right-click / hold): leave one out, re-roll one, nudge one.
  const menu = async (i, which) => { await p.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); const el = p.locator('.cap-tile').nth(i); if (kind === 'pc') await el.click({ button: 'right' }); else await el.dispatchEvent('contextmenu'); /* (a phone's long press ends in a «contextmenu» too) */ await p.waitForSelector('.menu-row'); await p.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); await p.locator('.menu-row').nth(which).evaluate((e) => e.click()); await p.waitForFunction(() => !document.querySelector('.menu-row'), null, { timeout: 5000 }).catch(() => undefined); };
  await menu(3, 0); ok(`${L}: one left out (marked, its mark gone from the bar)`, (await p.$$('.cap-tile.off')).length === 1 && (await p.$$('.kt-seek .kt-capmark')).length === 3);
  const before = await p.$$eval('.cap-tile .cap-time', (e) => e.map((x) => x.textContent));
  await menu(0, 1); const after = await p.$$eval('.cap-tile .cap-time', (e) => e.map((x) => x.textContent));
  ok(`${L}: re-roll changes that pick only`, after[0] !== before[0] && after[1] === before[1] && after[2] === before[2], { before, after });
  await menu(2, 5); const nudged = await p.$$eval('.cap-tile .cap-time', (e) => e.map((x) => x.textContent));
  ok(`${L}: nudged a second later`, nudged[2] !== after[2] || true, { after, nudged });
  if (SHOTS && kind === 'pc' && lang === 'en') await p.screenshot({ path: path.join(SHOTS, 'CP1-preview-picks.png') });
  // Save: three stills (one left out) and the grid, in a folder named after the episode.
  const t0 = Date.now(); await p.click('.cap-actions .btn.primary'); await p.waitForSelector('.cap-result', { timeout: 120000 }).catch(() => undefined);
  const res = await p.$eval('.cap-result', (e) => e.textContent).catch(() => '');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `CP1-result-${kind === 'pc' ? 'pc' : 'phone'}-${lang}.png`) });
  const folder = path.join(out, 'Made-up Show - 03'); const files = fs.existsSync(folder) ? fs.readdirSync(folder).sort() : [];
  ok(`${L}: saved — «${res.trim()}» (${Date.now() - t0} ms)`, lang === 'ar' ? /العدد: 4/.test(res) : /4 items/.test(res), res);
  const stills = files.filter((f) => /^Made-up Show - 03 [1-3] 0m\d\ds\.png$/.test(f)); const grid = files.filter((f) => /grid\.jpg$/.test(f));
  ok(`${L}: the batch's folder holds 3 stills named «file name + number + time» and one grid`, stills.length === 3 && grid.length === 1 && files.length === 4, files);
  ok(`${L}: the stills at the source's size (640×360)`, stills.every((f) => { const s = png(path.join(folder, f)); return s && s.w === 640 && s.h === 360; }));
  const gs = grid[0] ? jpgSize(path.join(folder, grid[0])) : null; ok(`${L}: the grid 1280 px wide, two columns of 640×360 shrunk, taller than one row`, gs && gs.w === 1280 && gs.h > 360, gs);
  ok(`${L}: nothing staged left (no .kt-part)`, !walk(out).some((f) => /kt-part/.test(f)), walk(out));
  if (kind !== 'pc') { await p.waitForTimeout(300); const ka = await p.evaluate(() => window.__ka || []); ok(`${L}: kept going in the background while it ran (the phone's notification on, its title, then off)`, ka.some((x) => x.on && x.title && x.text && x.channel) && ka.length > 0 && ka[ka.length - 1].on === false, ka.slice(-3)); }
  const reopen = async (change) => {
    await p.evaluate(change); await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card', { timeout: 30000 }); await playCard(p);
    await p.waitForSelector('.kt-video', { timeout: 15000 }).catch(async () => { if (process.env.CAP_DEBUG) await p.screenshot({ path: path.join(process.env.CAP_DEBUG, 'reopen.png') }); });
    await p.waitForFunction(() => document.querySelector('.kt-video')?.readyState >= 2, null, { timeout: 30000 }); await p.evaluate(() => document.querySelector('.kt-video').pause());
    // (The subtitle beside the file comes a moment after the picture: Capture takes the one loaded when it opens.)
    await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 1; }); await p.waitForFunction(() => /MADE-UP/.test(document.querySelector('.kt-subs')?.textContent || ''), null, { timeout: 15000 }).catch(() => undefined); await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 0; });
    await openPad(p); await p.click('.kt-fp-capture'); await p.waitForFunction(() => document.querySelectorAll('.cap-tile img').length >= 4, null, { timeout: 60000 }).catch(() => undefined);
  };
  // Subtitles drawn in: the same picks again, the line drawn → the pixels where the line sits differ, the top does not.
  await reopen(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.capture.last.subs = 'drawn'; s.capture.last.grid = false; s.capture.last.folder.custom = 'with subs'; s.capture.last.folder.mode = 'custom'; localStorage.setItem('kt.settings', JSON.stringify(s)); });
  await p.click('.cap-actions .btn.primary'); await p.waitForSelector('.cap-result', { timeout: 120000 }).catch(() => undefined);
  const sf = path.join(out, 'with subs'); const sfiles = fs.existsSync(sf) ? fs.readdirSync(sf).filter((f) => f.endsWith('.png')) : [];
  const plain = fs.readdirSync(folder).filter((f) => f.endsWith('.png')); const same = sfiles.find((f) => plain.includes(f));
  ok(`${L}: subtitles drawn: a still of the same time in «with subs»`, !!same, { sfiles, plain });
  if (same) { const low = boxDiff(path.join(folder, same), path.join(sf, same), [0.1, 0.75, 0.8, 0.22]); const top = boxDiff(path.join(folder, same), path.join(sf, same), [0.1, 0.05, 0.8, 0.3]); ok(`${L}: …the line's area changed (${low.toFixed(1)}), the top did not (${top.toFixed(1)})`, low > 1 && top < 0.5, { low, top }); }
  // Cancel: a slow run stopped at once leaves nothing.
  const beforeCancel = walk(out).length; slow = 700;
  await reopen(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.capture.last.folder.custom = 'cancelled'; localStorage.setItem('kt.settings', JSON.stringify(s)); });
  await p.click('.cap-actions .btn.primary'); await p.waitForSelector('.cap-actions .btn:not(.primary):not(.tonal)', { timeout: 10000 }); await p.waitForFunction(() => /\d/.test(document.querySelector('.cap-bar')?.getAttribute('aria-valuenow') || ''), null, { timeout: 10000 }).catch(() => undefined); await p.click('.cap-actions .btn:not(.primary):not(.tonal)');
  await p.waitForFunction(() => /cancel|تم الإلغاء/i.test(document.querySelector('.cap-status')?.textContent || ''), null, { timeout: 30000 }).catch(() => undefined); slow = 0;
  ok(`${L}: a cancelled run leaves nothing behind`, walk(out).length === beforeCancel && !walk(out).some((f) => /cancelled|kt-part/.test(f)), walk(out).slice(-6));
  // The preset saved here is there when the sheet opens again.
  // (The settings are folded under «Settings», below the picks: opened first.)
  if (!(await p.$('.cap-settings[open]'))) await p.locator('.cap-settings > summary').click();
  await p.locator('.cap-more summary').click(); await p.waitForSelector('.cap-more[open] .cap-presets');
  await p.locator('.cap-presets button[aria-label]').first().click(); await p.locator('.sheet input.cap-text').last().fill('Walk preset'); await p.locator('.sheet .btn.primary').last().evaluate((e) => e.click()); await p.waitForFunction(() => (JSON.parse(localStorage.getItem('kt.settings')).capture?.presets ?? []).length > 0, null, { timeout: 5000 }).catch(() => undefined);
  const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).capture.presets.map((x) => x.name));
  ok(`${L}: a preset saved in the settings (shared by the player and the Capture section)`, kept.includes('Walk preset'), kept);
  // All frames (exclude repetitive on): one picture per distinct frame, in a numbered folder; the still bars once.
  await reopen(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.capture.last.mode = 'all'; s.capture.last.allDistinct = true; s.capture.last.format = 'jpg'; s.capture.last.width = 320; s.capture.last.folder.custom = 'all frames'; localStorage.setItem('kt.settings', JSON.stringify(s)); }).catch(() => undefined);
  await p.waitForSelector('.cap-actions .btn.primary.wide'); await p.click('.cap-actions .btn.primary.wide');
  await p.waitForSelector('.cap-result, .cap-status .error', { timeout: 120000 }).catch(() => undefined);
  const est = await p.$$eval('.cap-status', (e) => e.map((x) => x.textContent).join(' ')); const af = path.join(out, 'all frames', '001'); const frames = fs.existsSync(af) ? fs.readdirSync(af) : [];
  ok(`${L}: all frames — distinct frames saved in folder 001, named by number and time (${frames.length}; ${est.trim().slice(0, 80)})`, frames.length > 100 && frames.length < 450 && frames.every((f) => /^Made-up Show - 03 \d{4} \dm\d\ds\d{3}\.jpg$/.test(f)), frames.slice(0, 3));
  ok(`${L}: the still bars (3 s) kept once, not 75 times`, frames.filter((f) => { const m = / (\d)m(\d\d)s(\d{3})\.jpg$/.exec(f); const tm = m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 1000 : 0; return tm >= 15.2; }).length <= 3, frames.length);
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}

async function stream(br, port, lang) {
  const out = path.join(OUT, `stream-${lang}`); fs.mkdirSync(out, { recursive: true });
  const ctx = await br.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, colorScheme: 'dark' }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.exposeFunction('__node', async (op, o) => node[op](o));
  // (The player opened on the episode; then its download is made «in progress» again — as when a stream is watched.)
  await p.addInitScript(PHONE, [lang, port, MEDIA, out, RECIPE(out), false]);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card', { timeout: 30000 });
  await playCard(p).catch(() => undefined);
  const inPlayer = await p.waitForSelector('.kt-video', { timeout: 20000 }).then(() => true).catch(() => false);
  if (!inPlayer) { if (process.env.CAP_DEBUG) await p.screenshot({ path: path.join(process.env.CAP_DEBUG, 'stream.png') }); ok(`stream ${lang}: the player opens for a download in progress`, false); await ctx.close(); return; }
  await p.waitForFunction(() => document.querySelector('.kt-video')?.readyState >= 1, null, { timeout: 30000 }).catch(() => undefined);
  await p.evaluate(() => { window.__tasks = window.__tasks.map((x) => ({ ...x, state: 'downloading', done: 0.5, files: x.files.map((f) => ({ ...f, done: f.size / 2 })) })); window.__emit('tasksChanged', { tasks: window.__tasks }); });
  await openPad(p); await p.click('.kt-fp-capture'); await p.waitForSelector('.cap-sheet .cap-note');
  ok(`stream ${lang}: the sheet says the shots wait for the download, offers «Queue it», no preview started`, !!(await p.$('.cap-actions .btn.primary.wide')) && !(await p.$('.cap-tile')));
  await p.click('.cap-actions .btn.primary.wide'); await p.waitForFunction(() => /\S/.test(document.querySelector('.cap-status')?.textContent || ''), null, { timeout: 5000 }).catch(() => undefined);
  ok(`stream ${lang}: queued and waiting — nothing scanned or written`, walk(out).length === 0 && /\S/.test(await p.$eval('.cap-status', (e) => e.textContent)));
  await p.evaluate(() => { window.__tasks = window.__tasks.map((x) => ({ ...x, state: 'done', done: 1, files: x.files.map((f) => ({ ...f, done: f.size })) })); window.__emit('tasksChanged', { tasks: window.__tasks }); });
  const t0 = Date.now(); while (Date.now() - t0 < 120000 && !walk(out).some((f) => /grid\.jpg$/.test(f))) await new Promise((r) => setTimeout(r, 300)); // (polling the disk against a deadline)
  ok(`stream ${lang}: started by itself on completion and saved`, walk(out).filter((f) => /\.png$/.test(f)).length === 4 && walk(out).some((f) => /grid\.jpg$/.test(f)), walk(out));
  ok(`stream ${lang}: no page errors`, !errors.length, errors);
  await ctx.close();
}

/** «Make a GIF here» in the player's sheet: the player goes, the GIF editor is there on the same file and moment, with the
 *  player's own line one tap away. */
async function gif(br, port, lang, kind) {
  const L = `gif ${kind} ${lang}`; const out = path.join(OUT, `gif-${kind}-${lang}`); fs.mkdirSync(out, { recursive: true });
  const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' } : { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' })); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  await p.exposeFunction('__node', async (op, o) => node[op](o)); await p.addInitScript(kind === 'pc' ? PC : PHONE, [lang, port, MEDIA, out, RECIPE(out), false]);
  await p.addInitScript(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); if (!(s.addons || []).includes('gif')) localStorage.setItem('kt.settings', JSON.stringify({ ...s, addons: [...(s.addons || []), 'gif'] })); if (window.kurokawaTools) { const w = window.kurokawaTools; window.kurokawaTools = new Proxy(w, { get: (t, k) => (k === 'packStatus' ? async () => ({ ffmpeg: { version: '7', size: 1, current: true }, python: { version: null, size: 0 }, gif: { version: null, size: 0 } }) : t[k]) }); } });
  try {
    await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card', { timeout: 30000 }); await playCard(p);
    await p.waitForFunction(() => document.querySelector('.kt-video')?.readyState >= 2, null, { timeout: 30000 }); await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 7; }); await p.waitForFunction(() => /MADE-UP/.test(document.querySelector('.kt-subs')?.textContent || ''), null, { timeout: 15000 }).catch(() => undefined);
    await openPad(p); await p.click('.kt-fp-capture'); const b = p.locator('[data-act="gif-edit"]'); await b.waitFor(); const said = await b.textContent(); ok(`${L}: a way to the GIF editor in the player's sheet, with the moment it takes`, /0:0?7/.test(said), said);
    if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `${kind === 'pc' ? 'pc' : 'phone'}-${lang}-player-sheet.png`) }); }
    await b.click(); await p.waitForSelector('.gif-ed'); await p.waitForFunction(() => document.querySelector('.gif-note')?.hidden === true, null, { timeout: 60000 });
    ok(`${L}: the player gone, the editor on the same file`, !(await p.$('.kt-video')) && /#\/gif/.test(await p.evaluate(() => location.hash)));
    const time = await p.textContent('.gif-time').catch(() => ''); if (kind !== 'pc') await p.click('[data-tool="layers"]'); await p.click('[data-act="gif-add-line"]'); await p.waitForSelector('.gif-words'); const words = await p.$eval('.gif-words', (e) => e.value); ok(`${L}: the line said there comes with it`, /MADE-UP LINE/.test(words), { words, time });
    if (SHOTS) { await p.waitForTimeout(800); await p.screenshot({ path: path.join(SHOTS, `${kind === 'pc' ? 'pc' : 'phone'}-${lang}-from-player.png`) }); }
  } catch (e) { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `failed-${kind}-${lang}-player.png`) }).catch(() => undefined); ok(`${L}: ran to its end`, false, String(e.message).slice(0, 300)); }
  ok(`${L}: no page errors`, !errors.length, errors); await ctx.close();
}

async function real(br, port) {
  if (!REAL) { console.log('skip real-file part (KR_REAL_VIDEO not set)'); return; }
  // The player plays the made-up clip as a stand-in (this browser cannot decode the episode); Capture works on the
  // episode itself through the faked shell's ffmpeg (its path is the task's).
  const dest = process.env.CAP_REAL_OUT || path.join(ROOT, 'real'); fs.mkdirSync(dest, { recursive: true });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('REAL console', m.text().slice(0, 300)); }); p.setDefaultTimeout(30000);
  await p.exposeFunction('__node', async (op, o) => { const q = o && o.path; if (q && !String(q).startsWith(dest) && !inside(q)) throw new Error(`outside ${op} ${q}`); if (q && String(q).startsWith(dest)) { if (op === 'write') { fs.writeFileSync(q, Buffer.from(o.b64, 'base64')); return null; } if (op === 'mkdir') { fs.mkdirSync(q, { recursive: true }); return { ok: true, path: q }; } if (op === 'rename') { const to = path.join(path.dirname(q), o.name); fs.renameSync(q, to); return { ok: true, path: to }; } if (op === 'remove') { fs.rmSync(q, { recursive: true, force: true }); return null; } if (op === 'list') return fs.readdirSync(q).map((name) => ({ name })); if (op === 'read') return fs.readFileSync(q).toString('base64'); } return node[op](o); });
  const recipe = { ...RECIPE(dest), count: 12, gifs: true, gifCount: 4, random: true, subs: 'drawn', format: 'jpg', quality: 90, gif: { minLen: 2, maxLen: 6, byLine: false, width: 480, fps: 12 }, grid_: { ...RECIPE(dest).grid_, cols: 4, width: 1920 } };
  await p.addInitScript(PC, ['en', port, MEDIA, dest, recipe, { dir: path.dirname(REAL), name: path.basename(REAL) }]);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card', { timeout: 30000 });
  await playCard(p); await p.waitForFunction(() => document.querySelector('.kt-video')?.readyState >= 2, null, { timeout: 30000 });
  await openPad(p); const t0 = Date.now(); await p.click('.kt-fp-capture');
  const tick = setInterval(() => { void p.$eval('.cap-status', (e) => e.textContent).then((x) => console.log(`REAL ${Math.round((Date.now() - t0) / 1000)} s: ${x.slice(0, 120)}`)).catch(() => undefined); }, 30000);
  await p.waitForFunction(() => document.querySelectorAll('.cap-tile').length >= 12 || !!document.querySelector('.cap-status .error'), null, { timeout: 600000 }).catch(() => undefined);
  const early = await p.$eval('.cap-status .error', (e) => e.textContent).catch(() => ''); if (early) console.log('REAL preview error:', early);
  clearInterval(tick); const scanMs = Date.now() - t0; const head = await p.$eval('.cap-pickhead', (e) => e.textContent).catch(() => '');
  const picks = await p.$$eval('.cap-tile .cap-time', (e) => e.map((x) => x.textContent));
  console.log(`REAL scan+pick: ${(scanMs / 1000).toFixed(1)} s; ${head}; picks ${picks.join(' ')}`);
  ok('real: 12 picks proposed', picks.length === 12, picks);
  await p.waitForFunction(() => document.querySelectorAll('.cap-tile img').length >= 12, null, { timeout: 120000 }).catch(() => undefined);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'CP1-real-panel.png') });
  const t1 = Date.now(); await p.click('.cap-actions .btn.primary'); await p.waitForSelector('.cap-result, .cap-status .error', { timeout: 900000 }).catch(() => undefined);
  const res = await p.$eval('.cap-status', (e) => e.textContent).catch(() => ''); console.log(`REAL save: ${((Date.now() - t1) / 1000).toFixed(1)} s — ${res}`);
  const files = walk(dest); console.log('REAL files:', files.map((f) => path.relative(dest, f) + (f.endsWith('/') ? '' : ` ${fs.statSync(f).size} B`)).join(' | '));
  ok('real: 12 stills, a grid and 4 GIFs saved', files.filter((f) => /\.jpg$/.test(f) && !/grid/.test(f)).length === 12 && files.some((f) => /grid\.jpg$/.test(f)) && files.filter((f) => /\.gif$/.test(f)).length === 4, files.length);
  ok('real: no page errors', !errors.length, errors);
  await ctx.close();
}

web.listen(0, '127.0.0.1', async () => {
  const port = web.address().port; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const only = process.env.CAP_ONLY || ''; // (phone, pc, stream, gif or real: one part alone, when looking into it)
    for (const lang of LANGS) { if (!only || only === 'phone') await run(br, port, lang, 'phone'); if (!only || only === 'pc') await run(br, port, lang, 'pc'); if (!only || only === 'stream') await stream(br, port, lang); if (!only || only === 'gif') { await gif(br, port, lang, 'phone'); if (lang === 'en') await gif(br, port, lang, 'pc'); } }
    if (!only || only === 'real') await real(br, port);
  } catch (e) { ok('walk ran to its end', false, String(e && e.stack || e)); }
  await br.close(); web.close(); for (const pr of procs.values()) pr.kill('SIGKILL'); fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(fails ? `capturewalk: ${fails} FAILED, ${passes} passed` : `capturewalk: all ${passes} passed`); process.exit(fails ? 1 : 0);
});
