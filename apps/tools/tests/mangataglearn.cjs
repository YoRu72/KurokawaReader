// Tags the Manga section learns by itself (src/manga/tagLearn.ts, tagRules.ts), in node, with made-up extensions:
//   · what is a tag and what is an order, a state, a day, a year, a letter, a language, a country, a person, an advert;
//   · which lists teach: a list of genres does, a list of authors or of everything a gallery's visitors typed does not;
//   · spellings united, extensions counted once, a repository's words gone with it, kept over a restart;
//   · every source is told exactly what it wrote; the reader's own hand unites and parts;
//   · 18+ words only with the switch, words about children never;
//   · tagById, wordsOf, findTags and a query's link know the learned tags without being told.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 700)); if (c) passes++; else fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const meta = new Map(); const store = new Map(); let bundle;
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
globalThis.__meta = { get: async (k) => { const v = meta.get(k); return v === undefined ? undefined : JSON.parse(v); }, set: async (k, v) => void meta.set(k, JSON.stringify(v)) };
/** The app started anew: the same device, nothing in memory. */
const start = async () => {
  bundle ??= (await esb.build({
    stdin: { contents: "export * from './tags'; export * from './tagFind'; export * from './tagRules'; export * from './tagLearn'; export * as Q from './query';", resolveDir: path.join(SRC, 'manga'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const db = { getMeta: (k) => globalThis.__meta.get(k), setMeta: (k, v) => globalThis.__meta.set(k, v) };' })); } }],
  })).outputFiles[0].text;
  const mod = { exports: {} }; new Function('module', 'exports', 'require', bundle)(mod, mod.exports, require); return mod.exports;
};

const tri = (name, words) => ({ kind: 'group', name, fields: words.map((w) => ({ kind: 'tri', name: w, state: 0 })) });
const select = (name, values) => ({ kind: 'select', name, values, state: 0 });
const COMMON = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Horror', 'Mystery', 'School Life', 'Isekai'];

(async () => {
  let T = await start(); await T.loadLearned();
  const names = (o = {}) => T.learnedTags({ adult: false, ...o }).tags.map((x) => x.name);
  const id = (label) => T.wordsOf(label)?.[0];

  // ---- a word
  const kind = (s) => { const j = T.judge(s); return 'tag' in j ? 'tag' : j.not; };
  const say = (want, list) => { const bad = list.filter((s) => kind(s) !== want).map((s) => [s, kind(s)]); return [!bad.length, bad]; };
  const GOOD = ['Weaponsmith', 'Short Hair', 'Night Market', 'Moon Shrine', '切ない夜', '腦洞', 'Готика', 'Trauma', '綺麗め女子', '성좌물', 'Sword and Tea', 'Lucid Dream', 'Emperor\'s daughter'];
  ok('words nobody told the app of are tags', ...say('tag', GOOD));
  const NOT = {
    order: ['Most Viewed', 'A-Z', 'Sort by date added', 'Más vistos', 'Terbaru', 'الأكثر مشاهدة', '人気順', '최신순', 'Популярные', 'Mới cập nhật', 'ยอดนิยม'],
    state: ['Season 2', 'En cours de publication', '新刊発売中', 'Devam Ediyor Mu'], time: ['Weekly picks', '月曜日', '목요일', 'Mingguan'],
    number: ['2019', '1990s', '18+', '100+ chapters', '第1話', '-'], letter: ['A', 'ㄱ', 'z'],
    place: ['English', 'Français', '日本', 'Asian Girls', 'Türkçe', 'العربية', 'Javanese', 'January', '금요일'],
    shop: ['Free', 'VIP', '期間限定無料', 'Exclusive', 'Download app', '新人賞', 'Editor\'s choice'], press: ['Raw scans', 'Weekly Shounen Magazine Edition', '少年誌', '汉化', 'Studio Aki'],
    button: ['N/A', 'Select genre', 'Unknown', 'なし', '선택', 'Any tag', 'Otros'], series: ['Naruto Shippuden', 'Pokemon', '東方Project'], name: ['Ahri Hentai', 'Ben Comics', 'Brother'],
    odd: ['artist:somebody', 'language: english', 'character:somebody', 'https://example.org', 'Join us!!!', '{name}', 'Law/Politics/Economy/Business'],
    child: ['Loli', 'lolicon', 'Shotacon', 'ロリ', '萝莉', 'female:lolicon', 'лоликон', 'JC', 'JK', 'js'],
  };
  for (const [k, list] of Object.entries(NOT)) {
    // (What matters is that none is a tag; which of two reasons is given first does not.)
    const bad = list.filter((s) => kind(s) === 'tag' || (k === 'child' && kind(s) !== 'child')); ok(`no tag: ${k}`, !bad.length, bad.map((s) => [s, kind(s)]));
  }
  const ids = (s) => T.judge(s).ids;
  ok('a known tag in other clothes is that tag: beside a filler, misspelt, two side by side', same(ids('Josei Manga'), ['josei']) && same(ids('Tregédia'), ['tragedy']) && same(ids('Delinguents'), ['delinquents']) && same(ids('Comedy Romance Slice Of Life'), ['comedy', 'romance', 'slice-of-life']) && same(ids('female:Tomboy'), ['tomboy']), [ids('Josei Manga'), ids('Tregédia'), ids('Delinguents'), ids('Comedy Romance Slice Of Life'), ids('female:Tomboy')]);
  ok('a label without its count, its ornaments, its translation', T.cleaned('✨ Night Market (1,204)').name === 'Night Market' && same(T.cleaned('Sword Tea (剣茶)').also, ['剣茶']) && T.cleaned('female:night_market').name === 'night market' && same(T.cleaned('Night Market | Yoichi').also, ['Yoichi']), T.cleaned('✨ Night Market (1,204)'));
  ok('one key for every spelling', new Set(['Night Market', 'night-markets', 'NIGHT_MARKET', 'Níght market'].map((s) => T.tagKey(s.replace(/_/g, ' ')))).size === 1);

  ok('a short word is not taken for one for adults because a letter is missing', !(ids('Hanga') ?? []).some((i) => T.tagById(i)?.adult) && same(ids('Pornhua'), ['hentai']), [ids('Hanga'), ids('Pornhua')]);

  // ---- a list
  ok('a filter\'s name says what its words are', T.aboutList('Genres') === 'tags' && T.aboutList('ジャンル') === 'tags' && T.aboutList('التصنيفات') === 'tags' && T.aboutList('Sort by') === 'other' && T.aboutList('Trạng thái') === 'other' && T.aboutList('Artists') === 'other' && T.aboutList('الحالة') === 'other' && T.aboutList('More') === 'open');
  T.learnTags({ sourceId: 'a1', pkg: 'a', adult: false, name: 'Tea House', fields: [
    { kind: 'header', name: 'Ignored if text is typed' }, { kind: 'text', name: 'Author', state: '' }, { kind: 'sort', name: 'Sort', values: ['Nightly', 'Wobbly'], state: null },
    tri('Genres', [...COMMON, 'Night Market', 'weapon-smiths', 'Most Viewed', '2019', 'Tea House', 'Loli']), select('Status', ['All', 'Ongoing', 'Napping']), select('Artist', ['Kaneda Ryo', 'Aki Tanaka']), select('Year', ['2020', 'Old times']),
  ] });
  await T.settled();
  ok('the unknown words of its list of genres are learned; nothing of its sort, state, artists, years, nor its own name', same(names().sort(), ['Night Market', 'Weapon-Smiths']), names());
  T.learnTags({ sourceId: 'cloud', pkg: 'cloud', adult: false, fields: [tri('Tags', ['Action', 'Comedy', 'Drama', ...Array.from({ length: 60 }, (_, i) => `Zorb${'abcdefghij'[i % 10]}${'klmnop'[i % 6]}ax ${'qrstuv'[i % 6]}um`), 'Night markets'])] });
  T.learnTags({ sourceId: 'names', pkg: 'names', adult: false, fields: [select('Who', ['Miru Kado', 'Sen Abe', 'Action', 'Oto Rin', 'Ume Kai'])] }); await T.settled();
  ok('a cloud of everything teaches nothing new, but counts for what a list of tags has', names().length === 2 && T.learnedTags({ adult: false }).tags[0].name === 'Night Market' && T.learnedTags({ adult: false }).tags[0].sources === 2, T.learnedTags({ adult: false }).tags);

  // ---- counting and uniting
  for (const l of ['ja', 'en', 'fr']) T.learnTags({ sourceId: `b-${l}`, pkg: 'b', adult: false, fields: [tri('Genre', [...COMMON, 'night_market', 'Weaponsmith', 'Sword Tea | Kencha'])] });
  T.learnTags({ sourceId: 'c1', pkg: 'c', adult: false, fields: [select('Kategori', ['Hepsi', ...COMMON, 'NIGHT MARKET', 'Kencha', 'Готика'])] }); await T.settled();
  const night = T.learnedTags({ adult: false }).tags[0];
  ok('three languages of one extension count once; the commonest are first', night.name === 'Night Market' && night.sources === 4 && same(names().slice(1, 3).sort(), ['Kencha', 'Weaponsmith']) && T.learnedTags({ adult: false }).tags[1].sources === 2, T.learnedTags({ adult: false }).tags);
  ok('two names a source wrote together are one tag, found by either', id('Kencha') === id('Sword Tea') && T.learnedTags({ adult: false, text: 'kench' }).tags[0]?.spellings.includes('Sword Tea'), [id('Kencha'), id('Sword Tea')]);
  ok('each source is given back exactly what it wrote', same(['a1', 'b-ja', 'c1', 'cloud'].map((s) => T.spellingsAt(night.id, s).filters), [['Night Market'], ['night_market'], ['NIGHT MARKET'], ['Night markets']]) && same(T.spellingsAt(id('Sword Tea'), 'b-en').filters, ['Sword Tea | Kencha']) && !T.spellingsAt(night.id, 'names').filters.length, T.spellingsAt(night.id, 'c1'));
  ok('in pages, by name, and in the reader\'s writing first among equals', T.learnedTags({ adult: false, from: 1, count: 1 }).tags.length === 1 && T.learnedTags({ adult: false, count: 1 }).total === names().length && same(names({ order: 'name' }), [...names()].sort()) && names({ lang: 'en' }).at(-1) === 'Готика', names());

  // ---- the rest of the app
  ok('tagById, tagName and wordsOf know it', T.tagById(night.id)?.group === 'more' && T.tagName(night.id, 'ar') === 'Night Market' && same(T.wordsOf('night-markets'), [night.id]) && T.catalogueWords('Night Market') === null);
  ok('«Find a tag» finds it after the catalogue\'s own, by a slip too', T.findTags('night market', { lang: 'en', adult: false })[0]?.id === night.id && T.findTags('nigth markt', { lang: 'en', adult: false })[0]?.id === night.id && T.findTags('ma', { lang: 'en', adult: false })[0].id !== night.id, T.findTags('nigth markt', { lang: 'en', adult: false }));
  let q = T.Q.setTri(T.Q.setTri(T.Q.emptyQuery(), night.id, 1), id('Готика'), -1);
  ok('wanted, left out, through a link and back', T.Q.triOf(q, night.id) === 1 && T.Q.triOf(q, id('Готика')) === -1 && same(T.Q.fromLink(T.Q.toLink(q)).tags, q.tags), [q.tags, T.Q.toLink(q)]);

  // ---- the reader's hand
  const smith = id('Weaponsmith'); let told = 0; const off = T.onLearned(() => told++);
  ok('two are made one, their extensions added; an old id still means it', T.sameTag(smith, night.id) && id('Weaponsmith') === night.id && T.tagById(smith).id === night.id && T.spellingsAt(night.id, 'b-en').filters.length === 2, T.learnedTags({ adult: false }).tags);
  ok('a query made before turns to the new one', same(Object.keys(T.Q.clean({ ...T.Q.emptyQuery(), tags: { [smith]: 1 } }).tags), [night.id]));
  T.apartTag(smith, night.id); ok('and parted again', id('Weaponsmith') === smith && id('Night Market') === night.id);
  T.sameTag(smith, night.id);
  T.Q.setLeftOut({ tags: [smith] }); const wants = T.Q.setTri(T.Q.emptyQuery(), smith, 1);
  ok('an old id and the new one are one thing: shown as wanted, put off again, left out for good', T.Q.triOf(wants, smith) === 1 && !Object.keys(T.Q.setTri(wants, smith, undefined).tags).length && same(T.Q.leftOut().tags, [night.id]) && same(T.Q.withLeftOut(T.Q.emptyQuery()).tags, [night.id]), [wants.tags, T.Q.leftOut().tags]);
  T.apartTag(smith, night.id); T.Q.setLeftOut({ tags: [] });
  const kencha = id('Kencha'); T.apartTag('~kencha', '~swordtea'); ok('what a source wrote together can be parted as well', id('Kencha') !== id('Sword Tea') && !!id('Kencha'), [kencha, id('Kencha'), id('Sword Tea')]);
  ok('one is said to be a known tag: it is that one now, at every source', T.sameTag(smith, 'swordplay') && id('Weaponsmith') === 'swordplay' && !names().includes('Weaponsmith') && same(T.spellingsAt('swordplay', 'b-fr').filters, ['Weaponsmith']) && !T.sameTag('action', 'drama'), id('Weaponsmith'));
  ok('what the reader united is listed, by name, to be parted again', same(T.madeSame(), [{ a: smith, b: 'swordplay' }]) && T.tagName(smith, 'en') === 'Weaponsmith', [T.madeSame(), T.tagName(smith, 'en')]);
  await new Promise((r) => setTimeout(r, 90)); ok('a panel that is open is told, once for many changes', told === 1, told); off();

  // ---- works
  const work = (n, genres, more = {}) => ({ url: `/w/${n}`, genres, ...more }); const usual = ['Action', 'Comedy', 'Drama', 'Fantasy', 'Romance'];
  T.learnTags({ sourceId: 'w1', pkg: 'w', adult: false, works: [work(1, [...usual, 'Moonlit Tea', 'Aki Tanaka']), work(2, ['Moonlit Tea', 'Aki Tanaka', 'Rare Thing'], { author: 'Aki Tanaka' }), work(2, ['Moonlit Tea'])] }); await T.settled();
  ok('one source\'s works: twice is not enough', !names().includes('Moonlit Tea') && T.wordsOf('Moonlit Tea') === null);
  T.learnTags({ sourceId: 'w1', pkg: 'w', adult: false, works: [work(3, ['Moonlit Tea', 'Aki Tanaka'])] }); await T.settled();
  ok('three works are; an author\'s name is none however often it stands there', names().includes('Moonlit Tea') && !names().includes('Aki Tanaka') && same(T.spellingsAt(id('Moonlit Tea'), 'w1'), { filters: [], works: ['Moonlit Tea'] }), names());
  T.learnTags({ sourceId: 'w2', pkg: 'v', adult: false, works: [work(9, [...usual, 'rare things'])] }); await T.settled();
  ok('or the works of two extensions', names().some((n) => /^Rare Thing/.test(n)), names());

  // ---- 18+ and children
  T.learnTags({ sourceId: 'x1', pkg: 'x', adult: true, fields: [tri('Tags', [...COMMON, 'Ahegao', 'Velvet Rope', 'Night Market', 'Schoolgirl Uniform', 'Teen Girls', 'Lolicon', 'shota', 'Young Student'])] });
  T.learnTags({ sourceId: 'y1', pkg: 'y', adult: false, fields: [tri('Genres', [...COMMON, 'Slutty Knight', 'Student Council', 'ショタ', 'ロリ'])] }); await T.settled();
  const adult = T.learnedTags({ adult: true }).tags, open = T.learnedTags({ adult: false }).tags; const has = (l, n) => l.some((x) => x.name === n);
  ok('a word only sources for adults have, or that says so itself, is 18+', adult.find((x) => x.name === 'Velvet Rope')?.adult && adult.find((x) => x.name === 'Slutty Knight')?.adult && !has(open, 'Velvet Rope') && !has(open, 'Slutty Knight') && T.tagById(id('Velvet Rope')).adult, open.map((x) => x.name));
  ok('with the switch off nothing finds it and those sources are not counted', !T.findTags('velvet', { lang: 'en', adult: false }).length && T.findTags('velvet', { lang: 'en', adult: true })[0]?.name === 'Velvet Rope' && open.find((x) => x.name === 'Night Market').sources === 4 && adult.find((x) => x.name === 'Night Market').sources === 5, open);
  T.learnTags({ sourceId: 'x2', pkg: 'x2', adult: true, fields: [tri('Tags', [...COMMON, 'Sword Tea | Midnight Cup'])] }); await T.settled(); const tea = (on) => T.learnedTags({ adult: on, text: 'sword tea' }).tags[0].spellings;
  ok('nor is a name shown that only they use', tea(true).includes('Midnight Cup') && !tea(false).includes('Midnight Cup'), [tea(true), tea(false)]); T.forgetTagSources(['x2']);
  const all = adult.map((x) => x.spellings.join()).join('|'); ok('words about children are never learned, words of a school not beside works for adults', !/loli|shota|ショタ|ロリ|teen|schoolgirl|young/i.test(all) && ['Lolicon', 'shota', 'Teen Girls', 'Schoolgirl Uniform', 'Young Student'].every((s) => !(T.wordsOf(s) ?? []).some((i) => i.startsWith('~'))) && T.isChildWord('Lolicon'), all);
  const council = id('Student Council'); const both = T.Q.setTri(T.Q.setTri(T.Q.emptyQuery(), council, 1), id('Velvet Rope'), 1);
  ok('elsewhere such a word is an ordinary tag, but never wanted together with one for adults, nor another\'s name', T.tagById(council)?.young === 'cast' && !both.tags[council] && both.tags[id('Velvet Rope')] === 1 && !T.sameTag(council, id('Velvet Rope')) && !T.sameTag(council, 'romance'), [council, both.tags]);

  // (Its name stands on chips, whatever the switch says.)
  T.learnTags({ sourceId: 'n1', pkg: 'n1', adult: false, fields: [tri('Genres', [...COMMON, 'Garden Cup'])] }); for (const s of ['n2', 'n3']) T.learnTags({ sourceId: s, pkg: s, adult: true, fields: [tri('Tags', [...COMMON, 'Naked Cup | Garden Cup'])] }); await T.settled();
  ok('a tag goes by a name that not only sources for adults use', T.tagName(id('Garden Cup'), 'en') === 'Garden Cup', T.tagName(id('Garden Cup'), 'en'));
  T.learnTags({ sourceId: 'n1', pkg: 'n1', adult: true, fields: [tri('Genres', [...COMMON, 'Garden Cup'])] }); await T.settled();
  ok('a source that turns into one for adults takes its words along at once', T.tagById(id('Garden Cup')).adult && !T.findTags('garden cup', { lang: 'en', adult: false }).length); T.forgetTagSources(['n1', 'n2', 'n3']);
  T.learnTags({ sourceId: 'mix', pkg: 'mix', adult: false, fields: [tri('Genres', [...COMMON, 'Fellatio', 'Handjob', 'Threesome', 'Pupil Uniform', 'Tea Garden'])] }); await T.settled();
  ok('a list full of 18+ tags teaches no word of a school, whatever its source is said to be', T.wordsOf('Pupil Uniform') === null && !!id('Tea Garden')); T.forgetTagSources(['mix']); await T.settled();

  // ---- kept, and forgotten
  T.Q.setLeftOut({ tags: [night.id, 'harem'] }); T.Q.rememberSearch(q); const velvet = T.Q.setTri(T.Q.emptyQuery(), id('Velvet Rope'), 1); T.Q.saveSearch('Private', velvet); T.Q.rememberSearch(velvet);
  await T.saveLearned(); const before = T.learnedTags({ adult: true }); const link = T.Q.toLink(q);
  T = await start(); const early = T.Q.fromLink(link).tags;
  ok('before it is read no saved or last search for adults shows with the switch off', !T.Q.savedSearches(false).length && !T.Q.recentSearches(false).length);
  T.Q.setLeftOut({ types: ['manhwa'] }); T.Q.rememberSearch(T.Q.setTri(T.Q.emptyQuery(), 'isekai', 1)); await T.loadLearned();
  ok('nor does writing at that time lose a learned tag that is left out for good, or was used', same(T.Q.leftOut().tags.sort(), ['harem', night.id].sort()) && T.Q.usualTags(false).includes(night.id) && !T.Q.usualTags(false).includes(id('Velvet Rope')) && T.Q.savedSearches(true)[0].query.tags[id('Velvet Rope')] === 1, [T.Q.leftOut().tags, T.Q.usualTags(false)]);
  ok('all of it is there after a restart, the reader\'s hand too, and a link means the same once it is read', same(T.learnedTags({ adult: true }), before) && T.wordsOf('Weaponsmith')[0] === 'swordplay' && !Object.keys(early).length && same(T.Q.fromLink(link).tags, q.tags), T.learnedTags({ adult: true }).total);
  { const keep = meta.get('manga:tags'); const T2 = await start(); T2.keepTagSources(['a1']); T2.learnTags({ sourceId: 'late', adult: false, fields: [tri('Genres', [...COMMON, 'Late Word'])] }); await T2.settled();
    ok('sources that went before anything was read are forgotten when it is; one that came since is not', T2.wordsOf('Sword Tea') === null && !!T2.wordsOf('Night Market') && !!T2.wordsOf('Late Word'), T2.learnedTags({ adult: true }).tags.map((x) => x.name)); await T2.saveLearned(); meta.set('manga:tags', keep); }
  T.learnTags({ sourceId: 'c1', pkg: 'c', adult: false, fields: [select('Kategori', ['Hepsi', ...COMMON, 'NIGHT MARKET'])] }); await T.settled();
  ok('a new list takes the old one\'s place', T.wordsOf('Готика') === null && T.spellingsAt(night.id, 'c1').filters.length === 1);
  T.keepTagSources([]); const n = T.learnedTags({ adult: true }).total; T.keepTagSources(['a1', 'cloud', 'c1', 'w1', 'x1', 'y1']);
  ok('a repository that is gone takes with it what it alone knew; no answer from the engine takes nothing', n > 0 && T.wordsOf('Sword Tea') === null && T.learnedTags({ adult: false }).tags.find((x) => x.id === night.id).sources === 3 && !T.learnedTags({ adult: false }).tags.some((x) => /Rare/.test(x.name)), T.learnedTags({ adult: false }).tags);
  T.forgetTagSources(['a1', 'cloud', 'c1', 'x1', 'w1', 'y1']); await T.saveLearned();
  ok('with the last source the tag is gone, and a query lets go of it', !T.learnedTags({ adult: true }).total && T.tagById(night.id) === undefined && !Object.keys(T.Q.clean(q).tags).length && !Object.keys(JSON.parse(meta.get('manga:tags')).s).length);
  meta.set('manga:tags', JSON.stringify({ v: 1, s: { ok: { t: ['Night Market', 7, null], m: 'x', g: { Foo: 3 } }, bad: 5 }, people: {} })); store.set('kt.manga.tagHands', '{"same":[["a"],7,["nightmarket","=loli"]]}'); T = await start(); await T.loadLearned();
  ok('what was kept badly is read as far as it goes; no word is made to mean one about children', T.learnedTags({ adult: false }).tags[0]?.name === 'Night Market' && same(T.wordsOf('Night Market'), ['~nightmarket']), T.learnedTags({ adult: false }));

  // ---- odd input, size
  for (const l of [{ sourceId: 'o', adult: false, fields: [select('Genre', ['', ' ', '\u0000', 'a'.repeat(5000), '__proto__', 'constructor', ...COMMON])] }, { sourceId: 'o', adult: false, works: [{ url: '', genres: ['__proto__', 'toString', ''] }, { url: 'x' }] }]) T.learnTags(l); await T.settled();
  ok('odd labels harm nothing', !T.learnedTags({ adult: true, text: 'aaaaaaaa' }).total && ({}).polluted === undefined && T.learnedTags({ adult: true }).tags.every((x) => typeof x.name === 'string'), T.learnedTags({ adult: true }));
  const syl = ['ka', 'to', 'mi', 'ru', 'sen', 'vo', 'lum', 'dre', 'pax', 'gil']; const word = (i) => `${syl[i % 10]}${syl[(i / 10 | 0) % 10]}${syl[(i / 100 | 0) % 10]} vex`;
  for (let i = 0; i < 1500; i++) T.learnTags({ sourceId: `s${i}`, pkg: `p${i}`, adult: i % 3 === 0, fields: [tri('Genres', [...COMMON, 'Military', 'Music', 'Sports', 'Magic', word(i % 700), word((i * 7) % 700), word((i * 13) % 700)])] });
  // (Processor time: the clock says more about what else the machine is doing.)
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; }; const time = (f) => { const t = cpu(); f(); return cpu() - t; };
  let beats = 0; const beat = setInterval(() => beats++, 0); const t0 = cpu(); await T.settled(); clearInterval(beat); const learn = cpu() - t0;
  const first = time(() => T.learnedTags({ adult: true })), again = time(() => { for (let i = 0; i < 20; i++) T.findTags(word(i).slice(0, 5), { lang: 'en', adult: true }); }) / 20;
  ok(`1,500 extensions: read in ${learn | 0} ms, in ${beats} pieces; the list in ${first | 0} ms, a search in ${again.toFixed(1)} ms`, T.learnedTags({ adult: true }).total >= 690 && beats > 4 && learn < 6000 && first < 1500 && again < 80, [T.learnedTags({ adult: true }).total, learn, beats, first, again]);
  // A wave of searches: each answer comes from another extension, and its genres are looked up at once.
  for (let i = 0; i < 100; i++) T.learnTags({ sourceId: `s${i}`, pkg: `p${i}`, name: `Zunko ${word(i)} Reads`, adult: i % 3 === 0, works: [{ url: `/${i}`, genres: ['Action'] }] }); await T.settled(); T.wordsOf('Zorb');
  const names0 = cpu(); for (let i = 100; i < 140; i++) { T.learnTags({ sourceId: `s${i}`, pkg: `p${i}`, name: `Zunko ${word(i)} Reads`, adult: i % 3 === 0, works: [{ url: `/${i}`, genres: ['Action', `${word(i)}o`] }] }); await T.settled(); T.wordsOf(word(i)); } const each = (cpu() - names0) / 40;
  ok(`an extension met for the first time does not make every word be judged again: ${each.toFixed(1)} ms each`, each < 60, each);
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
