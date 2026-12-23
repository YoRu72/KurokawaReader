// node tests/fontnetfacts.cjs — the facts of a font file (fontNet/facts.ts, sfnt.ts): its names in every language, its
// maker, version and licence, its scripts and how many letters of each, damage said, the same font in two files; and
// the web's packed fonts turned back into plain ones (webfont.ts, brotli.ts). Alone (node); made-up fonts (fontfake.cjs)
// and the app's own Uthman, which it carries both ways.
const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib'); const F = require('./fontfake.cjs');
const { ok, end } = F.checks();
(async () => {
  const M = await F.load("export * as Facts from '../../../../../shared/font-ts/facts'; export * as Sf from '../../../../../shared/font-ts/sfnt'; export * as Web from '../../../../../shared/font-ts/webfont'; export { unbrotli } from '../../../../../shared/font-ts/brotli'; export { asFamily } from '../../../../../shared/font-ts/fontSet'; export { familyNames } from '../fonts'; export * as Fx from '../../../../../shared/font-ts/fetcher';");
  const { factsOf, duplicatesOf, isBroken, licenceKind } = M.Facts;
  const f = F.bytes(F.makeFont('Zeta Made', { style: 'Bold', weight: 700, width: 3, chars: F.LATIN + F.ARABIC, stem: 130, names: [{ id: 1, lang: 0xc01, text: 'زيتا المصنوع' }, { id: 5, text: 'Version 2.004' }, { id: 8, text: 'Made Up Works' }, { id: 9, text: 'Nobody Real' }, { id: 13, text: 'This Font Software is licensed under the SIL Open Font License, Version 1.1.' }, { id: 14, text: 'https://example.test/ofl' }] }));
  const x = factsOf(f, { from: 'a made-up place' });
  ok('its names, the one a subtitle asks by first, and its name in Arabic', x.names[0] === 'Zeta Made' && x.names.includes('زيتا المصنوع') && x.names.includes('Zeta Made Bold'), x.names);
  ok('its maker, version, licence text and address, where it came from', x.version === '2.004' && x.maker === 'Made Up Works' && x.designer === 'Nobody Real' && /Open Font/.test(x.licence) && x.licenceUrl && x.licenceKind === 'open' && x.from === 'a made-up place', x);
  ok('its weight and width, not variable, its size', x.weight === 700 && x.width === 3 && !x.italic && !x.variable && x.size === f.length, x);
  const s = Object.fromEntries(x.scripts.map((k) => [k.script, k])); ok('its scripts, each with how many letters', s.latin.letters === 52 && s.latin.whole && s.arabic.letters === [...F.ARABIC].length && s.arabic.whole && !s.cyrillic, x.scripts);
  const half = factsOf(F.bytes(F.makeFont('Half Made', { chars: 'ABZaz' + 'اب' }))); ok('a script with a few letters only is counted, and said not whole', half.scripts.find((k) => k.script === 'arabic').letters === 2 && !half.scripts.find((k) => k.script === 'arabic').whole, half.scripts);
  const v = factsOf(F.bytes(F.makeFont('Vary Made', { variable: [200, 900] }))); ok('a variable font and the weights it runs over', v.variable && v.weights[0] === 200 && v.weights[1] === 900, v.weights);
  ok('what a licence allows, as far as its words say', licenceKind('Free for personal use only') === 'personal' && licenceKind('100% free') === 'free' && licenceKind('This font may not be redistributed') === 'paid' && licenceKind('Copyright 2001') === 'unknown');

  ok('a whole file: no damage', x.damage.length === 0, x.damage);
  const cut = f.slice(0, f.length - 900); ok('a file cut short: said, and unusable', factsOf(cut).damage.includes('cut') && isBroken(factsOf(cut).damage), factsOf(cut).damage);
  ok('a page saved as a font: not a font', factsOf(new TextEncoder().encode('<html>not here, sorry</html>')).damage[0] === 'notFont');
  ok('a font with no letters: said', factsOf(F.bytes(F.makeFont('No Letters', { without: ['glyf', 'loca'] }))).damage.includes('noLetters'));
  ok('a font with no name: said, still drawn', (() => { const d = factsOf(F.bytes(F.makeFont('X', { without: ['name'] }))).damage; return d.includes('noName') && !isBroken(d); })());
  const hurt = f.slice(); const g = M.Sf.facesOf(hurt)[0].tables.find((t) => t.tag === 'glyf'); hurt[g.off + 60] ^= 0x55; ok('letters changed since it was saved: said, still drawn', (() => { const d = factsOf(hurt).damage; return d.length === 1 && d[0] === 'changed' && !isBroken(d); })(), factsOf(hurt).damage);
  let thrown = 0; for (let i = 0; i < f.length; i += 37) { try { factsOf(f.slice(0, i)); const b = f.slice(); b[i] = 255; b[(i * 7) % b.length] = 0; factsOf(b); } catch { thrown++; } } ok('a damaged file is told, never thrown at', thrown === 0, thrown);

  const renamed = M.asFamily(f, 'Asked For'); ok('the same letters under another name have one mark', M.Sf.faceKey(renamed) === x.key && factsOf(renamed).names[0] === 'Asked For');
  const other = F.bytes(F.makeFont('Zeta Made', { style: 'Bold', weight: 700, chars: F.LATIN + F.ARABIC, stem: 130, seed: 9 })); ok('another drawing under the same name has another', M.Sf.faceKey(other) !== x.key);
  const d = duplicatesOf([{ id: 'a', key: x.key, sha256: '1' }, { id: 'b', key: x.key, sha256: '2' }, { id: 'c', key: 'k', sha256: '3' }, { id: 'd', key: 'k', sha256: '3' }, { id: 'e', key: M.Sf.faceKey(other), sha256: '4' }]);
  ok('the same bytes twice, and the same letters in two files, told apart', d.length === 2 && d[0].why === 'bytes' && d[0].files.map((q) => q.id).join() === 'c,d' && d[1].why === 'letters' && d[1].files.length === 2, d);

  // ---- the web's packed fonts
  const same = (a, b) => { const A = Object.fromEntries(F.tablesOf(Buffer.from(a)).map(([t, q]) => [t, q])); return F.tablesOf(Buffer.from(b)).every(([t, q]) => t === 'head' || A[t]?.equals(q)); };
  for (const [n, pack] of [['WOFF', F.toWoff], ['WOFF2', F.toWoff2]]) {
    const p = await M.Web.toSfnt(F.bytes(pack(Buffer.from(f)))); ok(`${n}: the plain font again, every table as it was`, !!p && same(f, p) && factsOf(p).key === x.key && factsOf(p).damage.length === 0, p && factsOf(p).damage);
    ok(`${n}: a broken one gives nothing, and does not throw`, (await M.Web.toSfnt(F.bytes(pack(Buffer.from(f))).slice(0, 300))) === null && (await M.Web.toSfnt(F.bytes(pack(Buffer.from(f))), 1000)) === null);
  }
  // (The app's own Uthman, packed for its page with the outlines rearranged, against its plain copy: point by point.)
  const A = path.join(__dirname, '..', 'src', 'assets', 'fonts'); const plain = F.bytes(fs.readFileSync(path.join(A, 'UthmanTN1.ttf'))); const un = await M.Web.toSfnt(F.bytes(fs.readFileSync(path.join(A, 'UthmanTN1.woff2'))));
  const fa = M.Sf.facesOf(plain)[0], fb = M.Sf.facesOf(un)[0]; const ia = M.Sf.inkOf(plain, fa), ib = M.Sf.inkOf(un, fb), wa = M.Sf.widthsOf(plain, fa), wb = M.Sf.widthsOf(un, fb); let bad = 0; for (let k = 0; k < wa.glyphs; k++) if (JSON.stringify(ia(k)) !== JSON.stringify(ib(k)) || wa.advance(k) !== wb.advance(k)) bad++;
  ok(`rearranged outlines: all ${wa.glyphs} letters drawn as in the plain file`, wa.glyphs > 500 && wa.glyphs === wb.glyphs && bad === 0, bad);
  const txt = Buffer.from('The time of the world and other people, with their own information — '.repeat(40) + fs.readFileSync(__filename, 'utf8')); let wrong = 0; const C = zlib.constants;
  for (const q of [0, 2, 5, 11]) for (const w of [10, 22]) for (const m of [0, 1, 2]) { const z = zlib.brotliCompressSync(txt, { params: { [C.BROTLI_PARAM_QUALITY]: q, [C.BROTLI_PARAM_LGWIN]: w, [C.BROTLI_PARAM_MODE]: m } }); if (!Buffer.from(M.unbrotli(F.bytes(z), txt.length)).equals(txt)) wrong++; } ok('the unpacker, against the engine\'s own packer at every kind of setting', wrong === 0, wrong);

  // ---- a source's web copies become usable files
  const o = { familyNames: M.familyNames, maxBytes: 40 << 20 };
  const w1 = await M.Fx.verifyDownload(F.bytes(F.toWoff(Buffer.from(f))), 'https://a.test/zeta.woff', 'Zeta Made', o); ok('a WOFF download is kept as a plain font', w1.result === 'saved' && w1.files[0].name === 'zeta.ttf' && M.Fx.fileKind(w1.files[0].bytes) === 'ttf', w1.result);
  const z1 = await M.Fx.verifyDownload(F.bytes(F.makeZip([['web/ZetaMade.woff2', F.toWoff2(Buffer.from(f))]])), 'https://a.test/z.zip', 'Zeta Made', o); ok('an archive of web copies alone: opened', z1.result === 'saved' && /\.ttf$/.test(z1.files[0].name), z1);
  const z2 = await M.Fx.verifyDownload(F.bytes(F.makeZip([['web/ZetaMade.woff2', F.toWoff2(F.makeFont('Zeta Made', { seed: 40 }))], ['ttf/ZetaMade.ttf', Buffer.from(f)]])), 'https://a.test/z.zip', 'Zeta Made', o); ok('with plain fonts beside them, only those are taken', z2.files?.length === 1 && M.Sf.faceKey(z2.files[0].bytes) === x.key, z2.files?.length);
  // ---- every font of the device (shelf.ts)
  { const Sh = await F.load("export * from './shelf';"); const A = F.makeFont('Shelf Made'), B = F.makeFont('Shelf Made Two', { stem: 130 }); const again = F.makeFont('Shelf Made Renamed'); const files = { 'db:1': A, 'db:2': B, 'path:/f/a copy.ttf': A, 'path:/f/renamed.ttf': again, 'path:/f/cut.ttf': A.subarray(0, 700) }; let reads = []; let kept = {};
    const d = { list: async (pc) => [{ ref: 'db:1', id: '1', file: 'a.ttf', place: 'fetched', size: A.length, families: ['Shelf Made'], source: 'one', fetchedAt: 5 }, { ref: 'db:2', id: '2', file: 'b.ttf', place: 'added', size: B.length, families: ['Shelf Made Two'] }, ...Object.keys(files).filter((k) => k.startsWith('path:')).map((ref) => ({ ref, path: ref.slice(5), file: ref.slice(8), place: 'folder', size: files[ref].length, families: [] })), ...(pc ? [{ ref: 'path:/sys/x.ttf', file: 'x.ttf', place: 'computer', size: 1, families: ['X'] }] : [])], bytes: async (r) => { reads.push(r); return files[r] ? F.bytes(files[r]) : null; }, kept: { get: async () => JSON.parse(JSON.stringify(kept)), put: async (v) => { kept = JSON.parse(JSON.stringify(v)); } } };
    const told = []; let s = await Sh.readShelf({ on: (x) => told.push(x) }, d); ok('the shelf: listed before a file is read, then every one\'s facts', told[0].total === 5 && told[0].read === 0 && s.read === 5 && s.fonts[0].facts.family === 'Shelf Made' && s.fonts[0].facts.from === 'one' && s.fonts[0].facts.fetchedAt === 5 && s.fonts[2].facts.from === '/f/a copy.ttf', s.read);
    ok('…the damaged file said, never one of the doubles', s.damaged.map((x) => x.file).join() === 'cut.ttf' && !s.doubles.some((g) => g.refs.includes('path:/f/cut.ttf')), s.damaged.map((x) => x.file)); ok('…the same letters in several files, under two names', s.doubles.length === 1 && s.doubles[0].refs.join() === 'db:1,path:/f/a copy.ttf,path:/f/renamed.ttf' && s.doubles[0].why === 'letters', s.doubles);
    reads = []; s = await Sh.readShelf({ computer: true }, d); ok('…the next time: nothing read again but what is new; one that cannot be read has no facts', reads.join() === 'path:/sys/x.ttf' && s.total === 6 && s.read === 5 && s.fonts[5].facts === null, reads); }
  end();
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
