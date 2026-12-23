// node tests/captureeditor.cjs [en|ar]: the Capture editor, its clips and the player's floating A|B marker, end to end on
// a made-up clip (scenes of ffmpeg's own test sources, a hard cut every 3 s, a made-up Arabic line in a font that is not
// there, a made-up font attached), at a computer's width (the shell's bridge faked — its clip job planned by the page's
// twin of the Rust planner, src/capture/clipPlan.ts, so the argument plan is the one the shell builds) and a phone's
// (the plugin faked); both fakes run this machine's real ffmpeg on files in a temporary folder only.
// Checked: the marker shown on a computer and hidden on a phone until switched on; A then B (and I / O) make segments,
// shown on the seek bar, kept per file, seen by the editor («Open in editor»); the editor's three columns (a computer)
// or stacked layout (a phone); a dragged edge snapping to a cut; split at the playhead; delete; rename; export of each
// output — MP4 burned in (`ass=…:shaping=complex` with its fonts folder, the Arabic line's missing font given Uthman
// Taha Naskh, the hardware encoder the pack lists tried first and x264 after it fails), MKV kept as a track (a stream
// copy when nothing changes), GIF (the engine's GIF encoder), stills; joined segments; the phone without burn-in,
// its MP4 made with software encoders; a cancelled export leaving nothing; the clips in the results and the gallery's
// «Clips»; nothing past the screen's edges, targets of 40 px, no yellow. KR_REAL_VIDEO=<episode> adds a burned-in
// Arabic line from it with its fonts kept away (so Uthman is used) — a still of it goes to CAP_SHOTS only.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync, spawn } = require('node:child_process');
const esbuild = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const LANGS = process.argv[2] ? [process.argv[2]] : ['en', 'ar'];
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kt-caped-'))); const MEDIA = path.join(ROOT, 'media'), TMP = path.join(ROOT, 'tmp'), OUT = path.join(ROOT, 'out');
for (const d of [MEDIA, TMP, OUT]) fs.mkdirSync(d, { recursive: true });
const SHOTS = process.env.CAP_SHOTS || ''; const VIDEO = process.env.CAP_VIDEO || ''; const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, (REAL ? 1500 : 900) * 1000).unref();
const tw = (() => { const o = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/capture/clipPlan.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', o.outputFiles[0].text)(m, m.exports = {}); return m.exports; })();

// The made-up clip: eight 3 s scenes (a hard cut every 3 s), a tone, a made-up ASS track (an Arabic line in a font that
// is not there, a Latin line in the attached made-up font) and that font attached; its WebM twin is what the page's
// <video> plays (this browser cannot play Matroska with subtitles and attachments).
const ASS = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 640', 'PlayResY: 360', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Made-up Missing Arabic,44,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,10,10,24,1',
  'Style: Latin,Inter,30,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,8,10,10,20,1', '', '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:03.20,0:00:07.40,Default,,0,0,0,,أهلًا بك، هذا سطرٌ للتجربة', 'Dialogue: 0,0:00:12.00,0:00:14.00,Latin,,0,0,0,,A made-up line'].join('\n');
const C1 = path.join(MEDIA, 'Made-up Show - 01.mkv');
try {
  const srcs = ['testsrc2=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=30', 'life=size=640x360:rate=25:mold=10:ratio=0.5', 'testsrc=size=640x360:rate=25', 'cellauto=size=640x360:rate=25:rule=110', 'mptestsrc=rate=25', 'cellauto=size=640x360:rate=25:rule=90', 'life=size=640x360:rate=25:mold=4:ratio=0.3:seed=7'];
  const args = ['-loglevel', 'error', '-y']; srcs.forEach((s) => args.push('-f', 'lavfi', '-t', '3', '-i', s)); args.push('-f', 'lavfi', '-i', 'sine=f=330:d=24');
  fs.writeFileSync(path.join(TMP, 'made-up.ass'), ASS); args.push('-i', path.join(TMP, 'made-up.ass'));
  args.push('-filter_complex', srcs.map((_, i) => `[${i}:v]scale=640:360,format=yuv420p,setsar=1,fps=25[v${i}]`).join(';') + ';' + srcs.map((_, i) => `[v${i}]`).join('') + `concat=n=${srcs.length}:v=1:a=0[o]`);
  const webm = C1.replace(/\.mkv$/, '.webm');
  execFileSync('ffmpeg', [...args, '-map', '[o]', '-map', '8:a', '-c:v', 'libvpx', '-b:v', '800k', '-g', '25', '-c:a', 'libopus', '-shortest', webm]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', webm, '-i', path.join(TMP, 'made-up.ass'), '-attach', path.join(__dirname, '..', 'src/assets/fonts/Inter.woff2'), '-metadata:s:t', 'mimetype=font/woff2', '-map', '0', '-map', '1', '-c', 'copy', '-c:s', 'ass', C1]);
} catch (e) { if (process.env.KT_REQUIRE_FFMPEG) { console.log('FAIL ffmpeg is required here (KT_REQUIRE_FFMPEG)', String(e).slice(0, 200)); process.exit(1); } console.log('ffmpeg not available - captureeditor skipped'); process.exit(0); }
const ENCODERS = (() => { try { return tw.parseEncoders(execFileSync('ffmpeg', ['-hide_banner', '-encoders']).toString()); } catch { return []; } })();

/* ---- the node side of both fakes: only inside ROOT (and the real episode, read-only, when asked) ---- */
const inside = (p) => typeof p === 'string' && (p === REAL || path.resolve(p).startsWith(ROOT + path.sep) || path.resolve(p) === ROOT);
const guard = (p) => { if (!inside(p)) throw new Error(`outside the test folder: ${p}`); return p; };
const procs = new Map(); let slow = 0; const burns = []; const cancelled = new Set(); let dropAttach = false;
const ffRun = (id, args) => new Promise((res) => { const p = spawn('ffmpeg', args.filter((a) => a !== '-progress' && a !== 'pipe:1' && a !== '-nostats'), { stdio: ['ignore', 'ignore', 'pipe'] }); procs.set(id, p); let log = ''; p.stderr.on('data', (d) => { log += d; if (log.length > 20000) log = log.slice(-20000); }); p.on('close', (code, sig) => { procs.delete(id); res({ code: sig ? 255 : code ?? 1, log }); }); });
const node = {
  async ffmpeg({ id, args }) { for (const a of args) if (/^\//.test(a) && !inside(a)) return { code: 1, log: `refused path ${a}` }; if (slow) await new Promise((r) => setTimeout(r, slow)); return ffRun(id, args); },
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
  // The shell's clip job (vtburn.rs), done here with the page's twin of its planner: fonts folder, Arabic fallback,
  // the encoders this ffmpeg lists tried in turn (a hardware one listed fails here and the next is used), .kt-part.
  async burn(o) {
    const id = o.id; cancelled.delete(id); const work = path.join(TMP, `kt-burn-${id}`); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
    const rec = { o, attempts: [], ass: '', fonts: [] }; burns.push(rec);
    try {
      const q = { input: guard(o.input), out: guard(o.out), a: o.a, b: o.b, output: o.output, shape: o.shape, cropPos: o.cropPos, srcW: o.srcW, srcH: o.srcH, res: o.res, quality: o.quality, mute: !!o.mute, subs: o.subs, softTrack: o.softTrack, softText: o.softText, copy: !!o.copy, gifFps: o.gifFps, gifWidth: o.gifWidth };
      if (q.subs === 'burn') {
        const fd = path.join(work, 'fonts'); fs.mkdirSync(fd); const have = [];
        const pr = JSON.parse(node.ffprobe({ path: q.input })); const att = (pr.streams || []).filter((s) => s.codec_type === 'attachment');
        if (att.length && !dropAttach) { const a = ['-y', '-hide_banner', '-nostdin', '-v', 'error']; for (const s of att) a.push(`-dump_attachment:${s.index}`, path.join(fd, s.tags.filename)); a.push('-i', q.input); await ffRun(`${id}-fonts`, a); }
        for (const f of o.fonts || []) fs.copyFileSync(guard(f), path.join(fd, path.basename(f)));
        if (o.fallbackFont) { fs.copyFileSync(guard(o.fallbackFont), path.join(fd, `KT-Uthman${path.extname(o.fallbackFont) || '.ttf'}`)); rec.fallbackMagic = fs.readFileSync(guard(o.fallbackFont)).subarray(0, 4).toString('latin1'); have.push(tw.FALLBACK_FAMILY); }
        for (const n of fs.readdirSync(fd)) have.push(n.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '));
        rec.fonts = fs.readdirSync(fd); const fixed = tw.assDefaultFont(o.assText || '', have); rec.ass = fixed.ass; rec.changed = fixed.changed;
        fs.writeFileSync(path.join(work, 'clip.ass'), fixed.ass); q.ass = path.join(work, 'clip.ass'); q.fontsDir = fd;
      }
      const part = `${q.out}.kt-part`; const segs = (o.join && o.segments?.length > 1) ? o.segments : [{ a: q.a, b: q.b }]; const parts = []; let used = '';
      for (let k = 0; k < segs.length; k++) {
        const one = { ...q, a: segs[k].a, b: segs[k].b, out: segs.length > 1 ? path.join(work, `part-${k}.${q.output === 'mkv' ? 'mkv' : 'mp4'}`) : part };
        let done = false; let log = '';
        for (const [enc, args] of tw.clipAttempts(one, ENCODERS, false)) {
          if (used && enc !== used) continue; if (cancelled.has(id)) break; if (slow) await new Promise((r) => setTimeout(r, slow));
          rec.attempts.push({ enc, args }); const r = await ffRun(id, args); log = r.log; if (r.code === 0) { used = enc; done = true; break; } fs.rmSync(one.out, { force: true });
        }
        if (!done) { fs.rmSync(part, { force: true }); return cancelled.has(id) ? { code: 255, cancelled: true, log: 'cancelled' } : { code: 1, log: log.split('\n').slice(-3).join(' ') }; }
        parts.push(one.out);
      }
      if (segs.length > 1) { fs.writeFileSync(path.join(work, 'parts.txt'), tw.concatList(parts)); const r = await ffRun(id, tw.concatArgs(path.join(work, 'parts.txt'), part, q.output)); if (r.code !== 0) return { code: 1, log: 'concat' }; }
      if (fs.existsSync(q.out)) { fs.rmSync(part, { force: true }); return { code: 1, log: 'exists' }; }
      fs.renameSync(part, q.out); rec.encoder = used; return { code: 0, log: '', encoder: used, args: rec.attempts[rec.attempts.length - 1].args, out: q.out, tried: rec.attempts.map((x) => x.enc) };
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  },
  burnCancel({ id }) { cancelled.add(id); const p = procs.get(id); if (p) p.kill('SIGINT'); return null; },
  burnEncoders() { return { listed: ENCODERS, order: tw.encoderOrder(ENCODERS, false) }; },
};
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif' };
const web = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
  let f = p === '/file' ? u.searchParams.get('p') : p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  // (The page's <video> is given the WebM twin of a Matroska clip — the stand-in this browser can play.)
  if (f && /\.mkv$/.test(f) && f.startsWith(MEDIA) && fs.existsSync(f.replace(/\.mkv$/, '.webm'))) f = f.replace(/\.mkv$/, '.webm');
  if (!f || (p === '/file' && !inside(f)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  // (Ranges served, so the <video> can seek.)
  const size = fs.statSync(f).size; const type = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream'; const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) { const st = m[1] ? Number(m[1]) : 0; const en = m[2] ? Math.min(size - 1, Number(m[2])) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${st}-${en}/${size}`, 'accept-ranges': 'bytes', 'content-length': en - st + 1, 'cache-control': 'no-store' }); fs.createReadStream(f, { start: st, end: en }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res);
});

/* ---- the two made-up hosts (run in the page) ---- */
const PHONE = ([lang, port, out, section, player]) => {
  const call = (op, o) => window.__node(op, o);
  window.__ls = {}; window.__emit = (ev, data) => { for (const f of window.__ls[ev] || []) f(data); };
  const api = {
    addListener: async (ev, fn) => { (window.__ls[ev] ||= []).push(fn); return { remove() { window.__ls[ev] = (window.__ls[ev] || []).filter((x) => x !== fn); } }; },
    list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: out }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/file?p=${encodeURIComponent(o.path)}` }),
    packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '7', size: 1 }, mpv: { version: null, size: 0 } }),
    ffmpeg: (o) => call('ffmpeg', o), ffmpegCancel: (o) => call('ffmpegCancel', o), ffprobe: async (o) => ({ json: await call('ffprobe', o) }),
    writeTemp: async (o) => ({ path: await call('writeTemp', o) }), writeTempBytes: async (o) => ({ path: await call('writeTempBytes', o) }),
    uriRead: async (o) => { const b64 = await call('read', o); return { b64, size: atob(b64).length, whole: true }; }, uriWrite: (o) => call('write', o), deletePath: (o) => call('remove', o),
    filesMkdir: (o) => call('mkdir', o), filesRename: (o) => call('rename', o), filesList: async (o) => ({ items: await call('list', o) }), filesStat: (o) => call('stat', o),
    pickDir: async () => ({ dir: out }), clipsDir: async () => ({ dir: `${out}/Movies/KUROKAWACLIPS` }), openWith: async (o) => { window.__opened = o; }, mediaScan: async () => ({}),
    pickFile: async () => ({ paths: window.__pick || [] }), shareFiles: async (o) => { window.__shared = o; },
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
  try { localStorage.setItem('kr.lang', lang); if (!sessionStorage.getItem('cap-init')) { sessionStorage.setItem('cap-init', '1'); localStorage.removeItem('kt.capture.lib'); localStorage.removeItem('kt.capture.segs'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], navOrder: ['downloads'], playerWith: 'app', capture: { presets: [], section } })); localStorage.setItem('kt.player', JSON.stringify(player)); } } catch { /* blank */ }
};
const PC = ([lang, port, out, section, player]) => {
  const call = (op, o) => window.__node(op, o);
  const ab = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
  const api = {
    platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (fn) => { setTimeout(() => fn([]), 50); return () => {}; }, freeSpace: async () => 5e11,
    fileUrl: async (p) => `http://127.0.0.1:${port}/file?p=${encodeURIComponent(p)}`,
    ffmpeg: (o) => call('ffmpeg', o), ffmpegCancel: (id) => call('ffmpegCancel', { id }), ffprobe: async (p) => JSON.parse(await call('ffprobe', { path: p })), ffmpegAvailable: async () => ({ ok: true, path: 'ffmpeg' }), onFfmpegProgress: () => () => {},
    burn: (o) => call('burn', o), burnCancel: (id) => call('burnCancel', { id }), burnEncoders: () => call('burnEncoders', {}),
    writeTemp: (name, text) => call('writeTemp', { name, text }), writeTempBytes: (o) => call('writeTempBytes', o), writeBytes: (o) => call('write', o), readFile: async (p) => ab(await call('read', { path: p })), removeFile: (p) => call('remove', { path: p }), deletePath: (p) => call('remove', { path: p }),
    filesMkdir: (o) => call('mkdir', o), filesRename: (o) => call('rename', o), filesStat: (o) => call('stat', o), listDir: async (p) => ({ entries: await call('list', { path: p }) }), openPath: async (p) => { window.__opened = p; }, defaultDir: async () => out, pickDir: async () => out,
    pickFile: async () => window.__pick || [],
  };
  window.kurokawaTools = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
  try { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); if (!sessionStorage.getItem('cap-init')) { sessionStorage.setItem('cap-init', '1'); localStorage.removeItem('kt.capture.lib'); localStorage.removeItem('kt.capture.segs'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], playerWith: 'app', extPlayers: { desktop: { torrent: 'app', online: 'app', http: 'app', local: 'app' } }, capture: { presets: [], section } })); localStorage.setItem('kt.player', JSON.stringify(player)); } } catch { /* blank */ }
  document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('pc'));
};
const RECIPE = (dest) => ({ mode: 'pick', allDistinct: true, stills: true, grid: false, gifs: false, count: 3, gifCount: 2, skipRanges: false, dropDupes: true, rejectBad: true, random: false, subs: 'off', format: 'png', quality: 92, width: 0, naming: { preset: 'file', includeTime: true, custom: '' }, folder: { make: false, mode: 'episode', custom: '' }, dest, grid_: { cols: 2, rows: 0, maxRows: 8, gap: 8, margin: 16, background: '#101418', radius: 8, labels: true, labelPos: 'bl', labelSize: 14, header: false, palette: false, width: 960, format: 'jpg', quality: 85 }, gif: { minLen: 1, maxLen: 3, byLine: false, width: 320, fps: 10 } });

