// node tests/subfallback.cjs — the face a subtitle's missing (and system-only) fonts are drawn in, alone (node):
// the character-map check (fontCover.ts) on the fixture Caladea and the app's Uthman; the fallback order
// (subFallback.ts pickFallback): the user's font when it has the text's letters, else for Arabic the placeholder, then
// Uthman, for any other script Inter; the mpv told libass's font provider (auto; none while «Never use
// system fonts for subtitles» is on) at the open and on a change; the rule off by default (stored «on» turned off once); a chosen font
// that is removed sends the choice back to the default (fonts.ts afterRemoval).
const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const CAL = fs.readFileSync(path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf')); const UTH = fs.readFileSync(path.join(SRC, 'assets', 'fonts', 'UthmanTN1.ttf'));
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
const load = async (contents) => { const out = await esb.build({ stdin: { contents, resolveDir: path.join(SRC, 'player'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  const M = await load("export * from './fontCover'; export * from './subFallback'; export * as E from './subEngine'; export { DEFAULT_SUB_FONT, UTHMAN_SUB_FONT } from './fontResolve'; export { getPrefs, updatePrefs } from './prefs'; export * as SF from './subFace';");
  const AR = 'هذا النصل يملك ماضياً مظلماً'; const EN = 'This blade has a dark past';
  // ---- the character map
  const ar = M.sampleOf(AR), en = M.sampleOf(EN);
  ok('samples: letters only (no digits, spaces or ASS tags)', !M.sampleOf('{\\an8}12 3\\N').length && ar.length > 5 && en.length > 5, { ar, en });
  ok('Arabic text is told from Latin', M.isArabicText(ar) && !M.isArabicText(en));
  ok('Caladea has the Latin letters and none of the Arabic', M.covers(CAL, en) === true && M.covers(CAL, ar) === false);
  ok('Uthman has the Arabic letters and not the Latin ones', M.covers(UTH, ar) === true && M.covers(UTH, en) === false);
  ok('a WOFF2 file or junk: not known (null)', M.covers(Buffer.from('wOF2xxxxxxxxxxxxxxxx'), en) === null && M.covers(Buffer.alloc(4), en) === null);
  // ---- the order
  const lib = (m) => async (f) => m[f.toLowerCase()] ?? null; const bytes = (m) => async (r) => m[r] ?? null;
  const pick = (text, userFont, have = {}, b = {}, main) => M.pickFallback(text, { userFont, main, have: lib(have), bytes: bytes(b) });
  ok('Arabic, nothing chosen, no placeholder → the app\'s Uthman', (await pick(AR, '')).family === M.DEFAULT_SUB_FONT);
  ok('Arabic, the placeholder on the device → the placeholder', (await pick(AR, '', { 'bahij nassim': 'db:1' })).family === 'Bahij Nassim');
  ok('Arabic, a style\'s named font missing, Bahij Nassim here → Bahij Nassim (the main Arabic face), not Uthman', (await pick(AR, '', { 'bahij nassim': 'db:1', 'kfgqpc uthman taha naskh': 'bundled' })).family === 'Bahij Nassim');
  ok('Arabic, Bahij Nassim here but its switch off → Uthman', (await pick(AR, '', { 'bahij nassim': 'db:1' }, {}, false)).family === M.UTHMAN_SUB_FONT);
  ok('Arabic, the user\'s font without Arabic letters, Bahij Nassim here → Bahij Nassim', (await pick(AR, 'Caladea', { caladea: 'db:2', 'bahij nassim': 'db:1' }, { 'db:2': CAL })).family === 'Bahij Nassim');
  ok('Latin, nothing chosen → the app\'s Inter (not Uthman, which has no Latin letters)', (await pick(EN, '')).family === 'Inter');
  ok('Latin, the user\'s font with those letters → his font', (await pick(EN, 'Caladea', { caladea: 'db:2' }, { 'db:2': CAL })).family === 'Caladea');
  ok('Arabic, the user\'s font without Arabic letters → not his font: the placeholder / Uthman', (await pick(AR, 'Caladea', { caladea: 'db:2' }, { 'db:2': CAL })).family === M.DEFAULT_SUB_FONT);
  ok('the user\'s font not on the device (a system name) → never used', (await pick(EN, 'Arial')).family === 'Inter');
  { const sys = () => M.SF.systemFamily(); const before = sys(); global.Capacitor = { getPlatform: () => 'android' }; const an = sys(); delete global.Capacitor; global.kurokawaTools = { os: 'windows' }; const win = sys(); global.kurokawaTools = { os: 'linux' }; const lin = sys(); delete global.kurokawaTools;
    ok('«System» is the platform\'s own: Roboto on Android, Segoe UI on Windows, the generic sans elsewhere (shown as system-ui)', an === 'Roboto' && win === 'Segoe UI' && lin === 'sans-serif' && M.SF.presetNote(lin) === 'system-ui' && ['Roboto', 'Segoe UI', 'sans-serif'].every(M.SF.isPreset), { before, an, win, lin }); }
  // (G1, Harbor's presets: Inter, System, Rounded, Serif, Arabic. Inter is a choice of its own — the app's Inter, mpv's
  // latin.ttf (subFallback LATIN_DEFAULT), nothing fetched — and the default stays the default.)
  ok('the ready-made fonts: Inter first, then Serif, Rounded, System and Arabic sans; Inter is the app\'s own (the mpv family of latin.ttf), drawn in it on the page, nothing fetched', M.SF.SUB_PRESETS[0].fam === 'Inter' && M.SF.SUB_PRESETS[0].key === 'subPresetInter' && M.SF.SUB_PRESETS.map((p) => p.key).join() === 'subPresetInter,subPresetSerif,subPresetRounded,subPresetSystem,subPresetArabic' && M.SF.isPreset('Inter') && /^"Inter"/.test(M.SF.cssFamily('Inter')) && M.LATIN_DEFAULT === 'Inter' && (() => { const added = []; global.document = { querySelector: () => null, createElement: () => ({ dataset: {} }), head: { append: (l) => added.push(l) } }; global.CSS = { escape: (x) => x }; M.SF.presetFaces('Inter'); delete global.document; return added.length === 0; })(), M.SF.SUB_PRESETS);
  ok('… and choosing nothing is still the default (the subtitle font left empty), not Inter', M.getPrefs().subFont === '' || M.getPrefs().subFont === undefined, M.getPrefs().subFont);
  const JA = 'この刃には暗い過去がある'; const pickC = (text, userFont, have = {}, b = {}, cjk = true) => M.pickFallback(text, { userFont, have: lib(have), bytes: bytes(b), cjk });
  ok('CJK, nothing chosen, Noto Sans JP bundled → Noto Sans JP (not Inter)', (await pickC(JA, '')).family === 'Noto Sans JP' && (await pickC(JA, '')).ref === 'cjk');
  ok('CJK, Noto Sans JP not here → Inter as before', (await pickC(JA, '', {}, {}, false)).family === 'Inter');
  ok('CJK, the user\'s font without those letters → Noto Sans JP', (await pickC(JA, 'Caladea', { caladea: 'db:2' }, { 'db:2': CAL })).family === 'Noto Sans JP');
  ok('Latin with Noto Sans JP bundled → still Inter; Arabic still Uthman', (await pickC(EN, '')).family === 'Inter' && (await pickC(AR, '')).family === M.DEFAULT_SUB_FONT);
  ok('dialogue text read from an ASS (the styles\' names left out)', M.dialogueText('Style: Main,Arial,40\nDialogue: 0,0:00:00.00,0:00:01.00,Main,,0,0,0,,Hello, world') === 'Hello, world');
  // ---- one face per script, line by line
  const MIX = ['[V4+ Styles]', 'Format: Name, Fontname, Fontsize', 'Style: Default,Nowhere Face,40', 'Style: Sign,Here Face,40', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,${AR}`, 'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\i1}Sing along, now', 'Dialogue: 0,0:00:02.00,0:00:03.00,Sign,,0,0,0,,Kept'].join('\n');
  const lf = M.lineFaces(MIX, ['nowhere face'], (a) => (a ? 'Ar Face' : 'Lat Face')).split('\n');
  ok('a missing font\'s Arabic line begins with the Arabic face, its Latin line (commas kept) with the Latin one', lf[7].endsWith(`,{\\fnAr Face}${AR}`) && lf[8].endsWith(',{\\fnLat Face}{\\i1}Sing along, now'), lf.slice(7));
  ok('a line whose font is there is left as it is', lf[9] === 'Dialogue: 0,0:00:02.00,0:00:03.00,Sign,,0,0,0,,Kept', lf[9]);
  const sf = M.styleFaces(MIX + '\nDialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,' + AR, ['nowhere face'], (a) => (a ? 'Ar Face' : 'Lat Face'));
  ok('the renderer path: a missing font\'s style → the face of its lines\' script; a found one untouched', sf.Default === 'Ar Face' && !('Sign' in sf), sf);
  const A = await load("export * from './assStyle';"); const head = A.readAssHead(MIX); const rs = { size: 100, pos: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, background: 'none', bgOpacity: 0.6, bold: false, italic: false, font: '' };
  ok('through assStyle: the face patched in «scale» and in «force» without a font of the reader\'s', A.stylePatches(head, rs, 'scale', 0, 0, sf).Default?.FontName === 'Ar Face' && A.stylePatches(head, rs, 'force', 0, 0, sf).Default?.FontName === 'Ar Face');
  ok('through assStyle: the reader\'s own font in «force» wins over the face', A.stylePatches(head, { ...rs, font: 'Mine' }, 'force', 0, 0, sf).Default?.FontName === 'Mine');
  const st = M.scriptTexts(MIX); ok('the dialogue split by script', st.ar.includes(AR) && /Sing along, now/.test(st.other) && !/هذا/.test(st.other), st);
  // ---- the rule and mpv
  ok('the rule is off by default (a named font may come from the system), turned off once for a stored «on»', M.getPrefs().subNoSystemFonts === false && !M.noSystemFonts() && M.getPrefs().sysFontsOnce === true);
  M.updatePrefs({ subNoSystemFonts: true }); ok('turned on: read as on', M.noSystemFonts()); M.updatePrefs({ subNoSystemFonts: false });
  ok('the open options at the defaults: provider auto (both platforms)', M.E.fontOpenOptions('Inter', '/d')['sub-font-provider'] === 'auto');
  const o = M.E.fontOpenOptions('Inter', '/d', false, true); const o2 = M.E.fontOpenOptions('Inter', '/d', false, false);
  ok('mpv at the open: font provider none with the rule on, auto with it off', o['sub-font-provider'] === 'none' && o2['sub-font-provider'] === 'auto', { o, o2 });
  const w = M.E.fontChangeWrites('Inter', '/d', false, true);
  ok('mpv on a change: the provider written before the renderer is rebuilt (the folder last)', w.findIndex((x) => x[0] === 'sub-font-provider') >= 0 && w[w.length - 1][0] === 'sub-fonts-dir', w);
  const java = fs.readFileSync(path.join(__dirname, '..', 'native', 'android', 'KtMpv.java'), 'utf8');
  ok('KtMpv.java: complex shaping set when mpv is made, the provider among the open options', /"sub-ass-shaper", "complex"/.test(java) && /\{ "sub-font-provider", "auto" \}/.test(java));
  ok('KtMpv.java: the defaults when mpv is made — provider auto, plain size 32, margin 12', /setOptionString\("sub-font-provider", "auto"\); MPVLib\.setOptionString\("sub-font-size", "32"\); MPVLib\.setOptionString\("sub-margin-y", "12"\)/.test(java));
  const rs2 = fs.readFileSync(path.join(__dirname, '..', 'desktop-tauri', 'src-tauri', 'src', 'mpvwin', 'imp.rs'), 'utf8');
  ok('imp.rs (a computer): the same defaults at init — provider auto, plain size 32, margin 12', /set_property\("sub-font-provider", "auto"\)/.test(rs2) && /set_property\("sub-font-size", "32"\)/.test(rs2) && /set_property\("sub-margin-y", "12"\)/.test(rs2) && !/"sub-font-provider", "none"/.test(rs2));
  console.log(fails ? `${fails} FAILED, ${passes} passed` : `all passed (${passes})`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
