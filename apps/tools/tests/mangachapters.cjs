// The Manga section's chapters (src/manga/chapterNumber.ts, chapters.ts, releaseMarks.ts, releases.ts), pure: the recogniser of numbers
// with every case of the original it was ported from (tests/data/manga/chapter-names.json); one row per chapter out of
// several sources, parts under their chapter, extras apart, whole volumes, numbers that start again in every volume,
// names in other languages; every fault that was found in real lists; the same upload in two places joined and no other;
// what an upload says of itself. (Which upload opens: mangaorder.cjs. What comes next: manganextup.cjs.)
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga'); const DATA = path.join(__dirname, 'data', 'manga');
const data = (n) => JSON.parse(fs.readFileSync(path.join(DATA, n), 'utf8'));
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './chapterNumber'; export * from './chapters'; export * from './releases'; export * from './releaseMarks';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error' });
  const C = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  /* ---- the recogniser, against the original's own cases ---- */
  let n = 0; const bad = [];
  for (const [test, calls] of data('chapter-names.json').cases) for (const [title, rows] of calls) {
    n++; const got = C.parseChapterNumbers(title, rows.map((r) => ({ name: r[0] }))).map((x) => [x.volume, x.chapter]); const want = rows.map((r) => [r[1], r[2]]);
    if (JSON.stringify(got) !== JSON.stringify(want)) bad.push({ test, names: rows.map((r) => r[0]), got, want });
  }
  ok(`the recogniser: all ${n} cases of the original`, n === 90 && !bad.length, bad);
  same('numbers from the source are kept', C.parseChapterNumbers('', [{ name: 'Vol.1 Chapter 3', number: '7' }, { name: 'Chapter 2', number: 'nan' }]).map((x) => [x.volume, x.chapter]), [['1', '7'], [null, '2']]);
  same('numbers as doubles', ['12', '10.5', '19a', '19i', '1.5a', '-2'].map(C.toDouble), [12, 10.5, 19.1, 19.9, 1.5, -2]);
  same('a double as a number: float noise gone, unknown is null', [C.fromDouble(12.100000381), C.fromDouble(3), C.fromDouble(-1), C.fromDouble(-2)], ['12.1', '3', null, '-2']);
  same('missing chapters', [[], [-1, -1], [1, 1, 1.1, 1.5, 1.99], [-1, 1, 2, 2.2, 4, 6, 10, 11]].map(C.missingChaptersCount), [0, 0, 0, 5]);
  same('the gap between two', [[10, 9], [10, 8], [10, 8.5], [10, 1.1], [-1, 10], [99, -1]].map(([a, b]) => C.chapterGap(a, b)), [0, 1, 1, 8, 0, 0]);

  /* ---- rows: every worked case ---- */
  const L = (id, names, o = {}) => ({ sourceId: id, lang: 'en', title: 'Foo', ...o, chapters: names.map((x, i) => (Array.isArray(x) ? { name: x[0], url: `/${id}/${i}`, ...x[1] } : { name: x, url: `/${id}/${i}` })) });
  const from = (r) => r.releases.flatMap((x) => x.places.map((p) => p.sourceId)).sort().join('');
  const short = (t) => t.rows.map((r) => `${r.key}=${from(r)}${r.parts ? `[${r.parts.map((p) => `${p.key.slice(r.key.length)}=${from(p)}`).join(' ')}]` : ''}`).join(' ');
  const T = (what, o, want, extra) => { const t = C.buildChapters(o); ok(what, short(t) === want && (!extra || extra(t)), { got: short(t), want, volumes: t.volumes, resets: t.resets }); return t; };
  const split = T('1: 12 in one source, 12.1 and 12.2 in another: one row, the parts under it', { lists: [L('A', ['Ch.13', 'Ch.12', 'Ch.11']), L('B', ['Ch.13', 'Ch.12.2', 'Ch.12.1', 'Ch.11'])] }, 'n:11=AB n:12=A[#1=B #2=B] n:13=AB');
  const readB = C.choicesOf(split.rows[1]);
  ok('1: choosing the second reads both parts in a row', readB.length === 2 && readB[0].covers === 'whole' && readB[1].covers === 'part' && readB[1].complete && readB[1].releases.map((r) => r.id).join() === 'B|/B/2,B|/B/1', readB);
  T('2: «Ch. 12 Part 1/2», 12a/12b and 12.1/12.2 are the same parts', { lists: [L('A', ['Ch. 12 Part 2', 'Ch. 12 Part 1', 'Ch. 11']), L('B', ['Ch.12.2', 'Ch.12.1', 'Ch.11']), L('C', ['Ch 12b', 'Ch 12a', 'Ch 11'])] }, 'n:11=ABC n:12=[#1=ABC #2=ABC]');
  T('2: 12b beside a whole 12 is not a part', { lists: [L('A', ['Ch 13', 'Ch 12b', 'Ch 12', 'Ch 11'])] }, 'n:11=A n:12=A n:12.2=A n:13=A');
  T('3: 12.5 and what is named an extra stand between 12 and 13', { lists: [L('A', ['Ch.13', 'Ch.12.5', 'Ch.12']), L('B', ['Ch.13', 'Ch.12 Extra: Beach', 'Ch.12'])] }, 'n:12=AB n:12.5=A x:extra-beach=B n:13=AB', (t) => t.rows[2].extra === true && !t.rows[1].parts);
  T('3: named only «Extra» or «Omake»: the one after chapter 12, in every source', { lists: [L('A', ['Ch.13', 'Omake', 'Ch.12', 'Extra', 'Ch.11']), L('B', ['Ch.13', 'Omake', 'Ch.12', 'Ch.11'])] }, 'n:11=AB x:extra~11=A n:12=AB x:omake~12=AB n:13=AB');
  T('3: 12.1 and 12.2 both named extras are extras', { lists: [L('A', ['Ch.13', 'Ch.12.2 Extra', 'Ch.12.1 Extra', 'Ch.11'])] }, 'n:11=A n:12.1=A n:12.2=A n:13=A');
  T('4: 12, 12.1 and 12.2 in one source: three rows', { lists: [L('A', ['Ch.12.2', 'Ch.12.1', 'Ch.12'])] }, 'n:12=A n:12.1=A n:12.2=A');
  T('4: … unless together they have as many pages as 12', { lists: [L('A', [['Ch.12.2', { pages: 10 }], ['Ch.12.1', { pages: 9 }], ['Ch.12', { pages: 19 }]])] }, 'n:12=A[#1=A #2=A]');
  T('4: … and not when they have fewer', { lists: [L('A', [['Ch.12.2', { pages: 3 }], ['Ch.12.1', { pages: 4 }], ['Ch.12', { pages: 19 }]])] }, 'n:12=A n:12.1=A n:12.2=A');
  T('5: a whole volume goes under Volumes with the chapters it holds, never into chapter 4', { lists: [L('A', ['Vol. 5', ['Vol. 4', { number: 4 }], 'Foo Vol. 3 (Complete)']), L('B', ['Vol.4 Ch.20', 'Vol.4 Ch.19', 'Vol.3 Ch.18'])], outline: [{ volume: '5', chapters: ['21', '22.5', '23'] }] }, 'n:18=B n:19=B n:20=B',
    (t) => JSON.stringify(t.volumes.map((v) => [v.key, v.spans])) === '[["vol:3",[18,18]],["vol:4",[19,20]],["vol:5",[21,23]]]');
  T('6: numbers that start again in every volume', { lists: [L('A', ['Vol.2 Ch.2', 'Vol.2 Ch.1', 'Vol.1 Ch.2', 'Vol.1 Ch.1'])] }, 'v1/n:1=A v1/n:2=A v2/n:1=A v2/n:2=A', (t) => t.resets);
  T('6: … as the catalogue says', { resets: true, lists: [L('A', ['Vol.2 Ch.1', 'Vol.1 Ch.1'])] }, 'v1/n:1=A v2/n:1=A', (t) => t.resets);
  T('6: a source that counts them through is put beside them by place, when the counts agree', { lists: [L('A', ['Vol.2 Ch.2', 'Vol.2 Ch.1', 'Vol.1 Ch.2', 'Vol.1 Ch.1']), L('B', ['Ch 4', 'Ch 3', 'Ch 2', 'Ch 1']), L('C', ['Ch 7', 'Ch 6'])] }, 'v1/n:1=AB v1/n:2=AB v2/n:1=AB v2/n:2=AB n:6=C n:7=C');
  T('6: one number under two volumes is a slip, not a new count', { lists: [L('A', ['Vol.2 Ch.3', 'Vol.2 Ch.2', 'Vol.1 Ch.2', 'Vol.1 Ch.1'])] }, 'n:1=A n:2=AA n:3=A', (t) => !t.resets);
  T('7: with a volume and without: one row, the volume filled in', { lists: [L('A', ['Vol.2 Ch.12: Rain']), L('B', ['Chapter 12'])] }, 'n:12=AB', (t) => t.rows[0].volume === '2' && t.rows[0].title === 'Rain');
  T('8: prologue, 0 and one-shot are 0', { lists: [L('A', ['Ch.1', 'Prologue']), L('B', ['Chapter 0']), L('C', ['Oneshot'])] }, 'n:0=ABC n:1=A');
  T('8: a one-shot everywhere, whatever each calls it, is one chapter', { lists: [L('A', ['Oneshot']), L('B', ['Foo'], { lang: 'ar' }), L('C', ['Chapter 1'])] }, 'n:1=ABC');
  T('9: without a number: merged only on an equal name', { lists: [L('A', ['Epilogue: Home', 'Hiatus Announcement', 'Ch.3']), L('B', ['Hiatus announcement', 'Epilogue - Home', 'Ch.3']), L('C', ['Epilogue: Away', 'Ch.3'])] }, 'n:3=ABC x:epilogue-away=C x:epilogue-home=AB x:hiatus-announcement=AB');
  T('10: the coloured edition\'s chapter 12 is in the same row, marked', { lists: [L('A', ['Ch.12']), L('C', ['Ch.12'], { edition: 'colour' }), L('B', ['Ch.12 (Official Colored)'])] }, 'n:12=ABC', (t) => t.rows[0].releases.map((r) => r.edition).join() === 'main,colour,colour');
  ok('10: … and is not what is read unless chosen', C.pick(C.buildChapters({ lists: [L('C', [['Ch.12', { pages: 60 }]], { edition: 'colour' }), L('A', ['Ch.12'])] }).rows[0], { lang: 'en' }).edition === 'main');

  /* ---- names as they are written elsewhere ---- */
  T('Arabic: الفصل, المجلد, الجزء and Arabic digits', { lists: [L('A', ['الفصل ١٢: المطر', 'الفصل 11 - الجزء 2', 'الفصل 11 - الجزء الأول', 'المجلد ١ الفصل ١٠', 'فصل رقم 9'], { lang: 'ar' })] }, 'n:9=A n:10=A n:11=[#1=A #2=A] n:12=A', (t) => t.rows[3].title === 'المطر' && t.rows[1].volume === '1');
  T('Arabic: «الجزء الثاني الفصل 5» is a season, not part two of chapter 5', { lists: [L('A', ['الجزء الثاني الفصل 5', 'الجزء الثاني الفصل 4'], { lang: 'ar' })] }, 'n:4=A n:5=A', (t) => t.rows[0].volume === '2');
  T('Japanese: 第十二話, 第3巻, 前編・後編, 番外編', { lists: [L('A', ['第13話 後編', '第13話 前編', '第十二話 雨', '第3巻 第11話', '番外編 夏休み', '第10話', '第2巻'], { lang: 'ja' })] }, 'n:10=A x:extra-夏休み=A n:11=A n:12=A n:13=[#1=A #2=A]', (t) => t.volumes[0].key === 'vol:2' && t.rows[3].title === '雨' && !t.rows[4].title);
  T('Japanese: 前・中・後 are three parts', { lists: [L('A', ['第5話(下)', '第5話(中)', '第5話(上)'], { lang: 'ja' })] }, 'n:5=[#1=A #2=A #3=A]');
  T('Korean: 화, 권, 시즌, 외전', { lists: [L('A', ['시즌2 2화', '시즌2 1화', '시즌1 3화', '시즌1 2화', '시즌1 1화'], { lang: 'ko' })] }, 'v1/n:1=A v1/n:2=A v1/n:3=A v2/n:1=A v2/n:2=A');
  T('Spanish, French, Turkish, Russian, Vietnamese, Thai, Chinese', { lists: [L('A', ['Capítulo 12: Lluvia', 'Tomo 2 Capítulo 11'], { lang: 'es' }), L('B', ['Chapitre 12 : Pluie', 'Tome 2 Chapitre 11'], { lang: 'fr' }), L('C', ['12. Bölüm', 'Bölüm 11'], { lang: 'tr' }), L('D', ['Том 2 Глава 12 - Дождь'], { lang: 'ru' }), L('E', ['Chương 12: Mưa'], { lang: 'vi' }), L('F', ['ตอนที่ 12'], { lang: 'th' }), L('G', ['第12话 雨'], { lang: 'zh' })] }, 'n:11=ABC n:12=ABCDEFG');
  T('a second version is not a volume', { lists: [L('A', ['Ch.12 v2', 'Ch.12', 'Ch.11 [v3]', 'Ch.10'])] }, 'n:10=A n:11=A n:12=AA', (t) => !t.rows[2].volume && t.rows[2].releases.map((r) => r.version ?? 1).join() === '2,1');
  T('«Ch.191-200» holds them all; «1-1, 1-2» are parts of 1', { lists: [L('A', ['Ch.191-200', 'Ch.190', 'Ch 1-2', 'Ch 1-1'])] }, 'n:1=[#1=A #2=A] n:190=A x:191-200=A', (t) => t.rows[2].spans.join() === '191,200');
  T('«Side Story 2» counts its own chapters', { lists: [L('A', ['Side Story 2', 'Side Story 1', 'Chapter 3', 'Chapter 2', 'Chapter 1'])] }, 'n:1=A n:2=A n:3=A x:side-story-1=A x:side-story-2=A');
  T('the source\'s own numbers, with parts said in the name', { lists: [L('A', [['Ch. 12 Part 2', { number: 12 }], ['Ch. 12 Part 1', { number: 12 }], ['The rain', { number: 11 }]]), L('B', [['Ch. 12 Part 2', { number: 12.2 }], ['Ch. 12 Part 1', { number: 12.1000003 }]])] }, 'n:11=A n:12=[#1=AB #2=AB]');
  T('a list from the oldest to the newest is turned round', { lists: [L('A', ['Chapter 1', 'Rain', 'Chapter 3', 'Chapter 4'])] }, 'n:1=A n:2=A n:3=A n:4=A');
  T('the manga\'s own name is not read for a number', { lists: [L('A', ['86 Chapter 13', '86 Chapter 12'], { title: '86' }), L('B', ['Ayame 14 13 - Rain', 'Ayame 14 12 - Snow'], { title: 'Ayame 14' })] }, 'n:12=AB n:13=AB');
  T('one part out, the next not yet: under its chapter where others cut it up', { lists: [L('A', ['Ch.12.1', 'Ch.11']), L('B', ['Ch.12.2', 'Ch.12.1', 'Ch.11'])] }, 'n:11=AB n:12=[#1=AB #2=B]');
  same('a slip that puts the newest chapter in volume 1 is not believed, whoever made it', (() => { const names = Array.from({ length: 12 }, (_, i) => `Ch.${i + 1}`); const o = [{ volume: '1', chapters: ['1', '2', '3', '12'] }, { volume: '2', chapters: ['4', '5', '6'] }, { volume: 'none', chapters: ['7', '12'] }]; const vols = (t) => t.rows.map((r) => r.volume ?? '-').join(''); return [vols(C.buildChapters({ lists: [L('A', names)], outline: o })), vols(C.buildChapters({ lists: [L('A', names), L('B', ['Vol.1 Ch.11', 'Vol.2 Ch.6'])], outline: o }))]; })(), ['111222------', '111222------']);
  same('the skeleton of a catalogue shows chapters nobody offers', C.buildChapters({ skeleton: true, lists: [L('A', ['Ch.2'])], outline: [{ volume: '1', chapters: ['1', '2'] }, { volume: 'none', chapters: ['3'] }] }).rows.map((r) => [r.key, r.volume ?? null, r.releases.length]), [['n:1', '1', 0], ['n:2', '1', 1], ['n:3', null, 0]]);

  /* ---- what real lists taught ---- */
  // (The engine sends a number only when the extension gave one: names alone, unless said.)
  const seq = (a, b, f = (n) => `Chapter ${n}`) => Array.from({ length: b - a + 1 }, (_, i) => f(b - i)); const titles = (t) => Object.fromEntries(t.rows.filter((r) => r.title).map((r) => [r.key, r.title]));
  const N = (what, names, want, o = {}, extra) => T(what, { lists: [L('A', names, o)] }, want, extra);
  const nums = N('a title that begins with a number is no pack', ['Vol.17 Ch.149', 'Vol.17 Ch.148 - 606-os szoba kard', 'Ch.29 - 100分满分', 'Ch.4 - 25 de Septiembre', 'Ch.424 - 3000 Leagues', 'Chapter 3 - 2024'], 'n:3=A n:4=A n:29=A n:148=A n:149=A n:424=A');
  same('… and is kept whole', titles(nums), { 'n:4': '25 de Septiembre', 'n:29': '100分满分', 'n:148': '606-os szoba kard', 'n:424': '3000 Leagues' });
  N('packs, however they are written, up to thirty chapters', ['Ch.201', 'Ch.191-200', 'Ch.181 - 190', 'Ch.171-180: Rain', 'Chapters 11-20 END', '第1-10話'], 'x:1-10=A x:11-20=A x:171-180=A x:181-190=A x:191-200=A n:201=A', {}, (t) => t.rows[2].title === 'Rain' && !t.rows[3].title);
  N('«Ch.12 - 13» where 13 is there on its own is chapter 12', ['Ch.14', 'Ch.13', 'Ch.12 - 13', 'Ch.11'], 'n:11=A n:12=A n:13=A n:14=A');
  N('the source\'s own number is no pack, unless it is the first of it', [['Ch.5-7', { number: 5 }], ['Ch.12-13', { number: 12.5 }]], 'x:5-7=A n:12.5=A');
  N('«16 - 130 Name» and the source says 130: volume 16, chapter 130', [['16 - 130 Имя', { number: 130 }], ['15 - 129 Имя', { number: 129 }], ['15 - 128 Имя', { number: 128 }]], 'n:128=A n:129=A n:130=A', { lang: 'ru' }, (t) => t.rows.map((r) => r.volume).join() === '15,15,16' && t.rows[2].title === 'Имя');
  const season = (what, second, first, lang) => N(`seasons: ${what}`, [...seq(1, 3, second), ...seq(1, 5, first)], 'v1/n:1=A v1/n:2=A v1/n:3=A v1/n:4=A v1/n:5=A v2/n:1=A v2/n:2=A v2/n:3=A', { lang }, (t) => t.resets);
  season('«Season 2 Chapter 1» beside «Chapter 1»', (n) => `Season 2 Chapter ${n}`, (n) => `Chapter ${n}`, 'en'); season('«S2 Ch.1»', (n) => `S2 Ch.${n}`, (n) => `Ch.${n}`, 'en'); season('«[S2] Ep. 1»', (n) => `[S2] Ep. ${n}`, (n) => `Ep. ${n}`, 'en');
  season('Spanish', (n) => `Temporada 2 Capítulo ${n}`, (n) => `Capítulo ${n}`, 'es'); season('«T2 - Capítulo 1»', (n) => `T2 - Capítulo ${n}`, (n) => `T1 - Capítulo ${n}`, 'es'); season('Korean 부', (n) => `2부 ${n}화`, (n) => `1부 ${n}화`, 'ko');
  N('one chapter of the second season is enough', ['Season 2 Chapter 1', ...seq(1, 3)], 'v1/n:1=A v1/n:2=A v1/n:3=A v2/n:1=A'); N('a season that counts on starts nothing again', [...seq(4, 5, (n) => `Season 2 Chapter ${n}`), ...seq(1, 3)], 'n:1=A n:2=A n:3=A n:4=A n:5=A', {}, (t) => !t.resets);
  // Volumes that start again (A) beside a list that counts through (B), which is behind, level, ahead.
  const again = [3, 2, 1].flatMap((v) => [3, 2, 1].map((c) => `Vol.${v} Ch.${c}`)), nine = [1, 2, 3].flatMap((v) => [1, 2, 3].map((c) => `v${v}/n:${c}`));
  for (const [what, k] of [['two behind', 7], ['one behind', 8], ['level', 9], ['one ahead', 10], ['four ahead', 13]]) T(`a list that counts through beside one that starts again: ${what}`, { lists: [L('A', again), L('B', seq(1, k))] }, [...nine.map((x, i) => `${x}=${i < k ? 'AB' : 'A'}`), ...Array.from({ length: Math.max(0, k - 9) }, (_, i) => `v3/n:${4 + i}=B`)].join(' '));
  T('… a missing chapter in a closed volume: only what is before it is laid together, the rest stands apart', { lists: [L('A', again.filter((x) => x !== 'Vol.2 Ch.2')), L('B', seq(1, 9))] }, 'v1/n:1=AB v1/n:2=AB v1/n:3=AB v2/n:1=AB v2/n:3=A v3/n:1=A v3/n:2=A v3/n:3=A n:5=B n:6=B n:7=B n:8=B n:9=B', (t) => t.rows.filter((r) => r.apart).length === 5);
  T('… new chapters in no volume yet go on after the last one', { lists: [L('A', ['Ch.5', 'Ch.4', ...again])] }, [...nine, 'v3/n:4', 'v3/n:5'].map((x) => `${x}=A`).join(' '));
  T('… a small list that starts again does not overrule a long one with volumes, and is laid on its volumes', { lists: [L('A', ['Vol.2 Ch.2', 'Vol.2 Ch.1', 'Vol.1 Ch.2', 'Vol.1 Ch.1']), L('B', seq(1, 9, (n) => `Vol.${Math.ceil(n / 3)} Ch.${n}`))] }, 'n:1=AB n:2=AB n:3=B n:4=AB n:5=AB n:6=B n:7=B n:8=B n:9=B', (t) => !t.resets);
  T('two ways of cutting running numbers into volumes start nothing again', { lists: [L('A', [...seq(1, 24, (n) => `Vol.${Math.ceil(n / 4)} Ch.${n}`), ...seq(1, 24, (n) => `Vol.${Math.ceil(n / 6)} Ch.${n}`)], { lang: 'ru' })] }, seq(1, 24, (n) => n).reverse().map((n) => `n:${n}=AA`).join(' '), (t) => !t.resets);
  // One-shots.
  T('a one-shot put up twice is one chapter', { lists: [L('A', ['Oneshot', 'One-shot']), L('B', ['Chapter 1'])] }, 'n:1=AAB'); T('… told so by the catalogue, also with a preview beside it', { oneshot: true, lists: [L('A', ['Oneshot', 'The Night', 'Ch.0.5']), L('B', ['Chapter 0'])] }, 'n:0.5=A n:1=AAB');
  T('… and a serial stays a serial, whatever the catalogue says', { oneshot: true, lists: [L('A', ['Chapter 3', 'Chapter 2', 'Chapter 1', 'Oneshot'])] }, 'n:0=A n:1=A n:2=A n:3=A');
  // Extras by their own words only, and only where the word is said of the number.
  N('«Special Training» is the title of chapter 12', ['Chapter 13', 'Chapter 12 Special Training', 'Chapter 11'], 'n:11=A n:12=A n:13=A', {}, (t) => !t.rows[1].extra && t.rows[1].title === 'Special Training'); N('… in Spanish', ['Capítulo 13', 'Capítulo 12 Especial de Navidad', 'Capítulo 11'], 'n:11=A n:12=A n:13=A', { lang: 'es' }, (t) => !t.rows[1].extra);
  N('… unless there is a 12 beside it', ['Chapter 13', 'Chapter 12 Special Training', 'Chapter 12', 'Chapter 11'], 'n:11=A n:12=A x:special-training=A n:13=A', {}, (t) => t.rows[2].extra); N('«Chapter 12 extra» comes after 12', ['Chapter 13', 'Chapter 12 extra', 'Chapter 12', 'Omake: The beach', 'Chapter 11'], 'n:11=A x:omake-the-beach=A n:12=A x:extra~12=A n:13=A');
  ok('«extraterrestre», «Speciální»: no extra', ['Ch.2 - Eso es un extraterrestre', 'Ch.128 - Speciální den'].every((x) => !C.buildChapters({ lists: [L('A', [x])] }).rows[0].extra));
  ok('one group that calls chapter 12 an extra does not make it one', !C.buildChapters({ lists: [L('A', ['Extra 12']), L('B', ['Ch.12']), L('C', ['Ch.12'])] }).rows.find((r) => r.key === 'n:12').extra);
  for (const w of ['Epilogue', 'Q&A', 'Side Story', 'Notice']) N(`«${w} 2» counts its own`, [...seq(1, 2, (n) => `${w} ${n}`), ...seq(1, 3)], `n:1=A n:2=A n:3=A x:${w.toLowerCase().replace(/\W+/g, '-')}-1=A x:${w.toLowerCase().replace(/\W+/g, '-')}-2=A`);
  T('six side stories beside five chapters, and a source that has a chapter 6', { lists: [L('A', [...seq(1, 6, (n) => `Side Story ${n}`), ...seq(1, 5)]), L('B', seq(1, 7))] }, 'n:1=AB n:2=AB n:3=AB n:4=AB n:5=AB x:side-story-1=A x:side-story-2=A x:side-story-3=A x:side-story-4=A x:side-story-5=A x:side-story-6=A n:6=B n:7=B');
  for (const [what, a, b] of [['(1)', '第12話(1)', '第12話(2)'], ['①', '第12話①', '第12話②'], ['-1', '第12話-1', '第12話-2']]) N(`Japanese pieces: ${what}`, [b, a, '第11話'], 'n:11=A n:12=[#1=A #2=A]', { lang: 'ja' });
  N('12.1 to 12.10 are ten parts', seq(1, 10, (n) => `Ch.12.${n}`), `n:12=[${seq(1, 10, (n) => `#${n}=A`).reverse().join(' ')}]`); N('12.10 beside 12.1 is another one', ['Ch.12.10', 'Ch.12.9', 'Ch.12.1', 'Ch.12'], 'n:12=A n:12.1=A n:12.9=A x:12.10=A', {}, (t) => t.rows[3].title === '12.10');
  N('Arabic numbers in words', ['الفصل الثاني عشر: المطر', 'الفصل الحادي عشر', 'الفصل العاشر', 'الفصل الثاني', 'الفصل العشرون', 'الفصل الثاني والعشرون', 'الفصل المئة', 'الفصل الثاني بعد المئة', 'الفصل المئة والخامس', 'الفصل المئة والخامس والعشرون'], 'n:2=A n:10=A n:11=A n:12=A n:20=A n:22=A n:100=A n:102=A n:105=A n:125=A', { lang: 'ar' }, (t) => JSON.stringify(titles(t)) === '{"n:12":"المطر"}');
  ok('… and none rather than a wrong one', C.buildChapters({ lists: [L('A', ['الفصل الثالث بعد الألف', 'الفصل 4'], { lang: 'ar' })] }).rows.every((r) => r.number !== 3));
  for (const [lang, names, want, vols = ''] of [['fr', ['Tome 2 Chapitre 12 : Pluie', 'Tome 1 Chapitre 11'], '11 12', '12'], ['ru', ['Том 2 Глава 12 - Дождь', 'Том 1 Глава 11'], '11 12', '12'], ['ru', ['2 том 12 глава', '1 том 11 глава'], '11 12', '12'], ['ar', ['المجلد 2 الفصل 12', 'المجلد 1 الفصل 11'], '11 12', '12'], ['vi', ['Tập 2 Chương 12', 'Tập 1 Chương 11'], '11 12', '12'], ['ja', ['第3巻 第14話', '第2巻 第13話'], '13 14', '23'], ['pl', ['Tom 2 Rozdział 12', 'Tom 1 Rozdział 11'], '11 12', '12'],
    ['tr', ['Cilt 3 Bölüm 14', 'Cilt 2 Bölüm 13'], '13 14', '23'], ['tr', ['3. Cilt 14. Bölüm', '2. Cilt 13. Bölüm'], '13 14', '23'], ['tr', ['Bölüm 14', '13. Bölüm'], '13 14']]) { const t = C.buildChapters({ lists: [L('A', names, { lang })] }); same(`${lang}: ${names[0]}`, [t.rows.map((r) => r.number).join(' '), t.rows.map((r) => r.volume ?? '').join('')], [want, vols]); }
  same('a name that says only the number is no title', ['12. Bölüm', 'Rozdział 12', 'Kapitola 12', 'Capítol 12', 'چپتر 12', 'Том 2 Розділ 12', 'Tập 2 Chương 12', '[Season 1] Ep. 1 (ch. 1)', 'v02 c011', '第12話②', '🔒 Chapter 12', '🔒 Chapter 13 - Rain'].map((x) => C.buildChapters({ lists: [L('A', [x])] }).rows[0].title ?? null), [...Array(11).fill(null), 'Rain']);
  const lists = [L('A', again), L('B', seq(1, 10)), L('C', ['Chapter 12 extra', ...seq(1, 9)], { lang: 'ar' }), L('D', ['Oneshot', ...seq(3, 6)]), L('E', seq(1, 9, (n) => `Vol.${Math.ceil(n / 3)} Ch.${n}`), { edition: 'colour' })]; const table = JSON.stringify(C.buildChapters({ lists })); let turns = 0, other = 0;
  const perm = (xs) => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => perm([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]))); for (const p of perm(lists)) { turns++; if (JSON.stringify(C.buildChapters({ lists: p })) !== table) other++; }
  ok(`the same table in whatever order the sources answered (${turns} orders)`, turns === 120 && !other, other);

  /* ---- a real catalogue's uploads ---- */
  const feed = data('md-feed.json').map(([id, v, c, title, lang, groups, pages, at, external]) => ({ url: `/chapter/${id}`, name: [v && `Vol.${v}`, c && `Ch.${c}`, title && `- ${title}`].filter(Boolean).join(' '), lang, scanlator: groups, pages, at: Date.parse(at), access: external ? 'external' : 'open' }));
  const real = C.buildChapters({ lists: [{ sourceId: 'md', chapters: feed }] });
  same('260 real uploads in 30 languages: nine chapters and 7.5, none lost', [real.rows.map((r) => r.key).join(' '), real.rows.reduce((k, r) => k + r.releases.length, 0), real.resets], ['n:1 n:2 n:3 n:4 n:5 n:6 n:7 n:7.5 n:8 n:232', 260, false]);
  same('languages: the reader\'s own first', C.byLanguage(real.rows[0], ['ar', 'en']).slice(0, 2).map((x) => x.lang), ['ar', 'en'].filter((l) => real.rows[0].releases.some((r) => r.lang === l)).concat(real.rows[0].releases.some((r) => r.lang === 'ar') ? [] : ['pt-BR']));
  let pauses = 0; const later = await C.buildChaptersLater({ lists: [{ sourceId: 'md', chapters: feed.map((x) => ({ ...x })) }] }, undefined, async () => { pauses++; });
  ok('the same in small steps gives the same rows', JSON.stringify(later) === JSON.stringify(real)); const stop = new AbortController(); stop.abort();
  ok('… and stops when told', (await C.buildChaptersLater({ lists: [{ sourceId: 'md', chapters: feed }] }, stop.signal)) === null);

  /* ---- a one-shot: «Oneshot», 0, 1, no number, its own name, by however many ---- */
  const ups = Object.fromEntries(data('dupes-more.json').uploads.map((x) => [x.id, { sourceId: 'md', title: x.t, chapters: x.up.map(([c, title, lang, groups], i) => ({ url: `/${x.id}/${i}`, name: c ? `Ch.${c}${title && ` - ${title}`}` : title || 'Oneshot', lang, scanlator: groups })) }]));
  const single = (what, want, lists, oneshot) => same(what, C.buildChapters({ lists, ...(oneshot === undefined ? {} : { oneshot }) }).rows.map((r) => `${r.key}(${r.releases.length})`).join(' '), want);
  for (const [id, n] of [['2355a333', 4], ['06a37094', 7], ['e0511fc5', 10], ['984b53d5', 7], ['9ded1dbf', 3]]) {
    const more = [L('B', ['Chapter 1']), L('C', ['الفصل 0'], { lang: 'ar' }), L('D', [ups[id].title], { title: ups[id].title }), L('E', ['Chapter 0 - Oneshot'])];
    single(`${ups[id].title}: ${n} real uploads by several groups are one row`, `n:1(${n})`, [ups[id]]); single('… with «Chapter 1», «الفصل 0», its own name and «Chapter 0 - Oneshot» of other sources', `n:1(${n + 4})`, [ups[id], ...more]);
  }
  single('two halves of one, and a third who has it whole: 1 and 1.1 as they are, «Oneshot» with 1', 'n:1(6) n:1.1(4)', [ups['1841f400']], true);
  single('the catalogue calls it a one-shot: 0 and 1 of two sources are one, and its book', 'n:1(3)', [L('A', ['Ch.0']), L('B', ['Ch.1']), L('C', ['Vol.1'])], true);
  single('… but who has a 0 and a 1 has two', 'n:0(2) n:1(1)', [L('A', ['Ch.1', 'Ch.0']), L('B', ['Ch.0'])], true); single('… an afterword stays beside it', 'n:1(2) x:afterword~end(1)', [L('A', ['Afterword', 'Oneshot']), L('B', ['Ch.1'])], true);
  single('a series with its first chapter out and its one-shot in the same list: two', 'n:1(2) x:oneshot(1)', [L('A', [['Oneshot', { scanlator: 'X' }], ['Ch.1', { scanlator: 'Y' }]]), L('B', ['Ch.1'])], false);
  single('a one-shot among the chapters of a series: a row of its own', 'n:0(1) n:1(2) n:2(2)', [L('A', ['Ch.2', 'Ch.1', 'Oneshot']), L('B', ['Ch.2', 'Ch.1'])]);
  same('what a card says of it', [{ format: 'oneshot', ids: {} }, { format: 'manga', ids: { al: 1 } }, { format: 'manga', ids: {} }].map((w) => C.oneshot(w) ?? null), [true, false, null]);

  /* ---- one source by volumes, another by chapters: the same chapters ---- */
  const agg = Object.values(data('md-aggregate.json').sbr.volumes).map((v) => ({ volume: v.volume, chapters: Object.keys(v.chapters) })); const byVol = C.buildChapters({ outline: agg, lists: [L('V', ['Vol. 3', 'Vol. 2', 'Vol. 1']), L('B', Array.from({ length: 17 }, (_, i) => `Ch.${17 - i}`))] });
  same('volumes alone and chapters alone meet by the catalogue\'s volumes: each volume knows its chapters, each chapter its volume', [byVol.rows.length, byVol.volumes.map((v) => [v.key, v.spans]), byVol.rows.map((r) => r.volume).join('')], [17, [['vol:1', [1, 5]], ['vol:2', [6, 11]], ['vol:3', [12, 17]]], '11111222222333333']);

  /* ---- the same upload in two places ---- */
  const D = 86400_000, R = (o) => ({ id: `${o.s}|${o.u ?? '/1'}`, lang: 'en', groups: ['A Scans'], edition: 'main', access: 'open', places: [{ sourceId: o.s, url: o.u ?? '/1', access: o.access ?? 'open' }], covers: 'whole', ...o });
  const J = (...xs) => C.joinReleases(xs.map(R)).map((r) => r.places.map((p) => p.sourceId).join('+')).join(' ');
  same('joined: same group and pages within one', J({ s: 'a', pages: 20 }, { s: 'b', pages: 21, groups: ['A scanlation'] }), 'a+b');
  same('not joined: pages differ, whatever the dates', J({ s: 'a', pages: 20, at: D }, { s: 'b', pages: 30, at: D }), 'a b');
  same('joined: pages unknown, dates within two days; not later', [J({ s: 'a', at: D }, { s: 'b', at: 2 * D }), J({ s: 'a', at: D }, { s: 'b', at: 5 * D })], ['a+b', 'a b']);
  same('no group named: only when pages and date both agree', [J({ s: 'a', groups: [], pages: 20 }, { s: 'b', groups: [], pages: 20 }), J({ s: 'a', groups: [], pages: 20, at: D }, { s: 'b', groups: [], pages: 20, at: D })], ['a b', 'a+b']);
  same('never joined: another language, edition, group or version; two uploads of one source', [J({ s: 'a', pages: 9 }, { s: 'b', pages: 9, lang: 'ar' }), J({ s: 'a', pages: 9 }, { s: 'b', pages: 9, edition: 'colour' }), J({ s: 'a', pages: 9 }, { s: 'b', pages: 9, groups: ['B'] }), J({ s: 'a', pages: 9 }, { s: 'b', pages: 9, version: 2 }), J({ s: 'a', pages: 9 }, { s: 'a', u: '/2', pages: 9 })], ['a b', 'a b', 'a b', 'a b', 'a a']);
  same('the same upstream id through two repositories is one, the open place first', C.joinReleases([R({ s: 'a', upstream: 'u1', access: 'locked' }), R({ s: 'b', upstream: 'u1', groups: [] })]).map((r) => [r.access, r.places.map((p) => p.sourceId).join('+'), r.groups.join()]), [['open', 'b+a', 'A Scans']]);
  same('groups: split, «no group» left out', [C.splitGroups('A Scans & B-Team, a scans'), C.splitGroups('No Group'), C.splitGroups(undefined)], [['A Scans', 'B-Team'], [], []]);

  // One that names nobody, whose chapters are as long as one group's in at least three places and nowhere else.
  const lens = [20, 24, 31, 19]; const kin = (theirs, o = {}) => { const t = C.buildChapters({ lists: [L('A', lens.map((p, i) => [`Ch.${4 - i}`, { pages: p, scanlator: 'Dock' }])), L('B', theirs.map((p, i) => [`Ch.${4 - i}`, { pages: p, scanlator: o.who }]))] }); return t.rows.map((r) => r.releases.length).join(''); };
  same('no group named, as long as one group\'s chapters in three places: its uploads, also where nobody counted', [kin(lens), kin([20, 24, 31, undefined]), kin([20, undefined, undefined, undefined])], ['1111', '1111', '2222']);
  same('… not when one differs, not when all are equally long, not when another group is named', [kin([20, 24, 31, 40]), kin(lens, { who: 'Quay' }), (() => { const t = C.buildChapters({ lists: ['A', 'B'].map((id, k) => L(id, seq(1, 4).map((x) => [x, { pages: 20, ...(k ? {} : { scanlator: 'Dock' }) }]))) }); return t.rows.map((r) => r.releases.length).join(''); })()], ['2222', '2222', '2222']);

  /* ---- what an upload says of itself ---- */
  const mk = (s) => { const { groups, marks, uploader, lang, gone } = C.readMakers(s); return [groups.join('+'), marks.join('+'), uploader ?? '', lang ?? '', gone ? 'gone' : ''].join('|').replace(/\|+$/, ''); };
  same('names that are no group, in the usual languages', ['No Group', 'Sin grupo', 'Sem grupo', 'Нет группы', 'بدون مجموعة', 'グループなし', '无', '', undefined].map(mk), Array(9).fill(''));
  same('who put it up is no group', ['Uploaded by Ana', 'Subido por Ana', 'Enviado por Ana', 'Загрузил Ana'].map(mk), Array(4).fill('||Ana'));
  same('official, a publisher, a machine; «Ai» is a name', ['Official', 'Traducción Oficial', '公式', 'Viz', 'MTL', 'Dock & AI Translation', 'Ai Scans', 'Dock (MTL)'].map(mk), ['|official', '|official', '|official', 'Viz|official', '|machine', 'Dock|machine', 'Ai Scans', 'Dock (MTL)|machine']);
  same('a language before the group; not there any more', ['[en] Dock & Quay', '[pt-br] No Group', 'UNAVAILABLE - Dock'].map(mk), ['Dock+Quay|||en', '|||pt-BR', 'Dock||||gone']);
  same('a lock before or after the name, or the word in brackets: perhaps paid', ['🔒 Chapter 12', 'Chapter 12 🔒', 'Capítulo 12 (VIP)', '🔓 Chapter 12', 'Chapter 12 (Premium): Rain', 'Глава 12 (Платно)', 'Chapter 12: VIP Room'].map((x) => { const r = C.readLock(x); return `${r.name}${r.paid ? ' $' : ''}`; }), ['Chapter 12 $', 'Chapter 12 $', 'Capítulo 12 $', 'Chapter 12', 'Chapter 12 : Rain $', 'Глава 12 $', 'Chapter 12: VIP Room']);
  const said = C.buildChapters({ lists: [L('A', [['🔒 Ch.2: Rain', { scanlator: 'Uploaded by Ana' }], ['Ch.1 (Uncensored)', { scanlator: '[ar] Dock' }]], { lang: 'all', marks: C.sourceMarks({ pkg: 'some.prefix.ja.shonenjumpplus' }) })] }).rows.map((r) => r.releases[0]);
  same('… all of it on the release', said.map((r) => [r.marks, r.uploader ?? null, r.lang, r.groups, r.title ?? null]), [[['uncensored', 'publisher'], null, 'ar', ['Dock'], null], [['paid', 'publisher'], 'Ana', 'und', [], 'Rain']]);
  same('an extension\'s own marks', [{ pkg: 'x.y.all.mangaplus' }, { pkg: 'x.y.en.made', name: 'Made MTL' }, { pkg: 'x.y.en.made', name: 'Made' }, {}].map(C.sourceMarks), [['publisher'], ['machine'], [], []]);

  /* ---- what is read first ---- */
  const row = { key: 'n:1', number: 1, order: 1, releases: [R({ s: 'c', u: '/v1', groups: ['G'], pages: 20, at: 9 }), R({ s: 'c', u: '/v2', groups: ['G'], version: 2, pages: 18, at: 1 }), R({ s: 'x', groups: ['Out'], access: 'external', pages: 99 }), R({ s: 'b', groups: ['H'], pages: 40 }), R({ s: 'd', lang: 'ar', groups: ['ع'] })] };
  const first = (p) => { const c = C.pick(row, p); return c && c.releases[0].id; };
  same('order: the newest version; the remembered group; the user\'s sources; another language; none', [first({ lang: 'en' }), first({ lang: 'en', groups: ['H scans'] }), first({ lang: 'en', sources: ['b', 'c'] }), first({ languages: ['fr', 'ar'] }), first({ lang: 'fr' })], ['c|/v2', 'b|/1', 'b|/1', 'd|/1', null]);
  same('… then the newest; more pages are no better: they may be adverts', [[{ s: 'a', pages: 9, at: 2 }, { s: 'b', pages: 12, at: 1 }], [{ s: 'a', pages: 9, at: 1 }, { s: 'b', pages: 9, at: 2 }]].map((x) => x.map(R).sort((a, b) => C.compareReleases(a, b))[0].id), ['a|/1', 'b|/1']);
  ok('v2 takes the place of v1, which stays under «older»', !C.choicesOf(row).some((c) => c.releases[0].id === 'c|/v1') && C.choicesOf(row, {}, true).some((c) => c.releases[0].id === 'c|/v1') && [...C.olderVersions(row.releases)].join() === 'c|/v1');
  ok('what opens outside is last and never read by itself', C.choicesOf(row, { lang: 'en', groups: ['Out'] }).at(-1).access === 'external' && first({ lang: 'en', groups: ['Out'] }) === 'c|/v2');
  const half = C.buildChapters({ lists: [L('A', [['Ch.12.2', { scanlator: 'G' }], ['Ch.12.1', { scanlator: 'G' }], ['Ch.11', { scanlator: 'G' }]]), L('B', [['Ch.12.1', { scanlator: 'H' }]]), L('C', [['Ch.12', { scanlator: 'W' }]])] });
  ok('half a chapter comes after a whole one, even from the remembered group', C.pick(half.rows[1], { lang: 'en', groups: ['H'] }).groups[0] !== 'H' && C.choicesOf(half.rows[1], { groups: ['H'] }).at(-1).complete === false);

  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
