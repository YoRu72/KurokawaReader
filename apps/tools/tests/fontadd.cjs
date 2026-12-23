// node tests/fontadd.cjs: the guards of «add a font file» (src/player/fontAdd.ts, after REX-Player's FontImporter.kt)
// and the sweep of a removed font's copies in mpv's fonts folder (fonts.ts removeFont → subFont.ts mpvFontRemove →
// the phone's fontsRemove / the computer's mpvFontRemove). 1: a file that is not a font is not stored and the rest of
// the batch goes on; 2: a file and a batch are bounded; 3: the same content is «already there», the same name with
// other content gets «Name (1).ttf» (mpv's copy cannot clobber the other's; the app's own names are never taken);
// 4: a font removed takes its own copies with it, never another font's, and only when removed for good (Undo kept).
// Made-up font bytes only; no browser, no network.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const load = async (entry, stubs = {}) => {
  const out = await esbuild.build({ entryPoints: [path.join(__dirname, '..', entry)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'dataurl', '.ttf': 'dataurl', '.otf': 'dataurl' },
    plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, (a) => { const k = Object.keys(stubs).find((s) => a.path === s); return k ? { path: k, namespace: 'stub' } : undefined; }); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } }] });
  const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports;
};

/** A made-up TrueType file: a table directory with a «name» table (family name ID 1, Windows UTF-16) and a dummy
 *  «head»; `pad` bytes after (to tell contents apart). */
function mkFont(family, pad = 0, opts = {}) {
  const str = Buffer.from(family, 'utf16le').swap16(); const nameLen = 6 + 12 + str.length; const tables = opts.noName ? [['head', 8]] : [['head', 8], ['name', nameLen]];
  const dirLen = 12 + tables.length * 16; let off = dirLen; const recs = tables.map(([t, l]) => { const r = [t, off, l]; off += l + ((4 - (l % 4)) % 4); return r; });
  const b = Buffer.alloc(off + pad); b.writeUInt32BE(0x00010000, 0); b.writeUInt16BE(tables.length, 4);
  recs.forEach(([t, o, l], i) => { const r = 12 + i * 16; b.write(t, r, 'latin1'); b.writeUInt32BE(o, r + 8); b.writeUInt32BE(opts.badLen && t === 'head' ? 1 << 30 : l, r + 12); });
  const nm = recs.find((r) => r[0] === 'name'); if (nm) { const o = nm[1]; b.writeUInt16BE(0, o); b.writeUInt16BE(1, o + 2); b.writeUInt16BE(18, o + 4); b.writeUInt16BE(3, o + 6); b.writeUInt16BE(1, o + 8); b.writeUInt16BE(0x409, o + 10); b.writeUInt16BE(1, o + 12); b.writeUInt16BE(str.length, o + 14); b.writeUInt16BE(0, o + 16); str.copy(b, o + 18); }
  for (let i = 0; i < pad; i++) b[off + i] = (i * 7 + family.length) & 0xff;
  return new Uint8Array(b);
}
/** A collection holding the given fonts (their offsets moved into it). */
function mkTtc(fonts) {
  const head = 12 + fonts.length * 4; const total = head + fonts.reduce((s, f) => s + f.length, 0); const b = Buffer.alloc(total); b.write('ttcf', 0, 'latin1'); b.writeUInt32BE(0x00010000, 4); b.writeUInt32BE(fonts.length, 8);
  let at = head; fonts.forEach((f, i) => { b.writeUInt32BE(at, 12 + i * 4); Buffer.from(f).copy(b, at); const n = b.readUInt16BE(at + 4); for (let k = 0; k < n; k++) { const r = at + 12 + k * 16 + 8; b.writeUInt32BE(b.readUInt32BE(r) + at, r); } at += f.length; });
  return new Uint8Array(b);
}
const woff = (len, tag = 'wOFF', claim = len) => { const b = Buffer.alloc(len); b.write(tag, 0, 'latin1'); b.writeUInt32BE(claim, 8); b.writeUInt16BE(1, 12); return new Uint8Array(b); };
const file = (name, bytes, size = bytes.length) => ({ name, size, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });

