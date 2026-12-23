// node tests/capturesection.cjs [en|ar]: the Capture section end to end, on made-up clips (scenes of ffmpeg's own test
// sources, hard cuts every 3 s), at a computer's width (the shell's bridge faked) and a phone's (the plugin faked);
// both fakes run this machine's real ffmpeg on files in a temporary folder (nothing outside it is read or written).
// Checked: episodes added (several at once) are run by themselves with «Run by itself» on, wait for «Smart pick» with
// it off, one at a time (the next waits in line); results under the episode or in the side panel (a sheet on a
// phone), their thumbnails seen without scrolling; a still swapped for another of its scene, nudged a frame, pinned,
// removed; «Pick again» keeps the pinned one; the scene map with a pick added on it; the options that appear only
// when relevant (all frames, the grid, GIFs, subtitles drawn in); the grid tool's output at the size it says; the
// gallery's filters and a file deleted outside the app dropped; the list kept across a restart; «Clear history»
// keeping the files; a download in progress waiting and starting by itself when it completes (the download engine's
// signal faked); nothing past the screen's edges, targets of 40 px, no yellow. KR_REAL_VIDEO=<episode> adds a timed
// run of the section's «Smart pick» on it (skipped when unset); CAP_SHOTS=<dir> keeps screenshots, CAP_VIDEO=<dir> a
// recording of the computer's walk.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync, spawn } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const LANGS = /^(en|ar)$/.test(process.argv[2] || '') ? [process.argv[2]] : ['en', 'ar'];
// (Tools 0.25.1: `--shots <dir>` keeps the CAP3-*.png screenshots, dark theme, after the animations.)
const CAP3_SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i > 0 ? process.argv[i + 1] || '' : ''; })();
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kt-capsec-'))); const MEDIA = path.join(ROOT, 'media'), TMP = path.join(ROOT, 'tmp'), OUT = path.join(ROOT, 'out');
for (const d of [MEDIA, TMP, OUT]) fs.mkdirSync(d, { recursive: true });
const SHOTS = process.env.CAP_SHOTS || ''; const CAP1_SHOTS = process.env.CAP1_SHOTS || ''; const VIDEO = process.env.CAP_VIDEO || ''; const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, (REAL ? 1500 : 900) * 1000).unref();
// (Tools 0.24.4: every random source seeded — the same clips each run, so the picks and the checks on them repeat.)
// Three made-up clips: eight scenes each (moving test patterns, no text drawn by ffmpeg), a hard cut every 3 s.
const clip = (name, order) => {
  const srcs = ['testsrc2=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=30:seed=11', 'life=size=640x360:rate=25:mold=10:ratio=0.5:seed=3', 'testsrc=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=110:seed=13', 'mptestsrc=rate=25', 'cellauto=size=640x360:rate=25:rule=90:seed=17', 'life=size=640x360:rate=25:mold=4:ratio=0.3:seed=7'];
  const ss = order.map((i) => srcs[i]); const args = ['-loglevel', 'error', '-y']; ss.forEach((s) => args.push('-f', 'lavfi', '-t', '3', '-i', s));
  args.push('-filter_complex', ss.map((_, i) => `[${i}:v]scale=640:360,format=yuv420p,setsar=1,fps=25[v${i}]`).join(';') + ';' + ss.map((_, i) => `[v${i}]`).join('') + `concat=n=${ss.length}:v=1:a=0[o]`, '-map', '[o]', '-c:v', 'libvpx', '-b:v', '800k', '-g', '25', path.join(MEDIA, name));
  execFileSync('ffmpeg', args);
};
try { clip('Made-up Show - 01.webm', [0, 1, 2, 3, 4, 5, 6, 7]); clip('Made-up Show - 02.webm', [3, 4, 0, 5, 1, 2, 7, 6]); clip('Made-up Show - 03.webm', [5, 2, 4, 1, 3, 0, 6, 7]); }
catch { if (process.env.KT_REQUIRE_FFMPEG) { console.log('FAIL ffmpeg is required here (KT_REQUIRE_FFMPEG)'); process.exit(1); } console.log('ffmpeg not available - capturesection skipped'); process.exit(0); }
// (Tools 0.24.3: a clip dark for its first half — the frame a tenth of the way in is black.)
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-t', '10', '-i', 'color=c=black:size=640x360:rate=25', '-f', 'lavfi', '-t', '10', '-i', 'testsrc2=size=640x360:rate=25', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[o]', '-map', '[o]', '-c:v', 'libvpx', '-b:v', '600k', '-g', '25', path.join(MEDIA, 'Dark Start - 01.webm')]); } catch { /* checked below */ }
const C4 = path.join(MEDIA, 'Dark Start - 01.webm');
// (Tools 0.24.4: «Pick again» — sixteen scenes that look plainly different, 3 s each.)
const FRESH_SRCS = ['testsrc2=size=640x360:rate=25', 'smptebars=size=640x360:rate=25', 'mandelbrot=size=640x360:rate=25', 'rgbtestsrc=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=30:seed=11', 'colorchart=rate=25', 'life=size=640x360:rate=25:mold=10:ratio=0.5:seed=3', 'mandelbrot=size=640x360:rate=25:start_x=-0.743643887037158704752191506114774:start_y=-0.131825904205311970493132056385139:start_scale=0.05', 'yuvtestsrc=size=640x360:rate=25', 'zoneplate=size=640x360:rate=25:kt2=10:kx2=200:ky2=200', 'testsrc=size=640x360:rate=25', 'smptehdbars=size=640x360:rate=25', 'mptestsrc=rate=25', 'colorspectrum=size=640x360:rate=25', 'pal75bars=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=110:seed=13'];
const C5 = path.join(MEDIA, 'Fresh Picks - 01.webm');
// (Each source twice — the second time turned to other colours and mirrored —: 32 scenes, 96 s.)
const FRESH_ALL = [...FRESH_SRCS, ...FRESH_SRCS.slice(8), ...FRESH_SRCS.slice(0, 8)];
try { const a = ['-loglevel', 'error', '-y']; FRESH_ALL.forEach((x) => a.push('-f', 'lavfi', '-t', '3', '-i', x)); a.push('-filter_complex', FRESH_ALL.map((_, i) => `[${i}:v]scale=640:360,format=yuv420p,setsar=1,fps=25${i >= 16 ? ',hue=h=150:s=1.4,hflip' : ''}[v${i}]`).join(';') + ';' + FRESH_ALL.map((_, i) => `[v${i}]`).join('') + `concat=n=${FRESH_ALL.length}:v=1:a=0[o]`, '-map', '[o]', '-c:v', 'libvpx', '-b:v', '900k', '-g', '25', C5); execFileSync('ffmpeg', a); } catch { /* checked below */ }
const C1 = path.join(MEDIA, 'Made-up Show - 01.webm'), C2 = path.join(MEDIA, 'Made-up Show - 02.webm'), C3 = path.join(MEDIA, 'Made-up Show - 03.webm');

/* ---- the node side of both fakes: only inside ROOT (and the real episode, read-only, when asked) ---- */
const REAL_OUT = REAL ? path.resolve(process.env.CAP_REAL_OUT || path.join(ROOT, 'real')) : '';
const inside = (p) => typeof p === 'string' && (p === REAL || path.resolve(p).startsWith(ROOT + path.sep) || path.resolve(p) === ROOT || (!!REAL_OUT && (path.resolve(p) === REAL_OUT || path.resolve(p).startsWith(REAL_OUT + path.sep))));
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
  stat({ path: p }) { if (!inside(p)) return { exists: false }; if (!fs.existsSync(p)) return { exists: false }; const s = fs.statSync(p); return { exists: true, size: s.size, mtime: s.mtimeMs, dir: s.isDirectory() }; },
  copy({ paths, dest }) { guard(dest); for (const p of paths) { guard(p); fs.copyFileSync(p, path.join(dest, path.basename(p))); } return { id: 'c' }; },
  // (A document provider's or the media store's copy: a name taken gets « (1)», « (2)»…, as Android's do.)
  copyUnique({ paths, dest }) { guard(dest); fs.mkdirSync(dest, { recursive: true }); return paths.map((p) => { guard(p); const b = path.basename(p); const ext = path.extname(b); const stem = b.slice(0, b.length - ext.length); let n = b; for (let k = 1; fs.existsSync(path.join(dest, n)); k++) n = `${stem} (${k})${ext}`; fs.copyFileSync(p, path.join(dest, n)); return n; }); },
};
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webm': 'video/webm', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif' };
const web = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
  const f = p === '/file' ? u.searchParams.get('p') : p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!f || (p === '/file' && !inside(f)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res);
});

/* ---- the two made-up hosts (run in the page) ---- */
const PHONE = ([lang, port, out, section]) => {
  const call = (op, o) => window.__node(op, o); window.__ktTestSeed = 20261202; // (Tools 0.24.4: the picker's draws fixed — every run the same)
  window.__tasks = window.__tasks || []; window.__ls = {}; window.__emit = (ev, data) => { for (const f of window.__ls[ev] || []) f(data); };
  const api = {
    addListener: async (ev, fn) => { (window.__ls[ev] ||= []).push(fn); return { remove() { window.__ls[ev] = (window.__ls[ev] || []).filter((x) => x !== fn); } }; },
    list: async () => ({ tasks: window.__tasks }), defaultDir: async () => ({ dir: out }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/file?p=${encodeURIComponent(o.path)}` }),
    packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '7', size: 1 }, mpv: { version: null, size: 0 } }),
    ffmpeg: (o) => call('ffmpeg', o), ffmpegCancel: (o) => call('ffmpegCancel', o), ffprobe: async (o) => ({ json: await call('ffprobe', o) }),
    writeTemp: async (o) => ({ path: await call('writeTemp', o) }), writeTempBytes: async (o) => ({ path: await call('writeTempBytes', o) }),
    uriRead: async (o) => { const b64 = await call('read', o); return { b64, size: atob(b64).length, whole: true }; }, uriWrite: (o) => call('write', o), deletePath: (o) => call('remove', o),
    filesMkdir: (o) => call('mkdir', o), filesRename: (o) => call('rename', o), filesList: async (o) => ({ items: await call('list', o) }), filesStat: (o) => call('stat', o),
    // (Tools 0.24.4: a folder the provider refuses to write in, when the walk asks for one.)
    pickDir: async () => (window.__refuse ? { dir: 'content://com.android.externalstorage.documents/tree/primary%3A', uri: 'content://com.android.externalstorage.documents/tree/primary%3A', treeWritable: false, name: 'Internal storage' } : { dir: out, uri: 'content://com.android.externalstorage.documents/tree/primary%3APictures%2FKurokawa', treeWritable: true, name: 'Kurokawa' }),
    // (The system picker's folder written through its provider — made up: the first file refused, the rest copied, a
    // name taken given « (1)».)
    treeSave: async (o) => { const base = (x) => x.split('/').pop(); const okp = o.paths.slice(1); const names = await call('copyUnique', { paths: okp, dest: `${out}/tree` }); window.__treeUsed = (window.__treeUsed || 0) + 1; return { saved: names, failed: [{ name: base(o.paths[0]), why: 'noAccess', step: 'create document', tech: 'java.lang.SecurityException: Permission Denial: writing com.android.externalstorage.ExternalStorageProvider' }], name: 'Kurokawa' }; },
    // (The gallery: Pictures/Kurokawa through the media store — made up: every file copied, a name taken given « (1)».)
    mediaSave: async (o) => { if (window.__slowSave) { const names = []; for (let i = 0; i < o.paths.length; i++) { await new Promise((r) => setTimeout(r, window.__slowSave)); names.push(...(await call('copyUnique', { paths: [o.paths[i]], dest: `${out}/Pictures/Kurokawa` }))); window.__emit('files', { id: o.id, status: 'progress', files: i + 1, ofFiles: o.paths.length }); } return { saved: names, failed: [], name: 'Pictures/Kurokawa' }; } const names = await call('copyUnique', { paths: o.paths, dest: `${out}/Pictures/Kurokawa` }); for (let i = 0; i < names.length; i++) window.__emit('files', { id: o.id, status: 'progress', files: i + 1, ofFiles: names.length }); return { saved: names, failed: [], name: 'Pictures/Kurokawa' }; },
    mediaScan: async (o) => { (window.__scanned = window.__scanned || []).push(o.path); },
    treeOk: async () => ({ ok: !!window.__treeUsed, name: 'Kurokawa' }), clipsDir: async () => ({ dir: `${out}/Movies/KUROKAWACLIPS` }), openWith: async (o) => { window.__opened = o; },
    pickFile: async () => ({ paths: window.__pick || [] }), shareFiles: async (o) => { window.__shared = o; },
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
  try { localStorage.setItem('kr.lang', lang); if (!sessionStorage.getItem('cap-init')) { sessionStorage.setItem('cap-init', '1'); localStorage.removeItem('kt.capture.lib'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], navOrder: ['downloads'], playerWith: 'app', capture: { presets: [], section } })); } } catch { /* blank */ }
};
const PC = ([lang, port, out, section]) => {
  const call = (op, o) => window.__node(op, o); window.__ktTestSeed = 20261202; // (Tools 0.24.4: the picker's draws fixed — every run the same)
  const ab = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
  const api = {
    platform: 'desktop', available: true, os: 'linux', list: async () => window.__tasks || [], onTasks: (fn) => { (window.__taskFns ||= []).push(fn); setTimeout(() => fn(window.__tasks || []), 50); return () => {}; }, freeSpace: async () => 5e11,
    fileUrl: async (p) => `http://127.0.0.1:${port}/file?p=${encodeURIComponent(p)}`,
    ffmpeg: (o) => call('ffmpeg', o), ffmpegCancel: (id) => call('ffmpegCancel', { id }), ffprobe: async (p) => JSON.parse(await call('ffprobe', { path: p })), ffmpegAvailable: async () => ({ ok: true, path: 'ffmpeg' }), onFfmpegProgress: () => () => {},
    writeTemp: (name, text) => call('writeTemp', { name, text }), writeTempBytes: (o) => call('writeTempBytes', o), writeBytes: (o) => call('write', o), readFile: async (p) => ab(await call('read', { path: p })), removeFile: (p) => call('remove', { path: p }), deletePath: (p) => call('remove', { path: p }),
    filesMkdir: (o) => call('mkdir', o), filesRename: (o) => call('rename', o), filesStat: (o) => call('stat', o), listDir: async (p) => ({ entries: await call('list', { path: p }) }), openPath: async (p) => { window.__opened = p; }, defaultDir: async () => out, pickDir: async () => window.__saveDir || out,
    pickFile: async () => window.__pick || [], filesJob: (o) => call('copy', o),
  };
  window.kurokawaTools = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
  try { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); if (!sessionStorage.getItem('cap-init')) { sessionStorage.setItem('cap-init', '1'); localStorage.removeItem('kt.capture.lib'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], playerWith: 'app', capture: { presets: [], section } })); } } catch { /* blank */ }
  document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('pc'));
};
const RECIPE = (dest) => ({ mode: 'pick', allDistinct: true, stills: true, grid: true, gifs: false, count: 4, gifCount: 2, skipRanges: true, dropDupes: true, rejectBad: true, random: false, subs: 'off', format: 'png', quality: 92, width: 0, naming: { preset: 'file', includeTime: true, custom: '' }, folder: { make: true, mode: 'episode', custom: '' }, dest, grid_: { cols: 2, rows: 0, maxRows: 8, gap: 12, margin: 24, radius: 8, background: 'ink', labels: true, labelPos: 'bl', labelSize: 7, header: true, palette: false, width: 1280, format: 'jpg', quality: 90 }, gif: { minLen: 1, maxLen: 2, byLine: false, width: 320, fps: 10 } });

