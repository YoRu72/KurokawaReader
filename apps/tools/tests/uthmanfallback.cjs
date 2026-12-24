// node tests/uthmanfallback.cjs — «Uthman is used as main font when the main font of the ASS file is not found» (the
// owner's rule; PL1's resolver, PERF1's TrueType copy and every-line burn-in). An ASS whose Default style names a font
// that exists nowhere, with an Arabic line and a Latin line:
//  · the resolver reports the name missing and the subtitle sheet's fonts line says it (reportParts);
//  · the in-app renderer gets the Uthman default as its fallback (never the renderer's Latin-only one);
//  · the burn-in (ffmpeg/libass: saved frames, clips, Capture; the shell's Rust twin by the shared cases) rewrites the
//    style to Uthman for BOTH lines, and the default font handed to libass is the TrueType file, not WOFF2;
//  · the phone's mpv is told sub-font = Uthman with a folder holding its TrueType file; a computer's mpv gets
//    --sub-font=<Uthman> and the folder through the shell (mpv's libass takes sub-font as the family for missing fonts).
// With local ffmpeg: the burnt frame of each line is drawn with Uthman (its ink equals a render where the style names
// Uthman itself, and differs from libass's own fallback).
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const SRC = path.join(__dirname, '..', 'src'); const FONTS = path.join(SRC, 'assets/fonts');
const load = async (entry, stubs = {}) => { const o = await esbuild.build({ entryPoints: [path.join(SRC, entry)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'dataurl', '.ttf': 'dataurl' }, plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /.*/ }, (a) => (stubs[a.path] ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } }] }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const ASS = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 640', 'PlayResY: 360', '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, Bold, Alignment, MarginV', 'Style: Default,Nowhere Made Up Face,40,&H00FFFFFF,&H00000000,0,5,0', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,بسم الله الرحمن الرحيم', 'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hamburgefonstiv'].join('\n') + '\n';
(async () => {
  const STUB = { '../db': 'module.exports = { db: { getFile: async () => null, all: async () => [] } };', '../settings': 'module.exports = { getSettings: () => ({}) };', './files': 'module.exports = { readLocal: async () => null };' };
  globalThis.document = { baseURI: 'http://kt.local/' }; globalThis.window = globalThis;
  const R = await load('player/fontResolve.ts'); const FS = await load('player/fontSources.ts', STUB); const F = await load('player/fonts.ts', STUB);
  ok('Uthman is the stopgap; the default starts as it while the main Arabic font (Bahij Nassim) is not on the device', R.UTHMAN_SUB_FONT === 'KFGQPC Uthman Taha Naskh' && R.DEFAULT_SUB_FONT === R.UTHMAN_SUB_FONT);
  R.setDefaultSubFont('Bahij Nassim'); const liveMain = R.DEFAULT_SUB_FONT; R.setDefaultSubFont(''); ok('the default follows the main font when it arrives (a live value), back to Uthman when it goes', liveMain === 'Bahij Nassim' && R.DEFAULT_SUB_FONT === R.UTHMAN_SUB_FONT, liveMain);
  const used = F.fontsUsed(ASS); const rep = R.resolveFonts(used, [{ kind: 'bundled', names: [R.DEFAULT_SUB_FONT, 'KT Uthman'], ref: FS.BUNDLED_REF }]);
  ok('the resolver: the Default style\'s font reported missing (never a guessed «closest»)', rep.missing.length === 1 && rep.missing[0] === 'Nowhere Made Up Face', rep.missing);
  const parts = R.reportParts(rep); ok('the subtitle sheet\'s fonts line names it as missing → default', parts.some((x) => x.kind === 'missing' && x.names.includes('Nowhere Made Up Face')), parts);
  const realFetch = globalThis.fetch; globalThis.fetch = (u, x) => realFetch(u, x);
  const rf = await FS.rendererFonts(ASS, {}, []).catch((e) => ({ err: String(e) }));
  ok('the in-app renderer: its fallback is Uthman (the bundled face, first of the set with Inter after it, both in its fonts), the missing name reported', rf.fallback && rf.fallback.name === R.DEFAULT_SUB_FONT.toLowerCase() && /^blob:/.test(rf.fallback.url) && rf.urls.includes(rf.fallback.url) && rf.urls.filter((u) => /^blob:/.test(u)).length >= 2 && rf.report.missing[0] === 'Nowhere Made Up Face', rf.err ?? rf.fallback);
  const C = await load('capture/clipPlan.ts'); const fixed = C.assDefaultFont(ASS, []);
  ok('burn-in: the style rewritten to Uthman for the Arabic AND the Latin line (one style, no copy)', /Style: Default,KFGQPC Uthman Taha Naskh,40/.test(fixed.ass) && !/KT-AR/.test(fixed.ass) && fixed.changed[0] === 'Nowhere Made Up Face', fixed.ass.split('\n').filter((l) => /^Style/.test(l)));
  const lib = await FS.fontsForLibass(ASS, {}); const def = lib.files.find((x) => x.name === FS.BUNDLED_FILE);
  ok('burn-in: the default font handed to libass is the TrueType file (00 01 00 00), not WOFF2', !!def && Buffer.from(def.bytes).readUInt32BE(0) === 0x00010000 && /\.ttf$/.test(def.name), lib.files.map((x) => x.name));
  const lat = lib.files.find((x) => x.name === FS.LATIN_FILE);
  ok('burn-in: the default Latin companion (Inter, TrueType) handed over beside it', !!lat && Buffer.from(lat.bytes).readUInt32BE(0) === 0x00010000 && F.familyNames(lat.bytes).includes(FS.LATIN_FAMILY), lib.files.map((x) => x.name));
  const put = []; globalThis.__put = put; const set = {};
  const SF = await load('player/subFont.ts', { ...STUB, '../ui/dom': 'module.exports = { h: () => ({}), icon: () => ({}), iconButton: () => ({}), openSheet: () => ({}), toast: () => {} };', '../i18n': 'module.exports = { t: (k) => k, localDigits: String, formatBytes: String };', '../native': 'module.exports = { ktPlugin: () => ({ fontsPut: async (o) => { globalThis.__put.push(o); return { path: "/d/kt-" + o.name, dir: "/d" }; } }) };', './prefs': 'module.exports = { getPrefs: () => ({ subFont: "", subFontAss: false }), updatePrefs: () => {} };' });
  // (PLY2: the folder and the family go in mpv's open options — mpvOpenFonts. The placeholder: «Bahij Nassim» when the
  // device has it — never shipped with the app —, else Uthman, the last fallback; a made-up stand-in proves the rule.)
  Object.assign(set, await SF.mpvOpenFonts());
  ok('placeholder rule: the wanted family when present (a made-up stand-in), Uthman when absent; Bahij Nassim first in the list', R.placeholderFamily(['Made Up Nassim Stand'], ['Made Up Nassim Stand']) === 'Made Up Nassim Stand' && R.placeholderFamily([], ['Made Up Nassim Stand']) === R.DEFAULT_SUB_FONT && R.PLACEHOLDER_AR[0] === 'Bahij Nassim');
  ok('…its switch off: Uthman even when Bahij Nassim is here', R.placeholderFamily(['Bahij Nassim']) === 'Bahij Nassim' && R.placeholderFamily(['Bahij Nassim'], undefined, false) === R.UTHMAN_SUB_FONT);
  ok('Bahij Nassim is never bundled (no such file among the app\'s fonts)', !fs.readdirSync(FONTS).some((f) => /bahij/i.test(f)), fs.readdirSync(FONTS));
  ok('the phone\'s mpv: sub-font = Uthman (libass\'s family for missing fonts), its TrueType file in sub-fonts-dir', set['sub-font'] === R.DEFAULT_SUB_FONT && set['sub-fonts-dir'] === '/d' && put.length === 8 && put.every((x) => Buffer.from(x.b64, 'base64').readUInt32BE(0) === 0x00010000) && /latin/.test(put[1].name), { set, n: put.length });
  // (The font set: Uthman and Inter copied under Uthman's family, Uthman first — libass fills a missing letter only
  // within the family asked; tests/mpvreal.cjs draws the mixed line.)
  const fam = (b64) => { const b = Buffer.from(b64, 'base64'); const n = b.readUInt16BE(4); for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (b.toString('latin1', r, r + 4) !== 'name') continue; const o = b.readUInt32BE(r + 8); const cnt = b.readUInt16BE(o + 2), so = b.readUInt16BE(o + 4); for (let k = 0; k < cnt; k++) { const q = o + 6 + k * 12; if (b.readUInt16BE(q + 6) === 1) { const l = b.readUInt16BE(q + 8), at = o + so + b.readUInt16BE(q + 10); return b.subarray(at, at + l).swap16().toString('utf16le'); } } } return ''; };
  ok('the font set: Uthman then Inter, both named Uthman\'s family', /^kt-set-1-/.test(put[2].name) && /^kt-set-2-/.test(put[3].name) && fam(put[2].b64) === R.DEFAULT_SUB_FONT && fam(put[3].b64) === R.DEFAULT_SUB_FONT && Buffer.from(put[3].b64, 'base64').length !== Buffer.from(put[2].b64, 'base64').length, put.slice(2).map((x) => [x.name, fam(x.b64)]));
  // (The two per-run families — runAss.ts —: the same fonts, Arabic first and Latin first, for a plain track mixing both.)
  const runs = put.slice(4).map((x) => fam(x.b64));
  ok('the per-run families: «KT Run Arabic» and «KT Run Latin», two TrueType members each', JSON.stringify(runs) === JSON.stringify(['KT Run Arabic', 'KT Run Arabic', 'KT Run Latin', 'KT Run Latin']), runs);
  const M = await load('player/mpvOptions.ts'); const X = require('../desktop/extcmd.cjs');
  const q = X.check({ target: 'https://cdn.test/v.mkv', mpv: M.pcFontArgs(R.DEFAULT_SUB_FONT) }, []);
  ok('a computer\'s mpv: --sub-font=<Uthman> passes the shell', X.build('mpv', q.req).args.includes(`--sub-font=${R.DEFAULT_SUB_FONT}`), q);
  const runSrc = fs.readFileSync(path.join(SRC, 'player/external/run.ts'), 'utf8');
  ok('a computer\'s mpv: the default font\'s TrueType file sent among its font folders', /bundledFileBytes\(\)/.test(runSrc) && /fontsDirs/.test(runSrc));
  // ---- the pixels (local ffmpeg): each line burnt with the missing font equals the same line with Uthman named, and
  // differs from what libass draws for the missing font on its own (without the app's fonts folder).
  let ff = true; try { execFileSync('ffmpeg', ['-hide_banner', '-filters'], { stdio: 'pipe' }).toString().includes(' ass ') || (ff = false); } catch { ff = false; }
  if (!ff) { console.log('(ffmpeg with libass not here: the pixel check skipped)'); }
  else {
    const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-uthfb-')); const fd = path.join(D, 'fonts'); fs.mkdirSync(fd); fs.copyFileSync(path.join(FONTS, 'UthmanTN1.ttf'), path.join(fd, 'KT-Uthman.ttf')); fs.copyFileSync(path.join(FONTS, 'Inter-Regular.ttf'), path.join(fd, 'KT-Latin.ttf'));
    const none = path.join(D, 'none'); fs.mkdirSync(none);
    const burn = (ass, t, out, dir = fd) => { fs.writeFileSync(path.join(D, 'a.ass'), ass); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:d=3', '-vf', `ass=${path.join(D, 'a.ass')}:fontsdir=${dir}:shaping=complex`, '-ss', String(t), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', path.join(D, out)]); return fs.readFileSync(path.join(D, out)); };
    const named = ASS.replace('Nowhere Made Up Face', R.DEFAULT_SUB_FONT);
    // (As a clip is made — capture/job.ts, player/cut.ts —: each line of a missing font first given the face of its script.)
    const SB = await load('player/subFallback.ts', STUB); const lined = C.assDefaultFont(SB.lineFaces(ASS, rep.missing, (ar) => (ar ? R.DEFAULT_SUB_FONT : FS.LATIN_FAMILY)), [R.DEFAULT_SUB_FONT, FS.LATIN_FAMILY]).ass;
    for (const [line, t] of [['Arabic', 0.5], ['Latin', 1.5]]) {
      const a = burn(fixed.ass, t, `fix-${t}.gray`), b = burn(named, t, `named-${t}.gray`), c = burn(ASS, t, `raw-${t}.gray`, none);
      const diff = (x, y) => { let n = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 40) n++; return n; }; const ink = (x) => x.reduce((s, v) => s + (v > 128 ? 1 : 0), 0);
      // (Uthman Taha Naskh has no Latin letters: a Latin line in it is drawn, glyph by glyph, by libass's own fallback —
      // the same as when Uthman is named; so for it only «the same as Uthman named» is asked.)
      if (line === 'Arabic') ok(`pixels, ${line} line: drawn in Uthman (same as Uthman named), not libass's own fallback`, ink(a) > 200 && diff(a, b) === 0 && diff(a, c) > 50, { ink: ink(a), same: diff(a, b), vsRaw: diff(a, c) });
      else {
        // (The Latin line in the Latin companion: the same as Inter named. Without the companion's file the machine's own
        // font stands in, which may be Inter too: only the name is asked there.)
        const latinNamed = burn(ASS.replace('Nowhere Made Up Face', 'Inter'), t, `inter-${t}.gray`); const own = burn(lined, t, `lined-${t}.gray`);
        ok(`pixels, ${line} line: its letters drawn by the Latin companion (same as Inter named)`, ink(own) > 200 && diff(own, latinNamed) === 0 && /\\fnInter|,Inter,/.test(lined), { ink: ink(own), named: diff(own, latinNamed) });
      }
    }
    fs.rmSync(D, { recursive: true, force: true });
  }
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
