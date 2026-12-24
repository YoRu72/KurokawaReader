// node tests/fontnetkind.cjs — what a font looks like (fontNet/kind.ts), read from the words of its name and from its
// letters, how near two looks are, and the open fonts offered for one (openFaces.ts). Alone (node); made-up fonts of
// chosen thickness and width built here; names that only say a kind.
const { makeFont, ARABIC, LATIN, JAPANESE, load, checks, bytes } = require('./fontfake.cjs');
(async () => {
  const { ok, end } = checks(); const M = await load("export * from '../../../../../shared/font-ts/kind'; export * from '../../../../../shared/font-ts/openFaces'; export { isBlocked } from '../../../../../shared/font-ts/normalise'; export { faceMark, sameMark, faceKey } from '../../../../../shared/font-ts/sfnt'; export { asFamily } from '../../../../../shared/font-ts/fontSet';");
  // ---- the words of a name
  const said = [['Foo Naskh', 'arabic', 'naskh'], ['خط فلان نسخ', 'arabic', 'naskh'], ['Made Kufi', 'arabic', 'kufi'], ['الكوفي المصنوع', 'arabic', 'kufi'], ['Foo Ruqaa', 'arabic', 'ruqaa'], ['خط الرقعة', 'arabic', 'ruqaa'], ['Bar Diwani', 'arabic', 'diwani'], ['Bar Thuluth', 'arabic', 'thuluth'], ['خط الثلث', 'arabic', 'thuluth'], ['Foo Nastaliq', 'arabic', 'nastaliq'], ['Foo Arabic Handwriting', 'arabic', 'hand'], ['Foo Arabic Sans', 'arabic', 'modern'], ['Foo Titr', 'arabic', 'display'],
    ['Foo Sans', 'latin', 'sans'], ['Foo Serif', 'latin', 'serif'], ['Foo Sans Serif', 'latin', 'sans'], ['Foo Slab', 'latin', 'serif'], ['Foo Mono', 'latin', 'mono'], ['Foo Handwritten', 'latin', 'hand'], ['Foo Marker', 'latin', 'hand'], ['Foo Poster', 'latin', 'display'], ['Foo Gothic', 'latin', 'sans'],
    ['Foo Gothic Std', 'cjk', 'gothic'], ['Foo Mincho', 'cjk', 'mincho'], ['作り物明朝', 'cjk', 'mincho'], ['作り物丸ゴシック', 'cjk', 'round'], ['Foo Maru Gothic', 'cjk', 'round'], ['作り物楷書', 'cjk', 'brush'], ['가짜 명조', 'cjk', 'mincho'], ['가짜 고딕', 'cjk', 'gothic'], ['Foo Kaiti SC', 'cjk', 'brush']];
  const bad = said.filter(([n, s, k]) => M.lookOfName(n, s)[s] !== k).map(([n, s, k]) => [n, k, M.lookOfName(n, s)]); ok(`${said.length} names each say their kind, in Latin, Arabic, Japanese and Korean letters`, !bad.length, bad);
  const w = (n) => M.lookOfName(n).weight; ok('…and their weight and width', w('Foo Sans Heavy') === 900 && w('Foo Light') === 300 && w('Foo Fat') === 850 && w('Foo Sans') === null && M.lookOfName('Foo Sans Condensed').width === 76 && M.lookOfName('Foo Extended').width === 122);
  ok('a foundry\'s mark says it only half; a name of no such word says nothing', M.lookOfName('AF_El Foobar', 'arabic').arabic === 'display' && M.lookOfName('AF_El Foobar', 'arabic').sure === 0.5 && !M.tellsLook(M.lookOfName('Foobar Quux', 'arabic'), 'arabic') && !M.tellsLook(M.lookOfName('Foobar Quux', 'latin'), 'latin'));
  // ---- the file
  const look = (o, n = 'Made Up') => M.lookOfFile(bytes(makeFont(n, o)));
  const ws = [20, 45, 80, 130, 190].map((stem) => look({ stem }).weight); ok(`thicker strokes read as heavier (${ws})`, ws.every((x, i) => !i || x > ws[i - 1]) && ws[0] < 250 && ws[4] >= 800, ws);
  ok('…whatever the file says of itself: a thin drawing marked «black» is thin', look({ stem: 30, weight: 900 }).weight < 300);
  ok('a narrow one, a wide one', look({ box: [260, 560], adv: 320 }).width < 75 && look({ box: [760, 560], adv: 860 }).width > 130, [look({ box: [260, 560], adv: 320 }).width, look({ box: [760, 560], adv: 860 }).width]);
  ok('its kind by its name, then by what it says of itself, then by its letters', look({}, 'Made Serif').latin === 'serif' && look({ panose: [3, 1, 1, 1, 1, 1, 1, 1, 1, 1] }).latin === 'hand' && look({}).latin === 'mono' /* (every letter as wide) */);
  ok('an Arabic face of straight edges is a modern one; with a kind in its name, that kind', look({ chars: ARABIC }).arabic === 'modern' && look({ chars: ARABIC }, 'Made Thuluth').arabic === 'thuluth' && look({ chars: ARABIC }).latin === undefined);
  ok('a file of no letters, and one that is no font, say nothing', M.lookOfFile(new Uint8Array(40)).sure === 0 && M.lookOfFile(bytes(makeFont('Made Up', { without: ['cmap'] }))).sure === 0);
  // ---- how near
  const L = (kind, weight, width = 100) => ({ arabic: kind, weight, width, sure: 1 }); const n = (a, b) => M.nearness(a, b, 'arabic');
  ok('a heavy display title is nearer a heavy display face than a thin text one, and nearer a heavy modern one than that', n(L('display', 900), L('display', 770)) > n(L('display', 900), L('modern', 900)) && n(L('display', 900), L('modern', 900)) > n(L('display', 900), L('naskh', 400)) && n(L('naskh', 400), L('naskh', 400)) === 1);
  // ---- the open ones
  const top = (name, hand, subsets) => M.nearestOpen(M.lookOfName(name, hand), hand, subsets, 3, name).map((x) => x.ask);
  ok('open fonts offered by kind, the family of several weights by the word of the nearest', top('Foo Kufi Bold', 'arabic')[0] === 'Noto Kufi Arabic Bold' && top('Foo Ruqaa', 'arabic')[0] === 'Aref Ruqaa' && top('Foo Titr', 'arabic')[0] === 'Lalezar' && top('Foo Sans Black', 'latin')[0] === 'Inter Black', [top('Foo Kufi Bold', 'arabic'), top('Foo Titr', 'arabic')]);
  ok('…with the letters of the lines: Japanese, Korean, Chinese', top('Foo Mincho', 'cjk', ['latin', 'japanese'])[0] === 'Noto Serif JP' && top('Foo Gothic Std', 'cjk', ['korean'])[0] === 'Noto Sans KR' && top('Foo Mincho', 'cjk', ['chinese-simplified'])[0] === 'Noto Serif SC');
  const all = ['arabic', 'latin', 'cjk'].flatMap((x) => M.openFaces(x)); ok(`${all.length} open fonts listed, each once, none of the families never drawn`, new Set(all.map((x) => x.family)).size === all.length && !all.some((x) => M.isBlocked(x.family)) && all.length > 60);
  ok('a family never drawn is known behind a mark, a word or in Arabic letters; one that only sounds alike is not', ['Amiri', 'AMIRI Quran', 'XX_Amiri Bold', 'الخط الأميري', 'أميري', 'اميري'].every(M.isBlocked) && !['Samiri', 'أميرة', 'Ameer', 'Amir Kufi'].some(M.isBlocked), ['Amiri', 'AMIRI Quran', 'XX_Amiri Bold', 'الخط الأميري', 'أميري', 'اميري', 'Samiri', 'أميرة'].map((x) => [x, M.isBlocked(x)]));
  // ---- the same face in another file
  const a = bytes(makeFont('Made Up')); const m = M.faceMark(a); ok('the same face under another name, or with other tables, measures the same; another face does not', M.sameMark(m, M.faceMark(M.asFamily(a, 'Asked So'))) && M.faceKey(a) === M.faceKey(M.asFamily(a, 'Asked So')) && !M.sameMark(m, M.faceMark(bytes(makeFont('Made Up', { stem: 95 })))) && !M.sameMark(M.faceMark(new Uint8Array(20)), []));
  void LATIN; void JAPANESE; end();
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
