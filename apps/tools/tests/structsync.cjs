// node tests/structsync.cjs — S12 structural sync (src/player/structSync.ts), S22 the runtime prior
// (src/player/runtimePrior.ts) and the S19/S23 pure parts (syncBar.ts, syncPop.ts): a subtitle lined up with another one
// by structure alone — the same lines in another language, 3.2 s late; 4 % fast (a 25 fps subtitle); a few lines
// missing and two split in two; not the same episode at all (refused); a styled file only moved. The prior: a video
// 4 % shorter than the show's runtime favours 23.976/25; one as long favours 1; nothing known, no prior. The bar's
// steps clamp at ±60 s and round to 0.01; the verdict's dwell times. Made-up lines only.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const S = load('player/structSync.ts');
const near = (a, b, e) => Math.abs(a - b) <= e;
// (A made-up episode: 160 lines with uneven gaps and lengths, some with numbers and names.)
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const WORDS = ['harbour', 'lantern', 'north', 'tide', 'signal', 'rope', 'ferry', 'storm', 'gull', 'keeper'];
const pivot = []; let tm = 20;
for (let i = 0; i < 160; i++) { const d = 0.8 + rnd() * 3.5; const n = 1 + Math.floor(rnd() * 9); const txt = (i % 7 === 0 ? `Pier ${i} at ${n}:30` : i % 5 === 0 ? `${WORDS[i % 10]} Marlow?` : 'x'.repeat(5 + Math.floor(d * 9))) + (i % 3 === 0 ? '!' : ''); pivot.push({ start: tm, end: tm + d, text: txt }); tm += d + 0.2 + rnd() * (i % 9 === 0 ? 8 : 2); }
// (The same lines «in another language»: other letters, the numbers and names kept, as a translation does.)
const other = (c) => ({ ...c, text: c.text.replace(/x+/g, (m) => 'ق'.repeat(Math.round(m.length * 0.9))) });
const shifted = (k, d) => pivot.map((c) => ({ start: (c.start - d) / k, end: (c.end - d) / k, text: other(c).text }));
let r = S.structuralSync(shifted(1, 3.2), pivot);
ok('another language, 3.2 s late: applied, delay +3.2 s', r.decision === 'apply' && near(r.delay, 3.2, 0.05) && r.rate === 1, r);
const k = 25 / 23.976; r = S.structuralSync(shifted(k, -1.5), pivot);
ok('a 25 fps subtitle on a 23.976 video: the rate found (on the grid) and the delay', r.decision !== 'refuse' && near(r.rate, k, 1e-6) && near(r.delay, -1.5, 0.1), r);
r = S.structuralSync(shifted(k, -1.5), pivot, { offsetOnly: true });
ok('a styled file: only moved (no rate)', r.rate === 1, r);
// (Lines missing, two split in two.)
const holes = shifted(1, -2).filter((_, i) => i % 11 !== 4).flatMap((c, i) => (i === 30 || i === 90 ? [{ ...c, end: (c.start + c.end) / 2 }, { ...c, start: (c.start + c.end) / 2 }] : [c]));
r = S.structuralSync(holes, pivot); ok('lines missing and two split: still lined up, −2 s', r.decision !== 'refuse' && near(r.delay, -2, 0.1), r);
// (Another episode entirely: a different rhythm.)
seed = 99; const wrong = []; tm = 5; for (let i = 0; i < 150; i++) { const d = 0.5 + rnd() * 5; wrong.push({ start: tm, end: tm + d, text: 'z'.repeat(3 + Math.floor(rnd() * 40)) }); tm += d + rnd() * 6; }
{ const far = shifted(1, -95); const r1 = S.structuralSync(far, pivot); const r2 = S.structuralSync(far, pivot, { maxDelay: 60 });
  ok('95 s off: lined up within ten minutes; past the player\'s ±60 s limit refused as too far, not cut short', r1.decision !== 'refuse' && near(r1.delay, -95, 0.1) && r2.decision === 'refuse' && r2.rule === 'too-far', [r1, r2]); }
