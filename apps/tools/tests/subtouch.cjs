// node tests/subtouch.cjs: the phone's touches on what mpv draws and on the held speed, as numbers (gestureMath.ts, A9):
// mpv's subtitle box found from its sub-text, sub-pos and sub-scale on the picture (the line's bottom where mpv puts it,
// 55 units a line at 720 times the scale, 34 units of room), no box with no line; a drag on it moves the place in mpv's
// 0–150, a pinch sizes it 40–250 % (a pinch begun under 8 px ignored); a swipe up while the speed is held locks it, down
// unlocks it, 60 px either way; «Swipe up to lock» after 2 s, three times at most; four fingers within 16 px.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); };
const src = path.join(__dirname, '..', 'src');
const out = esbuild.buildSync({ stdin: { contents: `export * from ${JSON.stringify(path.join(src, 'player/gestureMath'))};`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const G = m.exports;
// the subtitle box: a 720 px tall picture from y 40, place 100, scale 1, two lines
const b = G.subBox({ pos: 100, scale: 1, lines: 2, vrT: 40, vrH: 720 });
ok('the box ends 34 units under the line\'s bottom (40 + 708 + 34)', b && Math.round(b.bottom) === 782, b);
ok('two lines of 55 units (×1.15) and 34 units of room above', b && Math.round(b.top) === Math.round(748 - 2 * 55 * 1.15 - 34), b);
const b2 = G.subBox({ pos: 100, scale: 2, lines: 2, vrT: 40, vrH: 720 }); ok('scale 2: twice as tall', b2 && Math.round(748 - b2.top - 34) === Math.round(2 * (748 - b.top - 34)), [b, b2]);
const half = G.subBox({ pos: 50, scale: 1, lines: 1, vrT: 0, vrH: 360 }); ok('place 50 on a 360 px picture: the bottom half way (less the margin)', half && Math.round(half.bottom - 17) === Math.round((360 - 6) * 0.5), half);
ok('no line on screen: no box', G.subBox({ pos: 100, scale: 1, lines: 0, vrT: 0, vrH: 720 }) === null);
ok('a place past 150 held at 150', Math.round(G.subBox({ pos: 400, scale: 1, lines: 1, vrT: 0, vrH: 720 }).bottom) === Math.round(708 * 1.5 + 34));
ok('lines counted from sub-text: real lines, \\N, ASS tags out, blank ones not', G.subLines('one\ntwo') === 2 && G.subLines('{\\an8}a\\Nb\\Nc') === 3 && G.subLines('') === 0 && G.subLines(null) === 0 && G.subLines('{\\p1}') === 0);
// the drag and the pinch
ok('a drag of 72 px down on a 720 px picture: +10', G.subDragPos(90, 72, 720) === 100);
ok('the place held in 0–150', G.subDragPos(140, 400, 720) === 150 && G.subDragPos(5, -400, 720) === 0);
ok('a pinch twice as wide: twice the size, in steps of 5', G.subPinchSize(100, 200, 100) === 200 && G.subPinchSize(100, 123, 100) === 125);
ok('the size held in 40–250', G.subPinchSize(200, 400, 100) === 250 && G.subPinchSize(60, 20, 100) === 40);
ok('a pinch begun under 8 px is ignored', G.subPinchSize(100, 300, 5) === 100);
// the held speed's lock
ok('a swipe up 60 px locks, down 60 px unlocks, less does nothing', G.lockTurn(-61, false) === 'lock' && G.lockTurn(61, true) === 'unlock' && G.lockTurn(-59, false) === null && G.lockTurn(-90, true) === null && G.lockTurn(90, false) === null);
ok('the hint after 2 s, three times at most', G.LOCK_HINT_AFTER_MS === 2000 && G.LOCK_HINTS === 3);
ok('four fingers: within 16 px, 500 ms', G.FOUR_TAP_SLOP === 16 && G.FOUR_TAP_MS === 500);
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
