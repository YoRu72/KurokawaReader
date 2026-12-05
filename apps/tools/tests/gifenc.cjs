// node tests/gifenc.cjs: the app's own GIF encoder (desktop-tauri/src-tauri/src/gifenc.rs) in its two stages, as the
// PC shell runs it (vtgif.rs): stage 1, ffmpeg turns a made-up clip's range into raw RGBA frames on a pipe (the
// arguments from the page's twin of the shell's planner, src/capture/clipPlan.ts gifFramesArgs — the same table as
// burnplan.rs); stage 2, the encoder (compiled here with rustc from tests/native/gifcli.rs, which is gifenc.rs behind a
// small command) converts them. Checked: every setting (Smaller / Balanced / Best, lossy LZW, motion quality, fast)
// against ffmpeg's palette path on the same frames — time (never more than about twice) and size; the GIFs decoded by
// the browser (ImageDecoder) and compared with the frames (a PSNR floor per quality); the loop block, the delays (no
// drift: they add up to the clip's length, none under 2 cs); «frames → GIF» from still pictures; and the engine's
// GifEncoder swap (job.ts autoGif): with a shell that has kt:gif the request goes there (quality, loop, the range),
// without it ffmpeg's path is taken. KT_REQUIRE_FFMPEG=1 / KT_REQUIRE_RUSTC=1 make ffmpeg / rustc required (else the
// test says what it skipped). CAP_SHOTS=<folder>: GIF1-compare.png there. KR_REAL_VIDEO: 3 s of that file at each
// quality, written only to CAP_SHOTS (never into the repository).
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http');
const { execFileSync, spawn } = require('node:child_process');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); } };
const has = (cmd, arg) => { try { execFileSync(cmd, [arg], { stdio: 'ignore' }); return true; } catch { return false; } };
const SHOTS = process.env.CAP_SHOTS || ''; const REAL = process.env.KR_REAL_VIDEO || '';
const ROOT = path.join(__dirname, '..');

if (!has('ffmpeg', '-version') || !has('rustc', '--version')) {
  const need = !has('ffmpeg', '-version') ? 'ffmpeg' : 'rustc';
  if ((need === 'ffmpeg' && process.env.KT_REQUIRE_FFMPEG) || (need === 'rustc' && process.env.KT_REQUIRE_RUSTC)) { console.log(`FAIL ${need} is required here`); process.exit(1); }
  console.log(`${need} not available - gifenc skipped`); process.exit(0);
}
const bundle = (entry, platform) => esbuild.buildSync({ entryPoints: [entry], bundle: true, write: false, format: platform === 'node' ? 'cjs' : 'iife', globalName: platform === 'node' ? undefined : 'KT', platform, loader: { '.woff2': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'silent' }).outputFiles[0].text;
const m = { exports: {} }; new Function('module', 'exports', 'require', bundle(path.join(ROOT, 'src/capture/clipPlan.ts'), 'node'))(m, m.exports, require); const C = m.exports;

const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-gifenc-'));
const CLI = path.join(D, process.platform === 'win32' ? 'gifcli.exe' : 'gifcli');
execFileSync('rustc', ['--edition', '2021', '-O', path.join(__dirname, 'native/gifcli.rs'), '-o', CLI], { stdio: 'inherit' });

/** Stage 1 (ffmpeg, frames on its stdout) piped into stage 2 (the encoder) → its JSON line and the time. */
function twoStage(args, w, h, fps, q, out, extra = []) {
  return new Promise((res, rej) => {
    const t0 = process.hrtime.bigint(); const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] }); const enc = spawn(CLI, [String(w), String(h), String(fps), q.quality, q.loop ?? '0', out, ...extra], { stdio: ['pipe', 'pipe', 'pipe'] });
    ff.stdout.pipe(enc.stdin); let so = ''; let se = ''; enc.stdout.on('data', (b) => { so += b; }); ff.stderr.on('data', (b) => { se += b; }); enc.stderr.on('data', (b) => { se += b; });
    let left = 2; let codes = []; const end = (c) => { codes.push(c); if (--left) return; const ms = Number(process.hrtime.bigint() - t0) / 1e6; if (codes.some((x) => x !== 0)) rej(new Error(se.slice(-400))); else res({ ...JSON.parse(so), wall: ms }); };
    ff.on('close', end); enc.on('close', end);
  });
}
const timeRun = (args) => { const t0 = process.hrtime.bigint(); execFileSync('ffmpeg', args, { stdio: 'ignore' }); return Number(process.hrtime.bigint() - t0) / 1e6; };
/** The GIF's blocks: loop block, delays, frames. */
function gifInfo(b) {
  let p = 13; if (b[10] & 0x80) p += 3 * (1 << ((b[10] & 7) + 1)); const o = { loop: null, delays: [], frames: 0, local: 0 };
  const skip = (q) => { while (b[q]) q += b[q] + 1; return q + 1; };
  while (p < b.length && b[p] !== 0x3b) {
    if (b[p] === 0x21 && b[p + 1] === 0xf9) { o.delays.push(b[p + 4] | (b[p + 5] << 8)); p += 8; }
    else if (b[p] === 0x21 && b[p + 1] === 0xff) { if (b.slice(p + 3, p + 14).toString() === 'NETSCAPE2.0') o.loop = b[p + 16] | (b[p + 17] << 8); p = skip(p + 14); }
    else if (b[p] === 0x21) p = skip(p + 2);
    else if (b[p] === 0x2c) { o.frames++; let q = p + 10; if (b[p + 9] & 0x80) { o.local++; q += 3 * (1 << ((b[p + 9] & 7) + 1)); } p = skip(q + 1); }
    else break;
  }
  return o;
}

