// node tests/seriesnames.cjs: volumes told from titles and files' names (src/series.ts seriesMap) with the whole library in
// sight: every volume in its series with its number, and books that are no volumes left alone. No browser.
const path = require('path'); const fs = require('fs'); const os = require('os');
const esbuild = require(path.resolve(__dirname, '../node_modules/esbuild'));
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kr-series-')), 'series.cjs');
esbuild.buildSync({ entryPoints: [path.resolve(__dirname, '../src/series.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' });
const { seriesMap, volumesOf, nextVolume, seriesOf } = require(out);
let fails = 0; const ok = (n, c, x) => { if (!c || process.env.V) console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
let id = 0; const book = (x) => ({ id: `b${++id}`, format: 'epub', fileName: '', size: id, ...(typeof x === 'string' ? { title: x } : x) });
const show = (books) => { const m = seriesMap(books); return books.map((b) => { const p = m.get(b.id); return p ? `${p.key}#${p.index}` : '-'; }); };

// Series: [title, number] of each volume; every one under one key.
const TOGETHER = [
  [['Overlord', 1], ['Overlord 2', 2], ['Overlord 3', 3]],
  [['Overlord, Vol. 1 (light novel)', 1], ['Overlord, Vol. 14 (light novel)', 14]],
  [['Overlord Vol. 1 [Yen Press]', 1], ['Overlord Vol. 2 [Yen Press][Kobo]', 2], ['Overlord 3 [Digital]', 3]],
  [['Volume 1 - Mushoku Tensei', 1], ['Mushoku Tensei Volume 2', 2], ['mushoku_tensei_v03', 3]],
  [['Classroom of the Elite Vol. 4', 4], ['Classroom of the Elite Vol. 4.5', 4.5], ['Classroom of the Elite Vol. 11.75', 11.75]],
  [['Harry Potter 1 The Stone', 1], ['Harry Potter 2 The Chamber', 2]],
  [['Sword Art Online Volume One', 1], ['Sword Art Online Volume Two', 2]],
  [['One Piece v001 (2003) (Digital)', 1], ['One Piece v102 (2003) (Digital)', 102]],
  [['Naruto T01', 1], ['Naruto T02', 2]], [['Dune Book II: Messiah', 2], ['Dune Book III: Children', 3]],
  [['The Witcher Vol. 1', 1], ['Witcher Vol. 2', 2]], [['Les Misérables Tome 1', 1], ['Les Miserables Tome 2', 2]],
  [['01. Berserk', 1], ['02. Berserk', 2]], [['Berserk [01]', 1], ['Berserk [02]', 2]], [['Berserk #7', 7], ['Berserk no. 8', 8]],
  [['Name Vol. 1-3', 1], ['Name Vol. 4', 4]],
  [['شرح ابن عقيل - المجلد الأول', 1], ['شرح ابن عقيل - المجلد الثاني عشر', 12], ['شرح ابن عقيل - المجلد الحادي والعشرون', 21], ['شرح ابن عقيل المجلد العشرون', 20]],
  [['البداية والنهاية ج1', 1], ['البداية والنهاية ج 2', 2], ['البداية والنهاية (الجزء الثالث)', 3], ['البداية والنهايه - الجزء ٤ - ابن كثير', 4], ['البداية والنهاية مج٥', 5], ['البداية والنهاية جـ٦', 6]],
  [['المجلد الأول من البداية والنهاية', 1], ['المجلد الثاني من البداية والنهاية', 2], ['البداية والنهاية 3', 3]],
  [['1 البداية والنهاية', 1], ['2 البداية والنهاية', 2]], [['الأغاني الجزء رقم 1', 1], ['الأغاني جزء 2', 2], ['الاغاني - 3', 3]],
  [['شرح ابن عقيل على ألفية ابن مالك', 1], ['شرح ابن عقيل على الفية ابن مالك ج2', 2]],
  [['オーバーロード1 不死者の王', 1], ['オーバーロード2 漆黒の戦士', 2]], [['無職転生 1巻', 1], ['無職転生 第2巻', 2], ['無職転生　３', 3]],
  [['回復術士 上', 1], ['回復術士 下', 2]], [['転スラ 第一巻', 1], ['転スラ 第二十三巻', 23]], [['나 혼자만 레벨업 1권', 1], ['나 혼자만 레벨업 12권', 12]], [['斗破苍穹 第十二卷', 12], ['斗破苍穹 第十三卷', 13]],
];
for (const g of TOGETHER) {
  const s = show(g.map(([x]) => book(x))); const keys = new Set(s.map((x) => x.split('#')[0]));
  ok(g[0][0], keys.size === 1 && !s.includes('-') && s.every((x, i) => Number(x.split('#')[1]) === g[i][1]), s);
}

// Books that are not volumes of one another: no two under one key.
const APART = [
  ['Nineteen Eighty-Four', '1984', 'Animal Farm'], ['Fahrenheit 451', 'Catch-22'], ['100 Days', '365 Days'], ['2001 A Space Odyssey', '2010 Odyssey Two'], ['12 Rules for Life', '48 Laws of Power', '7 Habits of People'],
  ['Learning Python', 'Learning Rust'], ['Report 2023', 'Report 2024'], ['The Book of Five Rings', 'The Book Thief'], ['V for Vendetta', 'T is for Trespass'], ['Partner in Crime', 'Partial Truths'], ['Volumetric Rendering', 'Voltaire'],
  ['Overlord Vol. 1', 'Overlooked Vol. 2'], ['جامع البيان', 'جامع العلوم'], ['مختصر صحيح مسلم', 'صحيح مسلم'], ['الكتاب', 'الكتابة'], ['جزء من النص', 'جزء عم'], ['تاريخ مصر 1919', 'تاريخ مصر 1952'], ['上海', '上野'], ['ألف ليلة وليلة', 'ألف باء'],
  [{ title: 'Selected Poems 1 Spring', author: 'Ann' }, { title: 'Selected Poems 2 Autumn', author: 'Bea' }],
];
for (const g of APART) { const s = show(g.map(book)).filter((x) => x !== '-').map((x) => x.split('#')[0]); ok(`apart: ${g.map((x) => x.title ?? x).join(' | ')}`, new Set(s).size === s.length, s); }

{ // One title, told apart by the files' names; one file fetched twice is no two volumes.
  const a = ['kamil 1.pdf', 'kamil 2.pdf', 'kamil 3.pdf'].map((fileName) => book({ title: 'الكامل في التاريخ', fileName, format: 'pdf' }));
  ok('one title, numbered files', show(a).every((x, i) => x === `${show(a)[0].split('#')[0]}#${i + 1}`), show(a));
  const b = ['x (1).pdf', 'x (2).pdf'].map((fileName) => book({ title: 'Some Book', fileName, size: 500 })); ok('the same file twice: not volumes', show(b).every((x) => x === '-'), show(b));
  const c = [book({ title: 'The Eye of the World', fileName: 'Wheel of Time Vol 1.epub' }), book({ title: 'The Great Hunt', fileName: 'Wheel of Time Vol 2.epub' })]; ok('the volume in the file\'s name', JSON.stringify(show(c)) === '["wheel of time#1","wheel of time#2"]', show(c));
}
{ // Names given by the reader (or the file).
  const a = [book({ title: 'Dragon 1', series: { name: 'The Dragon Saga', index: 1 } }), book({ title: 'Dragon 2', series: { name: 'The Dragon Saga', index: 2 } }), book('Dragon 3')];
  ok('a new volume joins the name given to its sisters', show(a)[2] === 'the dragon saga#3', show(a));
  const b = [book({ title: 'Dragon 1', series: { name: 'Arc A', index: 1 } }), book({ title: 'Dragon 2', series: { name: 'Arc B', index: 1 } })]; ok('two names given stay two', new Set(show(b)).size === 2, show(b));
  const c = [book('Dragon 1'), book('Dragon 2'), book({ title: 'Dragon 3', series: { name: '' } })]; ok('taken out of its series by the reader: stays out', show(c)[2] === '-' && show(c)[0] !== '-', show(c));
}
{ const v1 = book('Saga 1'), v1p = book({ title: 'Saga 1', format: 'pdf' }), v2 = book('Saga 2'); ok('the next volume, not the same one in another format', nextVolume(v1, [v1, v1p, v2])?.id === v2.id && volumesOf(v1, [v1, v1p, v2]).books.length === 3); }
ok('the key of a plain numbered title as before (pins keep to it)', seriesOf('Mushoku Tensei Vol. 15').key === 'mushoku tensei' && seriesOf('الأغاني - الجزء الثالث').key === 'الأغاني');
{ const many = Array.from({ length: 3000 }, (_, i) => book(i % 3 ? `Series ${'abcdefghij'[i % 10]}${'klmnopqrst'[(i / 10 | 0) % 10]} Vol. ${i % 40 + 1}` : `Lone Book number ${i} of many`)); seriesMap(many); const t = performance.now(); seriesMap(many); const ms = performance.now() - t; console.log('3,000 books:', ms.toFixed(1), 'ms'); ok('3,000 books told in a moment', ms < 250, ms); }
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