const png = (f) => { try { const b = fs.readFileSync(f); return b.readUInt32BE(0) === 0x89504e47 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null; } catch { return null; } };
const dims = (f) => { const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(','); return { w: Number(o[0]), h: Number(o[1]) }; };
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d).flatMap((n) => { const p = path.join(d, n); return fs.statSync(p).isDirectory() ? [p + '/', ...walk(p)] : [p]; }) : []);
const lib = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('kt.capture.lib') || '{"episodes":[]}'));
const until = async (p, fn, arg, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false);
const stateOf = (p, name) => p.evaluate((n) => [...document.querySelectorAll('.cap-ep')].find((e) => e.querySelector('.cap-ep-name')?.textContent === n)?.dataset.state ?? null, name);
const cardSel = (name) => `.cap-ep:has(.cap-ep-name[title="${name}"])`;

async function fit(p, label) {
  const r = await p.evaluate(() => {
    const vw = innerWidth; const box = document.querySelector('.cap-view'); if (!box) return { none: true };
    // (What is seen of a control: its box cut to every scrolling box around it — a part scrolled out of a sheet's body
    // is not under the sheet's buttons.)
    const seen = (e) => { const r = e.getBoundingClientRect(); let t = r.top, b = r.bottom, l = r.left, rr = r.right; for (let a = e.parentElement; a; a = a.parentElement) { if (/(auto|scroll|hidden)/.test(getComputedStyle(a).overflowY) && a !== document.documentElement && a !== document.body) { const q = a.getBoundingClientRect(); t = Math.max(t, q.top); b = Math.min(b, q.bottom); } } return { top: t, bottom: b, left: l, right: rr, width: rr - l, height: b - t }; };
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width && r.height && seen(e).height > 1 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden], details:not([open]) > :not(summary)'); };
    // (A sheet open: only what is on it — what lies under its scrim is not reachable.)
    const sheets = document.querySelectorAll('.sheet'); const scope = sheets.length ? sheets[sheets.length - 1] : box;
    const els = [...scope.querySelectorAll('button, input:not([type=checkbox]), .pick-btn, summary')].filter(vis);
    const out = els.filter((e) => { const r = e.getBoundingClientRect(); return (r.left < -1 || r.right > vw + 1) && !e.closest('.cap-map-scroll, .cap-gt-strip'); }).map((e) => (e.textContent || e.getAttribute('aria-label') || '').slice(0, 30));
    const small = els.filter((e) => { const r = e.getBoundingClientRect(); return (r.height < 39.5 || r.width < 39.5) && !e.closest('.bottom-nav, .nav-rail'); }).map((e) => `${(e.textContent || e.getAttribute('aria-label') || e.className).slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
    const rows = els.filter((e) => !e.closest('.cap-res-tiles, .cap-gal-tiles')); const over = [];
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { if (rows[i].contains(rows[j]) || rows[j].contains(rows[i])) continue; if (!!rows[i].closest('.topbar') !== !!rows[j].closest('.topbar')) continue; /* (content scrolled under the sticky bar) */ const a = seen(rows[i]), b = seen(rows[j]); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) over.push(`${(rows[i].textContent || rows[i].getAttribute('aria-label')).slice(0, 20)} / ${(rows[j].textContent || rows[j].getAttribute('aria-label')).slice(0, 20)}`); }
    const pairs = [...document.querySelectorAll('.cap-ep-acts, .cap-res-acts, .cap-res-savebar, .cap-adds')].map((g) => [...g.children].filter((x) => x.classList.contains('btn') && vis(x)).map((x) => Math.round(x.getBoundingClientRect().width))).filter((w) => w.length > 1 && Math.max(...w) - Math.min(...w) > 2);
    const yellow = [...document.querySelectorAll('.cap-view *, .sheet *')].some((e) => { const c = getComputedStyle(e).backgroundColor; const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); return r > 180 && g > 120 && b < 90 && r - b > 120; });
    return { out, small, over: over.slice(0, 5), pairs, yellow, hscroll: document.documentElement.scrollWidth > vw + 1 };
  });
  if (r.none) { ok(`${label}: the section is shown`, false); return; }
  ok(`${label}: nothing past the screen's edges`, !r.out.length && !r.hscroll, r.out);
  ok(`${label}: targets at least 40 px`, !r.small.length, r.small);
  ok(`${label}: no overlapping controls`, !r.over.length, r.over);
  ok(`${label}: buttons side by side of equal width`, !r.pairs.length, r.pairs);
  ok(`${label}: no yellow, amber or orange`, !r.yellow);
}
const shot1 = async (p, name) => { if (CAP1_SHOTS) await p.screenshot({ path: path.join(CAP1_SHOTS, `CAP1-${name}.png`) }); };
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `CP2-${name}.png`) }); };
const settled = (p) => until(p, () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming?.().iterations === Infinity), null, 4000).catch(() => undefined);
const shot2 = async (p, name) => { await settled(p); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `GIF2-${name}.png`) }); };
const settings = async (p) => { await p.click('.cap-view .topbar-actions button[aria-label]:last-child'); await p.waitForSelector('.cap-settings-sheet'); };
const closeSheet = async (p) => { await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.cap-settings-sheet'), null, 5000); };
const menu = async (p, tile, which) => { await p.locator(`${tile} .cap-rtile-more`).first().click(); await p.waitForSelector('.menu-row'); await p.locator('.menu-row').nth(which).click(); };

async function run(br, port, lang, kind) {
  const W = kind === 'pc' ? 1280 : Number(process.env.CAP_PHONE_W) || 360, H = 800; const L = `${kind} ${lang}`; const pc = kind === 'pc';
  const out = path.join(OUT, `${kind}-${lang}`); fs.mkdirSync(out, { recursive: true });
  const rec = VIDEO && pc && lang === 'en' ? { recordVideo: { dir: VIDEO, size: { width: W, height: H } } } : {};
  const ctx = await br.newContext(pc ? { viewport: { width: W, height: H }, colorScheme: 'dark', ...rec } : { viewport: { width: W, height: H }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  if (process.env.CAP_DEBUG) p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.text().slice(0, 300)); });
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  await p.addInitScript(pc ? PC : PHONE, [lang, port, out, { auto: true, side: false, keep: true, autoSave: true, recipe: RECIPE(out) }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  ok(`${L}: Capture in the navigation`, !!(await p.$(pc ? '.nav-rail [data-dest="capture"]' : '.bottom-nav [data-dest="capture"]')));
  ok(`${L}: Library — Episodes | Gallery, then the Editor`, (await p.$$eval('.cap-tabs [data-tab]', (e) => e.map((x) => x.dataset.tab).join())) === 'episodes,gallery,editor');
  ok(`${L}: ${pc ? 'the drop hint shown on a computer' : 'no drop hint or typed path on a phone'}`, pc ? !!(await p.$('.cap-drop-hint')) : !(await p.$('.cap-drop-hint')));
  await shot(p, `section-empty-${kind}-${lang}`); await fit(p, `${L} empty`);

  // Two at once, «Run by itself» on: both run, one at a time (the second waits in line).
  await p.evaluate((ps) => { window.__pick = ps; }, [C1, C2]); slow = 300;
  // (Tools 0.24.3: the run's bar sampled as it goes — it must never go back.)
  await p.evaluate(() => { window.__bars = []; window.__barT = setInterval(() => { const b = document.querySelector('.cap-queue .cap-bar'); const n = document.querySelector('.cap-queue .cap-q-name')?.textContent; if (b && n) window.__bars.push([n, Number(b.getAttribute('aria-valuenow'))]); }, 40); });
  await p.click('.cap-adds .btn.primary');
  await p.waitForSelector('.cap-ep', { timeout: 10000 });
  const both = await until(p, () => { const s = [...document.querySelectorAll('.cap-ep')].map((e) => e.dataset.state); return s.length === 2 && s.some((x) => x === 'scanning' || x === 'saving') && s.includes('queued'); }, null, 30000);
  ok(`${L}: two added at once run one at a time (one scanning, one waiting in line)`, both, await p.$$eval('.cap-ep', (e) => e.map((x) => x.dataset.state)));
  ok(`${L}: the queue line shows the running one and the waiting count`, both && /\S/.test(await p.$eval('.cap-queue', (e) => e.textContent).catch(() => '')));
  if (pc && lang === 'en') await shot(p, 'scanning-pc-en');
  const bars = await p.evaluate(() => ({ card: document.querySelectorAll('.cap-ep .cap-bar').length, queue: document.querySelectorAll('.cap-queue .cap-bar').length, cardText: [...document.querySelectorAll('.cap-ep-state')].map((e) => e.textContent) }));
  ok(`${L}: a run's progress drawn once (the run's line), the card says only what it does`, bars.card === 0 && bars.queue === 1 && !bars.cardText.some((x) => /\d%/.test(x)), bars);
  await shot1(p, `working-${kind}-${lang}`);
  slow = 0;
  const saved2 = await until(p, () => [...document.querySelectorAll('.cap-ep')].every((e) => e.dataset.state === 'saved') && document.querySelectorAll('.cap-ep').length === 2, null, 120000);
  ok(`${L}: both saved by themselves`, saved2, await p.$$eval('.cap-ep', (e) => e.map((x) => x.dataset.state)));
  const seq = await p.evaluate(() => { clearInterval(window.__barT); return window.__bars; }); const back = []; const lastOf = {};
  for (const [n, v] of seq) { if (lastOf[n] !== undefined && v < lastOf[n]) back.push(`${n.slice(-8)} ${lastOf[n]}→${v}`); lastOf[n] = v; }
  ok(`${L}: the run's bar only goes forward (one bar for the whole run, not one per phase)`, seq.length > 3 && !back.length, { samples: seq.length, back: back.slice(0, 5) });
  const fin = await p.evaluate(() => ({ bars: document.querySelectorAll('.cap-view .cap-bar').length, queue: document.querySelector('.cap-queue')?.hidden !== false, text: [...document.querySelectorAll('.cap-ep-state')].map((e) => e.textContent), open: [...document.querySelectorAll('.cap-ep [data-act="results"]')].every((b) => !b.disabled), mark: [...document.querySelectorAll('.cap-ep[data-state="saved"] .cap-ep-state')].every((e) => !!e.querySelector('svg')) }));
  ok(`${L}: finished — no bar left, «Saved: …» on each card, «Open results» on`, fin.bars === 0 && fin.queue && fin.text.every((x) => /Saved:|تم الحفظ:/.test(x)) && fin.open && fin.mark, fin);
  await shot1(p, `finished-${kind}-${lang}`);
  const f1 = path.join(out, 'Made-up Show - 01'); const files1 = fs.existsSync(f1) ? fs.readdirSync(f1).sort() : [];
  if (!pc) { const sc = await p.evaluate(() => window.__scanned || []); ok(`${L}: a run's pictures told to the phone's media index (seen in the gallery at once)`, files1.filter((f) => /\.(png|jpg)$/.test(f)).every((f) => sc.some((x) => x.endsWith('/' + f))), { sc: sc.length }); }
  ok(`${L}: the first episode's folder: 4 stills and a grid`, files1.filter((f) => /\.png$/.test(f)).length === 4 && files1.filter((f) => /grid\.jpg$/.test(f)).length === 1, files1);
  ok(`${L}: each card says what was saved, its resolution and runtime`, /640×360/.test(await p.$eval('.cap-ep .cap-ep-meta', (e) => e.textContent)) && (await p.$$('.cap-ep-thumb img[src]')).length === 2);
  await shot(p, `section-episodes-${kind}-${lang}`); await fit(p, `${L} episodes`);

  // «Run by itself» off: the third waits for «Smart pick».
  await p.click('.cap-recipe [data-sw="auto"]');
  await p.evaluate((ps) => { window.__pick = ps; }, [C3]); await p.click('.cap-adds .btn.primary');
  await until(p, (n) => !!document.querySelector(`.cap-ep-name[title="${n}"]`), 'Made-up Show - 03.webm', 10000);
  await until(p, (n) => /640×360/.test([...document.querySelectorAll('.cap-ep')].find((e) => e.querySelector('.cap-ep-name')?.title === n)?.querySelector('.cap-ep-meta')?.textContent || ''), 'Made-up Show - 03.webm', 15000); // (read, and left waiting)
  ok(`${L}: «Run by itself» off — the new episode waits for «Smart pick»`, (await stateOf(p, 'Made-up Show - 03.webm')) === 'new', await stateOf(p, 'Made-up Show - 03.webm'));
  await p.click(`${cardSel('Made-up Show - 03.webm')} [data-act="smart"]`);
  ok(`${L}: «Smart pick» runs it`, await until(p, (n) => [...document.querySelectorAll('.cap-ep')].find((e) => e.querySelector('.cap-ep-name')?.title === n)?.dataset.state === 'saved', 'Made-up Show - 03.webm', 90000));
  // (Tools 0.24.3) An episode whose frame a tenth of the way in is black: a frame with something in it shown, never a black box.
  await p.evaluate((ps) => { window.__pick = ps; }, [C4]); await p.click('.cap-adds .btn.primary');
  const c4 = cardSel('Dark Start - 01.webm');
  await until(p, (sel) => !!document.querySelector(`${sel} .cap-ep-thumb img:not([hidden])`), c4, 30000);
  const lum = await p.evaluate(async (sel) => { const im = document.querySelector(`${sel} .cap-ep-thumb img:not([hidden])`); if (!im) return { none: true, ph: !!document.querySelector(`${sel} .cap-ep-ph`) }; await im.decode().catch(() => undefined); const c = document.createElement('canvas'); c.width = 32; c.height = 18; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 32, 18); const d = g.getImageData(0, 0, 32, 18).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3; return { mean: s / (d.length / 4) }; }, c4);
  ok(`${L}: an episode starting dark gets a picture with something in it (not a black box)`, !lum.none && lum.mean > 30, lum);
  await shot1(p, `thumb-${kind}-${lang}`);
  await p.click(`${c4} .cap-ep-acts .icon-btn`); await until(p, (sel) => !document.querySelector(sel), c4, 5000);
  // (Tools 0.24.3) The same episode run again: the moments it already has are not made a second time — nothing listed twice.
  const ep3 = async () => (await lib(p)).episodes.find((e) => e.name === 'Made-up Show - 03.webm').batches.flatMap((b) => b.items);
  const had3 = await ep3();
  await p.click(`${cardSel('Made-up Show - 03.webm')} [data-act="smart"]`); await p.waitForTimeout(600);
  await until(p, (n) => [...document.querySelectorAll('.cap-ep')].find((e) => e.querySelector('.cap-ep-name')?.title === n)?.dataset.state === 'saved' && !document.querySelector('.cap-queue:not([hidden])'), 'Made-up Show - 03.webm', 90000);
  const now3 = await ep3(); const paths3 = now3.map((x) => x.path); const times3 = now3.filter((x) => x.kind === 'still').map((x) => x.t.toFixed(2));
  // (Tools 0.24.4: a run again puts fresh moments in place of the ones the episode has — the count kept, still no twin.)
  const st3 = now3.filter((x) => x.kind === 'still').map((x) => x.t).sort((a, b) => a - b);
  // (Only the run again's own stills are held to the 1.5 s rule — against every other; the first run's own picks may stand
  // either side of a cut.)
  const fresh3 = now3.filter((x) => x.kind === 'still' && !had3.some((y) => y.path === x.path)).map((x) => x.t); const near3 = fresh3.some((x) => st3.some((y) => y !== x && Math.abs(y - x) < 1.5 - 1e-6));
  ok(`${L}: run again — no result listed twice, no same moment made twice, each new one at least 1.5 s from every other, fresh moments in their place (1 to 4: what the clip still has unlike the others)`, new Set(paths3).size === paths3.length && new Set(times3).size === times3.length && !near3 && (() => { const d = now3.filter((x) => x.kind === 'still').length - had3.filter((x) => x.kind === 'still').length; return d >= 1 && d <= 4; })(), { before: had3.length, after: now3.length, times3 });
  await p.click('.cap-recipe [data-sw="auto"]');

  // Results under the episode: the thumbnails first, seen without scrolling.
  const c1 = cardSel('Made-up Show - 01.webm');
  await p.click(`${c1} [data-act="results"]`); await p.waitForSelector(`${c1} .cap-results .cap-rtile img[src]`, { timeout: 15000 });
  const vis = await p.evaluate((sel) => { const t = document.querySelector(`${sel} .cap-results .cap-rtile`); const r = t.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, c1);
  ok(`${L}: results open under the episode; its first thumbnail seen without scrolling`, vis);
  ok(`${L}: stills first, then the grid`, (await p.$$eval(`${c1} .cap-res-group`, (e) => e.map((x) => x.dataset.group).join())) === 'stills,grids');
  await shot(p, `results-inside-${kind}-${lang}`); await fit(p, `${L} results`);
  const items = async () => (await lib(p)).episodes.find((e) => e.name === 'Made-up Show - 01.webm').batches[0].items.filter((x) => x.kind === 'still');
  // Swap, nudge, remove, pin, pick again.
  let before = await items();
  // (A scene too short to hold another good frame says so and keeps its still: the next one is tried.)
  let si = -1; let after = before;
  for (let k = 0; k < 4 && si < 0; k++) {
    await menu(p, `${c1} .cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(${k + 1})`, 0);
    if (await until(p, (o) => { const it = JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === o.n).batches[0].items.filter((x) => x.kind === 'still'); return it[o.k] && it[o.k].path !== o.was; }, { n: 'Made-up Show - 01.webm', was: before[k].path, k }, 10000)) si = k;
  }
  after = await items();
  ok(`${L}: swap — another frame of the same scene, the old file replaced`, si >= 0 && after[si].path !== before[si].path && after[si].scene === before[si].scene && fs.existsSync(after[si].path) && !fs.existsSync(before[si].path), [si, before, after]);
  before = after; await menu(p, `${c1} .cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(3)`, 2);
  await until(p, (o) => { const it = JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === o.n).batches[0].items.filter((x) => x.kind === 'still'); return it[2] && it[2].t !== o.was; }, { n: 'Made-up Show - 01.webm', was: before[2].t }, 30000);
  after = await items(); ok(`${L}: nudge — one frame later (1/25 s)`, Math.abs(after[2].t - before[2].t - 0.04) < 0.011 && fs.existsSync(after[2].path), [before[2].t, after[2].t]);
  before = after; await menu(p, `${c1} .cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(1)`, 3); // pin
  await until(p, (n) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === n).batches[0].items[0].pinned === true, 'Made-up Show - 01.webm', 5000);
  ok(`${L}: pinned (marked on its tile)`, !!(await p.$(`${c1} .cap-rtile.pinned`)));
  await p.click(`${c1} .cap-res-acts [data-act="pick-again"]`);
  await until(p, (o) => { const it = JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === o.n).batches[0].items.filter((x) => x.kind === 'still'); return it.slice(1).some((x, i) => x.path !== o.was[i + 1]); }, { n: 'Made-up Show - 01.webm', was: before.map((x) => x.path) }, 60000);
  await until(p, (s) => !document.querySelector(`${s} .cap-res-acts [data-act="pick-again"][disabled]`), c1, 60000);
  after = await items();
  ok(`${L}: «Pick again» re-rolls the rest, keeps the pinned one`, after[0].path === before[0].path && after.slice(1).some((x, i) => x.path !== before[i + 1].path) && after.every((x) => fs.existsSync(x.path)), [before.map((x) => x.t), after.map((x) => x.t)]);
  before = after; await menu(p, `${c1} .cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(4)`, 7);
  await p.waitForSelector('.sheet .btn.primary.danger'); await p.click('.sheet .btn.primary.danger');
  await until(p, (n) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === n).batches[0].items.filter((x) => x.kind === 'still').length === 3, 'Made-up Show - 01.webm', 10000);
  after = await items(); ok(`${L}: remove — asked first, then the file deleted and off the list`, after.length === 3 && !fs.existsSync(before[3].path), after.length);

  // The scene map: the strip drawn; a scene tapped; «Pick this scene» adds a still.
  await p.click(`${c1} .cap-map > summary`); await p.waitForSelector(`${c1} .cap-map-canvas`, { timeout: 30000 });
  const cw = await p.$eval(`${c1} .cap-map-canvas`, (e) => e.getBoundingClientRect().width); ok(`${L}: the scene map drawn across its width`, cw > 200, cw);
  await p.$eval(`${c1} .cap-map-canvas`, (e) => e.scrollIntoView({ block: 'center' }));
  const box = await p.$eval(`${c1} .cap-map-canvas`, (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; });
  await p.mouse.click(box.x + box.w * (10.5 / 24), box.y + 12); await p.waitForSelector(`${c1} .cap-map-tip:not([hidden]) .btn`, { timeout: 5000 }).catch(() => undefined);
  const tipT = await p.$eval(`${c1} .cap-map-tiptime`, (e) => e.textContent).catch(() => '');
  ok(`${L}: a tapped scene shows its time and «Pick this scene»`, /0:0[89]\s*–\s*0:1[12]/.test(tipT), tipT);
  await shot(p, `scenemap-${kind}-${lang}`);
  await p.click(`${c1} .cap-map-tipacts .btn:first-child`);
  ok(`${L}: «Pick this scene» adds a still from it`, await until(p, (n) => { const it = JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === n).batches[0].items.filter((x) => x.kind === 'still'); return it.length === 4 && it.some((x) => x.t >= 9 && x.t < 12); }, 'Made-up Show - 01.webm', 30000));

  // A selection made into a grid with the grid tool: the file at the size the tool says.
  await p.click(`${c1} .cap-res-acts [data-act="select"]`);
  await p.locator(`${c1} .cap-res-group[data-group="stills"] .cap-rtile`).nth(0).click(); await p.locator(`${c1} .cap-res-group[data-group="stills"] .cap-rtile`).nth(1).click(); await p.locator(`${c1} .cap-res-group[data-group="stills"] .cap-rtile`).nth(2).click();
  // (Tools 0.24.3) The selection bar: on a phone two lines, equal targets of 48 px whose labels never wrap, Delete apart.
  const sb = await p.evaluate((sel) => {
    const bar = document.querySelector(`${sel} .cap-selbar`); if (!bar) return null; const acts = [...bar.querySelectorAll('.cap-sel-act')]; const del = bar.querySelector('.cap-sel-del');
    const oneLine = (b) => { const l = b.querySelector('.cap-sel-label'); if (!l) return false; const lh = parseFloat(getComputedStyle(l).lineHeight) || parseFloat(getComputedStyle(l).fontSize) * 1.3; return l.getBoundingClientRect().height <= lh * 1.5 && l.scrollWidth <= l.clientWidth + 1; };
    const r = (e) => e.getBoundingClientRect(); const gap = (a, b) => { const x = r(a), y = r(b); const h = Math.max(y.left - x.right, x.left - y.right), v = Math.max(y.top - x.bottom, x.top - y.bottom); return Math.max(h, v); };
    return { n: acts.length, widths: acts.filter((a) => !a.classList.contains('wide')).map((a) => Math.round(r(a).width)), wideOk: acts.filter((a) => a.classList.contains('wide')).every((a) => r(a).width >= r(bar).width * 0.8), heights: [...acts, del].map((a) => Math.round(r(a).height)), wrap: [...acts, del].filter((a) => !oneLine(a)).map((a) => a.textContent), delGap: Math.min(...acts.map((a) => gap(a, del))), phone: bar.classList.contains('phone'), inView: r(bar).bottom <= innerHeight };
  }, c1);
  ok(`${L}: the selection bar — ${pc ? 'one line' : 'a phone\'s lines («Save selected · n» the whole width)'}, labels on one line`, !!sb && sb.n >= 2 && !sb.wrap.length && sb.phone === !pc && sb.wideOk, sb);
  ok(`${L}: the selection bar's actions of one width, targets ${pc ? '40' : '48'} px, Delete apart (8 px or more)`, !!sb && Math.max(...sb.widths) - Math.min(...sb.widths) <= 2 && Math.min(...sb.heights) >= (pc ? 40 : 48) && sb.delGap >= 8, sb);
  await shot1(p, `selbar-${kind}-${lang}`);
  // «Save to…» tells the truth: what is really in the folder (a phone: the picker's folder through its provider, one file
  // refused; a computer: the shell's copy, its folder looked at), and the folder is offered again next time.
  const sdir = path.join(OUT, `saved-${kind}-${lang}`); fs.mkdirSync(sdir, { recursive: true }); await p.evaluate((d) => { window.__saveDir = d; }, sdir);
  await p.click(`${c1} .cap-selbar [data-act="save"]`);
  // (Tools 0.24.4: a phone is asked first — its gallery, or a folder of one's choosing.)
  if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-pick"]'); ok(`${L}: «Save to…» on a phone offers the gallery first`, (await p.$$eval('.cap-save-sheet .dest-row', (e) => e.map((x) => x.dataset.act).join())) === 'save-gallery,save-pick'); await p.click('.cap-save-sheet [data-act="save-pick"]'); }
  const want = pc ? (lang === 'ar' ? /تم حفظ 3 صور/ : /Saved 3 images/) : (lang === 'ar' ? /تم حفظ صورتين · تعذر حفظ صورة واحدة/ : /Saved 2 images · Couldn't save 1 image/);
  ok(`${L}: «Save to…» says what was really saved`, await until(p, (re) => new RegExp(re).test([...document.querySelectorAll('.toast, .cap-res-note')].map((x) => x.textContent).join(' ')), want.source, 20000), await p.$$eval('.toast, .cap-res-note', (e) => e.map((x) => x.textContent)));
  await shot1(p, `save-result-${kind}-${lang}`);
  const inTree = pc ? walk(sdir).filter((f) => /\.png$/.test(f)).length : walk(path.join(out, 'tree')).filter((f) => /\.png$/.test(f)).length;
  ok(`${L}: the files are really in the chosen folder`, inTree === (pc ? 3 : 2), inTree);
  await p.click(`${c1} .cap-selbar [data-act="save"]`);
  ok(`${L}: the folder used last is offered first`, await until(p, () => !!document.querySelector('.cap-save-sheet [data-act="save-last"]'), null, 8000));
  ok(`${L}: ${pc ? 'no gallery choice on a computer' : 'the gallery offered first on a phone'}`, pc ? !(await p.$('.cap-save-sheet [data-act="save-gallery"]')) : (await p.$$eval('.cap-save-sheet .dest-row', (e) => e.map((x) => x.dataset.act).join())) === 'save-gallery,save-last,save-pick');
  if (!pc) {
    // (Tools 0.24.4) «Save to gallery»: Pictures/Kurokawa through the media store, no picker; a second time the names
    // taken get « (1)» and all are still saved; the gallery told nothing failed.
    const gal = path.join(out, 'Pictures', 'Kurokawa'); const pickedBefore = await p.evaluate(() => window.__treeUsed || 0);
    await p.click('.cap-save-sheet [data-act="save-gallery"]');
    const wantG = lang === 'ar' ? /تم حفظ 3 صور/ : /Saved 3 images/;
    ok(`${L}: «Save to gallery» — saved, said, in Pictures/Kurokawa, no picker`, await until(p, (re) => new RegExp(re).test([...document.querySelectorAll('.toast, .cap-res-note')].map((x) => x.textContent).join(' ')), wantG.source, 20000) && walk(gal).filter((f) => /\.png$/.test(f)).length === 3 && (await p.evaluate(() => window.__treeUsed || 0)) === pickedBefore, { toasts: await p.$$eval('.toast, .cap-res-note', (e) => e.map((x) => x.textContent)), files: walk(gal) });
    await p.click(`${c1} .cap-selbar [data-act="save"]`); await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]');
    // (Tools 0.25.1: saving twice to one place never copies twice — «Already saved there» said, no « (1)» copies.)
    const wantA = lang === 'ar' ? 'محفوظ هناك بالفعل (العدد: 3)' : 'Already saved there: 3 items';
    ok(`${L}: «Save to gallery» again — nothing copied twice, «${wantA}» said`, await until(p, (w) => [...document.querySelectorAll('.toast, .cap-res-note')].some((x) => x.textContent.includes(w)), wantA, 20000) && walk(gal).filter((f) => / \(1\)\.png$/.test(f)).length === 0 && walk(gal).filter((f) => /\.png$/.test(f)).length === 3, walk(gal).map((f) => path.basename(f)));
    // The folder used last again: the provider's own new names (« (1)») counted as saved; the refused one said.
    await p.click(`${c1} .cap-selbar [data-act="save"]`); await p.waitForSelector('.cap-save-sheet [data-act="save-last"]'); await p.click('.cap-save-sheet [data-act="save-last"]');
    // (Tools 0.25.1: the two saved there are not copied again; only the one refused is tried again — refused again, said.)
    const wantN = lang === 'ar' ? 'تعذر حفظ صورة واحدة' : "Couldn't save 1 image";
    ok(`${L}: a folder written twice — what is there already not copied again, only the refused one tried`, await until(p, (w) => [...document.querySelectorAll('.toast, .cap-res-note')].some((x) => x.textContent.includes(w)), wantN, 20000) && walk(path.join(out, 'tree')).filter((f) => / \(1\)\.png$/.test(f)).length === 0 && walk(path.join(out, 'tree')).filter((f) => /\.png$/.test(f)).length === 2, walk(path.join(out, 'tree')).map((f) => path.basename(f)));
    // A folder the provider refuses: said plainly — choose another —, nothing claimed, not remembered.
    await p.evaluate(() => { window.__refuse = true; });
    await p.click(`${c1} .cap-selbar [data-act="save"]`); await p.waitForSelector('.cap-save-sheet [data-act="save-pick"]'); await p.click('.cap-save-sheet [data-act="save-pick"]');
    const wantR = lang === 'ar' ? 'لا يمكن الكتابة في هذا المجلد' : 'cannot be written to — choose another folder';
    ok(`${L}: a refused folder — «${wantR}» said, nothing saved`, await until(p, (w) => [...document.querySelectorAll('.toast, .cap-res-note')].some((x) => x.textContent.includes(w)), wantR, 20000), await p.$$eval('.toast, .cap-res-note', (e) => e.map((x) => x.textContent)));
    ok(`${L}: …the refused folder not remembered`, await p.evaluate(() => !/primary%3A$/.test(JSON.parse(localStorage.getItem('kt.capture.saveTo') || '{}').uri || '')));
    await p.evaluate(() => { window.__refuse = false; });
    // The failure's technical reason: in the save log, a tap away («Details»), copyable.
    await p.click('.cap-res-note .toast-act, .toast .toast-act'); await p.waitForSelector('.cap-savelog-sheet .cap-savelog');
    const logTxt = await p.$eval('.cap-savelog-sheet .cap-savelog', (e) => e.textContent);
    ok(`${L}: «Details» opens the save log — the step, the exception and the folder of each failure`, /tree not writable/.test(logTxt) && /java\.lang\.SecurityException: Permission Denial/.test(logTxt) && /\[create document\]/.test(logTxt) && /content:\/\/com\.android\.externalstorage/.test(logTxt), logTxt.slice(0, 400));
    ok(`${L}: the save log has Copy and Clear`, !!(await p.$('.cap-savelog-sheet [data-act="log-copy"]:not([disabled])')) && !!(await p.$('.cap-savelog-sheet [data-act="log-clear"]')));
    await settled(p); await shot1(p, `savelog-${kind}-${lang}`);
    await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.cap-savelog-sheet'), null, 5000);
  } else { await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.cap-save-sheet'), null, 5000); }
  await p.click(`${c1} .cap-res-selbar [data-act="make-grid"]`); await p.waitForSelector('.cap-gridtool');
  await until(p, () => /\d+ × \d+ px/.test(document.querySelector('.cap-gt-size')?.textContent || ''), null, 20000);
  await shot(p, `gridtool-${kind}-${lang}`); await fit(p, `${L} grid tool`);
  const said = await p.$eval('.cap-gt-size', (e) => e.textContent); const [gw, gh] = said.match(/(\d+) × (\d+)/).slice(1).map(Number);
  const gridsBefore = walk(f1).filter((f) => /grid.*\.jpg$/.test(f)); await p.click('.cap-gridtool .sheet-actions .btn.primary');
  await until(p, () => !document.querySelector('.cap-gridtool'), null, 20000);
  const made = walk(f1).filter((f) => /grid.*\.jpg$/.test(f) && !gridsBefore.includes(f)); const md = made[0] ? dims(made[0]) : null;
  ok(`${L}: grid tool — 3 pictures, saved at the size shown (${said})`, md && md.w === gw && md.h === gh && gw === 1920, { made, md });
  await p.click(`${c1} .cap-res-selbar .cap-sel-done`);

  // Results in a side panel (a computer) / a sheet (a phone).
  await settings(p); await p.click('.cap-settings-sheet [data-sw="side"]'); await closeSheet(p);
  await p.click(`${cardSel('Made-up Show - 02.webm')} [data-act="results"]`);
  if (pc) { await p.waitForSelector('.cap-side .cap-results .cap-rtile img[src]', { timeout: 15000 }); ok(`${L}: results in the docked side panel, not under the episode`, !(await p.$('.cap-eps .cap-results')) && (await p.$eval('.cap-side', (e) => e.getBoundingClientRect().width)) >= 320); }
  else { await p.waitForSelector('.cap-res-sheet .cap-results .cap-rtile img[src]', { timeout: 15000 }); ok(`${L}: results in a sheet on a phone`, !(await p.$('.cap-eps .cap-results'))); }
  const sv = await p.evaluate(() => { const t = document.querySelector('.cap-side .cap-rtile, .cap-res-sheet .cap-rtile'); const r = t.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }); ok(`${L}: …its thumbnails seen without scrolling`, sv);
  await shot(p, `results-side-${kind}-${lang}`); await fit(p, `${L} side`);
  if (pc) await p.click('.cap-side .cap-res-head .icon-btn'); else await p.keyboard.press('Escape');
  await settings(p); await p.click('.cap-settings-sheet [data-sw="side"]');

  // Options that appear only when they matter.
  const has = (s) => p.$(`.cap-settings-sheet ${s}`).then(Boolean);
  ok(`${L}: GIF length hidden while GIFs are off`, !(await has('[data-step="gifmin"]')));
  await p.click('.cap-settings-sheet [data-step="gifs"] button:last-child'); ok(`${L}: GIFs on → their length appears`, (await has('[data-step="gifmin"]')) && (await has('[data-step="gifmax"]')));
  // (GIF2: their quality and the Advanced fold; «GIF engine» where the add-on can be — these stubs can run it —,
  // the add-on not installed here, so «Get the add-on» beside it.)
  ok(`${L}: GIFs on → their quality and the Advanced fold too`, (await has('[data-seg="gifq"]')) && (await has('[data-fold="gif-advanced"]')));
  ok(`${L}: «GIF engine» Automatic / Built-in / Add-on, the add-on not installed, «Get the add-on»`, await until(p, () => [...document.querySelectorAll('.cap-settings-sheet [data-seg="gifengine"] [data-v]')].map((b) => b.dataset.v).join() === 'auto,builtin,addon' && document.querySelector('.cap-settings-sheet [data-seg="gifengine"] [aria-pressed="true"]')?.dataset.v === 'auto' && !!document.querySelector('[data-act="get-gif-addon"]') && document.querySelector('.cap-gifaddon [data-addon]')?.dataset.addon === 'none', null, 8000));
  await p.click('.cap-settings-sheet [data-seg="gifengine"] [data-v="builtin"]');
  ok(`${L}: «Built-in» kept in the settings`, await until(p, () => JSON.parse(localStorage.getItem('kt.settings') || '{}').capture?.gifEngine === 'builtin', null, 4000));
  await p.evaluate(() => { for (const e of document.querySelectorAll('.cap-settings-sheet, .cap-settings-sheet *')) if (e.scrollTop) e.scrollTop = 0; }); await settled(p); await fit(p, `${L} settings GIF engine`); await p.$eval('.cap-settings-sheet [data-seg="gifengine"]', (e) => e.scrollIntoView({ block: 'center' })); await shot2(p, `settings-engine-${kind}-${lang}`);
  await p.click('.cap-settings-sheet [data-seg="gifengine"] [data-v="auto"]');
  await p.click('.cap-settings-sheet [data-step="gifs"] button:first-child');
  ok(`${L}: grid on → its layout, gaps and header shown`, (await has('[data-seg="gridlook"]')) && (await has('[data-step="gap"]')) && (await has('[data-sw="header"]')));
  await p.click('.cap-settings-sheet [data-sw="grid"]'); ok(`${L}: grid off → its options gone`, !(await has('[data-seg="gridlook"]')));
  await p.click('.cap-settings-sheet [data-sw="grid"]');
  ok(`${L}: subtitles hidden → no subtitle file choice`, !(await has('.cap-subfile')));
  await p.click('.cap-settings-sheet [data-seg="subs"] [data-v="drawn"]'); ok(`${L}: drawn in → «Choose a subtitle file» appears`, await has('.cap-subfile'));
  await p.click('.cap-settings-sheet [data-seg="subs"] [data-v="off"]');
  ok(`${L}: all-frames options hidden in Smart pick`, !(await has('[data-sw="distinct"]')));
  await p.click('.cap-settings-sheet [data-seg="mode"] [data-v="all"]');
  ok(`${L}: «All frames» → exclude repetitive (on), range, format, the estimate`, (await p.$eval('.cap-settings-sheet [data-sw="distinct"]', (e) => e.checked).catch(() => false)) && (await has('[data-seg="range"]')) && (await has('[data-seg="format"]')) && (await has('.cap-est')));
  await p.click('.cap-settings-sheet [data-seg="range"] [data-v="part"]'); ok(`${L}: a part of the episode → from and to`, (await p.$$('.cap-settings-sheet .cap-range input')).length === 2);
  await p.click('.cap-settings-sheet [data-seg="range"] [data-v="whole"]'); await p.click('.cap-settings-sheet [data-seg="mode"] [data-v="pick"]');
  ok(`${L}: ${pc ? 'a typed path and «Make a folder for each episode» on a computer' : 'no typed path on a phone, its folder chooser instead'}`, pc ? (await has('.cap-path input')) && (await has('[data-sw="folder"]')) : !(await has('.cap-path')) && !(await has('[data-sw="folder"]')));
  ok(`${L}: the scan cache shown with «Clear cache»`, await until(p, () => /[1-9]/.test(document.querySelector('[data-cache]')?.textContent || '') && !document.querySelector('[data-act="clear-cache"]')?.disabled, null, 8000));
  await shot(p, `settings-${kind}-${lang}`); await fit(p, `${L} settings`);
  await closeSheet(p);

  // The gallery: filters, a file deleted outside the app dropped quietly.
  await p.click('.cap-tabs [data-tab="gallery"]'); await p.waitForSelector('.cap-gallery .cap-rtile');
  const L0 = await lib(p); const all = L0.episodes.flatMap((e) => e.batches.flatMap((b) => b.items)); const n = (k) => all.filter((x) => !k || x.kind === k).length;
  const shown = () => p.$$eval('.cap-gal-tiles .cap-rtile', (e) => e.length);
  ok(`${L}: gallery — all ${n()}`, (await shown()) === n(), [await shown(), n()]);
  await p.click('.cap-gal-chips [data-kind="still"]'); ok(`${L}: gallery — stills ${n('still')}`, (await shown()) === n('still'));
  await p.click('.cap-gal-chips [data-kind="grid"]'); ok(`${L}: gallery — grids ${n('grid')}`, (await shown()) === n('grid'));
  await p.click('.cap-gal-chips [data-kind="gif"]'); ok(`${L}: gallery — GIFs none`, (await shown()) === 0);
  await p.click('.cap-gal-chips [data-kind="all"]'); await p.fill('.cap-gal-search', 'grid'); ok(`${L}: gallery — found by file name`, (await shown()) === n('grid')); await p.fill('.cap-gal-search', '');
  await shot(p, `gallery-${kind}-${lang}`); await fit(p, `${L} gallery`);
  await p.locator('.cap-gal-tiles .cap-rtile').first().click(); await p.waitForSelector('.cap-viewer .cap-view-img[src]');
  ok(`${L}: the large view with its details`, await until(p, () => /\d+×\d+/.test(document.querySelector('.cap-view-details')?.textContent || ''), null, 8000), await p.$eval('.cap-view-details', (e) => e.textContent).catch(() => ''));
  const c0 = await p.$eval('.cap-view-count', (e) => e.textContent); if (pc) await p.keyboard.press(lang === 'ar' ? 'ArrowLeft' : 'ArrowRight'); else { /* (a finger's swipe toward the reading side's start: the next picture) */ await p.$eval('.cap-view-stage', (e, rtl) => { const r = e.getBoundingClientRect(); const y = r.top + r.height / 2, x = r.left + r.width / 2; const ev = (t, cx) => e.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: cx, clientY: y, isPrimary: true })); ev('pointerdown', rtl ? x - 90 : x + 90); ev('pointermove', x); ev('pointerup', rtl ? x + 90 : x - 90); }, lang === 'ar'); }
  ok(`${L}: ${pc ? 'the keyboard\'s arrow' : 'a swipe'} goes to the next`, (await p.$eval('.cap-view-count', (e) => e.textContent)) !== c0, c0);
  await shot(p, `viewer-${kind}-${lang}`);
  await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.cap-viewer'), null, 5000); if (await p.$('.cap-viewer')) await p.click('.cap-viewer .cap-view-head .icon-btn');
  const victim = all.find((x) => x.kind === 'still'); fs.rmSync(victim.path);
  await p.click('.cap-tabs [data-tab="episodes"]'); await p.click('.cap-tabs [data-tab="gallery"]');
  ok(`${L}: a file deleted outside the app is dropped from the gallery quietly`, await until(p, (want) => document.querySelectorAll('.cap-gal-tiles .cap-rtile').length === want, n() - 1, 8000), [await shown(), n() - 1]);
  await p.click('.cap-tabs [data-tab="episodes"]');

  // GIF2: «Frames → GIF» from a selection in the gallery — the sheet (the order, the frame rate and size first, the
  // quality, the Advanced fold, the first frames playing, the engine), saved (ffmpeg's path here: no add-on, no
  // built-in stills encoder in these stubs) and listed under the gallery's GIFs.
  await p.click('.cap-tabs [data-tab="gallery"]'); await p.waitForSelector('.cap-gal-tiles .cap-rtile');
  await p.click('.cap-gal-chips [data-kind="still"]'); await p.click('[data-act="gal-select"]');
  const tl = p.locator('.cap-gal-tiles .cap-rtile'); await tl.nth(0).click();
  ok(`${L}: gallery selection — «Make a GIF» waits for a second still`, await p.$eval('[data-act="make-gif"]', (e) => e.disabled));
  await tl.nth(1).click(); await tl.nth(2).click();
  ok(`${L}: gallery selection — three chosen, «Make a GIF» ready, the viewer not opened`, (await p.$eval('[data-act="make-gif"]', (e) => !e.disabled)) && (await p.$$('.cap-gal-tiles .cap-rtile[aria-pressed="true"]')).length === 3 && !(await p.$('.cap-viewer')));
  await shot2(p, `gallery-select-${kind}-${lang}`);
  await p.click('[data-act="make-gif"]'); await p.waitForSelector('.cap-framesgif .cap-fg-item');
  const fg = await p.evaluate(() => { const x = document.querySelector('.cap-framesgif'); const fold = x.querySelector('[data-fold="gif-advanced"]'); return { items: x.querySelectorAll('.cap-fg-item').length, order: [...x.querySelectorAll('[data-seg="fgorder"] [data-v]')].map((b) => b.dataset.v).join(), on: x.querySelector('[data-seg="fgorder"] [aria-pressed="true"]')?.dataset.v, lifted: !!x.querySelector('[data-seg="giffps"]') && !!x.querySelector('[data-seg="gifw"]') && !fold?.querySelector('[data-seg="giffps"]') && !fold?.querySelector('[data-seg="gifw"]'), q: !!x.querySelector('[data-seg="gifq"]'), fold: !!fold?.querySelector('[data-seg="gifloop"]') && !!fold?.querySelector('[data-step="gifmotion"]'), engine: x.querySelector('.gif-engine-line')?.dataset.engine }; });
  ok(`${L}: frames → GIF — three frames, order by time, frame rate and size first, quality, the Advanced fold, the built-in engine`, fg.items === 3 && fg.order === 'selection,time' && fg.on === 'time' && fg.lifted && fg.q && fg.fold && fg.engine === 'builtin', fg);
  ok(`${L}: frames → GIF — the preview plays the first frames`, await until(p, () => !!document.querySelector('.cap-fg-preview')?.getAttribute('src'), null, 8000));
  await shot2(p, `framesgif-${kind}-${lang}`); await fit(p, `${L} frames to GIF`);
  await p.click('.cap-framesgif [data-seg="giffps"] [data-v="10"]'); await p.click('.cap-framesgif [data-seg="fgorder"] [data-v="selection"]'); await p.click('[data-act="framesgif-save"]');
  ok(`${L}: frames → GIF saved beside the stills`, await until(p, () => !document.querySelector('.cap-framesgif'), null, 45000) && walk(out).some((f) => / GIF\.gif$/.test(f)), walk(out).filter((f) => /\.gif$/.test(f)));
  const gf = walk(out).find((f) => / GIF\.gif$/.test(f)); if (gf) { const fr = Number(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', gf]).toString().trim()); ok(`${L}: …a GIF of the three pictures`, fr === 3, fr); }
  await p.click('.cap-gal-selbar .cap-sel-done'); await p.click('.cap-gal-chips [data-kind="gif"]');
  ok(`${L}: …listed under the gallery's GIFs`, await until(p, () => document.querySelectorAll('.cap-gal-tiles .cap-rtile').length === 1, null, 8000));
  await p.click('.cap-gal-chips [data-kind="all"]'); await p.click('.cap-tabs [data-tab="episodes"]');

  // Kept across a restart; «Clear history» keeps the files unless asked.
  await p.reload(); await p.waitForSelector('.cap-ep', { timeout: 30000 });
  ok(`${L}: the episodes still listed after a restart`, (await p.$$('.cap-ep')).length === 3 && (await p.$$eval('.cap-ep', (e) => e.every((x) => x.dataset.state === 'saved'))));
  const kept = walk(out).filter((f) => /\.(png|jpg)$/.test(f)).length;
  await settings(p); await p.click('.cap-settings-sheet [data-act="clear-history"]'); await p.waitForSelector('[data-act="confirm-clear"]');
  ok(`${L}: «Clear history» asks apart whether to delete the files (off by default)`, (await p.$eval('[data-sw="delete-files"]', (e) => e.checked)) === false);
  await p.click('[data-act="confirm-clear"]'); await until(p, () => !document.querySelector('.cap-ep'), null, 8000); await closeSheet(p).catch(() => undefined);
  ok(`${L}: history cleared, every file kept`, !(await p.$('.cap-ep')) && walk(out).filter((f) => /\.(png|jpg)$/.test(f)).length === kept && kept > 8, kept);
  ok(`${L}: no page errors`, !errors.length, errors);
  const vid = p.video(); await ctx.close(); if (vid) console.log('recording:', await vid.path());
}

/* Tools 0.24.4 — «Pick again» brings fresh moments every time: stills and GIFs, one pinned of each kept, three presses
 * three disjoint sets spread over the episode, one picture alone, after a restart, and a plain word when none is left. */
const CAP2_SHOTS = process.env.CAP2_SHOTS || '';
async function cap2(br, port, lang, kind) {
  if (!fs.existsSync(C5)) { ok(`cap2 ${kind} ${lang}: fixture made`, false); return; }
  const pc = kind === 'pc'; const W = pc ? 1280 : 412, H = pc ? 800 : 900; const L = `pick again ${kind} ${lang}`; const NAME = 'Fresh Picks - 01.webm';
  const out = path.join(OUT, `cap2-${kind}-${lang}`); fs.mkdirSync(out, { recursive: true });
  const ctx = await br.newContext(pc ? { viewport: { width: W, height: H }, colorScheme: 'dark' } : { viewport: { width: W, height: H }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  const recipe = { ...RECIPE(out), count: 4, gifs: true, gifCount: 2, gif: { minLen: 1, maxLen: 1.5, byLine: false, width: 200, fps: 8 } };
  await p.addInitScript(pc ? PC : PHONE, [lang, port, out, { auto: true, side: false, keep: true, autoSave: true, recipe }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  await p.evaluate((ps) => { window.__pick = ps; }, [C5]); await p.click('.cap-adds .btn.primary');
  const card = cardSel(NAME);
  ok(`${L}: the episode saved (4 stills, a grid, 2 GIFs)`, await until(p, (n) => { const e = JSON.parse(localStorage.getItem('kt.capture.lib') || '{"episodes":[]}').episodes.find((x) => x.name === n); return e && e.state === 'saved' && e.batches[0]?.items.filter((x) => x.kind === 'gif').length === 2; }, NAME, 150000));
  const items = async () => (await lib(p)).episodes.find((e) => e.name === NAME).batches[0].items;
  const shoot = async (name) => { if (!CAP2_SHOTS) return; await settled(p); await p.evaluate((sel) => document.querySelector(`${sel} .cap-results`)?.scrollIntoView({ block: 'start' }), card); await p.waitForTimeout(400); await p.screenshot({ path: path.join(CAP2_SHOTS, `CAP2-${name}-${pc ? 'pc' : 'phone'}-${lang}.png`), fullPage: !pc }); };
  await p.click(`${card} [data-act="results"]`); await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 20000 });
  // Pin the second still and the first GIF.
  await menu(p, `${card} .cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(2)`, 3);
  await until(p, (n) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === n).batches[0].items.filter((x) => x.kind === 'still')[1].pinned === true, NAME, 5000);
  await menu(p, `${card} .cap-res-group[data-group="gifs"] .cap-rtile-wrap:nth-child(1)`, 1);
  await until(p, (n) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === n).batches[0].items.filter((x) => x.kind === 'gif')[0].pinned === true, NAME, 5000);
  const r0 = await items(); await shoot('before');
  const press = async (was) => {
    await p.click(`${card} [data-act="pick-again"]`);
    await until(p, (o) => { const it = JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === o.n).batches[0].items; return it.some((x) => !o.was.includes(x.path)); }, { n: NAME, was: was.map((x) => x.path) }, 90000);
    await until(p, (s) => !!document.querySelector(`${s} [data-act="pick-again"]:not([disabled])`), card, 90000); await p.waitForTimeout(300);
    return items();
  };
  const r1 = await press(r0); const r2 = await press(r1); await shoot('after2'); const r3 = await press(r2);
  const early = await p.$$eval('.toast, .cap-res-note', (e) => e.map((x) => x.textContent)); ok(`${L}: no «nothing new» word while fresh moments remain`, !early.some((x) => /No new moments|لم تبقَ/.test(x)), early);
  const rounds = [r0, r1, r2, r3]; const st = (r) => r.filter((x) => x.kind === 'still'); const gf = (r) => r.filter((x) => x.kind === 'gif');
  console.log(`${L}: stills ` + rounds.map((r) => st(r).map((x) => x.t.toFixed(2)).join(' ')).join(' | ') + ' ; gifs ' + rounds.map((r) => gf(r).map((x) => `${x.t}-${x.end}`).join(' ')).join(' | '));
  const free = rounds.flatMap((r) => st(r).filter((x) => !x.pinned).map((x) => x.t));
  ok(`${L}: three presses, three sets of stills with no moment in common (nor with the first), 1.5 s apart at least`, free.length === 12 && free.every((t, i) => free.every((u, j) => i === j || Math.abs(t - u) >= 1.5 - 1e-6)), free);
  ok(`${L}: the pinned still kept (same file) and the count the same`, rounds.every((r) => st(r).length === 4 && st(r).filter((x) => x.pinned).length === 1 && st(r).find((x) => x.pinned).path === st(r0)[1].path));
  const sp = (a, b) => Math.max(0, Math.max(a.t, b.t) - Math.min(a.end, b.end)); const gfree = rounds.flatMap((r) => gf(r).filter((x) => !x.pinned));
  ok(`${L}: GIFs too — the pinned one kept, the other a fresh moment each press`, rounds.every((r) => gf(r).length === 2 && gf(r).find((x) => x.pinned)?.path === gf(r0)[0].path) && gfree.every((a, i) => gfree.every((b, j) => i === j || sp(a, b) >= 1.5 - 1e-6)), gfree.map((x) => [x.t, x.end]));
  const all = await items();
  ok(`${L}: the old files let go, the new ones there, the grid drawn again`, all.every((x) => fs.existsSync(x.path)) && [r0, r1, r2].flat().filter((x) => !x.pinned && x.kind !== 'grid').every((x) => !fs.existsSync(x.path)) && all.find((x) => x.kind === 'grid')?.at > r0.find((x) => x.kind === 'grid')?.at, { missing: all.filter((x) => !fs.existsSync(x.path)).map((x) => x.name), left: [r0, r1, r2].flat().filter((x) => !x.pinned && x.kind !== 'grid' && fs.existsSync(x.path)).map((x) => x.name), grid: [r0.find((x) => x.kind === 'grid')?.at, all.find((x) => x.kind === 'grid')?.at] });
  const shown = await p.$$eval(`${card} .cap-rtile`, (e) => e.map((x) => x.dataset.path));
  ok(`${L}: the tiles show the new pictures`, all.every((x) => shown.includes(x.path)), { shown, all: all.map((x) => x.path) });
  const spread = st(r3).filter((x) => !x.pinned).map((x) => Math.floor(x.t / 24));
  ok(`${L}: spread over the episode (not side by side)`, new Set(spread).size >= 2, spread);
  // One picture alone.
  const b4 = await items(); const idx = st(b4).findIndex((x) => !x.pinned);
  await menu(p, `${card} .cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(${idx + 1})`, 4);
  await until(p, (o) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === o.n).batches[0].items.filter((x) => x.kind === 'still')[o.i].path !== o.was, { n: NAME, i: idx, was: st(b4)[idx].path }, 60000);
  await until(p, (s) => !!document.querySelector(`${s} [data-act="pick-again"]:not([disabled])`), card, 60000);
  const a4 = await items(); const seenT = rounds.flatMap((r) => st(r).map((x) => x.t));
  ok(`${L}: «Re-roll this one» — that one only, to a moment never shown`, st(a4).every((x, i) => (i === idx ? seenT.every((u) => Math.abs(u - x.t) >= 1.5 - 1e-6) : x.path === st(b4)[i].path)), [st(b4).map((x) => x.t), st(a4).map((x) => x.t)]);
  // After a restart: the memory kept, the next press still fresh.
  await p.reload(); await p.waitForSelector(`${card} [data-act="results"]`, { timeout: 30000 }); await p.click(`${card} [data-act="results"]`); await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 20000 });
  const r5 = await press(a4); const seen5 = [...seenT, ...st(a4).map((x) => x.t)];
  ok(`${L}: after a restart — still never a moment shown before`, st(r5).filter((x) => !x.pinned).every((x) => seen5.filter((u) => u !== x.t || !x.pinned).every((u) => Math.abs(u - x.t) >= 1.5 - 1e-6)), st(r5).map((x) => x.t));
  // (Tools 0.24.4) No result listed twice — after every step: in Results and in the Gallery, by path, by moment, by file
  // content; the tiles drawn once each (the page's count is the list's).
  const crypto = require('node:crypto'); const md5 = (f) => { try { return crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex'); } catch { return f; } };
  const noDupes = async (stage) => {
    const ep = (await lib(p)).episodes.filter((e) => e.name === NAME); const xs = ep.flatMap((e) => e.batches.flatMap((b) => b.items));
    const paths = xs.map((x) => x.path); const twinT = xs.some((a, i) => xs.some((b, j) => i < j && a.kind === b.kind && a.kind !== 'grid' && Math.abs(a.t - b.t) <= 0.02 && Math.abs((a.end ?? a.t) - (b.end ?? b.t)) <= 0.05));
    const sums = xs.filter((x) => x.kind !== 'grid').map((x) => md5(x.path)); const dom = await p.$$eval(`${card} .cap-results .cap-rtile[data-path]`, (e) => e.map((x) => x.dataset.path)).catch(() => []);
    ok(`${L} [${stage}]: one episode for the file; no result twice in the list (path, moment, content)`, ep.length === 1 && new Set(paths).size === paths.length && !twinT && new Set(sums).size === sums.length, { eps: ep.length, paths, twinT });
    if (dom.length) ok(`${L} [${stage}]: Results draws each once (tiles = list)`, new Set(dom).size === dom.length && dom.length === xs.length, { dom: dom.length, list: xs.length });
  };
  // (A phone's tabs step aside while the page is read down; back at its top they are there again, as for a reader.)
  const toTabs = async () => { if (!pc) await p.evaluate(() => { for (const x of document.querySelectorAll('.cap-view *')) if (x.scrollTop) x.scrollTop = 0; }); };
  const galleryOnce = async (stage) => {
    await toTabs(); await p.click('.cap-tabs [data-tab="gallery"]'); await p.waitForSelector('.cap-gal-tiles .cap-rtile[data-path]', { timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(300);
    const g = await p.$$eval('.cap-gal-tiles .cap-rtile[data-path]', (e) => e.map((x) => x.dataset.path)); const xs = (await lib(p)).episodes.flatMap((e) => e.batches.flatMap((b) => b.items));
    ok(`${L} [${stage}]: the Gallery lists each result once (tiles = list)`, new Set(g).size === g.length && g.length === xs.length, { gallery: g.length, list: xs.length });
    await toTabs(); await p.click('.cap-tabs [data-tab="episodes"]'); await p.waitForSelector(`${card} [data-act="results"]`);
    if (!(await p.$(`${card} .cap-results`))) { await p.click(`${card} [data-act="results"]`); await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 20000 }).catch(() => undefined); }
  };
  await noDupes('after pick again and a restart'); await galleryOnce('after pick again');
  // Saved elsewhere (a phone's gallery; a computer's folder): nothing new listed in Capture.
  await p.click(`${card} .cap-res-acts [data-act="select"]`); await p.locator(`${card} .cap-res-group[data-group="stills"] .cap-rtile`).nth(0).click(); await p.locator(`${card} .cap-res-group[data-group="stills"] .cap-rtile`).nth(2).click();
  await p.click(`${card} .cap-selbar [data-act="save"]`);
  if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); }
  await until(p, () => [...document.querySelectorAll('.toast, .cap-res-note')].some((x) => /\d/.test(x.textContent)), null, 20000); await p.click(`${card} .cap-selbar .cap-sel-done`).catch(() => undefined);
  await noDupes('after saving elsewhere'); await galleryOnce('after saving elsewhere');
  // Left and come back; the window hidden and shown; the screen resized.
  await p.goto(`http://127.0.0.1:${port}/#/downloads`); await p.waitForTimeout(500); await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector(`${card} [data-act="results"]`, { timeout: 30000 });
  if (!(await p.$(`${card} .cap-results`))) await p.click(`${card} [data-act="results"]`); await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 20000 });
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await p.setViewportSize(pc ? { width: 1100, height: 760 } : { width: 900, height: 412 }); await p.waitForTimeout(400); await p.setViewportSize({ width: W, height: H }); await p.waitForTimeout(400);
  await noDupes('after leaving, the window hidden, a resize');
  // Nothing fresh left: said plainly; the count and the pinned one kept.
  await p.evaluate((n) => { const L = JSON.parse(localStorage.getItem('kt.capture.lib')); const e = L.episodes.find((x) => x.name === n); e.offered = { stills: Array.from({ length: 961 }, (_, i) => i / 10), gifs: Array.from({ length: 96 }, (_, i) => ({ start: i, end: i + 1 })) }; localStorage.setItem('kt.capture.lib', JSON.stringify(L)); }, NAME);
  await p.reload(); await p.waitForSelector(`${card} [data-act="results"]`, { timeout: 30000 }); await p.click(`${card} [data-act="results"]`); await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 20000 });
  await p.click(`${card} [data-act="pick-again"]`);
  const word = lang === 'ar' ? 'لم تبقَ لحظات جديدة' : 'No new moments left';
  ok(`${L}: none left — «${word}…» said`, await until(p, (w) => [...document.querySelectorAll('.toast, .cap-res-note')].some((x) => x.textContent.includes(w)), word, 90000), await p.$$eval('.toast, .cap-res-note', (e) => e.map((x) => x.textContent)));
  await until(p, (s) => !!document.querySelector(`${s} [data-act="pick-again"]:not([disabled])`), card, 90000);
  const r6 = await items(); ok(`${L}: …the count and the pinned ones kept`, st(r6).length === 4 && gf(r6).length === 2 && st(r6).filter((x) => x.pinned).length === 1 && gf(r6).filter((x) => x.pinned).length === 1);
  // A run again of the same episode («Smart pick» a second time; every moment already offered: nothing new, nothing twice).
  await p.click(`${card} [data-act="smart"]`); await p.waitForTimeout(600);
  await until(p, (n) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes.find((e) => e.name === n)?.state === 'saved' && !document.querySelector('.cap-queue:not([hidden])'), NAME, 150000);
  await p.waitForTimeout(500); await noDupes('after a run again'); await galleryOnce('after a run again');
  // The same file added again (a second time through the picker): no second episode.
  await p.evaluate((ps) => { window.__pick = ps; }, [C5]); await p.click('.cap-adds .btn.primary'); await p.waitForTimeout(1500);
  ok(`${L}: the same file added again — still one episode`, (await p.$$(card)).length === 1, (await p.$$(card)).length);
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}

