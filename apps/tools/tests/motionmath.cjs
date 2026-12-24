// node tests/motionmath.cjs: the small movements as numbers (src/ui/motion.ts, src/ui/drag.ts). A sheet let go goes on
// at the finger's own speed (the curve's first slope is that speed) and never past its place; one flicked off the screen
// takes 110–230 ms; pushed past the top it gives less and less, never 20 px; which rows slide, which only fade in; a row's
// first cards are all there within 300 ms; which digits roll (counted from the units), in Western and Arabic-Indic digits.
// And answers that come together are drawn together (src/ui/gather.ts).
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
const src = process.env.KT_SRC || path.join(__dirname, '..', 'src');
const out = esbuild.buildSync({ stdin: { contents: `export * from ${JSON.stringify(path.join(src, 'ui/drag'))};\nexport * from ${JSON.stringify(path.join(src, 'ui/motion'))};\nexport * from ${JSON.stringify(path.join(src, 'ui/gather'))};`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const M = m.exports;
const pts = (c) => /cubic-bezier\(([^)]+)\)/.exec(c)[1].split(',').map(Number);
// (The highest the curve goes, sampled: above 1 it would pass the end.)
const peak = ([, y1, , y2]) => { let hi = 0; for (let t = 0; t <= 1; t += 0.01) hi = Math.max(hi, 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3); return hi; };
{ const c = pts(M.landing(1.2, 200, 250)); ok('a landing starts at the finger\'s speed (1.2 px/ms over 200 px in 250 ms: slope 1.5)', Math.abs(c[1] / c[0] - 1.5) < 0.02, c); }
{ const c = pts(M.landing(8, 100, 250)); ok('a very fast one too (slope 20), by a shorter handle', Math.abs(c[1] / c[0] - 20) < 0.4 && c[1] <= 1.001, c); }
ok('it never passes its place, whatever the speed', [0, 0.4, 1, 3, 9].every((v) => peak(pts(M.landing(v, 150, 260))) <= 1.0001) && [0, 1, 9].every((v) => peak(pts(M.landing(v, 150, 200, true))) <= 1.0001));
{ const c = pts(M.landing(-0.6, 100, 260)); ok('let go while still moving away: it first goes on that way, then comes home', c[1] < 0 && c[1] >= -0.4, c); }
ok('at rest, or already home: from a standstill', pts(M.landing(0, 100, 260))[1] === 0 && pts(M.landing(2, 0, 260))[1] === 0);
ok('leaving takes the finger\'s time, 110 to 230 ms', M.leaveMs(3, 450) === 150 && M.leaveMs(0, 800) === 230 && M.leaveMs(12, 300) === 110);
{ const r = [4, 20, 60, 200, 2000].map((d) => M.rubber(d, 20)); ok('pushed past the top it gives less and less, never 20 px', r.every((x, i) => x > 0 && x < 20 && (!i || x > r[i - 1])) && r[0] / 4 > r[2] / 60 && M.rubber(-5, 20) === 0, r); }
const view = { w: 412, h: 915 };
ok('a row that moved slides from where it was', JSON.stringify(M.moveOf({ x: 0, y: 300 }, { x: 0, y: 224 }, view)) === '{"x":0,"y":76}');
ok('one that stayed is left alone, a new one fades in, one from far away too', M.moveOf({ x: 0, y: 300 }, { x: 0, y: 300.4 }, view) === 'none' && M.moveOf(undefined, { x: 0, y: 0 }, view) === 'fade' && M.moveOf({ x: 0, y: 2000 }, { x: 0, y: 10 }, view) === 'fade');
ok(`a row's first cards are all there within 300 ms (${M.staggerAt(30) + M.STAGGER.ms} ms)`, M.staggerAt(0) === 0 && M.staggerAt(30) + M.STAGGER.ms < 300 && M.staggerAt(9) === M.staggerAt(7));
const rolls = (a, b) => { const r = M.rollOf(a, b); return r && r.run.filter((x) => x.was !== undefined).map((x) => `${x.was}>${x.ch}`).join(' '); };
ok('only the digits that changed roll', rolls('↓ 12.4 MB/s', '↓ 12.1 MB/s') === '1>4' && rolls('43 %', '42 %') === '2>3', rolls('↓ 12.4 MB/s', '↓ 12.1 MB/s'));
ok('counted from the units: 99 % → 100 %', rolls('100 %', '99 %') === '>1 9>0 9>0', rolls('100 %', '99 %'));
ok('9.8 → 12.4: the units against the units, the tenths against the tenths', rolls('12.4', '9.8') === '>1 9>2 8>4', rolls('12.4', '9.8'));
ok('Arabic-Indic digits, and which way they roll', rolls('٤٣٪', '٤٢٪') === '٢>٣' && M.rollOf('٤٣٪', '٤٢٪').up === true && M.rollOf('٩٫٥', '١٢٫١').up === false);
{ const r = M.rollOf('Speed ↓ 1,204.5 KB/s', 'Speed ↓ 1,199.5 KB/s'); ok('the text stays the text', r.before + r.run.map((x) => x.ch).join('') + r.after === 'Speed ↓ 1,204.5 KB/s', r); }
ok('nothing to roll: the same number, or none', M.rollOf('12 %', '12 %') === null && M.rollOf('—', '12 %') === null && M.rollOf('12 %', '') === null);
// (A clock and frames of its own: `tick` lets the timers run, `frame` the frames asked for.)
{
  let clock = 0; let timers = []; let frames = []; let n = 0; const keep = [globalThis.performance, globalThis.window, globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame, globalThis.clearTimeout];
  Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true, writable: true }); globalThis.window = { setTimeout: (f, ms) => { timers.push({ id: ++n, f, at: clock + ms }); return n; } };
  globalThis.requestAnimationFrame = (f) => { frames.push({ id: ++n, f }); return n; }; globalThis.cancelAnimationFrame = (id) => { frames = frames.filter((x) => x.id !== id); }; globalThis.clearTimeout = (id) => { timers = timers.filter((x) => x.id !== id); };
  const frame = () => { const fs = frames; frames = []; fs.forEach((x) => x.f()); }; const tick = (ms) => { clock += ms; const due = timers.filter((x) => x.at <= clock); timers = timers.filter((x) => x.at > clock); due.forEach((x) => x.f()); };
  let draws = 0; let cost = 4; let live = true; const said = []; const g = M.gather(() => { g.began(); draws++; clock += cost; }, () => live); const direct = () => { g.began(); draws++; };
  for (let i = 0; i < 9; i++) g.soon(i === 3 ? () => said.push(draws) : undefined); const none = draws; frame(); ok('nine answers in one frame: one drawing, and what waited for it runs right after', none === 0 && draws === 1 && said.join() === '1', { none, draws, said });
  g.soon(); direct(); frame(); ok('a drawing asked for by a tap has the waiting ones in it', draws === 2, draws);
  g.soon(() => said.push('x')); direct(); frame(); ok('…unless something waits for the later one', draws === 4 && said.at(-1) === 'x', draws);
  cost = 180; g.soon(); frame(); g.soon(); frame(); const held = draws; tick(100); frame(); const still = draws; tick(90); frame(); ok('where one drawing takes 180 ms the next is put off by as much', held === 5 && still === 5 && draws === 6, { held, still, draws });
  cost = 900; tick(300); frame(); g.soon(); tick(300); frame(); const d = draws; g.soon(); tick(249); frame(); const e = draws; tick(2); frame(); ok('…a quarter of a second at the most', e === d && draws === d + 1, { d, e, draws });
  live = false; g.soon(() => said.push('gone')); tick(300); frame(); ok('a page left behind is not drawn', draws === d + 1 && said.at(-1) === 'x');
  Object.defineProperty(globalThis, 'performance', { value: keep[0], configurable: true, writable: true }); [, globalThis.window, globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame, globalThis.clearTimeout] = keep;
}
// (A `:has()` on what holds a whole screen had every change on any screen style all of it again: seven times the work in a long list.)
const css = require('node:fs').readFileSync(path.join(__dirname, '..', 'src/styles/motion.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
ok('the styles of motion ask nothing of a whole screen by :has()', !css.includes(':has('));
console.log(`\nmotionmath: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
