// node tests/capturebench.cjs: Capture's speed, measured on this machine's own ffmpeg (no browser): the real
// src/capture code (io.ts, scan.ts, job.ts) bundled for node, the computer's shell bridge faked over child_process
// (every ffmpeg/ffprobe start counted) and, for the scan, the phone's plugin faked too (uriRead in base64 slices, and
// Capacitor's own file route served by a small local server). A made-up clip (CAPBENCH_SECONDS, default 360 s of
// 1080p H.264, GOP 250) is made once and kept in the temp folder (never in the repo). Timed: the probe asked 5 times,
// the scan (PC and phone path) with the longest stretch the event loop was held, a run of CAPBENCH_STILLS (200) PNG
// stills with their grid tiles — without and with an ASS subtitle drawn in — and grid sheets written.
// CAPBENCH_SAVE=<file> keeps the outputs' hashes (every still, tile, sheet and the scan's numbers);
// CAPBENCH_COMPARE=<file> checks this run made exactly the same ones (exit 1 when not). CAPBENCH_ONLY=probe,scan,
// android,stills,subs,grid runs a part. Prints one JSON line of numbers at the end.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os');
const http = require('node:http'); const crypto = require('node:crypto'); const { spawn, execFileSync } = require('node:child_process');
const SECS = Number(process.env.CAPBENCH_SECONDS || 360); const NSTILLS = Number(process.env.CAPBENCH_STILLS || 200);
const ONLY = (process.env.CAPBENCH_ONLY || 'probe,scan,android,stills,subs,grid,sweep,cancel').split(',');
const CACHE = path.join(os.tmpdir(), 'kt-capbench'); fs.mkdirSync(CACHE, { recursive: true });
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-capbench-run-')); const TMP = path.join(ROOT, 'tmp'), OUT = path.join(ROOT, 'out');
for (const d of [TMP, OUT]) fs.mkdirSync(d, { recursive: true });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const now = () => Number(process.hrtime.bigint() / 1000n) / 1000;
const FF = process.env.FFMPEG || 'ffmpeg', FP = process.env.FFPROBE || 'ffprobe';

/* ---------- the clip ---------- */
const CLIP = path.join(CACHE, `clip-${SECS}.mkv`);
if (!fs.existsSync(CLIP)) {
  console.log(`making a ${SECS} s 1080p clip (once) …`);
  // (One cheap moving source, its colours turned every 6 s — a hard cut the scan sees — and a box that moves.)
  const args = ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=1920x1080:rate=24000/1001:duration=${SECS}`,
    '-vf', "hue=H='floor(t/6)*1.3':s='0.4+mod(floor(t/6),3)*0.6',drawbox=x='mod(floor(t/6)*97,1500)':y=200:w=400:h=300:color=white@0.8:t=fill",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-g', '250', '-pix_fmt', 'yuv420p', CLIP];
  execFileSync(FF, args, { stdio: 'inherit' });
}
const ASS = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,DejaVu Sans,64,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,40,40,60,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
  Array.from({ length: Math.ceil(SECS / 3) }, (_, i) => { const t = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(Math.round((s % 1) * 100)).padStart(2, '0')}`; return `Dialogue: 0,${t(i * 3)},${t(i * 3 + 2.5)},Default,,0,0,0,,Line ${i + 1} of the bench`; }).join('\n') + '\n';