/* A download in progress (a phone): added from «From downloads», waits, starts by itself when the engine says it is whole. */
async function download(br, port, lang) {
  const out = path.join(OUT, `dl-${lang}`); fs.mkdirSync(out, { recursive: true }); const L = `download ${lang}`;
  const ctx = await br.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, colorScheme: 'dark' }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.exposeFunction('__node', async (op, o) => node[op](o));
  await p.addInitScript(([media]) => { window.__tasks = [{ id: 'v', kind: 'http', name: 'Made-up Show - 02.webm', source: { url: 'https://x/v' }, dir: media, state: 'downloading', done: 0.5, total: 1, downSpeed: 1000, upSpeed: 0, files: [{ index: 0, path: 'Made-up Show - 02.webm', size: 100, done: 50, priority: 2 }], addedAt: Date.now() - 6e4, engine: 'native' }]; }, [MEDIA]);
  await p.addInitScript(PHONE, [lang, port, out, { auto: true, side: false, keep: true, autoSave: true, recipe: RECIPE(out) }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  await p.click('.cap-adds .btn.tonal'); await p.waitForSelector('.cap-dl-row input'); await p.click('.cap-dl-row input'); await p.click('.sheet-actions .btn.primary');
  await p.waitForSelector('.cap-ep[data-state]', { timeout: 10000 });
  ok(`${L}: listed as waiting for its download; nothing scanned or written`, (await p.$eval('.cap-ep', (e) => e.dataset.state)) === 'download' && walk(out).length === 0, await p.$eval('.cap-ep', (e) => e.dataset.state));
  await shot(p, `download-wait-phone-${lang}`);
  await p.evaluate(() => { window.__tasks = window.__tasks.map((x) => ({ ...x, state: 'done', done: 1, files: x.files.map((f) => ({ ...f, done: f.size })) })); window.__emit('tasksChanged', { tasks: window.__tasks }); });
  ok(`${L}: started by itself when the download completed, and saved`, await until(p, () => document.querySelector('.cap-ep')?.dataset.state === 'saved', null, 90000) && walk(out).filter((f) => /\.png$/.test(f)).length === 4, walk(out));
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}

/* The lent episode (only with KR_REAL_VIDEO): the computer's «Smart pick» on it, timed; its pictures to CAP_REAL_OUT. */
async function real(br, port) {
  if (!REAL) { console.log('skip real-file part (KR_REAL_VIDEO not set)'); return; }
  const dest = REAL_OUT; fs.mkdirSync(dest, { recursive: true });
  const rec = VIDEO ? { recordVideo: { dir: VIDEO, size: { width: 1280, height: 800 } } } : {};
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', ...rec }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(30000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  const recipe = { ...RECIPE(dest), count: 12, random: true, subs: 'drawn', format: 'jpg', quality: 90, grid_: { ...RECIPE(dest).grid_, cols: 4, width: 1920 } };
  await p.addInitScript(PC, ['en', port, dest, { auto: false, side: false, keep: true, autoSave: true, recipe }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  await p.evaluate((ps) => { window.__pick = ps; }, [REAL]); await p.click('.cap-adds .btn.primary'); await p.waitForSelector('.cap-ep [data-act="smart"]');
  await p.waitForTimeout(1500); const t0 = Date.now(); await p.click('.cap-ep [data-act="smart"]');
  const tick = setInterval(() => { void p.$eval('.cap-ep .cap-ep-state', (e) => e.textContent).then((x) => console.log(`REAL ${Math.round((Date.now() - t0) / 1000)} s: ${x}`)).catch(() => undefined); }, 30000);
  await p.waitForFunction(() => ['saved', 'failed'].includes(document.querySelector('.cap-ep')?.dataset.state), null, { timeout: 900000 }).catch(() => undefined); clearInterval(tick);
  console.log(`REAL smart pick: ${((Date.now() - t0) / 1000).toFixed(1)} s — ${await p.$eval('.cap-ep .cap-ep-state', (e) => e.textContent).catch(() => '')}`);
  await p.click('.cap-ep [data-act="results"]'); await p.waitForSelector('.cap-results .cap-rtile img[src]', { timeout: 30000 }).catch(() => undefined); await p.waitForTimeout(1500);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'CP2-real-results-pc.png') });
  await p.click('.cap-map > summary'); await p.waitForSelector('.cap-map-canvas', { timeout: 120000 }).catch(() => undefined); await p.waitForTimeout(800);
  const bx = await p.$eval('.cap-map-canvas', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; }).catch(() => null);
  if (bx) { await p.mouse.click(bx.x + bx.w * 0.42, bx.y + 12); await p.waitForTimeout(2500); await p.evaluate(() => document.querySelector('.cap-map')?.scrollIntoView({ block: 'center' })); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'CP2-real-scenemap-pc.png') }); }
  await p.keyboard.press('Escape');
  await p.locator('.cap-results .cap-rtile').first().click(); await p.waitForSelector('.cap-viewer .cap-view-img[src]').catch(() => undefined); await p.waitForTimeout(1500); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'CP2-real-viewer-pc.png') }); await p.keyboard.press('Escape');
  await p.click('.cap-res-acts [data-act="select"]'); for (let i = 0; i < 6; i++) await p.locator('.cap-res-group[data-group="stills"] .cap-rtile').nth(i).click();
  await p.click('.cap-res-selbar [data-act="make-grid"]'); await p.waitForSelector('.cap-gridtool'); await p.waitForFunction(() => /\d+ × \d+ px/.test(document.querySelector('.cap-gt-size')?.textContent || ''), null, { timeout: 60000 }).catch(() => undefined); await p.waitForTimeout(800);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'CP2-real-gridtool-pc.png') });
  await p.click('.cap-gridtool .sheet-actions .btn.primary'); await p.waitForTimeout(3000);
  const files = walk(dest); console.log('REAL files:', files.map((f) => path.relative(dest, f)).join(' | '));
  ok('real: 12 stills and a grid saved by «Smart pick»', files.filter((f) => /\.jpg$/.test(f) && !/grid/.test(f)).length === 12 && files.some((f) => /grid\.jpg$/.test(f)), files.length);
  ok('real: no page errors', !errors.length, errors);
  const vid = p.video(); await ctx.close(); if (vid) console.log('recording:', await vid.path());
}

