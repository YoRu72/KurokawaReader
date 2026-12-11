// Subtitles synced to the speech (src/player/subsync.ts), alone: a made-up 24-minute episode — speech-like sound
// (bursts of voice-band noise, syllables at 4–6 Hz, over a quiet bed) read in three 90 s stretches as the player reads
// them — and its subtitle moved by known amounts (−3.2, −0.4, +0.84, +2.5, +37 s), one timed for 23.976 fps played at
// 25, one with signs, karaoke and songs mixed in: each found within 80 ms (and the scale); the untouched one «in
// sync»; pure music, a subtitle of too few lines, and silence refused — nothing changed.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

// (A seeded random: the same episode every run.)
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const RATE = 8000; const DUR = 1440;
/** The talking: bursts of 0.6–3.5 s, gaps 0.25–2.5 s, now and then a long quiet. */
function talk() { const b = []; let t = 3; while (t < DUR - 5) { const len = 0.6 + rnd() * 2.9; b.push({ start: t, end: t + len }); t += len + (rnd() < 0.08 ? 6 + rnd() * 10 : 0.25 + rnd() * 2.25); } return b; }
/** One stretch of sound: the bursts as voice-band noise with syllables, a quiet hum and hiss under it; or music. */
function sound(bursts, start, len, music = false) {
  const n = Math.round(len * RATE); const x = new Float32Array(n); let s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) {
    const t = start + i / RATE; let v = (rnd() - 0.5) * 0.004 + 0.01 * Math.sin(2 * Math.PI * 60 * t);
    if (music) { const beat = 0.6 + 0.4 * Math.abs(Math.sin(Math.PI * 2 * t)); v += beat * (0.12 * Math.sin(2 * Math.PI * 220 * t) + 0.09 * Math.sin(2 * Math.PI * 277 * t) + 0.07 * Math.sin(2 * Math.PI * 330 * t) + 0.08 * Math.sin(2 * Math.PI * 880 * t + Math.sin(t))) + (rnd() - 0.5) * 0.05; }
    else for (const b of bursts) if (t >= b.start && t < b.end) { const w = (rnd() - 0.5); s1 = 0.6 * s1 + 0.4 * w; s2 = s1 - 0.7 * s2; const syl = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 5 * (t - b.start))); v += 0.35 * syl * (w - s1) + 0.05 * s2; break; }
    x[i] = v;
  }
  return Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
}
/** The subtitle of the bursts: a line from a quarter second or so before the voice (the usual lead-in) to a while after it (sometimes two in one), at
 *  media = sub × scale + shift. */
