// node tests/rexpicture.cjs: the picture's framing and looks ported from the other player (REX): src/player/picMath.ts
// and src/player/vfx.ts with a made-up mpv. Zoom 50 %…800 % (pinch below 100 %); the pan in mpv's unit, moved 2.2× the
// finger whatever the zoom and held so the picture never leaves the screen; one axis stretched (video-scale-x/y);
// REX's ratios and the reader's own checked; every look changes mpv's picture (temperature, sepia and the negative by
// its filters), sharpness below 0 blurs; the direct decoder left while a picture tool is on and taken back after;
// the frame's number and count from mpv's estimates.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
const src = path.join(__dirname, '..', 'src');
const entry = `export * from ${JSON.stringify(path.join(src, 'player/picMath'))};\nexport { Picture, FILTER_PRESETS } from ${JSON.stringify(path.join(src, 'player/vfx'))};\nexport { pinchZoom } from ${JSON.stringify(path.join(src, 'player/gestureMath'))};`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
const store = {}; global.window = global; global.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
store['kt.player'] = JSON.stringify({ hwdec: 'direct' }); // (the reader chose the direct decoder; `directChosen` says whether it counts)
global.document = { documentElement: { classList: { contains: () => false } } };
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const P = m.exports;
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// G10 zoom range
ok('zoom held to 50 %…800 %', P.clampZoom(0.1) === 0.5 && P.clampZoom(20) === 8 && P.clampZoom(NaN) === 1 && P.clampZoom(0.75) === 0.75);
ok('a pinch can go below 100 % (log −1…3 = 50 %…800 %)', near(2 ** P.pinchZoom(0, 100, 200), 2 ** Math.max(-1, Math.log(0.5) * 1.2)) && 2 ** P.pinchZoom(-1, 50, 400) === 0.5 && 2 ** P.pinchZoom(3, 400, 50) === 8);
ok('a zoom within 1 % of 100 % lands on it', P.snapZoom(1.004) === 1 && P.snapZoom(0.995) === 1 && P.snapZoom(1.02) === 1.02);
// G12 pan
ok('no pan room at 100 % or below', P.maxPan(1) === 0 && P.maxPan(0.5) === 0 && P.clampPan(0.3, 0.8) === 0);
ok('pan room (zoom−1)/(2·zoom): at 2× a quarter of the zoomed picture each way', near(P.maxPan(2), 0.25) && near(P.maxPan(4), 0.375));
ok('a pinch keeps a slider\'s free offset (out of a camera cut-out) but never pushes it further', P.clampPan(0.08, 1, 0.08) === 0.08 && P.panBy(0.08, 0, 400, 1, 0.08) === 0.08 && near(P.panBy(0.08, 5000, 400, 1, 0.08), 0.08) && P.panBy(0.08, -50, 400, 1, 0.08) < 0.08);
ok('a drag never moves the picture off the screen', near(P.panBy(0.2, 5000, 400, 2), 0.25) && near(P.panBy(-0.2, -5000, 400, 2), -0.25));
const at = (z) => P.panBy(0, 10, 400, z) * 400 * z; // (the move on screen, px, for a 10 px drag)
ok('the drag feels the same at 150 % and at 400 % (REX: 2.2× the finger)', near(at(1.5), 22) && near(at(4), 22), [at(1.5), at(4)]);
// G11 is player.ts using panBy with the midpoint: the same function, checked by mpvpicture.cjs on the page.
// advanced zoom
ok('one axis stretched alone: 50 %…200 %', P.clampScale(0.2) === 0.5 && P.clampScale(3) === 2 && P.clampScale(1.25) === 1.25 && P.clampScale(0) === 1);
// aspect
ok('REX\'s ratios', P.ASPECT_PRESETS.join() === '4:3,16:9,16:10,21:9,32:9,1.85:1,2.35:1,2.39:1');
ok('ratios read: 16:9, 2.35:1, 1,85/1', near(P.ratioOf('16:9'), 16 / 9) && near(P.ratioOf('2.35:1'), 2.35) && near(P.ratioOf('1,85/1'), 1.85) && P.ratioOf('fit') === 0);
ok('your own ratio checked: two numbers above 0, within 1:10…10:1', P.customRatio('3', '2') === '3:2' && P.customRatio('1.9', '1') === '1.9:1' && P.customRatio('0', '2') === null && P.customRatio('a', '2') === null && P.customRatio('30', '1') === null && P.customRatio('', '') === null);
ok('the picture\'s size at 100 % (bars left out)', JSON.stringify(P.fitted(800, 400, 16 / 9)) === JSON.stringify({ w: 711.1111111111111, h: 400 }) && JSON.stringify(P.fitted(400, 800, 16 / 9)) === JSON.stringify({ w: 400, h: 225 }));
// sharpen
ok('sharpness: up to 1 as before; below 0 blurs down to REX\'s −5', P.mpvSharpen(25) === 0.25 && P.mpvSharpen(100) === 1 && P.mpvSharpen(-100) === -5 && P.mpvSharpen(-20) === -1 && P.mpvSharpen(0) === 0);
ok('the page\'s soften: an average of five at most, never a garbage kernel', P.pageSharpen(-100) === -0.2 && P.pageSharpen(100) === 1.2);
// looks on mpv
const vfFor = (t, l) => P.mpvLookVf(t, l);
ok('temperature as mpv\'s colorbalance (warmer: red up, blue down)', /^colorbalance=rs=0\.0[45]:rm=0\.09:bs=-0\.0[45]:bm=-0\.09$/.test(vfFor(30, '')[0]) && vfFor(0, '').length === 0, vfFor(30, ''));
ok('sepia and the negative as mpv filters', /^colorchannelmixer=rr=0\.393/.test(vfFor(0, 'sepia')[0]) && vfFor(0, 'invert')[0] === 'negate');
// Picture with a made-up mpv
const mk = (direct) => { const sets = []; const swaps = []; const video = { _mpv: { set: (n, v) => sets.push([n, String(v)]) }, style: {}, getBoundingClientRect: () => ({ width: 800, height: 450 }) }; const pic = new P.Picture(video, { append() {} }, { directChosen: () => direct, onSwap: (on) => swaps.push(on) }); return { sets, swaps, pic, last: (n) => [...sets].reverse().find((x) => x[0] === n)?.[1] }; };
const F = { brightness: 100, contrast: 100, saturation: 100, hue: 0, gamma: 100, sharpness: 0, temperature: 0 };
let w = mk(false);
for (const k of Object.keys(P.FILTER_PRESETS)) { w.sets.length = 0; w.pic.apply(F, 1, k); const eq = ['brightness', 'contrast', 'saturation', 'gamma', 'hue', 'sharpen'].some((n) => Number(w.last(n)) !== 0); const vf = w.last('vf'); ok(`look «${k}» changes mpv's picture`, eq || !!vf, w.sets); }
w.sets.length = 0; w.pic.apply(F, 1, 'warm'); ok('«Warm» on mpv: its temperature as a filter', /colorbalance/.test(w.last('vf')), w.last('vf'));
w.sets.length = 0; w.pic.apply(F, 1, 'invert'); ok('«Inverted» on mpv: negate, the hue turned half way (as the page\'s)', w.last('vf') === 'negate' && Math.abs(Number(w.last('hue'))) === 100, [w.last('vf'), w.last('hue')]);
w.sets.length = 0; w.pic.apply({ ...F, sharpness: -60 }, 1, ''); ok('sharpness −60 → mpv sharpen −3 (a blur)', w.last('sharpen') === '-3.00');
w.sets.length = 0; w.pic.transform({ rotate: 0, flipH: true, flipV: false, zoom: 0.5, panX: 0.1, panY: -0.05, crop: '', scaleX: 1.5, scaleY: 0.8 }); ok('mpv: zoom 0.5 = video-zoom −1, the pan as given, each axis scaled, mirrored', w.last('video-zoom') === '-1.000' && w.last('video-pan-x') === '0.1000' && w.last('video-pan-y') === '-0.0500' && w.last('video-scale-x') === '1.500' && w.last('video-scale-y') === '0.800' && w.last('vf') === 'hflip', w.sets);
w.sets.length = 0; w.pic.apply({ ...F, temperature: -40 }, 1, ''); ok('the mirroring kept when a look is applied after it', /^hflip,colorbalance/.test(w.last('vf')), w.last('vf'));
w.sets.length = 0; w.pic.transform({ rotate: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0, crop: '', fill: true }); ok('«Crop to fill» kept by the transform (panscan 1)', w.last('panscan') === '1');
ok('no decoder change when the direct decoder is not the one chosen', !w.sets.some((x) => x[0] === 'hwdec' || x[0] === 'vo') && !w.swaps.length);
// direct (the reader's choice kept in the player's preferences)
w = mk(true); w.pic.transform({ rotate: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0, crop: '' }); w.pic.apply(F, 1, '');
ok('direct, nothing to draw: the decoder left alone', !w.sets.some((x) => x[0] === 'hwdec' || x[0] === 'vo'));
w.sets.length = 0; w.pic.transform({ rotate: 0, flipH: true, flipV: false, zoom: 1, panX: 0, panY: 0, crop: '' });
const i1 = w.sets.findIndex((x) => x[0] === 'hwdec'), i2 = w.sets.findIndex((x) => x[0] === 'vo');
ok('direct + Mirror: the copying decoder, then mpv\'s own output, said once', w.last('hwdec') === 'mediacodec-copy' && /^gpu/.test(w.last('vo')) && i1 < i2 && w.swaps.join() === 'true' && w.last('vf') === 'hflip', w.sets);
w.sets.length = 0; w.pic.apply({ ...F, saturation: 120 }, 1, ''); ok('a filter too while there: no second switch', !w.sets.some((x) => x[0] === 'hwdec' || x[0] === 'vo'));
w.sets.length = 0; w.pic.transform({ rotate: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0, crop: '' }); ok('Mirror off but a filter on: still copying', !w.sets.some((x) => x[0] === 'hwdec'));
w.sets.length = 0; w.pic.apply(F, 1, ''); const j1 = w.sets.findIndex((x) => x[0] === 'vo'), j2 = w.sets.findIndex((x) => x[0] === 'hwdec');
ok('all off: back to direct (its output first, then MediaCodec)', w.last('vo') === 'mediacodec_embed' && w.last('hwdec') === 'mediacodec' && j1 < j2 && w.swaps.join() === 'true,false', w.sets);
ok('directSwap: only when chosen and needed; back when not needed or not chosen', P.directSwap(true, true, false) === 'toCopy' && P.directSwap(true, false, true) === 'back' && P.directSwap(false, true, true) === 'back' && P.directSwap(false, true, false) === null && P.directSwap(true, true, true) === null);
// web: the pan in px from the picture's size
const vid = { style: {}, videoWidth: 1920, videoHeight: 1080, getBoundingClientRect: () => ({ width: 800, height: 450 }) }; const wp = new P.Picture(vid, { append() {} });
ok('the page: pan as a share of the zoomed picture, in px', wp.transform({ rotate: 0, flipH: false, flipV: false, zoom: 2, panX: 0.25, panY: 0, crop: '', size: { w: 800, h: 450 } }) === 'translate(400px, 0px) scale(2, 2)', vid.style.transform);
ok('the page: zoom below 100 % and one axis stretched', wp.transform({ rotate: 0, flipH: false, flipV: false, zoom: 0.5, panX: 0, panY: 0, crop: '', scaleX: 1.2, scaleY: 1 }) === 'scale(0.6, 0.5)', vid.style.transform);
// frame number
ok('frame n / total from mpv\'s estimates (not time × rate)', JSON.stringify(P.frameCount({ number: 1234, count: 34000, time: 51.4, duration: 1420, fps: 23.976 })) === JSON.stringify({ n: 1234, total: 34000 }));
ok('frame n / total without mpv: time × rate, length × rate', JSON.stringify(P.frameCount({ time: 10, duration: 100, fps: 25 })) === JSON.stringify({ n: 250, total: 2500 }) && P.frameCount({ number: null, count: 0, time: 1, duration: 0, fps: 30 }).total === 0);
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