/* Tools 0.24.4 — «Pick again» on the lent episode (only with KR_REAL_VIDEO and CAP_ONLY=cap2real): the first pick, then
 * three presses with a still and a GIF pinned; each round's moments printed, checked disjoint, spread, never dark or
 * flat; a picture of each round's results to CAP2_SHOTS. Nothing of the file is kept here. */
const grayStats = (f) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'scale=64:36,format=gray', '-frames:v', '1', '-f', 'rawvideo', '-']); let m = 0; for (const x of b) m += x; m /= b.length; let v = 0; for (const x of b) v += (x - m) ** 2; return { mean: m, sd: Math.sqrt(v / b.length) }; };
async function cap2real(br, port) {
  if (!REAL) { console.log('skip cap2 real part (KR_REAL_VIDEO not set)'); return; }
  const dest = REAL_OUT; fs.mkdirSync(dest, { recursive: true }); const L = 'pick again real';
  const ctx = await br.newContext({ viewport: { width: 1280, height: 1000 }, colorScheme: 'dark' }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(30000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  const recipe = { ...RECIPE(dest), count: 12, gifs: true, gifCount: 4, format: 'jpg', quality: 90, gif: { minLen: 1.5, maxLen: 3, byLine: false, width: 240, fps: 8 }, grid_: { ...RECIPE(dest).grid_, cols: 4 } };
  await p.addInitScript(PC, ['en', port, dest, { auto: true, side: false, keep: true, autoSave: true, recipe }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  const t0 = Date.now(); await p.evaluate((ps) => { window.__pick = ps; }, [REAL]); await p.click('.cap-adds .btn.primary');
  await p.waitForFunction(() => ['saved', 'failed'].includes(document.querySelector('.cap-ep')?.dataset.state), null, { timeout: 1200000 }).catch(() => undefined);
  console.log(`${L}: first run ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const items = async () => (await lib(p)).episodes[0].batches[0].items;
  await p.click('.cap-ep [data-act="results"]'); await p.waitForSelector('.cap-results .cap-rtile img[src]', { timeout: 60000 });
  await menu(p, '.cap-res-group[data-group="stills"] .cap-rtile-wrap:nth-child(5)', 3); await until(p, () => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].batches[0].items.filter((x) => x.kind === 'still')[4].pinned === true, null, 5000);
  await menu(p, '.cap-res-group[data-group="gifs"] .cap-rtile-wrap:nth-child(2)', 1); await until(p, () => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].batches[0].items.filter((x) => x.kind === 'gif')[1].pinned === true, null, 5000);
  const snap = async (k) => { if (!CAP2_SHOTS) return; await p.evaluate(() => document.querySelector('.cap-results')?.scrollIntoView({ block: 'start' })); await p.waitForTimeout(1500); await p.screenshot({ path: path.join(CAP2_SHOTS, `CAP2-real-round${k}.png`), fullPage: true }); };
  const grey = []; const measure = (r) => { for (const x of r.filter((y) => y.kind === 'still')) grey.push({ t: x.t, ...grayStats(x.path) }); };
  const rounds = [await items()]; measure(rounds[0]); await snap(0);
  for (let k = 1; k <= 3; k++) {
    const was = rounds[k - 1].map((x) => x.path); const t1 = Date.now(); await p.click('[data-act="pick-again"]');
    await until(p, (w) => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].batches[0].items.some((x) => !w.includes(x.path)), was, 600000);
    await until(p, () => !!document.querySelector('[data-act="pick-again"]:not([disabled])'), null, 600000);
    console.log(`${L}: press ${k} ${((Date.now() - t1) / 1000).toFixed(0)} s`); rounds.push(await items()); measure(rounds[k]); await snap(k);
  }
  const st = (r) => r.filter((x) => x.kind === 'still'), gf = (r) => r.filter((x) => x.kind === 'gif'); const mmss = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  rounds.forEach((r, k) => console.log(`REALROUND ${k} stills: ${st(r).map((x) => (x.pinned ? '*' : '') + mmss(x.t)).join(' ')} | gifs: ${gf(r).map((x) => (x.pinned ? '*' : '') + `${mmss(x.t)}-${mmss(x.end)}`).join(' ')}`));
  const free = rounds.flatMap((r) => st(r).filter((x) => !x.pinned).map((x) => x.t)); let minGap = Infinity; free.forEach((a, i) => free.forEach((b, j) => { if (i < j) minGap = Math.min(minGap, Math.abs(a - b)); }));
  console.log(`${L}: smallest distance between unpinned stills across rounds ${minGap.toFixed(2)} s`);
  ok(`${L}: four rounds of stills, no moment twice (at least 1.5 s apart)`, minGap >= 1.5 - 1e-6 && free.length === 44, { minGap, n: free.length });
  ok(`${L}: pinned still and GIF kept`, rounds.every((r) => st(r)[4].path === st(rounds[0])[4].path && gf(r).find((x) => x.pinned)?.path === gf(rounds[0])[1].path));
  const gfree = rounds.flatMap((r) => gf(r).filter((x) => !x.pinned)); const ov = gfree.some((a, i) => gfree.some((b, j) => i < j && Math.max(a.t, b.t) < Math.min(a.end, b.end) + 1.5));
  ok(`${L}: GIF moments never repeated or overlapping`, !ov && gfree.length === 12);
  const dur = (await lib(p)).episodes[0].info?.duration || 1440; const bins = rounds.map((r) => new Set(st(r).map((x) => Math.floor((x.t / dur) * 6))).size);
  ok(`${L}: each round spread over the episode (stills in 5 of 6 sixths at least)`, bins.every((b) => b >= 5), bins);
  const dark = grey.filter((x) => x.mean < 25 || x.sd < 8);
  console.log(`${L}: grey levels (mean, spread) ` + grey.map((x) => `${mmss(x.t)} ${x.mean.toFixed(0)}/${x.sd.toFixed(0)}`).join(', '));
  ok(`${L}: no dark or flat frame in any round`, !dark.length, dark);
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}

/* Tools 0.25.1 — auto-save a choice: off by default (an existing user too, told once), a pick kept in the app's working
 * storage (nothing in the chosen folder, nothing told to the phone's gallery), «Save all · n», a selection saved
 * («Save selected · n»; a phone's tap-and-hold, a computer's Ctrl/Shift-click), each result's mark, saving twice copying
 * nothing, «Clear unsaved» with Undo, the switch in the settings and in the results, and with it on: as before. */
async function cap3(br, port, lang, kind) {
  const pc = kind === 'pc'; const W = pc ? 1280 : 360, H = 800; const L = `keep ${kind} ${lang}`; const NAME = 'Made-up Show - 01.webm';
  const out = path.join(OUT, `cap3-${kind}-${lang}`); fs.mkdirSync(out, { recursive: true }); const WORK = path.join(TMP, 'kurokawa-capture-work');
  const saveDir = path.join(OUT, `cap3-saved-${kind}-${lang}`); fs.mkdirSync(saveDir, { recursive: true });
  const shot3 = async (p, name) => { if (!CAP3_SHOTS) return; await settled(p); await p.waitForTimeout(250); await p.screenshot({ path: path.join(CAP3_SHOTS, `CAP3-${name}.png`) }); };
  const ctx = await br.newContext(pc ? { viewport: { width: W, height: H }, colorScheme: 'dark' } : { viewport: { width: W, height: H }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  // (Someone coming from 0.25.0: an episode already listed, no auto-save setting of any kind.)
  await p.addInitScript(pc ? PC : PHONE, [lang, port, out, { auto: false, side: false, keep: true, recipe: RECIPE(out) }]);
  await p.addInitScript(([src, name]) => { if (sessionStorage.getItem('cap3-seed')) return; sessionStorage.setItem('cap3-seed', '1'); localStorage.setItem('kt.capture.lib', JSON.stringify({ v: 1, episodes: [{ id: 'epold1', src, name, size: 1, mtime: 1, addedAt: 1, state: 'new', batches: [] }] })); window.__saveDir = null; }, [C1, NAME]);
  await p.addInitScript((d) => { window.__saveDir = d; }, saveDir);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-ep', { timeout: 30000 });
  const notice = lang === 'ar' ? 'لم تعد اللقطات تُحفظ تلقائيًا' : 'Captures are no longer saved by themselves';
  ok(`${L}: the one-time notice to someone who used Capture before`, await until(p, (w) => (document.querySelector('.cap-save-notice')?.textContent || '').includes(w), notice, 8000));
  await shot3(p, `notice-${kind}-${lang}`); await fit(p, `${L} notice`);
  await p.click('.cap-save-notice [data-act="notice-close"]'); await until(p, () => !document.querySelector('.cap-save-notice'), null, 4000);
  await p.reload(); await p.waitForSelector('.cap-view .cap-ep'); await p.waitForTimeout(600);
  ok(`${L}: closed — never shown again (a restart too)`, !(await p.$('.cap-save-notice')) && await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).capture.section.saveNotice === true));
  // A pick with auto-save off: nothing in the chosen folder, nothing told to the gallery, all in the working storage.
  const card = cardSel(NAME); await p.click(`${card} [data-act="smart"]`);
  ok(`${L}: the pick runs`, await until(p, (n) => [...document.querySelectorAll('.cap-ep')].find((e) => e.querySelector('.cap-ep-name')?.title === n)?.dataset.state === 'saved', NAME, 90000));
  const outFiles = walk(out).filter((f) => !f.endsWith('/'));
  ok(`${L}: auto-save off — nothing written to the chosen folder`, !outFiles.length, outFiles.map((f) => path.relative(out, f)));
  if (!pc) ok(`${L}: auto-save off — nothing told to the phone's gallery`, !(await p.evaluate(() => (window.__scanned || []).length)), await p.evaluate(() => window.__scanned));
  const items = (await lib(p)).episodes[0].batches.flatMap((b) => b.items);
  ok(`${L}: the results are in the app's working storage, marked as only there`, items.length === 5 && items.every((x) => x.work === true && !x.saved && x.path.startsWith(WORK + '/') && fs.existsSync(x.path)), items.map((x) => x.path));
  const cardLine = () => p.$eval(`${card} .cap-ep-state`, (e) => ({ text: e.textContent, check: !!e.querySelector('svg') && e.querySelector('svg').outerHTML }));
  const made = await cardLine();
  ok(`${L}: the card says «made — not saved yet», not «saved»`, (lang === 'ar' ? /تم الإنشاء: .* \(غير محفوظ بعد\)/ : /Made: .* — not saved yet/).test(made.text) && !(lang === 'ar' ? /تم الحفظ/ : /Saved/).test(made.text), made.text);
  // The results: «Save all · 5», «Select», the switch; each tile marked unsaved.
  await p.click(`${card} [data-act="results"]`); await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 15000 });
  const five = lang === 'ar' ? '5' : '5'; const allTxt = await p.$eval(`${card} [data-act="save-all"]`, (e) => e.textContent);
  ok(`${L}: «Save all» shows the count`, (lang === 'ar' ? /حفظ الكل \(العدد: 5\)/ : /Save all · 5/).test(allTxt) && allTxt.includes(five), allTxt);
  ok(`${L}: every result marked «not saved»`, (await p.$$eval(`${card} .cap-rtile`, (e) => e.map((x) => x.dataset.keep))).every((x) => x === 'unsaved'));
  const bar = await p.evaluate((sel) => { const r = (e) => e.getBoundingClientRect(); const box = document.querySelector(`${sel} ${document.documentElement.classList.contains('pc') ? '.cap-res-acts.pc' : '.cap-res-savebar'}`); const bs = [...box.querySelectorAll(':scope > .btn')]; return { n: bs.length, w: bs.map((b) => Math.round(r(b).width)), h: bs.map((b) => Math.round(r(b).height)), acts: bs.map((b) => b.dataset.act), sw: !!document.querySelector(`${sel} .cap-results [data-sw="autosave"]`) }; }, card);
  ok(`${L}: ${pc ? 'the toolbar — Pick again, Save all, Select, of one width, 40 px' : 'the bottom bar — Save all and Select, equal halves, 48 px'}, the switch beside`, bar.sw && (pc ? bar.acts.join() === 'pick-again,save-all,select' : bar.acts.join() === 'save-all,select') && Math.max(...bar.w) - Math.min(...bar.w) <= 2 && Math.min(...bar.h) >= (pc ? 40 : 48), bar);
  await shot3(p, `results-saveall-${kind}-${lang}`); await fit(p, `${L} results`);
  // «Clear unsaved» in the settings, the room it takes said, Undo puts all back.
  await settings(p); await p.waitForSelector('.cap-settings-sheet [data-sw="autosave"]');
  ok(`${L}: settings — the switch, off`, !(await p.$eval('.cap-settings-sheet [data-sw="autosave"]', (e) => e.checked)));
  const unl = lang === 'ar' ? /غير المحفوظ \(العدد: 5\) · \S*\d/ : /Not saved: 5 items · \S*\d/;
  ok(`${L}: settings — how many are unsaved and the room they take`, await until(p, (re) => new RegExp(re).test(document.querySelector('[data-unsaved]')?.textContent || ''), unl.source, 10000), await p.$eval('[data-unsaved]', (e) => e.textContent));
  // (Measured at rest: while the sheet still opens it is scaled a moment and its buttons read a few pixels short.)
  await settled(p); await shot3(p, `settings-${kind}-${lang}`); await fit(p, `${L} settings`);
  await p.click('.cap-settings-sheet [data-act="clear-unsaved"]');
  ok(`${L}: «Clear unsaved» takes them off the list, Undo offered`, await until(p, () => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].batches.length === 0 && !!document.querySelector('.undo-snack .toast-act'), null, 8000));
  await p.click('.undo-snack .toast-act');
  ok(`${L}: Undo — all back, files untouched`, await until(p, () => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].batches.flatMap((b) => b.items).length === 5, null, 8000) && items.every((x) => fs.existsSync(x.path)));
  await closeSheet(p);
  if (!(await p.$(`${card} .cap-results`))) { await p.click(`${card} [data-act="results"]`); }
  await p.waitForSelector(`${card} .cap-results .cap-rtile img[src]`, { timeout: 15000 });
  await until(p, () => !document.querySelector('.toast'), null, 6000); // (the Undo's own «Undone» gone first: it belongs to «Clear unsaved»)
  // A selection: a phone's tap-and-hold, a computer's Ctrl-click then Shift-click (three).
  const tiles = p.locator(`${card} .cap-res-group[data-group="stills"] .cap-rtile`);
  if (pc) { await tiles.nth(0).click({ modifiers: ['Control'] }); await tiles.nth(2).click({ modifiers: ['Shift'] }); }
  else { await tiles.nth(0).dispatchEvent('contextmenu'); await p.waitForSelector(`${card} .cap-selbar`); await tiles.nth(1).click(); await tiles.nth(2).click(); }
  ok(`${L}: ${pc ? 'Ctrl-click then Shift-click' : 'tap-and-hold then taps'} — three selected, no menu opened`, await until(p, (sel) => document.querySelectorAll(`${sel} .cap-rtile[aria-pressed="true"]`).length === 3 && !document.querySelector('.menu-row'), card, 5000), await p.$$eval(`${card} .cap-rtile[aria-pressed="true"]`, (e) => e.length));
  const selTxt = await p.$eval(`${card} .cap-selbar [data-act="save"]`, (e) => e.textContent);
  ok(`${L}: «Save selected · 3»`, (lang === 'ar' ? /حفظ المحدد \(العدد: 3\)/ : /Save selected · 3/).test(selTxt), selTxt);
  await shot3(p, `selection-${kind}-${lang}`); await fit(p, `${L} selection`);
  await p.click(`${card} .cap-selbar [data-act="save"]`);
  if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); }
  const target = pc ? saveDir : path.join(out, 'Pictures', 'Kurokawa');
  const wantS = lang === 'ar' ? /تم حفظ 3 صور/ : /Saved 3 images/;
  ok(`${L}: the selection saved — said, in the target`, await until(p, (re) => new RegExp(re).test([...document.querySelectorAll('.toast, .cap-res-note')].map((x) => x.textContent).join(' ')), wantS.source, 20000) && walk(target).filter((f) => /\.png$/.test(f)).length === 3, walk(target).map((f) => path.basename(f)));
  await p.click(`${card} .cap-selbar .cap-sel-done`);
  ok(`${L}: the card — «Saved 3 of 5»`, await until(p, ([sel, re]) => new RegExp(re).test(document.querySelector(`${sel} .cap-ep-state`)?.textContent || ''), [card, (lang === 'ar' ? /تم حفظ 3 من 5/ : /Saved 3 of 5/).source], 8000), (await cardLine()).text);
  // (The outcome said inside the results, never a toast over a button or a switch.)
  const over = await p.evaluate(() => { const ts = [...document.querySelectorAll('.toast')].map((x) => x.getBoundingClientRect()); const cs = [...document.querySelectorAll('.cap-view .cap-selbar button, .cap-view .cap-res-savebar button, .cap-view input')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()); return [...document.querySelectorAll('.toast')].filter((t) => { const a = t.getBoundingClientRect(); return cs.some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom); }).map((t) => t.textContent); });
  ok(`${L}: the save card never over the bars' buttons or a switch`, !over.length, over);
  ok(`${L}: their marks say «saved», «Save all · 2» left`, await until(p, (sel) => document.querySelectorAll(`${sel} .cap-rtile[data-keep="saved"]`).length === 3 && /2/.test(document.querySelector(`${sel} [data-act="save-all"]`)?.textContent || ''), card, 8000));
  // «Save all»: the two left, each once.
  await p.click(`${card} [data-act="save-all"]`);
  if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); } else { await p.waitForSelector('.cap-save-sheet [data-act="save-last"]'); await p.click('.cap-save-sheet [data-act="save-last"]'); }
  ok(`${L}: «Save all» — the rest saved once; none left unsaved`, await until(p, (sel) => document.querySelectorAll(`${sel} .cap-rtile[data-keep="unsaved"]`).length === 0 && !!document.querySelector(`${sel} [data-act="save-all"][disabled]`), card, 20000) && walk(target).filter((f) => /\.(png|jpg)$/.test(f)).length === 5 && !walk(target).some((f) => / \(1\)\./.test(f)), walk(target).map((f) => path.basename(f)));
  const allSaved = await cardLine();
  ok(`${L}: all saved — the card says «Saved: …» with its check`, (lang === 'ar' ? /^تم الحفظ: / : /^Saved: /).test(allSaved.text.trim()), allSaved.text);
  // Saved twice to the same place: nothing copied.
  await p.click(`${card} [data-act="select"]`); for (let i = 0; i < 2; i++) await tiles.nth(i).click();
  await p.click(`${card} .cap-selbar [data-act="save"]`);
  if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); } else { await p.waitForSelector('.cap-save-sheet [data-act="save-last"]'); await p.click('.cap-save-sheet [data-act="save-last"]'); }
  await p.waitForTimeout(1200);
  ok(`${L}: saving twice to one place copies nothing`, walk(target).filter((f) => /\.(png|jpg)$/.test(f)).length === 5, walk(target).map((f) => path.basename(f)));
  await p.click(`${card} .cap-selbar .cap-sel-done`);
  // The quick switch on: as before — a run writes into the chosen folder (the phone: told to the gallery).
  await p.click(`${card} .cap-results [data-sw="autosave"]`);
  ok(`${L}: the results' switch turns auto-save on (kept in the settings)`, await until(p, () => JSON.parse(localStorage.getItem('kt.settings')).capture.section.autoSave === true, null, 4000));
  await p.click(`${card} [data-act="smart"]`); await p.waitForTimeout(500);
  ok(`${L}: auto-save on — the run goes to the chosen folder as before`, await until(p, (n) => [...document.querySelectorAll('.cap-ep')].find((e) => e.querySelector('.cap-ep-name')?.title === n)?.dataset.state === 'saved' && !document.querySelector('.cap-queue:not([hidden])'), NAME, 90000) && walk(out).some((f) => /\.png$/.test(f) && !f.includes('Pictures')), walk(out).map((f) => path.relative(out, f)));
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}
/* Tools 0.25.1 — progress in words («42 % · 12 MB of 30 MB», the size unknown: only what came, the bar sliding), a video
 * from a link kept in the app's cache (its menu: save it to the device, delete it), the row after a save («Delete the
 * cached video · size», «Clear cache · size») and its confirm of one-width buttons, the settings' «Cache: size · Clear». */