const until = async (p, fn, arg, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false);
const segsIn = (p) => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('kt.capture.segs') || '{"files":[]}').files.flatMap((f) => f.segs); } catch { return []; } });
const libOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('kt.capture.lib') || '{"episodes":[]}'));
const dims = (f) => { const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(','); return { w: Number(o[0]), h: Number(o[1]) }; };
const streams = (f) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f]).toString().trim().split('\n');
const lenOf = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d).flatMap((n) => { const p = path.join(d, n); return fs.statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
async function fit(p, label) {
  const r = await p.evaluate(() => {
    const vw = innerWidth; const box = document.querySelector('.cap-view'); if (!box) return { none: true };
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden], details:not([open]) > :not(summary)'); };
    const sheets = document.querySelectorAll('.sheet'); const scope = sheets.length ? sheets[sheets.length - 1] : box;
    const els = [...scope.querySelectorAll('button, input:not([type=checkbox]), .pick-btn, summary')].filter(vis).filter((e) => !e.closest('.cap-ed-tl'));
    const out = els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > vw + 1; }).map((e) => (e.textContent || e.getAttribute('aria-label') || '').slice(0, 30));
    const small = els.filter((e) => { const r = e.getBoundingClientRect(); return (r.height < 39.5 || r.width < 39.5) && !e.closest('.bottom-nav, .nav-rail'); }).map((e) => `${(e.textContent || e.getAttribute('aria-label') || e.className).slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
    const over = []; for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { if (els[i].contains(els[j]) || els[j].contains(els[i])) continue; if (!!els[i].closest('.topbar') !== !!els[j].closest('.topbar')) continue; const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect(); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) over.push(`${(els[i].textContent || els[i].getAttribute('aria-label')).slice(0, 20)} / ${(els[j].textContent || els[j].getAttribute('aria-label')).slice(0, 20)}`); }
    const yellow = [...document.querySelectorAll('.cap-view *, .sheet *')].some((e) => { const c = getComputedStyle(e).backgroundColor; const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); return r > 180 && g > 120 && b < 90 && r - b > 120; });
    return { out, small, over: over.slice(0, 5), yellow, hscroll: document.documentElement.scrollWidth > vw + 1 };
  });
  if (r.none) { ok(`${label}: the section is shown`, false); return; }
  ok(`${label}: nothing past the screen's edges`, !r.out.length && !r.hscroll, r.out);
  ok(`${label}: targets at least 40 px`, !r.small.length, r.small);
  ok(`${label}: no overlapping controls`, !r.over.length, r.over);
  ok(`${label}: no yellow, amber or orange`, !r.yellow);
}
const shot2 = async (p, name) => { if (!SHOTS) return; await until(p, () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming?.().iterations === Infinity), null, 3000); await p.screenshot({ path: path.join(SHOTS, `GIF2-${name}.png`) }); };
const shot = async (p, name) => { if (!SHOTS) return; await until(p, () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming?.().iterations === Infinity), null, 3000); await p.screenshot({ path: path.join(SHOTS, `CP3-${name}.png`) }); };
const seekVideo = (p, sel, t) => p.evaluate(([s, x]) => new Promise((res) => { const v = document.querySelector(s); v.pause(); const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = x; setTimeout(res, 3000); }), [sel, t]);
const pickSeg = async (p, name, v) => { await p.click(`.cap-ed-export [data-seg="${name}"] [data-v="${v}"]`); };
const waitJob = (p, ms = 120000) => until(p, () => ['done', 'failed'].includes(document.querySelector('.cap-ed-queue')?.dataset.state) && !document.querySelector('.cap-ed-queue [data-act="cancel-export"]'), null, ms);

