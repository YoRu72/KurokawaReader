// node tests/fontresolve.cjs: the one subtitle-font resolver (PL1) — the order of the places (the video's own fonts,
// beside it, the reader's folder, the computer's installed fonts, the app's), exact matching on family / full /
// PostScript names, the regular face first, and the rule that a name found nowhere is REPORTED and drawn in the
// default font (never a «closest» font picked silently). Then the folder index: kept by path, size and time (a file
// read again only when it changed), a cancelled scan saves nothing, PostScript names read from a font's name table.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const load = async (entry, stubs = {}) => {
  const out = await esbuild.build({ entryPoints: [path.join(__dirname, '..', entry)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'dataurl', '.ttf': 'dataurl' },
    plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, (a) => { const k = Object.keys(stubs).find((s) => a.path === s); return k ? { path: k, namespace: 'stub' } : undefined; }); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } }] });
  const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports;
};
(async () => {
const R = await load('src/player/fontResolve.ts');
const { resolveFonts, DEFAULT_SUB_FONT, reportParts } = R;
ok('the default subtitle font is the app\'s Uthman', DEFAULT_SUB_FONT === 'KFGQPC Uthman Taha Naskh');

// (A fake «installed» list: the same family in several places; the first place in the order wins.)
const files = [
  { kind: 'computer', names: ['Arial', 'Arial Regular', 'ArialMT'], ref: 'C:/Windows/Fonts/arial.ttf' },
  { kind: 'computer', names: ['Arial', 'Arial Bold', 'Arial-BoldMT'], ref: 'C:/Windows/Fonts/arialbd.ttf' },
  { kind: 'file', names: ['Arial', 'Arial Bold', 'Arial-BoldMT'], ref: 'url:blob:attached-bold' },
  { kind: 'file', names: ['Arial', 'Arial Regular', 'ArialMT'], ref: 'url:blob:attached' },
  { kind: 'folder', names: ['Sample Naskh', 'Sample Naskh Regular', 'SampleNaskh-Regular'], ref: '/fonts/naskh.ttf' },
  { kind: 'computer', names: ['Sample Naskh'], ref: 'C:/Users/u/AppData/Local/Microsoft/Windows/Fonts/naskh.ttf' },
  { kind: 'beside', names: ['Sign Face'], ref: '/show/fonts/sign.otf' },
  { kind: 'computer', names: ['Segoe UI', 'Segoe UI Regular', 'SegoeUI'], ref: 'C:/Windows/Fonts/segoeui.ttf' },
  { kind: 'bundled', names: [DEFAULT_SUB_FONT, 'KT Uthman'], ref: 'bundled:uthman' },
];
const r = resolveFonts(['Arial', 'sample naskh', '@Sign Face', 'SegoeUI', 'Made Up Display', 'KT Uthman', 'arial'], files);
ok('the video\'s own font comes before the computer\'s', r.found.arial.kind === 'file');
ok('within a family the regular face first, the bold one kept too', JSON.stringify(r.found.arial.refs) === JSON.stringify(['url:blob:attached', 'url:blob:attached-bold']), r.found.arial.refs);
ok('the reader\'s folder before the computer', r.found['sample naskh'].kind === 'folder');
ok('a vertical «@» name found by its family; beside the video', r.found['sign face'].kind === 'beside');
ok('a PostScript name matched exactly (installed fonts)', r.found.segoeui.kind === 'computer' && r.found.segoeui.refs[0].endsWith('segoeui.ttf'));
ok('the app\'s font by its alias', r.found['kt uthman'].kind === 'bundled');
ok('an unknown name is REPORTED missing (no closest guess)', r.missing.length === 1 && r.missing[0] === 'Made Up Display', r.missing);
ok('no near match: «Arial Narrow» is not «Arial»', resolveFonts(['Arial Narrow'], files).missing[0] === 'Arial Narrow');
ok('no near match: «Segoe» is not «Segoe UI»', resolveFonts(['Segoe'], files).missing.length === 1);
ok('a name asked twice counted once', r.counts.file === 1);
ok('the counts by place', r.counts.file === 1 && r.counts.folder === 1 && r.counts.beside === 1 && r.counts.computer === 1 && r.counts.bundled === 1, r.counts);
const parts = reportParts(r);
ok('the sheet line\'s parts in order, the missing names last', parts.map((x) => x.kind).join(',') === 'file,beside,folder,computer,bundled,missing' && parts.at(-1).names[0] === 'Made Up Display', parts);
ok('nothing asked: nothing found, nothing missing', Object.keys(resolveFonts([], files).found).length === 0 && resolveFonts([], files).missing.length === 0);

// ---- the folder index (fonts.ts) with a fake folder and a fake store ----
const store = new Map(); const disk = new Map(); let reads = 0;
const stubs = {
  '../db': `const m = globalThis.__store; module.exports = { db: { getMeta: async (k) => m.get(k), setMeta: async (k, v) => { m.set(k, v); }, deleteMeta: async (k) => { m.delete(k); }, getFile: async () => null, putFile: async () => {}, deleteFile: async () => {} }, uid: () => 'id' };`,
  '../settings': `module.exports = { getSettings: () => ({ playerFontsDir: '/f' }) };`,
  './files': `module.exports = { readLocal: async (p) => { globalThis.__reads++; return globalThis.__disk.get(p)?.bytes ?? null; } };`,
};
globalThis.__store = store; globalThis.__disk = disk; globalThis.__reads = 0;
// (A font with a «name» table: family, full name, PostScript name.)
const nameFont = (names) => {
  const enc = (s) => Buffer.from([...s].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255]));
  const recs = []; const strs = []; let off = 0;
  for (const [nid, s] of names) { const b = enc(s); recs.push([3, 1, 0x409, nid, b.length, off]); strs.push(b); off += b.length; }
  const nameT = Buffer.concat([Buffer.from([0, 0, 0, recs.length, 0, 6 + recs.length * 12]), ...recs.map((r) => Buffer.from(r.flatMap((v) => [v >> 8, v & 255]))), ...strs]);
  const head = Buffer.alloc(12); head.writeUInt32BE(0x00010000, 0); head.writeUInt16BE(1, 4);
  const dir = Buffer.alloc(16); dir.write('name', 0); dir.writeUInt32BE(28, 8); dir.writeUInt32BE(nameT.length, 12);
  return new Uint8Array(Buffer.concat([head, dir, nameT]));
};
global.window = { kurokawaTools: { listDir: async (p) => ({ entries: [...disk.entries()].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ name: k.split('/').pop(), path: k, dir: false, size: v.size, mtime: v.mtime })).concat(p === '/f' ? [{ name: 'sub', path: '/f/sub', dir: true, size: 0, mtime: 0 }] : []) }) } };
disk.set('/f/a.ttf', { bytes: nameFont([[1, 'Alpha Sans'], [4, 'Alpha Sans Regular'], [6, 'AlphaSans-Regular']]), size: 100, mtime: 1 });
disk.set('/f/sub/b.otf', { bytes: nameFont([[1, 'Beta Serif']]), size: 200, mtime: 1 });
disk.set('/f/sub/pack.zip', { bytes: new Uint8Array(4), size: 4, mtime: 1 });
const F = await load('src/player/fonts.ts', stubs);
  let seen = []; const ix = await F.folderFonts('/f', (d, t) => seen.push(`${d}/${t}`));
  ok('the folder and its sub-folder walked; archives not taken', ix.length === 2 && ix.some((x) => x.path === '/f/sub/b.otf'), ix.map((x) => x.path));
  ok('names from the name table: family, full and PostScript', JSON.stringify(ix.find((x) => x.path === '/f/a.ttf').families) === JSON.stringify(['Alpha Sans', 'Alpha Sans Regular', 'AlphaSans-Regular']), ix[0].families);
  ok('progress told as it goes', seen.join(' ') === '1/2 2/2', seen);
  globalThis.__reads = 0; await F.folderFonts('/f');
  ok('asked again: nothing re-read (path, size and time the same)', globalThis.__reads === 0, globalThis.__reads);
  ok('the listing unchanged: no rescan needed', (await F.folderChanged('/f')) === false);
  disk.set('/f/a.ttf', { bytes: nameFont([[1, 'Alpha Sans Two']]), size: 120, mtime: 2 });
  ok('a file changed: the listing compare sees it', (await F.folderChanged('/f')) === true);
  globalThis.__reads = 0; const ix2 = await F.folderFonts('/f');
  ok('only the changed file read again', globalThis.__reads === 1 && ix2.find((x) => x.path === '/f/a.ttf').families[0] === 'Alpha Sans Two', globalThis.__reads);
  // (A big folder: cancelled half-way — an error, and the index kept is the last whole one.)
  for (let i = 0; i < 60; i++) disk.set(`/f/many${i}.ttf`, { bytes: nameFont([[1, `Many ${i}`]]), size: 10 + i, mtime: 1 });
  const ctl = new AbortController(); let n = 0;
  const err = await F.folderFonts('/f', () => { if (++n === 20) ctl.abort(); }, undefined, ctl.signal).then(() => null, (e) => e);
  ok('a scan cancelled stops with an AbortError', err && err.name === 'AbortError', err && err.name);
  ok('…and the index kept is untouched', (await F.folderIndex('/f')).length === 2);
  const all = await F.folderFonts('/f'); ok('scanned whole afterwards', all.length === 62, all.length);
  await F.forgetFolderIndex(); ok('forgotten: no index', (await F.folderIndex('/f')) === null);
  ok('fonts.ts familyNames reads the PostScript name (id 6)', F.familyNames(nameFont([[6, 'Only-PS']])).includes('Only-PS'));

  // (PERF1: the default font as a FILE for mpv and ffmpeg/libass — a plain TrueType copy of the bundled woff2, whose
  // FreeType may not read WOFF2. Same face: same glyph count; the family the resolver asks for in its name table.)
  const fdir = path.join(__dirname, '..', 'src/assets/fonts'); const ttf = fs.readFileSync(path.join(fdir, 'UthmanTN1.ttf')); const w2 = fs.readFileSync(path.join(fdir, 'UthmanTN1.woff2'));
  ok('the default font file is TrueType (00 01 00 00), not WOFF/WOFF2', ttf.readUInt32BE(0) === 0x00010000 && !['wOFF', 'wOF2'].includes(ttf.subarray(0, 4).toString('latin1')));
  ok('its name table names the default family exactly', F.familyNames(new Uint8Array(ttf)).includes(DEFAULT_SUB_FONT), F.familyNames(new Uint8Array(ttf)));
  const numGlyphsTtf = (() => { const n = ttf.readUInt16BE(4); for (let i = 0; i < n; i++) { const o = 12 + i * 16; if (ttf.subarray(o, o + 4).toString('latin1') === 'maxp') return ttf.readUInt16BE(ttf.readUInt32BE(o + 8) + 4); } return -1; })();
  const numGlyphsW2 = (() => { // WOFF2: the table directory, then one brotli stream; maxp is never transformed.
    const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];
    const n = w2.readUInt16BE(12); let o = 48; const b128 = () => { let v = 0; for (let k = 0; k < 5; k++) { const c = w2[o++]; v = v * 128 + (c & 127); if (!(c & 128)) break; } return v; };
    let at = 0; let found = -1;
    for (let i = 0; i < n; i++) { const fl = w2[o++]; let tag = KNOWN[fl & 63]; if ((fl & 63) === 63) { tag = w2.subarray(o, o + 4).toString('latin1'); o += 4; } const len = b128(); const tv = (fl >> 6) & 3; const tlen = ((tag === 'glyf' || tag === 'loca') ? tv === 0 : tv !== 0) ? b128() : len; if (tag === 'maxp') found = at; at += tlen; }
    const data = require('node:zlib').brotliDecompressSync(w2.subarray(o, o + w2.readUInt32BE(20))); return found < 0 ? -1 : data.readUInt16BE(found + 4); })();
  ok('the TrueType copy is the same face as the woff2 (glyph count)', numGlyphsTtf > 0 && numGlyphsTtf === numGlyphsW2, { numGlyphsTtf, numGlyphsW2 });
  ok('size of the TrueType copy stays small (< 200 KB)', ttf.length < 200 * 1024, ttf.length);
  // (What the engines are handed: mpv on a phone gets it through fontsPut; the libass routes through fontBytes.)
  globalThis.document = { baseURI: 'http://kt.local/' };
  const realFetch = globalThis.fetch; globalThis.fetch = (u, x) => (String(u).startsWith('data:') ? realFetch(u, x) : Promise.reject(new Error('no network')));
  const put = []; const st = { subFont: '', subFontAss: false };
  const SF = await load('src/player/subFont.ts', {
    '../ui/dom': 'module.exports = { h: () => ({}), icon: () => ({}), iconButton: () => ({}), openSheet: () => ({}), toast: () => {} };',
    '../i18n': 'module.exports = { t: (k) => k, localDigits: (x) => String(x), formatBytes: (n) => String(n) };',
    '../native': `module.exports = { ktPlugin: () => ({ fontsPut: async (o) => { globalThis.__put.push(o); return { path: '/data/subfonts/kt-' + o.name, dir: '/data/subfonts' }; } }) };`,
    './prefs': 'module.exports = { getPrefs: () => globalThis.__st, updatePrefs: () => {} };',
    '../db': 'module.exports = { db: { getFile: async () => null, all: async () => [] } };',
    '../settings': 'module.exports = { getSettings: () => ({}) };',
    './files': 'module.exports = { readLocal: async () => null };',
  });
  globalThis.__put = put; globalThis.__st = st;
  // (PLY2: the folder and the family go in mpv's OPEN options — mpvOpenFonts —; a change while playing writes the family and
  // rebuilds the renderer — mpvFontChanged —, the folder written in its other spelling.)
  const set = await SF.mpvOpenFonts(); const live = []; await SF.mpvFontChanged((k, v) => { live.push([k, v]); });
  ok('mpv on a phone, a change while playing: the family, then the folder in its other spelling (renderer rebuilt)', live.some((x) => x[0] === 'sub-font' && x[1] === DEFAULT_SUB_FONT) && live.some((x) => x[0] === 'sub-fonts-dir' && x[1] === '/data/subfonts/'), live);
  const ub = put[0] ? Buffer.from(put[0].b64, 'base64') : Buffer.alloc(0);
  ok('mpv on a phone: sub-font is the default family, its folder given', set['sub-font'] === DEFAULT_SUB_FONT && set['sub-fonts-dir'] === '/data/subfonts', set);
  ok('mpv on a phone: the file put in its folder is TrueType (.ttf, not WOFF/WOFF2) and the bundled face', !!put[0] && /\.ttf$/.test(put[0].name) && ub.readUInt32BE(0) === 0x00010000 && ub.equals(ttf), put[0] && [put[0].name, ub.subarray(0, 4).toString('hex')]);
  const FSm = await load('src/player/fontSources.ts', { '../db': 'module.exports = { db: { getFile: async () => null } };', '../settings': 'module.exports = { getSettings: () => ({}) };', './files': 'module.exports = { readLocal: async () => null };' });
  const fb = Buffer.from(await FSm.fontBytes(FSm.BUNDLED_REF));
  ok('ffmpeg/libass routes (clips, Capture, saved frames): the default font\'s bytes are the TrueType copy', fb.equals(ttf) && /\.ttf$/.test(FSm.BUNDLED_FILE));
  globalThis.fetch = realFetch;
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