async function cap3b(br, port, lang, kind) {
  const pc = kind === 'pc'; const W = pc ? 1280 : 360, H = 800; const L = `cache ${kind} ${lang}`; const NAME = `Cached Clip ${kind} ${lang}.webm`;
  const out = path.join(OUT, `cap3b-${kind}-${lang}`); fs.mkdirSync(out, { recursive: true }); const saveDir = path.join(OUT, `cap3b-saved-${kind}-${lang}`); fs.mkdirSync(saveDir, { recursive: true });
  const VDIR = path.join(TMP, 'kurokawa-capture-work', 'videos'); fs.mkdirSync(VDIR, { recursive: true }); const VID = path.join(VDIR, NAME); fs.copyFileSync(C1, VID);
  const shot3 = async (p, name) => { if (!CAP3_SHOTS) return; await settled(p); await p.waitForTimeout(250); await p.screenshot({ path: path.join(CAP3_SHOTS, `CAP3-${name}.png`) }); };
  const ctx = await br.newContext(pc ? { viewport: { width: W, height: H }, colorScheme: 'dark' } : { viewport: { width: W, height: H }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  const MB = 1024 * 1024; const task = (done, size) => [{ id: 'v1', kind: 'http', name: NAME, source: { url: 'https://made.up/v' }, dir: VDIR, state: done >= size && size ? 'done' : 'downloading', done, total: size, downSpeed: 1000, upSpeed: 0, files: [{ index: 0, path: NAME, size, done, priority: 2 }], addedAt: 1, engine: pc ? 'desktop' : 'native' }];
  await p.addInitScript(([t]) => { window.__tasks = t; }, [task(0, 31037849)]);
  await p.addInitScript(pc ? PC : PHONE, [lang, port, out, { auto: true, side: false, keep: true, saveNotice: true, recipe: RECIPE(out) }]);
  await p.addInitScript(([src, name]) => { if (sessionStorage.getItem('cap3b-seed')) return; sessionStorage.setItem('cap3b-seed', '1'); localStorage.setItem('kt.capture.lib', JSON.stringify({ v: 1, episodes: [{ id: 'epc1', src, name, size: 1, mtime: 1, addedAt: 1, state: 'download', task: { id: 'v1', file: 0 }, want: true, cached: true, batches: [] }] })); }, [VID, NAME]);
  await p.addInitScript((d) => { window.__saveDir = d; }, saveDir);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-ep', { timeout: 30000 });
  const emit = (t) => p.evaluate((x) => { window.__tasks = x; if (window.__emit) window.__emit('tasksChanged', { tasks: x }); for (const f of window.__taskFns || []) f(x); }, t);
  // A download coming: «41 % · 12 MB of 30 MB» on the app's bar.
  await emit(task(Math.round(12.4 * MB), 31037849));
  const wantK = lang === 'ar' ? /^\d+ % · .+ من .+$/ : /^\d+ % · .+ of .+$/;
  ok(`${L}: a download on its way — «% · done of total», the bar's share`, await until(p, (re) => { const x = (document.querySelector('.cap-ep-dl .kt-prog-text')?.textContent || '').replace(/[\u2066-\u2069]/g, ''); return new RegExp(re).test(x) && /^4\d/.test(x) && document.querySelector('.cap-ep-dl .task-bar')?.getAttribute('aria-valuenow') === x.split(' ')[0]; }, wantK.source, 8000), await p.$eval('.cap-ep-dl', (e) => e.textContent).catch(() => null));
  ok(`${L}: …figures of one width (tabular)`, await p.$eval('.cap-ep-dl .kt-prog-text', (e) => getComputedStyle(e).fontVariantNumeric.includes('tabular-nums')));
  await shot3(p, `progress-${kind}-${lang}`);
  // The size not known: only what came, the bar sliding (no made-up share).
  await emit(task(Math.round(3.2 * MB), 0));
  ok(`${L}: the size not known — only what came, an indeterminate bar, no %`, await until(p, () => { const x = document.querySelector('.cap-ep-dl .kt-prog-text')?.textContent || ''; const b = document.querySelector('.cap-ep-dl .task-bar'); return /3\.2/.test(x) && !/%/.test(x) && b?.classList.contains('indeterminate') && !b.hasAttribute('aria-valuenow'); }, null, 8000), await p.$eval('.cap-ep-dl', (e) => e.textContent).catch(() => null));
  await shot3(p, `progress-unknown-${kind}-${lang}`);
  // Done: the run starts by itself, in the app (auto-save off).
  await emit(task(31037849, 31037849));
  ok(`${L}: whole — run by itself, its results in the app`, await until(p, () => document.querySelector('.cap-ep')?.dataset.state === 'saved' && !document.querySelector('.cap-queue:not([hidden])'), null, 90000) && !walk(out).some((f) => /\.png$/.test(f)));
  // The cached video's menu.
  await p.click('.cap-ep [data-act="video-menu"]'); await p.waitForSelector('.menu-row[data-act="video-save"]');
  const saveLbl = await p.$eval('.menu-row[data-act="video-save"]', (e) => e.textContent);
  ok(`${L}: its menu — «${pc ? 'Save the video to this computer' : 'Save the video to phone'}», «Delete»`, (pc ? (lang === 'ar' ? /هذا الحاسوب/ : /this computer/) : (lang === 'ar' ? /الهاتف/ : /to phone/)).test(saveLbl) && !!(await p.$('.menu-row[data-act="video-delete"]')), saveLbl);
  await shot3(p, `video-choice-${kind}-${lang}`);
  await p.click('.menu-row[data-act="video-save"]');
  if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); }
  const vt = pc ? saveDir : path.join(out, 'Pictures', 'Kurokawa');
  ok(`${L}: the video saved to the device (the media route on a phone)`, await until(p, () => !!JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].videoWhere, null, 15000) && fs.existsSync(path.join(vt, NAME)));
  await p.click('.cap-ep [data-act="video-menu"]'); await p.waitForSelector('.menu-row[data-act="video-where"]');
  ok(`${L}: …and its menu says where`, /Kurokawa|cap3b-saved/.test(await p.$eval('.menu-row[data-act="video-where"]', (e) => e.textContent)));
  await p.click('.menu-row[data-act="video-save"]'); if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); } else { await p.waitForSelector('.cap-save-sheet [data-act="save-last"]'); await p.click('.cap-save-sheet [data-act="save-last"]'); }
  await p.waitForTimeout(1000); ok(`${L}: saved twice — copied once`, !fs.readdirSync(vt).some((f) => / \(1\)\.webm$/.test(f)), fs.readdirSync(vt));
  // «Save all» with its progress, then the row after it.
  await p.click('.cap-ep [data-act="results"]'); await p.waitForSelector('.cap-results [data-act="save-all"]');
  await p.evaluate(() => { window.__slowSave = 350; });
  await p.click('.cap-results [data-act="save-all"]'); if (!pc) { await p.waitForSelector('.cap-save-sheet [data-act="save-gallery"]'); await p.click('.cap-save-sheet [data-act="save-gallery"]'); } else { await p.waitForSelector('.cap-save-sheet [data-act="save-last"]'); await p.click('.cap-save-sheet [data-act="save-last"]'); }
  if (!pc) {
    ok(`${L}: «Save all» shows «Saving i of n…» and its line on the save card`, await until(p, (ar) => { const c = document.querySelector('.cap-save-card[data-state="saving"]'); const x = c?.querySelector('.cap-sc-msg')?.textContent || ''; return (ar ? / من 5…/.test(x) : / of 5…/.test(x)) && !c.querySelector('.cap-sc-bar').hidden; }, lang === 'ar', 10000), await p.$eval('.cap-save-card', (e) => e.textContent).catch(() => null));
    await shot3(p, `progress-save-${kind}-${lang}`);
  }
  ok(`${L}: after the save — «Delete the cached video · size» and «Clear cache · size»`, await until(p, () => { const a = document.querySelector('.cap-after-save [data-act="delete-video"]'), b = document.querySelector('.cap-after-save [data-act="clear-cache"]'); return a && b && /\d/.test(a.textContent) && /\d/.test(b.textContent) && !/…/.test(a.textContent + b.textContent); }, null, 20000), await p.$eval('.cap-after-save', (e) => e.textContent).catch(() => null));
  const rw = await p.$$eval('.cap-after-save .btn', (b) => b.map((x) => Math.round(x.getBoundingClientRect().width)));
  ok(`${L}: …the two of one width`, rw.length === 2 && Math.abs(rw[0] - rw[1]) <= 2, rw);
  await p.evaluate(() => document.querySelector('.cap-after-save')?.scrollIntoView({ block: 'center' })); await shot3(p, `clear-row-${kind}-${lang}`); await fit(p, `${L} after save`);
  // Delete the cached video: asked in the app's own sheet (cannot be undone), the buttons of one width.
  await p.click('.cap-after-save [data-act="delete-video"]'); await p.waitForSelector('.cap-keep-confirm [data-act="confirm-delete"]');
  const cw = await p.$$eval('.cap-keep-confirm .sheet-actions .btn', (b) => b.map((x) => Math.round(x.getBoundingClientRect().width)));
  ok(`${L}: the confirm — says it cannot be undone, «Delete» and «Cancel» of one width`, (lang === 'ar' ? /لا يمكن التراجع/ : /cannot be undone/).test(await p.$eval('.cap-keep-confirm', (e) => e.textContent)) && cw.length === 2 && Math.abs(cw[0] - cw[1]) <= 2, cw);
  await shot3(p, `clear-confirm-${kind}-${lang}`);
  await p.click('.cap-keep-confirm [data-act="confirm-delete"]');
  const capTarget = pc ? saveDir : path.join(out, 'Pictures', 'Kurokawa');
  ok(`${L}: the cached video gone; the saved captures and the saved video stay`, await until(p, () => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].videoGone === true, null, 8000) && !fs.existsSync(VID) && walk(capTarget).filter((f) => /\.png$/.test(f)).length === 4 && fs.existsSync(path.join(vt, NAME)));
  ok(`${L}: …a new pick from it is no longer offered`, await until(p, () => !!document.querySelector('.cap-ep [data-act="smart"][disabled]'), null, 5000));
  // The settings: where videos from links go (the cache by default), the switch (off), «Cache: size · Clear».
  await settings(p); await p.waitForSelector('[data-seg="linkvideo"]');
  ok(`${L}: settings — videos from links: the cache by default; «delete after saving» off`, (await p.$eval('[data-seg="linkvideo"] [aria-pressed="true"]', (e) => e.dataset.v)) === 'cache' && !(await p.$eval('[data-sw="dropvideo"]', (e) => e.checked)));
  ok(`${L}: settings — «Cache: size»`, await until(p, () => /\d/.test(document.querySelector('[data-cacheall]')?.textContent || ''), null, 8000));
  await p.evaluate(() => document.querySelector('[data-seg="linkvideo"]')?.scrollIntoView({ block: 'center' })); await shot3(p, `clear-settings-${kind}-${lang}`); await settled(p); await fit(p, `${L} settings`); // (measured at rest: the sheet's opening animation scales it a moment)
  await p.click('[data-act="clear-cache-all"]'); await p.waitForSelector('.cap-keep-confirm [data-act="confirm-delete"]'); await p.click('.cap-keep-confirm [data-act="confirm-delete"]');
  ok(`${L}: «Clear cache» — the saved captures stay`, await until(p, () => !document.querySelector('.cap-keep-confirm'), null, 8000) && walk(capTarget).filter((f) => /\.png$/.test(f)).length === 4 && (await lib(p)).episodes[0].batches.flatMap((b) => b.items).length === 5);
  await closeSheet(p);
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}

