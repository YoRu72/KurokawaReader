// node tests/fontsteps.cjs — a styled subtitle's fonts, the four cases, on a stubbed phone (no network, made-up names):
// 1. installed on the device (the phone's system fonts, listed by the plugin) → found, never asked online;
// 2. in the phone's fonts directory (the folder the user picked, copied for mpv) → found, never asked online;
// 3. embedded in the subtitle itself ([Fonts], UU-encoded as libass reads it) → decoded byte for byte, found as the
//    file's own, never asked online — and not put in mpv's folder again (libass reads them from the file);
// 4. none of those → reported missing, and only it is asked of the online sources.
// Both detectors are checked: the player's (fontSources.resolveFor) and the download prefetch's (normalise.missingFor).
// And the user's own subtitle font never replaces a styled file's fonts unless «In styled subtitles too» is on.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
const load = async (entry, stubs = {}) => {
  const out = await esbuild.build({ entryPoints: [path.join(__dirname, '..', entry)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'dataurl', '.ttf': 'dataurl', '.otf': 'dataurl' },
    plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, (a) => (Object.prototype.hasOwnProperty.call(stubs, a.path) ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } }] });
  const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports;
};
/** A made-up font: a name table (IDs 1, 4, 6) and nothing else needed here. */
const nameFont = (family) => {
  const recs = [[1, family], [4, `${family} Regular`], [6, family.replace(/\s+/g, '')]]; const strs = recs.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameT = Buffer.alloc(6 + recs.length * 12 + strs.reduce((a, s) => a + s.length, 0)); nameT.writeUInt16BE(recs.length, 2); nameT.writeUInt16BE(6 + recs.length * 12, 4); let off = 0;
  recs.forEach(([id], i) => { const r = 6 + i * 12; nameT.writeUInt16BE(3, r); nameT.writeUInt16BE(1, r + 2); nameT.writeUInt16BE(0x409, r + 4); nameT.writeUInt16BE(id, r + 6); nameT.writeUInt16BE(strs[i].length, r + 8); nameT.writeUInt16BE(off, r + 10); strs[i].copy(nameT, 6 + recs.length * 12 + off); off += strs[i].length; });
  const head = Buffer.alloc(12); head.writeUInt32BE(0x00010000, 0); head.writeUInt16BE(1, 4);
  const dir = Buffer.alloc(16); dir.write('name', 0); dir.writeUInt32BE(28, 8); dir.writeUInt32BE(nameT.length, 12);
  return new Uint8Array(Buffer.concat([head, dir, nameT, Buffer.from([1, 2, 3])]));   // (an odd tail: the last UU group short)
};
/** UU-encoded as a subtitle's [Fonts] part carries it (6 bits a character, +33; lines of 80). */
const uuencode = (b) => { let s = ''; let i = 0; for (; i + 3 <= b.length; i += 3) { const x = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2]; s += String.fromCharCode(((x >> 18) & 63) + 33, ((x >> 12) & 63) + 33, ((x >> 6) & 63) + 33, (x & 63) + 33); }
  if (b.length - i === 1) { const x = b[i] << 16; s += String.fromCharCode(((x >> 18) & 63) + 33, ((x >> 12) & 63) + 33); } else if (b.length - i === 2) { const x = (b[i] << 16) | (b[i + 1] << 8); s += String.fromCharCode(((x >> 18) & 63) + 33, ((x >> 12) & 63) + 33, ((x >> 6) & 63) + 33); }
  return s.match(/.{1,80}/g).join('\n'); };

