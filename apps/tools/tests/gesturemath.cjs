// node tests/gesturemath.cjs: Tools 0.26.7 — the phone player's gestures as numbers (src/player/gestureMath.ts) and the
// device bridge (src/player/deviceLevels.ts) with a made-up plugin. Which way a drag goes (20 px, one axis leading
// 1.5×); a sideways swipe seeks once it is 30 px long, flat enough and 100 ms old; distance → time at 0.05 s a pixel,
// held in 0…length (the build before: a fraction of the screen width times up to 600 s — 100 px on a 412 px phone
// moved a 24-minute episode by about 2½ minutes); a few coarse seeks at most while dragging; the DEVICE's volume in its
// own steps from where it was, the boost only above a full device and lowered first; the brightness from the window's
// level, else the system's; leaving the player gives the brightness back to the system; the volume calls never pile up.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
const src = process.env.KT_SRC || path.join(__dirname, '..', 'src');
const entry = `export * from ${JSON.stringify(path.join(src, 'player/gestureMath'))};\nexport { deviceLevels } from ${JSON.stringify(path.join(src, 'player/deviceLevels'))};`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
global.window = global; global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
let plugin = null; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { get KurokawaTools() { return plugin; } } };
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const G = m.exports;
(async () => {
  // axis lock
  ok('a short move is not classed yet', G.axisOf(12, 5) === null && G.axisOf(-19, 0) === null);
  ok('sideways when x leads 1.5×', G.axisOf(31, 20) === 'x' && G.axisOf(-40, 10) === 'x');
  ok('up/down when y leads 1.5×', G.axisOf(5, -30) === 'y' && G.axisOf(15, 22) === null);
  ok('a vertical drag from an edge or a bar is the system\'s', G.nearEdge(10, 400, 412, 900) && G.nearEdge(200, 890, 412, 900) && !G.nearEdge(200, 400, 412, 900));
  ok('a swipe seeks only past 30 px, flat enough, after 100 ms', !G.seekStarts(25, 0, 300) && !G.seekStarts(40, 0, 60) && !G.seekStarts(40, 120, 300) && G.seekStarts(40, 100, 300));
  // distance → time
  const dur = 1440; const today = (dx, w) => (dx / w) * Math.min(dur, 600);
  ok(`100 px on a phone: +${G.seekTarget(600, 100, dur) - 600} s (the build before: +${today(100, 412).toFixed(0)} s)`, G.seekTarget(600, 100, dur) === 605);
  ok('held in 0…length', G.seekTarget(3, -200, dur) === 0 && G.seekTarget(1430, 400, dur) === 1440);
  ok('sensitivity in %', G.seekTarget(0, 100, dur, 200) === 10);
  ok('the words: where and by how much', G.seekText(760, 725) === '12:40 (+0:35)' && G.seekText(3600 + 5, 3700) === '1:00:05 (−1:35)', [G.seekText(760, 725), G.seekText(3605, 3700)]);
  ok('coarse while dragging, exact for a short video', G.dragSeekMode(1440) === 'keyframes' && G.dragSeekMode(90) === 'exact');
  // coalescing
  { let now = 0; const timers = []; const sent = []; const c = G.coalescer((t) => sent.push(t), 40, { now: () => now, set: (f, d) => { timers.push({ f, at: now + d }); return timers.length; }, clear: (id) => { timers[id - 1].f = null; } });
    c.ask(1); now = 10; c.ask(2); now = 20; c.ask(3); now = 45; timers.filter((x) => x.f && x.at <= now).forEach((x) => { const f = x.f; x.f = null; f(); }); c.ask(4); c.flush();
    ok(`seeks while dragging: at most one per 40 ms, the last asked wins (${sent.join(',')})`, sent.join(',') === '1,3,4', sent); }
  // device volume steps and boost
  { const d = G.volumeDrag({ step: 7, max: 15, boost: 100 }, 500, 85); let v = d.move(500 - 100); ok(`up 100 px from step 7/15: ${v.step}/15 (no boost)`, v.step === 10 && v.boost === 100, v);
    v = d.move(500 + 300); ok(`down past the bottom: held at 0 (${v.step})`, v.step === 0, v); }
  { const d = G.volumeDrag({ step: 15, max: 15, boost: 100 }, 500, 85); let v = d.move(400); ok(`full device, drag up: the boost rises (+${v.boost - 100}%), the device stays full`, v.step === 15 && v.boost > 100, v);
    v = d.move(700); ok(`then down: the boost goes first (${v.boost}%)…`, v.boost === 100, v); d.move(900); v = d.move(1000); ok(`…then the device, counted from where the boost ran out (${v.step}/15)`, v.step < 15 && v.boost === 100, v); }
  { const d = G.volumeDrag({ step: 15, max: 15, boost: 100 }, 500, 0); const v = d.move(100); ok('no boost allowed: never above 100%', v.boost === 100 && v.step === 15, v); }
  ok('the indicator: device %, steps, boost', JSON.stringify(G.volumeLabel({ step: 7, max: 15, boost: 100 })) === JSON.stringify({ pct: 47, steps: '7/15', boost: 0 }) && G.volumeLabel({ step: 15, max: 15, boost: 185 }).boost === 85);
  // brightness
  ok('brightness starts from the window, else the system, else the middle', G.brightnessStart(0.3, 0.8) === 0.3 && G.brightnessStart(-1, 0.8) === 0.8 && G.brightnessStart(-1, -1) === 0.5);
  ok('brightness follows the finger and stays in 0…1', Math.abs(G.brightnessDrag(0.5, 500, 400) - 0.72) < 1e-9 && G.brightnessDrag(0.9, 500, 0) === 1 && G.brightnessDrag(0.1, 0, 900) === 0);
  // the bridge
  ok('no bridge (a computer, the web): null', (plugin = {}, G.deviceLevels()) === null);
  const calls = []; let release = null;
  plugin = { deviceVolume: async () => ({ step: 4, max: 15 }), setDeviceVolume: (o) => { calls.push(['vol', o.step]); return new Promise((r) => { release = () => r({ step: o.step, max: 15 }); }); }, screenBrightness: async () => ({ window: -1, system: 0.6 }), setScreenBrightness: async (o) => { calls.push(['br', o.value]); }, watchDeviceVolume: async (o) => { calls.push(['watch', o.on]); }, addListener: (ev, fn) => ({ remove() {} }) };
  const D = G.deviceLevels(); ok('the bridge reads the device', JSON.stringify(await D.volume()) === '{"step":4,"max":15}' && (await D.brightness()).system === 0.6);
  D.setVolume(5); D.setVolume(6); D.setVolume(7); D.setVolume(8); release(); await new Promise((r) => setTimeout(r, 10));
  ok(`a fast drag: the volume calls never pile up (${calls.filter((x) => x[0] === 'vol').map((x) => x[1]).join(',')})`, calls.filter((x) => x[0] === 'vol').map((x) => x[1]).join(',') === '5,8', calls);
  D.setBrightness(0.4); D.restore(); await new Promise((r) => setTimeout(r, 10));
  ok('leaving the player: the brightness given back to the system (-1)', calls.filter((x) => x[0] === 'br').pop()[1] === -1, calls);
  // (A2) long press, its ramp, the presets swipe, the pinch, the subtitle zone
  ok('long press after 500 ms, the finger within 10 px', G.LONG_PRESS_MS === 500 && G.LONG_PRESS_STILL_PX === 10);
  { const r = G.rampSteps(1, 2); ok('ramp: 5 steps 16 ms apart, the last exactly the target', r.length === 5 && G.RAMP_STEP_MS === 16 && Math.abs(r[0] - 1.2) < 1e-9 && r[4] === 2, r); }
  ok('presets swipe: under 10 px nothing; the held preset moves by dx/width × 9 × 3.5', G.presetSpeed(2, 9, 400) === 2 && G.presetSpeed(2, 12, 400) === 2 && G.presetSpeed(2, 15, 400) === 2.5 && G.presetSpeed(2, 26, 400) === 3 && G.presetSpeed(2, -60, 400) === 0.5 && G.presetSpeed(2, 400, 400) === 4 && G.presetSpeed(2, -400, 400) === 0.25, [G.presetSpeed(2, 15, 400), G.presetSpeed(2, -60, 400)]);
  ok('presets swipe: a held speed that is not a preset counts from 1×', G.presetSpeed(1.8, 15, 400) === 1.5);
  ok('pinch: ln(ratio) × 1.2 added, held in −1…3; settles 40 ms, starts past 5 px', Math.abs(G.pinchZoom(0, 200, 100) - Math.log(2) * 1.2) < 1e-9 && G.pinchZoom(2.9, 400, 100) === 3 && G.pinchZoom(-0.9, 10, 100) === -1 && G.PINCH_SETTLE_MS === 40 && G.PINCH_START_PX === 5);
  ok('subtitle seek zone: the top and bottom quarter, 50 px', G.inSubSeekZone(100, 800) && G.inSubSeekZone(700, 800) && !G.inSubSeekZone(400, 800) && G.SUB_SEEK_PX === 50);
  console.log(`\ngesturemath: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
