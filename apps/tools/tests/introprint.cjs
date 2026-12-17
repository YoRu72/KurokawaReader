// Intros and credits found by sound (src/player/introPrint.ts), with made-up episodes: a shared «theme» (tones and
// noise that change every few tenths of a second) laid into different «body» sound at different places, at another
// level and with a little noise of its own. Expected: the theme's start and end within 1.0 s in both episodes;
// nothing when the episodes share nothing, when the shared part is under 20 s, or when it is silence; the neighbour
// episodes picked from a folder; the kept parts turned into segments (the credits counted from the file's end).
// Then the order of sources (under the file's chapters and the shared source), and the runner (introFind.ts) with a
// stubbed shell: three episodes in a folder — the parts of each, confirmed by the second neighbour, kept per file
// (read once; the neighbours kept too; a changed file read again), forgotten and given back, switched off, stopped.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
// (The runner loaded with the app's settings and native bridge stubbed: the settings from the test, no phone plugin.)
const loadStubbed = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^\.\.\/(anime\/library|downloads\/layout|packs)$/ }, (a) => ({ path: a.path, external: true })); /* (lazy imports the runner never reaches here: left out of the bundle) */ b.onResolve({ filter: /^\.\.\/(settings|native)$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: a.path.endsWith('settings') ? 'export const getSettings = () => globalThis.__settings();' : 'export const ktPlugin = () => null; export const nativePlatform = () => "web";', loader: 'js' })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const R = 8000;
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
/** `secs` of made-up programme sound from `seed`: notes of 0.15–0.5 s, 2–4 tones each, with some noise. */
function sound(secs, seed) {
  const r = rng(seed); const n = Math.round(secs * R); const out = new Float32Array(n); let i = 0; let lp = 0;
  while (i < n) {
    const len = Math.round((0.15 + r() * 0.35) * R); const tones = Array.from({ length: 2 + Math.floor(r() * 3) }, () => ({ f: 200 + r() * 3200, a: 0.05 + r() * 0.15, p: r() * 6.28 })); const nz = r() * 0.08;
    for (let k = 0; k < len && i < n; k++, i++) { let v = 0; for (const tn of tones) v += tn.a * Math.sin(tn.p + 2 * Math.PI * tn.f * k / R); lp = 0.7 * lp + 0.3 * (r() - 0.5); v += nz * lp; out[i] = v * Math.min(1, k / 80, (len - k) / 80); }
  }
  return out;
}
const join = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Float32Array(n); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
const level = (x, g, noise, seed) => { const r = rng(seed); return x.map((v) => v * g + (r() - 0.5) * noise); };
const silence = (secs) => new Float32Array(Math.round(secs * R));

