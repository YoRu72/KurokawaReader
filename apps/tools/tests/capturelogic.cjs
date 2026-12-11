// node tests/capturelogic.cjs: Capture's pure engine (src/capture/*, no browser, no ffmpeg run) on made-up numbers —
// cuts, dissolves and fades found in synthetic score sequences; scenes; opening/ending ranges from chapters and by
// detection; the still picker (count, spread, the same seed the same set, near-duplicates dropped, marked ranges and
// transitions and dark or blurred frames never picked), re-roll and nudge; GIF moments (one scene each, length
// bounds, bound by a line); the naming table (tokens, padding, clashes, reserved names, direction marks); the grid's
// geometry; Arabic lines in missing fonts given Uthman; the zip; the ffmpeg argument lists; recipes.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); } };
const src = path.join(__dirname, '..', 'src/capture');
const entry = ['features', 'analyze', 'pick', 'naming', 'grid', 'assFallback', 'zip', 'recipe', 'allframes', 'library', 'scenemap', 'runcheck', 'keep'].map((m) => `export * from ${JSON.stringify(path.join(src, m))};`).join('\n') + `\nexport { scanArgs, frameArgs, framesArgs, readProbe, filterPath, probeMemo } from ${JSON.stringify(path.join(src, 'io'))};` + `\nexport * from ${JSON.stringify(path.join(src, '..', 'ui', 'progressText'))};`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const C = m.exports;

/* ---------- synthetic samples ---------- */
let rs = 12345; const rnd = () => { rs = (rs * 1103515245 + 12345) >>> 0; return rs; };
const flip = (h, bits) => { const x = [h[0], h[1]]; for (const b of bits) { if (b < 32) x[1] = (x[1] ^ (1 << b)) >>> 0; else x[0] = (x[0] ^ (1 << (b - 32))) >>> 0; } return x; };
const FPS = 3;
/** Scenes: [{ len (s), luma, sharp, motion, hash? }] joined by 'cut' | {dissolve: steps} | {fade: true}. */
function build(parts) {
  const S = []; let t = 0; let prevHash = null;
  const push = (o) => { S.push({ t: Math.round(t * 1000) / 1000, luma: o.luma, hash: o.hash, sharp: o.sharp, motion: o.motion, color: o.color || [90, 120, 160] }); t += 1 / FPS; };
  for (const p of parts) {
    if (p.scene) {
      const base = p.hash || [rnd(), rnd()]; const n = Math.round(p.scene * FPS);
      for (let i = 0; i < n; i++) push({ luma: p.luma ?? 110, hash: flip(base, i % 2 ? [i % 64] : []), sharp: (p.sharp ?? 600) + (i === Math.floor(n / 2) ? 80 : 0), motion: i === 0 && prevHash ? (p.entry ?? 45) : (p.motion ?? 3) });
      prevHash = base; S._last = base;
    } else if (p.dissolve) {
      // From the last scene's hash to the next one's, a few bits at a time; the middle softer.
      const from = S._last, to = p.to; const diff = []; for (let b = 0; b < 64; b++) { const x = b < 32 ? ((from[1] ^ to[1]) >>> b) & 1 : ((from[0] ^ to[0]) >>> (b - 32)) & 1; if (x) diff.push(b); }
      const steps = p.dissolve; let h = from;
      for (let k = 1; k < steps; k++) { h = flip(h, diff.slice(Math.floor(((k - 1) * diff.length) / steps), Math.floor((k * diff.length) / steps))); push({ luma: 110, hash: h, sharp: 250, motion: 7 }); }
    } else if (p.fade) {
      for (const l of [70, 35, 8, 6, 30, 75]) push({ luma: l, hash: [rnd(), rnd()], sharp: 120, motion: 10 });
    }
  }
  delete S._last; return S;
}
const H = () => [rnd(), rnd()];
const hB = H(), hC = H(), hD = H();
const seq = build([{ scene: 6 }, { scene: 5 }, { dissolve: 4, to: hB }, { scene: 6, hash: hB, entry: 7 }, { fade: true }, { scene: 7, hash: hC, entry: 10 }, { scene: 4, hash: hD }, { scene: 5 }]);
const cuts = C.findCuts(seq);
const kinds = cuts.map((c) => c.kind);
ok('cuts: two hard cuts, a dissolve and a fade (in order)', JSON.stringify(kinds) === JSON.stringify(['cut', 'dissolve', 'fade', 'cut', 'cut']), cuts);
const dis = cuts.find((c) => c.kind === 'dissolve'); ok('dissolve spans its steps', dis && dis.to - dis.from >= 0.9 && dis.to - dis.from <= 1.8, dis);
const fade = cuts.find((c) => c.kind === 'fade'); ok('fade spans the dark run and its slopes', fade && fade.to - fade.from >= 1.3, fade);
ok('first hard cut at about 6 s', Math.abs(cuts[0].at - 6) < 0.4, cuts[0]);
const scenes = C.findScenes(seq, cuts, seq[seq.length - 1].t + 0.34);
ok('scenes: six', scenes.length === 6, scenes.map((s) => [s.start, s.end]));
ok('no scene sample inside a transition', scenes.every((s) => seq.slice(s.samples[0], s.samples[1] + 1).every((x) => !cuts.some((c) => c.kind !== 'cut' && x.t > c.from + 0.01 && x.t < c.to - 0.01))));
ok('each scene has a best sample, not dark', scenes.every((s) => s.best >= 0 && seq[s.best].luma >= 20));
// A camera pan (steady change, no stable ends) is not a cut
const pan = build([{ scene: 4 }]); for (let i = 3; i < pan.length; i++) { pan[i].hash = flip(pan[i - 1].hash, [(i * 7) % 64, (i * 13) % 64, (i * 5) % 64]); pan[i].motion = 9; }
ok('a steady pan: no cut', C.findCuts(pan).length === 0, C.findCuts(pan));
// Calm, different picture (hash far, motion low but not zero) is a cut
const calm = build([{ scene: 3 }, { scene: 3, entry: 8 }]); ok('a calm cut to a different picture is a cut', C.findCuts(calm).length === 1);
// All-black stretch at the start: a fade-in only
const fin = build([{ fade: true }, { scene: 4, entry: 10 }]); ok('fade-in from black at the start', C.findCuts(fin).some((c) => c.kind === 'fade'));

/* ---------- ranges ---------- */
ok('chapter OP', C.chapterKind('OP') === 'opening' && C.chapterKind('Opening') === 'opening' && C.chapterKind('opening credits') === 'opening');
ok('chapter ED/Ending', C.chapterKind('ED') === 'ending' && C.chapterKind('Ending') === 'ending' && C.chapterKind('エンディング') === 'ending');
ok('chapter Preview/予告', C.chapterKind('Preview') === 'preview' && C.chapterKind('予告') === 'preview' && C.chapterKind('Next Episode') === 'preview');
ok('chapter credits', C.chapterKind('Credits') === 'credits');
ok('chapter Part A/Episode: none', C.chapterKind('Part A') === null && C.chapterKind('Episode') === null && C.chapterKind('Prologue') === null && C.chapterKind('Opened door') === null);
const chR = C.findRanges([], [], 1440, [{ start: 0, end: 90, title: 'OP' }, { start: 90, end: 1300, title: 'Part A' }, { start: 1300, end: 1390, title: 'ED' }, { start: 1390, end: 1440, title: 'Preview' }]);
ok('ranges from chapters: OP, ED, preview at confidence 1', chR.length === 3 && chR.every((r) => r.source === 'chapters' && r.confidence === 1) && chR[0].kind === 'opening' && chR[2].kind === 'preview', chR);
// A 24-minute episode: calm scenes of ~8 s, a dense 90 s block at 120 s (OP, karaoke) and at 1290 s (ED).
function episode(withCues) {
  const parts = []; let t = 0; const cues = [];
  while (t < 1432) { const dense = (t >= 120 && t < 210) || (t >= 1290 && t < 1380); const L = dense ? 5 / 3 : 8; parts.push({ scene: L }); t += L; }
  const S = build(parts); const D = S[S.length - 1].t + 0.34;
  if (withCues) { for (let x = 126; x < 205; x += 5) cues.push({ start: x, end: x + 4, text: 'la', karaoke: true }); for (let x = 1296; x < 1376; x += 5) cues.push({ start: x, end: x + 4, text: 'la', karaoke: true }); for (let x = 220; x < 1280; x += 9) cues.push({ start: x, end: x + 3, text: 'line' }); }
  return { S, D, cues };
}
const E1 = episode(true); const c1 = C.findCuts(E1.S); const r1 = C.findRanges(E1.S, c1, E1.D, [], E1.cues);
const op1 = r1.find((r) => r.kind === 'opening'), ed1 = r1.find((r) => r.kind === 'ending');
ok('detected opening near 120–210 (±6 s)', op1 && Math.abs(op1.start - 120) <= 6 && Math.abs(op1.end - 210) <= 6, r1);
ok('detected ending near 1290–1380 (±6 s)', ed1 && Math.abs(ed1.start - 1290) <= 6 && Math.abs(ed1.end - 1380) <= 6, r1);
ok('detected preview after the ending (to the end)', r1.some((r) => r.kind === 'preview' && Math.abs(r.end - E1.D) < 0.5), { r1, D: E1.D });
ok('confidences between 0.45 and 1', r1.every((r) => r.confidence >= 0.45 && r.confidence <= 1));
const E2 = episode(false); const r2 = C.findRanges(E2.S, C.findCuts(E2.S), E2.D, [], []);
ok('no subtitles: opening still found by its cut density, lower confidence', r2.some((r) => r.kind === 'opening' && Math.abs(r.start - 120) <= 8 && r.confidence <= 0.75), r2);
ok('a short video: no ranges', C.findRanges(seq, cuts, 40, [], []).length === 0);
const flat = build(Array.from({ length: 180 }, () => ({ scene: 8 }))); ok('an even episode: no opening found', !C.findRanges(flat, C.findCuts(flat), 1440, [], []).some((r) => r.kind === 'opening'), C.findRanges(flat, C.findCuts(flat), 1440, [], []));
const ac = C.assCues('[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.00,OP,,0,0,0,,{\\k20}la{\\k30}la\nDialogue: 0,0:00:04.00,0:00:05.50,Default,,0,0,0,,Hello\nDialogue: 0,0:00:06.00,0:00:07.00,Sign,,0,0,0,,{\\pos(10,20)}EXIT');
ok('assCues: karaoke, speech, sign', ac.length === 3 && ac[0].karaoke && !ac[1].karaoke && !ac[1].sign && ac[2].sign && ac[1].start === 4 && ac[1].end === 5.5, ac);