(async () => {
  // A made-up clip: 1.5 s of a fractal zoom (fine detail, colour everywhere), then 1.5 s of a test card (flat areas,
  // a moving part) — a scene change in the middle.
  const clip = path.join(D, 'clip.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=s=960x540:r=24,trim=duration=1.5', '-f', 'lavfi', '-i', 'testsrc=s=960x540:r=24:d=1.5', '-filter_complex', '[0][1]concat=n=2:v=1,format=yuv420p', '-c:v', 'libx264', '-crf', '18', clip]);
  const q = { input: clip, out: 'pipe:1', a: 0, b: 3, output: 'gif', shape: 'original', cropPos: 0.5, srcW: 960, srcH: 540, res: 'keep', quality: 'balanced', mute: true, subs: 'none', copy: false, gifFps: 12, gifWidth: 480 };
  const [W, H] = C.gifFrameSize(q); ok('stage 1: the frames\' size from the planner (480×270)', W === 480 && H === 270, [W, H]);
  const fargs = C.gifFramesArgs(q, 'pipe:1');
  ok('stage 1: raw RGBA on a pipe, no progress lines mixed in', fargs.slice(-4).join(' ') === '-nostats -f rawvideo pipe:1' && fargs.includes('rgba') && !fargs.includes('-progress'));
  const raw = execFileSync('ffmpeg', ['-v', 'error', ...fargs], { maxBuffer: 1 << 28 }); const nFrames = raw.length / (W * H * 4);
  ok('stage 1: 36 whole frames (3 s at 12 fps)', nFrames === 36, nFrames);
  fs.writeFileSync(path.join(D, 'frames.rgba'), raw);

  // ffmpeg's palette path (the one kept as the fallback) on the same range, then ours at each setting.
  const oldOut = path.join(D, 'old.gif'); const oldArgs = C.clipArgsFor({ ...q, out: oldOut }, '');
  timeRun(['-v', 'error', ...oldArgs]); // (warm the cache)
  const oldMs = Math.min(timeRun(['-v', 'error', ...oldArgs]), timeRun(['-v', 'error', ...oldArgs])); const oldBytes = fs.statSync(oldOut).size;
  const SETTINGS = [
    ['Smaller', { quality: 'smaller' }, []], ['Balanced', { quality: 'balanced' }, []], ['Best', { quality: 'best' }, []],
    ['Balanced, lossless LZW', { quality: 'balanced' }, ['-', '0']], ['Balanced, lossy 80', { quality: 'balanced' }, ['-', '80']],
    ['Balanced, motion 20', { quality: 'balanced' }, ['20', '-']], ['Balanced, motion 100', { quality: 'balanced' }, ['100', '-']], ['Balanced, fast', { quality: 'balanced' }, ['-', '-', 'fast']],
  ];
  const rows = [{ name: 'ffmpeg palette path (old)', ms: oldMs, bytes: oldBytes, file: oldOut }];
  for (const [name, s, extra] of SETTINGS) {
    const out = path.join(D, `new-${rows.length}.gif`); const runs = [];
    for (let k = 0; k < 2; k++) runs.push(await twoStage(fargs, W, H, 12, s, out, extra));
    const r = runs[0].wall < runs[1].wall ? runs[0] : runs[1]; rows.push({ name, ms: r.wall, enc: r.ms, bytes: r.bytes, file: out, local: r.local, reused: r.reused, out: r.framesOut });
    ok(`${name}: the file is what the encoder says`, fs.statSync(out).size === r.bytes, [fs.statSync(out).size, r.bytes]);
    ok(`${name}: not slower than about twice ffmpeg's path (${r.wall.toFixed(0)} ms vs ${oldMs.toFixed(0)} ms)`, r.wall <= oldMs * 2 + 250, [r.wall, oldMs]);
    const gi = gifInfo(fs.readFileSync(out));
    ok(`${name}: loops for ever, delays add up to 3 s, none under 2 cs`, gi.loop === 0 && gi.delays.reduce((a, b) => a + b, 0) === 300 && gi.delays.every((d) => d >= 2), gi);
  }
  const by = (n) => rows.find((r) => r.name === n);
  ok('sizes: Smaller < Balanced < Best', by('Smaller').bytes < by('Balanced').bytes && by('Balanced').bytes < by('Best').bytes, rows.map((r) => r.bytes));
  ok('lossy LZW makes it smaller: lossless > default > lossy 80', by('Balanced, lossless LZW').bytes > by('Balanced').bytes && by('Balanced').bytes > by('Balanced, lossy 80').bytes, [by('Balanced, lossless LZW').bytes, by('Balanced').bytes, by('Balanced, lossy 80').bytes]);
  ok('motion quality: more smoothing, smaller', by('Balanced, motion 20').bytes < by('Balanced, motion 100').bytes);
  ok('per-frame palettes: more than one table over the clip (Best)', by('Best').local > 1, by('Best'));
  const once = path.join(D, 'once.gif'); await twoStage(fargs, W, H, 12, { quality: 'balanced', loop: 'once' }, once);
  ok('played once: no loop block', gifInfo(fs.readFileSync(once)).loop === null);

  // «frames → GIF»: six stills (PNG) made into one GIF at 4 fps, 320 wide.
  const sd = path.join(D, 'stills'); fs.mkdirSync(sd); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', clip, '-vf', 'fps=2', path.join(sd, "it's %02d.png")]);
  const files = fs.readdirSync(sd).sort().map((f) => path.join(sd, f));
  ok('the stills list: each 1/fps s, the last twice, quotes kept', C.imagesList(['C:\\s\\a 1.png', "/s/it's.jpg"], 10) === "ffconcat version 1.0\nfile 'C:/s/a 1.png'\nduration 0.100000\nfile '/s/it'\\''s.jpg'\nduration 0.100000\nfile '/s/it'\\''s.jpg'\n");
  const list = path.join(D, 'stills.txt'); fs.writeFileSync(list, C.imagesList(files, 4)); const [sw, sh] = C.imagesSize(960, 540, 320);
  const st = await twoStage(C.imagesFramesArgs(list, 4, sw, sh), sw, sh, 4, { quality: 'balanced' }, path.join(D, 'stills.gif'));
  const sgi = gifInfo(fs.readFileSync(path.join(D, 'stills.gif')));
  ok(`frames → GIF: ${files.length} stills, ${files.length} frames, ${files.length / 4} s`, files.length === 6 && st.framesIn === 6 && sgi.delays.reduce((a, b) => a + b, 0) === 150, { st, sgi });

  // The browser decodes them; each frame against stage 1's frame.
  const web = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (u.startsWith('/f/')) { const f = path.join(D, path.basename(u)); if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(fs.readFileSync(f)); } }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><meta charset="utf-8"><body></body>');
  }).listen(0, '127.0.0.1'); await new Promise((r) => web.once('listening', r)); const base = `http://127.0.0.1:${web.address().port}`;
  const { chromium } = require('playwright'); const br = await chromium.launch(); const p = await br.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(base + '/');
  const measure = (name) => p.evaluate(async ([name, W, H]) => {
    const ref = new Uint8Array(await (await fetch('/f/frames.rgba')).arrayBuffer()); const gif = await (await fetch('/f/' + name)).arrayBuffer();
    const dec = new ImageDecoder({ data: gif, type: 'image/gif' }); await dec.tracks.ready; const n = dec.tracks.selectedTrack.frameCount;
    const c = new OffscreenCanvas(W, H); const g = c.getContext('2d', { willReadFrequently: true }); const ps = []; let tdur = 0;
    for (let i = 0; i < n; i++) {
      // (The source frame shown when this one begins: the delays are rounded centiseconds, so the nearest 1/12 s.)
      const { image } = await dec.decode({ frameIndex: i }); const k = Math.min(35, Math.round((tdur / 1000) * 12)); tdur += (image.duration || 0) / 1000; g.clearRect(0, 0, W, H); g.drawImage(image, 0, 0); image.close();
      const px = g.getImageData(0, 0, W, H).data; const off = k * W * H * 4;
      let se = 0; for (let j = 0; j < W * H; j++) for (let ch = 0; ch < 3; ch++) { const d = px[j * 4 + ch] - ref[off + j * 4 + ch]; se += d * d; }
      ps.push(10 * Math.log10((255 * 255) / (se / (W * H * 3) || 1e-9)));
    }
    return { n, mean: ps.reduce((a, b) => a + b, 0) / ps.length, min: Math.min(...ps) };
  }, [name, W, H]);
  const FLOORS = { 'ffmpeg palette path (old)': 0, Smaller: 31, Balanced: 35, Best: 38, 'Balanced, lossless LZW': 35, 'Balanced, lossy 80': 32, 'Balanced, motion 20': 34, 'Balanced, motion 100': 35, 'Balanced, fast': 34 };
  for (const r of rows) {
    const mres = await measure(path.basename(r.file)); r.psnr = mres.mean; r.minPsnr = mres.min;
    if (r.name !== 'ffmpeg palette path (old)') ok(`${r.name}: decoded by the browser, mean PSNR ${mres.mean.toFixed(1)} dB ≥ ${FLOORS[r.name]}`, mres.mean >= FLOORS[r.name] && mres.n === r.out, mres);
  }
  ok('Best is closer to the frames than ffmpeg\'s path', by('Best').psnr > rows[0].psnr, [by('Best').psnr, rows[0].psnr]);
  console.log('\nsetting                       ms (wall)   bytes      PSNR mean/min dB');
  for (const r of rows) console.log(`${r.name.padEnd(30)}${r.ms.toFixed(0).padStart(6)}   ${String(r.bytes).padStart(9)}   ${r.psnr.toFixed(1)} / ${r.minPsnr.toFixed(1)}`);

  // The engine's swap: job.ts's default GIF encoder takes the shell's kt:gif when there is one, ffmpeg's path otherwise.
  await p.addScriptTag({ content: bundle(path.join(ROOT, 'src/capture/job.ts'), 'browser') });
  const calls = await p.evaluate(async () => {
    const seen = []; const io = { kind: 'pc' };
    window.kurokawaTools = { gif: async (o) => { seen.push(['gif', o]); return { code: 0, out: o.out, bytes: 1 }; }, gifCancel: async () => undefined, ffmpeg: async (o) => { seen.push(['ffmpeg', o.args]); return { code: 0, log: '' }; } };
    const ask = { src: '/v/made-up.mkv', start: 2, end: 5, out: '/o/a.gif', width: 480, fps: 12, subs: null, id: 'g1', index: 0, quality: 'best', loop: 0, srcW: 1920, srcH: 1080 };
    await KT.currentGifEncoder().encode(ask, io, []);
    delete window.kurokawaTools.gif; await KT.currentGifEncoder().encode(ask, io, []);
    const calls0 = seen.slice(); window.kurokawaTools.gif = async () => ({ code: 255, cancelled: true }); let msg = ''; try { await KT.currentGifEncoder().encode(ask, io, []); } catch (e) { msg = String(e.message); }
    // (An older shell that answers anything with nothing: ffmpeg's path.)
    window.kurokawaTools.gif = async () => undefined; seen.length = 0; await KT.currentGifEncoder().encode(ask, io, []); const older = seen.map((x) => x[0]);
    return { seen: calls0, msg, older };
  });
  const g0 = calls.seen[0];
  ok('the swap: with kt:gif the shell encodes it (range, quality, loop, size)', g0 && g0[0] === 'gif' && g0[1].a === 2 && g0[1].b === 5 && g0[1].quality === 'best' && g0[1].loop === 0 && g0[1].gifWidth === 480 && g0[1].subs === 'none', g0);
  ok('the swap: without it, ffmpeg\'s palette path', calls.seen[1] && calls.seen[1][0] === 'ffmpeg' && calls.seen[1][1].join(' ').includes('palettegen'), calls.seen[1]);
  ok('the swap: a cancel from the shell is a cancel', calls.msg === 'cancelled', calls.msg);
  ok('the swap: an older shell with no real kt:gif reply: ffmpeg\'s path', calls.older.join() === 'ffmpeg', calls.older);

  // For the owner: the first frames side by side with a heat map of the error, sizes in the captions.
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const pick = [rows[0], by('Smaller'), by('Balanced'), by('Best')];
    const png = await p.evaluate(async ([items, W, H]) => {
      const ref = new Uint8Array(await (await fetch('/f/frames.rgba')).arrayBuffer()); const CAP = 30; const fr = 6; // (the fractal: the hardest frame)
      const cv = document.createElement('canvas'); cv.width = W * 2; cv.height = (H + CAP) * items.length; const g = cv.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height);
      for (let r = 0; r < items.length; r++) {
        const it = items[r]; const dec = new ImageDecoder({ data: await (await fetch('/f/' + it.file)).arrayBuffer(), type: 'image/gif' }); await dec.tracks.ready;
        const n = dec.tracks.selectedTrack.frameCount; const { image } = await dec.decode({ frameIndex: Math.min(fr, n - 1) }); const y = r * (H + CAP);
        g.drawImage(image, 0, y + CAP); image.close(); const px = g.getImageData(0, y + CAP, W, H); const hm = g.createImageData(W, H); const off = fr * W * H * 4;
        for (let j = 0; j < W * H; j++) { let e = 0; for (let ch = 0; ch < 3; ch++) e += Math.abs(px.data[j * 4 + ch] - ref[off + j * 4 + ch]); const v = Math.min(255, e * 2); hm.data[j * 4] = v; hm.data[j * 4 + 1] = v * 0.35; hm.data[j * 4 + 2] = 255 - v; hm.data[j * 4 + 3] = 255; }
        g.putImageData(hm, W, y + CAP); g.fillStyle = '#eee'; g.font = '15px sans-serif'; g.fillText(`${it.name} — ${(it.bytes / 1024).toFixed(0)} KB, ${it.ms.toFixed(0)} ms, PSNR ${it.psnr.toFixed(1)} dB   |   error heat map (blue none, red large)`, 8, y + 20);
      }
      return cv.toDataURL('image/png');
    }, [pick.map((r) => ({ name: r.name, file: path.basename(r.file), bytes: r.bytes, ms: r.ms, psnr: r.psnr })), W, H]);
    fs.writeFileSync(path.join(SHOTS, 'GIF1-compare.png'), Buffer.from(png.split(',')[1], 'base64')); console.log('shot:', path.join(SHOTS, 'GIF1-compare.png'));
  }
  ok('no page errors', !errors.length, errors);
  await br.close(); web.close();

  // The lent file (only when given): 3 s at each quality, kept out of the repository.
  if (REAL && SHOTS) {
    const rq = { ...q, input: REAL, a: 400, b: 403, srcW: 1920, srcH: 1080 }; const ra = C.gifFramesArgs(rq, 'pipe:1'); const [rw, rh] = C.gifFrameSize(rq);
    const ro = path.join(SHOTS, 'GIF1-real-old.gif'); const rms = timeRun(['-v', 'error', ...C.clipArgsFor({ ...rq, out: ro }, '')]); console.log(`REAL old path: ${fs.statSync(ro).size} bytes, ${rms.toFixed(0)} ms`);
    for (const qq of ['smaller', 'balanced', 'best']) { const r = await twoStage(ra, rw, rh, 12, { quality: qq }, path.join(SHOTS, `GIF1-real-${qq}.gif`)); console.log(`REAL ${qq}: ${r.bytes} bytes, ${r.wall.toFixed(0)} ms`); }
  } else if (REAL) console.log('KR_REAL_VIDEO set without CAP_SHOTS - the real-file part needs a folder outside the repository');
  fs.rmSync(D, { recursive: true, force: true });
  console.log(fails ? `gifenc: ${fails} FAILED, ${passes} passed` : `gifenc: all ${passes} passed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL the test ran to its end', e && e.stack || e); fs.rmSync(D, { recursive: true, force: true }); process.exit(1); });
