// node tests/fontoldarabic.cjs — Arabic fonts of the early nineties, whose letters sit in a private range of the map
// (fontNet/oldArabic.ts): given a map of their letters when fetched, added by hand or read from a folder, every other
// font left as it is; and the names a source is asked by when one starts with an article. Alone (node); made-up fonts.
const { makeFont, tablesOf, sfnt, makeZip, load, checks, bytes, ARABIC, LATIN } = require('./fontfake.cjs');
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; };
/** A made-up font laid out so: `page` the charset it keeps, its slots F0xx/F1xx/F2xx, under a symbol heading (and a false Unicode one). */
function old(family, page, slots, unicodeToo = true) {
  const f = makeFont(family, { chars: slots.map((x) => String.fromCharCode(x)).join('') }); const sorted = [...slots].sort((a, b) => a - b);
  const seg = []; sorted.forEach((c, i) => { const s = seg[seg.length - 1]; if (s && c === s[1] + 1) s[1] = c; else seg.push([c, c, i + 1]); }); seg.push([0xffff, 0xffff, 0]); const k = seg.length;
  const sub = Buffer.concat([u16(4), u16(16 + k * 8), u16(0), u16(k * 2), u16(0), u16(0), u16(0), ...seg.map((s) => u16(s[1])), u16(0), ...seg.map((s) => u16(s[0])), ...seg.map((s) => u16((s[2] - s[0]) & 0xffff)), ...seg.map(() => u16(0))]);
  const heads = unicodeToo ? [[0, 0], [3, 0]] : [[3, 0]]; const at = Buffer.alloc(4); at.writeUInt32BE(4 + heads.length * 8); const cmap = Buffer.concat([u16(0), u16(heads.length), ...heads.map(([p, e]) => Buffer.concat([u16(p), u16(e), at])), sub]);
  return sfnt(tablesOf(f).map(([t, d]) => { if (t === 'cmap') return [t, cmap]; if (t !== 'OS/2') return [t, d]; const o = Buffer.from(d); o.writeUInt16BE((page << 8) | 0x40, 62); return [t, o]; }));
}
const range = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
(async () => {
  const { ok, end } = checks(); const M = await load("export * from '../../../../../shared/font-ts/oldArabic'; export * from '../../../../../shared/font-ts/fetcher'; export { askNames } from '../../../../../shared/font-ts/match'; export { aliasesOf } from '../../../../../shared/font-ts/aliases'; export { cmapOf, facesOf } from '../../../../../shared/font-ts/sfnt'; export { familyNames } from '../fonts'; export { fontBytes, drawnBytes } from '../fontSources'; export { charRanges } from '../fontCover';");
  const TRAD = range(0xf200, 0xf2ff), SIMP = range(0xf000, 0xf1ff); const g = (b, c) => M.cmapOf(b, M.facesOf(b)[0]).glyph(c); const nth = (slots, x) => slots.indexOf(x) + 1;
  const f = old('QX_El Marbat', 0xb3, TRAD); ok('such a font has no letter anybody asks for', !M.covers(bytes(f), ['arabic']) && !M.hasLatin(bytes(f)));
  const t = M.withArabicMap(bytes(f)); ok('given its map: every letter of Arabic, and none of Latin', !!t && M.covers(t, ['arabic']) && !M.hasLatin(t) && range(0x621, 0x63a).every((c) => g(t, c) > 0) && range(0x641, 0x64a).every((c) => g(t, c) > 0));
  ok('…each at its slot: beh alone F24C, its four written forms four slots, tashkeel, the comma', g(t, 0x628) === nth(TRAD, 0xf24c) && new Set(range(0xfe8f, 0xfe92).map((c) => g(t, c))).size === 4 && range(0xfe8f, 0xfe92).every((c) => g(t, c)) && g(t, 0x64b) === nth(TRAD, 0xf2e7) && g(t, 0x60c) === nth(TRAD, 0xf22c));
  ok('…a line\'s «12» drawn by the same font, as «١٢» is', g(t, 0x31) === g(t, 0x661) && g(t, 0x32) === nth(TRAD, 0xf232));
  ok('…the Persian kaf and yeh by the Arabic ones; its own slots still there', g(t, 0x6a9) === g(t, 0x643) && g(t, 0x6cc) === g(t, 0x649) && g(t, 0xf2a0) === nth(TRAD, 0xf2a0));
  ok('…its names and outlines as they were, a whole font file', M.familyNames(t).includes('QX_El Marbat') && M.fileKind(t) === 'ttf' && Buffer.compare(tablesOf(Buffer.from(t)).find(([x]) => x === 'glyf')[1], tablesOf(f).find(([x]) => x === 'glyf')[1]) === 0);
  const s = M.withArabicMap(bytes(old('Made Simple', 0xb2, SIMP, false))); ok('the other layout of the time by its own table', !!s && M.covers(s, ['arabic']) && g(s, 0x628) > 0 && g(s, 0x628) !== nth(SIMP, 0xf04c));
  ok('done once: the font made is left alone', M.withArabicMap(t) === null);
  ok('left alone: a font of today, a Latin one, a pictures font, an unknown layout, one with half its letters, a broken one', [makeFont('A', { chars: ARABIC + LATIN }), makeFont('B'), old('C', 0, range(0xf020, 0xf0ff), false), old('D', 0xb1, TRAD), old('E', 0xb3, range(0xf200, 0xf260)), f.subarray(0, 300), Buffer.from('not a font at all')].every((x) => M.withArabicMap(bytes(x)) === null));
  // ---- where fonts come in
  const o = { familyNames: M.familyNames, maxBytes: 1 << 24, subsets: ['arabic'] }; let r = await M.verifyDownload(bytes(f), 'https://a.invalid/x.ttf', 'QX_El Marbat', o); ok('fetched as a file: kept with its letters', r.result === 'saved' && M.covers(r.files[0].bytes, ['arabic']), r.result);
  r = await M.verifyDownload(bytes(makeZip([['x/Marbat.ttf', f], ['read.txt', Buffer.from('hello')]])), 'https://a.invalid/x.zip', 'El Marbat', o); ok('…in an archive, asked without the foundry\'s mark: kept under the name asked', r.result === 'saved' && M.covers(r.files[0].bytes, ['arabic']) && M.familyNames(r.files[0].bytes).includes('El Marbat'), [r.result, r.why]);
  const ref = `url:data:font/ttf;base64,${f.toString('base64')}`; const d = await M.drawnBytes(ref, 'QX_El Marbat'); ok('one lying in a folder: drawn from a copy with its letters, the drawer told to take the copy', d.renamed === true && M.covers(d.bytes, ['arabic']) && (await M.drawnBytes(ref, 'QX_El Marbat')).renamed === true);
  const p = `url:data:font/ttf;base64,${makeFont('Plain Made').toString('base64')}`; ok('…a font of today: the file itself', (await M.drawnBytes(p, 'Plain Made')).renamed === false);
  // ---- names with an article
  ok('«El Marbat» asked with the other article and alone; a plain name as before', M.askNames('El Marbat').join('|') === 'El Marbat|Al Marbat|Marbat' && M.askNames('Elephant Sans').join('|') === 'Elephant Sans' && M.askNames('QX_El Marbat').join('|') === 'QX_El Marbat|QX El Marbat|El Marbat|Al Marbat|Marbat', M.askNames('El Marbat'));
  ok('a name in Arabic letters is asked for by the Latin one too, with «خط» before it as well', M.aliasesOf('الخبر').length === 1 && M.aliasesOf('خط الخبر').join() === M.aliasesOf('الخبر').join() && !M.aliasesOf('خط فلان').length, M.aliasesOf('خط الخبر'));
  end();
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
