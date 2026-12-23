// node tests/gifplan.cjs: a GIF project (src/gif/project.ts) and its one planner (src/gif/plan.ts). Pure rules first
// (ranges, speeds, the crop through turns and mirrors, there-and-back without a repeated end, sizes, layers' times, a
// kept project cleaned), then the plans run by this machine's own ffmpeg on clips made here, in which every picture's
// grey says its number: the raw frames prove the order, the moments, the crop, the turn, a layer's place and times,
// the bars; the same frames through the app's encoder (tests/native/gifcli.rs) prove the GIF's count, delays and loop.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { execFileSync, spawnSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..'); let fails = 0, passes = 0;
const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 400)); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (c) => spawnSync(c, ['-version'], { stdio: 'ignore' }).status === 0 || spawnSync(c, ['--version'], { stdio: 'ignore' }).status === 0;
if (!has('ffmpeg')) { if (process.env.KT_REQUIRE_FFMPEG) { console.log('ffmpeg is needed'); process.exit(1); } console.log('ffmpeg not available - gifplan skipped'); process.exit(0); }
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-gifplan-')); process.on('exit', () => fs.rmSync(D, { recursive: true, force: true }));
fs.writeFileSync(path.join(D, 'in.ts'), `export * from ${JSON.stringify(path.join(ROOT, 'src/gif/project.ts'))}; export * from ${JSON.stringify(path.join(ROOT, 'src/gif/plan.ts'))}; export { cleanLook } from ${JSON.stringify(path.join(ROOT, 'src/capture/gifLook.ts'))}; export { newBar, newText, newShape } from ${JSON.stringify(path.join(ROOT, 'src/gif/layers.ts'))};`);
require(path.join(ROOT, 'node_modules/esbuild')).buildSync({ entryPoints: [path.join(D, 'in.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: path.join(D, 'g.cjs'), logLevel: 'error' });
const G = require(path.join(D, 'g.cjs'));

/* ---------- the rules ---------- */
const V = { kind: 'video', name: 'v', path: path.join(D, 'clip.mkv'), w: 320, h: 180, dur: 4, fps: 25 };
const look = { fps: 10, width: 160 };
{
  const long = { ...V, dur: 1400 }; const p = G.newProject('a', long, look, true, 600);
  ok('new: five seconds from the moment asked, the rest as it is', p.a === 600 && p.b === 605 && p.speed === 1 && p.play === 'forward' && p.look.fps === 10 && G.isWhole(p), p);
  ok('a phone holds 15 s, a computer 30', G.withRange(p, 100, 200, true).b === 115 && G.withRange(p, 100, 200, false).b === 130);
  ok('the end that moved stays', G.withRange(p, 100, 200, true, 'b').a === 185);
  ok('twice the speed holds twice the stretch, half the speed half', G.withRange(G.withSpeed(p, 2, true), 0, 100, true).b === 30 && G.withSpeed(G.withRange(p, 0, 15, true), 0.5, true).b === 7.5);
  ok('never past the source, never empty', eq((({ a, b }) => [a, b])(G.withRange(p, 1399.95, 2000, true)), [1399.8, 1400]));
  ok('forward, backwards, there and back with neither end twice', eq(G.orderOf(4, 'forward'), [0, 1, 2, 3]) && eq(G.orderOf(4, 'reverse'), [3, 2, 1, 0]) && eq(G.orderOf(4, 'pingpong'), [0, 1, 2, 3, 2, 1]) && eq(G.orderOf(2, 'pingpong'), [0, 1]) && eq(G.orderOf(1, 'pingpong'), [0]));
  ok('too many pictures is said', G.tooMany({ ...G.withRange(p, 0, 30, false), play: 'pingpong', look: { ...p.look, fps: 30 } }) === 1798 && G.tooMany(p) === null);
  const b = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }; let round = true;
  for (const turn of [0, 90, 180, 270]) for (const flipH of [false, true]) for (const flipV of [false, true]) { const q = { turn, flipH, flipV }; const back = G.fromView(q, G.toView(q, b)); round = round && ['x', 'y', 'w', 'h'].every((k) => Math.abs(back[k] - b[k]) < 1e-9); }
  ok('a box to the screen and back through every turn and mirror', round);
  const t = G.turnRight({ ...p, crop: b }); const v0 = G.toView(p, b), v1 = G.toView(t, b); ok('a quarter turn right: what was at the top is at the right', Math.abs(v1.x - (1 - v0.y - v0.h)) < 1e-9 && Math.abs(v1.y - v0.x) < 1e-9);
  const m = G.mirror(t); const v2 = G.toView(m, b); ok('mirrored as seen, though it lies on its side', Math.abs(v2.x - (1 - v1.x - v1.w)) < 1e-9 && Math.abs(v2.y - v1.y) < 1e-9 && m.flipV && !m.flipH);
  const sq = G.cropTo(p, '1:1'); ok('a square: 180×180 from the middle', eq(G.cropPx(sq), [180, 180, 70, 0]), G.cropPx(sq));
  const tall = G.cropTo(G.turnRight(p), '9:16'); const s = G.sizes(tall); ok('9:16 of a picture turned upright: all of it', G.isWhole(tall) && s.w === 160 && s.h === 284, s);
  ok('never wider than the crop', G.sizes({ ...sq, look: { ...p.look, width: 800 } }).w === 180);
  const bars = G.sizes({ ...p, bars: { top: { ...G.newBar(), on: true, h: 0.2 }, bottom: { ...G.newBar(), on: true, h: 0.1 } } }); ok('bars: over and under the picture, even numbers', bars.pw === 160 && bars.ph === 90 && bars.top === 18 && bars.h === 118, bars);
  ok('a layer from a moment to a moment, at any speed', eq(G.layerSpan(G.withRange(G.withSpeed(p, 2, true), 600, 604, true), { from: 601, to: 602 }, 20), [5, 9]) && G.layerSpan(p, { from: 0, to: 10 }, 50) === null && eq(G.layerSpan(p, { from: null, to: null }, 50), [0, 49]));
  const kept = JSON.parse(JSON.stringify({ ...sq, soft: true, cuts: [601.2], holds: [{ at: 602, for: 0.5 }], limit: 5e6, layers: [G.newText('l', 'سلام', { to: 601 }), G.newShape('s', 'arrow', { fill: '#ffffff', turn: 45 })] }));
  ok('kept and read again: the same', require('node:util').isDeepStrictEqual(G.cleanProject(kept, true), kept), G.cleanProject(kept, true));
  ok('nonsense made sane, another version refused', G.cleanProject({ v: 2, id: 'a', src: V }) === null && G.cleanProject({ v: 1, id: 'a', src: { ...V, path: '' } }) === null && (() => { const c = G.cleanProject({ v: 1, id: 'a', src: V, a: -5, b: 'x', crop: { x: 9, w: 0 }, turn: 45, speed: 99, play: '?', bars: { top: { on: true, h: 9, color: 'red' } }, layers: [1, { id: 2 }, { id: 'x', kind: 'text', text: 5, size: 99 }, { id: 'x', kind: 'emoji', text: '!' }], cuts: ['a'], holds: [{ at: 1 }] }); return c && c.a === 0 && c.b === 4 && c.turn === 0 && c.speed === 4 && c.play === 'forward' && c.bars.top.h === 0.6 && c.bars.top.color === '#ffffff' && c.layers.length === 1 && c.layers[0].size === 0.4 && c.layers[0].text === '' && !c.cuts.length && !c.holds.length; })());
}

/* ---------- the plans, run ---------- */
const ff = (args) => spawnSync('ffmpeg', args, { maxBuffer: 1 << 30 });
// (Every picture's grey: 20 + 2 × its number; a white block at the top left of the source shows its turn.)
const geq = "geq=lum='if(lt(X,80)*lt(Y,45),235,20+2*N)':cb=128:cr=128";
ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', `nullsrc=s=320x180:r=25:d=4,${geq},format=yuv420p`, '-c:v', 'ffv1', '-g', '10', V.path]);
const Y = (v) => Math.round((v - 16) * 255 / 219); const grey = (k) => Y(20 + 2 * k);   // (as RGB)
/** The plan's raw frames, whichever way it goes (its lists written, the folder's pictures read back in order). */
function run(p, o) {
  const plan = G.planGif(p, o); const put = (args, m) => args.map((a) => Object.entries(m).reduce((s, [k, v]) => s.split(k).join(v), a)); const m = {}; for (const f of plan.files) { const at = path.join(D, f.name); fs.writeFileSync(at, f.text); m[f.token] = at; }
  if (plan.pre) { const w = fs.mkdtempSync(path.join(D, 'work-')); const r = ff(put(plan.pre.args, { ...m, '{work}': w })); if (r.status !== 0) return { plan, err: String(r.stderr).slice(-300), n: 0 }; const names = fs.readdirSync(w).sort(); const l = path.join(w, 'order.txt'); fs.writeFileSync(l, G.orderedList(names.map((x) => path.join(w, x)), p.play)); m['{order}'] = l; plan.wrote = names.length; }
  const r = ff(put(plan.args, m)); const size = plan.w * plan.h * 4; const n = r.stdout.length / size;
  const px = (k, x, y) => [...r.stdout.subarray((k * plan.w * plan.h + y * plan.w + x) * 4 + k * 0, (k * plan.w * plan.h + y * plan.w + x) * 4 + 3)];
  return { plan, raw: r.stdout, n, px, err: r.status === 0 ? '' : String(r.stderr).slice(-300) };
}
const near = (a, b, d = 3) => Math.abs(a - b) <= d;
const base = () => G.withRange(G.newProject('a', V, look, true), 1, 2.6, true);   // 16 pictures at 10 a second: the source's 25, 27.5, 30…
/** Which of the source's pictures each frame shows, by its grey at a point away from the white block. */
const shown = (r, x, y) => Array.from({ length: r.n }, (_, k) => (r.px(k, x, y)[0] / (255 / 219) + 16 - 20) / 2);
const want = (p, x, i) => (p.a + (i / p.look.fps) * p.speed) * 25;
const follows = (p, r, x, y, order) => r.n === order.length && shown(r, x, y).every((got, k) => Math.abs(got - Math.floor(want(p, x, order[k]) + 1e-6)) < 0.5);
{
  const p = base(); const f = run(p); ok('forward: 16 pictures of 160×90, each its own moment', !f.err && f.plan.w === 160 && f.plan.h === 90 && f.plan.frames === 16 && follows(p, f, 120, 70, G.orderOf(16, 'forward')), { e: f.err, n: f.n, s: f.n ? shown(f, 120, 70) : 0 });
  const rev = { ...p, play: 'reverse' }; const b = run(rev); ok('backwards: the same moments the other way', follows(rev, b, 120, 70, G.orderOf(16, 'reverse')) && !b.plan.pre, { e: b.err, n: b.n });
  const pp = { ...p, play: 'pingpong' }; const a = run(pp); ok('there and back: 30 pictures, neither end twice', a.plan.frames === 30 && follows(pp, a, 120, 70, G.orderOf(16, 'pingpong')), { e: a.err, n: a.n, s: a.n ? shown(a, 120, 70) : 0 });
  const viaR = run(rev, { memory: 1000 }), viaP = run(pp, { memory: 1000 }); ok('too much for the memory: through a folder, the same pictures', !!viaR.plan.pre && viaR.plan.wrote === 16 && viaP.plan.wrote === 16 && viaR.raw.equals(b.raw) && viaP.raw.equals(a.raw), { e: viaR.err || viaP.err, n: [viaR.n, viaP.n] });
  const fast = G.withRange(G.withSpeed(p, 2, true), 0, 4, true); const q = run(fast); ok('twice the speed: 4 s in 2, 20 pictures', follows(fast, q, 120, 70, G.orderOf(20, 'forward')), { e: q.err, n: q.n });
  const slow = G.withRange(G.withSpeed(p, 0.5, true), 1, 2, true); const s = run(slow); ok('half the speed: 1 s in 2, 20 pictures', follows(slow, s, 120, 70, G.orderOf(20, 'forward')), { e: s.err, n: s.n, s: s.n ? shown(s, 120, 70) : 0 });
  const end = G.withRange(p, 3, 4, true); const e = run(end); ok('to the very end: every picture there', e.n === 10 && shown(e, 120, 70).every((g, k) => near(g, 75 + k * 2.5, 1.3)), { n: e.n });
  const smp = run({ ...pp }, { sample: 0.5 }); ok('a sample: the first half second, forward', smp.n === 5 && smp.plan.frames === 5 && follows(p, smp, 120, 70, [0, 1, 2, 3, 4]), { e: smp.err, n: smp.n });
}
{
  // (The white block: the source's top left quarter.) Turned right it is at the top right; mirrored then, at the top left.
  const p = base(); const t = G.turnRight(p); const r = run(t); const white = (f, x, y) => f.px(0, x, y)[0] > 240;
  ok('turned right: 160×284, the corner at the top right', r.plan.w === 160 && r.plan.h === 284 && white(r, 150, 10) && !white(r, 10, 10) && !white(r, 150, 270), { e: r.err, s: [r.plan.w, r.plan.h] });
  const m = run(G.mirror(t)); ok('…and mirrored: at the top left', white(m, 10, 10) && !white(m, 150, 10), m.err);
  const u = run(G.turnRight(t)); ok('turned twice: at the bottom right', white(u, 150, 85) && !white(u, 10, 10), u.err);
  const l = run(G.turnRight(G.turnRight(t))); ok('turned three times: at the bottom left', white(l, 10, 275) && !white(l, 150, 275), l.err);
  // A crop that holds a quarter of the block's width, as fractions of the source.
  const c = run({ ...p, crop: { x: 0.125, y: 0.125, w: 0.5, h: 0.5 }, look: { ...p.look, width: 800 } }); ok('cropped: 160×90 from 40,22 — the block ends 40 in and 23 down', c.plan.w === 160 && c.plan.h === 90 && white(c, 36, 10) && !white(c, 44, 10) && white(c, 10, 19) && !white(c, 10, 26), { e: c.err, w: c.plan.w });
}
{
  // Bars, and what the page drew over: red over the lower bar on the pictures from 1.5 s to 2 s, blue all along.
  const over = (n, on, h = 126) => { const f = [0, 1].map((k) => { const at = path.join(D, `over${k}-${h}.png`); if (!fs.existsSync(at)) ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=black@0:s=160x${h},format=rgba,drawbox=x=128:y=0:w=32:h=26:color=blue@0.5:t=fill:replace=1${k ? ',drawbox=x=40:y=94:w=80:h=26:color=red:t=fill:replace=1' : ''}`, '-frames:v', '1', '-pix_fmt', 'rgba', at]); return at; }); return Array.from({ length: n }, (_, k) => f[on(k) ? 1 : 0]); };
  const bar = { ...G.newBar(), on: true, h: 0.4, color: '#12ab34' }; const p = { ...base(), bars: { top: G.newBar(), bottom: bar } }; const mine = over(16, (k) => k >= 5 && k < 10);
  const f = run(p, { over: mine }); const red0 = (r, k) => { const [a, b, c] = r.px(k, 80, 105); return a > 240 && b < 15 && c < 15; }; const on = (r) => Array.from({ length: r.n }, (_, k) => (red0(r, k) ? 1 : 0)).join('');
  ok('a bar under the picture in its colour', f.plan.h === 126 && eq(f.px(0, 5, 120), [0x12, 0xab, 0x34]), { e: f.err, h: f.plan.h, px: f.n ? f.px(0, 5, 120) : 0 });
  ok('what lies over it: on its own pictures only, where it was drawn', f.n === 16 && on(f) === '0000011111000000' && eq(f.px(6, 35, 105), [0x12, 0xab, 0x34]) && follows(p, f, 120, 70, G.orderOf(16, 'forward')), { on: f.n ? on(f) : f.err });
  const [r, , b] = f.px(0, 150, 10); const under = grey(25); ok('one seen through', near(r, under / 2, 8) && near(b, 255 / 2 + under / 2, 8), f.px(0, 150, 10));
  const rev = run({ ...p, play: 'reverse' }, { over: mine }); ok('backwards it stays with its moments', on(rev) === '0000001111100000', rev.n ? on(rev) : rev.err);
  // Pictures left out and held; the ends melted into each other; both, and what lies over them still in its place.
  const cut = { ...base(), cuts: [1.2, 1.4], holds: [{ at: 2, for: 0.3 }, { at: 2.2, for: 0.1 }] }; const seq = [0, 1, 3, 5, 6, 7, 8, 9, 10, 10, 10, 10, 11, 12, 12, 13, 14, 15]; const c = run(cut); ok('pictures left out and held', eq(G.framesOf(cut).order, seq) && follows(cut, c, 120, 70, seq), { e: c.err, o: G.framesOf(cut).order, s: c.n ? shown(c, 120, 70) : 0 });
  const back = { ...cut, play: 'pingpong' }; const cb = run(back); ok('…there and back too', follows(back, cb, 120, 70, [...seq, ...seq.slice(1, -1).reverse()]), { e: cb.err, n: cb.n });
  const soft = { ...base(), soft: true }; const F = G.framesOf(soft); const s = run(soft); const g0 = (k) => 20 + 2 * Math.floor(want(soft, 0, k) + 1e-6); const melted = F.order.map((k) => { const m = G.meltOf(F, k); return m ? g0(k) + (g0(m.k) - g0(k)) * m.share : g0(k); });
  ok('the last moments melt into the first', F.soft === 4 && F.order.length === 12 && F.order[0] === 4 && s.n === 12 && melted.every((v, k) => near(s.px(k, 120, 70)[0], Y(v), 4)) && Math.abs(s.px(11, 120, 70)[0] - s.px(0, 120, 70)[0]) < 14, { e: s.err, F, got: s.n ? melted.map((v, k) => [s.px(k, 120, 70)[0], Y(v)]) : 0 });
  const all = { ...soft, cuts: [1.6], holds: [{ at: 1.8, for: 0.2 }], bars: p.bars }; const q = run(all, { over: over(13, (k) => k === 3) }); ok('all of it together', q.n === 13 && on(q) === '0001000000000' && eq(G.framesOf(all).seq, [4, 5, 7, 8, 8, 8, 9, 10, 11, 12, 13, 14, 15]), { e: q.err, n: q.n, on: q.n ? on(q) : 0, seq: G.framesOf(all).seq });
  // The GIF itself, made by the app's encoder from these frames.
  if (has('rustc')) {
    const CLI = path.join(D, 'gifcli'); execFileSync('rustc', ['--edition', '2021', '-O', path.join(__dirname, 'native/gifcli.rs'), '-o', CLI], { stdio: 'ignore' });
    const pp = run({ ...p, play: 'pingpong' }, { over: mine }); const out = path.join(D, 'o.gif'); const st = JSON.parse(spawnSync(CLI, [String(pp.plan.w), String(pp.plan.h), String(pp.plan.fps), 'best', '3', out, '100', '0'], { input: pp.raw }).stdout.toString());
    const gif = fs.readFileSync(out); const at = gif.indexOf('NETSCAPE2.0'); ok('the GIF: 30 pictures of a tenth of a second, played 3 more times', st.framesIn === 30 && st.framesOut === 30 && st.delays.every((d) => d === 10) && gif[at + 13] === 3, st);
    const dec = ff(['-v', 'error', '-i', out, '-pix_fmt', 'rgba', '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1']); const g = (k, x, y) => dec.stdout[(k * 160 * 126 + y * 160 + x) * 4]; ok('…a player shows the pictures in that order, the layer there', dec.stdout.length === 160 * 126 * 4 * 30 && [0, 5, 15, 20, 29].every((k) => near(g(k, 120, 70), pp.px(k, 120, 70)[0], 4)) && g(7, 80, 105) > 235 && g(23, 80, 105) > 235 && g(12, 80, 105) < 60, dec.stdout.length);
  } else ok('rustc is here', !process.env.KT_REQUIRE_RUSTC);
  // As a film and a moving WebP, where this ffmpeg can make them.
  const enc = String(spawnSync('ffmpeg', ['-hide_banner', '-encoders']).stdout); for (const [kind, name] of [['mp4', 'libx264'], ['webp', 'libwebp_anim']]) if (enc.includes(` ${name} `)) {
    const out = path.join(D, `f.${kind}`); const r3 = ff(G.filmArgs(G.planGif({ ...base(), play: 'pingpong' }).args, out, kind, name, 'balanced', kind === 'webp' ? 2 : 0)); const bytes = r3.status === 0 ? fs.readFileSync(out) : Buffer.alloc(0);
    if (kind === 'mp4') { const n = String(spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=nb_read_frames,width,height', '-of', 'csv=p=0', out]).stdout).trim(); ok('as a film: every picture', n === '160,90,30', n || String(r3.stderr).slice(-200)); }
    else { let n = 0; for (let i = bytes.indexOf('ANMF'); i >= 0; i = bytes.indexOf('ANMF', i + 4)) n++; const a = bytes.indexOf('ANIM'); ok('as a moving WebP, played three times', bytes.subarray(8, 12).toString() === 'WEBP' && n >= 20 && bytes.readUInt16LE(a + 12) === 3, { n, e: String(r3.stderr).slice(-200) }); }
  }
  const pal = G.paletteArgs(G.planGif(p).args, path.join(D, 'p.gif'), 2); const r2 = ff(pal); const pg = r2.status === 0 ? fs.readFileSync(path.join(D, 'p.gif')) : Buffer.alloc(0); ok('no encoder: ffmpeg\'s own palette from the same plan, its loop count kept', pg.subarray(0, 6).toString() === 'GIF89a' && pg[pg.indexOf('NETSCAPE2.0') + 13] === 2, String(r2.stderr).slice(-200));
}
{
  // An animated picture (pictures of uneven length, some of it see-through) and still pictures with their own times.
  const gif = path.join(D, 'src.gif'); const pics = [0, 1, 2, 3].map((k) => { const f = path.join(D, `s'${k}.png`); ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=0x${(40 + k * 50).toString(16).repeat(3)}:s=100x60`, '-frames:v', '1', f]); return f; });
  const frames = { kind: 'frames', name: 'f', files: pics, ms: [300, 100, 400, 200], w: 100, h: 60, dur: 1, fps: 10 }; const p = G.newProject('f', frames, look, true); const r = run(p); const lv = (x) => Array.from({ length: x.n }, (_, k) => Math.round((x.px(k, 50, 30)[0] - 40) / 50)).join('');
  ok('still pictures, each for its own time', r.plan.w === 100 && lv(r) === '0001222233', { e: r.err, l: r.n ? lv(r) : 0 });
  const cut = run(G.withRange(p, 0.2, 0.9, true)); ok('…a stretch of them', lv(cut) === '0122223', { e: cut.err, l: cut.n ? lv(cut) : 0 });
  ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', "nullsrc=s=100x60:r=10:d=1,format=rgba,geq=r='20*N':g='20*N':b='20*N':a='if(lt(X,50),0,255)'", '-vf', 'split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse', gif]);
  const g = { kind: 'gif', name: 'g', path: gif, w: 100, h: 60, dur: 1, fps: 10 }; const q = run(G.withRange(G.newProject('g', g, look, true), 0.3, 0.8, true)); const at = (k, x) => q.px(k, x, 30)[0];
  ok('a GIF read from a moment on, white where it was see-through', q.n === 5 && at(0, 10) > 250 && [0, 1, 2, 3, 4].every((k) => near(at(k, 75), 20 * (k + 3), 6)), { e: q.err, n: q.n, v: q.n ? [0, 1, 2, 3, 4].map((k) => at(k, 75)) : 0 });
  // The preview's pictures of each kind.
  const small = (src, a, b) => { const v = G.planPreview(src, a, b, 160); const w = fs.mkdtempSync(path.join(D, 'pv-')); const m = { '{work}': w }; for (const f of v.files) { fs.writeFileSync(path.join(w, f.name), f.text); m[f.token] = path.join(w, f.name); } const r3 = ff(v.args.map((x) => Object.entries(m).reduce((s, [k, y]) => s.split(k).join(y), x))); const names = fs.readdirSync(w).filter((x) => x.endsWith('.jpg')).sort(); return { v, n: names.length, first: names[0], e: r3.status ? String(r3.stderr).slice(-200) : '', grey: (i) => { const o = ff(['-v', 'error', '-i', path.join(w, names[i]), '-vf', 'crop=8:8:120:70,scale=1:1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1']); return o.stdout[0]; } }; };
  const a = small(V, 1, 3); ok('the preview: 25 small pictures a second, the first at its moment', a.v.rate === 25 && a.n === 50 && a.v.count === 50 && a.first === G.previewName(0) && near(a.grey(0), grey(25), 4) && near(a.grey(25), grey(50), 4), { e: a.e, n: a.n, g: a.n ? [a.grey(0), grey(25), a.grey(25), grey(50)] : 0 });
  ok('…of a long stretch: never more than its share', G.planPreview({ ...V, dur: 100 }, 0, 100, 160).count === G.PREVIEW_MAX); const pg = small(g, 0, 1), pf = small(frames, 0, 1); ok('…of a GIF and of pictures', pg.n === 10 && pf.n === 10, [pg.n, pg.e, pf.n, pf.e]);
}
{
  // A file whose pixels are not square: 160×180 stored, shown 320×180.
  const ana = path.join(D, 'ana.mkv'); ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', `nullsrc=s=160x180:r=25:d=1,geq=lum='if(lt(X,40),235,20)':cb=128:cr=128,format=yuv420p,setsar=2`, '-c:v', 'ffv1', ana]);
  const r = run(G.newProject('n', { ...V, path: ana, dur: 1, stretch: true }, look, true)); ok('pixels that are not square: the picture as it is seen', r.plan.w === 160 && r.plan.h === 90 && r.px(0, 36, 45)[0] > 240 && r.px(0, 44, 45)[0] < 40, r.err);
}
console.log(fails ? `gifplan: ${fails} FAILED, ${passes} passed` : `gifplan: all ${passes} passed`); process.exit(fails ? 1 : 0);