async function run(br, port, lang, kind) {
  const W = kind === 'pc' ? 1280 : 360, H = 800; const L = `${kind} ${lang}`; const pc = kind === 'pc';
  const out = path.join(OUT, `${kind}-${lang}`); fs.mkdirSync(out, { recursive: true });
  const rec = VIDEO && pc && lang === 'en' ? { recordVideo: { dir: VIDEO, size: { width: W, height: H } } } : {};
  const ctx = await br.newContext(pc ? { viewport: { width: W, height: H }, colorScheme: 'dark', ...rec } : { viewport: { width: W, height: H }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
  if (process.env.CAP_DEBUG) p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.text().slice(0, 300)); });
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  await p.addInitScript(pc ? PC : PHONE, [lang, port, out, { auto: false, side: false, keep: true, recipe: RECIPE(out) }, { controlsTimeout: 30 }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  ok(`${L}: Library | Gallery | Editor`, (await p.$$eval('.cap-tabs [data-tab]', (e) => e.map((x) => x.dataset.tab).join())) === 'episodes,gallery,editor');

  // ---- the player: the floating A|B marker
  const play = () => p.evaluate(([u, f]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Made-up Show - 01.mkv', path: f } })), [`http://127.0.0.1:${port}/file?p=${encodeURIComponent(C1)}`, C1]);
  await play(); await p.waitForSelector('.kt-player .kt-video', { timeout: 20000 }); await until(p, () => document.querySelector('.kt-video').readyState >= 1, null, 20000);
  const pillShown = await p.evaluate(() => { const e = document.querySelector('.kt-abpill'); return !!e && !e.hidden; });
  ok(`${L}: the A|B marker ${pc ? 'shown on a computer by default' : 'hidden on a phone until switched on'}`, pc ? pillShown : !pillShown);
  if (!pc) {
    await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.kt-player'), null, 5000);
    await p.evaluate(() => { const x = JSON.parse(localStorage.getItem('kt.player') || '{}'); x.abMarker = 'on'; localStorage.setItem('kt.player', JSON.stringify(x)); });
    await p.reload(); await p.waitForSelector('.cap-view'); await play(); await p.waitForSelector('.kt-player .kt-video'); await until(p, () => document.querySelector('.kt-video').readyState >= 1, null, 20000);
    ok(`${L}: switched on, the marker is shown (bigger targets)`, await p.evaluate(() => { const e = document.querySelector('.kt-abpill'); return !!e && !e.hidden && e.querySelector('.kt-ab-a').getBoundingClientRect().width >= 48; }));
  }
  await seekVideo(p, '.kt-video', 3.1); await p.click('.kt-abpill .kt-ab-b');
  ok(`${L}: B before A does nothing`, (await segsIn(p)).length === 0);
  await p.click('.kt-abpill .kt-ab-a'); await seekVideo(p, '.kt-video', 2.9); await p.click('.kt-abpill .kt-ab-a');
  ok(`${L}: A pending shown on the pill`, await p.evaluate(() => document.querySelector('.kt-abpill').classList.contains('pending')));
  await seekVideo(p, '.kt-video', 7.6); await p.click('.kt-abpill .kt-ab-b');
  let ss = await segsIn(p);
  ok(`${L}: A, A again (moves the start), then B → one segment 2.9–7.6`, ss.length === 1 && Math.abs(ss[0].a - 2.9) < 0.15 && Math.abs(ss[0].b - 7.6) < 0.15, ss);
  ok(`${L}: the segment shown on the seek bar, its card offered`, (await p.$$('.kt-seek .kt-segr')).length === 1 && !!(await p.$('.kt-abdone [data-act="open-editor"]')) && !!(await p.$('.kt-abdone [data-act="save-clip"]')));
  if (pc) {
    await seekVideo(p, '.kt-video', 12.0); await p.keyboard.press('i'); await seekVideo(p, '.kt-video', 14.5); await p.keyboard.press('o');
  } else { await seekVideo(p, '.kt-video', 12.0); await p.click('.kt-abpill .kt-ab-a'); await seekVideo(p, '.kt-video', 14.5); await p.click('.kt-abpill .kt-ab-b'); }
  ss = await segsIn(p); ok(`${L}: a second segment (${pc ? 'keys I and O' : 'the pill'}), both on the bar`, ss.length === 2 && (await p.$$('.kt-seek .kt-segr')).length === 2, ss);
  await shot(p, `player-ab-${kind}-${lang}`);
  // The clip sheet trims the segments.
  await p.click('.kt-abdone [data-act="save-clip"]'); await p.waitForSelector('.sheet .cut-segs');
  ok(`${L}: «Save clip» opens the trimmer on that segment (the file's segments as chips)`, (await p.$$('.sheet .cut-segs .chip')).length === 2 && !!(await p.$('.sheet .cut-segs .chip.on')));
  await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.sheet .cut-segs'), null, 5000);
  // «Open in editor»: the player closes, the editor opens on the episode with its segments.
  await seekVideo(p, '.kt-video', 17); await p.click('.kt-abpill .kt-ab-a'); await seekVideo(p, '.kt-video', 19.5); await p.click('.kt-abpill .kt-ab-b');
  await p.click('.kt-abdone [data-act="open-editor"]');
  await p.waitForSelector('.cap-ed', { timeout: 20000 }); await until(p, () => document.querySelectorAll('.cap-ed-seg').length === 3, null, 15000);
  ok(`${L}: «Open in editor» → the editor on that episode, its three segments in the lane`, (await p.$$('.cap-ed-seg')).length === 3 && !(await p.$('.kt-player')));
  ok(`${L}: ${pc ? 'three columns' : 'stacked, export in a sheet'}`, pc ? !!(await p.$('.cap-ed.pc .cap-ed-left')) && !!(await p.$('.cap-ed.pc .cap-ed-side .cap-ed-export')) : !!(await p.$('.cap-ed.phone [data-act="open-export"]')) && !(await p.$('.cap-ed-left')));
  const scanned = await until(p, () => document.querySelectorAll('.cap-ed-scene').length >= 6, null, 90000);
  ok(`${L}: the scene strip from the scan`, scanned, await p.$$eval('.cap-ed-scene', (e) => e.length));
  await until(p, () => document.querySelector('.cap-ed-video')?.readyState >= 1, null, 15000);
  await shot(p, `editor-${kind}-${lang}`); await fit(p, `${L} editor`);

  // Drag the first segment's end near the 9 s cut: it snaps there.
  await p.evaluate(() => document.querySelector('.cap-ed-tl').scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = await p.$eval('.cap-ed-inner', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, w: r.width }; });
  const dur = await p.evaluate(() => document.querySelector('.cap-ed-video').duration || 24);
  const hb = await p.locator('.cap-ed-seg').first().locator('.cap-ed-h.b').boundingBox();
  await p.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await p.mouse.down(); await p.mouse.move(box.x + (8.97 / dur) * box.w, hb.y + hb.height / 2, { steps: 6 }); await p.mouse.up();
  ss = await segsIn(p); const cuts = await p.evaluate(() => [...document.querySelectorAll('.cap-ed-scene')].map((e) => e.style.left));
  // (Let go at 8.97 s: it lands on the scan's cut at the 9 s scene change — the scan's own time for it, sampled at 3 a second.)
  ok(`${L}: an edge dragged near a cut snaps to it`, Math.abs(ss[0].b - 9) < 0.2 && Math.abs(ss[0].b - 8.97) > 0.02, { b: ss[0].b, cuts: cuts.length });
  // Split at the playhead (13 s), delete the last, rename the first.
  await p.mouse.click(box.x + (13 / dur) * box.w, (await p.locator('.cap-ed-strip').boundingBox()).y + 5);
  await p.click('[data-act="split"]'); ss = await segsIn(p);
  ok(`${L}: split at the playhead → four segments, one ending and one starting at 13 s`, ss.length === 4 && ss.some((s) => Math.abs(s.b - 13) < 0.1) && ss.some((s) => Math.abs(s.a - 13) < 0.1), ss);
  await p.locator('.cap-ed-row').last().locator('.icon-btn').last().click(); ss = await segsIn(p);
  ok(`${L}: delete → three`, ss.length === 3);
  await p.locator('.cap-ed-row').first().locator('.icon-btn').first().click(); await p.fill('.sheet input.cap-text', 'Opening line'); await p.click('[data-act="rename-ok"]');
  ok(`${L}: rename`, (await segsIn(p))[0].name === 'Opening line' && /Opening line/.test(await p.$eval('.cap-ed-row', (e) => e.textContent)));

  // ---- export
  const exportPanel = async () => { if (!pc && !(await p.$('.sheet .cap-ed-export'))) { await p.click('[data-act="open-export"]'); await p.waitForSelector('.sheet .cap-ed-export'); } };
  const closePanel = async () => { if (!pc) { await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.sheet .cap-ed-export'), null, 5000); } };
  const only = async (n) => { const k = (await p.$$('.cap-ed-row')).length; for (let i = 0; i < k; i++) { const b = p.locator('.cap-ed-row').nth(i).locator('.cap-ed-pick'); const on = (await b.getAttribute('aria-pressed')) === 'true'; if (on !== (i === n)) await b.click(); } };
  const doExport = async () => { await p.click('[data-act="export"]'); return waitJob(p); };
  const clipsDir = pc ? out : path.join(out, 'Movies/KUROKAWACLIPS');
  await only(0); await exportPanel();
  ok(`${L}: outputs MP4 / MKV / GIF / stills / grid`, (await p.$$eval('.cap-ed-export [data-seg="output"] [data-v]', (e) => e.map((x) => x.dataset.v).join())) === 'mp4,mkv,gif,stills,grid');
  const subsOpts = await p.$$eval('.cap-ed-export [data-seg="subs"] [data-v]', (e) => e.map((x) => x.dataset.v).join());
  ok(`${L}: subtitles ${pc ? 'none / soft / burned in' : 'none / soft — no burn-in on a phone'}`, subsOpts === (pc ? 'none,soft,burn' : 'none,soft'), subsOpts);
  await shot(p, `export-${kind}-${lang}`); await fit(p, `${L} export panel`);
  if (pc) {
    // MP4 burned in, 9:16 from the middle, «Smaller».
    await pickSeg(p, 'output', 'mp4'); await pickSeg(p, 'subs', 'burn'); await pickSeg(p, 'shape', '9:16'); await pickSeg(p, 'quality', 'small');
    ok(`${L}: a shape reveals «Cut from»; a burn says it re-encodes`, !!(await p.$('.cap-ed-export [data-seg="croppos"]')) && !!(await p.$('.cap-ed-export [data-note="reencode"]')));
    burns.length = 0; const done = await doExport();
    const b = burns[0]; const files = walk(clipsDir).filter((f) => /\.mp4$/.test(f));
    ok(`${L}: MP4 burned in: saved`, done && files.length === 1, { done, files, err: await p.$eval('.cap-ed-queue', (e) => e.textContent).catch(() => '') });
    const args = b ? b.attempts[b.attempts.length - 1].args : []; const vf = args[args.indexOf('-vf') + 1] || '';
    ok(`${L}: the shell's plan: ass= with complex shaping and the fonts folder at the file's own times, then the 9:16 cut`, /^setpts=PTS\+2\.9\d*\/TB,ass='[^']+clip\.ass':fontsdir='[^']+fonts':shaping=complex,setpts=PTS-STARTPTS,crop=202:360:219:0,format=yuv420p$/.test(vf), vf);
    ok(`${L}: the fonts folder: the video's attached font, the user's none, Uthman`, !!b && b.fonts.includes('Inter.woff2') && b.fonts.includes('KT-Uthman.ttf'), b && b.fonts);
    ok(`${L}: the default font handed to libass is a plain TrueType file (not WOFF/WOFF2)`, !!b && b.fallbackMagic === '\u0000\u0001\u0000\u0000', b && JSON.stringify(b.fallbackMagic));
    ok(`${L}: the Arabic line's missing font given Uthman; the Latin style left as it is`, !!b && /Style: Default,KFGQPC Uthman Taha Naskh,44/.test(b.ass) && /Style: Latin,Inter,30/.test(b.ass), b && b.ass.split('\n').filter((x) => /^Style/.test(x)));
    const listed = tw.encoderOrder(ENCODERS, false);
    ok(`${L}: the encoders tried in turn: ${listed.join(' → ')} (a hardware one listed here cannot run, x264 made it)`, !!b && b.encoder === 'libx264' && b.attempts[0].enc === listed[0], b && b.attempts.map((x) => x.enc));
    const s0 = (await segsIn(p))[0]; if (files[0]) { const d = dims(files[0]); const ln = lenOf(files[0]); ok(`${L}: the clip is 9:16 (202×360, never upscaled), the segment's length, with sound`, d.w === 202 && d.h === 360 && Math.abs(ln - (s0.b - s0.a)) < 0.25 && streams(files[0]).includes('audio'), { d, ln, want: s0.b - s0.a }); }
    if (files[0] && SHOTS && lang === 'en') execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '1.5', '-i', files[0], '-frames:v', '1', path.join(SHOTS, 'CP3-burned-madeup.png')]);
  }
  // MKV kept as a track, nothing changing: a stream copy.
  if (!pc) await exportPanel();
  await pickSeg(p, 'output', 'mkv'); await pickSeg(p, 'subs', 'soft'); if (pc) { await pickSeg(p, 'shape', 'original'); await pickSeg(p, 'quality', 'balanced'); }
  ok(`${L}: nothing changing: «Fast, no re-encode» offered`, !!(await p.$('.cap-ed-export [data-sw="fast"]')));
  await p.check('.cap-ed-export [data-sw="fast"]'); burns.length = 0;
  if (!pc) { await p.click('[data-act="export"]'); } const mkDone = pc ? await doExport() : await waitJob(p);
  const mkvs = walk(clipsDir).filter((f) => /\.mkv$/.test(f));
  ok(`${L}: MKV with the subtitle track and the attached font kept`, mkDone && mkvs.length === 1 && streams(mkvs[0]).includes('subtitle') && streams(mkvs[0]).includes('attachment'), mkvs.map(streams));
  if (pc) ok(`${L}: it was a stream copy (-c copy, begun just after its keyframe)`, !!burns[0] && burns[0].o.copy === true && burns[0].attempts[0].args.includes('copy'), burns[0] && burns[0].attempts.map((x) => x.enc));
  // GIF through the engine's GIF encoder.
  await only(1); await exportPanel(); await pickSeg(p, 'output', 'gif');
  // (GIF2: under GIF its quality and the «Advanced» fold — motion, lossy, fast, loop, frames a second, maximum width —
  // and which engine makes it; no video quality, no sound.)
  const gl = await p.evaluate(() => { const x = document.querySelector('.cap-ed-export'); const q = (s) => !!x.querySelector(s); return { q: [...x.querySelectorAll('[data-seg="gifq"] [data-v]')].map((b) => b.dataset.v).join(), fold: q('[data-fold="gif-advanced"]'), open: x.querySelector('[data-fold="gif-advanced"]')?.open, inFold: ['[data-step="gifmotion"]', '[data-step="giflossy"]', '[data-sw="giffast"]', '[data-seg="gifloop"]', '[data-seg="giffps"]', '[data-seg="gifw"]'].every((s) => !!x.querySelector(`[data-fold="gif-advanced"] ${s}`)), engine: x.querySelector('.gif-engine-line')?.dataset.engine, video: q('[data-seg="quality"]') || q('[data-seg="sound"]') }; });
  ok(`${L}: GIF — Quality Smaller/Balanced/Best and an Advanced fold (motion, lossy, fast, loop, fps, max width), the engine named`, gl.q === 'small,balanced,best' && gl.fold && gl.inFold && gl.engine === 'builtin' && !gl.video, gl);
  await pickSeg(p, 'gifq', 'small'); await p.click('.cap-ed-export [data-fold="gif-advanced"] > summary');
  await p.click('.cap-ed-export [data-step="gifmotion"] button:last-child'); await p.click('.cap-ed-export [data-seg="gifloop"] [data-v="n"]');
  const g2 = await p.evaluate(() => { const x = document.querySelector('.cap-ed-export'); return { open: x.querySelector('[data-fold="gif-advanced"]').open, motion: x.querySelector('[data-step="gifmotion"] output').dataset.v, times: !!x.querySelector('[data-step="gifloopn"]'), q: x.querySelector('[data-seg="gifq"] [aria-pressed="true"]')?.dataset.v, kept: JSON.parse(localStorage.getItem('kt.capture.edspec') || '{}').gifLook }; });
  ok(`${L}: GIF — Smaller chosen and kept; the fold stays open; motion from «Auto» to 10; «Times» shows how many`, g2.open && g2.q === 'small' && g2.motion === '10' && g2.times && g2.kept?.quality === 'small' && g2.kept?.loop === 'n', g2);
  await pickSeg(p, 'gifw', '320');
  await p.$eval('.cap-ed-export [data-seg="gifq"]', (e) => e.scrollIntoView({ block: 'start' })); await shot2(p, `editor-gif-${pc ? 'pc' : 'phone'}-${lang}`);
  if (!pc) await p.click('[data-act="export"]'); const gDone = pc ? await doExport() : await waitJob(p);
  const gifs = walk(clipsDir).filter((f) => /\.gif$/.test(f));
  ok(`${L}: GIF saved (320 wide at most, the Advanced fold's width)`, gDone && gifs.length === 1 && dims(gifs[0]).w <= 320, gifs.map((f) => [path.basename(f), dims(f)]));
  // Two segments joined into one MP4 (a phone: software encoders).
  await p.click('.cap-ed-row:nth-child(1) .cap-ed-pick'); await exportPanel(); await pickSeg(p, 'output', 'mp4'); await pickSeg(p, 'subs', 'none'); await pickSeg(p, 'join', 'join'); if (await p.$('.cap-ed-export [data-sw="fast"]:checked')) await p.uncheck('.cap-ed-export [data-sw="fast"]');
  if (pc) await pickSeg(p, 'shape', '1:1');
  if (!pc) await p.click('[data-act="export"]'); const jDone = pc ? await doExport() : await waitJob(p); const two = (await segsIn(p)).slice(0, 2); const want = two.reduce((t, x) => t + x.b - x.a, 0);
  const mp4s = walk(clipsDir).filter((f) => /\.mp4$/.test(f) && /\+1/.test(f));
  ok(`${L}: two segments joined into one MP4${pc ? ' (1:1)' : ' (software encoder)'}`, jDone && mp4s.length === 1 && Math.abs(lenOf(mp4s[0]) - want) < 0.4 && (!pc || dims(mp4s[0]).w === dims(mp4s[0]).h), mp4s.map((f) => [path.basename(f), lenOf(f)]));
  // Cancel: nothing left behind.
  await exportPanel();
  await pickSeg(p, 'join', 'each'); slow = 9000; /* (longer than a slow machine takes for the picture below: a part finished before the cancel would rightly stay) */ const before = walk(clipsDir).length;
  await p.click('[data-act="export"]');
  await until(p, () => !!document.querySelector('.cap-ed-queue [data-act="cancel-export"]'), null, 15000);
  await shot(p, `queue-${kind}-${lang}`);
  await p.click('.cap-ed-queue [data-act="cancel-export"]'); slow = 0;
  await until(p, () => !document.querySelector('.cap-ed-queue [data-act="cancel-export"]'), null, 30000);
  // (The run's own clean-up finished: the queue line says so — then the folder is read.)
  await until(p, () => !['running', 'paused'].includes(document.querySelector('.cap-ed-queue')?.dataset.state ?? ''), null, 15000);
  const after = walk(clipsDir); ok(`${L}: a cancelled export leaves nothing (no clip, no .kt-part)`, after.length === before && !after.some((f) => /kt-part/.test(f)), after.map((f) => path.basename(f)));
  await closePanel();
  // The clips in the results and the gallery's «Clips».
  const lb = await libOf(p); const items = lb.episodes.flatMap((e) => e.batches.flatMap((b) => b.items));
  ok(`${L}: the clips added to the episode's results`, items.filter((x) => x.kind === 'clip').length === (pc ? 3 : 2) && items.some((x) => x.kind === 'gif'), items.map((x) => x.kind));
  await p.click('.cap-tabs [data-tab="gallery"]'); await p.waitForSelector('.cap-gal-chips [data-kind="clip"]'); await p.click('.cap-gal-chips [data-kind="clip"]');
  ok(`${L}: the gallery's «Clips» filter`, (await p.$$('.cap-gallery .cap-rtile[data-kind="clip"]')).length === (pc ? 3 : 2));
  await shot(p, `gallery-clips-${kind}-${lang}`);
  // Stills from a segment (the engine).
  await p.click('.cap-tabs [data-tab="editor"]'); await p.waitForSelector('.cap-ed-row'); await exportPanel(); await pickSeg(p, 'output', 'stills');
  if (!pc) await p.click('[data-act="export"]'); else await p.click('[data-act="export"]');
  const stDone = await until(p, () => JSON.parse(localStorage.getItem('kt.capture.lib')).episodes[0].batches.some((b) => b.items.some((x) => x.kind === 'still')), null, 90000);
  ok(`${L}: stills from the segments (the engine)`, stDone);
  await closePanel();
  ok(`${L}: no page errors`, !errors.length, errors);
  const vid = p.video(); await ctx.close(); if (vid) console.log('recording:', await vid.path());
}

/** The lent episode: an Arabic line burned in with the video's own fonts kept away — Uthman takes their place. */
async function real(br, port) {
  if (!REAL) { console.log('KR_REAL_VIDEO not set - the real-file part skipped'); return; }
  const tmpAss = path.join(TMP, 'real.ass'); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', REAL, '-map', '0:s:0', '-c:s', 'ass', tmpAss]);
  const toS = (x) => { const [h, m, s] = x.split(':').map(Number); return h * 3600 + m * 60 + s; };
  // (A line with «هذه» when there is one — its final heh is the letter the owner checks — else any Arabic line.)
  const all = fs.readFileSync(tmpAss, 'utf8').split('\n').filter((l) => /^Dialogue:/.test(l)).map((l) => l.split(','));
  const arabic = (x) => toS(x[2]) - toS(x[1]) > 1.5 && /[؀-ۿ]/.test(x.slice(9).join(',').replace(/\{[^}]*\}/g, ''));
  const line = all.find((x) => arabic(x) && /هذه(?![\u0600-\u06FF])/.test(x.slice(9).join(',').replace(/\{[^}]*\}/g, '')) && !/\\t\(/.test(x.slice(9).join(','))) ?? all.find((x) => toS(x[1]) > 400 && arabic(x));
  fs.rmSync(tmpAss, { force: true }); if (!line) { ok('real: an Arabic line found', false); return; }
  const a = toS(line[1]) - 0.4, b = toS(line[1]) + 2.6; const out = path.join(OUT, 'real'); fs.mkdirSync(out, { recursive: true });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  await p.exposeFunction('__node', async (op, o) => { try { return await node[op](o); } catch (e) { throw new Error(String(e.message || e)); } });
  await p.addInitScript(PC, ['en', port, out, { auto: false, side: false, keep: true, recipe: RECIPE(out) }, { controlsTimeout: 30 }]);
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-empty', { timeout: 30000 });
  await p.evaluate(([f, x, y]) => { localStorage.setItem('kt.capture.segs', JSON.stringify({ v: 1, files: [{ key: f, at: 1, segs: [{ id: 'r1', a: x, b: y, from: 'editor' }] }] })); window.__pick = [f]; }, [REAL, a, b]);
  await p.click('.cap-adds .btn.primary'); await p.waitForSelector('.cap-ep'); await p.click('.cap-tabs [data-tab="editor"]'); await p.waitForSelector('.cap-ed-row');
  await pickSeg(p, 'output', 'mp4'); await pickSeg(p, 'subs', 'burn'); await pickSeg(p, 'shape', 'original'); await pickSeg(p, 'res', '720');
  dropAttach = true; burns.length = 0; const t0 = Date.now(); await p.click('[data-act="export"]'); const done = await waitJob(p, 600000); dropAttach = false;
  const f = walk(out).find((x) => /\.mp4$/.test(x)); const bb = burns[0];
  console.log(`REAL burn: ${((Date.now() - t0) / 1000).toFixed(1)} s, line at ${line[1]}, replaced: ${JSON.stringify(bb && bb.changed)}, encoder ${bb && bb.encoder}`);
  ok('real: the burned-in clip made', done && !!f);
  ok('real: the Arabic line\'s font (kept away) given Uthman', !!bb && (bb.changed || []).length > 0 && bb.ass.includes('KFGQPC Uthman Taha Naskh'), bb && bb.changed);
  if (f && SHOTS) execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '1.4', '-i', f, '-frames:v', '1', '-q:v', '3', path.join(SHOTS, 'CP3-real-burn-uthman.jpg')]);
  await ctx.close(); fs.rmSync(out, { recursive: true, force: true });
}

web.listen(0, '127.0.0.1', async () => {
  const port = web.address().port; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const only = process.env.CAP_ONLY || '';
    for (const lang of LANGS) { if (!only || only === 'pc') await run(br, port, lang, 'pc'); if (!only || only === 'phone') await run(br, port, lang, 'phone'); }
    if (!only || only === 'real') await real(br, port);
  } catch (e) { ok('walk ran to its end', false, String(e && e.stack || e)); }
  await br.close(); web.close(); for (const pr of procs.values()) pr.kill('SIGKILL'); fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(fails ? `captureeditor: ${fails} FAILED, ${passes} passed` : `captureeditor: all ${passes} passed`); process.exit(fails ? 1 : 0);
});
