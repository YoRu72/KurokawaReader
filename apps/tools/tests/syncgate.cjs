// node tests/syncgate.cjs — S8, the safety gate a sync result passes (src/player/syncGate.ts, Harbor's fp-gate rules
// and thresholds): apply only with two agreeing signals at ≥ 0.90, offer from 0.65, refuse below; the bounds (30 s,
// 60 s, the frame-rate grid); a styled file never re-timed by a rate; «Apply automatically» off → offered only; never
// worse (+0.08); 60 % of the lines on speech; conflict; already good. The engine's helpers: each signal alone, the
// coverage, the consensus. Pure.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const G = load('player/syncGate.ts'); const S = load('player/subsync.ts');
const good = { offsetSec: 1.2, ratio: 1, score: 0.42, second: 0.2, ok: true, agreeing: 2, conflict: 0, fitBefore: 0.1, fitAfter: 0.42, coverage: 0.8, format: 'srt', applyAuto: true };
const d = (o) => G.evaluateGate({ ...good, ...o });
ok('thresholds are Harbor\'s: apply 0.90 (two signals), offer 0.65, +0.08, coverage 0.6, conflict 0.35/0.6, bounds 30/60 s', G.THRESHOLDS.applyMulti === 0.9 && G.THRESHOLDS.offerFloor === 0.65 && G.THRESHOLDS.minImprovement === 0.08 && G.THRESHOLDS.minCoverage === 0.6 && G.THRESHOLDS.maxConflict === 0.35 && G.THRESHOLDS.hardConflict === 0.6 && G.BOUNDS.maxOffsetSec === 30 && G.BOUNDS.hardOffsetCapSec === 60);
ok('calibration: the engine\'s «sure» edge 0.65, its clear tier 0.90, a weaker one refused', Math.abs(G.pCorrectOf(0.15, 0.08, true) - 0.65) < 1e-9 && Math.abs(G.pCorrectOf(0.3, 0.2, true) - 0.9) < 1e-9 && G.pCorrectOf(0.2, 0.15, false) < 0.65 && G.pCorrectOf(0.6, 0.2, true) <= 0.99);
ok('a clear result, two signals, everything measured → apply', d({}).decision === 'apply', d({}));
ok('one signal only → offer (promotion)', d({ agreeing: 1 }).decision === 'offer' && d({ agreeing: 1 }).rule === 'promotion');
ok('«Apply automatically» off → offer (structural opt-in)', d({ applyAuto: false }).decision === 'offer' && d({ applyAuto: false }).rule === 'structural-opt-in');
ok('a peak under the «sure» test → refuse', d({ score: 0.12, second: 0.1, ok: false }).decision === 'refuse');
ok('a peak sure but not clear → offer', d({ score: 0.2, second: 0.12 }).decision === 'offer');
ok('past 30 s → refuse; past 60 s → refuse', d({ offsetSec: 35 }).decision === 'refuse' && d({ offsetSec: -61 }).decision === 'refuse');
ok('a rate off the frame-rate grid → refuse; 25/23.976 is on it', d({ ratio: 1.2 }).decision === 'refuse' && d({ ratio: 25 / 23.976 }).decision === 'apply');
ok('a styled file re-timed by a rate → refuse (format safety); only moved → fine', d({ ratio: 25 / 23.976, format: 'ass' }).decision === 'refuse' && d({ format: 'ass' }).decision === 'apply');
ok('not better than before by 0.08 → refuse (never worse)', d({ fitBefore: 0.36 }).rule === 'never-worse' && d({ fitBefore: 0.36 }).decision === 'refuse');
ok('under 60 % of lines on speech → refuse (coverage)', d({ coverage: 0.5 }).decision === 'refuse' && d({ coverage: 0.5 }).rule === 'coverage');
ok('signals pulling apart → offer; far apart → refuse', d({ conflict: 0.4 }).decision === 'offer' && d({ conflict: 0.7 }).decision === 'refuse');
ok('already fitting well → refuse (left alone)', d({ fitBefore: 0.5, fitAfter: 0.62 }).rule === 'already-good');
ok('consensus: other subtitles within 0.3 s at the same rate count', G.consensusOf(1.2, 1, [{ shift: 1.4, ratio: 1 }, { shift: 3, ratio: 1 }, { shift: 1.2, ratio: 25 / 24 }]) === 1);
// The engine's helpers, on made-up speech: a voice every 3 s for 1.5 s, the subtitle 2 s late.
const len = 9000; const on = new Uint8Array(len); for (let t = 0; t < len; t++) on[t] = (t % 300) < 150 ? 1 : 0; const ws = [{ start: 0, on }];
const sp = []; for (let k = 1; k < 29; k++) sp.push({ start: k * 3 + 0.75, end: k * 3 + 2.15 }); // (each line up 0.25 s before its voice — the usual lead-in — once moved back 1 s)
ok('coverage: lines on speech at the right delay, off it at a wrong one', S.coverageOf(ws, sp, 1, -1) > 0.9 && S.coverageOf(ws, sp, 1, 0.5) < 0.2, [S.coverageOf(ws, sp, 1, -1), S.coverageOf(ws, sp, 1, 0.5)]);
const sg = S.signalsAt(ws, sp, 1, -1), bad = S.signalsAt(ws, sp, 1, 0.5);
ok('each signal alone: both high at the right delay, low at a wrong one', sg.lvl > 0.5 && sg.ons > 0.15 && bad.lvl < sg.lvl, { sg, bad });
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