(async () => {
  const P = await load('player/introPrint.ts');
  const print = (x) => P.printOf(x);
  const theme = sound(90, 7);
  // (Episode A: 40 s of story, the theme, story. Episode B: 70.3 s of story, the theme quieter and noisier, story.)
  const A = join(sound(40, 101), theme, sound(50, 102)); const B = join(sound(70.3, 201), level(theme, 0.45, 0.01, 5), sound(20, 202));
  const t0 = Date.now(); const pa = await print(A), pb = await print(B); const took = Date.now() - t0;
  const r = P.sharedPart(pa, pb, 0, 0);
  ok('the theme found in both', !!r, r);
  if (r) { ok(`A: 40.0–130.0 within 1 s (${r.start.toFixed(2)}–${r.end.toFixed(2)})`, Math.abs(r.start - 40) <= 1 && Math.abs(r.end - 130) <= 1, r); ok(`B: 70.3–160.3 within 1 s (${r.otherStart.toFixed(2)}–${r.otherEnd.toFixed(2)})`, Math.abs(r.otherStart - 70.3) <= 1 && Math.abs(r.otherEnd - 160.3) <= 1, r); }
  ok(`printed 6 min of sound in reasonable time (${took} ms for 6.4 min)`, took < 20000);
  // (Read from 600 s into each: the times carry the offset.)
  const r2 = P.sharedPart(pa, pb, 600, 1000); ok('offsets carried', r2 && Math.abs(r2.start - 640) <= 1 && Math.abs(r2.otherStart - 1070.3) <= 1, r2);
  // (A 1.0× and a 1.3× louder copy with a half-step shift (0.025 s) — the frame grid not lined up.)
  const C = join(silence(0.025), sound(12.5, 301), level(theme, 1.3, 0.02, 9), sound(30, 302)); const pc = await print(C);
  const r3 = P.sharedPart(pa, pc, 0, 0); ok('a louder copy off the frame grid', r3 && Math.abs(r3.otherStart - 12.525) <= 1 && Math.abs(r3.otherEnd - 102.525) <= 1, r3);
  // (Nothing shared.)
  const D = join(sound(60, 401), sound(80, 402)); const pd = await print(D);
  ok('nothing shared → nothing', P.sharedPart(pa, pd, 0, 0) === null);
  // (A shared part of 15 s only.)
  const short = theme.subarray(0, 15 * R); const E = join(sound(30, 501), short, sound(60, 502)); const F = join(sound(50, 601), short, sound(40, 602));
  ok('a shared part under 20 s → nothing', P.sharedPart(await print(E), await print(F), 0, 0) === null);
  // (Both have 40 s of silence at the same place, nothing else shared.)
  const G = join(sound(30, 701), silence(40), sound(40, 702)); const H = join(sound(30, 801), silence(40), sound(40, 802));
  ok('shared silence → nothing', P.sharedPart(await print(G), await print(H), 0, 0) === null);
  // (Faint hiss only, the same in both: silence too.)
  const hiss = level(new Float32Array(40 * R), 0, 0.002, 3); ok('shared faint hiss → nothing', P.sharedPart(await print(join(sound(20, 901), hiss, sound(20, 902))), await print(join(sound(20, 903), hiss, sound(20, 904))), 0, 0) === null);
  // (The same episode twice: a «shared part» of the whole stretch, over the longest an intro may be.)
  const long = sound(300, 1001); ok('the same sound for 300 s → not an intro', P.sharedPart(await print(long), await print(long), 0, 0) === null);
  // (Stopped part-way.)
  let n = 0; ok('stopped when gone', (await P.printOf(A, { pause: async () => { n++; }, yieldEvery: 100, gone: () => n >= 2 })) === null);

  // ---- the neighbours in a folder
  const parse = (name) => { const m = /^\[[^\]]*\]\s*(.+?)\s*-\s*(\d+)/.exec(name); return m ? { title: m[1], episode: Number(m[2]) } : { title: name }; };
  const files = ['[G] Show - 03 [1080p].mkv', '[G] Show - 04 [1080p].mkv', '[G] Show - 05 [1080p].mkv', '[G] Show - 01 [1080p].mkv', '[G] Other - 04.mkv', '[G] Show - 05 [1080p].ass', 'notes.txt'].map((name) => ({ name, path: `/v/${name}` }));
  const nb = P.neighbours('[G] Show - 04 [1080p].mkv', files, parse);
  ok('neighbours: the next, then the one before; another show, subtitles and other files left out', nb.map((x) => x.episode).join(',') === '5,3', nb);
  ok('no episode number → no neighbours', P.neighbours('notes.mkv', files, parse).length === 0);

  // ---- kept parts → segments
  const segs = P.partsToSegments({ intro: [40, 130], outro: [120, 30], n: 2, at: 1 }, 1440);
  ok('kept parts → intro and credits (from the end)', JSON.stringify(segs.map((s) => [s.kind, s.start, s.end, s.source])) === JSON.stringify([['intro', 40, 130, 'fingerprint'], ['outro', 1320, 1410, 'fingerprint']]), segs);
  ok('confirmed by two episodes → surer', segs[0].confidence > P.partsToSegments({ intro: [40, 130], at: 1 }, 1440)[0].confidence);
  ok('findings that agree', P.sameFinding([40, 130], [41.5, 128.2]) && !P.sameFinding([40, 130], [45, 130]));

  // ---- precedence (segments.ts merge): below the file's chapters and the shared source, filling only what they leave out
  const G2 = await load('player/segments.ts'); const DUR = 1440;
  const fp = P.partsToSegments({ intro: [40, 130], outro: [120, 30], at: 1 }, DUR);
  const chap = [{ kind: 'intro', start: 0, end: 88, source: 'chapters', confidence: 0.9 }];
  const svc = [{ kind: 'intro', start: 41, end: 131, source: 'timestamps', confidence: 0.8 }, { kind: 'outro', start: 1300, end: 1390, source: 'timestamps', confidence: 0.8 }];
  const b2 = (l) => l.map((s) => `${s.kind}@${s.start}-${s.end}:${s.source}`).join(' ');
  let m = G2.merge([chap, fp], DUR); ok('chapters name the intro → theirs kept; the credits by sound fill in', b2(m) === 'intro@0-88:chapters outro@1320-1410:fingerprint', b2(m));
  m = G2.merge([svc, fp], DUR); ok('the shared source names both → nothing by sound', b2(m) === 'intro@41-131:timestamps outro@1300-1390:timestamps', b2(m));
  // (Sound found at its own places, so no two sources agree against the chapters: the plain order.)
  const fpOwn = P.partsToSegments({ intro: [50, 140], outro: [120, 30], at: 1 }, DUR);
  m = G2.merge([chap, svc, fpOwn], DUR); ok('chapters, then the shared source, then sound', !m.some((s) => s.source === 'fingerprint') && m[0].source === 'chapters' && b2(m) === 'intro@0-88:chapters outro@1300-1390:timestamps', b2(m));
  // (segConsensus.ts: the shared source and the sound agreeing on an intro outvote the chapters' clashing one; the
  // backed intro then by source order — the shared source's, never the sound's.)
  m = G2.merge([chap, svc, fp], DUR); ok('the shared source and sound agreeing outvote the chapters\' intro; still nothing by sound', b2(m) === 'intro@41-131:timestamps outro@1300-1390:timestamps', b2(m));
  m = G2.merge([[], fp], DUR); ok('nothing else → both by sound', b2(m) === 'intro@40-130:fingerprint outro@1320-1410:fingerprint', b2(m));
  ok('the order of sources: fingerprint after chapters and the shared source', G2.PRIORITY.indexOf('fingerprint') > G2.PRIORITY.indexOf('timestamps') && G2.PRIORITY.indexOf('timestamps') > G2.PRIORITY.indexOf('chapters'));

  // ---- the runner (introFind.ts) with a stubbed shell: three episodes in a folder, ffmpeg's sound made here
  const store = new Map(); global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  let settings = { playerSkip: {} }; global.__settings = () => settings;
  const story = (seed) => sound(40, seed);
  const ep = { 1: join(story(11), theme, sound(200, 12), sound(40, 13), theme.subarray(0, 0)), 2: join(sound(25, 21), theme, sound(230, 22)), 3: join(sound(55, 31), theme, sound(190, 32)) };
  // (Credits: a shared «ending» 70 s long, 20 s before each end.)
  const ending = sound(70, 77); for (const k of [1, 2, 3]) ep[k] = join(ep[k], sound(30 + k * 7, 40 + k), ending, sound(20, 50 + k));
  const calls = []; const tmp = new Map();
  const folder = [1, 2, 3].map((k) => ({ name: `[G] Show - 0${k} [720p].mkv`, path: `/v/[G] Show - 0${k} [720p].mkv`, dir: false, size: ep[k].length * 2, mtime: 1000 + k })).concat([{ name: 'cover.jpg', path: '/v/cover.jpg', dir: false, size: 1, mtime: 1 }]);
  const pcmOf = (x) => { const b = Buffer.alloc(x.length * 2); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), i * 2); return b; };
  global.window = { setTimeout, clearTimeout, setInterval, clearInterval, kurokawaTools: {
    listDir: async () => ({ entries: folder }), writeTemp: async (n) => `/tmp/kt/${n}`, ffprobe: async () => ({ streams: [] }), removeFile: async (p) => tmp.delete(p), ffmpegCancel: async () => undefined,
    ffmpeg: async (o) => { const a = o.args; const src = a[a.indexOf('-i') + 1]; calls.push(src); const k = Number(/0(\d) \[/.exec(src)[1]); const secs = Number(a[a.indexOf('-t') + 1]); const all = ep[k];
      const x = a.includes('-sseof') ? all.subarray(Math.max(0, all.length - secs * R)) : all.subarray(0, secs * R); tmp.set(a[a.length - 1], pcmOf(x)); return { code: 0, log: '' }; },
    readFile: async (p) => { const b = tmp.get(p); if (!b) throw new Error('none'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } } };
  const IF = await loadStubbed('player/introFind.ts');
  const parse2 = (name) => { const mm = /^\[[^\]]*\]\s*(.+?)\s*-\s*(\d+)/.exec(name); return mm ? { title: mm[1], episode: Number(mm[2]) } : {}; };
  const durOf = (k) => ep[k].length / R; const gone = () => false;
  ok('on a computer: on by default', IF.findBySoundOn());
  let fs = await IF.findBySound({ path: folder[1].path, duration: durOf(2), gone, parse: parse2 });
  const intro = fs.find((s) => s.kind === 'intro'), outro = fs.find((s) => s.kind === 'outro');
  const e2o = durOf(2) - 20 - 70; // (the ending's start in episode 2)
  ok(`episode 2: the intro 25–115 within 1 s (${intro && intro.start.toFixed(2)}–${intro && intro.end.toFixed(2)})`, intro && Math.abs(intro.start - 25) <= 1 && Math.abs(intro.end - 115) <= 1, fs);
  ok(`episode 2: the credits within 1 s (${outro && outro.start.toFixed(2)}–${outro && outro.end.toFixed(2)} vs ${e2o.toFixed(2)}–${(e2o + 70).toFixed(2)})`, outro && Math.abs(outro.start - e2o) <= 1 && Math.abs(outro.end - (e2o + 70)) <= 1, fs);
  ok('confirmed by the second neighbour (surer)', intro && intro.confidence === 0.75, intro);
  ok('the nearest neighbours read: this one and two others, each end once (6 reads)', calls.length === 6 && new Set(calls).size === 3, calls);
  const n0 = calls.length; fs = await IF.findBySound({ path: folder[1].path, duration: durOf(2), gone, parse: parse2 });
  ok('again: from what was kept, nothing read', calls.length === n0 && fs.length === 2);
  fs = await IF.findBySound({ path: folder[2].path, duration: durOf(3), gone, parse: parse2 });
  ok('the neighbour worked out with it: kept, nothing read', calls.length === n0 && fs.some((s) => s.kind === 'intro' && Math.abs(s.start - 55) <= 1), fs);
  ok('kept parts given at once (the provider)', (await IF.keptSegments(folder[1].path, durOf(2))).length === 2);
  ok('kept for this file and both neighbours read', IF.foundCount() === 3, IF.foundCount());
  const was = IF.forgetFound(); ok('forgotten', IF.foundCount() === 0 && (await IF.keptSegments(folder[1].path, durOf(2))).length === 0);
  IF.restoreFound(was); ok('…Undo brings them back', IF.foundCount() === 3);
  // (A file replaced — another size — is worked out again.)
  folder[1].size += 2; await IF.findBySound({ path: folder[1].path, duration: durOf(2), gone, parse: parse2 }); ok('a changed file is read again', calls.length > n0);
  // (Switched off; closed part-way.)
  settings = { playerSkip: { sound: false } }; const n1 = calls.length; ok('switched off: nothing', (await IF.findBySound({ path: folder[0].path, duration: durOf(1), gone, parse: parse2 })).length === 0 && calls.length === n1);
  settings = { playerSkip: {} }; IF.forgetFound(); let reads = 0; const g2 = () => reads >= 1;
  const before = calls.length; const r9 = await IF.findBySound({ path: folder[0].path, duration: durOf(1), gone: () => { reads = calls.length - before; return g2(); }, parse: parse2 });
  ok('closed part-way: stopped, nothing kept', r9.length === 0 && calls.length - before <= 2 && IF.foundCount() === 0, { r9, n: calls.length - before });
  // (A lone episode, and a stream.)
  ok('no other episode → nothing read', (await IF.findBySound({ path: '/v/cover.jpg', duration: 1400, gone, parse: parse2 })).length === 0);
  ok('a stream (no local path) → not offered', !IF.canFindBySound(undefined));
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