(async () => {
  const A = await load('src/player/fontAdd.ts');
  // ---------- 1: what is a font
  const a = mkFont('Made Up Sans'); const F = await load('src/player/fonts.ts', { '../db': 'module.exports={db:{},uid:()=>"x"}', '../settings': 'module.exports={getSettings:()=>({})}', './files': 'module.exports={readLocal:async()=>null}', './prefs': 'module.exports={getPrefs:()=>({}),updatePrefs(){}}', './fontResolve': 'module.exports={PLACEHOLDER_AR:[]}' });
  ok('a made-up TrueType font passes, its family read', A.isFontBytes(a) && F.familyNames(a)[0] === 'Made Up Sans', F.familyNames(a));
  ok('a collection of two fonts passes', A.isFontBytes(mkTtc([mkFont('One'), mkFont('Two')])));
  ok('a collection with a broken member is refused', !A.isFontBytes(mkTtc([mkFont('One'), mkFont('Two', 0, { badLen: true })])));
  ok('WOFF / WOFF2 whose header gives the file\'s length pass', A.isFontBytes(woff(64)) && A.isFontBytes(woff(64, 'wOF2')));
  ok('WOFF whose length is not the file\'s is refused', !A.isFontBytes(woff(64, 'wOFF', 4096)));
  ok('a PNG named .ttf is refused', !A.isFontBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82])));
  ok('text, a cut file, a table past the end, no «name» table: refused', !A.isFontBytes(new TextEncoder().encode('hello, this is not a font at all')) && !A.isFontBytes(a.subarray(0, 40)) && !A.isFontBytes(mkFont('X', 0, { badLen: true })) && !A.isFontBytes(mkFont('X', 0, { noName: true })));

  // ---------- a library in memory
  const store = new Map(); let n = 0; const lib = [];
  const io = { bytesOf: async (id) => store.get(id) ?? null, save: async (id, b) => { store.set(id, b); }, newId: () => `id${++n}`, families: (b, nm) => { const f = F.familyNames(b); return f.length ? f : [nm]; } };
  const junk = new TextEncoder().encode('<html>not a font</html>');
  let r = await A.addFontFiles([file('Made Up.ttf', a), file('junk.ttf', junk), file('notes.txt', a), file('Other.otf', mkFont('Other Face'))], lib, io);
  ok('1: a batch goes on past a file that is not a font', r.added.map((x) => x.file).join('|') === 'Made Up.ttf|Other.otf' && r.notFont.join('|') === 'junk.ttf|notes.txt', r);
  ok('1: the refused file is not stored', store.size === 2 && lib.length === 2);

  // ---------- 2: bounds
  ok('2: the caps are REX\'s doubled (128 MB a file, 512 MB a batch)', A.FONT_FILE_MAX === 128 * 1048576 && A.FONT_BATCH_MAX === 512 * 1048576);
  r = await A.addFontFiles([file('Huge.ttf', mkFont('Huge'), A.FONT_FILE_MAX + 1)], lib, io);
  ok('2: a file over the cap is refused by its size, before it is read', r.tooBig[0] === 'Huge.ttf' && !r.added.length);
  const big = (fam) => mkFont(fam, 3000); const small = { file: 4000, batch: 7000 };
  r = await A.addFontFiles([file('B1.ttf', big('B1')), file('B2.ttf', big('B2')), file('B3.ttf', big('B3')), file('Made Up.ttf', a), file('Tiny.ttf', mkFont('Tiny'))], lib, io, small);
  ok('2: a batch stops storing new fonts past its room; one already here costs nothing; a smaller one still fits', r.added.map((x) => x.file).join('|') === 'B1.ttf|B2.ttf|Tiny.ttf' && r.batchFull.join('|') === 'B3.ttf' && r.present.join('|') === 'Made Up.ttf', r);
  ok('2: a file over a (small) per-file cap is too big', (await A.addFontFiles([file('C.ttf', mkFont('C', 5000))], lib, io, small)).tooBig[0] === 'C.ttf');

  // ---------- 3: names
  const before = lib.length;
  r = await A.addFontFiles([file('Made Up.ttf', a)], lib, io);
  ok('3: the same content again is «already there» — nothing stored', r.present[0] === 'Made Up.ttf' && !r.added.length && lib.length === before);
  r = await A.addFontFiles([file('Renamed copy.ttf', a)], lib, io);
  ok('3: the same content under another name is «already there» too', r.present[0] === 'Renamed copy.ttf' && !r.added.length);
  r = await A.addFontFiles([file('Made Up.ttf', mkFont('Made Up Sans', 40)), file('Made Up.ttf', mkFont('Made Up Sans', 80))], lib, io);
  ok('3: the same name with other content gets a free name: «Made Up (1).ttf», then «(2)»', r.added.map((x) => x.file).join('|') === 'Made Up (1).ttf|Made Up (2).ttf' && r.renamed[0].to === 'Made Up (1).ttf', r.added.map((x) => x.file));
  const first = lib.find((x) => x.file === 'Made Up.ttf'); ok('3: the first font is untouched (its bytes and name)', first && A.sameBytes(store.get(first.id), a));
  r = await A.addFontFiles([file('Made_Up.ttf', mkFont('Made Up Sans', 120))], lib, io);
  ok('3: a name that mpv\'s copy would share («Made Up» / «Made_Up», and their «(1)», «(2)») is not taken', r.added[0].file === 'Made_Up (3).ttf', r.added.map((x) => x.file));
  const mpvNames = lib.map((x) => A.mpvName(x.file).toLowerCase()); ok('3: every font of the app\'s has its own copy name in mpv\'s folder', new Set(mpvNames).size === mpvNames.length, mpvNames);
  r = await A.addFontFiles([file('uthman.ttf', mkFont('Not Uthman')), file('NotoSansJP-Regular.otf', mkFont('Not Noto')), file('kt-set-1-0a0b0c0d.ttf', mkFont('Not A Set'))], lib, io);
  ok('3: the names the app writes itself (its Uthman, the seeded fonts, a set\'s file) are never taken', r.added.map((x) => x.file).join('|') === 'uthman (1).ttf|NotoSansJP-Regular (1).otf|kt-set-1-0a0b0c0d (1).ttf', r.added.map((x) => x.file));
  ok('3: freeName gives up after 99', A.freeName('Z.ttf', ['Z.ttf', ...Array.from({ length: 99 }, (_, i) => `Z (${i + 1}).ttf`)]) === null);

  // ---------- 4: removal sweeps mpv's copies
  const rm = [];
  const Fs = await load('src/player/fonts.ts', {
    '../db': `let n=0;const f=new Map(),m=new Map();module.exports={uid:()=>'f'+(++n),db:{getMeta:async(k)=>m.get(k),setMeta:async(k,v)=>{m.set(k,JSON.parse(JSON.stringify(v)))},getFile:async(k)=>f.get(k),putFile:async(k,b)=>{f.set(k,b)},deleteFile:async(k)=>{f.delete(k)},deleteMeta:async(k)=>{m.delete(k)}}}`,
    '../settings': 'module.exports={getSettings:()=>({})}', './files': 'module.exports={readLocal:async()=>null}', './prefs': 'module.exports={getPrefs:()=>({subFont:""}),updatePrefs(){}}', './fontResolve': 'module.exports={PLACEHOLDER_AR:[]}',
    './subFont': 'module.exports={mpvFontRemove:async(...a)=>{globalThis.__rm.push(a)}}',
    '../ui/undo': 'module.exports={offerUndo:(msg,undo,redo,o)=>{globalThis.__undo={undo,redo,commit:o.commit}}}', '../i18n': 'module.exports={t:(k)=>k,localDigits:String}',
  });
  globalThis.__rm = rm;
  const f1 = new File([mkFont('Mine')], 'Mine.ttf'); const f2 = new File([mkFont('Mine', 64)], 'Mine.ttf');
  const rep = await Fs.addFontsReport([f1, f2, new File([junk], 'junk.ttf')]);
  ok('4: added through fonts.ts: the second «Mine.ttf» kept as «Mine (1).ttf», junk refused', rep.added.map((x) => x.file).join('|') === 'Mine.ttf|Mine (1).ttf' && rep.notFont[0] === 'junk.ttf', rep);
  const [m1, m2] = rep.added;
  await Fs.removeFontWithUndo(m1, () => undefined);
  ok('4: removed with Undo: nothing swept while Undo is offered', rm.length === 0 && (await Fs.library()).length === 1);
  globalThis.__undo.undo(); ok('4: Undo: the font back, mpv\'s copy never touched', rm.length === 0 && (await Fs.library()).length === 2);
  globalThis.__undo.redo(); await globalThis.__undo.commit();
  ok('4: removed for good: its copy (and only its) swept', rm.length === 1 && rm[0][0] === m1.id && rm[0][1] === 'Mine.ttf' && rm[0][2][0] === 'Mine' && rm[0][3].length === 0, rm);
  ok('4: the other «Mine» stays', (await Fs.library()).map((x) => x.file).join('|') === 'Mine (1).ttf');
  await Fs.removeFont(m2.id); ok('4: its copy is «Mine__1_.ttf» as mpv\'s folder names it', rm[1][1] === 'Mine__1_.ttf', rm[1]);
  ok('4: the last font of the family «Mine» removed: its font sets swept too', JSON.stringify(rm[1][3]) === '["Mine"]', rm[1]);

  // (Two fonts of the same name added before this guard: removing one leaves the shared copy.)
  const legacy = [{ id: 'L1', file: 'Old.ttf', families: ['Old'], size: 10 }, { id: 'L2', file: 'Old.ttf', families: ['Old'], size: 12 }];
  const Fl = await load('src/player/fonts.ts', { '../db': `const m=new Map([['fonts:library',${JSON.stringify(legacy)}]]);module.exports={uid:()=>'z',db:{getMeta:async(k)=>m.get(k),setMeta:async(k,v)=>{m.set(k,v)},deleteFile:async()=>{},getFile:async()=>null}}`, '../settings': 'module.exports={getSettings:()=>({})}', './files': 'module.exports={readLocal:async()=>null}', './prefs': 'module.exports={getPrefs:()=>({}),updatePrefs(){}}', './fontResolve': 'module.exports={PLACEHOLDER_AR:[]}', './subFont': 'module.exports={mpvFontRemove:async(...a)=>{globalThis.__rm.push(a)}}' });
  rm.length = 0; await Fl.removeFont('L1'); ok('4: a copy another font of the app\'s still names is kept (name null)', rm.length === 1 && rm[0][1] === null, rm);

  // ---------- 4: subFont.mpvFontRemove against a stubbed phone plugin
  const calls = { put: [], rm: [] };
  globalThis.__plug = { fontsPut: async (o) => { calls.put.push(o.name); return { path: '/files/subfonts/kt-' + o.name, dir: '/files/subfonts' }; }, fontsRemove: async (o) => { calls.rm.push(o.name); return { removed: true }; } };
  globalThis.window = globalThis; globalThis.document = { fonts: { check: () => false, add() {} } };
  const SF = await load('src/player/subFont.ts', {
    '../ui/dom': 'module.exports={h:()=>({}),icon:()=>({}),iconButton:()=>({}),toast(){}}', '../i18n': 'module.exports={t:(k)=>k,localDigits:String,formatBytes:String}',
    '../native': 'module.exports={ktPlugin:()=>globalThis.__plug}', './prefs': 'module.exports={getPrefs:()=>({}),updatePrefs(){}}', '../db': 'module.exports={db:{getMeta:async()=>null,getFile:async()=>null}}',
    './assFont': 'module.exports={assWithFont:(a)=>a}', './fontResolve': 'module.exports={UTHMAN_SUB_FONT:"KFGQPC Uthman Taha Naskh",UTHMAN_LABEL:"Uthman",PLACEHOLDER_AR:["Bahij Nassim"],setDefaultSubFont(){},fontLabel:(x)=>x}',
    './subEngine': 'module.exports={fontsReadyWrites:()=>[]}',
  });
  const fb = mkFont('Mine'); const set = () => undefined;
  await SF.mpvPutNeeded([{ ref: 'db:A', name: 'sub-mine-0.ttf', bytes: async () => fb }, { ref: 'db:B', name: 'sub-shared-0.ttf', bytes: async () => fb }, { ref: 'db:A', name: 'sub-shared-0.ttf', bytes: async () => fb }], set);
  // (db:A's «sub-shared-0» was written again by B since: B owns it now.)
  await SF.mpvPutNeeded([{ ref: 'db:B2', name: 'sub-shared-0.ttf', bytes: async () => fb }], set);
  await SF.mpvFontRemove('A', 'Mine.ttf', ['Mine']);
  ok('4: on the phone: the font\'s own copy and the subtitle copy it wrote removed; one another font wrote since kept', calls.rm.sort().join('|') === 'Mine.ttf|sub-mine-0.ttf', calls.rm);
  calls.rm.length = 0; await SF.mpvFontRemove('C', 'C.ttf', ['C Face'], ['C Face']);
  const FSet = await load('../../shared/font-ts/fontSet.ts', {}); const want = ['C.ttf', ...[0, 1, 2, 3].flatMap((r) => [FSet.setFileName(r, 'C Face'), FSet.setFileName(r, 'C Face', true)])];
  ok('4: a family no other font has: its font-set copies (kt-set-…) removed with it', calls.rm.sort().join('|') === want.sort().join('|'), calls.rm);
  calls.rm.length = 0; await SF.mpvFontRemove('Q', null, ['Q']); ok('4: a shared name (null) asks nothing of the plugin', calls.rm.length === 0);
  globalThis.__plug = { fontsPut: globalThis.__plug.fontsPut }; await SF.mpvFontRemove('B2', 'x.ttf', []); ok('4: an older plugin without fontsRemove: nothing thrown', true);

  console.log(fails ? `fontadd: ${fails} FAILED` : 'fontadd: ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