/* The lent episode (KR_REAL_VIDEO, CAP_ONLY=cap3real): a pick with auto-save off writes nothing outside the working
 * storage; «Save all» puts each file in the folder once; with auto-save on, as before. */
async function cap3real(br, port) {
  if (!REAL) { console.log('skip cap3real (KR_REAL_VIDEO not set)'); return; }
  const dest = path.join(REAL_OUT, 'cap3'); const saveDir = path.join(REAL_OUT, 'cap3-saved'); for (const d of [dest, saveDir]) fs.mkdirSync(d, { recursive: true });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(30000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  const recipe = { ...RECIPE(dest), count: 8, random: true, format: 'jpg', quality: 90 };
  await p.addInitScript(PC, ['en', port, dest, { auto: false, side: false, keep: true, recipe }]); await p.addInitScript((d) => { window.__saveDir = d; }, saveDir);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  await p.evaluate((ps) => { window.__pick = ps; }, [REAL]); await p.click('.cap-adds .btn.primary'); await p.waitForSelector('.cap-ep [data-act="smart"]'); await p.waitForTimeout(1500);
  const t0 = Date.now(); await p.click('.cap-ep [data-act="smart"]');
  await p.waitForFunction(() => ['saved', 'failed'].includes(document.querySelector('.cap-ep')?.dataset.state), null, { timeout: 900000 }).catch(() => undefined);
  console.log(`CAP3 REAL pick: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const items = (await lib(p)).episodes[0].batches.flatMap((b) => b.items); const WORK = path.join(TMP, 'kurokawa-capture-work');
  ok('cap3 real: auto-save off — nothing written outside the working storage', !walk(dest).filter((f) => !f.endsWith('/')).length && !walk(saveDir).filter((f) => !f.endsWith('/')).length && items.length >= 9 && items.every((x) => x.work && x.path.startsWith(WORK + '/') && fs.existsSync(x.path)), { dest: walk(dest).length, n: items.length });
  await p.click('.cap-ep [data-act="results"]'); await p.waitForSelector('.cap-results [data-act="save-all"]');
  if (CAP3_SHOTS) { await p.waitForTimeout(1500); await p.screenshot({ path: path.join(CAP3_SHOTS, 'CAP3-real-results-pc-en.png') }); }
  await p.click('.cap-results [data-act="save-all"]'); await p.waitForTimeout(3000);
  const saved = walk(saveDir).filter((f) => /\.jpg$/.test(f));
  ok('cap3 real: «Save all» — every result in the folder once', saved.length === items.length && !saved.some((f) => / \(1\)\./.test(f)), saved.map((f) => path.basename(f)));
  await p.click('.cap-results [data-sw="autosave"]'); await p.click('.cap-ep [data-act="smart"]'); await p.waitForTimeout(1000);
  await p.waitForFunction(() => document.querySelector('.cap-ep')?.dataset.state === 'saved' && !document.querySelector('.cap-queue:not([hidden])'), null, { timeout: 900000 }).catch(() => undefined);
  ok('cap3 real: auto-save on — the run goes to the chosen folder as before', walk(dest).filter((f) => /\.jpg$/.test(f)).length >= 8, walk(dest).length);
  ok('cap3 real: no page errors', !errors.length, errors);
  await ctx.close();
}

web.listen(0, '127.0.0.1', async () => {
  const port = web.address().port; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const only = process.env.CAP_ONLY || ''; // (pc, phone, download or real: one part alone, when looking into it)
    for (const lang of LANGS) { if (only === 'cap2real' || only === 'cap3real') break; if (!only || only === 'cap2') { await cap2(br, port, lang, 'pc'); await cap2(br, port, lang, 'phone'); } if (!only || only === 'pc') await run(br, port, lang, 'pc'); if (!only || only === 'phone') await run(br, port, lang, 'phone'); if (!only || only === 'download') await download(br, port, lang); if (!only || only === 'cap3') { await cap3(br, port, lang, 'pc'); await cap3(br, port, lang, 'phone'); } if (!only || only === 'cap3b') { await cap3b(br, port, lang, 'pc'); await cap3b(br, port, lang, 'phone'); } }
    if (!only || only === 'real') await real(br, port);
    if (only === 'cap2real') await cap2real(br, port);
    if (only === 'cap3real') await cap3real(br, port);
  } catch (e) { ok('walk ran to its end', false, String(e && e.stack || e)); }
  await br.close(); web.close(); for (const pr of procs.values()) pr.kill('SIGKILL'); fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(fails ? `capturesection: ${fails} FAILED, ${passes} passed` : `capturesection: all ${passes} passed`); process.exit(fails ? 1 : 0);
});
