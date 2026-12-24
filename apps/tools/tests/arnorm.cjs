// Arabic-aware matching (src/util/arNorm.ts) and the filters that use it, in node with made-up names:
//   · fold: the vowel marks and tatweel, أ إ آ ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي, ٣ ۳ → 3, the invisible direction and
//     zero-width marks, wide letters, Latin accents, case and runs of spaces all aside; kana voicing and Hangul kept;
//   · the library filter (library/libView.ts) finds an Arabic title however it is typed;
//   · the search history (ui/searchHistory.ts) keeps one entry for two spellings of the same words.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const STUBS = { './dom': 'export const h = () => null; export const icon = () => null;', '../i18n': 'export const t = (k) => k;' };
const load = async (f) => {
  const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^\.\.?\/(dom|i18n)$/ }, (a) => (a.importer.endsWith('searchHistory.ts') ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();

(async () => {
  const A = await load('util/arNorm.ts');
  const same = (a, b) => A.fold(a) === A.fold(b);
  ok('the vowel marks and tatweel aside', same('مَكْتَبَةُ', 'مكتبه') && same('كتـــاب', 'كتاب'));
  ok('the alef forms (أ إ آ ٱ) fold to ا', same('أمل إيمان آفاق ٱلنور', 'امل ايمان افاق النور'));
  ok('ة → ه, ى → ي', same('مدرسة', 'مدرسه') && same('مستشفى', 'مستشفي'));
  ok('ؤ → و, ئ → ي (the hamza seats)', same('مؤتمر', 'موتمر') && same('رئيس', 'رييس'));
  ok('the Persian yeh and kaf fold to ي and ك', same('کتاب علی', 'كتاب علي'));
  ok('Arabic-Indic and Persian digits fold to 0-9', A.fold('الحلقة ١٢') === A.fold('الحلقه 12') && A.fold('۳') === '3' && A.fold('٠١٢٣٤٥٦٧٨٩') === '0123456789');
  ok('invisible direction and zero-width marks aside', same('‏سلام‍⁧ عليكم⁩﻿', 'سلام عليكم'));
  ok('case, Latin accents, wide letters and runs of spaces aside', A.fold('  Café   DÉJÀ  ') === 'cafe deja' && A.fold('ＡＢＣ１') === 'abc1');
  ok('kana voicing and Hangul kept whole', A.fold('が') === 'が' && A.fold('が') !== A.fold('か') && A.fold('한국') === '한국');
  ok('folding twice changes nothing', ['مَدْرَسَةٌ ٣', 'Café', 'رئيس‏'].every((s) => A.fold(A.fold(s)) === A.fold(s)));
  ok('foldIncludes: a part found; an empty search finds all', A.foldIncludes('قصة المدينة الهادئة', 'المدينه') && A.foldIncludes('anything', '') && !A.foldIncludes('قصة', 'نهر'));
  ok('hasArabic', A.hasArabic('abc ب') && !A.hasArabic('abc 123'));

  const V = await load('library/libView.ts');
  const items = [
    { id: 'a', type: 'series', name: 'مدرسة الأحلام', added: 3 },
    { id: 'b', type: 'movie', name: 'الرئيس الصغير ٢', added: 2 },
    { id: 'c', type: 'movie', name: 'Paper Comets', added: 1 },
  ];
  const v = { sort: 'recent', type: 'all', watched: 'all' };
  const find = (q) => V.libShown(items, v, { watched: () => false, q }).map((x) => x.id).join();
  ok('library filter: «مدرسه الاحلام» finds «مدرسة الأحلام»', find('مدرسه الاحلام') === 'a', find('مدرسه الاحلام'));
  ok('library filter: «الرييس الصغير 2» finds «الرئيس الصغير ٢»', find('الرييس الصغير 2') === 'b', find('الرييس الصغير 2'));
  ok('library filter: Latin still by case aside; nothing for a miss', find('paper') === 'c' && find('نهر') === '');

  const H = await load('ui/searchHistory.ts');
  H.remember('tv', 'مدرسة الأحلام'); H.remember('tv', 'Paper'); H.remember('tv', 'مَدرسه الاحلام');
  ok('search history: two spellings of the same words kept once (the latest first)', H.historyOf('tv').join('|') === 'مَدرسه الاحلام|Paper', H.historyOf('tv'));

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