/* ---------- picking ---------- */
const scanOf = (S, D, ranges = [], extra = {}) => { const cs = C.findCuts(S); return { key: 'k', duration: D, fps: 24, width: 1920, height: 1080, samples: S, cuts: cs, scenes: C.findScenes(S, cs, D), ranges, scanned: D, complete: true, ...extra }; };
const parts = []; for (let i = 0; i < 40; i++) parts.push({ scene: 3 + (i % 5) }); const S1 = build(parts); const D1 = S1[S1.length - 1].t + 0.34; const sc1 = scanOf(S1, D1);
const O = { skipRanges: true, dropDupes: true, rejectBad: true, random: true, seed: 42 };
let p1 = C.pickStills(sc1, 12, O); ok('12 picks', p1.length === 12, p1.length);
ok('one pick per stretch (spread)', new Set(p1.map((p) => p.bucket)).size === 12);
ok('picks in time order', p1.every((p, i) => !i || p1[i - 1].t < p.t));
ok('each pick in its own scene', new Set(p1.map((p) => p.scene)).size === 12);
ok('same seed, same set', JSON.stringify(C.pickStills(sc1, 12, O)) === JSON.stringify(p1));
ok('another seed, another set', JSON.stringify(C.pickStills(sc1, 12, { ...O, seed: 43 })) !== JSON.stringify(p1));
ok('not random: the sharpest of each stretch, stable', JSON.stringify(C.pickStills(sc1, 12, { ...O, random: false, seed: 1 })) === JSON.stringify(C.pickStills(sc1, 12, { ...O, random: false, seed: 999 })));
ok('more asked than scenes: fewer back', C.pickStills(sc1, 100, O).length <= sc1.scenes.length);
ok('one asked: one', C.pickStills(sc1, 1, O).length === 1);
// Duplicates: scenes with the very same picture
const dupH = H(); const dparts = []; for (let i = 0; i < 20; i++) dparts.push({ scene: 4, hash: i % 4 ? dupH : undefined }); const Sd = build(dparts); const scd = scanOf(Sd, Sd[Sd.length - 1].t + 0.34);
const pd = C.pickStills(scd, 10, O); const dd = pd.filter((p) => C.hashDist(C.hashAt(scd, p.t), dupH) < 10).length;
ok('near-duplicates dropped (the repeated picture at most once)', dd <= 1, { dd, n: pd.length });
const pd2 = C.pickStills(scd, 10, { ...O, dropDupes: false, random: false }); ok('duplicates kept when not asked to drop', pd2.filter((p) => C.hashDist(C.hashAt(scd, p.t), dupH) < 10).length > 1);
// Marked ranges skipped
const scr = scanOf(S1, D1, [{ kind: 'opening', start: 20, end: 60, source: 'chapters', confidence: 1 }]);
ok('marked range skipped', C.pickStills(scr, 12, O).every((p) => p.t < 20 || p.t > 60));
ok('marked range kept when not skipping', C.pickStills(scr, 12, { ...O, skipRanges: false }).some((p) => p.t >= 20 && p.t <= 60));
ok('detected ranges widened by 6 s', C.pickStills(scanOf(S1, D1, [{ kind: 'opening', start: 20, end: 60, source: 'detected', confidence: 0.7 }]), 12, O).every((p) => p.t < 14 || p.t > 66));
ok('caller ranges override the scan\'s', C.pickStills(scr, 12, { ...O, ranges: [] }).some((p) => p.t >= 20 && p.t <= 60));
// Transitions, dark, blurred
const pt = C.pickStills(scanOf(seq, seq[seq.length - 1].t + 0.34), 6, O);
ok('never inside a transition', pt.every((p) => !C.inTransition(cuts, p.t, 0.2)), pt);
ok('never a dark frame', pt.every((p) => seq[C.nearest({ samples: seq }, p.t)].luma >= 20));
const blur = build([{ scene: 5 }, { scene: 5, sharp: 30 }, { scene: 5 }, { scene: 5, luma: 23 }, { scene: 5 }]); const pb = C.pickStills(scanOf(blur, 25), 5, O);
ok('blurred and dark scenes rejected', pb.every((p) => !(p.t >= 5 && p.t < 10) && !(p.t >= 15 && p.t < 20)), pb);
ok('…but taken when rejecting is off', C.pickStills(scanOf(blur, 25), 5, { ...O, rejectBad: false }).length === 5);
// Re-roll and nudge
const rr = C.rerollOne(sc1, p1, 4, O, 777); ok('re-roll changes that one only', rr.every((p, i) => (i === 4 ? p.t !== p1[4].t && p.reason === 'reroll' : p.t === p1[i].t)), rr[4]);
ok('re-roll: a different scene from every other pick', rr.filter((p) => p.scene === rr[4].scene).length === 1);
ok('re-roll is seeded', JSON.stringify(C.rerollOne(sc1, p1, 4, O, 777)) === JSON.stringify(rr));
const nf = C.nudge(sc1, p1[2], 1, 'frame'); ok('nudge +1 frame = 1/fps', Math.abs(nf.t - p1[2].t - 1 / 24) < 0.0015 && nf.reason === 'nudged');
ok('nudge −1 s', Math.abs(C.nudge(sc1, p1[2], -1, 'second').t - (p1[2].t - 1)) < 1e-6);
ok('nudge clamps at 0', C.nudge(sc1, { ...p1[0], t: 0.2 }, -1, 'second').t === 0);
ok('nudge clamps at the end', C.nudge(sc1, { ...p1[0], t: D1 - 0.1 }, 5, 'second').t < D1);
ok('rng repeats', C.rng(5)() === C.rng(5)() && C.rng(5)() !== C.rng(6)());

