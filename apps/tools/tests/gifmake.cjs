// node tests/gifmake.cjs: the GIF section's work without a page — a file opened (src/gif/source.ts), the preview's
// pictures taken and kept (src/gif/frames.ts), the project made into a file (src/gif/make.ts) — over a stand-in for the
// computer's shell that runs this machine's ffmpeg and the app's encoder (tests/native/gifcli.rs), and one for a phone's
// plugin; then the crop's handles (preview.ts dragBox).
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { execFileSync, spawnSync, spawn } = require('node:child_process');
const ROOT = path.join(__dirname, '..'); let fails = 0, passes = 0;
const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 500)); } };
const has = (c, a) => spawnSync(c, [a], { stdio: 'ignore' }).status === 0;
if (!has('ffmpeg', '-version') || !has('rustc', '--version')) { const need = (!has('ffmpeg', '-version') && process.env.KT_REQUIRE_FFMPEG) || (!has('rustc', '--version') && process.env.KT_REQUIRE_RUSTC); console.log(need ? 'FAIL ffmpeg and rustc are needed' : 'ffmpeg or rustc not available - gifmake skipped'); process.exit(need ? 1 : 0); }
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-gifmake-')); process.on('exit', () => fs.rmSync(D, { recursive: true, force: true }));
const T = path.join(D, 'te%mp'); fs.mkdirSync(T); const mods = ['gif/project', 'gif/source', 'gif/frames', 'gif/make', 'gif/preview'];
fs.writeFileSync(path.join(D, 'in.ts'), mods.map((m) => `export * from ${JSON.stringify(path.join(ROOT, 'src', m + '.ts'))};`).join('\n') + `export { captureIO, readProbe } from ${JSON.stringify(path.join(ROOT, 'src/capture/io.ts'))};\nexport { currentGifEncoder } from ${JSON.stringify(path.join(ROOT, 'src/capture/job.ts'))};\nexport { phoneFromStills } from ${JSON.stringify(path.join(ROOT, 'src/capture/gifPhone.ts'))};`);
require(path.join(ROOT, 'node_modules/esbuild')).buildSync({ entryPoints: [path.join(D, 'in.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: path.join(D, 'g.cjs'), logLevel: 'error', loader: { '.css': 'text', '.ttf': 'empty', '.woff2': 'empty', '.png': 'empty', '.svg': 'empty' }, define: { 'import.meta.url': '"file:///x"' } });
const CLI = path.join(D, 'gifcli'); execFileSync('rustc', ['--edition', '2021', '-O', path.join(__dirname, 'native/gifcli.rs'), '-o', CLI], { stdio: 'ignore' });

/* ---- a page of sorts, and the shells ---- */
const store = new Map(); const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis; globalThis.localStorage = ls; globalThis.addEventListener = () => undefined; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: { classList: { contains: () => false, toggle() {} }, lang: 'en' }, addEventListener() {}, createElement: () => ({}), querySelector: () => null, getElementById: () => null, body: {} };
if (!globalThis.location) globalThis.location = { hash: '', href: 'http://x/', protocol: 'http:' };
const calls = []; const running = new Map(); let hear = () => undefined; let slow = 0;
const run = (id, args) => new Promise((res) => { const p = spawn('ffmpeg', slow ? ['-re', ...args] : args); running.set(id, p); let log = ''; p.stderr.on('data', (b) => { log += b; }); p.stdout.resume(); p.on('close', (code) => { running.delete(id); res({ code: code ?? 255, log }); }); });
/** ffmpeg's frames into the app's encoder, as the shell's kt:gif does. */
const encode = (o) => new Promise((res) => {
  const ff = spawn('ffmpeg', o.args, { stdio: ['ignore', 'pipe', 'pipe'] }); running.set(o.id, ff); const lossy = o.lossy === undefined ? [] : [String(o.motion ?? 100), String(o.lossy)];
  const enc = spawn(CLI, [String(o.w), String(o.h), String(o.fps), o.quality, String(o.loop), o.out, ...lossy]); let so = '', se = ''; enc.stdin.on('error', () => undefined); ff.stdout.pipe(enc.stdin); enc.stdout.on('data', (b) => { so += b; }); ff.stderr.on('data', (b) => { se += b; });
  hear({ id: o.id, time: o.len / 2 }); let c1 = null; ff.on('close', (c) => { c1 = c; }); enc.on('close', () => { running.delete(o.id); if (c1 !== 0) { fs.rmSync(o.out, { force: true }); res({ code: c1 === null ? 255 : 1, cancelled: c1 === null, log: se }); } else { const j = JSON.parse(so); res({ code: 0, out: o.out, frames: j.framesOut, bytes: fs.statSync(o.out).size, encoder: 'kt-gif' }); } });
});
const write = (name, buf, sub = '') => { const dir = path.join(T, 'kurokawa-clip', sub); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f, buf); return f; };
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
const desk = {
  ffmpeg: ({ id, args }) => { calls.push(['ff', id, args]); return run(id, args); }, ffmpegCancel: async (id) => { calls.push(['cancel', id]); running.get(id)?.kill('SIGKILL'); }, ffprobe: async (p) => probe(p), onFfmpegProgress: (cb) => { hear = cb; return () => { hear = () => undefined; }; },
  writeTemp: async (n, t) => write(n, t), writeTempBytes: async ({ name, b64, sub }) => write(name, Buffer.from(b64, 'base64'), sub), readFile: async (p) => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, removeFile: async (p) => fs.rmSync(p), deletePath: async (p) => { calls.push(['bin', p]); },
  tempDrop: async (p) => { calls.push(['drop', p]); fs.rmSync(p, { recursive: true, force: true }); return { ok: true }; }, listDir: async (p) => fs.readdirSync(p).map((name) => ({ name })), filesMkdir: async ({ path: p }) => { fs.mkdirSync(p, { recursive: true }); return { ok: true, path: p }; }, defaultDir: async () => D,
  gif: (o) => { calls.push(['gif', o.id, o]); return encode(o); }, gifCancel: async (id) => { running.get(id)?.kill('SIGKILL'); },
};
const left = () => { const at = path.join(T, 'kurokawa-clip'); return fs.existsSync(at) ? fs.readdirSync(at) : []; };
const until = async (f, ms = 15000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => setTimeout(r, 30)); } return true; };
const ff = (args) => spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 28 });
(async () => {
  globalThis.kurokawaTools = desk; const G = require(path.join(D, 'g.cjs')); const io = G.captureIO(); ok('the computer\'s side', io.kind === 'pc');
  const grey = "geq=lum='20+2*mod(N,100)':cb=128:cr=128"; const clip = path.join(D, 'Show 01.mp4'); ff(['-f', 'lavfi', '-i', `nullsrc=s=320x180:r=25:d=30,${grey},format=yuv420p`, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', clip]);

  /* ---- a file opened ---- */
  const v = await G.openSource(clip, 'Show 01.mp4', io); ok('a video: its size, length and rate', v.src.kind === 'video' && v.src.w === 320 && v.src.h === 180 && Math.abs(v.src.dur - 30) < 0.1 && v.src.fps === 25 && !v.src.stretch, v.src);
  const r = G.readProbe({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30/1', side_data_list: [{}, { rotation: -90 }] }], format: { duration: '3' } }), a = G.readProbe({ streams: [{ index: 0, codec_type: 'video', width: 720, height: 576, sample_aspect_ratio: '16:11', avg_frame_rate: '25/1' }], format: {} });
  ok('filmed on its side; pixels that are not square', r.turned === true && r.sar === undefined && Math.abs(a.sar - 16 / 11) < 1e-9 && !a.turned);
  const side = await G.openSource('x', 'x.mp4', { ...io, probe: async () => ({ ...r }) }), wide = await G.openSource('x', 'x.mpg', { ...io, probe: async () => ({ ...a, duration: 4 }) }); ok('…opened as they are seen', side.src.w === 1080 && side.src.h === 1920 && wide.src.w === 1047 && wide.src.h === 576 && wide.src.stretch === true, [side.src, wide.src]);
  const moving = path.join(D, 'm.gif'), still = path.join(D, 's.gif'); ff(['-f', 'lavfi', '-i', 'testsrc=s=100x60:r=10:d=1', moving]); ff(['-f', 'lavfi', '-i', 'color=red:s=100x60', '-frames:v', '1', still]);
  const g = await G.openSource(moving, 'm.gif', io); ok('a GIF', g.src.kind === 'gif' && g.src.w === 100 && Math.abs(g.src.dur - 1) < 0.06, g.src);
  const whyOf = (f, n) => G.openSource(f, n, io).then(() => 'opened', (e) => e.why); ok('a picture that does not move; a file that is nothing', (await whyOf(still, 's.gif')) === 'still' && (fs.writeFileSync(path.join(D, 'n.mkv'), 'none'), await whyOf(path.join(D, 'n.mkv'), 'n.mkv')) === 'unreadable');

  /* ---- the preview's pictures ---- */
  let open = 0, changes = 0; const decode = async (b) => { open++; const p = spawnSync('ffmpeg', ['-v', 'error', '-f', 'mjpeg', '-i', 'pipe:0', '-vf', 'scale=1:1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'], { input: Buffer.from(b) }); return { width: 1, height: 1, grey: p.stdout[0], close() { open--; } }; };
  const st = new G.FrameStore(v.src, io, { side: 160, keep: 6, onChange: () => { changes++; }, decode }); ok('nothing at first', st.at(10) === null && st.stretch === null);
  st.want(10, 14, true); ok('the range and two seconds on either side', (await until(() => st.stretch?.done)) && st.stretch.from === 8 && st.stretch.to === 16 && st.stretch.count === 200 && st.stretch.rate === 25 && st.taken(8) && !st.taken(17) && changes > 0, st.stretch);
  await until(() => st.at(10.02) !== null); const near = (p, n) => Math.abs(p.grey - (20 + 2 * (n % 100) - 16) * 255 / 219) <= 3; ok('the picture of a moment', near(st.at(10.02), 250) && ((await until(() => st.at(12.1) !== null)), near(st.at(12.1), 302)), [st.at(10.02)?.grey, st.at(12.1)?.grey]);
  for (let i = 0; i < 20; i++) { st.at(9 + i / 10); await until(() => st.at(9 + i / 10) !== null); } ok('only a few kept decoded', open <= 6, open); ok('its JPEG for the strip', (await st.jpeg(11))?.[0] === 0xff);
  const n0 = calls.length; st.want(11, 15.5); await new Promise((x) => setTimeout(x, 400)); ok('a range inside it asks for nothing', !calls.slice(n0).some((c) => c[0] === 'ff'));
  st.want(20, 24); ok('one outside: the old pictures until the new come', st.stretch.from === 8 && (await until(() => st.stretch?.from === 18 && st.stretch.done)) && st.stretch.to === 26); await until(() => left().length === 1); ok('…and the old folder gone, not through the bin', left().length === 1 && !calls.some((c) => c[0] === 'bin'), left());
  st.want(1, 2, true); st.want(6, 7, true); ok('overtaken while it runs: only the last is kept', (await until(() => st.stretch?.from === 4 && st.stretch.done)) && (await until(() => left().length === 1)), [st.stretch, left()]);
  slow = 1; st.want(24, 28, true); await until(() => running.size); await st.close(); slow = 0; ok('closed: its run ended, its folder and its pictures gone', (await until(() => !running.size && !left().length)) && open === 0, [left(), open]);
  const bad = new G.FrameStore({ ...v.src, path: path.join(D, 'gone.mp4') }, io, { side: 160, keep: 4, onChange() {}, decode }); bad.want(1, 2, true); ok('a file that is gone: said, with its reason', (await until(() => bad.error)) && /No such file/.test(bad.error) && !bad.loading, bad.error); await bad.close(); ok('nothing left', await until(() => !left().length), left());

  /* ---- made ---- */
  const look = { fps: 10, width: 160, quality: 'best', lossyQ: 100, loop: 'n', loopN: 3 }; const p = G.withRange(G.newProject('p', v.src, look, false), 2, 4, false); const out = path.join(D, 'o.gif'); const shares = [];
  const m = await G.makeGif({ ...p, play: 'pingpong' }, 'j1', out, { onProgress: (x) => shares.push(x) }, io); const q = probe(out).streams[0]; const ask = calls.filter((c) => c[0] === 'gif').pop()[2];
  ok('a GIF: 38 pictures of 160×90, by the app\'s own encoder', m.maker === 'builtin' && m.frames === 38 && m.w === 160 && m.h === 90 && m.bytes === fs.statSync(out).size && q.width === 160 && q.height === 90, m);
  ok('the look handed over', ask.kind === 'frames' && ask.quality === 'best' && ask.lossy === 0 && ask.loop === 2 && ask.fps === 10 && ask.w === 160 && Math.abs(ask.len - 3.8) < 1e-9, ask); ok('its progress, to the end; its folder gone', shares[0] === 0.5 && shares.at(-1) === 1 && !left().length, [shares, left()]);
  const big = await G.guessSize(p, 'g1', {}, io); const whole = await G.makeGif(p, 'j2', path.join(D, 'w.gif'), {}, io); ok('the size told beforehand', big > 0 && Math.abs(big - whole.bytes) / whole.bytes < 0.35 && !left().length, [big, whole.bytes]);
  const err = await G.makeGif({ ...p, src: { ...p.src, path: path.join(D, 'gone.mp4') } }, 'j3', path.join(D, 'e.gif'), {}, io).then(() => '', (e) => e.message); ok('a failure in ffmpeg\'s own words, nothing left', /No such file/.test(err) && !fs.existsSync(path.join(D, 'e.gif')) && !left().length, err);
  const many = await G.makeGif({ ...G.withRange(p, 0, 30, false), play: 'pingpong', look: { ...p.look, fps: 30 } }, 'j4', out, {}, io).then(() => '', (e) => e.message); ok('too many pictures refused before anything runs', /1,?798/.test(many) && /1,?500/.test(many), many);
  const job = G.makeGif(G.withRange(p, 0, 30, false), 'j5', path.join(D, 'c.gif'), {}, io).then(() => '', (e) => e.message); await until(() => running.size); await G.cancelMake('j5'); ok('cancelled: said so, nothing left', (await job) === 'cancelled' && !left().length && !fs.existsSync(path.join(D, 'c.gif')), await job);

  /* ---- a phone ---- */
  delete globalThis.kurokawaTools; let core = true; const made = [];
  const plugin = { ffmpeg: ({ id, args }) => { calls.push(['pff', id, args]); return run(id, args); }, ffmpegCancel: async () => undefined, ffprobe: async ({ path: f }) => ({ json: JSON.stringify(probe(f)) }), writeTemp: async ({ name, text }) => ({ path: write(name, text) }), writeTempBytes: async ({ name, b64, sub }) => ({ path: write(name, Buffer.from(b64, 'base64'), sub) }), deletePath: async ({ path: f }) => { fs.rmSync(f, { recursive: true, force: true }); },
    filesList: async ({ path: f }) => ({ items: fs.readdirSync(f).map((name) => ({ name })) }), uriRead: async ({ path: f }) => { const b = fs.readFileSync(f); return { b64: b.toString('base64'), size: b.length, whole: true }; }, deviceInfo: async () => ({ rustCore: core ? '1' : null }), addListener: async () => ({ remove() {} }), mediaScan: async ({ path: f }) => { made.push(f); }, gifMake: async (o) => { calls.push(['make', o.id, o]); return core ? encode(o) : { code: 127, log: 'no-core' }; }, packStatus: async () => ({}) };
  globalThis.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { KurokawaTools: plugin } }; const ph = G.captureIO(); ok('the phone\'s side', ph.kind === 'android', ph.kind);
  if (ph.kind === 'android') {
    // 15 s at 800 px and 10 a second, turned round: more than a phone may keep in memory.
    const hd = path.join(D, 'hd.mp4'); ff(['-f', 'lavfi', '-i', `nullsrc=s=960x540:r=10:d=15,${grey},format=yuv420p`, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', hd]); const h = await G.openSource(hd, 'hd.mp4', ph); const back = path.join(D, 'k.gif');
    const n = calls.length; const x = await G.makeGif({ ...G.withRange(G.newProject('q', h.src, { ...look, width: 800, quality: 'small' }, true), 0, 15, true), play: 'reverse' }, 'k1', back, {}, ph); const mine = calls.slice(n); const mk = mine.find((c) => c[0] === 'make')[2];
    ok('turned round through a folder where memory would not do, then made by the plugin', mine.some((c) => c[0] === 'pff') && !mk.args.some((q0) => /reverse/.test(q0)) && x.maker === 'builtin' && x.frames > 100 && mk.w === 800 && !left().length, [x, left()]);
    const one = spawnSync('ffmpeg', ['-v', 'error', '-i', back, '-frames:v', '1', '-vf', 'scale=1:1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1']).stdout[0]; ok('…its first picture the last moment; the gallery told of it', Math.abs(one - (20 + 2 * 49 - 16) * 255 / 219) < 5 && made.includes(back), one);
    // Capture's own GIFs and «frames → GIF» on that phone: the same encoder, with the quality and the loop asked for.
    const cap = { src: v.src.path, start: 2, end: 4, width: 160, fps: 10, subs: null, index: 0, srcW: 320, srcH: 180, quality: 'best', motion: 100, lossy: 0, loop: 2 }; const E = G.currentGifEncoder(); const n1 = calls.length; const cg = path.join(D, 'cap.gif'); await E.encode({ ...cap, out: cg, id: 'c1' }, ph, []); const cm = calls.slice(n1).filter((c) => c[0] === 'make')[0]?.[2]; const cp = probe(cg).streams[0];
    ok('Capture on a phone: made by that encoder, not ffmpeg\'s palette', cm && cm.quality === 'best' && cm.loop === 2 && cm.w === 160 && cm.h === 90 && !calls.slice(n1).some((c) => c[0] === 'pff') && cp.width === 160 && cp.height === 90, cm); const guess = await E.estimate({ ...cap, out: cg, id: 'c2' }, ph), size = fs.statSync(cg).size; ok('…and its size told beforehand', guess > 0 && Math.abs(guess - size) / size < 0.35 && !left().length, [guess, size, left()]);
    const pics = [0, 1, 2].map((i) => { const f = path.join(D, `p${i}.png`); ff(['-f', 'lavfi', '-i', `testsrc=s=100x60:r=1:d=1,hue=h=${i * 90}`, '-frames:v', '1', f]); return f; }); const sg = path.join(D, 'stills.gif'); const sm = await G.phoneFromStills({ id: 's1', files: pics, out: sg, fps: 4, maxWidth: 80, quality: 'balanced', loop: 0 }, ph); ok('pictures into a GIF', sm.frames === 3 && probe(sg).streams[0].width === 80 && !left().length, [sm, left()]);
    core = false; const y = await G.makeGif(G.withRange(p, 0, 1, true), 'k2', path.join(D, 'b.gif'), {}, ph); ok('a build without it: ffmpeg\'s palette', y.maker === 'basic' && y.bytes > 0 && probe(path.join(D, 'b.gif')).streams[0].width === 160 && !left().length, [y, left()]);
    const n2 = calls.length; const cb = path.join(D, 'cap2.gif'); await E.encode({ ...cap, out: cb, id: 'c3' }, ph, []); ok('…in Capture too', calls.slice(n2).some((c) => c[0] === 'pff') && probe(cb).streams[0].width === 160);
  }

  /* ---- the crop's handles ---- */
  const B = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }; const same = (x, y) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(x[k] - y[k]) < 1e-9);
  ok('a side, a corner, the whole box moved', same(G.dragBox(B, 'e', 0.1, 0.5, null), { x: 0.2, y: 0.2, w: 0.5, h: 0.4 }) && same(G.dragBox(B, 'nw', -0.1, 0.1, null), { x: 0.1, y: 0.3, w: 0.5, h: 0.3 }) && same(G.dragBox(B, 'in', 0.9, -0.9, null), { x: 0.6, y: 0, w: 0.4, h: 0.4 }));
  ok('held inside, never turned inside out', same(G.dragBox(B, 'e', 5, 0, null), { x: 0.2, y: 0.2, w: 0.8, h: 0.4 }) && Math.abs(G.dragBox(B, 'e', -5, 0, null).w - 0.04) < 1e-9 && Math.abs(G.dragBox(B, 'w', 5, 0, null).x - 0.56) < 1e-9);
  let held = true; for (const e of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) for (const [dx, dy] of [[0.3, 0.1], [-0.3, -0.7], [0.9, 0.9], [-0.05, 0.02]]) for (const k of [1, 0.5, 2]) { const b0 = k === 1 ? B : { x: 0.3, y: 0.3, w: 0.2 * k, h: 0.2 }; const b = G.dragBox(b0, e, dx, dy, k); held = held && Math.abs(b.w / b.h - k) < 1e-6 && b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= 1 + 1e-9 && b.y + b.h <= 1 + 1e-9 && b.w > 0.03 && b.h > 0.015; } ok('held to a shape from every handle, always inside', held);
  ok('a corner held to a shape grows from the one across', same(G.dragBox(B, 'se', 0.2, 0.05, 1), { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }) && same(G.dragBox(B, 'nw', -0.1, 0, 1), { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }));
  console.log(fails ? `gifmake: ${fails} FAILED, ${passes} passed` : `gifmake: all ${passes} passed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
