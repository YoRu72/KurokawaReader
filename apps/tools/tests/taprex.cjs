// node tests/taprex.cjs: the phone player's touch rules ported from another player, as plain code (no browser).
// G1 a tap shows or hides the controls as it lifts (or, «Instant controls» off, once the double-tap window closes); a
// double tap leaves them as they were; G2 one tap on a side or in the centre runs that zone's action, but not in the
// top or bottom quarter; G4 the double-tap total stops at 0:00 and at the end; G19 a picture subtitle's touch zone and
// mpv's second line kept where it was dragged; G20 the subtitle drag held so the line stays on the stage, the limit
// following its size; G7 the old «Remember the held speed» switch read as «For every video»; G3 the new tap actions.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
const src = path.join(__dirname, '..', 'src');
const entry = ['tapEngine', 'gestureMath', 'secondSub'].map((f) => `export * from ${JSON.stringify(path.join(src, 'player', f))};`).join('\n');
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const G = m.exports;

// ---- G1 / G2: the tap engine, the clock driven by hand
const W = 400, H = 800; const mid = { x: 200, y: 400 }, left = { x: 40, y: 400 }, right = { x: 360, y: 400 };
function rig(cfg = {}) {
  const log = []; let shown = false;
  const conf = { width: W, height: H, areaPct: 30, reverse: false, instantCentre: false, instantSides: false, seekLeft: true, seekRight: true, instantControls: true, ...cfg };
  const e = new G.TapEngine({ show: () => { shown = true; log.push('show'); }, hide: () => { shown = false; log.push('hide'); }, action: (r, single) => log.push(`act${r}${single ? '1' : '2'}`) }, () => conf);
  const env = () => ({ chromeShown: shown, panelOpen: false });
  const tap = (p, at, clean = true) => { e.down(at, p.x, p.y, env()); e.up(at + 60, env(), clean); };
  return { e, log, env, tap, shown: () => shown, conf };
}
{ const r = rig(); r.tap(mid, 0); ok('G1: one tap shows the controls the moment it lifts (no 0.3 s wait)', r.log.join() === 'show' && r.shown()); r.tap(mid, 1000); ok('G1: the next tap hides them at once', r.log.join() === 'show,hide' && !r.shown()); }
{ const r = rig(); r.tap(right, 0); r.tap(right, 200); ok('G1: a double tap seeks and leaves the controls as they were (hidden)', r.log.join() === 'show,hide,act12' && !r.shown(), r.log);
  r.tap(right, 450); r.tap(right, 700); ok('G1: further taps on the same side keep seeking (+20, +30)', r.log.join() === 'show,hide,act12,act12,act12', r.log);
  r.tap(right, 2000); ok('G1: a tap long after is a fresh first tap again', r.log[r.log.length - 1] === 'show', r.log); }
{ const r = rig(); r.tap(mid, 0); r.tap(mid, 200); r.tap(mid, 350); ok('G1: a third quick tap in the centre (play/pause, no chain) is ignored', r.log.join() === 'show,hide,act02', r.log); }
{ const r = rig(); r.tap(mid, 0, false); r.tap(mid, 100); ok('G1: a drag is not a tap and opens no double-tap window', r.log.join() === 'show', r.log); }
{ const r = rig(); r.tap(mid, 0); r.e.down(150, mid.x, mid.y, r.env()); ok('G1: a second touch changes nothing as it lands', r.log.join() === 'show', r.log);
  r.e.up(600, r.env(), false); ok('G1: a tap, then a drag from the same spot: the controls stay shown', r.log.join() === 'show' && r.shown(), r.log); }
{ const r = rig({ instantControls: false }); r.tap(mid, 0); r.e.down(150, mid.x, mid.y, r.env()); r.e.tick(400, r.env()); ok('G1 off: nothing shown while the second touch is down', r.log.length === 0, r.log);
  r.e.up(600, r.env(), false); ok('G1 off: a tap, then a drag: the waiting toggle is made', r.log.join() === 'show' && r.shown(), r.log); }
{ const r = rig({ instantControls: false }); r.tap(mid, 0); ok('G1 off: nothing at lift', r.log.length === 0 && r.e.nextDeadline() === 300); r.e.tick(299, r.env()); ok('G1 off: not before the window closes', r.log.length === 0); r.e.tick(300, r.env()); ok('G1 off: the controls show once it has closed', r.log.join() === 'show');
  r.tap(left, 1000); r.tap(left, 1200); ok('G1 off: a double tap never shows them at all', r.log.join() === 'show,act-12' && r.e.nextDeadline() === null, r.log); }
{ const r = rig({ instantSides: true }); r.tap(right, 0); ok('G2: one tap on the right runs its action at once', r.log.join() === 'act11', r.log);
  r.tap({ x: 360, y: 100 }, 2000); ok('G2: in the top quarter it still toggles the controls', r.log.join() === 'act11,show', r.log);
  r.tap(mid, 4000); ok('G2: the centre keeps toggling when only the sides are single', r.log[r.log.length - 1] === 'hide', r.log); }
{ const r = rig({ instantCentre: true }); r.tap(mid, 0); ok('G2: a centre tap runs the centre action (any action)', r.log.join() === 'act01', r.log); }
{ const r = rig({ reverse: true }); ok('swap: the left zone is the right one', r.e.regionOf(40) === 1 && r.e.regionOf(360) === -1 && r.e.regionOf(200) === 0); }
{ const r = rig(); r.tap(right, 0); const shown0 = r.shown(); const pe = { chromeShown: true, panelOpen: true }; r.e.down(1000, mid.x, mid.y, pe); r.e.up(1050, pe, true); ok('a tap with a menu open does not toggle the controls', r.log.join() === 'show' && shown0); }

