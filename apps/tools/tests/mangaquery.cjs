// What is asked of the manga sources (src/manga/query.ts), in node with made-up names:
//   · typed: -manhwa, -tag:"time travel", author:, year:2015-2020, lang:ar, chapters:>50, in the app's five languages;
//   · a link and back gives the same query, for everything a query can hold;
//   · words for characters who are children can only be left out, by hand, typed, by link or by a tap;
//   · the last ten and the saved searches, the tags used, per profile, without the 18+ ones while the switch is off;
//   · «Always leave out»: put on a search, and lifted by asking for the very thing.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 700)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * from './query'; export { loadAliases } from './tagFind'; export { TAGS, tagById } from './tags';", resolveDir: path.join(SRC, 'manga'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

(async () => {
  const Q = await load(); const { emptyQuery, readTyped, parseTyped, toLink, fromLink, chosenCount, setTri, nextTri, triOf, withLeftOut } = Q;
  const only = (to) => ({ ...emptyQuery(), ...to });

  /* typed */
  const typed = (line, to) => { const got = readTyped(line); return same(got, only(to)) ? null : [line, got]; };
  const table = (what, rows) => { const bad = rows.map(([l, to]) => typed(l, to)).filter(Boolean); ok(what, !bad.length, bad); };
  table('plain words stay the text, with their colons, hyphens and dashes', [['one piece', { text: 'one piece' }], ['Re:Zero', { text: 'Re:Zero' }], ['Spider-Man – Red', { text: 'Spider-Man – Red' }], ['Frieren: Beyond the End', { text: 'Frieren: Beyond the End' }], ['"silent moon"', { text: 'silent moon' }], ['isekai', { text: 'isekai' }], ['', {}], ['   ', {}]]);
  table('-word leaves out the type, tag or audience of that name, and stays text when there is none', [['-manhwa', { types: { manhwa: -1 } }], ['sword -harem -"school life"', { text: 'sword', tags: { harem: -1, 'school-life': -1 } }], ['-shounen', { audience: { shounen: -1 } }], ['-مانهوا سيف', { types: { manhwa: -1 }, text: 'سيف' }], ['-異世界', { tags: { isekai: -1 } }], ['-novel', { tags: { novel: -1 } }], ['moon -qwerty', { text: 'moon -qwerty' }]]);
  table('tag: and -tag:, quoted, several at once, repeated', [['-tag:"time travel"', { tags: { 'time-travel': -1 } }], ['tag:isekai,magic -tag:harem', { tags: { isekai: 1, magic: 1, harem: -1 } }], ['tag:“slice of life”', { tags: { 'slice-of-life': 1 } }], ['tag:manhwa', { types: { manhwa: 1 } }], ['type:manga -type:webtoon', { types: { manga: 1, webtoon: -1 } }], ['for:seinen', { audience: { seinen: 1 } }]]);
  table('people, years, chapters, score', [['author:"Aki Mori" author:tanaka', { authors: ['Aki Mori', 'tanaka'] }], ['artist:mori moon', { artists: ['mori'], text: 'moon' }], ['year:2015-2020', { years: [2015, 2020] }], ['year:2020-2015', { years: [2015, 2020] }], ['year:2019', { years: [2019, 2019] }], ['year:>=2015', { years: [2015, null] }], ['year:<2000', { years: [null, 1999] }], ['chapters:>50', { chapters: [51, null] }], ['chapters:50', { chapters: [50, null] }], ['chapters:10-40', { chapters: [10, 40] }], ['chapters:200+', { chapters: [200, null] }], ['score:8', { score: 80 }], ['score:75', { score: 75 }]]);
  table('language, origin, state, rating, source, library, order', [['lang:ar', { readIn: ['ar'] }], ['lang:arabic,en', { readIn: ['ar', 'en'] }], ['lang:pt-br', { readIn: ['pt-BR'] }], ['origin:ko -origin:zh', { origin: { ko: 1, zh: -1 } }], ['status:finished status:hiatus', { status: ['finished', 'hiatus'] }], ['-status:cancelled', { status: ['ongoing', 'finished', 'hiatus', 'upcoming'] }], ['rating:safe', { ratings: ['safe'] }], ['source:pinned', { sources: 'pinned' }], ['source:123 source:456', { sources: ['123', '456'] }], ['library:no', { inLibrary: -1 }], ['sort:latest', { sort: 'latest' }], ['-sort:title', { sort: 'title', ascending: true }]]);
  table('in Arabic, Japanese, Korean and Chinese', [['وسم:إيسيكاي -وسم:حريم', { tags: { isekai: 1, harem: -1 } }], ['لغة:العربية سنة:٢٠١٥-٢٠٢٠', { readIn: ['ar'], years: [2015, 2020] }], ['فصول:>٥٠', { chapters: [51, null] }], ['نوع:مانجا', { types: { manga: 1 } }], ['タグ：異世界 -タグ：ハーレム', { tags: { isekai: 1, harem: -1 } }], ['作者:「森 アキ」', { authors: ['森 アキ'] }], ['태그:무협 언어:한국어', { tags: { wuxia: 1 }, readIn: ['ko'] }], ['标签:异世界 状态:已完结', { tags: { isekai: 1 }, status: ['finished'] }]]);
  const p = parseTyped('moon tag:qwerty,isekai year:soon lang:klingonish'); ok('what is not understood is said, and not searched for', p.query.text === 'moon' && same(p.query.tags, { isekai: 1 }) && same(p.unknown, ['tag:qwerty', 'year:soon', 'lang:klingonish']), p);
  ok('another source\'s word is understood once the aliases are there', readTyped('-"artes marciales"').text === '-"artes marciales"'); await Q.loadAliases();
  table('… «artes marciales», «murim», «romcom»', [['-"artes marciales"', { tags: { 'martial-arts': -1 } }], ['tag:xuyên_không', { tags: { transmigration: 1 } }], ['tag:romcom', { tags: { romance: 1, comedy: 1 } }], ['-romcom', { text: '-romcom' }]]);

  /* links */
  const trip = (q) => { const back = fromLink(toLink(q)); return same(back, q) && toLink(back) === toLink(q); };
  const lines = ['one piece', 'سيف & قمر = 50% #1 +a,b', '-manhwa -tag:"time travel" author:"Mori, Aki" year:2015-2020 lang:ar chapters:>50', 'tag:isekai,magic -harem for:seinen status:finished rating:safe score:80 origin:ko -origin:zh source:pinned library:yes -sort:title', 'タグ：異世界 作者:「森 アキ」', 'type:manga artist:"O\'Neil (jr.)" source:98:7,x|y'];
  ok('what was typed comes back from its link', lines.every((l) => trip(readTyped(l))), lines.filter((l) => !trip(readTyped(l))).map((l) => [l, toLink(readTyped(l)), fromLink(toLink(readTyped(l)))]));
  ok('a link is short and reads well', toLink(readTyped('frieren tag:isekai -harem -manhwa')) === 'q=frieren&tags=-harem,isekai&type=-manhwa' && toLink(emptyQuery()) === '', toLink(readTyped('frieren tag:isekai -harem -manhwa')));
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const some = (l, n) => [...new Set(Array.from({ length: rnd(n + 1) }, () => l[rnd(l.length)]))]; const tri = (l, n) => Object.fromEntries(some(l, n).map((x) => [x, rnd(2) ? 1 : -1])); const rng = () => [[null, 5 + rnd(50)], [rnd(50), null], [rnd(20), 20 + rnd(90)]][rnd(3)];
  const plainTags = Q.TAGS.filter((x) => !x.young && x.group !== 'audience' && !x.adult).map((x) => x.id); const odd = [];
  for (let i = 0; i < 400; i++) {
    const q = { ...emptyQuery(), text: some(['moon', 'سيف', '魔法', 'a&b', '100%', '-x', 'c+d', '"q"'], 3).join(' '), tags: tri(plainTags, 6), yesMode: rnd(2) ? 'all' : 'any', noMode: rnd(2) ? 'any' : 'all', types: tri(Q.TYPES, 3), audience: tri(['shounen', 'josei'], 2), status: Q.STATUSES.filter(() => rnd(3) === 0), ratings: ['safe', 'suggestive'].filter(() => rnd(2)), readIn: some(['ar', 'en', 'pt-BR', 'zh-Hant'], 3).sort(), origin: tri(['ja', 'ko', 'zh'], 2), authors: some(['Mori, Aki', '森', 'A B'], 2), artists: some(['-x', 'ب'], 2), sources: ['all', 'pinned', ['1', '9'], ['x y']][rnd(4)], sort: Q.SORTS[rnd(Q.SORTS.length)] };
    if (rnd(2)) q.chapters = rng(); if (rnd(2)) q.years = rng(); if (rnd(2)) q.score = 10 + rnd(90); if (rnd(3) === 0) q.inLibrary = rnd(2) ? 1 : -1; if (rnd(2)) q.ascending = true;
    if (!trip(q)) odd.push([q, fromLink(toLink(q))]);
  }
  ok('400 made-up queries of every kind go through a link and back unchanged', !odd.length, odd[0]);
  ok('a whole address is read; what a newer version wrote, or a broken one, is passed over', same(fromLink('https://x.invalid/#/manga/search?q=moon&tags=isekai,-brandnew&zz=1&type=-manhwa,book&year=abc&sort=wild&q2'), only({ text: 'moon', tags: { isekai: 1 }, types: { manhwa: -1 } })) && same(fromLink('q=%E0%A4%A&tags=&=&&'), emptyQuery()), fromLink('https://x.invalid/#/manga/search?q=moon&tags=isekai,-brandnew&zz=1&type=-manhwa,book&year=abc&sort=wild&q2'));

  /* counting and tapping */
  ok('the number of things chosen (the words and the order do not count)', chosenCount(emptyQuery()) === 0 && chosenCount(readTyped('moon sort:title')) === 0 && chosenCount(readTyped('tag:isekai -harem -manhwa for:seinen status:finished year:2015-2020 chapters:>5 score:8 lang:ar,en origin:ja author:x source:pinned library:yes')) === 14, chosenCount(readTyped('tag:isekai -harem -manhwa for:seinen status:finished year:2015-2020 chapters:>5 score:8 lang:ar,en origin:ja author:x source:pinned library:yes')));
  let q = emptyQuery(); const walk = ['isekai', 'type:manhwa', 'shoujo'].map((id) => { const a = nextTri(q, id), b = nextTri(a, id), c = nextTri(b, id); return [triOf(a, id), triOf(b, id), triOf(c, id)]; });
  ok('a tap wants, the next leaves out, the third is off; a state is on or off', walk.every((w) => w[0] === 1 && w[1] === -1 && w[2] === undefined) && same(nextTri(q, 'status:finished').status, ['finished']) && same(nextTri(nextTri(q, 'status:finished'), 'status:finished').status, []), walk);

  /* characters who are children */
  const never = ['loli', 'shota'];
  ok('left out they can be: typed in any language, by a tap (one step), by link', ['-loli', '-lolicon', '-ロリ', '-لولي', '-tag:лоликон', '-"loli"'].every((s) => same(readTyped(s), only({ tags: { loli: -1 } }))) && ['-shotacon', '-ショタコン', '-شوتا'].every((s) => same(readTyped(s), only({ tags: { shota: -1 } }))) && never.every((id) => triOf(nextTri(q, id), id) === -1 && triOf(nextTri(nextTri(q, id), id), id) === undefined) && same(fromLink('tags=-loli,-shota').tags, { loli: -1, shota: -1 }), readTyped('-лоликон'));
  ok('wanted never: set, typed, by link', never.every((id) => same(setTri(q, id, 1), q)) && ['tag:loli', 'tag:shotacon', 'وسم:لولي', 'タグ：ロリ', '标签:萝莉', '태그:쇼타', 'tag:loli,shota'].every((s) => same(readTyped(s), emptyQuery())) && same(fromLink('tags=loli,shota,isekai').tags, { isekai: 1 }) && !toLink(fromLink('tags=loli')).includes('loli'));
  ok('typed as plain words they are not searched for; the rest of the line is', readTyped('moon lolicon').text === 'moon' && readTyped('ロリ').text === '' && readTyped('لولي قمر').text === 'قمر' && fromLink('q=shotacon+moon').text === 'moon' && readTyped('straight shota').text === 'straight');
  ok('asking for works for adults, the ordinary words go too, whichever was chosen first', triOf(setTri(setTri(q, 'smut', 1), 'primarily-teen-cast', 1), 'primarily-teen-cast') === undefined && triOf(setTri(setTri(q, 'primarily-child-cast', 1), 'rating:explicit', 1), 'primarily-child-cast') === undefined && triOf(setTri(setTri(q, 'kids', 1), 'hentai', 1), 'kids') === undefined && fromLink('q=schoolgirl+moon&rating=explicit').text === 'moon' && fromLink('q=school+girl&tags=hentai').text === '' && readTyped('tag:adult 女子高生').text === '');
  ok('and stay for everybody else\'s works', triOf(setTri(q, 'kids', 1), 'kids') === 1 && triOf(setTri(q, 'primarily-child-cast', 1), 'primarily-child-cast') === 1 && readTyped('schoolgirl moon').text === 'schoolgirl moon' && triOf(setTri(setTri(q, 'smut', -1), 'kids', 1), 'kids') === 1);

  /* the last and the saved searches */
  for (let i = 1; i <= 13; i++) Q.rememberSearch(readTyped(`moon${i}`)); Q.rememberSearch(readTyped('moon9')); Q.rememberSearch(emptyQuery());
  ok('the last ten searches, the newest first, each once, none empty', same(Q.recentSearches(false).map((x) => x.text), ['moon9', 'moon13', 'moon12', 'moon11', 'moon10', 'moon8', 'moon7', 'moon6', 'moon5', 'moon4']), Q.recentSearches(false).map((x) => x.text));
  Q.rememberSearch(readTyped('secret tag:smut')); Q.rememberSearch(fromLink('q=other&rating=erotica'));
  ok('one that asks for something for adults is there only with the switch on', Q.recentSearches(false).length === 8 && Q.recentSearches(true)[0].text === 'other' && Q.recentSearches(true)[1].text === 'secret' && Q.needsAdult(readTyped('tag:smut')) && !Q.needsAdult(readTyped('tag:ecchi -loli')));
  Q.forgetSearch(readTyped('moon9')); ok('one can be forgotten, or all', !Q.recentSearches(true).some((x) => x.text === 'moon9') && (Q.forgetSearch(), Q.recentSearches(true).length === 0));
  const a = Q.saveSearch('Long ones', readTyped('chapters:>200 -manhwa')); const b = Q.saveSearch('Nights', readTyped('tag:smut'), true); const c = Q.saveSearch('New', readTyped('sort:added'));
  ok('saved under a name, given back as queries', Q.savedSearches(true).length === 3 && same(Q.savedSearches(true)[0], { id: a, name: 'Long ones', query: readTyped('chapters:>200 -manhwa'), row: false }) && Q.savedSearches(false).every((x) => x.id !== b));
  Q.changeSaved(a, { name: 'Very long', row: true }); Q.moveSaved(c, a); const again = Q.saveSearch('new', readTyped('sort:latest'));
  ok('renamed, put into Discover, moved, written over by its name, removed', same(Q.savedSearches(true).map((x) => [x.id, x.name, x.row]), [[c, 'new', false], [a, 'Very long', true], [b, 'Nights', true]]) && again === c && Q.savedSearches(true)[0].query.sort === 'latest' && (Q.removeSaved(a), Q.savedSearches(true).length === 2) && Q.saveSearch('Fourth', readTyped('x')) !== a === true, Q.savedSearches(true));
  Q.saveSearch('nights', readTyped('moon')); ok('a hidden one is not written over by its name', Q.savedSearches(true).filter((x) => x.name.toLowerCase() === 'nights').length === 2);
  localStorage.removeItem('kt.manga.search.tags');
  for (const l of ['tag:isekai', 'tag:isekai -harem', 'tag:magic', 'tag:magic', 'tag:magic', 'tag:drama', 'tag:horror', 'tag:smut', 'for:josei', 'tag:sports']) Q.rememberSearch(readTyped(l));
  ok('the tags used last come first, then the ones used most; 18+ ones with the switch only', same(Q.usualTags(false), ['sports', 'josei', 'horror', 'drama', 'magic', 'isekai', 'harem']) && Q.usualTags(true).includes('smut') && Q.usualTags(false, 3).length === 3, Q.usualTags(false));
  localStorage.setItem('kt.manga.search.saved', '{"a":1}'); localStorage.setItem('kt.manga.search.recent', 'not json'); localStorage.setItem('kt.manga.leftOut', '[3]');
  ok('a broken store reads as an empty one', !Q.savedSearches(true).length && !Q.recentSearches(true).length && same(Q.leftOut(), { types: [], tags: [], groups: [], langs: [], sources: [] }));

  /* always left out */
  let told = 0; const stop = Q.onLeftOutChange(() => told++); Q.setLeftOut({ types: ['manhwa', 'novel'] }); Q.setLeftOut({ tags: ['harem', 'nonsense', 'kids'], groups: ['Some Group'], langs: ['zh'], sources: ['42'] }); stop(); Q.setLeftOut({});
  ok('kept piece by piece, and told', told === 2 && same(Q.leftOut(), { types: ['manhwa', 'novel'], tags: ['harem', 'kids'], groups: ['Some Group'], langs: ['zh'], sources: ['42'] }), [told, Q.leftOut()]);
  const h = withLeftOut(readTyped('moon tag:magic'));
  ok('put on a search: types, tags, audiences and languages in the query, groups and sources beside it', same(h.query, only({ text: 'moon', tags: { magic: 1, harem: -1, novel: -1 }, audience: { kids: -1 }, types: { manhwa: -1 }, origin: { zh: -1 } })) && same(h.tags, ['harem', 'kids', 'novel']) && same([h.types, h.langs, h.groups, h.sources], [['manhwa'], ['zh'], ['Some Group'], ['42']]), h);
  const lift = (l) => withLeftOut(readTyped(l));
  ok('asking for the very thing lifts it, and only it', lift('type:manhwa').query.types.manhwa === 1 && !lift('type:manhwa').types.length && lift('type:manhwa').query.tags.harem === -1 && lift('tag:harem').query.tags.harem === 1 && !lift('tag:harem').tags.includes('harem') && lift('type:novel').query.tags.novel === 1 && lift('for:kids').query.audience.kids === 1 && lift('origin:zh').query.origin.zh === 1 && !lift('source:42').sources.length && lift('harem').query.tags.harem === -1);
  ok('manhwa and Korean, manhua and Chinese lift each other', !lift('origin:ko').types.length && !lift('type:manhua').langs.length && lift('type:manhua').query.origin.zh === undefined, [lift('origin:ko'), lift('type:manhua')]);
  const m = withLeftOut({ ...readTyped('-drama -comedy'), noMode: 'all' });
  ok('«leave out what has all of these» is not changed by the lasting tags: they are for the results then', same(m.query.tags, { drama: -1, comedy: -1 }) && m.query.noMode === 'all' && m.tags.includes('harem'), m);
  ok('the reader\'s own query is never changed by it', same(readTyped('moon'), only({ text: 'moon' })) && chosenCount(readTyped('moon')) === 0);

  /* per profile */
  Q.rememberSearch(readTyped('first person')); localStorage.setItem('kt.profiles', JSON.stringify({ v: 1, active: 'p2', ask: false, list: [{ id: 'p1', name: 'A', color: 0, glyph: 0, created: 0 }, { id: 'p2', name: 'B', color: 1, glyph: 0, created: 0 }] }));
  ok('each profile has its own searches and its own list', !Q.recentSearches(true).length && !Q.leftOut().types.length && (Q.rememberSearch(readTyped('second person')), localStorage.getItem('kt.p.p2.manga.search.recent') === '["q=second+person"]'), [...localStorage.m.keys()]);

  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