function cuesOf(bursts, shift, scale) {
  const c = []; for (let i = 0; i < bursts.length; i++) { let b = { ...bursts[i] }; if (rnd() < 0.2 && i + 1 < bursts.length && bursts[i + 1].start - b.end < 0.8) { b.end = bursts[++i].end; } const s = b.start - 0.15 - rnd() * 0.2, e = b.end + 0.15 + rnd() * 0.5; c.push({ start: (s - shift) / scale, end: (e - shift) / scale, text: 'line ' + i }); }
  return c;
}
const fmt = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return `${h}:${String(m).padStart(2, '0')}:${x.toFixed(2).padStart(5, '0')}`; };
function assOf(cues, extra) {
  const L = ['[Script Info]', 'ScriptType: v4.00+', '', '[V4+ Styles]', 'Format: Name, Fontname', 'Style: Default,Arial', 'Style: Signs,Arial', 'Style: OP Kara,Arial', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'];
  for (const c of cues) L.push(`Dialogue: 0,${fmt(Math.max(0, c.start))},${fmt(Math.max(0, c.end))},Default,,0,0,0,,${c.text}`);
  L.push(...extra); return L.join('\n');
}

(async () => {
  const S = await load('player/subsync.ts');
  const bursts = talk(); const wins = S.windowsFor(DUR);
  ok('three stretches of 90 s spread over a long video; one, the whole, for a short one', wins.length === 3 && wins.every((w) => w.len === 90) && wins[2].start > 1000 && S.windowsFor(200).length === 1 && S.windowsFor(200)[0].len === 200, wins);
  const speech = wins.map((w) => S.speechOf({ start: w.start, rate: RATE, pcm: sound(bursts, w.start, w.len) }));
  // (The detector against the truth: frames inside a burst on, frames outside off.)
  let hit = 0, tot = 0, fa = 0, quiet = 0;
  for (const w of speech) for (let i = 0; i < w.on.length; i++) { const t = w.start + i * S.FRAME + 0.005; const inB = bursts.some((b) => t >= b.start && t < b.end); if (inB) { tot++; hit += w.on[i]; } else { quiet++; fa += w.on[i]; } }
  ok(`the voice found: ${(100 * hit / tot).toFixed(1)} % of speech frames on, ${(100 * fa / quiet).toFixed(1)} % of quiet ones`, hit / tot > 0.9 && fa / quiet < 0.12, { hit: hit / tot, fa: fa / quiet });
  const check = (name, shift, scale, extra) => {
    const t0 = Date.now(); const cues = cuesOf(bursts, shift, scale); const sp = extra ? S.dialogueSpans(cues, assOf(cues, extra)) : S.dialogueSpans(cues);
    const r = S.alignSpeech(speech, sp); const ms = Date.now() - t0;
    ok(`${name}: found ${r.ok ? `${r.shift.toFixed(3)} s ×${r.scale.toFixed(4)} (score ${r.score.toFixed(2)} vs ${r.second.toFixed(2)})` : r.why} in ${ms} ms`, r.ok && Math.abs(r.shift - shift) <= 0.08 && Math.abs(r.scale - scale) < 1e-4, r);
    return r;
  };
  for (const off of [-3.2, -0.4, 0.84, 2.5, 37]) check(`moved by ${off > 0 ? '+' : ''}${off} s`, off, 1);
  check('timed for 23.976, played at 25 (and +0.5 s)', 0.5, 25 / 23.976);
  check('timed for 25, played at 23.976', 0, 23.976 / 25);
  // (Signs, karaoke and a song on top of the dialogue: left out, the result the same.)
  const extra = []; for (let i = 0; i < 120; i++) { const s = 20 + rnd() * (DUR - 40); extra.push(`Dialogue: 0,${fmt(s)},${fmt(s + 2 + rnd() * 3)},Signs,,0,0,0,,{\\pos(320,80)}A sign ${i}`); }
  for (let i = 0; i < 40; i++) { const s = 60 + i * 2.2; extra.push(`Dialogue: 0,${fmt(s)},${fmt(s + 2)},OP Kara,,0,0,0,,{\\k20}la{\\k30}la`); extra.push(`Dialogue: 0,${fmt(s + 700)},${fmt(s + 702)},Default,,0,0,0,,♪ a song line ♪`); }
  for (let i = 0; i < 6; i++) { const s = 200 + i * 150; extra.push(`Dialogue: 0,${fmt(s)},${fmt(s + 40)},Default,,0,0,0,,a note on screen`); }
  check('signs, karaoke, songs and long notes mixed in, moved by +0.84 s', 0.84, 1, extra);
  const sp0 = S.dialogueSpans(cuesOf(bursts, 0, 1), assOf(cuesOf(bursts, 0, 1), extra));
  ok('the sign, karaoke, song and long lines left out of the dialogue', sp0.every((x) => x.end - x.start <= 10) && sp0.length < bursts.length + 5, sp0.length);
  // (The untouched subtitle: in sync, nothing moved.)
  const cues0 = cuesOf(bursts, 0, 1); const sp = S.dialogueSpans(cues0); const r0 = S.alignSpeech(speech, sp);
  const v0 = S.verdictOf(r0, { delay: 0, scale: 1 }, S.fitOf(speech, sp, 1, 0));
  ok(`the untouched subtitle: «in sync» (found ${r0.ok ? r0.shift.toFixed(3) : r0.why})`, v0.kind === 'insync', { r0, v0 });
  const v1 = S.verdictOf(S.alignSpeech(speech, S.dialogueSpans(cuesOf(bursts, 2.5, 1))), { delay: 0, scale: 1 }, 0.05);
  ok('moved by +2.5 s from no delay: «moved by» +2.5 with that delay', v1.kind === 'moved' && Math.abs(v1.by - 2.5) <= 0.08 && Math.abs(v1.delay - 2.5) <= 0.08, v1);
  const v2 = S.verdictOf({ ok: true, shift: 2.5, scale: 1, score: 0.5, second: 0.1, wide: false }, { delay: 2.45, scale: 1 }, 0.5);
  ok('the delay in use already right: «in sync», nothing changed', v2.kind === 'insync');
  ok('a result no better than the delay in use: «in sync» (never worse)', S.verdictOf({ ok: true, shift: 1, scale: 1, score: 0.4, second: 0.1, wide: false }, { delay: 0, scale: 1 }, 0.41).kind === 'insync');
  // (S8: the safety gate on the engine's own numbers — syncGate.ts —: a subtitle 2.5 s and 37 s late with no delay in use.)
  { const G = await load('player/syncGate.ts');
    const gate = (shift, applyAuto) => { const sp1 = S.dialogueSpans(cuesOf(bursts, shift, 1)); const r = S.alignSpeech(speech, sp1); const fit0 = S.fitOf(speech, sp1, 1, 0); const sg = S.signalsAt(speech, sp1, r.scale, r.shift);
      return { r, sg, g: G.evaluateGate({ offsetSec: r.shift, ratio: r.scale, score: r.score, second: r.second, ok: r.ok, agreeing: sg.lvl >= 0.15 && sg.ons >= 0.15 ? 2 : 1, conflict: Math.max(0, -Math.min(sg.lvl, sg.ons) * 2), fitBefore: fit0, fitAfter: r.score, coverage: S.coverageOf(speech, sp1, r.scale, r.shift), format: 'srt', applyAuto }) }; };
    const a = gate(2.5, true), b = gate(2.5, false), c = gate(37, true);
    ok(`gate: 2.5 s late, clear peak, both signals → applied (p ${a.g.pCorrect.toFixed(2)}, ${a.g.rule})`, a.g.decision === 'apply', a);
    ok('gate: the same found automatically with «Apply automatically» off → offered', b.g.decision === 'offer' && b.g.rule === 'structural-opt-in', b.g);
    ok('gate: 37 s late → refused (past 30 s)', c.g.decision === 'refuse' && c.g.rule === 'bounded-search', c.g);
    const sp0g = S.dialogueSpans(cuesOf(bursts, 0, 1)); ok('gate: the untouched subtitle fits already (fit ≥ «already good»)', S.fitOf(speech, sp0g, 1, 0) >= G.FIT.alreadyGood, S.fitOf(speech, sp0g, 1, 0)); }
  // (Refused: nothing to change.)
  const music = wins.map((w) => S.speechOf({ start: w.start, rate: RATE, pcm: sound(bursts, w.start, w.len, true) }));
  const rm = S.alignSpeech(music, S.dialogueSpans(cuesOf(bursts, 1.2, 1)));
  ok(`pure music: refused (${rm.ok ? 'found ' + rm.shift : rm.why})`, !rm.ok && S.verdictOf(rm, { delay: 0, scale: 1 }, 0).kind === 'fail', rm);
  const few = cuesOf(bursts, 1.2, 1).filter((_, i) => i % 40 === 0);
  const rf = S.alignSpeech(speech, S.dialogueSpans(few));
  ok(`too few lines (${few.length}): refused`, !rf.ok && rf.why === 'few-lines' && S.verdictOf(rf, { delay: 0.3, scale: 1 }, 0).kind === 'fail', rf);
  const silent = wins.map((w) => S.speechOf({ start: w.start, rate: RATE, pcm: sound([], w.start, w.len) }));
  const rs = S.alignSpeech(silent, S.dialogueSpans(cuesOf(bursts, 0, 1)));
  ok('no voice at all: refused', !rs.ok && rs.why === 'no-speech', rs);
  // (Lines that belong to another episode: no clear peak, refused.)
  seed = 991; const other = talk(); const ro = S.alignSpeech(speech, S.dialogueSpans(cuesOf(other, 0, 1)));
  ok(`another episode's subtitle: refused (${ro.ok ? 'found ' + ro.shift : ro.why})`, !ro.ok, ro);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