// ---- G4: the double-tap total
ok('G4: back at 0:00 adds nothing', G.dtapTotal(-10, -10, 0, 600) === -10 && G.dtapTotal(0, -10, 0, 600) === 0);
ok('G4: forward at the end adds nothing', G.dtapTotal(30, 10, 600, 600) === 30);
ok('G4: in the middle it grows; no duration known, forward always', G.dtapTotal(10, 10, 300, 600) === 20 && G.dtapTotal(10, -10, 5, 600) === 0 && G.dtapTotal(0, 10, 99, 0) === 10);

// ---- G20: the drag's limit
const geo = { lines: 2, vrT: 0, vrH: 720, H: 720 };
const small = G.subMaxPos({ ...geo, scale: 1 }), big = G.subMaxPos({ ...geo, scale: 4 });
ok(`G20: a line stays inside the stage (limit ${small} at 1×, ${big} at 4×)`, small <= 101 && small >= 95 && big <= small, [small, big]);
ok('G20: the limit follows the scale', G.subMaxPos({ ...geo, scale: 0.5 }) >= big);
ok('G20: a drag down is held at the limit', G.subDragPosIn(90, 500, 720, small) === small && G.subDragPosIn(90, -90, 720, small) === 78);
ok('G20: a line already lower stays where it was until moved up', G.subDragPosIn(140, 20, 720, small) === 140 && G.subDragPosIn(140, -100, 720, small) === 126);
const tall = G.subMaxPos({ lines: 1, scale: 1, vrT: 200, vrH: 300, H: 800 }); ok('G20: letterboxed, the line may go into the bars below the picture', tall > 100, tall);

// ---- G19: a picture subtitle's zone; mpv's second line
const bz = G.bitmapSubBox(100, 1, 0, 1000, 500);
ok('G19: a PGS line is looked for a little above the bottom, 20 % in from each side', bz && Math.round(bz.top) === 760 && Math.round(bz.bottom) === 960 && bz.left === 100 && bz.right === 400, bz);
const bz2 = G.bitmapSubBox(80, 1, 0, 1000, 500); ok('G19: the zone follows the place', Math.round(bz2.bottom) === 760, bz2);
const bz3 = G.bitmapSubBox(100, 2, 0, 1000, 500); ok('G19: and grows with the scale', bz3.bottom - bz3.top > bz.bottom - bz.top);
ok('G19: picture codecs known', G.isBitmapCodec('hdmv_pgs_subtitle') && G.isBitmapCodec('dvd_subtitle') && !G.isBitmapCodec('subrip') && !G.isBitmapCodec(null));
const top0 = G.subBox({ lines: 1, pos: 0, scale: 1, vrT: 0, vrH: 720 }); ok('G19: a line at place 0 (the second one at the top) is found at the top edge, not above it', top0.bottom > 34 && top0.top < 0 + 1, top0);
const rows = (s) => Object.fromEntries(G.secondRows(s, 100, 100));
ok('G19: the second line where it was dragged', rows({ lang: 'en', place: 'top', scale: 1, pos: 42 })['secondary-sub-pos'] === '42' && rows({ lang: 'en', place: 'top', scale: 1 })['secondary-sub-pos'] === '0' && rows({ lang: 'en', place: 'above', scale: 1, pos: null })['secondary-sub-pos'] === '92');

// ---- G7 / G3: the prefs (read from a made-up localStorage)
const prefsOut = (stored) => { const o = esbuild.buildSync({ stdin: { contents: `export * from ${JSON.stringify(path.join(src, 'player/prefs'))};`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const store = new Map(Object.entries(stored)); global.window = global; global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const mm = {}; new Function('module', 'exports', 'require', o.outputFiles[0].text)(mm, mm.exports = {}, require); return mm.exports.getPrefs(); };
const p0 = prefsOut({}); ok('defaults: instant controls on, one tap on the sides off, capsule look, hold on, its pill shown, subtitle drag off and pinch on, menus block gestures, brightness the phone\'s', p0.instantControls === true && p0.singleTapSides === false && p0.dtapLook === 'capsule' && p0.holdSpeedOn === true && p0.holdPill === true && p0.subDragOn === false && p0.subPinch && p0.gesturesInPanels === false && p0.levelBounce === false && p0.startBrightness === -1 && p0.holdSpeedMemory === 'reset');
ok('G7: «Remember the held speed» on before reads as «For every video»', prefsOut({ 'kt.player': JSON.stringify({ rememberHoldSpeed: true }) }).holdSpeedMemory === 'global');
ok('G7: a choice made stays', prefsOut({ 'kt.player': JSON.stringify({ rememberHoldSpeed: true, holdSpeedMemory: 'video' }) }).holdSpeedMemory === 'video');

console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