/* ---------- the code under test ---------- */
const src = path.join(__dirname, '..', 'src/capture');
const virt = { name: 'virt', setup(b) {
  // (The app's IndexedDB as a map; the grid's canvas as a sheet made of its tiles' bytes, so its writing is timed.)
  b.onResolve({ filter: /^\.\.\/db$/ }, (a) => (/capture[\\/]scan\.ts$/.test(a.importer) ? { path: 'db', namespace: 'virt' } : undefined));
  b.onResolve({ filter: /^\.\/gridDraw$/ }, () => ({ path: 'gridDraw', namespace: 'virt' }));
  b.onLoad({ filter: /^db$/, namespace: 'virt' }, () => ({ contents: 'const m = new Map(); export const db = { async getMeta(k) { return m.get(k); }, async setMeta(k, v) { m.set(k, JSON.parse(JSON.stringify(v))); }, async deleteMeta(k) { m.delete(k); } };', loader: 'js' }));
  b.onLoad({ filter: /^gridDraw$/, namespace: 'virt' }, () => ({ contents: 'export async function drawGrid(items) { const all = []; for (const it of items) all.push(...it.image); const bytes = new Uint8Array(Math.max(all.length, 2e6)); bytes.set(all.slice(0, bytes.length)); return [{ bytes, width: 1920, height: 1080 }]; }', loader: 'js' }));
} };
const entry = ['job', 'io', 'scan'].map((m) => `export * from ${JSON.stringify(path.join(src, m))};`).join('\n') + `\nexport { DEFAULT_RECIPE } from ${JSON.stringify(path.join(src, 'recipe'))};`;
let C; async function load() {
const built = await esbuild.build({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', outdir: path.join(ROOT, 'b'), loader: { '.ttf': 'file', '.woff2': 'file', '.svg': 'file', '.wasm': 'file' }, plugins: [virt], logLevel: 'error', define: { 'import.meta.url': '"file:///capbench/"' } });
{ const m = new Map(); globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; }
globalThis.window = globalThis; globalThis.location = { origin: 'http://127.0.0.1', href: 'http://127.0.0.1/' };
let workerSrc = null; const wfile = path.join(src, 'scanWorker.ts');
if (fs.existsSync(wfile)) {
  workerSrc = esbuild.buildSync({ entryPoints: [wfile], bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'error' }).outputFiles[0].text;
  const { Worker: TW } = require('node:worker_threads');
  // (A browser Worker over worker_threads, running the same bundle the app ships.)
  globalThis.Worker = class { constructor() { const shim = "const { parentPort } = require('node:worker_threads'); globalThis.self = globalThis; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t); parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d }));\n"; this.w = new TW(shim + workerSrc, { eval: true }); this.w.on('message', (d) => this.onmessage && this.onmessage({ data: d })); this.w.on('error', (e) => this.onerror && this.onerror(e)); this.w.unref(); }
    postMessage(m, t) { this.w.postMessage(m, t); } terminate() { void this.w.terminate(); } addEventListener(k, f) { this['on' + k] = f; } removeEventListener() { /* */ } };
}
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles.find((f) => f.path.endsWith('.js')).text)(mod, mod.exports, require); C = mod.exports;
}

/* ---------- the fakes ---------- */
const count = { ffmpeg: 0, ffprobe: 0, ffmpegMs: 0, uriRead: 0, fileRoute: 0 };
const kids = new Map();
const run = (bin, args, id) => new Promise((res) => { const t0 = now(); const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }); if (id) { const s = kids.get(id) ?? new Set(); s.add(p); kids.set(id, s); } let log = '', out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { log += d; }); p.on('close', (code) => { if (id) kids.get(id)?.delete(p); count.ffmpegMs += now() - t0; res({ code: code ?? 1, log, out }); }); });
const tmpFile = (n, sub) => { const d = sub ? path.join(TMP, sub) : TMP; fs.mkdirSync(d, { recursive: true }); return path.join(d, n.replace(/[\\/]/g, '_')); };
const desk = {
  async ffmpeg(o) { count.ffmpeg++; const r = await run(FF, o.args, o.id); return { code: r.code, log: r.log }; },
  async ffmpegCancel(id) { for (const p of kids.get(id) ?? []) p.kill('SIGKILL'); },
  async ffprobe(p) { count.ffprobe++; const r = await run(FP, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', p]); return r.code === 0 ? JSON.parse(r.out) : null; },
  async ffmpegAvailable() { return { ok: true }; },
  async writeTemp(n, t) { const f = tmpFile(n); fs.writeFileSync(f, t); return f; },
  async writeTempBytes(o) { const f = tmpFile(o.name, o.sub); fs.writeFileSync(f, Buffer.from(o.b64, 'base64')); return f; },
  async writeBytes(o) { fs.writeFileSync(o.path, Buffer.from(o.b64, 'base64')); return { ok: true }; },
  async readFile(p) { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
  async removeFile(p) { fs.rmSync(p, { force: true }); }, async deletePath(p) { fs.rmSync(p, { force: true, recursive: true }); },
  async filesMkdir(o) { fs.mkdirSync(o.path, { recursive: true }); return { ok: true, path: o.path }; },
  async filesRename(o) { const to = path.join(path.dirname(o.path), o.name); fs.renameSync(o.path, to); return { ok: true, path: to }; },
  async filesStat(o) { try { const s = fs.statSync(o.path); return { exists: true, size: s.size, mtime: s.mtimeMs }; } catch { return { exists: false }; } },
  async listDir(p) { try { return fs.readdirSync(p).map((name) => ({ name })); } catch { return []; } },
  async openPath() { /* */ }, async defaultDir() { return OUT; }, async pickDir() { return null; },
};
// The phone: its plugin's calls the scan uses, over the same files; Capacitor's file route as a local server.
const route = http.createServer((q, s) => { const m = /^\/_capacitor_file_(\/.*)$/.exec(decodeURIComponent(q.url || '')); if (!m || !fs.existsSync(m[1])) { s.writeHead(404); s.end(); return; } count.fileRoute++; s.writeHead(200, { 'content-type': 'application/octet-stream' }); fs.createReadStream(m[1]).pipe(s); });
const plugin = {
  ffmpeg: (o) => desk.ffmpeg(o), ffmpegCancel: (o) => desk.ffmpegCancel(o.id), ffprobe: async (o) => ({ json: JSON.stringify(await desk.ffprobe(o.path)) }),
  writeTemp: async (o) => ({ path: await desk.writeTemp(o.name, o.text) }), writeTempBytes: async (o) => ({ path: await desk.writeTempBytes(o) }),
  async uriRead(o) { count.uriRead++; const b = fs.readFileSync(o.path); const max = o.max ?? 4e6, off = o.offset ?? 0; const part = b.subarray(off, off + max); return { b64: part.toString('base64'), size: b.length, whole: off + max >= b.length }; },
  deletePath: async (o) => desk.deletePath(o.path), uriWrite: async (o) => { fs.writeFileSync(o.path, Buffer.from(o.b64, 'base64')); },
  filesStat: (o) => desk.filesStat(o), filesMkdir: async (o) => desk.filesMkdir(o), filesRename: async (o) => desk.filesRename(o), filesList: async (o) => ({ items: await desk.listDir(o.path) }),
  pickDir: async () => ({ dir: OUT }), clipsDir: async () => ({ dir: OUT }), captureWorkDir: async () => ({ dir: path.join(TMP, 'work') }),
};
const asPC = () => { delete globalThis.Capacitor; globalThis.kurokawaTools = desk; };
const asPhone = () => { delete globalThis.kurokawaTools; globalThis.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin, KtPlugin: plugin }, convertFileSrc: (p) => `${location.origin}/_capacitor_file_${p}` }; };

/* ---------- the event loop's longest stall ---------- */
function stallMeter() { let last = now(), worst = 0; const t = setInterval(() => { const n = now(); worst = Math.max(worst, n - last - 5); last = n; }, 5); return () => { clearInterval(t); return Math.round(Math.max(0, worst)); }; }

const results = {}; const hashes = {};
const time = async (name, fn) => { const c0 = { ...count }; const t0 = now(); const stop = stallMeter(); const r = await fn(); const stall = stop(); const ms = Math.round(now() - t0); results[name] = { ms, ffmpeg: count.ffmpeg - c0.ffmpeg, ffprobe: count.ffprobe - c0.ffprobe, stall, ...(count.uriRead - c0.uriRead ? { uriRead: count.uriRead - c0.uriRead } : {}), ...(count.fileRoute - c0.fileRoute ? { fileRoute: count.fileRoute - c0.fileRoute } : {}) }; console.log(`${name.padEnd(14)} ${String(ms).padStart(7)} ms  ffmpeg×${results[name].ffmpeg} ffprobe×${results[name].ffprobe}  longest stall ${stall} ms`); return r; };
const scanHash = (s) => sha(JSON.stringify(s.samples.map((x) => [x.t, x.luma, x.hash, x.sharp, Math.round(x.motion * 1e6), x.color, x.skin, x.sig])));

(async () => {
  await load();
  await new Promise((r) => route.listen(0, '127.0.0.1', r)); location.origin = `http://127.0.0.1:${route.address().port}`;
  const st = fs.statSync(CLIP); const source = { src: CLIP, name: 'Bench Show - 01.mkv', size: st.size, mtime: st.mtimeMs };
  asPC(); let io = C.captureIO(); const probe = await io.probe(CLIP); if (!probe.duration) throw new Error('probe failed');
  if (process.env.CAPBENCH_DEBUG) { const made = []; console.log(await C.subPlan(io, { ...source, subtitle: { ass: ASS } }, { ...C.DEFAULT_RECIPE, subs: 'drawn' }, probe, 'dbg', made)); }
  if (ONLY.includes('probe')) await time('probe ×5', async () => { for (let i = 0; i < 5; i++) await io.probe(CLIP); });
  if (ONLY.includes('scan')) {
    const s = await time('scan (PC)', () => C.scanVideo(io, CLIP, `bench-pc-${Date.now()}`, { id: 'benchscan', probe }));
    hashes.scan = scanHash(s); results['scan (PC)'].samples = s.samples.length;
  }
  if (ONLY.includes('android')) {
    asPhone(); const aio = C.captureIO(); if (aio.kind !== 'android') throw new Error('phone fake not taken');
    const s = await time('scan (phone)', () => C.scanVideo(aio, CLIP, `bench-ph-${Date.now()}`, { id: 'benchscanph', probe }));
    hashes.scanPhone = scanHash(s); asPC(); io = C.captureIO();
  }
  const picks = Array.from({ length: NSTILLS }, (_, i) => ({ t: Math.round((2 + (i * (probe.duration - 4)) / NSTILLS) * 1000) / 1000, score: 1, scene: i }));
  const runOne = async (label, recipe) => {
    const before = new Set(fs.readdirSync(OUT)); let phases = {}; let at = now(); let ph = '';
    const job = C.enqueue({ ...source }, recipe, { picks, seed: 7 });
    job.on((j) => { if (j.phase !== ph) { if (ph) phases[ph] = (phases[ph] ?? 0) + now() - at; ph = j.phase; at = now(); } });
    await new Promise((res) => { const off = job.on((j) => { if (['done', 'failed', 'cancelled'].includes(j.state)) { off(); res(); } }); if (['done', 'failed', 'cancelled'].includes(job.state)) res(); });
    if (ph) phases[ph] = (phases[ph] ?? 0) + now() - at;
    if (job.state !== 'done') throw new Error(`${label}: ${job.state} ${job.error ?? ''}`);
    const dir = [...fs.readdirSync(OUT)].find((x) => !before.has(x)); const files = fs.readdirSync(path.join(OUT, dir)).sort();
    const h = {}; for (const f of files) h[f] = sha(fs.readFileSync(path.join(OUT, dir, f))); hashes[label] = h;
    return { phases: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, Math.round(v)])), files: files.length };
  };
  const base = { ...C.DEFAULT_RECIPE, stills: true, grid: true, count: NSTILLS, format: 'png', width: 1280, dest: OUT, folder: { make: true, mode: 'custom', custom: 'bench' } };
  if (ONLY.includes('stills')) { const r = await time('stills', () => runOne('stills', { ...base, subs: 'off' })); Object.assign(results.stills, r); }
  if (ONLY.includes('subs')) {
    // (The subtitle given as the player's: libass draws it in each still.)
    const r = await time('stills+subs', async () => { const x = await (async () => { source.subtitle = { ass: ASS }; try { return await runOne('stills+subs', { ...base, subs: 'drawn' }); } finally { delete source.subtitle; } })(); return x; });
    Object.assign(results['stills+subs'], r);
    const a = Object.values(hashes.stills ?? {}), b = Object.values(hashes['stills+subs']);
    if (a.length && a[0] === b[0]) console.log('WARN the subtitles were not drawn (the first still is the same as without)');
  }
  if (ONLY.includes('grid')) {
    const bytes = new Uint8Array(3e6); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24;
    await time('grid write ×10', async () => { for (let i = 0; i < 10; i++) await io.write(path.join(OUT, `sheet${i}.png`), bytes); });
    hashes.grid = sha(fs.readFileSync(path.join(OUT, 'sheet9.png')));
  }
  if (ONLY.includes('cancel')) {
    // (A run stopped while its stills are being made, written straight into the folder: nothing of it left.)
    const dest = path.join(OUT, 'cancel'); fs.mkdirSync(dest, { recursive: true });
    const job = C.enqueue({ ...source }, { ...base, dest, folder: { make: false, mode: 'episode', custom: '' } }, { picks, seed: 7 });
    let n = 0; job.on((j) => { if (j.phase === 'stills' && j.state === 'running' && ++n === 2) j.cancel(); });
    await new Promise((res) => { const off = job.on((j) => { if (['done', 'failed', 'cancelled'].includes(j.state)) { off(); res(); } }); });
    await new Promise((r) => setTimeout(r, 500)); const left = fs.readdirSync(dest);
    console.log(`${job.state === 'cancelled' && !left.length ? 'ok  ' : 'FAIL'} cancel: a run stopped half-way leaves nothing (${job.state}, ${left.length} left)`); if (job.state !== 'cancelled' || left.length) process.exitCode = 1;
  }
  if (ONLY.includes('sweep') && C.sweepParts) {
    // (Leftovers of a run killed with the app: removed from the folders runs recorded, nothing else.)
    const ran = ONLY.includes('stills') || ONLY.includes('subs'); if (!ran) localStorage.setItem('kt.capture.partDirs', JSON.stringify([OUT]));
    fs.mkdirSync(path.join(OUT, '.Bench Show.kt-part'), { recursive: true }); fs.writeFileSync(path.join(OUT, '.Bench Show.kt-part', 'a.png'), 'x');
    fs.writeFileSync(path.join(OUT, 'Bench 1.kt-part.png'), 'x'); fs.writeFileSync(path.join(OUT, 'Clip 1.kt-part.0.mp4'), 'x'); fs.writeFileSync(path.join(OUT, 'keep.png'), 'x'); fs.mkdirSync(path.join(OUT, 'kept folder'), { recursive: true });
    const n = await C.sweepParts(io); const left = fs.readdirSync(OUT);
    const good = n === 3 && !left.some((f) => /kt-part/.test(f)) && left.includes('keep.png') && left.includes('kept folder');
    console.log(`${good ? 'ok  ' : 'FAIL'} sweep: ${n} leftovers removed, the rest kept`); if (!good) { console.log(left); process.exitCode = 1; }
  }
  route.close();
  console.log(JSON.stringify({ seconds: SECS, stills: NSTILLS, ffmpeg: execFileSync(FF, ['-version']).toString().split('\n')[0], results }));
  if (process.env.CAPBENCH_SAVE) fs.writeFileSync(process.env.CAPBENCH_SAVE, JSON.stringify(hashes, null, 1));
  let bad = 0;
  if (process.env.CAPBENCH_COMPARE) {
    const was = JSON.parse(fs.readFileSync(process.env.CAPBENCH_COMPARE, 'utf8'));
    for (const k of Object.keys(hashes)) {
      if (!(k in was)) continue; if (JSON.stringify(was[k]) === JSON.stringify(hashes[k])) { console.log(`ok   ${k}: the same outputs as the saved run`); continue; }
      bad++; console.log(`FAIL ${k}: outputs differ from the saved run`); if (typeof hashes[k] === 'object') console.log('  ' + Object.keys({ ...was[k], ...hashes[k] }).filter((f) => was[k][f] !== hashes[k][f]).slice(0, 6).join(', '));
    }
  }
  fs.rmSync(ROOT, { recursive: true, force: true });
  process.exit(bad || process.exitCode ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); route.close(); fs.rmSync(ROOT, { recursive: true, force: true }); process.exit(1); });
