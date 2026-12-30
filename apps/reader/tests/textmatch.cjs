// node tests/textmatch.cjs: the rules by which the searches find words (src/textmatch.ts, src/clitics.ts, over the search
// form of src/formats/types.ts) — a hamza looked for as written, on whatever letter; punctuation and a footnote's number
// between two words; whole words with Arabic's joined particles and pronouns; the Quran's script; and the place a result
// is found again by. Plain Node, no browser.
const path = require('path'); const esbuild = require('esbuild');
const load = (code) => { const out = esbuild.buildSync({ stdin: { contents: code, resolveDir: path.resolve(__dirname, '../src'), loader: 'ts' }, bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', out)(m, m.exports, require); return m.exports; };
const { compile, waysOf, locate, tooShort, flat, searchFormOf, normalizeForSearch, lookupForms } = load("export * from './textmatch'; export * from './clitics'; export { searchFormOf, normalizeForSearch } from './formats/types';");
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const same = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), { got, want });
/** Every match of `q` in `text` as written, in one way (each: any of the words). */
const all = (q, text, o = {}, each = false) => {
  const raw = flat(text), norm = normalizeForSearch(raw), out = [];
  for (const term of compile(q, o, each)) {
    const t = term.raw ? raw : norm.text;
    for (let m = term.next(t, 0); m; m = term.next(t, m[0] + m[1])) out.push(term.raw ? raw.slice(m[0], m[0] + m[1]) : raw.slice(norm.map[m[0]], norm.map[Math.min(norm.map.length - 1, m[0] + m[1])]));
  }
  return out;
};
/** As a search does it: the first way that finds something. */
const find = (q, text, o = {}, each = false) => { for (const way of waysOf(q, o.exact)) { const r = all(q, text, { ...o, way }, each); if (r.length) return r; } return []; };

// ---- hamza
same('«ماء» is not «ما»', find('ماء', 'شرب ماء باردا كما قال فيما مضى من المال'), ['ماء']);
same('«ماء» with harakat, joined, on a seat', find('ماء', 'المَاءِ والدماء ومائه وماؤهم كما'), ['مَاءِ', 'ماء', 'مائ', 'ماؤ']);
same('«ما» still finds «ماء»', find('ما', 'شرب ماء'), ['ماء']);
same('«قراة» still finds «قراءة»', find('قراة', 'في قراءة نافع'), ['قراءة']);
same('«مسؤول» on every seat, «عروس» is no «رءوس»', [find('مسؤول', 'المسئول والمسؤول والمسءول'), find('رءوس', 'عروس ودروس'), find('رءوس', 'عروس ورؤوس ورءوس')], [['مسئول', 'مسؤول', 'مسءول'], ['روس', 'روس'], ['رؤوس', 'رءوس']]);
same('«شئ» and «شيء» are one word', [find('شئ', 'كل شيء وشئ والشيخ'), find('شيء', 'كل شئ وشيء وشيئا والشيخ تشير')], [['شيء', 'شئ'], ['شئ', 'شيء', 'شيئ']]);
same('«شيء» is not in «شأن», «نشأ», «شؤون», «شئت»', [find('شيء', 'شأن ونشأ وشؤون وشئت ثم شيء'), find('مسيء', 'مسألة ومسؤول والمسيء ومسيئون'), find('بريء', 'برأ وبرىء وبرئ وبريئا'), find('سيء', 'سيأتي سيؤدي سئل سيئة')], [['شيء'], ['مسيء', 'مسيئ'], ['برىء', 'برئ', 'بريئ'], ['سيئ']]);
same('… on the Quran\'s yeh, and in letters written apart', [find('شيء', 'مِن شَيۡءٖ وشَأۡنٖ شَيۡـٔٗا'), find('شيء', 'شي\u0654 شأن'), find('شئ', 'ما شئت')], [['شَيۡءٖ', 'شَيۡـٔٗ'], ['شي\u0654'], ['شئ']]);
same('a hamza written apart (U+0654)', find('مسؤول', 'المسو\u0654ول هنا'), ['مسو\u0654ول']);
same('none written with its hamza: looked for loosely', find('سماء', 'والسما فوقنا'), ['سما']);
same('«قال» needs no hamza: one way only', waysOf('قلت'), ['plain']);
// ---- between words
for (const t of ['قال الشيخ: كلمة', 'قال الشيخ(١) كلمة', 'قال الشيخ (12)، كلمة', 'قال الشيخ١ كلمة', 'قال الشيخ¹ كلمة', 'قال الشيخ.² كلمة', 'قال الشيخ [٤٦/ب] كلمة', 'قال  الشيخ\nكلمة', 'قال «الشيخ» كلمة', 'قَالَ الشَّيْخُ - كَلِمَةً', 'قال الشيخ- كلمة']) same(`a phrase over «${t.replace('\n', '⏎')}»`, find('قال الشيخ كلمة', t).length, 1);
same('… with a hamza in it too', find('قال العلماء كلمة', 'قال العُلماءُ(٣): كلمة'), ['قال العُلماءُ(٣): كلمة']);
same('… and the punctuation typed may be another', find('قال الشيخ، كلمة', 'قال الشيخ: كلمة'), ['قال الشيخ: كلمة']);
for (const t of ['قال الشيخ الكبير كلمة', 'قال الشيخ (الكبير) كلمة', 'قال الشيخكلمة', 'قال الشيخ ١٢ كلمة']) same(`not over «${t}»`, find('قال الشيخ كلمة', t).length, 0);
same('a number typed is that number', [find('سنة 3 كتب', 'سنة 31 كتب').length, find('سنة 3 كتب', 'سنة ٣ كتب').length, find('سنة 3 كتب', 'سنة 3.5 كتب').length], [0, 1, 0]);
{ const term = compile('آخر اول')[0]; ok('never over a block\'s end', !term.next('اخر\nاول', 0) && !!term.next('اخر. اول', 0)); }
same('letters exactly: only white space may differ', [find('قال الشيخ', 'قال  الشيخ', { exact: true }).length, find('قال الشيخ', 'قال: الشيخ', { exact: true }).length, find('قال', 'قَالَ', { exact: true }).length], [1, 0, 0]);
// ---- whole words
const W = { wholeWord: true };
same('whole: what is joined to the word is part of it', find('كتاب', 'والكتاب وبكتابهم وكتابه للكتاب كتابًا فبالكتاب', W), ['والكتاب', 'وبكتابهم', 'وكتابه', 'للكتاب', 'كتابًا', 'فبالكتاب']);
same('whole: other words are not', find('حال', 'استحال محال حالة أحوال الحالي رحال سحال', W), []);
same('whole: «كتابة» is not «كتاب», «مدرستهم» is «مدرسة»', [find('كتاب', 'الكتابة وكتابة', W), find('مدرسة', 'مدرستهم مدرست والمدرسة', W)], [[], ['مدرستهم', 'والمدرسة']]);
same('whole: س before a verb only', [find('حر', 'سحر', W), find('يقول', 'وسيقول', W)], [[], ['وسيقول']]);
// (Of two letters: what looks joined is mostly another word.)
same('whole: «له» is not «الله», «أن» not «كان», «حر» not «بحر»', [find('له', 'الله والله بالله لله لها وله له', W), find('أن', 'كان وكان الآن الان أنا بان فأن أنه', W), find('حر', 'بحر سحر حر والحر حرا وحر', W), find('يد', 'السيد سيد كيد يده', W), find('حق', 'ألحق إلحاق بحق الحق', W)], [['وله', 'له'], ['فأن', 'أنه'], ['حر', 'والحر', 'حرا', 'وحر'], ['يده'], ['بحق', 'الحق']]);
same('whole: … but «بأن», «لأنه», «وكأن», «لمن», «بما», «فلما» are', [find('أن', 'بأن لأنه وكأن فلأن', W), find('من', 'لمن وبمن منها ثمن الثمن', W), find('ما', 'بما لما كما فلما كلما', W)], [['بأن', 'لأنه', 'وكأن', 'فلأن'], ['لمن', 'وبمن', 'منها'], ['بما', 'لما', 'كما', 'فلما']]);
same('whole: a phrase that begins or ends with a short word', [find('له كتاب', 'رحمه الله كتاب وله كتاب', W), find('كتاب له', 'كتاب لها وكتاب له', W), find('الرجل في كتاب', 'الرجل في كتابه', W)], [['وله كتاب'], ['وكتاب له'], ['الرجل في كتابه']]);
same('whole: a phrase, a hamza, a footnote\'s number', [find('قال الشافعي', 'وقال الشافعي وقال الشافعيون', W), find('ماء', 'بالماء كما علماء', W), find('كتاب', 'الكتاب(١) الكتاب٢ ', W)], [['وقال الشافعي'], ['بالماء'], ['الكتاب', 'الكتاب']]);
same('whole: other scripts as before', [find('cat', 'cat concatenate Cats', W), find('cat', 'the cat.', W)], [['cat'], ['cat']]);
same('whole and exact: the letters as they are', [find('كتاب', 'والكتاب كتابٌ', { ...W, exact: true })], [['والكتاب']]);
same('each word by itself, once', find('قال الزنبورية قال', 'قال في الزنبورية', {}, true), ['قال', 'الزنبورية']);
same('a dash against an Arabic word is no hyphen', [find('الله ثم', 'رحمه الله- ثم قال').length, find('extraordinarily', 'an extraordi- narily rare').length], [1, 1]);
// ---- the Quran's script
same('a verse as it is typed', [find('ذلك الكتاب لا ريب', 'ذَٰلِكَ ٱلۡكِتَٰبُ لَا رَيۡبَۛ فِيهِ').length, find('وأقيموا الصلاة', 'وَأَقِيمُواْ ٱلصَّلَوٰةَ').length, find('مالك يوم', 'مَٰلِكِ يَوۡمِ').length], [1, 1, 1]);
same('… «يا» written joined to the next word there', [find('يا أيها الذين آمنوا', 'يَٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُواْ'), find('ويا قوم', 'وَيَٰقَوۡمِ لَآ'), find('ها أنتم', 'هَٰٓأَنتُمۡ'), find('يا أيها', 'يَأَيُّهَا بلا ألف، ذَٰلِكَ')], [['يَٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُواْ'], ['وَيَٰقَوۡمِ'], ['هَٰٓأَنتُمۡ'], []]);
same('… and «كاتب» is not «كتب»', find('كاتب', 'كتب الرجل'), []);
// ---- signs
same('small signs', [find('Quran', 'The Qurʾān').length, find('3.5%', 'بلغ ٣٫٥٪ عام').length, find('ʿAlī', 'Ali said').length], [1, 1, 1]);
same('one letter: only a Han one is a word', ['猫', 'م', 'a', 'か'].map(tooShort), [false, true, true, true]);
// ---- the place found again
{
  const form = searchFormOf('استحال الماء خمرا وهو على حال حسنة ثم\nحال دونه');
  const at = (p) => { const m = locate(form, { at: 0, ...p }); return m && form.slice(m[0] - 4, m[0] + m[1]); };
  same('the occurrence whose surroundings agree', at({ match: 'حال', before: 'خمرا وهو على ', after: ' حسنة ثم' }), 'علي حال');
  same('over a block\'s end', locate(form, { match: 'ثم حال', before: 'على حال حسنة', after: ' دونه', at: 0 }) !== null, true);
  same('never another word', at({ match: 'حال', before: 'قيل إنه ليس', after: ' بينهما كلام' }), null);
  const twice = searchFormOf('كذا وكذا '.repeat(9)); same('repeated words: the nearest to where it stood', locate(twice, { match: 'كذا', before: 'كذا وكذا كذا وكذا ', after: ' وكذا كذا وكذا', at: 0.5 })[0], 36);
}
same('words to look up', [lookupForms('والكتاب'), lookupForms('للكتاب'), lookupForms('والد'), lookupForms('بلد'), lookupForms('وفاء')], [['والكتاب', 'الكتاب', 'كتاب'], ['للكتاب', 'كتاب', 'لكتاب'], ['والد', 'الد'], ['بلد'], ['وفاء', 'فاء']]);
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