const INSTALLED = 'Made Up Installed Sans', FOLDER = 'Made Up Folder Naskh', EMBEDDED = 'Made Up Embedded Kufi', NOWHERE = 'Made Up Nowhere Serif';
const disk = new Map([['/system/fonts/MadeUpInstalled.ttf', nameFont(INSTALLED)], ['/data/subfonts/folder.ttf', nameFont(FOLDER)]]);
const emb = nameFont(EMBEDDED);
const ass = `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: A,${INSTALLED},40\nStyle: B,${FOLDER},40\nStyle: C,${EMBEDDED},40\nStyle: D,${NOWHERE},40\n\n[Fonts]\nfontname: kufi_0.ttf\n${uuencode(emb)}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:05.00,A,,0,0,0,,Hello\n`;
let prefs = {}; let asked = 0;
const STUB = {
  '../db': `const meta = { 'fonts:dir2': { dir: '/data/subfonts', files: [{ path: '/data/subfonts/folder.ttf', size: 10, mtime: 1, families: ['${FOLDER}'] }] } };
    module.exports = { db: { getMeta: async (k) => meta[k] ?? null, setMeta: async (k, v) => { meta[k] = v; }, getFile: async () => null, deleteMeta: async () => undefined }, uid: () => 'x' };`,
  '../settings': `module.exports = { getSettings: () => ({ playerFontsDir: '/data/subfonts' }) };`,
  './files': `module.exports = { readLocal: async (p) => globalThis.__disk.get(p) ?? null, localFileUrl: async () => null };`,
  './prefs': `module.exports = { getPrefs: () => globalThis.__prefs(), updatePrefs: () => undefined };`,
  '../prefs': `module.exports = { getPrefs: () => globalThis.__prefs(), updatePrefs: () => undefined };`,
  '../native': `module.exports = { ktPlugin: () => ({ systemFonts: async () => { globalThis.__asked(); return { fonts: [{ path: '/system/fonts/MadeUpInstalled.ttf', size: 10, mtime: 1, families: ['${INSTALLED}'] }] }; }, listDir: async () => ({ entries: [] }) }) };`,
};
globalThis.__disk = disk; globalThis.__prefs = () => prefs; globalThis.__asked = () => { asked++; };
global.window = { addEventListener() {}, dispatchEvent() {} }; global.document = { baseURI: 'http://x/' };

(async () => {
  const A = await load('src/player/assFonts.ts');
  const got = A.assSectionFonts(ass);
  ok('3. [Fonts]: the embedded font decoded byte for byte (an odd-length tail too)', got.length === 1 && got[0].name === 'kufi_0.ttf' && Buffer.from(got[0].bytes).equals(Buffer.from(emb)), got.map((x) => [x.name, x.bytes.length, emb.length]));
  ok('3. [Fonts]: none in a file without the part', A.assSectionFonts(ass.replace(/\[Fonts\][\s\S]*?\n\n/, '')).length === 0);

  const FS = await load('src/player/fontSources.ts', STUB);
  const { report, files } = await FS.resolveFor(ass, {});
  const kind = (f) => report.found[f.toLowerCase()]?.kind;
  ok(`1. installed on the phone: found as the device's own (${kind(INSTALLED)})`, kind(INSTALLED) === 'computer' && asked === 1, report);
  ok(`2. the phone's fonts directory: found there (${kind(FOLDER)})`, kind(FOLDER) === 'folder', report);
  ok(`3. embedded in the subtitle: found as the file's own (${kind(EMBEDDED)}), its bytes readable by its reference`, kind(EMBEDDED) === 'file' && Buffer.from(await FS.fontBytes(report.found[EMBEDDED.toLowerCase()].refs[0])).equals(Buffer.from(emb)), report);
  ok('4. found nowhere: the only one reported missing (so the only one asked online)', JSON.stringify(report.missing) === JSON.stringify([NOWHERE]), report.missing);
  ok('3. the embedded font is not put in mpv\'s folder again (its reference is the subtitle\'s own)', report.found[EMBEDDED.toLowerCase()].refs.every((r) => r.startsWith('assfont:')) && files.some((f) => f.ref.startsWith('assfont:')));

  // (The download prefetch's detector.)
  const N = await load('src/player/fontNet/normalise.ts', STUB);
  const miss = await N.missingFor(ass);
  ok(`download prefetch: only the family found nowhere asked (${miss.join(', ')})`, JSON.stringify(miss) === JSON.stringify([NOWHERE]), miss);

  // («Never use system fonts» on: then an installed font is not counted — libass's system provider is off too.)
  prefs = { subNoSystemFonts: true }; const FS2 = await load('src/player/fontSources.ts', STUB); const r2 = (await FS2.resolveFor(ass, {})).report;
  ok('1. with «Never use system fonts» on, the installed one counts as missing (mpv\'s font provider is then none)', r2.missing.includes(INSTALLED) && !r2.missing.includes(FOLDER) && !r2.missing.includes(EMBEDDED), r2.missing);
  prefs = {};

  // (The user's own font never takes a styled file's fonts unless asked.)
  const E = await load('src/player/subEngine.ts');
  const o1 = E.fontOpenOptions('My Own Font', '/data/subfonts', false, false); const o2 = E.fontOpenOptions('My Own Font', '/data/subfonts', true, false);
  ok('styled file: no FontName override, system font provider on (installed fonts drawn as the file says)', !/FontName/.test(o1['sub-ass-style-overrides']) && o1['sub-font-provider'] === 'auto' && o1['sub-fonts-dir'] === '/data/subfonts', o1);
  ok('«In styled subtitles too» on: only then every style takes the user\'s font', /FontName=My Own Font/.test(o2['sub-ass-style-overrides']), o2);

  console.log(`fontsteps: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
