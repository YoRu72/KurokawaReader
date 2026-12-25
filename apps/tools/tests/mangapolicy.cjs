// What may be seen in the Manga section (src/manga/policy.ts), asserted cell by cell: every kind of work × every place that
// names works × the switch for adults off, on, under parental controls, in another profile that has them; then what the
// panel may list, what is always left out, that turning the switch back and forth loses nothing and leaves no trace, and
// a register of every function that gives out works: a new one that does not ask policy.ts makes this fail.
// (Every work here is invented; those that must never be shown are a neutral name and the word that rules them out.)
// Run: node tests/mangapolicy.cjs
const path = require('node:path'), fs = require('node:fs'); const esb = require('esbuild'); const { mangaFake } = require('./helpers/mangaFake.cjs');
const SRC = path.join(__dirname, '../src'), MANGA = path.join(SRC, 'manga');
let failed = 0, cells = 0; const ok = (what, c, got) => { if (!c) failed++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what} ${c || got === undefined ? '' : JSON.stringify(got).slice(0, 1500)}`); };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.window = new EventTarget(); globalThis.__meta = new Map();
const DB = `export const uid = () => 'c' + (globalThis.__n = (globalThis.__n ?? 0) + 1); export const db = { getMeta: async (k) => globalThis.__meta.get(k), setMeta: async (k, v) => { globalThis.__meta.set(k, v); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } }; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error('no database'); };`;
const ENTRY = ['policy', 'rated', 'facts', 'works', 'library', 'prefs', 'covers'].map((m) => `export * from './${m}';`).join(' ') + ` export { isAdult } from './policy'; export { emptyQuery, fromLink, toLink, clean } from './query'; export { Board } from './askBoard'; export { saysChild } from './tags'; export { TAGS, tagById } from './tags'; export * as P from '../library/profiles'; export * as Par from '../library/parental'; export { exportProfile } from '../library/profiles';`;

/* The table. One letter a cell: A always, S only while the switch is on (and there is one), N never, whatever is on.
   Places:   browse · library · updates · history · downloads · notification · widget · home · app-wide search · recent searches
   and the cover while the switch is off: s as it is, b blurred, - none.
   («+»: also what the reader added himself; the leave-out of fans' works and types is asserted on its own below.) */
const PLACES = ['browse', 'library', 'updates', 'history', 'downloads', 'notification', 'widget', 'home', 'app-wide search', 'recent searches'];
const TABLE = {
  'safe, MangaDex':                         ['AAAAAAAAAA', 's'],
  'suggestive, MangaDex':                   ['AAAAAAAAAA', 's'],
  'erotica, MangaDex':                      ['SSSSSSSSSS', '-'],
  'pornographic, MangaDex':                 ['SSSSSSSSSS', '-'],
  'AniList: not for adults':                ['AAAAAAAAAA', 's'],
  'AniList: for adults':                    ['SSSSSSSSSS', '-'],
  'safe, MangaBaka':                        ['AAAAAAAAAA', 's'],
  'pornographic, MangaBaka':                ['SSSSSSSSSS', '-'],
  'MangaBaka: safe, by its genres not':     ['SSSSSSSSSS', '-'],
  'nobody rated it, a catalogue':           ['AAAAAAAAAA', 'b'],
  'a safe source':                          ['AAAAAAAAAA', 's'],
  'a source for adults':                    ['SSSSSSSSSS', '-'],
  'a mixed source, unknown':                ['AAAAAAAAAA', 'b'],
  'a mixed source, its page says safe':     ['AAAAAAAAAA', 's'],
  'a mixed source, a label says safe':      ['AAAAAAAAAA', 's'],
  'a mixed source, only plain genres':      ['AAAAAAAAAA', 'b'],
  'a mixed source, «ecchi» and no rating':  ['AAAAAAAAAA', 'b'],
  'a mixed source says «mature»':           ['AAAAAAAAAA', 'b'],
  'a mixed source says «adults»':           ['SSSSSSSSSS', '-'],
  'a mixed source, a catalogue says safe':  ['AAAAAAAAAA', 's'],
  'a safe source says «mature»':            ['AAAAAAAAAA', 's'],
  'a label with 18+ in it':                 ['SSSSSSSSSS', '-'],
  'a mixed source, a genre for adults':     ['SSSSSSSSSS', '-'],
  'a mixed source, the genre in Arabic':    ['SSSSSSSSSS', '-'],
  'clean, also on a source for adults':     ['AAAAAAAAAA', 's'],
  'two catalogues that do not agree':       ['SSSSSSSSSS', '-'],
  'a fan\'s work, safe':                    ['NAAAAAAAAA', 's'],
  'a fan\'s work, for adults':              ['NSSSSSSSSS', '-'],
  'children + adult: a tag':                ['NNNNNNNNNN', '-'],
  'children + adult: AniList\'s cast tag':  ['NNNNNNNNNN', '-'],
  'children + adult: a faint AniList tag':  ['NNNNNNNNNN', '-'],
  'children + adult: a name in Japanese':   ['NNNNNNNNNN', '-'],
  'children + adult: a genre in Arabic':    ['NNNNNNNNNN', '-'],
  'children + adult: told in the synopsis': ['NNNNNNNNNN', '-'],
  'children + adult: said by two sources':  ['NNNNNNNNNN', '-'],
  'children, unrated, a mixed source':      ['NNNNNNNNNN', '-'],
  'children, not for adults (a school)':    ['AAAAAAAAAA', 's'],
};
const STATES = ['off', 'on', 'locked', 'kids\' profile'];

(async () => {
  const out = await esb.build({ stdin: { contents: ENTRY, resolveDir: MANGA, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', loader: { '.ttf': 'empty', '.woff2': 'empty', '.css': 'empty', '.wasm': 'empty', '.svg': 'empty' }, plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: DB })); } }] });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64')); await M.ready();

  /* ---------- the works, each through facts.ts and works.ts as in the app ---------- */
  let n = 0; const NAMES = 'Amber Quay,Blue Ladder,Copper Finch,Dry Orchard,Early Ferry,Far Kiln,Green Parcel,Hollow Drum,Iron Teacup,Jade Window,Kite Harbor,Last Tram,Mossy Clock,Nine Buttons,Old Lantern,Paper Mill,Quiet Anchor,Red Umbrella,Salt Garden,Tin Orchard,Umber Gate,Velvet Rake,Wax Compass,Xylo Row,Yellow Pier,Zinc Kettle,Ash Bridge,Bent Spoon,Cold Lemon,Dim Beacon,Elm Ticket,Flat Kettle,Gilt Ladder,Hazel Dock,Inky Kiosk,Jute Parasol,Keen Thimble'.split(',');
  const who = (i) => `Mira ${'Hal Bor Ket Lun Mar Nes Ost Pel Rin Sol Tav Ulm Ven Wex Yor Zan Aldo Beck Cato Dorn Eske Fenn Gale Hob Ives Jory Kemp Lars Moss Nils Orla Pim Quin Rolf Sten Tove Ursa'.split(' ')[i]}`; const uuid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  const md = (i, contentRating, tags = [], o = {}) => M.mdFacts({ id: uuid(i), attributes: { title: { en: NAMES[i] }, contentRating, originalLanguage: 'ja', tags: tags.map((t, k) => ({ id: `t${k}`, attributes: { group: 'content', name: { en: t } } })), description: o.text ? { en: o.text } : {} }, relationships: [{ id: 'a', type: 'author', attributes: { name: who(i) } }, ...(o.rel ?? [])] });
  const al = (i, isAdult, genres = [], tags = []) => M.alFacts({ id: 500 + i, title: { romaji: NAMES[i] }, format: 'MANGA', countryOfOrigin: 'JP', isAdult, genres, tags, staff: { edges: [{ role: 'Story & Art', node: { name: { full: who(i) } } }] } });
  const mb = (i, content_rating, genres = []) => M.mbFacts({ id: 900 + i, title: NAMES[i], type: 'manga', authors: [who(i)], content_rating, genres });
  const SITES = { safe: { id: '11', lang: 'en', warning: 'safe', home: 'https://a.example' }, mixed: { id: '12', lang: 'en', warning: 'mixed', home: 'https://b.example' }, adult: { id: '13', lang: 'en', warning: 'adult', home: 'https://c.example' } };
  const src = (i, kind, genres, o = {}) => M.sourceFacts({ sourceId: SITES[kind].id, url: `/m/${i}`, title: o.title ?? NAMES[i], author: who(i), ...(genres ? { genres } : {}), ...(o.says ? { rating: o.says } : {}) }, SITES[kind], { full: o.full !== false });
  const FACTS = {
    'safe, MangaDex': (i) => [md(i, 'safe')], 'suggestive, MangaDex': (i) => [md(i, 'suggestive')], 'erotica, MangaDex': (i) => [md(i, 'erotica')], 'pornographic, MangaDex': (i) => [md(i, 'pornographic')],
    'AniList: not for adults': (i) => [al(i, false, ['Drama'])], 'AniList: for adults': (i) => [al(i, true)], 'safe, MangaBaka': (i) => [mb(i, 'safe')], 'pornographic, MangaBaka': (i) => [mb(i, 'pornographic')], 'MangaBaka: safe, by its genres not': (i) => [mb(i, 'safe', ['smut'])], 'nobody rated it, a catalogue': (i) => [md(i, undefined)],
    'a safe source': (i) => [src(i, 'safe', ['Drama'])], 'a source for adults': (i) => [src(i, 'adult')], 'a mixed source, unknown': (i) => [src(i, 'mixed', null, { full: false })], 'a mixed source, its page says safe': (i) => [src(i, 'mixed', ['Drama'], { says: 'everyone' })], 'a mixed source, only plain genres': (i) => [src(i, 'mixed', ['Drama', 'Romance'])], 'a mixed source, «ecchi» and no rating': (i) => [src(i, 'mixed', ['Drama', 'Ecchi'])],
    'a mixed source, a label says safe': (i) => [src(i, 'mixed', ['Drama', 'Content rating: Safe'])], 'a mixed source says «mature»': (i) => [src(i, 'mixed', ['Drama'], { says: 'mature' })], 'a mixed source says «adults»': (i) => [src(i, 'mixed', ['Drama'], { says: 'adults' })], 'a mixed source, a catalogue says safe': (i) => [src(i, 'mixed', ['Drama']), md(i, 'safe')], 'a safe source says «mature»': (i) => [src(i, 'safe', ['Drama'], { says: 'mature' })], 'a label with 18+ in it': (i) => [src(i, 'mixed', ['Drama', 'Manhwa 18+'])], 'a mixed source, a genre for adults': (i) => [src(i, 'mixed', ['Drama', 'Adult'])], 'a mixed source, the genre in Arabic': (i) => [src(i, 'mixed', ['دراما', 'للكبار'])],
    'clean, also on a source for adults': (i) => [al(i, false), src(i, 'safe', ['Drama']), src(i, 'adult')], 'two catalogues that do not agree': (i) => [al(i, false), md(i, 'erotica')],
    'a fan\'s work, safe': (i) => [src(i, 'safe', ['Doujinshi'])], 'a fan\'s work, for adults': (i) => [src(i, 'adult', ['Doujinshi'])],
    'children + adult: a tag': (i) => [md(i, 'erotica', ['Loli'])], 'children + adult: AniList\'s cast tag': (i) => [al(i, true, [], [{ name: 'Primarily Child Cast', rank: 80 }])], 'children + adult: a faint AniList tag': (i) => [al(i, true, [], [{ name: 'Primarily Child Cast', rank: 5 }])], 'children + adult: a name in Japanese': (i) => [src(i, 'adult', null, { title: `${NAMES[i]} ロリ` })], 'children + adult: a genre in Arabic': (i) => [src(i, 'mixed', ['للكبار', 'لولي'])],
    'children + adult: told in the synopsis': (i) => [md(i, 'erotica', [], { text: 'She is a 15-year-old who has moved to the harbor.' })], 'children + adult: said by two sources': (i) => [al(i, true), src(i, 'safe', ['Shotacon'])], 'children, unrated, a mixed source': (i) => [src(i, 'mixed', ['Lolicon'], { full: false })], 'children, not for adults (a school)': (i) => [al(i, false, ['Comedy'], [{ name: 'Primarily Child Cast', rank: 80 }])],
  };
  const facts = [], keyOf = {}; for (const name of Object.keys(TABLE)) { const f = FACTS[name](n++); facts.push(...f); keyOf[name] = f[0].at; }
  const built = M.buildWorks(facts); const work = Object.fromEntries(Object.keys(TABLE).map((k) => [k, built.works.find((w) => w.key === built.of.get(keyOf[k]))])); ok('every row of the table is a work of its own', new Set(Object.values(work)).size === Object.keys(TABLE).length && built.works.length === Object.keys(TABLE).length, built.works.length);
  const pool = new M.WorkPool().add(...facts);

  /* ---------- each place, called as its screen calls it ---------- */
  const profiles = { own: 'p1', kid: (M.P.registry(), M.P.addProfile('Second')).id }; const enter = (id) => M.P.setActive(id);
  const rule = async (id, on) => { if (on) await M.Par.setParentPin(id, '2468'); else M.Par.turnOff(id); };
  // (The library is filled while everything is on, and again by hand for what addToLibrary refuses, as an older store or a backup may hold it.)
  const force = (id, w) => { const k = M.P.keyFor('kt.manga.lib', id), j = JSON.parse(localStorage.getItem(k) ?? '{"v":1,"e":{},"cats":[]}'); j.e[w.key] ??= { w: { ...w, tags: undefined, relations: undefined }, at: 1 }; localStorage.setItem(k, JSON.stringify(j)); };
  const spot = (id, w) => { const k = M.P.keyFor('kt.manga.place', id), j = JSON.parse(localStorage.getItem(k) ?? '{}'); j[w.key] = { ...Object.values(j)[0], w: { ...w, tags: undefined, relations: undefined }, t: 5 }; localStorage.setItem(k, JSON.stringify(j)); };
  for (const id of Object.values(profiles)) {
    enter(id); M.setMangaPrefs({ adult: true }); for (const w of Object.values(work)) { M.addToLibrary(w); M.savePlace(w, { key: 'n:1' }, { releaseId: 'r', page: 1, pages: 9 }); }
    const refused = Object.entries(TABLE).filter(([, [row]]) => row === 'NNNNNNNNNN').map(([k]) => work[k]); ok(`${id === 'p1' ? 'what is never shown is never kept either' : '… in any profile'}`, refused.every((w) => !M.libraryEntry(w) && !localStorage.getItem(M.P.keyFor('kt.manga.lib', id)).includes(w.titles[0].text) && !localStorage.getItem(M.P.keyFor('kt.manga.place', id)).includes(w.titles[0].text)));
    for (const w of refused) { force(id, w); spot(id, w); }
  }
  const jobs = Object.values(work).map((w, i) => ({ id: `j${i}`, workKey: w.key, workTitle: w.titles[0].text, chapterKey: 'n:1', stage: 'waiting', rated: M.stampOf(w) })); const log = Object.values(work).map((w) => ({ title: w.titles[0].text, rated: M.stampOf(w) }));
  const has = (list, w, of = (x) => x) => list.some((x) => of(x).key === w.key || of(x) === w);
  const LOOK = {
    browse: (w) => has(M.shown(pool.works(), 'browse'), w),
    library: (w) => has(M.mangaLibrary(), w, (x) => x.work), updates: (w) => has(M.shown(Object.values(work), 'library'), w), history: (w) => has(M.continueReading({ all: true, limit: 999 }), w, (x) => x.work),
    downloads: (w) => M.jobsShown(jobs).jobs.some((j) => j.workKey === w.key), notification: (w) => M.visible(log, 'notify', (x) => ({ ...x.rated, title: x.title, mine: true })).some((x) => x.title === w.titles[0].text), widget: (w) => M.mayShow({ ...w, mine: true }, 'widget'),
    home: (w) => has(M.continueReading({ limit: 999 }), w, (x) => x.work), 'app-wide search': (w) => has([...M.mangaLibrary().map((x) => x.work), ...M.shown(pool.works(), 'browse')], w),
    // (A search for its name, that brought it: run while the switch was on.)
    'recent searches': (w) => { const l = localStorage.getItem(M.P.pk('kt.manga.search.recent')); localStorage.removeItem(M.P.pk('kt.manga.search.recent')); searched(w); const r = M.recentNow().some((q) => q.text === w.titles[0].text); if (l === null) localStorage.removeItem(M.P.pk('kt.manga.search.recent')); else localStorage.setItem(M.P.pk('kt.manga.search.recent'), l); return r; },
  };
  // The search was run with the switch on (nothing for adults comes otherwise) and is looked at in the state of the column.
  const searched = (w) => { if (M.never(w)) return; const off = !M.mangaPrefs().adult, id = M.P.activeId(), rules = localStorage.getItem('kt.parental'); localStorage.removeItem('kt.parental'); M.setAdult(true); M.searchRun({ ...M.emptyQuery(), text: w.titles[0].text }, M.isAdult(w)); if (off) M.setAdult(false); if (rules !== null) localStorage.setItem('kt.parental', rules); enter(id); };
  const go = async (state) => { await rule('p1', state === 'locked'); await rule(profiles.kid, state === 'kids\' profile'); enter(state === 'kids\' profile' ? profiles.kid : 'p1'); M.setMangaPrefs({ adult: state !== 'off' }); };
  // (Browsing is asked of works the reader has not added: the library is put aside for it.)
  const aside = (f) => { const k = M.P.pk('kt.manga.lib'), was = localStorage.getItem(k); localStorage.removeItem(k); const r = f(); localStorage.setItem(k, was); return r; };
  for (const state of STATES) {
    await go(state); const bad = []; const on = state === 'on';
    for (const [name, [row, cover]] of Object.entries(TABLE)) {
      const w = work[name]; PLACES.forEach((p, i) => { cells++; const want = row[i] === 'A' || (row[i] === 'S' && on), got = p === 'browse' ? aside(() => LOOK[p](w)) : LOOK[p](w); if (got !== want) bad.push(`${name} × ${p}: ${got ? 'shown' : 'not shown'}`); });
      cells++; const c = { show: 's', blur: 'b', none: '-' }[M.coverOf(w, 'library')], want = on && row[1] !== 'N' ? 's' : cover; if (c !== want) bad.push(`${name} × cover: ${c}, not ${want}`);
    }
    ok(`${state}: ${Object.keys(TABLE).length} kinds of works × ${PLACES.length} places and the cover`, !bad.length, bad);
  }
  ok('under parental controls there is no switch, and nothing turns it on, the parent\'s PIN entered or not', await (async () => { await go('locked'); const a = [M.hasSwitch(), M.setAdult(true), M.adultOn()]; M.Par.open('p1'); const b = [M.hasSwitch(), M.adultOn()]; M.Par.lock(); await go('off'); return JSON.stringify([a, b, M.hasSwitch()]) === '[[false,false,false],[false,false],true]'; })());
  ok('outside the app a cover nobody has rated is not drawn at all (nothing can be blurred there)', M.coverOf(work['a mixed source, unknown'], 'widget') === 'none' && M.coverOf(work['a mixed source, unknown'], 'notify') === 'none');
  same('a clean work that a source for adults has too: that entry is there with the switch, not without it', [await go('off'), M.shown([work['clean, also on a source for adults']])[0].sourceRefs.length, await go('on'), M.shown([work['clean, also on a source for adults']])[0].sourceRefs.length].filter((x) => x !== undefined), [1, 2]);

  /* ---------- back and forth ---------- */
  await go('on'); const L = (o) => M.mangaLibrary(o).map((x) => x.workKey), all = L({ all: true }); const hidden = work['erotica, MangaDex'], plain = work['safe, MangaDex'];
  const secret = M.addCategory('Kettle shelf'), open = M.addCategory('Harbor shelf'); M.setCategories([hidden], [secret.id]); M.setCategories([plain, hidden], [open.id]); M.setCategories([hidden], [secret.id, open.id]); const third = M.addCategory('Third shelf');
  const before = JSON.stringify([L(), M.continueReading({ all: true, limit: 999 }).map((x) => x.key ?? x.workKey), M.categories()]), stores = () => [...localStorage.m].filter(([k]) => /manga\.(lib|read|place|links)/.test(k)).map(([k, v]) => k + v).sort().join('\n'), kept = stores();
  let told = 0; const stop = M.onPolicyChange(() => told++); M.setAdult(false);
  ok('switched off: gone at once from the library, its count and its shelf\'s; a shelf that held nothing else is not there', !L().includes(hidden.key) && L().length < all.length && !L({ category: open.id }).includes(hidden.key) && L({ category: open.id }).length === 1 && M.categories().map((c) => c.name).join() === 'Harbor shelf,Third shelf', M.categories());
  ok('… nothing in the stores was touched', stores() === kept); ok('… told once', told === 1, told); M.setMangaPrefs({ trackReading: true }); M.setAdult(false); ok('… and not for what changes nothing', told === 1, told);
  M.orderCategories([third.id, open.id]); M.setAdult(true); ok('… the shelves put in another order meanwhile: the hidden one keeps its place', M.categories().map((c) => c.name).join() === 'Kettle shelf,Third shelf,Harbor shelf', M.categories()); M.orderCategories([secret.id, open.id, third.id]);
  same('switched on again: everything is back as it was', JSON.stringify([L(), M.continueReading({ all: true, limit: 999 }).map((x) => x.key ?? x.workKey), M.categories()]), before); for (let i = 0; i < 6; i++) M.setAdult(i % 2 === 0); ok('… six more times', stores() === kept && (M.setAdult(true), JSON.stringify([L(), M.continueReading({ all: true, limit: 999 }).map((x) => x.key ?? x.workKey), M.categories()]) === before));
  told = 0; await M.Par.setParentPin('p1', '2468'); ok('parental controls set while it is on: told, and all is hidden', told === 1 && !M.adultOn() && !L().includes(hidden.key), told); M.Par.turnOff('p1'); ok('… taken off: the switch stands as he left it', told === 2 && M.adultOn()); M.P.setActive(profiles.kid); window.dispatchEvent(new Event('storage')); ok('another profile: its own choice', told === 3, told); enter('p1'); stop();
  ok('a backup of the profile holds everything, whatever is shown', (() => { M.setAdult(false); const t = M.exportProfile('p1'); return t.includes(hidden.titles[0].text); })());

  // A card drawn while they are hidden, or made of one answer only, written back over what is kept.
  const both = work['clean, also on a source for adults'], refs = () => M.libraryEntry(both.key).work.sourceRefs.map((r) => r.sourceId).join(); M.setAdult(false); M.refreshWork(M.shown([both], 'library')[0]); M.addToLibrary(M.shown([both], 'library')[0]); M.setAdult(true); ok('a card kept again while they are hidden: the source for adults is still on it when they are not', refs() === '11,13' && (M.setAdult(false), refs() === '11'), refs()); ok('… nor does its page open by its key meanwhile', (await M.fullWork(hidden.key)) === null && (await M.fullWork(hidden.key, { all: true }))?.key === hidden.key && (await M.fullWork(both.key)).sourceRefs.length === 1);
  const two = work['two catalogues that do not agree'], less = M.buildWorks([al(Object.keys(TABLE).indexOf('two catalogues that do not agree'), false)]).works[0]; M.refreshWork(less); ok('… and an answer that knows less does not make a work for adults a clean one', less.key === two.key && !less.adult && !L().includes(two.key) && L({ all: true }).includes(two.key)); M.setAdult(true); M.refreshWork(two); M.setAdult(false);

  /* ---------- a big library ---------- */
  { // (Every answer of a search asks whether its works are his: the store is not read for each of them.)
    const NAME = M.P.pk('kt.manga.lib'), was = localStorage.getItem(NAME), some = Object.values(work), voices = Array.from({ length: 300 }, (_, i) => ({ facts: { ...src(0, 'safe', ['Drama'], { title: `Pier number ${i * 7}` }), at: `src:11|/b/${i}`, from: '11', authors: [`Mira ${i}`] }, rank: i, has: [] })); const get = localStorage.getItem.bind(localStorage); let reads = 0; localStorage.getItem = (k) => { if (k === NAME) reads++; return get(k); };
    const board = new M.Board(M.queryNow(M.emptyQuery()), M.emptyQuery(), { same: [], apart: [] }); board.add(voices); const cards = board.cards(); const took = reads; ok('three hundred cards of a search look into the library a few times, not each for itself', cards.length > 200 && took <= 30 && !cards.some((c) => 'mine' in c.work), [cards.length, took]);
    const one = M.own.keys(); ok('… and what it finds there is worked out again only when the library has changed', one === M.own.keys() && one.size > 0 && (M.addToLibrary({ ...plain, key: 'src:11|/new', ids: {}, titles: [{ text: 'Brand New Pier', kind: 'main', from: '11', lang: 'en' }], sourceRefs: [{ sourceId: '11', url: '/new', title: 'Brand New Pier', edition: 'main', linkedBy: 'title' }] }), M.own.keys().has('src:11|/new')), some.length); localStorage.getItem = get; localStorage.setItem(NAME, was);
  }
  same('words for children that one site or another writes', ['oneshota', 'l0li', '幼童', '初中生', 'nieletnia', 'Lolicon', 'ショタ', 'لولي'].filter((x) => !M.never({ adult: true, genres: [x] })), []); same('… and names that only look like them', ['Charlotte', 'Shotaro', 'Lollipop', '正太郎', 'ロリポップ', 'Childhood Friends', '中国生活'].filter((x) => M.never({ adult: true, title: x })), []);

  { // A source's row is a name and perhaps its genres: what they say is all there is.
    M.setAdult(false); const row = (title, genres, warning = 'mixed') => M.itemsShown([{ sourceId: '12', url: `/row/${title}`, title, genres }], { warning }).length;
    same('a row whose title is marked for adults is not there, from any source', ['Amber (R18)', '[Hentai] Amber', 'Amber 18+', '+18 Amber', 'アンバー【成人向け】', 'アンバー 18禁', '앰버 [19금]', 'عنبر (للكبار فقط)'].filter((t) => row(t) || row(t, undefined, 'safe')), []); same('… one with a number or a word like it is', ['Amber Vol. 1-18 + extras', 'Route 18', 'Amber 118+', 'The Adult Table', 'Amber (Remake)', 'R 1800', 'Season 1.18+'].filter((t) => !row(t)), []);
    same('… nor by its genre, in the languages of the repositories', ['بالغين', 'إيروتيك', 'للكبار فقط', '成人漫画', '成人向け', '성인', 'Dewasa', 'Người lớn', 'Для взрослых', 'Yetişkin', 'Adulto'].filter((g) => row('Amber', [g])), []); ok('… and a catalogue that rates it safe is believed over a mark in the name', M.mayShow({ title: 'Amber [Adult]', rating: 'safe', adult: false }, 'browse'));
    M.setAdult(true); ok('… all of them with the switch on, but not one that names children too', row('Amber (R18)') === 1 && row('Amber (R18) ロリ') === 0); M.setAdult(false);
  }

  /* ---------- downloads ---------- */
  const job = (w, stage, x) => ({ id: w.key + stage, workKey: w.key, workTitle: w.titles[0].text, chapterKey: 'n:1', stage, rated: M.stampOf(w), ...x }); const q = [job(plain, 'downloading'), job(hidden, 'downloading'), job(hidden, 'waiting'), job(hidden, 'ready'), job(hidden, 'downloading', { pause: true })];
  const r = M.jobsShown(q); ok('downloads: the one that runs goes on without a name («1 hidden»); those that wait, rest or are done are not spoken of', r.jobs.length === 1 && r.running === 1 && !JSON.stringify(r).includes(hidden.titles[0].text), r); M.setAdult(true); ok('… all five with the switch on', M.jobsShown(q).jobs.length === 5 && M.jobsShown(q).running === 0); M.setAdult(false); const plainJob = job(plain, 'downloading'); delete plainJob.rated; ok('… one kept without its stamp is not named', M.jobsShown([plainJob]).jobs.length === 0 && M.jobsShown([plainJob]).running === 1);

  /* ---------- always left out ---------- */
  const T = (o) => ({ adult: false, rating: 'safe', tags: [], origin: 'ja', format: 'manga', ids: {}, titles: [{ text: 'Any' }], sourceRefs: [], ...o }); const ko = T({ origin: 'ko', longStrip: true, tags: ['fantasy'] }), zh = T({ origin: 'zh' }), harem = T({ tags: ['harem'] }), novel = T({ format: 'novel' }), fan = T({ doujinshi: true }), site = T({ sourceRefs: [{ sourceId: '11', url: '/x' }] });
  const tagged = (tags, o) => M.mayShow({ tags, origin: 'ja', format: 'manga', ...o }, 'browse'); same('a caller that knows no more than tags, by id or by name: they decide where nobody rated it', [tagged(['drama']), tagged(['smut']), tagged(['Hentai']), tagged(['femdom'], { rating: 'suggestive', adult: false }), (M.setAdult(true), tagged(['smut'])), tagged(['smut', 'Loli']), M.setAdult(false)], [true, false, false, true, true, false, false]);
  const seen = (w, p = 'browse', a) => M.mayShow(w, p, a); const ask = (o) => ({ ...M.emptyQuery(), ...o });
  same('as it is by default: fans\' own works only', [ko, zh, harem, novel, fan, site].map((w) => seen(w)), [true, true, true, true, false, true]);
  M.setAlwaysOut({ types: ['manhwa', 'novel'], tags: ['harem'], sources: ['11'], groups: ['Quick Quay'] }); same('manhwa, novels, a tag and a source left out; fans\' works let in', [ko, zh, harem, novel, fan, site].map((w) => seen(w)), [false, true, false, false, true, false]);
  same('… outside the app too', [ko, zh].map((w) => seen(w, 'widget')), [false, true]); ok('… never a work he added, in any place', [ko, harem, novel, site].every((w) => seen({ ...w, mine: true }) && seen(w, 'library') && seen({ ...w, mine: true }, 'notify')));
  const mine = { ...work['safe, MangaDex'], origin: 'ko' }; ok('… nor in the answers of a search: shown() knows what he has', M.shown([mine]).length === 1 && aside(() => M.shown([mine]).length === 0));
  same('… asked for by its own name in one search: there again, for that search', [seen(ko, 'browse', ask({ types: { manhwa: 1 } })), seen(harem, 'browse', ask({ tags: { harem: 1 } })), seen(harem, 'browse', ask({ types: { manhwa: 1 } })), seen(ko)], [true, true, false, false]);
  same('… its sources: not asked while browsing, asked for his own works', [M.sourcesAllowed(Object.values(SITES), 'browse').map((s) => s.id).join(), M.sourcesAllowed(Object.values(SITES)).map((s) => s.id).join()], ['12', '11,12']); same('… its groups', [M.groupOut(['quick quay'], {}), M.groupOut(['quick quay', 'Harbor Scans'], {}), M.groupOut(['Quick Quay'], { mine: true })], [true, false, false]);
  M.setAlwaysOut({ types: ['manhwa'] }); ok('… «novels» taken off the list: there again', seen(novel) && !seen(ko)); M.setAlwaysOut({ types: ['doujinshi'], tags: [], sources: [], groups: [] }); ok('… and all of it', seen(ko) && seen(harem) && !seen(fan));

  /* ---------- what there is to choose from ---------- */
  const EV = Object.values(SITES); M.setAdult(false); const off = M.choicesNow(EV); M.setAdult(true); const all18 = M.choicesNow(EV); M.setAdult(false);
  same('switched off: two ratings, no tag and no source for adults', [off.ratings, off.tags.some((t) => t.adult || ['erotica', 'explicit'].includes(t.rating)), off.sources.map((s) => s.id)], [['safe', 'suggestive'], false, ['11', '12']]); ok('… nor what names children, which is there to be left out while it is on; what was left out stays so', !['loli', 'shota', 'adult-cast'].some((x) => off.tags.some((t) => t.id === x)) && ['loli', 'shota', 'adult-cast'].every((x) => all18.tags.some((t) => t.id === x)) && M.queryNow(ask({ tags: { loli: -1 } })).query.tags.loli === -1); await go('locked'); ok('… nor under parental controls', !M.tagsNow().some((t) => t.young === 'never')); await go('off'); ok('switched on: all four, more tags, every source', all18.ratings.length === 4 && all18.tags.length > off.tags.length && all18.sources.length === 3, [all18.tags.length, off.tags.length]);
  ok('a search for what is not there now is not run at all', M.queryNow(ask({ ratings: ['explicit'] })) === null && M.queryNow(ask({ text: 'x', ratings: ['safe'] })).query.ratings.join() === 'safe' && M.queryNow(ask({ text: 'x' })).query.ratings.join() === 'safe,suggestive');
  M.setAdult(true); ok('… with the switch on it is, and what names children is left out of what is asked', (() => { const h = M.queryNow(ask({ ratings: ['explicit'] })); return h.query.ratings.join() === 'explicit' && !Object.entries(M.queryNow(ask({ ratings: ['explicit'], tags: { loli: 1 } })).query.tags).some(([k, v]) => k === 'loli' && v > 0); })());
  M.rememberRatings(['safe', 'erotica']); same('the ratings chosen last are there the next time, and only what there is', [M.ratingsChosen(), (M.setAdult(false), M.ratingsChosen()), (M.setAdult(true), M.ratingsChosen())], [['safe', 'erotica'], [], ['safe', 'erotica']]);

  /* ---------- a source's own filters ---------- */
  const F = [{ kind: 'header', name: 'Genres' }, { kind: 'group', name: 'Genre', fields: [{ kind: 'tri', name: 'Drama', state: 0 }, { kind: 'tri', name: 'Hentai', state: 0 }, { kind: 'tri', name: 'Lolicon', state: 0 }, { kind: 'check', name: 'Shota', state: true }, { kind: 'tri', name: 'لولي', state: 1 }] }, { kind: 'select', name: 'Kind', values: ['All', 'Adult', 'Comedy'], state: 2 }, { kind: 'text', name: 'Author', state: '' }, { kind: 'group', name: 'More', fields: [{ kind: 'check', name: 'Smut', state: false }] }];
  M.setAdult(false); let f = M.fieldsShown(F); const names = (l) => JSON.stringify(l); same('a source\'s own list, switched off: only what may be there; a group left empty is not drawn', f.fields.map((x) => x.fields?.map((y) => y.name).join() ?? x.values?.join() ?? x.name), ['Genres', 'Drama', 'All,Comedy', 'Author']);
  same('… given back whole, what was chosen in its place, and what names children left out', (() => { const e = structuredClone(f.fields); e[1].fields[0].state = 1; e[2].state = 0; const w = f.whole(e); return [w.length, w[1].fields.map((x) => x.state), w[2].state, w[2].values.length, w[4].fields[0].state]; })(), [5, [1, 0, 2, false, 2], 0, 3, false]);
  same('… and untouched it says what it said', f.whole(f.fields)[2].state, 2); M.setAdult(true); f = M.fieldsShown(F); ok('switched on: the words for adults are there, those for children still are not', /Hentai/.test(names(f.fields)) && /Smut/.test(names(f.fields)) && /Adult/.test(names(f.fields)) && !/Loli|Shota|لولي/.test(names(f.fields))); M.setAdult(false);
  same('chips on a work\'s page', [M.wordsShown(['Drama', 'Smut', 'Hentai', 'Loli', 'Slice of Life']), (M.setAdult(true), M.wordsShown(['Drama', 'Smut', 'Loli'])), M.setAdult(false)], [['Drama', 'Slice of Life'], ['Drama', 'Smut'], false]);
  same('… AniList\'s word for a tag that all may see stands by its other name only', [M.wordsShown(['Rape', 'Sexual Violence', 'おじさん', 'オフィスラブ']), (M.setAdult(true), M.wordsShown(['Rape']).length), M.setAdult(false)], [['Sexual Violence', 'おじさん', 'オフィスラブ'], 1, false]);
  { const at = (o, warning = 'mixed') => M.asAsked({ sourceId: '12', url: '/m/z', title: 'Some Pier', ...o }, { warning }), see = (o, w) => [M.mayShow(at(o, w), 'browse'), M.coverOf(at(o, w), 'browse')].join();
    same('one source\'s row, asked before it is a work: its own word on the age, a label, its genres', [see({}), see({ genres: ['Drama'] }), see({ rating: 'teen' }), see({ rating: 'mature' }), see({ rating: 'adults' }), see({ rating: 'everyone', genres: ['Smut'] }), see({ genres: ['R18 Manga'] }), see({}, 'safe'), see({ rating: 'everyone' }, 'adult')], ['true,blur', 'true,blur', 'true,show', 'true,blur', 'false,none', 'false,none', 'false,none', 'true,show', 'false,none']);
    M.setAlwaysOut({ types: ['manhwa'] }); const f = M.sourceFacts({ sourceId: '12', url: '/m/k', title: 'Some Pier', genres: ['Action'], origin: 'ko' }, SITES.mixed), g = M.sourceFacts({ sourceId: '12', url: '/m/l', title: 'Other Pier', genres: ['Action'], reading: 'strip' }, SITES.mixed);
    same('manhwa left out: also what a source only marks by its language, before and after it is a work; a strip is one', [see({ origin: 'ko', genres: ['Action'] }), see({ origin: 'ja' }), M.shown(M.buildWorks([f]).works).length, g.longStrip, (M.setAlwaysOut({ types: ['webtoon'] }), M.shown(M.buildWorks([g]).works).length)], ['false,blur', 'true,blur', 0, true, 0]); M.setAlwaysOut({ types: ['doujinshi'], tags: [], sources: [], groups: [] }); }
  same('a search that leaves such words out is run without them; one that asks for them is not', [M.queryNow(ask({ text: 'moon', tags: { hentai: -1, drama: -1 } })).query.tags, M.queryNow(ask({ text: 'moon', tags: { hentai: 1 } }))], [{ drama: -1, doujinshi: -1 }, null]);
  const fake = mangaFake(), S = await fake.sources(), night = (await fake.popular(fake.ID.night, 1)).items; same('a source\'s own rows, before anything of them is drawn', [M.itemsShown(night, S.find((s) => s.id === fake.ID.night)).length, (M.setAdult(true), M.itemsShown(night, S.find((s) => s.id === fake.ID.night)).length), M.setAdult(false)], [0, 1, false]);
  M.setAdult(true); const row = { sourceId: '13', url: `/m/${Object.keys(TABLE).indexOf('children + adult: a name in Japanese')}`, title: 'A plain name' }; same('… one whose page has shown what it is: its row, a name alone, is not there the next time; its neighbour is', [M.itemsShown([row, { ...row, url: '/m/other' }], SITES.adult).length, new M.WorkPool().add(M.sourceFacts(row, SITES.adult)).works().length, !localStorage.getItem('kt.manga.never').includes('/m/')], [1, 0, true]); M.setAdult(false);

  /* ---------- what a page says of other works ---------- */
  const tied = { relations: M.mdFacts({ id: uuid(77), attributes: { title: { en: 'Main Pier' }, contentRating: 'safe' }, relationships: [['sequel', 'safe'], ['side_story', 'pornographic'], ['doujinshi', 'safe']].map(([related, contentRating], i) => ({ id: uuid(80 + i), type: 'manga', related, attributes: { title: { en: `Tied ${i}` }, contentRating } })) }).relations };
  same('works it is tied to: one for adults is not named, nor a fan\'s', [M.relationsShown(tied).map((x) => x.title), (M.setAdult(true), M.relationsShown(tied).map((x) => x.title)), M.setAdult(false)], [['Tied 0'], ['Tied 0', 'Tied 1'], false]);
  same('«maybe the same»: only of two works that are both there', M.pairsShown([{ a: plain.key, b: hidden.key, ask: [] }, { a: plain.key, b: work['a safe source'].key, ask: [] }], M.shown(built.works)).length, 1); same('… and nothing more is asked about one that is not', M.asksShown([{ id: 'al:1', for: [plain.key, hidden.key], why: 'id' }, { id: 'al:2', for: [hidden.key], why: 'id' }], M.shown(built.works)), [{ id: 'al:1', for: [plain.key], why: 'id' }]);
  M.setAdult(true); M.searchRun(ask({ text: 'Tin roof' })); M.searchRun(ask({ text: 'Rain song' }), false); M.searchSave('Tin', ask({ text: 'Tin roof' })); M.searchSave('Rain', ask({ text: 'Rain song' }), true, false); same('searches: one that brought works for adults is not there while they are hidden, recent or saved', [M.recentNow().length, M.savedNow().length, (M.setAdult(false), M.recentNow().map((x) => x.text)), M.savedNow().map((x) => x.name)], [2, 2, ['Rain song'], ['Rain']]);
  same('… run again without the switch: it is there', (M.searchRun(ask({ text: 'Tin roof' })), M.recentNow().map((x) => x.text)), ['Tin roof', 'Rain song']);

  /* ---------- nothing is asked for ---------- */
  let asked = 0; const net = async () => { asked++; throw new Error('no network here'); }; const cov = await M.coversOf(work['children + adult: a tag'], { net }); ok('the covers of what is never shown are not even asked for', cov.covers.length === 0 && asked === 0);
  register();
  await require('./helpers/mangaChildDoors.cjs')({ ok, same });
  console.log(failed ? `\n${failed} failed` : `\nall passed (${cells} cells)`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/* ---------- the register ---------- */
// Every function of src/manga that gives out works, or something that names them. Whoever adds one: let it ask policy.ts,
// or write it down here with the reason why its answer is not for a screen as it is.
const GIVES = /\b(?:Work|WorkFacts|WorksOut|LibraryEntry|Reading|AlMangaItem|MangaPage|DownloadJob|EngineManga|EngineList|EngineSource|EngineField|Cover|MoreCover|CoversOut|MdCover|MbImage|MangaCategory|SavedSearch|WorkRelation|Maybe|NamePage)\b/;
const GATES = ['mayShow', 'shown', 'visible', 'coverOf', 'relationsShown', 'pairsShown', 'asksShown', 'sourcesAllowed', 'itemsShown', 'fieldsShown', 'choicesNow', 'queryNow', 'jobsShown', 'recentNow', 'savedNow', 'adultOn', 'here', 'hiddenCat'];
const FACTS_ = 'facts for WorkPool: what is known of a work must be complete before anybody can say whether it may be shown';
const RAW = {
  'parts.tieParts': 'puts the works it was given beside the parts of a book: whoever asks gives it what is shown',
  'backupPlan.homeless': 'asks mayShow through its own `show`', 'proofs.idsInCover': 'numbers in a catalogue, read from a cover\'s address',
  'backupPlan.entryFacts': FACTS_, 'backupPlan.cardOf': FACTS_, 'backupOwn.cleanWork': 'one work read back from a file of our own: planBackup asks for it', 'backupOwn.histCard': 'the work it was given, for its history record',
  'alManga.searchManga': FACTS_, 'alManga.mangaById': FACTS_, 'alManga.mangaByIds': FACTS_, 'alManga.mangaByNames': FACTS_, 'alManga.mangaRows': FACTS_, 'alManga.myManga': FACTS_, 'facts.alFacts': FACTS_, 'facts.mdFacts': FACTS_, 'facts.mbFacts': FACTS_, 'facts.mbShort': FACTS_, 'facts.sourceFacts': FACTS_,
  'facts.marked': FACTS_, 'bangumi.bgFacts': FACTS_, 'mediaarts.maFacts': FACTS_, 'wikidata.wdFacts': FACTS_, 'mangaupdates.muFacts': FACTS_, 'kitsu.ktFacts': FACTS_, 'moreVoices.filled': 'the work of the page that is open, with what its card had: the page asks mayShow',
  'moreVoices.moreCovers': 'covers for coversOf and coverSet.ts; asks mayShow through its own `mayAsk`', 'covers.fromMore': 'part of coversOf',
  'mangabaka.mbSearch': FACTS_, 'mangabaka.mbMatch': FACTS_, 'mangabaka.mbById': FACTS_, 'mangabaka.mbOf': FACTS_, 'mangadex.mdSearch': FACTS_, 'mangadex.mdById': FACTS_, 'mangadex.mdByIds': FACTS_, 'mangadex.mdOf': FACTS_,
  'coverOf.bareWork': 'only the key and the name it was given, laid out as a work', 'mangabaka.mbImages': 'covers for covers.ts coversOf', 'mangadex.mdCovers': 'covers for covers.ts coversOf', 'covers.fromMd': 'part of coversOf', 'covers.fromMb': 'part of coversOf', 'covers.mergeCovers': 'part of coversOf', 'covers.coverFor': 'picks from what coversOf gave',
  'works.buildWorks': 'the cards of a pool: shown() is asked for what is drawn', 'works.WorkPool.out': 'as buildWorks', 'works.WorkPool.works': 'as buildWorks (without what is never shown)', 'works.WorkPool.get': 'as buildWorks', 'works.WorkPool.whole': 'as buildWorks: workLoad.ts asks it only to tell an open page that its work is gone', 'works.WorkPool.factsOf': FACTS_, 'works.WorkPool.add': 'the pool itself', 'works.WorkPool.link': 'the pool itself',
  'feedLater.FeedPool.out': 'as WorkPool.out, for one work\'s own page: chapterFeed.ts asks for each', 'feedLater.FeedPool.get': 'as out', 'feedLater.FeedPool.factsOf': FACTS_, 'feedLater.FeedPool.said': FACTS_, 'works.WorkPool.said': FACTS_,
  'answerStore.answerKept': 'an extension\'s own answer as it gave it: askAll.ts takes it as one that came just now, and asks for what it draws',
  'library.fullWork': 'one work by its key: its page asks mayShow', 'library.libraryEntry': 'the entry of a work somebody already holds', 'library.mangaLibrary': 'a copy of the list readAll made: that one asks here() for every work', 'library.addToLibrary': 'the entry of the work it was given', 'library.addCategory': 'the one just made', 'query.savedSearches': 'policy.ts savedNow asks it',
  'askName.fill': 'filters on their way to a source: they are not drawn', 'askName.askName': 'one source\'s rows: whoever asks draws them through itemsShown, or as works through shown',
  'chapterFeed.factsOfWork': FACTS_, 'chapterFeed.sourcesNow': 'only which extensions are here, for listsNow to know whose kept lists count; nothing of it is shown', 'coverSet.byVolume': 'puts the covers it was given in order', 'doubles.suspects': 'picks from the entries it was given; the page of doubles asks for each pair', 'follow.newWorks': 'asks through its own `show` (gate.ts mayKeep)', 'shelf.Picked.of': 'picks from the entries it was given', 'renewFacts.renewed': 'an entry he has, with newer facts: it is written down, and the shelf asks before it shows one',
  'passes.waitsToo': 'says yes or no of a source it is handed', 'whom.turnOf': 'the same',
  'keptRule.verdictOf': 'that one is never shown, and nothing else of it', 'keptRule.factsKept': 'the facts it was given, or that word alone', 'keptRule.restated': FACTS_, 'askBoard.Board.said': FACTS_,
  'releaseOrder.homeAfter': 'how a work is read (language, group, extension), not which one',
  'twins.agesOf': 'who a work already held is for, not the work', 'twins.joined': 'the work already held, with the other one\'s places', 'twins.TwinFinder.same': 'what the library holds, for the plan of a backup, which asks for each',
  'people.worksOf': 'what somebody made as it is remembered for the next look (nothing that is never shown); follow.ts asks before it tells of one', 'askAll.filtersOf': 'the fields of one source for its own request: nothing of it is drawn',
  'alManga.mangaByNames': FACTS_,
};
/** What a file outside asks of a raw giver, and what it has to ask policy.ts for with it. */
const RULES = [
  [/\b(?:searchManga|mangaByIds?|mangaByNames|mangaRows|myManga|alFacts|mdFacts|mbFacts|mbShort|sourceFacts|mbSearch|mbMatch|mbById|mbOf|mdSearch|mdByIds?|mdOf|bgFacts|maFacts|wdFacts|muFacts|ktFacts|askMore|moreCovers|buildWorks|WorkPool)\b/, ['shown', 'mayShow', 'visible']],
  [/\.(?:popular|latest)\(|\bengine\w*(?:\(\))?\.search\(/, ['itemsShown', 'shown', 'mayShow', 'visible']], [/\bengine\w*(?:\(\))?\.sources\(/, ['sourcesAllowed', 'choicesNow']], [/\bengine\w*(?:\(\))?\.filters\(/, ['fieldsShown']],
  [/\bDownloadJob\b/, ['jobsShown', 'visible', 'mayShow']], [/\.relations\b/, ['relationsShown']], [/(?<!\.)\.maybe\b/, ['pairsShown']], [/\baskName\(/, ['itemsShown', 'shown', 'mayShow', 'visible']], [/\b(?:findTags|learnedTags|findNames|listNames|letters|repoCounts|lookCounts)\(/, ['adultOn']], [/\bout\(\)\.ask\b/, ['asksShown']],
];
const NEVER_OUTSIDE = [[/\bmangaPrefs\(\)\.adult\b|setMangaPrefs\(\{[^}]*\badult\b/, 'adultOn, setAdult'], [/\b(?:recentSearches|savedSearches|rememberSearch|saveSearch|usualTags|listedTags|leftOut|setLeftOut|withLeftOut)\(/, 'recentNow, savedNow, searchRun, searchSave, choicesNow, alwaysOut, setAlwaysOut, queryNow']];
/** Of RAW: what is given back is what the caller handed in, or no work at all. */
const MINE = new Set(['library.libraryEntry', 'library.mangaLibrary', 'library.addToLibrary', 'library.addCategory', 'coverSet.byVolume', 'covers.coverFor', 'backupPlan.homeless', 'proofs.idsInCover']);
/** (A file that is right as it is, and why.) */
const EXCUSED = {
  'views/manga/waitingSheet.ts uses .popular(': 'asked only whether the site lets the reader through: nothing of the answer is drawn',
  'views/stagesManga.ts calls coverOf.bareWork': 'the cover of a download that is in its list: jobShown of jobs.ts is asked for each of them',
  'views/manga/doubles.ts uses .maybe': 'each pair is asked of mayShow before it is drawn',
  'views/manga/waitingSheet.ts uses .popular(': 'only to learn whether the site lets one in: its answer is not looked at',
  'views/manga/work.ts uses .maybe': 'an extension\'s own entries of a like name: chapterFeed.ts asks for each', 'views/manga/workSheets.ts uses .maybe': 'the same',
};
/** What the chapters of a work are called says of it what its names say (chapterRule.ts). Where chapters are laid out, or read
 *  back from what is kept, one of these is asked. (Whoever adds such a place: ask, or write it down with the reason.) */
const CHAPTERS = [
  [/\bbuildChapters(?:Later)?\(|\b(?:engine|e|E)!?\.chapters\(/, ['listsShown', 'chaptersShown', 'wouldGo']], [/\bupdatesLog\(/, ['rowsShown', 'updateDays', 'freshCount' /* (updateDays, counted) */]], [/\ballHistory\(/, ['chaptersShown', 'historyDays', 'historyLines', 'mangaStats']], [/\bmangaJobList\(/, ['chapterShown']],
  [/\bj\.info\.title\b/, ['chapterShown', 'jobShown']], // (a download, by its chapter's name)
  [/(?<!\.)\.pages\(/, ['mayShow', 'chapterShown', 'chaptersShown']], // (the reader; a look into a chapter)
];
const TOLD = {
  'manga/lastPlaces.ts': 'only asks whether a chapter he has is still listed: nothing of the lists is drawn or kept',
  'manga/knownRows.ts': 'numbers alone, as a catalogue counts them: no list of an extension and no chapter\'s name is in it',
  'manga/chapters.ts': 'makes the lists it is given', 'manga/httpEngine.ts': 'the engine\'s door itself: hands both questions on, and whoever asked them looks at the answer', 'manga/rightWork.ts': 'part of the engine\'s door (httpEngine.ts): hands both questions on, and whoever asked them looks at the answer', 'manga/feedLater.ts': 'the same in a worker: chapterFeed.ts hands it what listsShown left', 'manga/feedWorker.ts': 'the worker of feedLater.ts', 'manga/jobsNative.ts': 'hands the call on: jobs.ts looks at every one', 'manga/updateRun.ts': 'the same: learn() of updates.ts asks listsShown of every list', 'manga/backupBring.ts': 'planBackup has read their names, and left such works out',
};
const chapterFaults = (file, text) => { const s = bare(text); return TOLD[file] ? [] : CHAPTERS.filter(([re, gates]) => re.test(s) && !gates.some((g) => new RegExp(`\\b${g}\\b`).test(s))).map(([re, gates]) => `${file} uses ${s.match(re)[0]} and does not ask ${gates.join(' or ')}`); };
/** `never` is what a card says by itself. Whoever decides over a work asks isNever or barred, which know what anybody said of it. */
const ALONE = { 'manga/nameFeed.ts': 'one answer of a catalogue, before it is a work', 'manga/nameLearn.ts': 'one row of an extension, before it is a work', 'manga/covers.ts': 'the work as it would be with a cover for adults', 'manga/migrate.ts': 'two works as they would be together', 'manga/rated.ts': 'where it is', 'manga/chapterRule.ts': 'beside barred' };
const aloneFaults = (file, text) => (/\bimport \{[^}]*(?<!as )\bnever\b[^}]*\} from/.test(bare(text)) && !ALONE[file] ? [`${file} asks never(): isNever of policy.ts knows more`] : []);
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
function functionsOf(text) { // [name, return type, body] of every exported function, arrow function and public method of an exported class
  const s = bare(text), out = []; const close = (i) => { let d = 0; for (; i < s.length; i++) { if ('([{'.includes(s[i])) d++; else if (')]}'.includes(s[i]) && !--d) return i; } return s.length; };
  const read = (name, at) => { const p = s.indexOf('(', at), e = close(p); let i = e + 1, d = 0; const t0 = i; for (; i < s.length; i++) { const c = s[i]; if ('([{<'.includes(c)) { if (c === '{' && !d && !/[:|&,<(]\s*$/.test(s.slice(t0, i))) break; d++; } else if (')]}'.includes(c) || (c === '>' && s[i - 1] !== '=')) d--; else if (c === '=' && s[i + 1] === '>' && !d) break; } const type = s.slice(t0, i).trim(); const end = s[i] === '{' ? close(i) : (() => { const n = s.indexOf('\nexport ', i); return n < 0 ? s.length : n; })(); out.push([name, type, s.slice(i, end)]); };
  for (const m of s.matchAll(/^export (?:async )?function (\w+)|^export const (\w+) = (?:async )?(?=[<(])/gm)) read(m[1] ?? m[2], m.index + m[0].length);
  for (const m of s.matchAll(/^export class (\w+)[^{]*\{/gm)) { const from = m.index + m[0].length, body = s.slice(from, close(from - 1)); for (const x of body.matchAll(/^ {2}(?!private|constructor)(?:async )?(\w+)(?=\()/gm)) read(`${m[1]}.${x[1]}`, from + x.index + x[0].length); }
  return out;
}
function insideFaults(mod, text) { const calls = new RegExp(`\\b(?:${GATES.join('|')})\\(`); return functionsOf(text).filter(([name, type, body]) => (!type.startsWith(':') ? true : GIVES.test(type) && !calls.test(body) && !RAW[`${mod}.${name}`])).map(([name, type]) => `src/manga/${mod}.ts ${name}: ${type.startsWith(':') ? 'gives out works without asking policy.ts' : 'say what it returns'}`); }
function outsideFaults(file, text) {
  const s = bare(text), imports = [...s.matchAll(/(?:from|import\()\s*'([^']*\/manga\/[^']+|\.\/policy)'/g)].map((m) => m[1]), inView = /^views\/manga/.test(file); if (!imports.length && !inView) return [];
  const asks = (g) => new RegExp(`\\b${g}\\b`).test(s) && /\/policy'/.test(s); const out = [];
  for (const [re, gates] of RULES) if (re.test(s) && !gates.some(asks)) out.push(`${file} uses ${s.match(re)[0]} and does not ask ${gates.join(' or ')}`);
  // (What RAW lists gives works as they are: a file that calls it asks here too, by whatever fits what it draws.)
  for (const k of Object.keys(RAW)) { const [mod, fn] = [k.slice(0, k.indexOf('.')), k.split('.').at(-1)]; if (/[A-Z]/.test(k.split('.')[1][0]) || !imports.some((i) => i.endsWith(`/${mod}`)) || !new RegExp(`(?<!\\.)\\b${fn}\\(`).test(s)) continue; if (!GATES.some(asks) && !MINE.has(k)) out.push(`${file} calls ${k} and asks nothing of policy.ts`); }
  for (const [re, use] of NEVER_OUTSIDE) if (re.test(s)) out.push(`${file} uses ${s.match(re)[0]}: ${use} of policy.ts are for that`); return out.filter((x) => !Object.keys(EXCUSED).some((k) => x.startsWith(k)));
}
function register() {
  const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith('.ts') ? [path.join(d, e.name)] : [])); const mods = files(MANGA).filter((f) => path.basename(f) !== 'policy.ts');
  const inside = mods.flatMap((f) => insideFaults(path.basename(f, '.ts'), fs.readFileSync(f, 'utf8'))); ok(`the register: every function of src/manga that gives out works asks the policy, or says why not (${mods.length} files)`, !inside.length, inside);
  const known = new Set(mods.flatMap((f) => functionsOf(fs.readFileSync(f, 'utf8')).map(([n]) => `${path.basename(f, '.ts')}.${n}`))); const gone = Object.keys(RAW).filter((k) => !known.has(k)); ok('… and nothing stands in it that is no more', !gone.length, gone);
  const others = files(SRC).filter((f) => !f.startsWith(MANGA + path.sep)), outside = others.flatMap((f) => outsideFaults(path.relative(SRC, f).replace(/\\/g, '/'), fs.readFileSync(f, 'utf8'))); ok('every screen that asks for works asks the policy too', !outside.length, outside);
  const every = files(SRC).map((f) => [path.relative(SRC, f).replace(/\\/g, '/'), fs.readFileSync(f, 'utf8')]).filter(([f]) => f !== 'manga/policy.ts'); same('… where chapters are laid out or read back, their names are asked about', every.flatMap(([f, x]) => chapterFaults(f, x)), []); same('… and whoever decides over a work asks what anybody said of it, not its card alone', every.flatMap(([f, x]) => aloneFaults(f, x)), []);
  ok('… nothing stands there that is no more', [...Object.keys(TOLD), ...Object.keys(ALONE)].every((f) => every.some(([x]) => x === f)));
  same('… it would see a new list of chapters that does not', [chapterFaults('views/manga/peek.ts', 'const list = await engine!.chapters(id, url); draw(list);').length, chapterFaults('views/manga/peek.ts', 'draw(listsShown(w, [{ sourceId: id, chapters: await engine!.chapters(id, url) }]));').length, chapterFaults('views/manga/look.ts', 'const five = (await engine.pages(id, url)).slice(0, 5);').length, chapterFaults('views/manga/look.ts', 'if (chapterShown(w, c.name)) five = (await engine.pages(id, url)).slice(0, 5);').length, chapterFaults('manga/soon.ts', 'export async function soon() { return (await updatesLog()).slice(0, 5); }').length, aloneFaults('views/manga/x.ts', "import { never } from '../../manga/policy'; if (!never(w)) draw(w);").length, aloneFaults('views/manga/x.ts', "import { isNever as never } from '../../manga/policy';").length], [1, 0, 1, 0, 1, 1, 0]);
  // (The register itself: it must see what it is for.)
  same('… it would see a list that does not', [insideFaults('people', 'export async function madeBy(name: string): Promise<Work[]> { return ask(name); }').length, insideFaults('people', 'export const madeBy = (name: string): Work[] => shown(ask(name));').length, insideFaults('people', 'export function madeBy(name: string) { return ask(name); }').length], [1, 0, 1]);
  same('… and a screen that does not', [outsideFaults('views/manga/x.ts', "import { WorkPool } from '../../manga/works'; const p = new WorkPool(); draw(p.works());").length, outsideFaults('views/manga/x.ts', "import { WorkPool } from '../../manga/works'; import { shown } from '../../manga/policy'; draw(shown(new WorkPool().works()));").length, outsideFaults('views/home.ts', "const { mangaPrefs } = await import('../manga/prefs'); if (mangaPrefs().adult) row();").length, outsideFaults('views/home.ts', 'const works = [];').length, outsideFaults('views/manga/y.ts', "import { cardOf } from '../../manga/backupPlan'; draw(cardOf(l));").length], [1, 0, 1, 0, 1]);
}