r = S.structuralSync(wrong, pivot); ok('another episode: not applied', r.decision !== 'apply', r);
ok('nothing to line up: refused', S.structuralSync([], pivot).decision === 'refuse' && S.structuralSync(pivot.slice(0, 3), pivot).decision === 'refuse');
const al = S.alignCues(shifted(1, 0), pivot); ok('the alignment: anchors in order, most lines matched, all three thirds', al.anchors.length > 100 && al.anchors.every((a, i) => i === 0 || a.src >= al.anchors[i - 1].src) && al.coverage > 0.8 && Math.min(...al.regions) > 0.6, { n: al.anchors.length, c: al.coverage, r: al.regions });
ok('the fit: an outlier anchor does not move it', near(S.fitAnchors([...[10, 20, 30, 40, 50, 60].map((x) => ({ src: x, dst: x + 2, w: 1 })), { src: 35, dst: 90, w: 1 }]).delay, 2, 1e-9));

// ---- S22: the runtime prior
const R = load('player/runtimePrior.ts');
ok('prior: a video 4 % shorter than the runtime → 23.976/25', near(R.ratioPrior(24 * 60 * (23.976 / 25), 24 * 60), 23.976 / 25, 1e-9), R.ratioPrior(24 * 60 * 0.959, 24 * 60));
ok('prior: as long as the runtime → 1', R.ratioPrior(23.7 * 60, 24 * 60) === 1);
ok('prior: nothing known, or far off (a double episode) → none', R.ratioPrior(1400, 0) === null && R.ratioPrior(48 * 60, 24 * 60) === null && R.ratioPrior(0, 1440) === null);
ok('prior: a short (3 min) runtime is too coarse to judge a rate → only 1 or none', R.ratioPrior(170, 180) !== 23.976 / 25);
ok('bound: as long as the runtime → 20 s, within 8 % → 30 s, far off or unknown → none', R.offsetCap(1430, 1440) === 20 && R.offsetCap(1380, 1440) === 30 && R.offsetCap(2880, 1440) === null && R.offsetCap(1400, 0) === null);
const ss = load('player/subsync.ts');
ok('subsync: the prior lowers the bar for its ratio and raises it for the others', typeof ss.ratioWins === 'function' && ss.ratioWins(0.501, 0.5, 23.976 / 25, 23.976 / 25) === true && ss.ratioWins(0.501, 0.5, 23.976 / 25, null) === false && ss.ratioWins(0.52, 0.5, 25 / 24, 1) === false && ss.ratioWins(0.52, 0.5, 25 / 24, null) === true);

// ---- S19 / S23 pure parts
const B = load('player/syncBarMath.ts');
ok('bar: +0.5 then −0.1 → 0.4; clamped at ±60; rounded', B.stepDelay(0, 0.5) === 0.5 && B.stepDelay(0.5, -0.1) === 0.4 && B.stepDelay(59.8, 0.5) === 60 && B.stepDelay(-59.9, -0.5) === -60 && B.stepDelay(0.1, 0.2) === 0.3);
ok('bar: dirty only when moved from where it opened', B.isDirty(0.3, 0.3) === false && B.isDirty(0.31, 0.3) === true);
ok('verdict dwell: synced 6 s, thanked 1.6 s, «still off» stays; offer/wrong 12 s; declined/error 7 s; analyzing stays', B.dwellFor('synced', null) === 6000 && B.dwellFor('synced', 'up') === 1600 && B.dwellFor('synced', 'down') === null && B.dwellFor('offer', null) === 12000 && B.dwellFor('wrong', null) === 12000 && B.dwellFor('declined', null) === 7000 && B.dwellFor('error', null) === 7000 && B.dwellFor('analyzing', null) === null);

// ---- strings in all five languages
const fs = require('node:fs'); const rd = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const KEYS = ['sbTitle', 'sbDiscard', 'sbReset', 'sbOpen', 'sbOpenHint', 'svAnalyzing', 'svSynced', 'svDeclined', 'svDismiss', 'svMatched', 'lsSecStyled', 'psMatchTrack', 'psMatchNone', 'subMatchRow', 'subMatchHint', 'lsSearch', 'lsJump', 'lsJumpNow', 'lsSection', 'lsSecFirst', 'lsSecLast', 'lsSecHear', 'lsSecCount', 'lsSave', 'lsSaved', 'lsSyncedName', 'lsNoMatch'];
for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const tx = rd(`i18n/${l}.ts`); const miss = KEYS.filter((k) => !new RegExp(`\\b${k}:`).test(tx)); ok(`${l}: the new strings there`, !miss.length, miss); }
console.log(fails ? `${fails} failed, ${passes} passed` : `all ${passes} passed`); process.exit(fails ? 1 : 0);