// Subject, look-alikes and scenery (the owner's notes on the real sheet)
const sp = []; for (let i = 0; i < 36; i++) sp.push({ scene: 4 }); const Ss = build(sp); const scS = scanOf(Ss, Ss[Ss.length - 1].t + 0.34);
const sigA = [200, 200, 210, 200, 200, 210, 120, 90, 80, 120, 90, 80];
const PAL = [sigA, [30, 40, 120, 30, 40, 120, 60, 60, 60, 60, 60, 60], [40, 140, 50, 40, 140, 50, 90, 120, 60, 90, 120, 60], [170, 40, 40, 170, 40, 40, 200, 160, 140, 200, 160, 140], [110, 110, 110, 110, 110, 110, 20, 20, 20, 20, 20, 20]];
scS.scenes.forEach((sc, k) => { for (let i = sc.samples[0]; i <= sc.samples[1]; i++) { const person = k % 2 === 0; Ss[i].skin = person ? 0.15 : 0; Ss[i].sig = person ? PAL[(k / 2) % 5].slice() : Array.from({ length: 12 }, (_, j) => (k * 37 + j * 11) % 250); } });
const pS = C.pickStills(scS, 12, { ...O, random: false });
const withPerson = pS.filter((p) => (Ss[C.nearest(scS, p.t)].skin || 0) > 0.1).length;
ok('a person preferred: each of the five looks with a person gets a pick', withPerson >= 5 && new Set(pS.filter((p) => (Ss[C.nearest(scS, p.t)].skin || 0) > 0.1).map((p) => JSON.stringify(Ss[C.nearest(scS, p.t)].sig))).size === 5, pS.map((p) => [p.bucket, p.scene, Ss[C.nearest(scS, p.t)].skin]));
ok('a person in the first stretches over the scenery beside it', (Ss[C.nearest(scS, pS[0].t)].skin || 0) > 0.1 && (Ss[C.nearest(scS, pS[1].t)].skin || 0) > 0.1);
ok('…yet some scenery kept (a scenery stretch)', pS.length - withPerson >= 1, pS.length - withPerson);
const alikeN = pS.filter((p) => JSON.stringify(Ss[C.nearest(scS, p.t)].sig) === JSON.stringify(sigA)).length;
ok('the same shot\'s look (colour signature) taken at most twice, whatever the time gap', alikeN <= 2, alikeN);
// (The owner on real output: a frame with a character over pure scenery; scenery about one pick in six at most.)
const sq = []; for (let i = 0; i < 24; i++) sq.push({ scene: 4, sharp: i % 2 === 0 ? 900 : 500 }); const Sq = build(sq); const scQ = scanOf(Sq, Sq[Sq.length - 1].t + 0.34);
scQ.scenes.forEach((sc, k) => { for (let i = sc.samples[0]; i <= sc.samples[1]; i++) { Sq[i].skin = k % 2 ? 0.15 : 0; Sq[i].sig = Array.from({ length: 12 }, (_, j) => (k * 53 + j * 17) % 250); } });
for (const rand of [false, true]) {
  const pq = C.pickStills(scQ, 6, { ...O, random: rand, seed: 9 }); const has = (p) => (Sq[C.nearest(scQ, p.t)].skin || 0) > 0.1;
  ok(`subject first (${rand ? 'random' : 'sharpest'}): every stretch but the scenery one takes a frame with a character, though the scenery is sharper`, pq.filter((p) => !C.isSceneryBucket(p.bucket, 6)).every(has), pq.map((p) => [p.bucket, has(p)]));
  ok(`…scenery at most one in six (${rand ? 'random' : 'sharpest'})`, pq.filter((p) => !has(p)).length <= Math.ceil(pq.length / 6), pq.filter((p) => !has(p)).length);
}
const p12 = C.pickStills(scQ, 12, { ...O, random: true, seed: 4 }); ok('12 picks: scenery at most 2', p12.filter((p) => !((Sq[C.nearest(scQ, p.t)].skin || 0) > 0.1)).length <= 2, p12.length);
const p6 = C.pickStills(scQ, 6, { ...O, random: false }); const rq = C.rerollOne(scQ, p6, 1, { ...O, random: true }, 77); ok("a re-roll in a stretch of characters keeps a character", ((Sq[C.nearest(scQ, rq[1].t)].skin || 0) > 0.1 || C.isSceneryBucket(rq[1].bucket, 6)) && rq[1].t !== p6[1].t, [p6[1], rq[1]]);
const only = build([{ scene: 4 }, { scene: 4 }, { scene: 4 }]); const scO = scanOf(only, only[only.length - 1].t + 0.34);
ok('no character anywhere: scenery still picked (never nothing)', C.pickStills(scO, 3, { ...O, random: false }).length === 3);
// Swap («another from this scene»), a scene picked by hand, a pick at a moment
const sw0 = C.pickStills(sc1, 3, { ...O, random: false })[1]; const sw1 = C.swapInScene(sc1, sw0, 3);
ok('swap: another frame of the same scene, at least half a second away', sw1 && sw1.scene === sw0.scene && Math.abs(sw1.t - sw0.t) >= 0.5 && sw1.t >= sc1.scenes[sw0.scene].start && sw1.t < sc1.scenes[sw0.scene].end, [sw0, sw1]);
ok('swap: the same seed the same frame', JSON.stringify(C.swapInScene(sc1, sw0, 3)) === JSON.stringify(sw1));
ok('swap: a scene of one sample has no other', C.swapInScene({ ...sc1, scenes: [{ ...sc1.scenes[0], samples: [0, 0] }] }, { ...sw0, scene: 0, t: sc1.samples[0].t }, 1) === null);
const ps0 = C.pickScene(sc1, 2); ok('pick this scene: its sharpest frame, a hand-made pick', ps0 && ps0.scene === 2 && ps0.reason === 'manual' && ps0.bucket === -1 && ps0.t === sc1.samples[sc1.scenes[2].best].t, ps0);
const pa = C.pickAt(sc1, 7.25); ok('a pick at a moment: that time, its scene', pa.t === 7.25 && pa.scene === C.sceneAt(sc1, 7.25) && pa.reason === 'manual');
ok('a pick at a moment kept inside the video', C.pickAt(sc1, 1e9).t < sc1.duration && C.pickAt(sc1, -3).t === 0);
// The scene map's model
const mm = C.sceneMapModel(sc1, [{ start: 1, end: 3, text: 'a' }, { start: 2, end: 4, text: 'b', sign: true }, { start: 5, end: 6, text: 'c', karaoke: true }], [4, 2], 40); const mf = C.sceneMapModel(sc1, [{ start: 1, end: 3, text: 'a' }, { start: 2, end: 4, text: 'b', sign: true }, { start: 5, end: 6, text: 'c', karaoke: true }], [], Math.round(sc1.duration * 2));
ok('scene map: one strip piece per scene, colours as #rrggbb', mm.scenes.length === sc1.scenes.length && mm.scenes.every((x) => /^#[0-9a-f]{6}$/.test(x.color)));
ok('scene map: a tick per cut (a transition at its middle)', mm.cuts.length === sc1.cuts.length && mm.cuts.every((x, i) => Math.abs(x - (sc1.cuts[i].kind === 'cut' ? sc1.cuts[i].at : (sc1.cuts[i].from + sc1.cuts[i].to) / 2)) < 1e-9));
ok('scene map: motion and speech per bin, 0…1', mm.motion.length === 40 && mm.speech.length === 40 && mm.motion.every((x) => x >= 0 && x <= 1) && mm.speech.every((x) => x >= 0 && x <= 1) && Math.max(...mm.motion) > 0.5);
const wB = mf.duration / mf.speech.length; ok('scene map: speech only where a spoken line is (signs and sung lines left out)', mf.speech[Math.floor(2 / wB)] > 0.9 && mf.speech[Math.floor(5.5 / wB)] === 0 && mf.speech[Math.floor(3.7 / wB)] === 0, mf.speech.slice(0, 14));
ok('scene map: picks sorted', JSON.stringify(mm.picks) === '[2,4]');
ok('scene map: time under a point, scene at a time', Math.abs(C.timeAtX(mm, 50, 100) - mm.duration / 2) < 1e-9 && C.sceneAtTime(mm, sc1.scenes[3].start + 0.1).index === 3 && C.sceneAtTime(mm, 1e9).index === mm.scenes[mm.scenes.length - 1].index);
ok('scene map: the ranges named at their times', C.rangeAt({ ...mm, ranges: [{ kind: 'opening', start: 1, end: 2 }] }, 1.5) === 'opening' && C.rangeAt(mm, 1e9) === null);
// The zip read back (the web build's results)
const zz = C.zipStore([{ name: 'a 1.png', bytes: new Uint8Array([1, 2, 3]) }, { name: 'مجلد/ب 2.jpg', bytes: new Uint8Array([9]) }]); const un = C.unzipStore(zz);
ok('unzip: the names (UTF-8) and bytes back', un.length === 2 && un[1].name === 'مجلد/ب 2.jpg' && un[0].bytes.join() === '1,2,3' && un[1].bytes.join() === '9', un.map((x) => x.name));
// The section's library
{
  const L = C; let lib = L.emptyLib(); let r = L.addEpisodes(lib, [{ src: '/v/a.mkv', name: 'a.mkv', size: 5 }, { src: '/v/b.mkv', name: 'b.mkv' }, { src: '/v/a.mkv', name: 'a.mkv' }], 1000); lib = r.lib;
  ok('library: files added on top in order, a file twice once', lib.episodes.map((e) => e.name).join() === 'a.mkv,b.mkv' && r.added.length === 2, lib.episodes.map((e) => e.name));
  r = L.addEpisodes(lib, [{ src: '/v/c.mkv', name: 'c.mkv', task: { id: 't1', file: 0 } }, { src: '/v/b.mkv', name: 'b.mkv' }], 2000); lib = r.lib;
  ok('library: a known file not added again (reported), a download waits', r.added.length === 1 && r.known.length === 1 && lib.episodes[0].state === 'download' && lib.episodes.length === 3);
  const epA = lib.episodes.find((e) => e.name === 'a.mkv'); const rec = { ...C.DEFAULT_RECIPE, stills: true, grid: true, gifs: true };
  const b = L.batchFromRun({ dir: '/o/a', count: 5, files: ['/o/a/a 1 0m10s.png', '/o/a/a 2 0m20s.png', '/o/a/a grid.jpg', '/o/a/a 1 0m05s.gif', '/o/a/a 2 0m30s.gif'] }, rec, [{ t: 10, scene: 1, bucket: 0, reason: 'random' }, { t: 15, scene: 2, bucket: 1, reason: 'random', off: true }, { t: 20, scene: 3, bucket: 1, reason: 'random' }], [{ start: 5, end: 7, scene: 0, bucket: 0, reason: 'motion', loop: 3 }, { start: 30, end: 33, scene: 5, bucket: 1, reason: 'loop', loop: 1 }], 3000);
  ok('library: a run\'s files as stills (with their times; left-out ones skipped), the grid, GIFs', b.items.map((x) => `${x.kind}:${x.t ?? ''}`).join() === 'still:10,still:20,grid:,gif:5,gif:30', b.items.map((x) => `${x.kind}:${x.t}`));
  lib = L.addBatch(lib, epA.id, b); const eA = L.findEp(lib, epA.id);
  ok('library: counts and the thumbnail', JSON.stringify(L.counts(eA)) === JSON.stringify({ stills: 2, grids: 1, gifs: 2, clips: 0, all: 0 }) && L.thumbOf(eA) === '/o/a/a 1 0m10s.png' && eA.state === 'saved');
  lib = L.setPinned(lib, '/o/a/a 2 0m20s.png', true); ok('library: pinned one is the thumbnail', L.thumbOf(L.findEp(lib, epA.id)) === '/o/a/a 2 0m20s.png');
  lib = L.replaceItem(lib, '/o/a/a 1 0m10s.png', { kind: 'still', path: '/o/a/a 1 0m11s.png', name: 'a 1 0m11s.png', t: 11, at: 4000 }); ok('library: an item replaced in place', L.findEp(lib, epA.id).batches[0].items[0].t === 11);
  lib = L.addItem(lib, b.id, { kind: 'still', path: '/o/a/a 3 0m15s.png', name: 'a 3 0m15s.png', t: 15, at: 5000 }); ok('library: an added still sorted among the stills', L.findEp(lib, epA.id).batches[0].items.map((x) => x.t ?? '-').join() === '11,15,20,-,5,30');
  const all = L.galleryList(lib, { kind: 'all', sort: 'name' }); ok('gallery: everything, by name', all.length === 6 && all[0].name < all[1].name);
  ok('gallery: GIFs only, stills only, grids only', L.galleryList(lib, { kind: 'gif', sort: 'date' }).length === 2 && L.galleryList(lib, { kind: 'still', sort: 'date' }).length === 3 && L.galleryList(lib, { kind: 'grid', sort: 'date' }).length === 1);
  ok('gallery: search by file name, by episode', L.galleryList(lib, { kind: 'all', sort: 'date', q: 'GRID' }).length === 1 && L.galleryList(lib, { kind: 'all', sort: 'date', ep: lib.episodes[0].id }).length === 0);
  ok('gallery: newest first by date', L.galleryList(lib, { kind: 'all', sort: 'date' })[0].at === 5000);
  const kept = L.dropMissing(lib, new Set(['/o/a/a 1 0m11s.png', '/o/a/a grid.jpg'])); ok('gallery: files gone outside the app dropped quietly', L.galleryList(kept, { kind: 'all', sort: 'date' }).length === 2 && L.dropMissing(lib, new Set(L.savedFiles(L.findEp(lib, epA.id)))) === lib);
  const gone = L.removeItems(lib, L.savedFiles(L.findEp(lib, epA.id))); ok('library: every item removed: the batch goes, the episode is new again', L.findEp(gone, epA.id).batches.length === 0 && L.findEp(gone, epA.id).state === 'new');
  const ch = L.clearHistory(lib); ok('clear history: the list empty, the saved files handed back for the separate question', ch.lib.episodes.length === 0 && ch.files.length === 6);
  ok('library: removed one episode only', L.removeEpisode(lib, epA.id).episodes.length === 2);
  const back = L.parseLib(JSON.stringify(L.patchEp(lib, epA.id, { state: 'scanning', progress: 0.4 }))); ok('library read back: a run cut short is not «scanning» any more', L.findEp(back, epA.id).state === 'saved' && back.episodes.length === 3);
  ok('library read back: junk gives an empty one', L.parseLib('{x').episodes.length === 0 && L.parseLib(JSON.stringify({ v: 2, episodes: [] })).episodes.length === 0);
  const ab = L.batchFromRun({ dir: '/o', count: 900, files: ['/o/a'] }, { ...C.DEFAULT_RECIPE, mode: 'all' }, [], [], 1); ok('library: an All-frames run is one folder batch', ab.all && ab.count === 900 && ab.dir === '/o/a' && L.savedFiles({ batches: [ab] }).join() === '/o/a');
  ok('gallery shows pictures and GIFs, not staging names', L.isShowable('x.png') && L.isShowable('y.GIF') && !L.isShowable('.x.kt-part') && !L.isShowable('a.kt-part.png') && !L.isShowable('z.txt'));
  ok('section prefs: auto on, side off, history kept by default', JSON.stringify((({ auto, side, keep }) => ({ auto, side, keep }))(C.sectionPrefs(undefined))) === '{"auto":true,"side":false,"keep":true}' && C.sectionPrefs({ presets: [], section: { side: true } }).side === true);
  let st = C.savePreset(undefined, 'Mine', C.DEFAULT_RECIPE); st = C.renamePreset(st, st.presets[0].id, 'Renamed'); ok('preset renamed (a built-in cannot be)', st.presets[0].name === 'Renamed' && C.renamePreset(st, 'b:stills', 'X').presets.length === 1 && C.renamePreset(st, st.presets[0].id, '  ').presets[0].name === 'Renamed');
}
ok('colour signature distance', C.sigDist(sigA, sigA) === 0 && C.sigDist(sigA, sigA.map((x) => x + 40)) === 40 && C.sigDist(undefined, sigA) === 255);
const skinPx = new Uint8Array(16 * 9 * 3); for (let i = 0; i < 16 * 9; i++) { skinPx[i * 3] = 240; skinPx[i * 3 + 1] = 200; skinPx[i * 3 + 2] = 175; }
const skyPx = new Uint8Array(16 * 9 * 3); for (let i = 0; i < 16 * 9; i++) { skyPx[i * 3] = 90; skyPx[i * 3 + 1] = 150; skyPx[i * 3 + 2] = 230; }
ok('skin share: a face-toned frame high, sky none', C.skinShare(skinPx, 16, 9) > 0.9 && C.skinShare(skyPx, 16, 9) === 0);
ok('colourSig: 12 numbers', C.colourSig(skyPx, 16, 9).length === 12 && C.colourSig(skyPx, 16, 9)[2] === 230);

/* ---------- GIF moments ---------- */
const gparts = []; for (let i = 0; i < 30; i++) gparts.push({ scene: 3 + (i % 6) * 1.5, motion: i % 3 === 0 ? 1 : 6 }); const Sg = build(gparts); const Dg = Sg[Sg.length - 1].t + 0.34; const scg = scanOf(Sg, Dg);
const GO = { ...O, minLen: 2, maxLen: 6, byLine: false };
const g1 = C.pickGifMoments(scg, 4, GO); ok('4 GIF moments', g1.length === 4, g1);
ok('each inside one scene', g1.every((g) => { const s = scg.scenes[g.scene]; return g.start >= s.start - 1e-6 && g.end <= s.end + 1e-6; }), g1);
ok('lengths within 2–6 s', g1.every((g) => g.end - g.start >= 2 - 1e-6 && g.end - g.start <= 6 + 1e-6));
ok('distinct scenes, spread', new Set(g1.map((g) => g.scene)).size === 4 && new Set(g1.map((g) => g.bucket)).size === 4);
ok('only scenes that move', g1.every((g) => scg.scenes[g.scene].motion > 2));
ok('GIF moments seeded', JSON.stringify(C.pickGifMoments(scg, 4, GO)) === JSON.stringify(g1));
ok('GIF moments skip marked ranges', C.pickGifMoments({ ...scg, ranges: [{ kind: 'opening', start: 0, end: Dg / 2, source: 'chapters', confidence: 1 }] }, 3, GO).every((g) => g.start > Dg / 2));
const longScene = scg.scenes.find((s) => s.length > 6); const cue = { start: longScene.start + 1, end: longScene.start + 2.2, text: 'Hello there' };
const gl = C.pickGifMoments(scg, 1, { ...GO, byLine: true, cues: [cue, { start: 0.1, end: 0.3, text: 'too short to fit', karaoke: true }] });
ok('bound by one line: the line\'s moment, padded to the minimum', gl.length === 1 && gl[0].reason === 'line' && gl[0].start <= cue.start && gl[0].end >= cue.end && gl[0].end - gl[0].start >= 2 - 1e-6 && gl[0].cue === 'Hello there', gl);
ok('a line across a cut is not used', C.pickGifMoments(scg, 1, { ...GO, byLine: true, cues: [{ start: scg.scenes[3].end - 0.5, end: scg.scenes[3].end + 0.5, text: 'x' }] }).length === 0);

/* ---------- naming (table) ---------- */
const NM = (o, times, ext, ctx, ex) => C.batchNames({ preset: 'file', includeTime: false, custom: '', ...o }, times, ext, { name: 'Show - 04.mkv', ...ctx }, ex);
const T = [
  [NM({ preset: 'number' }, [1, 2, 3], 'png'), ['1.png', '2.png', '3.png']],
  [NM({ preset: 'number' }, Array.from({ length: 12 }, (_, i) => i), 'png').slice(0, 2), ['01.png', '02.png']],
  [NM({ preset: 'number' }, Array.from({ length: 120 }, (_, i) => i), 'png')[119], '120.png'],
  [NM({ preset: 'number' }, Array.from({ length: 120 }, (_, i) => i), 'png')[0], '001.png'],
  [NM({ preset: 'file' }, [5], 'jpg'), ['Show - 04 1.jpg']],
  [NM({ preset: 'file', includeTime: true }, [754], 'jpg'), ['Show - 04 1 12m34s.jpg']],
  [NM({ preset: 'file', includeTime: true }, [3754], 'jpg'), ['Show - 04 1 1h02m34s.jpg']],
  [NM({ preset: 'custom', custom: 'Best' }, [0, 1], 'webp'), ['Best 1.webp', 'Best 2.webp']],
  [NM({ preset: 'custom', custom: 'Best', includeTime: true }, [61], 'png'), ['Best 1 1m01s.png']],
  [NM({ preset: 'custom', custom: '' }, [0, 1], 'png'), ['1.png', '2.png']],
  [NM({ preset: 'number', includeTime: true }, [0], 'png'), ['1 0m00s.png']],
  [NM({ pattern: '{show} {ep} {n}' }, [0], 'png', { name: '[Grp] My Show - 07 [1080p].mkv', show: 'My Show', ep: '07' }), ['My Show 07 1.png']],
  [NM({ pattern: '{hh}-{mm}-{ss}' }, [3723], 'png'), ['01-02-03.png']],
  [NM({ pattern: '{name}_{n}' }, [0], 'png', { name: 'a.b.c.mkv' }), ['a.b.c_1.png']],
  [NM({ pattern: '{date} {n}' }, [0], 'png', { date: '2026-11-28' }), ['2026-11-28 1.png']],
  [NM({ pattern: '{N} {NAME}' }, [0], 'png'), ['1 Show - 04.png']],
  [NM({ pattern: '{unknown} {n}' }, [0], 'png'), ['{unknown} 1.png']],
  [NM({ pattern: 'shot' }, [0, 1, 2], 'png'), ['shot.png', 'shot (2).png', 'shot (3).png']],
  [NM({ preset: 'number' }, [0, 1], 'png', {}, ['1.png']), ['1 (2).png', '2.png']],
  [NM({ preset: 'number' }, [0], 'png', {}, ['1.PNG']), ['1 (2).png']],
  [NM({ preset: 'number' }, [0], 'png', {}, ['1.png', '1 (2).png']), ['1 (3).png']],
  [NM({ pattern: 'a/b\\c:d*e?f"g<h>i|j' }, [0], 'png'), ['a b c d e f g h i j.png']],
  [NM({ pattern: 'CON' }, [0], 'png'), ['_CON.png']],
  [NM({ pattern: 'nul' }, [0], 'png'), ['_nul.png']],
  [NM({ pattern: 'com1' }, [0], 'png'), ['_com1.png']],
  [NM({ pattern: 'LPT9' }, [0], 'png'), ['_LPT9.png']],
  [NM({ pattern: 'aux.tar' }, [0], 'png'), ['_aux.tar.png']],
  [NM({ pattern: 'console' }, [0], 'png'), ['console.png']],
  [NM({ pattern: 'name...' }, [0], 'png'), ['name.png']],
  [NM({ pattern: 'name   ' }, [0], 'png'), ['name.png']],
  [NM({ pattern: '...hidden' }, [0], 'png'), ['hidden.png']],
  [NM({ pattern: 'a\tb\nc' }, [0], 'png'), ['a b c.png']],
  [NM({ pattern: '\u200fلقطة\u200e {n}' }, [0], 'png'), ['لقطة 1.png']],
  [NM({ pattern: '\u2068حلقة\u2069 {n}' }, [0], 'png'), ['حلقة 1.png']],
  [NM({ pattern: '\u202bمرحبا\u202c' }, [0], 'png'), ['مرحبا.png']],
  [NM({ pattern: '\ufeffbom' }, [0], 'png'), ['bom.png']],
  [NM({ pattern: 'لقطة {n}' }, [0, 1], 'jpg'), ['لقطة 1.jpg', 'لقطة 2.jpg']],
  [NM({ pattern: '漫画 {n}' }, [0], 'png'), ['漫画 1.png']],
  [NM({ pattern: '' , preset: 'number' }, [0], 'png'), ['1.png']],
  [NM({ pattern: '   ', preset: 'number' }, [0], 'png'), ['1.png']],
  [NM({ pattern: '***' }, [0, 1], 'png'), ['1.png', '2.png']],
  [NM({ pattern: '{custom}' }, [0, 1], 'png'), ['1.png', '2.png']],
  [NM({ pattern: 'x'.repeat(400) }, [0], 'png')[0].length, 184],
  [Buffer.byteLength(NM({ pattern: 'ع'.repeat(300) }, [0], 'png')[0]) <= 184, true],
  [NM({ pattern: 'ع'.repeat(300) }, [0], 'png')[0].endsWith('ع.png'), true],
  [NM({ pattern: '😀'.repeat(100) }, [0], 'png')[0].includes('\ufffd'), false],
  [NM({ preset: 'number' }, [0, 1], 'png', {}, ['2.png']), ['1.png', '2 (2).png']],
  [NM({ preset: 'number' }, [0, 1, 2], 'png', {}, ['1.png', '2.png', '3.png']), ['1 (2).png', '2 (2).png', '3 (2).png']],
  [NM({ pattern: 'x.' }, [0], 'png'), ['x.png']],
  [NM({ pattern: 'x {n}' }, [0], '.png'), ['x 1.png']],
  [NM({ pattern: '{n}' }, Array.from({ length: 9 }, (_, i) => i), 'png')[8], '9.png'],
  [NM({ pattern: '{n}' }, Array.from({ length: 10 }, (_, i) => i), 'png')[8], '09.png'],
  [NM({ pattern: '{time}' }, [59.9], 'png'), ['0m59s.png']],
  [NM({ pattern: '{time}' }, [3600], 'png'), ['1h00m00s.png']],
  [C.timeToken(-5), '0m00s'],
  [C.timeToken(754.9), '12m34s'],
  [C.folderName('episode', '[Grp] Show - 04 [1080p].mkv', '', []), '[Grp] Show - 04 [1080p]'],
  [C.folderName('episode', 'Show.mkv', '', ['show']), 'Show (2)'],
  [C.folderName('custom', 'Show.mkv', 'My batch', []), 'My batch'],
  [C.folderName('custom', 'Show.mkv', '   ', []), 'Show'],
  [C.folderName('custom', 'Show.mkv', 'con', []), '_con'],
  [C.folderName('custom', 'x.mkv', 'a/b', []), 'a b'],
  [C.folderName('episode', '.mkv', '', []), 'Capture'],
  [C.parseEpisode('[ReGroup] Some Show - 04 [1080p].mkv'), { show: 'Some Show', ep: '04' }],
  [C.parseEpisode('Some_Show_E12_720p.mp4').ep, '12'],
  [C.parseEpisode('Movie.mkv'), { show: 'Movie', ep: '' }],
  [C.presetPattern('file', true), '{name} {n} {time}'],
  [C.presetPattern('number', false), '{n}'],
  [C.presetPattern('custom', false), '{custom} {n}'],
  [C.safePart('  a  b  '), 'a b'],
  [C.safePart('\u0007bell'), 'bell'],
];
T.forEach(([got, want], i) => ok(`naming #${i + 1}`, JSON.stringify(got) === JSON.stringify(want), { got, want }));
ok('naming table has at least 60 cases', T.length >= 60, T.length);

/* ---------- grid ---------- */
const G = C.GRID_PRESETS;
let sh = C.layoutGrid(12, 16 / 9, G.storyboard); ok('storyboard 12: one sheet, 3 columns, 4 rows', sh.length === 1 && sh[0].tiles.length === 12 && new Set(sh[0].tiles.map((t) => t.x)).size === 3 && new Set(sh[0].tiles.map((t) => t.y)).size === 4);
const t0 = sh[0].tiles[0]; ok('tile width from width, margin, gap', t0.w === Math.floor((1920 - 48 - 24) / 3) && t0.h === Math.round(t0.w / (16 / 9)), t0);
ok('sheet width as asked; height fits header+rows+palette+margins', sh[0].width === 1920 && sh[0].height === sh[0].palette.y + sh[0].palette.h + 24, sh[0]);
ok('header above the tiles', sh[0].header && sh[0].header.y + sh[0].header.h <= t0.y);
ok('tiles never overlap', sh[0].tiles.every((a, i) => sh[0].tiles.every((b, j) => i === j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)));
ok('tiles inside the sheet', sh[0].tiles.every((a) => a.x >= 0 && a.y >= 0 && a.x + a.w <= sh[0].width && a.y + a.h <= sh[0].height));
sh = C.layoutGrid(30, 16 / 9, G.storyboard); ok('long batch split: 30 at 3×8 → two sheets (24 + 6)', sh.length === 2 && sh[0].tiles.length === 24 && sh[1].tiles.length === 6 && sh[1].tiles[0].index === 24, sh.map((s) => s.tiles.length));
sh = C.layoutGrid(7, 16 / 9, { ...G.compact, rows: 2 }); ok('fixed rows: 5×2 per sheet', sh.length === 1 && sh[0].tiles.length === 7 && sh[0].palette === null && sh[0].header === null);
sh = C.layoutGrid(6, 16 / 9, G.strip); ok('strip: one column, phone width', sh[0].width === 1080 && new Set(sh[0].tiles.map((t) => t.x)).size === 1 && sh[0].tiles.length === 6);
sh = C.layoutGrid(4, 4 / 3, { ...G.compact, cols: 2, margin: 0, gap: 0, width: 800 }); ok('no gap, no margin: tiles touch edges', sh[0].tiles[0].x === 0 && sh[0].tiles[1].x === 400 && sh[0].height === 600, sh[0]);
const lr = C.labelRect({ x: 100, y: 100, w: 400, h: 225 }, 'br', 7, 60); ok('label in its corner, inside the tile', lr.x + lr.w <= 500 && lr.y + lr.h <= 325 && lr.x > 300 && lr.y > 250, lr);
const ll = C.labelRect({ x: 100, y: 100, w: 400, h: 225 }, 'tl', 7, 60); ok('label top-left', ll.x < 120 && ll.y < 120);
ok('header line', C.headerLine({ show: 'Show', ep: '04', width: 1920, height: 1080, duration: 1420.7, file: 'a.mkv' }) === 'Show · #04 · 1920×1080 · 23:41 · a.mkv', C.headerLine({ show: 'Show', ep: '04', width: 1920, height: 1080, duration: 1420.7, file: 'a.mkv' }));
ok('background colours: custom hex or theme names, never amber', C.gridColour('ink') === '#101317' && C.gridColour('#123456') === '#123456' && C.gridColour('nope') === '#101317' && !Object.values(C.GRID_BACKGROUNDS).some((c) => /^#(ff[a-f0-9]00|ffc|ffb|fa0|f90)/i.test(c)));

/* ---------- Arabic in a missing font ---------- */
const ASS = ['[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour', 'Style: Default,Bahij Jalal,60,&H00FFFFFF', 'Style: OP,Missing Arabic,60,&H00FFFFFF', 'Style: Sign,Missing Latin,40,&H00FFFFFF', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,مرحبا', 'Dialogue: 0,0:00:03.00,0:00:04.00,OP,,0,0,0,,{\\k20}أغنية', 'Dialogue: 0,0:00:05.00,0:00:06.00,Sign,,0,0,0,,EXIT', 'Dialogue: 0,0:00:07.00,0:00:08.00,Default,,0,0,0,,{\\fnGone Font}نص, بفاصلة', 'Dialogue: 0,0:00:09.00,0:00:10.00,Default,,0,0,0,,{\\fnGone Font}Latin only'].join('\n');
const fx = C.assArabicFallback(ASS, ['bahij jalal']);
ok('Arabic style in a missing font → Uthman', fx.ass.includes('Style: OP,KFGQPC Uthman Taha Naskh,60'));
ok('a style whose font is here is kept', fx.ass.includes('Style: Default,Bahij Jalal,60'));
ok('a Latin-only style in a missing font is left alone', fx.ass.includes('Style: Sign,Missing Latin,40'));
ok('\\fn on an Arabic line → Uthman; commas in the text kept', fx.ass.includes('{\\fnKFGQPC Uthman Taha Naskh}نص, بفاصلة'));
ok('\\fn on a Latin line left alone', fx.ass.includes('{\\fnGone Font}Latin only'));
ok('changed fonts told', fx.changed.includes('Missing Arabic') && fx.changed.includes('Gone Font'));
ok('nothing missing: unchanged', C.assArabicFallback(ASS, ['bahij jalal', 'missing arabic', 'missing latin', 'gone font']).ass === ASS);

/* ---------- zip ---------- */
ok('crc32 check value', C.crc32(Buffer.from('123456789')) === 0xcbf43926);
const z = C.zipStore([{ name: 'a.txt', bytes: Buffer.from('hello') }, { name: 'مجلد/ب.png', bytes: new Uint8Array([1, 2, 3]) }]);
const zb = Buffer.from(z); ok('zip: local headers, central directory, end record', zb.readUInt32LE(0) === 0x04034b50 && zb.readUInt32LE(zb.length - 22) === 0x06054b50 && zb.readUInt16LE(zb.length - 22 + 10) === 2);
ok('zip: UTF-8 names flagged', (zb.readUInt16LE(6) & 0x0800) !== 0 && zb.includes(Buffer.from('مجلد/ب.png')));

/* ---------- ffmpeg arguments ---------- */
const sa = C.scanArgs('/v/a b.mkv', 120, 120, 3, '/t/g.raw', '/t/c.raw');
ok('scan: seeks, decodes only reference frames, two raw outputs', sa.includes('-skip_frame') && sa[sa.indexOf('-ss') + 1] === '120.000' && sa[sa.indexOf('-t') + 1] === '120.000' && sa.filter((x) => x === 'rawvideo').length === 2 && /fps=3,split=2/.test(sa[sa.indexOf('-filter_complex') + 1]) && sa.includes('/v/a b.mkv'), sa);
let fa = C.frameArgs('/v/a.mkv', 754.5, { width: 0, format: 'png', quality: 92, out: '/o/1.kt-part.png' }, 1920);
ok('frame: exact seek, png, rgb24, no scaling at source width', fa[fa.indexOf('-ss') + 1] === '754.500' && !fa.includes('-copyts') && /format=rgb24\[o\]/.test(fa[fa.indexOf('-filter_complex') + 1]) && !/scale=/.test(fa[fa.indexOf('-filter_complex') + 1]) && fa.includes('png') && fa[fa.length - 1] === '/o/1.kt-part.png', fa);
fa = C.frameArgs('/v/a.mkv', 1, { width: 3840, format: 'jpg', quality: 90, out: '/o/x.jpg' }, 1920); ok('never scaled up', !/scale=/.test(fa[fa.indexOf('-filter_complex') + 1]));
fa = C.frameArgs('/v/a.mkv', 1, { width: 1280, format: 'jpg', quality: 90, out: '/o/x.jpg' }, 1920); ok('scaled down to the width; jpeg quality', /scale=1280:-2/.test(fa[fa.indexOf('-filter_complex') + 1]) && fa.includes('mjpeg') && Number(fa[fa.indexOf('-q:v') + 1]) <= 5, fa);
fa = C.frameArgs('C:\\v\\a.mkv', 1, { width: 0, format: 'webp', quality: 80, out: 'C:\\o\\x.webp', tile: 320, subs: { assPath: "C:\\t\\it's.ass", fontsDir: 'C:\\t\\fonts' } }, 1920, 'C:\\t\\tile.jpg');
const fg = fa[fa.indexOf('-filter_complex') + 1];
ok('subtitles drawn: libass first, -copyts, escaped Windows paths', fa.includes('-copyts') && fg.startsWith("[0:v:0]ass='C\\:/t/it\\'s.ass':fontsdir='C\\:/t/fonts':shaping=complex,split=2[s][t]") , fg);
ok('still and tile from one decode', /\[o\]/.test(fg) && /scale=320:-2.*\[q\]/.test(fg) && fa.includes('libwebp') && fa[fa.length - 1] === 'C:\\t\\tile.jpg', fa);
fa = C.frameArgs('/v/a.mkv', 1, { width: 0, format: 'jpg', quality: 80, tile: 240 }, 1920, '/t/t.jpg'); ok('tile only (preview)', fa.filter((x) => x === '-map').length === 1 && /scale=240/.test(fa[fa.indexOf('-filter_complex') + 1]));
{ const sub = { assPath: '/t/a.ass', fontsDir: '/t/f' }; const one = C.frameArgs('/v/a.mkv', 5, { width: 1280, format: 'png', quality: 92, out: '/o/1.png', tile: 320, subs: sub }, 1920, '/t/q.jpg');
  const two = C.framesArgs('/v/a.mkv', [{ t: 5, o: { width: 1280, format: 'png', quality: 92, out: '/o/1.png', tile: 320, subs: sub }, tileOut: '/t/q.jpg' }, { t: 9.25, o: { width: 1280, format: 'png', quality: 92, out: '/o/2.png', tile: 320, subs: sub }, tileOut: '/t/q2.jpg' }], 1920);
  const g1 = one[one.indexOf('-filter_complex') + 1], g2 = two[two.indexOf('-filter_complex') + 1];
  ok('frames: one input each, seeked as one frame is', two.filter((x) => x === '-i').length === 2 && two[two.indexOf('-ss') + 1] === '5.000' && two[two.lastIndexOf('-ss') + 1] === '9.250' && two.filter((x) => x === '-copyts').length === 1, two);
  ok('frames: each leg the one-frame graph, its labels its own', g2.split(';[1:v:0]')[0] === g1.replace(/\[(s|t|o|q)\]/g, '[$10]') && g2.includes('[1:v:0]') && /\[o1\]/.test(g2) && two.filter((x) => x === '-map').length === 4 && two.includes('/o/2.png') && two.includes('/t/q2.jpg'), [g1, g2]); }
const pr = C.readProbe({ streams: [{ index: 0, codec_type: 'video', codec_name: 'hevc', width: 1920, height: 1080, avg_frame_rate: '24000/1001' }, { index: 2, codec_type: 'subtitle', codec_name: 'ass' }, { index: 3, codec_type: 'attachment', tags: { filename: 'a/b.ttf', mimetype: 'application/x-truetype-font' } }, { index: 4, codec_type: 'attachment', tags: { filename: 'cover.jpg', mimetype: 'image/jpeg' } }], format: { duration: '1420.7' }, chapters: [{ start_time: '0', end_time: '90', tags: { title: 'OP' } }] });
ok('probe read: size, rate, chapters, subtitle, fonts only', pr.width === 1920 && Math.abs(pr.fps - 23.976) < 0.01 && pr.chapters[0].title === 'OP' && pr.subs.length === 1 && pr.fonts.length === 1 && pr.fonts[0].filename === 'a_b.ttf', pr);

/* ---------- all frames ---------- */
const ch = C.chunkPlan(0, 1420.7, 23.976);
ok('all frames: chunks never over 1,000 frames each', ch.every((c) => (c.b - c.a) * 23.976 <= 1000), ch.slice(0, 2));
ok('all frames: chunks cover the range without gaps, folders numbered 001…', Math.abs(ch[0].a) < 1e-9 && Math.abs(ch[ch.length - 1].b - 1420.7) < 1e-9 && ch.every((c, i) => !i || Math.abs(c.a - ch[i - 1].b) < 1e-9) && ch[0].folder === '001' && ch[ch.length - 1].folder === String(ch.length).padStart(3, '0'), ch.length);
ok('all frames: 60 fps keeps the 1,000 limit too', C.chunkPlan(10, 70, 60).every((c) => (c.b - c.a) * 60 <= 1000));
ok('all frames: a short segment is one chunk', C.chunkPlan(5, 20, 24).length === 1);
const aa = C.allFramesArgs('/v/a.mkv', { a: 600, b: 641 }, { distinct: true, format: 'jpg', quality: 90, width: 0, srcWidth: 1920 }, '/o/001/f%05d.jpg', 'C:\\t\\x.times');
const vfA = aa[aa.indexOf('-vf') + 1];
ok('all frames args: mpdecimate first, each kept frame\'s time to a file, variable rate, numbered pictures', vfA.startsWith("mpdecimate,metadata=mode=add:key=kt:value=1,metadata=mode=print:file='C\\:/t/x.times',") && aa.includes('vfr') && aa[aa.length - 1] === '/o/001/f%05d.jpg' && aa.includes('-copyts') && aa[aa.indexOf('-ss') + 1] === '600.000' && aa[aa.indexOf('-to') + 1] === '641.000', aa);
const ab2 = C.allFramesArgs('/v/a.mkv', { a: 0, b: 10 }, { distinct: false, format: 'webp', quality: 80, width: 1280, srcWidth: 1920 }, '/o/f%05d.webp', '/t/t');
ok('all frames args: every frame when not excluding; scaled down; webp', !ab2[ab2.indexOf('-vf') + 1].includes('mpdecimate') && /scale=1280:-2/.test(ab2[ab2.indexOf('-vf') + 1]) && ab2.includes('libwebp'));
ok('all frames args: never scaled up', !/scale=/.test(C.allFramesArgs('/v', { a: 0, b: 1 }, { distinct: true, format: 'png', quality: 90, width: 3840, srcWidth: 1920 }, '/o/x%05d.png', '/t/t').join(' ')));
const log = '[Parsed_showinfo_1 @ 0x1] n:   0 pts: 600 pts_time:600.016 duration\n[Parsed_showinfo_1 @ 0x1] config in\n[Parsed_showinfo_1 @ 0x1] n:   1 pts: 601 pts_time:600.058 dur\n[Parsed_showinfo_1 @ 0x1] n:   2 pts: 603 pts_time:600.141 x';
ok('showinfo read: the frames\' times in order', JSON.stringify(C.parseShowinfo(log)) === JSON.stringify([600.016, 600.058, 600.141]), C.parseShowinfo(log));
ok('metadata file read: the times in order', JSON.stringify(C.parseTimes('frame:0    pts:600     pts_time:600.016\nlavfi.mpdecimate=x\nframe:1    pts:601     pts_time:600.058\n')) === JSON.stringify([600.016, 600.058]));
ok('frame name: number padded to the run, time with milliseconds', C.allFrameName('Show - 04.mkv', 7, 15000, 754.5, 'jpg') === 'Show - 04 00007 12m34s500.jpg', C.allFrameName('Show - 04.mkv', 7, 15000, 754.5, 'jpg'));
ok('estimate: every frame', C.estimateCount(0, 100, 24, false) === 2400);
ok('estimate: distinct share from samples', C.estimateCount(0, 100, 24, true, [{ kept: 140, total: 360 }]) === Math.round(2400 * 140 / 360));
ok('estimate: size by format (png larger than jpeg larger than webp)', C.estimateBytes(100, 1920, 1080, 'png') > C.estimateBytes(100, 1920, 1080, 'jpg') && C.estimateBytes(100, 1920, 1080, 'jpg') > C.estimateBytes(100, 1920, 1080, 'webp'));
ok('confirm asked above 2,000 pictures or 2 GB', C.needsConfirm(2001, 1) && C.needsConfirm(10, 3 * 1024 ** 3) && !C.needsConfirm(2000, 1e9));
ok('phone: only distinct, or a segment of two minutes', C.phoneAllowed(true, 0, 1420) && !C.phoneAllowed(false, 0, 1420) && C.phoneAllowed(false, 60, 180) && !C.phoneAllowed(false, 60, 181));
ok('estimate samples: three stretches, or the short range itself', C.sampleSpans(0, 1420).length === 3 && C.sampleSpans(0, 30).length === 1);
ok('recipe: all-frames defaults (exclude repetitive on, whole episode)', C.DEFAULT_RECIPE.mode === 'pick' && C.DEFAULT_RECIPE.allDistinct === true && C.cleanRecipe({ mode: 'all' }).allDistinct === true && C.cleanRecipe({ mode: 'all', range: { a: 5, b: 2 } }).range === null);

/* ---------- recipes ---------- */
const cr = C.cleanRecipe({ count: 9999, format: 'gif', subs: 'x', stills: false, grid: false, gifs: false, grid_: { cols: 99 } });
ok('recipe cleaned: bounds, format, subs, something to make', cr.count === 200 && cr.format === 'png' && cr.subs === 'off' && cr.stills === true && cr.grid_.cols === 12 && cr.folder.make === true);
ok('default: a folder per batch, episode-named', C.DEFAULT_RECIPE.folder.make === true && C.DEFAULT_RECIPE.folder.mode === 'episode');
let st = C.savePreset(undefined, 'Mine', { ...C.DEFAULT_RECIPE, count: 7 }); ok('preset saved', C.allPresets(st).some((p) => p.name === 'Mine' && p.recipe.count === 7) && C.allPresets(st).length === C.BUILTIN_PRESETS.length + 1);
st = C.savePreset(st, 'Mine 2', { ...C.DEFAULT_RECIPE, count: 8 }, st.presets[0].id); ok('preset replaced by id', st.presets.length === 1 && st.presets[0].recipe.count === 8);
ok('preset removed', C.allPresets(C.removePreset(st, st.presets[0].id)).length === C.BUILTIN_PRESETS.length);

/* ---------- Tools 0.24.3: nothing listed twice; one bar that only goes forward ---------- */
{
  const L = C; let lib = L.addEpisodes(L.emptyLib(), [{ src: '/v/x.mkv', name: 'x.mkv' }], 1).lib; const id = lib.episodes[0].id;
  const items = [{ kind: 'still', path: '/o/x 1.png', name: 'x 1.png', t: 3, at: 1 }, { kind: 'gif', path: '/o/x 1.gif', name: 'x 1.gif', t: 46, end: 48, at: 1 }];
  const b1 = { id: 'b1', dir: '/o', at: 1, items };
  lib = L.addBatch(lib, id, b1); lib = L.addBatch(lib, id, b1); lib = L.addBatch(lib, id, { ...b1, id: 'b2' });
  const all = lib.episodes[0].batches.flatMap((b) => b.items.map((x) => x.path));
  ok('dupes: a batch recorded twice (its end heard again) lists each file once', all.length === 2 && new Set(all).size === 2, all);
  const old = { v: 1, episodes: [{ ...lib.episodes[0], batches: [b1, { ...b1, id: 'b3' }] }] }; const fixed = L.parseLib(JSON.stringify(old));
  ok('dupes: an older list with a file twice is read back with it once (files untouched)', fixed.episodes[0].batches.flatMap((b) => b.items).length === 2);
  ok('dupes: the gallery lists a path once', L.galleryList(old, { kind: 'all', sort: 'date' }).length === 2);
  const sm = L.savedMoments(lib.episodes[0]);
  const fr = L.skipSaved([{ t: 3.01, scene: 1, bucket: 0, reason: 'random' }, { t: 9, scene: 2, bucket: 0, reason: 'random' }], [{ start: 46.1, end: 48.2, scene: 3, bucket: 0, reason: 'motion' }, { start: 77, end: 79, scene: 4, bucket: 0, reason: 'motion' }], sm, 24);
  ok('dupes: a run again leaves out the still and the GIF the episode has', fr.picks.length === 1 && fr.picks[0].t === 9 && fr.gifs.length === 1 && fr.gifs[0].start === 77, fr);
  const r = { ...C.DEFAULT_RECIPE, mode: 'pick', stills: true, grid: true, gifs: true }; const seq = [];
  for (const [ph, n] of [['scan', 5], ['pick', 1], ['stills', 5], ['grid', 2], ['gifs', 5], ['finish', 2]]) for (let i = 0; i <= n; i++) seq.push(L.overallOf(r, ph, i / n));
  ok('progress: one bar for the whole run, never going back, ending at 1', seq.every((x, i) => !i || x >= seq[i - 1] - 1e-9) && Math.abs(seq[seq.length - 1] - 1) < 1e-9 && seq[0] === 0, seq.map((x) => x.toFixed(2)));
}

/* ---------- Tools 0.24.4: «Pick again» — fresh moments every time ---------- */
{
  // A 10-minute made-up episode: 120 scenes of 3–7 s, every ninth one dark.
  const P = []; for (let i = 0; i < 120; i++) P.push({ scene: 3 + (i % 5), luma: i % 9 === 4 ? 12 : 110 }); const SE = build(P); const DE = SE[SE.length - 1].t + 0.34; const scE = scanOf(SE, DE);
  const O4 = { skipRanges: true, dropDupes: true, rejectBad: true, random: false, seed: 1 };
  const n = 12; const gap = C.freshGap(scE, n); let picks = C.pickStills(scE, n, O4); const pinned = picks[0];
  const seen = picks.map((p) => p.t); const rounds = [picks.map((p) => p.t)]; let anyStale = false;
  for (let r = 0; r < 3; r++) {
    const redo = picks.map((_, i) => i).filter((i) => i !== 0); const f = C.freshStills(scE, picks, redo, { ...O4, seed: 100 + r }, seen, 100 + r);
    anyStale = anyStale || f.stale.length > 0; seen.push(...f.picks.map((p) => p.t)); picks = f.picks; rounds.push(picks.map((p) => p.t));
  }
  const unpinned = rounds.map((r) => r.slice(1)); const flat = unpinned.flat();
  if (process.env.SHOW) console.log(rounds.map((r) => r.map((x) => x.toFixed(1)).join(' ')).join('\n'));
  ok('pick again: three presses give three sets with no moment in common (nor with the first)', !anyStale && flat.every((t, i) => flat.every((u, j) => i === j || Math.abs(t - u) >= gap - 1e-6)), rounds.map((r) => r.map((x) => x.toFixed(1)).join(' ')));
  ok('pick again: the pinned one kept every time', rounds.every((r) => r[0] === pinned.t));
  ok('pick again: the count stays the same', rounds.every((r) => r.length === n));
  ok(`pick again: every new moment at least ${gap.toFixed(1)} s from every moment shown before`, rounds.slice(1).every((r, k) => r.slice(1).every((t) => rounds.slice(0, k + 1).flat().every((u) => u === pinned.t && t === u ? true : Math.abs(t - u) >= gap - 1e-6))));
  const bucketOf = (t) => Math.min(n - 1, Math.floor((t / DE) * n));
  ok('pick again: spread over the episode (each in or beside its own stretch, most stretches covered)', rounds.slice(1).every((r) => new Set(r.map(bucketOf)).size >= n - 2 && r.every((t, i) => Math.abs(bucketOf(t) - bucketOf(rounds[0][i])) <= 1)), rounds.slice(1).map((r) => r.map(bucketOf)));
  ok('pick again: never a dark frame, never inside a transition', flat.every((t) => SE[C.nearest(scE, t)].luma >= 20 && !C.inTransition(scE.cuts, t, 0.2)));
  // One slot only
  const before = picks.slice(); const one = C.freshStills(scE, before, [5], { ...O4, seed: 9 }, seen, 9);
  ok('pick again one slot: that one changes to a fresh moment, the rest stay', one.picks.every((p, i) => (i === 5 ? seen.every((u) => Math.abs(u - p.t) >= gap - 1e-6) : p.t === before[i].t)), one.picks[5]);
  // Exhaustion: a short clip of 6 scenes, 3 asked
  const SX = build([{ scene: 4 }, { scene: 4 }, { scene: 4 }, { scene: 4 }, { scene: 4 }, { scene: 4 }]); const scX = scanOf(SX, SX[SX.length - 1].t + 0.34);
  let px = C.pickStills(scX, 3, O4); const sx = px.map((p) => p.t); let stale = null; let presses = 0;
  while (presses < 8 && !stale) { presses++; const f = C.freshStills(scX, px, [0, 1, 2], { ...O4, seed: presses }, sx, presses); if (f.stale.length) stale = f; sx.push(...f.picks.map((p) => p.t)); px = f.picks; }
  ok('pick again: when nothing fresh is left it says so (stale) and still gives the count asked — the best again', !!stale && stale.picks.length === 3 && stale.picks.every((p) => p && p.t >= 0), { presses, stale });
  // GIF moments
  const GO = { ...O4, minLen: 1, maxLen: 2, byLine: false }; let gm = C.pickGifMoments(scE, 4, GO); const gpin = gm[1]; const gseen = gm.map((g) => ({ start: g.start, end: g.end })); const grounds = [gm];
  let gStale = false; for (let r = 0; r < 3; r++) { const f = C.freshGifs(scE, gm, [0, 2, 3], { ...GO, seed: 50 + r }, gseen, 50 + r); gStale = gStale || f.stale.length > 0; gseen.push(...f.gifs.map((g) => ({ start: g.start, end: g.end }))); gm = f.gifs; grounds.push(gm); }
  const gflat = grounds.flatMap((r) => r.filter((_, i) => i !== 1)); const gg = C.freshGap(scE, 4);
  const sgap = (a, b) => Math.max(0, Math.max(a.start, b.start) - Math.min(a.end, b.end));
  ok('pick again GIFs: three presses, three sets of moments, none overlapping or near another', !gStale && gflat.every((a, i) => gflat.every((b, j) => i === j || sgap(a, b) >= gg - 1e-6)), grounds.map((r) => r.map((g) => `${g.start}-${g.end}`).join(' ')));
  ok('pick again GIFs: the pinned one kept, the count the same, each inside one scene', grounds.every((r) => r.length === 4 && r[1].start === gpin.start && r.every((g) => C.sceneAt(scE, g.start) === C.sceneAt(scE, g.end - 0.01))));
  // A run again (Smart pick twice): the same count, no moment the episode has
  const savedS = C.pickStills(scE, n, O4); const savedT = savedS.map((p) => p.t); const first = C.pickStills(scE, n, O4);
  const redo = C.seenSlots(scE, first, savedT); const again = C.freshStills(scE, first, redo, O4, savedT, 3).picks; const kept = C.skipSaved(again, [], { stills: savedT, gifs: [] }, 24).picks;
  ok('run again: every slot on a saved moment moved to a fresh one — the count kept, no duplicate', redo.length === n && kept.length === n && kept.every((p) => savedT.every((u) => Math.abs(u - p.t) >= gap - 1e-6)), { redo: redo.length, kept: kept.length });
  // (A run again of a short clip with nothing fresh left: those slots dropped — never «the best again» beside a saved one.)
  { const sv = C.pickStills(scX, 3, O4).map((p) => p.t).concat(sx); const f = C.freshStills(scX, C.pickStills(scX, 3, O4), [0, 1, 2], O4, sv, 5); const kept2 = f.picks.filter((_, i) => !f.stale.includes(i));
    ok('run again, nothing fresh left: the stale slots dropped, none kept within freshGap of a saved moment', f.stale.length > 0 && kept2.every((p) => sv.every((u) => Math.abs(u - p.t) >= C.freshGap(scX, 3) - 1e-6)), { stale: f.stale, kept: kept2.map((p) => p.t) }); }
  ok('the seed: a test seed gives the same sequence; none set, a random one', (() => { globalThis.__ktTestSeed = 7; const a = C.nextSeed(), b = C.nextSeed(); delete globalThis.__ktTestSeed; const c = C.nextSeed(), d = C.nextSeed(); return a !== b && a > 0 && c !== d && c > 0; })());
  ok('first pick of a new episode: unchanged and the same each time', JSON.stringify(C.pickStills(scE, n, O4)) === JSON.stringify(first) && C.seenSlots(scE, first, []).length === 0);
  // The episode's memory of offered moments, kept across a restart
  let lib = C.addEpisodes(C.emptyLib(), [{ src: '/v/e.mkv', name: 'e.mkv' }], 1).lib; const eid = lib.episodes[0].id;
  lib = C.addBatch(lib, eid, { id: 'b1', dir: '/o', at: 1, items: [{ kind: 'still', path: '/o/e 1.png', name: 'e 1.png', t: 10, at: 1 }] });
  lib = C.noteOffered(lib, eid, { stills: [33.3, 61], gifs: [{ start: 5, end: 7 }] }); const back = C.parseLib(JSON.stringify(lib));
  const sm = C.seenMoments(back.episodes[0]);
  ok('memory: offered moments kept with the list (after a restart) and counted as seen with the saved ones', sm.stills.includes(10) && sm.stills.includes(33.3) && sm.stills.includes(61) && sm.gifs.length === 1, sm);
  lib = C.noteOffered(back, eid, { stills: [80], reset: { stills: true } }); ok('memory: starts over when everything was offered', JSON.stringify(lib.episodes[0].offered.stills) === '[80]' && lib.episodes[0].offered.gifs.length === 1, lib.episodes[0].offered);
  let big = lib; for (let i = 0; i < 9; i++) big = C.noteOffered(big, eid, { stills: Array.from({ length: 100 }, (_, k) => i * 100 + k) }); ok('memory: kept to its cap', big.episodes[0].offered.stills.length === C.OFFERED_MAX);
  ok('memory: a malformed one read back is dropped, not trusted', C.parseLib(JSON.stringify({ v: 1, episodes: [{ ...lib.episodes[0], offered: { stills: 'x' } }] })).episodes[0].offered === undefined);
}

/* ---------- Tools 0.24.4: no result listed twice — by path, by moment, by file ---------- */
{
  const L = C; let lib = L.addEpisodes(L.emptyLib(), [{ src: '/v/Show - 01.mkv', name: 'Show - 01.mkv', size: 1000 }], 1).lib; const id = lib.episodes[0].id;
  const st = (path, t, at = 1) => ({ kind: 'still', path, name: path.split('/').pop(), t, at });
  // (An older list: the same moment saved under two names by two runs — 0.24.3's «Pick again» could land on a moment of an older batch.)
  const old = { v: 1, episodes: [{ ...lib.episodes[0], batches: [{ id: 'b2', dir: '/o2', at: 2, items: [st('/o2/Show 1 0m10s.png', 10.000, 2), st('/o2/Show 2 0m20s.png', 20)] }, { id: 'b1', dir: '/o1', at: 1, items: [st('/o1/Show 1 0m10s.png', 10.001), { kind: 'gif', path: '/o1/a.gif', name: 'a.gif', t: 30, end: 32, scene: 4, at: 1 }] }, { id: 'b0', dir: '/o0', at: 0, items: [{ kind: 'gif', path: '/o0/a.gif', name: 'a.gif', t: 30.02, end: 32.01, scene: 4, at: 0 }] }] }] };
  const back = L.parseLib(JSON.stringify(old)); const xs = back.episodes[0].batches.flatMap((b) => b.items);
  ok('dupes by moment: an older list with the same still and the same GIF under two names lists each once (the newest kept)', xs.filter((x) => x.kind === 'still' && Math.abs(x.t - 10) < 0.01).length === 1 && xs.filter((x) => x.kind === 'gif').length === 1 && xs.some((x) => x.path === '/o2/Show 1 0m10s.png'), xs.map((x) => x.path));
  const clips = { v: 1, episodes: [{ ...lib.episodes[0], batches: [{ id: 'c2', dir: '/c', at: 2, items: [{ kind: 'clip', path: '/c/a.mp4', name: 'a.mp4', t: 5, end: 9, at: 2 }, { kind: 'gif', path: '/c/a.gif', name: 'a.gif', t: 5, end: 9, at: 2 }] }, { id: 'c1', dir: '/c', at: 1, items: [{ kind: 'clip', path: '/c/a 916.mp4', name: 'a 916.mp4', t: 5, end: 9, at: 1 }, { kind: 'gif', path: '/c/b.gif', name: 'b.gif', t: 5, end: 9, at: 1 }] }] }] };
  ok('the editor\'s clips and GIFs of one span (other shapes or formats) are all kept', L.parseLib(JSON.stringify(clips)).episodes[0].batches.flatMap((b) => b.items).length === 4);
  ok('dupes by moment: the gallery lists one per moment', L.galleryList(old, { kind: 'all', sort: 'date' }).length === 3, L.galleryList(old, { kind: 'all', sort: 'date' }).map((x) => x.path));
  let l2 = L.addBatch(lib, id, { id: 'x1', dir: '/o1', at: 1, items: [st('/o1/a.png', 12)] }); l2 = L.addBatch(l2, id, { id: 'x2', dir: '/o2', at: 2, items: [st('/o2/b.png', 12.01), st('/o2/c.png', 40)] });
  ok('dupes by moment: a new batch with a moment the episode lists already adds only the new one', l2.episodes[0].batches.flatMap((b) => b.items).map((x) => x.path).sort().join() === '/o1/a.png,/o2/c.png', l2.episodes[0].batches.flatMap((b) => b.items).map((x) => x.path));
  // (The same file added twice: a path and its file: address, two Unicode forms of one name, Windows case, a content: address.)
  const r1 = L.addEpisodes(lib, [{ src: 'file:///v/Show%20-%2001.mkv', name: 'Show - 01.mkv' }], 2); ok('one file, one episode: its file: address is the same file', r1.added.length === 0 && r1.known.length === 1);
  const nfd = '/v/Café - 01.mkv'.normalize('NFD'), nfc = '/v/Café - 01.mkv'.normalize('NFC'); const r2 = L.addEpisodes(L.addEpisodes(L.emptyLib(), [{ src: nfc, name: 'Café - 01.mkv' }], 1).lib, [{ src: nfd, name: 'Café - 01.mkv'.normalize('NFD') }], 2);
  ok('one file, one episode: two Unicode forms of one name', r2.added.length === 0, r2);
  const r3 = L.addEpisodes(L.addEpisodes(L.emptyLib(), [{ src: 'C:\\Videos\\Show - 01.mkv', name: 'Show - 01.mkv' }], 1).lib, [{ src: 'c:/videos/show - 01.mkv', name: 'show - 01.mkv' }], 2);
  ok('one file, one episode: a Windows path in another case or with other slashes', r3.added.length === 0, r3);
  const r4 = L.addEpisodes(lib, [{ src: 'content://media/external/video/media/77', name: 'Show - 01.mkv', size: 1000 }], 2);
  ok('one file, one episode: the same name and size through a content: address', r4.added.length === 0, r4);
  const twoEps = { v: 1, episodes: [{ ...lib.episodes[0], id: 'e1', batches: [{ id: 'b1', dir: '/o', at: 1, items: [st('/o/x.png', 5)] }] }, { ...lib.episodes[0], id: 'e2', src: 'file:///v/Show%20-%2001.mkv', batches: [{ id: 'b2', dir: '/o', at: 2, items: [st('/o/y.png', 5), st('/o/z.png', 9)] }] }] };
  const merged = L.parseLib(JSON.stringify(twoEps));
  ok('an older list with one file as two episodes: read back as one, its results once each', merged.episodes.length === 1 && merged.episodes[0].batches.flatMap((b) => b.items).length === 2, merged.episodes.map((e) => e.batches.flatMap((b) => b.items.map((x) => x.path))));
  // (The first automatic pick: never two frames a moment apart — short scenes either side of cuts.)
  const P = []; for (let i = 0; i < 60; i++) P.push({ scene: i % 3 === 0 ? 1 : 0.7 }); const SS = build(P); const scS2 = scanOf(SS, SS[SS.length - 1].t + 0.34);
  const g2 = C.freshGap(scS2, 10); const bad = [];
  for (let sd = 1; sd <= 30; sd++) for (const random of [false, true]) { const pp = C.pickStills(scS2, 10, { skipRanges: true, dropDupes: false, rejectBad: false, random, seed: sd }); if (!pp.every((p, i) => pp.every((q, j) => i === j || Math.abs(p.t - q.t) >= g2 - 1e-6))) bad.push([sd, random, pp.map((p) => p.t)]); }
  ok(`first pick: every two picks at least ${g2} s apart (30 seeds, random or not)`, !bad.length, bad.slice(0, 2));
  const gp = C.freshGap(sc1, 16); const gbad = [];
  for (let sd = 1; sd <= 30; sd++) for (const random of [false, true]) { const gg2 = C.pickGifMoments(sc1, 16, { skipRanges: true, dropDupes: false, rejectBad: false, random, seed: sd, minLen: 1, maxLen: 2, byLine: false }); if (!gg2.every((a, i) => gg2.every((b, j) => i === j || Math.max(0, Math.max(a.start, b.start) - Math.min(a.end, b.end)) >= gp - 1e-6))) gbad.push([sd, random, gg2.map((g) => [g.start, g.end])]); }
  ok('first pick of GIFs: no two moments overlapping or within freshGap (30 seeds)', !gbad.length, gbad.slice(0, 1));
}

/* ---------- Tools 0.25.1: auto-save a choice (keep.ts) ---------- */
{
  const R = { ...C.DEFAULT_RECIPE }; const now = 1700000000000;
  ok('auto-save: off by default for everyone', C.SECTION_DEFAULTS.autoSave === false && C.sectionPrefs(undefined).autoSave === false && C.autoSaveOn(C.sectionPrefs({ presets: [], section: { auto: true } })) === false);
  ok('auto-save: an existing user with no such setting is off too', C.autoSaveOn(C.sectionPrefs({ presets: [], section: { auto: false, side: true, keep: true, preset: 'b:stills' } })) === false);
  ok('auto-save: on only when turned on', C.autoSaveOn(C.sectionPrefs({ presets: [], section: { autoSave: true } })) === true);
  const lib0 = C.addEpisodes(C.emptyLib(), [{ src: '/v/Made Up Show - 01.mkv', name: 'Made Up Show - 01.mkv', size: 10 }], now).lib; const ep = lib0.episodes[0].id;
  ok('notice: said to someone who used Capture before', C.needsSaveNotice({}, lib0) === true);
  ok('notice: not to a new user (nothing listed)', C.needsSaveNotice({}, C.emptyLib()) === false);
  ok('notice: never again once closed', C.needsSaveNotice({ saveNotice: true }, lib0) === false);
  ok('notice: not when auto-save was turned on', C.needsSaveNotice({ autoSave: true }, lib0) === false);
  const picks = [{ t: 10, scene: 1, bucket: 0, reason: 'random' }, { t: 20, scene: 2, bucket: 1, reason: 'random' }, { t: 30, scene: 3, bucket: 2, reason: 'random' }];
  const W = '/data/app/files/capture-work/Made Up Show - 01';
  const bw = C.batchFromRun({ dir: W, files: [`${W}/a 1.png`, `${W}/a 2.png`, `${W}/a 3.png`], count: 3 }, R, picks, [], now, true);
  ok('a run in the working storage: batch and items marked as only in the app', bw.work === true && bw.items.every((x) => x.work === true && C.isUnsaved(x)));
  const bd = C.batchFromRun({ dir: '/p/Pictures/X', files: ['/p/Pictures/X/b 1.png'], count: 1 }, R, [{ t: 50, scene: 5, bucket: 3, reason: 'random' }], [], now - 5000);
  ok('a run with auto-save on: as before (no mark, on the device)', !bd.work && !bd.items[0].work && C.markOf(bd.items[0]) === 'device');
  let lib = C.addBatch(C.addBatch(lib0, ep, bd), ep, bw);
  ok('unsaved: the three of the working run', C.unsavedItems(lib, ep).length === 3 && C.unsavedItems(lib).length === 3);
  // Pinned is not saved
  lib = C.setPinned(lib, `${W}/a 1.png`, true);
  const a1 = () => lib.episodes[0].batches.flatMap((b) => b.items).find((x) => x.path === `${W}/a 1.png`);
  ok('pinned ≠ saved: a pinned result stays unsaved', a1().pinned === true && C.isUnsaved(a1()) && C.markOf(a1()) === 'unsaved');
  // Save all to the gallery
  const all = C.unsavedItems(lib, ep).map((x) => x.path); const s1 = C.toSave(lib, all, 'gallery');
  ok('save all: every unsaved one goes', s1.go.length === 3 && !s1.skipped.length);
  lib = C.markSaved(lib, s1.go, 'gallery');
  ok('save all: then none is unsaved, each marked saved', C.unsavedItems(lib, ep).length === 0 && lib.episodes[0].batches[0].items.every((x) => C.markOf(x) === 'saved'));
  ok('saving twice to the same place copies nothing', C.toSave(lib, all, 'gallery').go.length === 0 && C.toSave(lib, all, 'gallery').skipped.length === 3);
  ok('marking twice keeps one key', C.markSaved(lib, all, 'gallery').episodes[0].batches[0].items[0].saved.length === 1);
  ok('saving elsewhere is allowed (a folder)', C.toSave(lib, [all[0]], C.destKey({ uri: 'content://made.up/tree/primary%3ASaved' })).go.length === 1);
  ok('the same path asked twice is saved once', C.toSave(lib, [all[0], all[0]], 'zip').go.length === 1);
  ok('pinning stays apart from saving', a1().pinned === true && a1().saved.includes('gallery'));
  ok('destKey: a path, its case and slashes the same', C.destKey({ dir: 'C:\\Users\\Me\\Pics\\' }) === C.destKey({ dir: 'c:/users/me/pics' }) && C.destKey('gallery') === 'gallery');
  // Save selected
  const w2 = '/data/app/files/capture-work/Made Up Show - 01 (2)';
  const bw2 = C.batchFromRun({ dir: w2, files: [`${w2}/c 1.png`, `${w2}/c 2.png`], count: 2 }, R, [{ t: 70, scene: 7, bucket: 4, reason: 'random' }, { t: 80, scene: 8, bucket: 5, reason: 'random' }], [], now + 9000, true);
  lib = C.addBatch(lib, ep, bw2);
  const sel = C.toSave(lib, [`${w2}/c 2.png`, all[1]], 'gallery');
  ok('save selected: the unsaved one goes, the saved one is skipped', sel.go.length === 1 && sel.go[0] === `${w2}/c 2.png` && sel.skipped[0] === all[1]);
  lib = C.markSaved(lib, sel.go, 'gallery');
  ok('save selected: the other stays unsaved', C.unsavedItems(lib, ep).map((x) => x.path).join() === `${w2}/c 1.png`);
  // Clear unsaved + Undo
  const cl = C.clearUnsaved(lib);
  ok('clear unsaved: only the unsaved one goes (its file listed to delete)', cl.files.length === 1 && cl.files[0] === `${w2}/c 1.png` && C.unsavedItems(cl.lib).length === 0 && cl.lib.episodes[0].batches.flatMap((b) => b.items).length === 5);
  const back = C.restoreCleared(cl.lib, cl.removed);
  ok('undo: put back in its batch', C.unsavedItems(back).length === 1 && back.episodes[0].batches.find((b) => b.id === bw2.id).items.length === 2);
  const l0 = C.addEpisodes(C.emptyLib(), [{ src: '/v/Other.mkv', name: 'Other.mkv' }], now).lib; const lb = C.addBatch(l0, l0.episodes[0].id, bw2);
  const c2 = C.clearUnsaved(lb);
  ok('clear unsaved: a batch left empty goes, the episode is new again', c2.lib.episodes[0].batches.length === 0 && c2.lib.episodes[0].state === 'new');
  const b2 = C.restoreCleared(c2.lib, c2.removed);
  ok('undo: the batch comes back, the episode shows its results', b2.episodes[0].batches.length === 1 && b2.episodes[0].state === 'saved' && b2.episodes[0].batches[0].items.length === 2);
  ok('clear unsaved with nothing unsaved changes nothing', C.clearUnsaved(lib0).lib === lib0 && !C.clearUnsaved(lib0).files.length);
  // Left-overs in the working storage
  const root = '/data/app/files/capture-work';
  const orph = C.orphanEntries(lib, [`${root}/Made Up Show - 01`, `${root}/Made Up Show - 01 (2)`, `${root}/Gone Show - 03`, `${root}/.nomedia`, `${root}/loose.png`]);
  ok('left-overs: folders no listed result is in (never .nomedia, never a listed one)', orph.join('|') === `${root}/Gone Show - 03|${root}/loose.png`, orph);
  ok('inWork: inside the working storage only', C.inWork(`${root}/x/y.png`, root) && !C.inWork('/p/Pictures/x.png', root) && !C.inWork(`${root}-other/x.png`, root) && !C.inWork('/a', ''));
  // The list read back keeps the marks
  const rt = C.parseLib(JSON.stringify(lib));
  ok('the marks are kept across a restart', C.unsavedItems(rt, ep).length === 1 && rt.episodes[0].batches.flatMap((b) => b.items).filter((x) => x.saved && x.saved.includes('gallery')).length === 4);
}

/* ---------- Tools 0.25.1: progress in words; videos from links and the cache ---------- */
{
  const fmt = (n) => { if (n < 1024) return `${n} B`; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < 3); return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`; };
  const EN = { bytes: fmt, digits: String, line: (p, d, t) => `${p} · ${d} of ${t}`, batch: (i, n) => `${i} of ${n}` };
  const AR = { bytes: (n) => fmt(n).replace('MB', 'ميغابايت').replace('GB', 'قيقابايت').replace('KB', 'كيلوبايت'), digits: String, line: (p, d, t) => `${p} · ${d} من ${t}`, batch: (i, n) => `${i} من ${n}` };
  const MB = 1024 * 1024;
  ok('progress: known total — «42 % · 12 MB of 29 MB»', C.progressText({ done: 12.4 * MB, total: 29.6 * MB }, EN).text === '41 % · 12 MB of 30 MB' && Math.abs(C.progressText({ done: 12.4 * MB, total: 29.6 * MB }, EN).share - 0.41) < 1e-9, C.progressText({ done: 12.4 * MB, total: 29.6 * MB }, EN));
  ok('progress: total unknown — only what came, no share (indeterminate)', C.progressText({ done: 12.4 * MB }, EN).text === '12 MB' && C.progressText({ done: 12.4 * MB, total: 0 }, EN).share === null);
  ok('progress: nothing yet', C.progressText({ done: 0, total: 5 * MB }, EN).text === '0 % · 0 B of 5.0 MB' && C.progressText({ done: 0 }, EN).text === '0 B');
  ok('progress: never 100 % before the end (floored), 100 at the end, never past it', C.pctOf(999, 1000) === 99 && C.pctOf(1000, 1000) === 100 && C.pctOf(2000, 1000) === 100 && C.pctOf(-5, 1000) === 0 && C.pctOf(5, 0) === null && C.pctOf(5, NaN) === null);
  ok('progress: past a GB', C.progressText({ done: 1.5 * 1024 * MB, total: 3 * 1024 * MB }, EN).text === '50 % · 1.5 GB of 3.0 GB');
  ok('progress: Arabic — «من», the % sign apart, digits 0-9', C.progressText({ done: 12.4 * MB, total: 29.6 * MB }, AR).text === '41 % · 12 ميغابايت من 30 ميغابايت' && !/[٠-٩٪]/.test(C.progressText({ done: 3 * MB, total: 8 * MB }, AR).text));
  ok('progress: a batch — «3 of 8» and the batch share', (() => { const r = C.progressText({ done: 1.2 * MB, item: { i: 3, n: 8, share: 2 / 8 } }, EN); return r.text === '3 of 8 · 25 % · 1.2 MB' && r.share === 0.25; })(), C.progressText({ done: 1.2 * MB, item: { i: 3, n: 8, share: 2 / 8 } }, EN));
  ok('progress: a batch in Arabic', C.progressText({ done: 1.2 * MB, item: { i: 3, n: 8, share: 2 / 8 } }, AR).text === '3 من 8 · 25 % · 1.2 ميغابايت');
  ok('progress: one item is no batch', C.progressText({ done: MB, total: 2 * MB, item: { i: 1, n: 1, share: 0 } }, EN).text === '50 % · 1.0 MB of 2.0 MB');
  // throttle: at most every 250 ms, the last call kept
  let clock = 0; const timers = []; const got = []; const th = C.throttled((x) => got.push(x), 250, () => clock, (f, ms) => timers.push({ at: clock + ms, f }));
  th(1); th(2); th(3); clock = 100; th(4); clock = 250; for (const x of timers.splice(0)) if (x.at <= clock) x.f(); clock = 300; th(5); clock = 500; for (const x of timers.splice(0)) if (x.at <= clock) x.f(); th.flush();
  ok('throttle: at most four a second, the last value never lost', got.join() === '1,4,5', got);
  // videos from links
  ok('videos from links: the cache by default', C.linkVideoChoice(undefined) === 'cache' && C.linkVideoChoice({}) === 'cache' && C.linkVideoChoice({ linkVideo: 'nonsense' }) === 'cache' && C.linkVideoChoice({ linkVideo: 'ask' }) === 'ask' && C.linkVideoChoice({ linkVideo: 'phone' }) === 'phone');
  const now = 1700000000000; const W = '/data/app/files/capture-work';
  let L = C.addEpisodes(C.emptyLib(), [{ src: `${W}/videos/Made Up Clip.mp4`, name: 'Made Up Clip.mp4', cached: true }, { src: '/p/Download/Kurokawa/Other.mp4', name: 'Other.mp4' }], now).lib;
  const cachedEp = L.episodes.find((e) => e.cached); const devEp = L.episodes.find((e) => !e.cached);
  ok('a cached video is marked so; a device one is not', !!cachedEp && C.hasCachedVideo(cachedEp) && !C.hasCachedVideo(devEp));
  ok('a cached video still downloading is not offered for deleting', !C.hasCachedVideo({ ...cachedEp, task: { id: 't', file: 0 } }));
  L = C.markVideoSaved(L, cachedEp.id, 'gallery', 'Pictures/Kurokawa'); L = C.markVideoSaved(L, cachedEp.id, 'gallery', 'Pictures/Kurokawa');
  ok('the video saved: the place kept once, its name said', C.videoSavedAt(L.episodes.find((e) => e.id === cachedEp.id), 'gallery') && L.episodes.find((e) => e.id === cachedEp.id).videoSaved.length === 1 && L.episodes.find((e) => e.id === cachedEp.id).videoWhere === 'Pictures/Kurokawa');
  const R = { ...C.DEFAULT_RECIPE }; const wd = `${W}/Made Up Clip`;
  const bw = C.batchFromRun({ dir: wd, files: [`${wd}/a 1.png`, `${wd}/a 2.png`], count: 2 }, R, [{ t: 1, scene: 1, bucket: 0, reason: 'random' }, { t: 9, scene: 2, bucket: 1, reason: 'random' }], [], now, true);
  L = C.addBatch(L, cachedEp.id, bw); L = C.setPinned(L, `${wd}/a 2.png`, true);
  const ep1 = () => L.episodes.find((e) => e.id === cachedEp.id);
  ok('after a save: offer to delete the video; the switch off — never by itself', C.afterSave(ep1(), {}).offer && !C.afterSave(ep1(), {}).auto);
  ok('the switch on but captures still unsaved — not by itself', !C.afterSave(ep1(), { dropVideoAfterSave: true }).auto);
  const Ls = C.markSaved(L, [`${wd}/a 1.png`, `${wd}/a 2.png`], 'gallery');
  ok('the switch on and all saved — the video goes by itself', C.afterSave(Ls.episodes.find((e) => e.id === cachedEp.id), { dropVideoAfterSave: true }).auto);
  ok('a device video: nothing offered', !C.afterSave(devEp, { dropVideoAfterSave: true }).offer);
  const plan = C.cachePlan(L, { videos: { [cachedEp.src]: 400 * MB }, unsaved: 3 * MB, scans: MB });
  ok('clear cache: the cached video, the unsaved captures (pinned said), the scans — the device video never', plan.videos.length === 1 && plan.videos[0].path === cachedEp.src && plan.unsaved === 2 && plan.pinned === 1 && plan.bytes === 404 * MB && !plan.videos.some((v) => v.path === devEp.src));
  const after = C.applyCachePlan(L, plan);
  ok('clear cache: the video marked gone, the unsaved captures off the list, the other episode untouched', after.episodes.find((e) => e.id === cachedEp.id).videoGone === true && !C.hasCachedVideo(after.episodes.find((e) => e.id === cachedEp.id)) && C.unsavedItems(after).length === 0 && JSON.stringify(after.episodes.find((e) => e.id === devEp.id)) === JSON.stringify(L.episodes.find((e) => e.id === devEp.id)));
  const planS = C.cachePlan(Ls, { videos: { [cachedEp.src]: 400 * MB }, unsaved: 0, scans: 0 }); const afterS = C.applyCachePlan(Ls, planS);
  ok('clear cache: saved captures stay listed', planS.unsaved === 0 && afterS.episodes.find((e) => e.id === cachedEp.id).batches[0].items.length === 2);
  ok('nothing cached: nothing to clear', C.cachePlan(C.emptyLib(), { videos: {}, unsaved: 0, scans: 0 }).bytes === 0);
}

/* ---------- the probe kept per file (path, size, time) ---------- */
(async () => {
  let asked = 0; let st = { exists: true, size: 10, mtime: 1000 }; let fail = false;
  const pm = C.probeMemo(async () => { asked++; if (fail) throw new Error('x'); return { duration: 60, width: 1920 }; }, async () => st);
  await pm('/v/a.mkv'); await pm('/v/a.mkv'); ok('probe: asked once for the same file', asked === 1, asked);
  st = { exists: true, size: 10, mtime: 2000 }; await pm('/v/a.mkv'); ok('probe: a changed file is asked again', asked === 2, asked);
  await pm('/v/b.mkv'); ok('probe: another file is its own', asked === 3, asked);
  fail = true; st = { exists: true, size: 11, mtime: 1 }; await pm('/v/c.mkv').catch(() => null); fail = false; await pm('/v/c.mkv'); ok('probe: a failed answer is not kept', asked === 5, asked);
  const nost = C.probeMemo(async () => { asked++; return { duration: 1, width: 1 }; }, async () => null); const n0 = asked; await nost('/v/d'); await nost('/v/d'); ok('probe: no size or time known: asked each time', asked === n0 + 2);
  console.log(fails ? `capturelogic: ${fails} FAILED, ${passes} passed` : `capturelogic: all ${passes} passed`);
  process.exit(fails ? 1 : 0);
})();
