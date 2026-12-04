// node tests/gifaddon.cjs: the High-quality GIF add-on — a separate program from its own pack, run by the app — with a
// FAKE program only (this test writes it: it records its arguments and its working folder, then makes a real GIF with
// the app's own encoder's command harness, tests/native/gifcli.rs, from the PNG frames it was handed). Never the real
// add-on: that one is proven by .github/workflows/pack-gif.yml's self-test and on the owner's machines.
// Checked:
// - the planner's page twin (src/capture/clipPlan.ts pack*) on the table it shares with the shell's Rust
//   (tests/data/gifpack-cases.txt, run there by `rustc --test burnplan.rs`); the ONE flag table equal in burnplan.rs,
//   clipPlan.ts and the workflow's list of flags checked against the program's help;
// - the engine's choice (job.ts autoGif, gifAddon.ts): «Automatic» takes the add-on when it is installed and the
//   built-in encoder when it is not; «Built-in» never the add-on; «Add-on» not installed falls back without failing;
// - a computer (a stub of the shell's kt:gifAddon that follows vtgifpack.rs step by step with the twin's plan and this
//   machine's ffmpeg) and a phone (a stub of the plugin's gifPack that follows KtPlugin.gifPack with the page's own
//   plan): stage 1 writes numbered PNGs into the work folder, stage 2 runs the program there with exactly the flag
//   table's arguments and the frames in order; the GIF is valid (frames, loop block); «frames → GIF» from stills too;
// - the disk: a run that would not fit is refused before anything is written, in words; the frame cap;
// - cancel: the running program's tree ended, the page told «cancelled», the unfinished GIF and the work folder gone;
// - cleanup: the work folder removed after every run;
// - scripts/gifpack.py (the workflow's small steps): made-up frames, a GIF's frame count, the desktop and phone packs
//   with their packpart entries, the merge into a packs file (packs.gif / versions.gif / credits.gif).
// KT_REQUIRE_FFMPEG=1 / KT_REQUIRE_RUSTC=1 make ffmpeg / rustc required (else the test says what it skipped).
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const zlib = require('node:zlib');
const { execFileSync, spawn } = require('node:child_process');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); } };
const has = (cmd, arg) => { try { execFileSync(cmd, [arg], { stdio: 'ignore' }); return true; } catch { return false; } };
const ROOT = path.join(__dirname, '..'); const REPO = path.join(ROOT, '..', '..');
const until = async (fn, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out: ' + what); await new Promise((r) => setImmediate(r)); await new Promise((r) => setTimeout(r, 20)); } };
const bundle = (contents, platform) => esbuild.buildSync({ stdin: { contents, resolveDir: path.join(ROOT, 'src/capture'), loader: 'ts' }, bundle: true, write: false, format: platform === 'node' ? 'cjs' : 'iife', globalName: platform === 'node' ? undefined : 'KT', platform, loader: { '.woff2': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'silent' }).outputFiles[0].text;
const m = { exports: {} }; new Function('module', 'exports', 'require', bundle(`export * from ${JSON.stringify(path.join(ROOT, 'src/capture/clipPlan.ts'))};`, 'node'))(m, m.exports, require); const C = m.exports;

/* ---------- the planner's twin on the shared table, and the one flag table ---------- */
const lines = fs.readFileSync(path.join(__dirname, 'data/gifpack-cases.txt'), 'utf8').split('\n');
const cases = []; let cur = null;
for (const l of lines) {
  if (!l || l.startsWith('#')) continue; const [k, a = '', b = ''] = l.split('\t');
  if (/case$/.test(k)) { cur = { kind: k, name: a, set: {}, frames: [], args: [], extra: [] }; cases.push(cur); }
  else if (k === 'set') cur.set[a] = b; else if (k === 'frame') cur.frames.push(a); else if (k === 'arg') cur.args.push(a); else cur.extra.push([k, a, b]);
}
ok('the shared table: 4 flag cases, video and stills PNG cases, space, progress and work cases', cases.filter((c) => c.kind === 'packcase').length >= 4 && cases.some((c) => c.kind === 'pngcase') && cases.some((c) => c.kind === 'stillcase') && cases.some((c) => c.kind === 'spacecase') && cases.some((c) => c.kind === 'progresscase') && cases.some((c) => c.kind === 'workcase'));
const num = (v) => (v === '' || v === undefined ? undefined : Number(v));
for (const c of cases) {
  const s = c.set;
  if (c.kind === 'packcase') { const got = C.packArgs({ fps: +s.fps, width: +s.width, quality: s.quality, motion: num(s.motion), lossy: num(s.lossy), fast: s.fast === 'true', loop: +s.loop, out: s.out }, c.frames); ok(`flags: ${c.name}`, JSON.stringify(got) === JSON.stringify(c.args), got); }
  if (c.kind === 'pngcase') { const q = { ...s, a: +s.a, b: +s.b, cropPos: +s.cropPos, srcW: +s.srcW, srcH: +s.srcH, gifFps: +s.gifFps, gifWidth: +s.gifWidth, mute: s.mute === 'true', copy: s.copy === 'true' }; const got = C.packPngArgs(C.gifFramesArgs(q, 'pipe:1'), s.dir); ok(`stage 1 (PNG frames): ${c.name}`, JSON.stringify(got) === JSON.stringify(c.args), got); }
  if (c.kind === 'stillcase') { const got = C.packPngArgs(C.imagesFramesArgs(s.list, +s.fps, +s.w, +s.h), s.dir); ok(`stage 1 (stills): ${c.name}`, JSON.stringify(got) === JSON.stringify(c.args), got); }
  if (c.kind === 'spacecase') { const n = C.packFrameCount(+s.len, +s.fps); const need = C.packDiskNeed(+s.w, +s.h, n); const want = Object.fromEntries(c.extra.map((x) => [x[0], x[1]])); ok(`disk: ${c.name}`, String(n) === want.frames && String(need) === want.need && String(C.packFits(+s.free, need)) === want.fits, { n, need }); }
  if (c.kind === 'progresscase') for (const [, line, want] of c.extra) { const p = C.packProgress(line); ok(`progress «${line}»`, (p ? p.join('/') : '-') === want, p); }
  if (c.kind === 'workcase') for (const [, input, want] of c.extra) { const [t, id, out] = input.split('|'); const w = C.packWorkDir(t, id); ok(`work folder «${id}»`, `${w}|${C.packCleanup(w, out).join(',')}` === want); }
}
const rs = fs.readFileSync(path.join(ROOT, 'desktop-tauri/src-tauri/src/burnplan.rs'), 'utf8');
const rsFlags = [...rs.slice(rs.indexOf('pub const PACK_FLAGS'), rs.indexOf('];', rs.indexOf('pub const PACK_FLAGS'))).matchAll(/\("(\w+)", "([-\w]+)"\)/g)].map((x) => [x[1], x[2]]);
ok('one flag table: burnplan.rs PACK_FLAGS = clipPlan.ts PACK_FLAGS, in order', JSON.stringify(rsFlags) === JSON.stringify(Object.entries(C.PACK_FLAGS)), rsFlags);
const wf = fs.readFileSync(path.join(REPO, '.github/workflows/pack-gif.yml'), 'utf8'); const wfFlags = (/GIF_FLAGS: '([^']+)'/.exec(wf) || [])[1]?.split(' ') ?? [];
ok('the workflow checks every flag of the table against the program\'s help', Object.values(C.PACK_FLAGS).every((f) => wfFlags.includes(f === '-o' ? '--output' : f)), wfFlags);
ok('the workflow pins a tag and a commit, and builds from its own source', /GIF_TAG: '\d+\.\d+\.\d+'/.test(wf) && /GIF_COMMIT:/.test(wf) && /git clone --depth 1 --branch "\$GIF_TAG"/.test(wf) && /GNU AFFERO GENERAL PUBLIC LICENSE/.test(wf));
ok('the frame cap is the same on both sides', /PACK_MAX_FRAMES: usize = 1500/.test(rs) && C.PACK_MAX_FRAMES === 1500);

const haveFf = has('ffmpeg', '-version'), haveRustc = has('rustc', '--version');
if (!haveFf || !haveRustc) {
  const need = !haveFf ? 'ffmpeg' : 'rustc';
  if ((need === 'ffmpeg' && process.env.KT_REQUIRE_FFMPEG) || (need === 'rustc' && process.env.KT_REQUIRE_RUSTC)) { console.log(`FAIL ${need} is required here`); process.exit(1); }
  console.log(`${need} not available - the runs with the fake program skipped`); console.log(fails ? `FAILED ${fails} (${passes} passed)` : `all passed (${passes})`); process.exit(fails ? 1 : 0);
}

const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-gifaddon-')); const TMP = path.join(D, 'temp'); fs.mkdirSync(TMP);
const CLI = path.join(D, process.platform === 'win32' ? 'gifcli.exe' : 'gifcli');
execFileSync('rustc', ['--edition', '2021', '-O', path.join(__dirname, 'native/gifcli.rs'), '-o', CLI], { stdio: 'inherit' });
// The FAKE program: records what it was given, then a real GIF from the PNGs (ffmpeg → raw RGBA → the app's encoder).
const RECORD = path.join(D, 'record.jsonl'); const FAKE = path.join(D, 'fake-gif-encoder.js');
fs.writeFileSync(FAKE, `'use strict';
const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process');
const a = process.argv.slice(2); const flag = (k) => { const x = a.find((v) => v.startsWith(k + '=')); return x ? x.slice(k.length + 1) : undefined; };
const oi = a.indexOf('-o'); const out = a[oi + 1]; const frames = a.slice(oi + 2);
fs.appendFileSync(${JSON.stringify(RECORD)}, JSON.stringify({ args: a, cwd: process.cwd(), pid: process.pid, here: fs.readdirSync(process.cwd()).filter((n) => /^frame\\d{6}\\.png$/.test(n)).length }) + '\\n');
if (process.env.FAKE_HANG) { console.log('Frame 1 / ' + frames.length); setInterval(() => {}, 1000); return; }
const fps = flag('--fps'), q = Number(flag('--quality')), rep = Number(flag('--repeat'));
const probe = require('child_process').execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', frames[0]]).toString().trim().split(',');
const ff = spawn('ffmpeg', ['-v', 'error', '-framerate', fps, '-i', 'frame%06d.png', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
const enc = spawn(${JSON.stringify(CLI)}, [probe[0], probe[1], fps, q >= 100 ? 'best' : q <= 70 ? 'smaller' : 'balanced', rep < 0 ? 'once' : String(rep), out], { stdio: ['pipe', 'pipe', 'inherit'] });
ff.stdout.pipe(enc.stdin); let k = 0; ff.stdout.on('data', () => { k++; if (k % 4 === 0) process.stdout.write('Frame ' + Math.min(k, frames.length) + ' / ' + frames.length + '\\r'); });
enc.on('close', (c) => { console.log('Frame ' + frames.length + ' / ' + frames.length); process.exit(c || 0); });
`);
const records = () => (fs.existsSync(RECORD) ? fs.readFileSync(RECORD, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const gifInfo = (b) => { let p = 13; if (b[10] & 0x80) p += 3 * (1 << ((b[10] & 7) + 1)); const o = { loop: null, frames: 0 }; const skip = (q) => { while (b[q]) q += b[q] + 1; return q + 1; };
  while (p < b.length && b[p] !== 0x3b) { if (b[p] === 0x21 && b[p + 1] === 0xff) { if (b.slice(p + 3, p + 14).toString() === 'NETSCAPE2.0') o.loop = b[p + 16] | (b[p + 17] << 8); p = skip(p + 14); } else if (b[p] === 0x21) p = skip(p + 2); else if (b[p] === 0x2c) { o.frames++; let q = p + 10; if (b[p + 9] & 0x80) q += 3 * (1 << ((b[p + 9] & 7) + 1)); p = skip(q + 1); } else break; }
  return o; };

/* ---------- the two hosts' stubs: the shell's kt:gifAddon (as vtgifpack.rs) and the plugin's gifPack (as KtPlugin) ---------- */
const running = new Map(); const cancelled = new Set(); let freeOverride = null; let hang = false; const workSeen = [];
const freeAt = (d) => { if (freeOverride !== null) return freeOverride; try { const s = fs.statfsSync(d); return s.bavail * s.bsize; } catch { return 0; } };
const run = (id, bin, args, cwd, onLine) => new Promise((res) => { const p = spawn(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', env: { ...process.env, ...(hang && bin === process.execPath ? { FAKE_HANG: '1' } : {}) } }); running.set(id, p); let log = ''; const eat = (b) => { const s = String(b); log = (log + s).slice(-20000); for (const l of s.split(/[\r\n]+/)) if (l) onLine?.(l); }; p.stdout.on('data', eat); p.stderr.on('data', eat); p.on('close', (code) => { running.delete(id); res({ code, log }); }); });
const killTree = (p) => { try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { /* gone */ } } };
const progress = [];
async function shellGifAddon(o) {
  const work = C.packWorkDir(TMP, o.id); workSeen.push(work); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true }); cancelled.delete(o.id);
  try {
    let fr;
    if (o.kind === 'stills') { const [w0, h0] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', o.files[0]]).toString().trim().split(',').map(Number); const [w, h] = C.imagesSize(w0, h0, o.maxWidth); const list = path.join(work, 'stills.txt'); fs.writeFileSync(list, C.imagesList(o.files, o.fps)); fr = { args: C.imagesFramesArgs(list, o.fps, w, h), w, h, fps: o.fps, len: o.files.length / o.fps }; }
    else { const q = { input: o.input, out: o.out, a: o.a, b: o.b, output: 'gif', shape: o.shape, cropPos: o.cropPos, srcW: o.srcW, srcH: o.srcH, res: 'keep', quality: o.quality, mute: true, subs: 'none', copy: false, gifFps: o.gifFps, gifWidth: o.gifWidth }; const [w, h] = C.gifFrameSize(q); fr = { args: C.gifFramesArgs(q, 'pipe:1'), w, h, fps: o.gifFps, len: o.b - o.a }; }
    const n = C.packFrameCount(fr.len, fr.fps); if (n > C.PACK_MAX_FRAMES + 1) return { code: 1, log: `frames:${n}:${C.PACK_MAX_FRAMES}` };
    const need = C.packDiskNeed(fr.w, fr.h, n); const free = freeAt(work); if (!C.packFits(free, need)) return { code: 1, log: `space:${need}:${free}` };
    const r1 = await run(o.id, 'ffmpeg', C.packPngArgs(fr.args, work), work); if (cancelled.has(o.id)) return { code: 255, cancelled: true, log: 'cancelled' };
    const frames = fs.readdirSync(work).filter((x) => /^frame.*\.png$/.test(x)).sort(); if (r1.code !== 0 || !frames.length) return { code: 1, log: 'no frame decoded ' + r1.log.slice(-300) };
    const pk = C.packArgs({ fps: fr.fps, width: fr.w, quality: o.quality || 'balanced', motion: o.motion, lossy: o.lossy, fast: !!o.fast, loop: o.loop ?? 0, out: o.out }, frames);
    const r2 = await run(o.id, process.execPath, [FAKE, ...pk], work, (l) => { const p = C.packProgress(l); if (p) progress.push(p); });
    const bytes = fs.existsSync(o.out) ? fs.statSync(o.out).size : 0;
    if (cancelled.has(o.id) || r2.code !== 0 || !bytes) { fs.rmSync(o.out, { force: true }); return cancelled.has(o.id) ? { code: 255, cancelled: true, log: 'cancelled' } : { code: 1, log: r2.log.trim().split('\n').pop() }; }
    return { code: 0, out: o.out, bytes, frames: frames.length, encoder: 'addon' };
  } finally { for (const p of C.packCleanup(work, o.out)) fs.rmSync(p, { recursive: true, force: true }); }
}
async function plugGifPack(o) {
  const work = path.join(TMP, path.basename(C.packWorkDir('/x', o.id))); workSeen.push(work); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true }); cancelled.delete(o.id);
  try {
    if (o.maxFrames && o.count > o.maxFrames + 1) return { code: 1, log: `frames:${o.count}:${o.maxFrames}` };
    const free = freeAt(work); if (free <= 0 || free < o.need) return { code: 1, log: `space:${o.need}:${free}` };
    const r1 = await run(o.id, 'ffmpeg', o.frames.map((x) => (x.startsWith('{work}') ? work + x.slice(6) : x)), work); if (cancelled.has(o.id)) return { code: 255, cancelled: true, log: 'cancelled' };
    const frames = fs.readdirSync(work).filter((x) => /^frame.*\.png$/.test(x)).sort(); if (r1.code !== 0 || !frames.length) return { code: 1, log: 'no frame decoded ' + r1.log.slice(-300) };
    const r2 = await run(o.id, process.execPath, [FAKE, ...o.pack, ...frames], work);
    const bytes = fs.existsSync(o.out) ? fs.statSync(o.out).size : 0;
    if (cancelled.has(o.id) || r2.code !== 0 || !bytes) { fs.rmSync(o.out, { force: true }); return cancelled.has(o.id) ? { code: 255, cancelled: true, log: 'cancelled' } : { code: 1, log: r2.log.trim().split('\n').pop() }; }
    return { code: 0, out: o.out, bytes, frames: frames.length, encoder: 'addon' };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
const cancelRun = (id) => { cancelled.add(id); const p = running.get(id); if (p) killTree(p); };

(async () => {
  // A made-up clip (a test card, 3 s) and four made-up stills.
  const clip = path.join(D, 'clip.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=24:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
  const stills = [0, 1, 2, 3].map((i) => { const f = path.join(D, `still ${i + 1}.png`); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=s=640x360:r=1:d=1,hue=h=${i * 80}`, '-frames:v', '1', f]); return f; });
  const web = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><meta charset="utf-8"><body></body>'); }).listen(0, '127.0.0.1'); await new Promise((r) => web.once('listening', r));
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errors = [];
  const open = async (kind, engine, installed) => {
    const p = await br.newPage(); p.on('pageerror', (e) => errors.push(String(e)));
    await p.exposeFunction('__gifAddon', (o) => shellGifAddon(o)); await p.exposeFunction('__gifPack', (o) => plugGifPack(o)); await p.exposeFunction('__cancel', (id) => cancelRun(id));
    await p.exposeFunction('__ffprobe', (f) => ({ json: execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', f]).toString() }));
    await p.exposeFunction('__writeTemp', (o) => { const f = path.join(TMP, o.name.replace(/[\\/]/g, '_')); fs.writeFileSync(f, o.text); return { path: f }; });
    await p.addInitScript(([kind, engine, installed]) => {
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ capture: { presets: [], gifEngine: engine } })); window.__seen = [];
      const status = async () => ({ ffmpeg: { version: '7', size: 1 }, gif: { version: installed ? '1.32.0' : null, size: installed ? 4e6 : 0 }, ...(kind === 'pc' ? { platform: 'linux', arch: 'x64' } : { abi: 'arm64-v8a' }) });
      if (kind === 'pc') window.kurokawaTools = { platform: 'desktop', packStatus: status, http: async () => ({ status: 404, body: '', headers: {} }), gif: async (o) => { window.__seen.push(['gif', o]); return { code: 0, out: o.out, bytes: 1 }; }, gifCancel: async () => undefined, gifAddon: async (o) => { window.__seen.push(['gifAddon', o]); return window.__gifAddon(o); }, gifAddonCancel: async (id) => window.__cancel(id), ffmpeg: async (o) => { window.__seen.push(['ffmpeg', o.args]); return { code: 0, log: '' }; }, ffmpegCancel: async () => undefined };
      else { const plugin = { packStatus: status, httpRequest: async () => ({ status: 404, body: '', headers: {} }), gifPack: async (o) => { window.__seen.push(['gifPack', o]); return window.__gifPack(o); }, gifPackCancel: async (o) => window.__cancel(o.id), ffprobe: async (o) => window.__ffprobe(o.path), writeTemp: async (o) => window.__writeTemp(o), ffmpeg: async (o) => { window.__seen.push(['ffmpeg', o.args]); return { code: 0, log: '' }; }, ffmpegCancel: async () => undefined, addListener: () => ({ remove() {} }) };
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
    }, [kind, engine, installed]);
    await p.goto(`http://127.0.0.1:${web.address().port}/`);
    await p.addScriptTag({ content: bundle(`export * from './job'; export * as A from './gifAddon'; export * as P from '../packs';`, 'browser') });
    return p;
  };
  const ask = (out, o = {}) => ({ src: clip, start: 0.5, end: 2.5, out, width: 320, fps: 12, subs: null, id: o.id ?? 'g1', index: 0, quality: 'best', motion: 80, lossy: 30, loop: -1, fast: false, srcW: 640, srcH: 360, ...o });
  const encode = (p, kind, a) => p.evaluate(async ([kind, a]) => { try { await KT.currentGifEncoder().encode(a, { kind, probe: async () => ({ width: 640, height: 360 }) }, []); return { ok: true, seen: window.__seen.map((x) => x[0]) }; } catch (e) { return { ok: false, msg: String(e.message), seen: window.__seen.map((x) => x[0]) }; } }, [kind, a]);

  // The engine's choice.
  for (const [kind, engine, installed, want] of [['pc', 'auto', true, 'gifAddon'], ['pc', 'auto', false, 'gif'], ['pc', 'builtin', true, 'gif'], ['pc', 'addon', false, 'gif'], ['android', 'auto', true, 'gifPack'], ['android', 'builtin', true, 'ffmpeg'], ['android', 'auto', false, 'ffmpeg']]) {
    const p = await open(kind, engine, installed); const out = path.join(D, `choice-${kind}-${engine}-${installed}.gif`);
    const r = await encode(p, kind, ask(out, { id: `c-${kind}-${engine}-${installed}` }));
    ok(`${kind === 'pc' ? 'a computer' : 'a phone'}, engine «${engine}», add-on ${installed ? 'installed' : 'not installed'}: made by ${want}`, r.ok && r.seen[0] === want && !r.seen.includes(want === 'gifAddon' || want === 'gifPack' ? (kind === 'pc' ? 'gif' : 'ffmpeg') : (kind === 'pc' ? 'gifAddon' : 'gifPack')), r);
    await p.close();
  }

  // A computer: the add-on's run, its arguments, the GIF, the cleanup.
  let p = await open('pc', 'auto', true); fs.rmSync(RECORD, { force: true }); progress.length = 0;
  const outPc = path.join(D, 'out', 'Made-up clip GIF 1.gif'); fs.mkdirSync(path.dirname(outPc), { recursive: true });
  let r = await encode(p, 'pc', ask(outPc, { id: 'pc-run' }));
  const rec = records()[0] || {}; const n = rec.args ? rec.args.slice(rec.args.indexOf('-o') + 2).length : 0;
  ok('a computer: the add-on made it', r.ok && r.seen[0] === 'gifAddon', r);
  ok('a computer: the program ran in the work folder, which held every frame', rec.cwd === C.packWorkDir(TMP, 'pc-run') && rec.here === n && n >= 23 && n <= 25, { cwd: rec.cwd, here: rec.here, n });
  ok('a computer: its arguments are the flag table\'s for these settings, the frames in order', JSON.stringify(rec.args) === JSON.stringify(C.packArgs({ fps: 12, width: 320, quality: 'best', motion: 80, lossy: 30, fast: false, loop: -1, out: outPc }, Array.from({ length: n }, (_, i) => C.packFrameName(i + 1)))), rec.args);
  ok('a computer: --quality=100, --motion-quality=80, --lossy-quality=70, --repeat=-1, -o the GIF', ['--quality=100', '--motion-quality=80', '--lossy-quality=70', '--repeat=-1', '-o'].every((x) => rec.args.includes(x)));
  const g1 = gifInfo(fs.readFileSync(outPc)); ok('a computer: a valid GIF, every frame, played once (no loop block)', g1.frames === n && g1.loop === null, g1);
  ok('a computer: the program\'s «n / m» lines read as progress', progress.length > 0 && progress[progress.length - 1][0] === progress[progress.length - 1][1], progress.slice(-2));
  ok('a computer: the work folder removed after the run', !fs.existsSync(C.packWorkDir(TMP, 'pc-run')));
  // The disk: refused before anything is written, in words.
  freeOverride = 1000; fs.rmSync(RECORD, { force: true });
  r = await encode(p, 'pc', ask(path.join(D, 'out', 'nospace.gif'), { id: 'pc-space' }));
  ok('a computer: a run the disk cannot hold is refused before anything is written, in words', !r.ok && /Not enough free space/.test(r.msg) && !records().length && !fs.existsSync(path.join(D, 'out', 'nospace.gif')) && !fs.existsSync(C.packWorkDir(TMP, 'pc-space')), r);
  freeOverride = null;
  r = await encode(p, 'pc', ask(path.join(D, 'out', 'long.gif'), { id: 'pc-long', start: 0, end: 200, fps: 12 }));
  ok('a computer: too many frames for one GIF refused, in words', !r.ok && /Too many frames/.test(r.msg), r);
  // Cancel: the running program's tree ended, the page told, nothing left.
  hang = true; fs.rmSync(RECORD, { force: true }); const outC = path.join(D, 'out', 'cancel.gif');
  const pending = encode(p, 'pc', ask(outC, { id: 'pc-cancel' }));
  await until(() => records().length > 0, 30000, 'the program started');
  const pid = records()[0].pid; await p.evaluate(() => KT.A.cancelAddon('pc-cancel'));
  r = await pending; hang = false;
  const alive = (() => { try { process.kill(pid, 0); return true; } catch { return false; } })();
  ok('a computer: cancel ends the program, the page is told «cancelled»', !r.ok && r.msg === 'cancelled' && !alive, { r, alive });
  ok('a computer: after a cancel no GIF and no work folder', !fs.existsSync(outC) && !fs.existsSync(C.packWorkDir(TMP, 'pc-cancel')));
  // «frames → GIF» from stills.
  fs.rmSync(RECORD, { force: true }); const outS = path.join(D, 'out', 'stills GIF.gif');
  r = await p.evaluate(async ([files, out]) => { try { return { ok: true, r: await KT.A.addonFromStills({ id: 'pc-stills', files, out, fps: 2, maxWidth: 320, quality: 'balanced', loop: 0 }) }; } catch (e) { return { ok: false, msg: String(e.message) }; } }, [stills, outS]);
  const gs = fs.existsSync(outS) ? gifInfo(fs.readFileSync(outS)) : null;
  ok('a computer: frames → GIF by the add-on (stills in order, for ever)', r.ok && gs && gs.frames >= 4 && gs.loop === 0 && records()[0].args.includes('--fps=2') && !fs.existsSync(C.packWorkDir(TMP, 'pc-stills')), { r, gs });
  await p.close();

  // A phone: the page's own plan run as KtPlugin.gifPack runs it.
  p = await open('android', 'auto', true); fs.rmSync(RECORD, { force: true });
  const outA = path.join(D, 'out', 'phone GIF.gif');
  r = await encode(p, 'android', ask(outA, { id: 'ph-run', quality: 'small', motion: undefined, lossy: undefined, loop: 0 }));
  const recA = records()[0] || {}; const nA = recA.args ? recA.args.slice(recA.args.indexOf('-o') + 2).length : 0;
  ok('a phone: the add-on made it from the page\'s plan', r.ok && r.seen[0] === 'gifPack', r);
  ok('a phone: the flag table\'s arguments (Smaller: --quality=70, the add-on\'s own motion and lossy, for ever)', recA.args && recA.args[2] === '--quality=70' && !recA.args.some((x) => /motion|lossy/.test(x)) && recA.args.includes('--repeat=0') && nA >= 23 && nA <= 25, recA.args);
  const gA = gifInfo(fs.readFileSync(outA)); ok('a phone: a valid GIF, looping for ever', gA.frames === nA && gA.loop === 0, gA);
  ok('a phone: the work folder removed', !workSeen.filter((w) => w.endsWith('kt-gifpack-ph-run')).some((w) => fs.existsSync(w)));
  freeOverride = 10; r = await encode(p, 'android', ask(path.join(D, 'out', 'ph-nospace.gif'), { id: 'ph-space' })); freeOverride = null;
  ok('a phone: not enough room is refused, in words', !r.ok && /Not enough free space/.test(r.msg), r);
  fs.rmSync(RECORD, { force: true }); const outAS = path.join(D, 'out', 'phone stills.gif');
  r = await p.evaluate(async ([files, out]) => { window.__tmp = 0; try { return { ok: true, r: await KT.A.addonFromStills({ id: 'ph-stills', files, out, fps: 2, maxWidth: 320, loop: -1 }) }; } catch (e) { return { ok: false, msg: String(e.message) }; } }, [stills, outAS]);
  const gAS = r.ok && fs.existsSync(outAS) ? gifInfo(fs.readFileSync(outAS)) : null; const recAS = records()[0] || {};
  ok('a phone: frames → GIF by the add-on (the stills listed and probed by the page, played once)', r.ok && gAS && gAS.frames >= 4 && gAS.loop === null && (recAS.args || []).includes('--repeat=-1'), { r, gAS });
  await p.close();
  ok('no page errors', !errors.length, errors);
  await br.close(); web.close();

  /* ---------- scripts/gifpack.py: the workflow's small steps on made-up data ---------- */
  const PY = has('python3', '--version') ? 'python3' : has('python', '--version') ? 'python' : '';
  if (PY) {
    const G = path.join(ROOT, 'scripts/gifpack.py'); const F = path.join(D, 'pyframes');
    execFileSync(PY, ['-I', G, 'frames', F, '6', '64', '36']);
    ok('gifpack.py frames: six different PNG frames', fs.readdirSync(F).filter((x) => /^frame\d{6}\.png$/.test(x)).length === 6 && new Set(fs.readdirSync(F).map((x) => fs.readFileSync(path.join(F, x)).toString('base64'))).size === 6);
    const pg = path.join(D, 'py.gif'); execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '6', '-i', path.join(F, 'frame%06d.png'), '-loop', '0', pg]);
    const cnt = execFileSync(PY, ['-I', G, 'count', pg]).toString().trim(); ok('gifpack.py count: a GIF\'s frames and loop', cnt === 'frames=6 loop=0', cnt);
    const helpTxt = path.join(D, 'help.txt'); fs.writeFileSync(helpTxt, 'Usage: x [OPTIONS] --output <a.gif> <FILES>...\n      --fps <num>\n      --fast\n  -Q, --quality <1-100>\n      --motion-quality <1-100>\n      --lossy-quality <1-100>\n      --repeat <num>\n  -W, --width <px>\n');
    let helpOk = true; try { execFileSync(PY, ['-I', G, 'help', helpTxt, ...wfFlags], { stdio: 'ignore' }); } catch { helpOk = false; } let helpBad = false; try { execFileSync(PY, ['-I', G, 'help', helpTxt, '--no-such-flag'], { stdio: 'ignore' }); } catch { helpBad = true; }
    ok('gifpack.py help: every flag found, a missing one fails', helpOk && helpBad);
    const O = path.join(D, 'pyout'); execFileSync(PY, ['-I', G, 'desktop', CLI, 'linux-x64', O]);
    const part = JSON.parse(fs.readFileSync(path.join(O, 'gif-linux-x64.packpart.json'), 'utf8'))['linux-x64']; const gz = fs.readFileSync(path.join(O, part.file));
    ok('gifpack.py desktop: the program alone, gzipped, with its size and SHA-256 (what vtffmpeg.rs installs)', part.file === 'KurokawaTools-pack-gif-linux-x64.gz' && part.size === gz.length && part.sha256 === require('node:crypto').createHash('sha256').update(gz).digest('hex') && zlib.gunzipSync(gz).equals(fs.readFileSync(CLI)), part);
    const M = path.join(D, 'meta'); execFileSync(PY, ['-I', G, 'source', D, 'https://example.invalid/encoder', '9.9.9', 'abc123', M]); fs.writeFileSync(path.join(M, 'LICENSE'), 'GNU AFFERO GENERAL PUBLIC LICENSE\n');
    execFileSync(PY, ['-I', G, 'android', CLI, 'arm64-v8a', M, O]);
    const zipList = execFileSync(PY, ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(" ".join("%s:%o" % (i.filename, i.external_attr >> 16) for i in z.infolist()))', path.join(O, 'KurokawaTools-pack-gif-arm64-v8a.zip')]).toString().trim();
    ok('gifpack.py android: a zip with bin/gif-encoder (executable), LICENSE and SOURCE.txt (what KtPacks installs)', /bin\/gif-encoder:100755/.test(zipList) && /LICENSE/.test(zipList) && /SOURCE\.txt/.test(zipList) && /tag: 9\.9\.9\ncommit: abc123/.test(fs.readFileSync(path.join(M, 'SOURCE.txt'), 'utf8')), zipList);
    execFileSync(PY, ['-I', G, 'credits', 'https://example.invalid/encoder', '9.9.9', 'abc123', 'AGPL-3.0-or-later', O]);
    const packs = path.join(D, 'packs.json'); fs.writeFileSync(packs, JSON.stringify({ ydl: '0.18.1', packs: { ffmpeg: { 'arm64-v8a': { file: 'f.zip', size: 1, sha256: 'aa' } } } }));
    execFileSync(PY, ['-I', G, 'merge', packs, O]); const mm = JSON.parse(fs.readFileSync(packs, 'utf8'));
    ok('gifpack.py merge: packs.gif per system, versions.gif, credits.gif; ffmpeg untouched; the parts used up', Object.keys(mm.packs.gif).sort().join() === 'arm64-v8a,linux-x64' && mm.versions.gif === '9.9.9' && mm.credits.gif.commit === 'abc123' && mm.credits.gif.licence === 'AGPL-3.0-or-later' && mm.packs.ffmpeg['arm64-v8a'].file === 'f.zip' && !fs.readdirSync(O).some((x) => /packpart|credits/.test(x)), mm);
  } else console.log('python not available - gifpack.py part skipped');

  fs.rmSync(D, { recursive: true, force: true });
  console.log(fails ? `FAILED ${fails} (${passes} passed)` : `all passed (${passes})`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
