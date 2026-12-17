// node tests/subtextsync.cjs — S6 guided live sync and the P8 auto-sync tiers (src/player/textSync.ts), the subtitle
// looks (subPresets.ts) and the subtitle panel's size (pc/panelSize.ts): one point is a delay; two points far apart fix a
// drift (a rate), as the player's delay and rate; two too close (< 3 s) or too steep (> 5 %) keep the latest alone;
// the verdict's tiers (a clear peak applied, a near one offered, «different version», declined, error); the pill's
// words; the seeds, a look saved, matched, overwritten and deleted, twelve at most; the panel's size clamped and keyed.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const store = {}; global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const T = load('player/textSync.ts'); const L = load('player/subPresets.ts'); const P = load('player/pc/panelSize.ts');
const near = (a, b, e = 1e-3) => Math.abs(a - b) < e;
ok('no point: the nudge alone', T.deltaFn([], 0.2)(50) === 0.2);
ok('one point: a constant delay', near(T.timingOf([{ t: 10, at: 12.5 }], 0).delay, 2.5) && T.timingOf([{ t: 10, at: 12.5 }], 0).rate === 1);
// (A subtitle made at 25 fps on a 23.976 video: shown = 1.0427 × t; two points fix it.)
const k = 25 / 23.976; const pts = [{ t: 100, at: 100 * k }, { t: 1000, at: 1000 * k }];
const tm = T.timingOf(pts, 0); ok('two points far apart: the drift fixed (rate and delay)', near(tm.rate, k, 1e-4) && near(tm.delay, 0, 1e-2), tm);
ok('…every line lands where heard', near(tm.rate * 500 + tm.delay, 500 * k, 1e-2));
ok('two points 2 s apart: the latest alone (reaction time, not drift)', near(T.timingOf([{ t: 10, at: 11 }, { t: 12, at: 13.4 }], 0).delay, 1.4) && T.timingOf([{ t: 10, at: 11 }, { t: 12, at: 13.4 }], 0).rate === 1);
ok('a 10 % slope: the latest alone', T.timingOf([{ t: 0, at: 0 }, { t: 100, at: 110 }], 0).rate === 1);
const ev = T.evaluatePoints([{ t: 10, at: 11 }, { t: 12, at: 13.4 }]); ok('evaluate: the gap said', ev.gapSec === 2, ev);
ok('evaluate: the slope said in %', T.evaluatePoints([{ t: 0, at: 0 }, { t: 100, at: 110 }]).slopePct === 10);
ok('slope ≤ 0.05 kept', T.timingOf([{ t: 0, at: 0 }, { t: 100, at: 104 }], 0).rate === 1.04);
ok('points: the first and the newest kept', JSON.stringify(T.addPoint(T.addPoint(T.addPoint([], { t: 1, at: 1 }), { t: 2, at: 2 }), { t: 3, at: 3 }).map((p) => p.t)) === '[1,3]');
ok('the line on screen (or the last shown)', T.lineAt([{ start: 1, end: 2 }, { start: 5, end: 6 }], 3) === 0 && T.lineAt([{ start: 1, end: 2 }], 0.5) === -1);
const ph = (o) => T.syncPhase(o);
ok('tiers: a clear peak applied; a near one offered', ph({ ok: true, score: 0.5, second: 0.2, kind: 'moved' }) === 'synced' && ph({ ok: true, score: 0.25, second: 0.2, kind: 'moved' }) === 'offer');
ok('tiers: in sync is synced; unsure on another release is «different version»; else declined', ph({ ok: true, kind: 'insync' }) === 'synced' && ph({ ok: false, why: 'unsure', kind: 'fail', mismatch: true }) === 'wrong' && ph({ ok: false, why: 'unsure', kind: 'fail' }) === 'declined' && ph({ ok: false, why: 'no-speech', kind: 'fail', mismatch: true }) === 'declined');
ok('tiers: an error and a picture subtitle said as such', ph({ ok: false, kind: 'error' }) === 'error' && ph({ ok: false, kind: 'picture' }) === 'picture');
ok('pill: +300 ms / −50 ms / 0 ms', T.offsetText(0.3) === '+300 ms' && T.offsetText(-0.05) === '−50 ms' && T.offsetText(0) === '0 ms');
// ---- looks
const now = { subBackground: 'shadow', subFont: '', subSize: 90, subColor: '#FFFFFF', subOutline: '#000000', subOutlineWidth: 2, subPos: 100, subBgOpacity: 60 };
const snap = L.snapshot(now, { align: 'center', assMode: 'no', spacing: 0 });
ok('three seeds; the English seed matches the default look (colours read in any case)', L.SEED_LOOKS.length === 3 && L.matches(L.SEED_LOOKS[0], snap) && !L.matches(L.SEED_LOOKS[1], snap));
// (G4: Harbor's seeds — English, Foreign, Arabic — each with its font field: here the app's default font (Inter for
// Latin, the main Arabic font for Arabic; the default is ours), never Amiri; Arabic forces the style on styled subtitles.)
ok('the seeds are Harbor\'s three, each carrying a font — the app\'s default (empty), never Amiri; Foreign and Arabic bigger, Arabic forced', L.SEED_LOOKS.map((l) => l.id).join() === 'english,foreign,arabic' && L.SEED_LOOKS.every((l) => 'font' in l.values && l.values.font === '' && !/amiri/i.test(JSON.stringify(l))) && L.SEED_LOOKS[1].values.size > L.SEED_LOOKS[0].values.size && L.SEED_LOOKS[2].values.assMode === 'force' && L.patchOf(L.SEED_LOOKS[2].values).prefs.subFont === '');
ok('no yellow among the seeds', L.SEED_LOOKS.every((l) => !/^#ff(e|d|c)/i.test(l.values.color)));
let r = L.addLook(L.SEED_LOOKS, ' Mine ', { ...snap, size: 150 }); ok('a look saved after the others, named', r.list.length === 4 && r.list[3].name === 'Mine' && r.list[3].values.size === 150);
const pa = L.patchOf(r.list[3].values); ok('a look split into the prefs and the subtitle prefs', pa.prefs.subSize === 150 && pa.sub.align === 'center' && pa.sub.assMode === 'no');
let list = L.overwriteLook(r.list, r.id, { ...snap, size: 200 }); ok('overwritten', list[3].values.size === 200);
list = L.removeLook(list, r.id); ok('deleted', list.length === 3);
let many = []; for (let i = 0; i < 14; i++) many = L.addLook(many, 'L' + i, snap).list; ok('twelve at most (the oldest let go)', many.length === 12 && many[0].name === 'L2');
ok('steps: outline 1–6 by halves, size 40–250 by 5', L.stepOutline(6, 0.5) === 6 && L.stepOutline(1.2, -0.5) === 1 && L.stepSize(248, 5) === 250 && L.stepSize(40, -5) === 40);
// ---- the panel's size
ok('size: 720 × 460 at first, clamped 420–920 × 320–720', JSON.stringify(P.clampPanelSize({ width: 2000, height: 100 }, { width: 1920, height: 1080 })) === '{"width":920,"height":320}' && P.DEFAULT_PANEL_SIZE.width === 720);
ok('size: a small window (1280 × 720) keeps 48 px across and 120 px below', JSON.stringify(P.clampPanelSize({ width: 2000, height: 2000 }, { width: 900, height: 600 })) === '{"width":852,"height":480}');
ok('keys: arrows 24 px (Shift 48), Home back to the first size, others nothing', P.keySize({ width: 500, height: 400 }, 'ArrowLeft', false).width === 476 && P.keySize({ width: 500, height: 400 }, 'ArrowUp', true).height === 448 && P.keySize({ width: 1, height: 1 }, 'Home', false).width === 720 && P.keySize({ width: 1, height: 1 }, 'a', false) === null);
// ---- S6b: a section moved on its own, a line found by its words, a styled file re-timed whole
{ const secs = T.putSection(T.putSection([], { lo: 2, hi: 4, off: 1.5 }), { lo: 2, hi: 4, off: 0.7 });
  ok('S6b: a section set again replaces the one over the same lines', secs.length === 1 && secs[0].off === 0.7);
  const cues = [0, 1, 2, 3, 4, 5].map((i) => ({ start: i * 10, end: i * 10 + 2, text: `Line ${i}` }));
  const sh = T.shownCues(cues, (t) => t + 2, secs);
  ok('S6b: shown lines — the whole moved 2 s, lines 2–4 0.7 s more, the rest not', sh[0].start === 2 && sh[1].start === 12 && near(sh[2].start, 22.7) && near(sh[4].end, 44.7) && sh[5].start === 52, sh.map((c) => c.start));
  ok('S6b: never before 0', T.shownCues([{ start: 0.5, end: 1, text: 'a' }], (t) => t - 2, [])[0].start === 0);
  ok('S6b: lines found by their words, any case, tags ignored', JSON.stringify(T.findLines([{ text: 'The {\\i1}Harbour{\\i0} light' }, { text: 'nothing' }, { text: '<i>harbour</i> again' }], 'HARBOUR')) === '[0,2]' && T.findLines(cues, '  ').length === 0);
  const ass = 'Dialogue: 0,0:00:10.00,0:00:12.50,Default,,0,0,0,,{\\b1}Hi\nComment: 0,0:01:00.00,0:01:02.00,Default,,0,0,0,,note\n';
  const re = T.retimeAss(ass, (t) => t * 1.5 + 1);
  ok('S6b: a styled file re-timed whole, its styling kept', /Dialogue: 0,0:00:16\.00,0:00:19\.75,Default,,0,0,0,,\{\\b1\}Hi/.test(re) && /Comment: 0,0:01:31\.00,0:01:34\.00/.test(re), re); }
// ---- S6/S7 on both engines: the old heard/seen marks gone; Shift+H / Shift+J the live sync's on a phone too; the pill says every delay change
{ const fs = require('node:fs'); const rd = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'); const sub = rd('player/subtitles.ts'), pl = rd('player/player.ts'), keys = rd('player/keyTable.ts');
  ok('S6: syncMark and heardAt gone from the player', !/syncMark|heardAt/.test(sub + pl));
  ok('S6: Shift+H → the line heard now, Shift+J → the guided card, on every engine (no computer-only branch)', /'Shift\+KeyH'/.test(keys) && /'Shift\+KeyJ'/.test(keys) && /case 'syncHeard': void S\.liveKey\('heard'\); break; case 'syncSeen': void S\.liveKey\('open'\);/.test(pl));
  ok('S6: the phone\'s timing tab opens the guided card', /kt-livesync/.test(sub) && /liveKey\('open'\)/.test(sub));
  ok('S7: the delay said by the pill alone (no text flash), a phone\'s too', /const sayDelay = \(\) => \{ void import\('\.\/pc\/offsetPill'\)\.then\(\(m\) => m\.showOffsetPill\(root, subDelay\)\); \};/.test(sub) && !/subDelayNow/.test(sub));
  for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const tx = rd(`i18n/${l}.ts`); ok(`${l}: the heard/seen strings gone, live sync named`, !/\b(subSyncHeard|subSyncFirst|subSyncHeardBtn|subSyncSeenBtn|subDelayNow):/.test(tx) && /\bliveSyncHint:/.test(tx)); } }
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
