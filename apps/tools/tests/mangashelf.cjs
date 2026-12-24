// The Manga library's shelf, in node:
//   · 3,000 works: rows, search, filters, orders and tabs without a pause;
//   · filters with three states, orders with the empty last, works moved between categories;
//   · the search's small language, Arabic and accents included, and nothing typed is an error;
//   · works for adults: in no list, tab, count, table or choice while the switch is off, back when it is on;
//   · likely twins when adding; many works at once; profiles kept apart; the table for a spreadsheet.
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, entry, T0 } = F;
const keys = (rows) => rows.map((r) => r.key.slice(3)).join();

async function main() {
  const M = await F.load(['shelf', 'shelfSearch', 'twins', 'keep', 'known', 'works', 'adopt', 'library/profiles']); const { shelf: S, twins: T, keep: K, known: N, profiles: P } = M; K.useBacking(K.inMemory());
  const base = S.cleanShelf(null); const adult = (on) => { globalThis.__adult = on; };

  // ---- 3,000 works
  const G = ['Action', 'Drama', 'Romance', 'Horror', 'Comedy', 'Time Travel']; const big = [], infos = new Map();
  for (let i = 1; i <= 3000; i++) {
    big.push(entry(i, { titles: [{ text: `Série n° ${(i * 7919) % 3001}`, kind: 'main', from: 'al' }, { text: `العنوان ${i}`, lang: 'ar', kind: 'alt', from: 'al' }, ...Array.from({ length: 6 }, (_, j) => ({ text: `Other name ${i} ${j}`, kind: 'alt', from: 'md' }))], authors: [`Author ${i % 400}`], genres: [G[i % 6], G[(i * 5 + 1) % 6]], origin: ['ja', 'ko', 'zh'][i % 3], status: ['ongoing', 'finished', 'hiatus'][i % 3], synopses: [{ lang: 'en', text: `A long story about number ${i}. `.repeat(20), from: 'al' }], adult: i % 10 === 0 },
      { category: i % 4 ? [`c${i % 4}`] : [], ...(i % 5 ? {} : { last: { key: 'n:1', releaseId: 's1|/x', page: 3, pages: 20, at: T0 - i * 1e6 }, readKeys: ['n:1'] }) }));
    infos.set(`al:${i}`, { total: i % 200, unread: i % 7 ? i % 150 : 0, newestAt: T0 - i * 1e7, checkedAt: T0 - i });
  }
  const p3 = base, c3 = [{ id: 'c1', name: 'One' }, { id: 'c2', name: 'Two' }, { id: 'c3', name: 'Three' }];
  let t = performance.now(); const rows = S.shelfRows({ entries: big, infos, cats: c3 }); const tRows = performance.now() - t;
  t = performance.now(); const first = S.shelve(rows, p3, c3); const tShelf = performance.now() - t; t = performance.now(); const miss = S.shelve(rows, p3, c3, { q: 'nothing has this' }); const tMiss = performance.now() - t;
  t = performance.now(); const found = S.shelve(rows, p3, c3, { q: 'author:"author 7" -manhwa unread>5' }); const tFind = performance.now() - t; t = performance.now(); for (const by of S.SORTS) S.shelve(rows, { ...p3, sort: { by, desc: true } }, c3, { q: 'number' }); const tSorts = (performance.now() - t) / S.SORTS.length;
  console.log(`     3,000 works: rows ${tRows.toFixed(0)} ms, shelf ${tShelf.toFixed(0)} ms, first search ${tMiss.toFixed(0)} ms, search ${tFind.toFixed(0)} ms, order ${tSorts.toFixed(0)} ms`);
  ok('3,000 works: made, searched, filtered and put in order without a pause', tRows < 2500 && tShelf < 600 && tMiss < 2500 && tFind < 600 && tSorts < 600 && miss.shown === 0 && found.shown > 0, { tRows, tShelf, tMiss, tFind, tSorts });
  ok('18+ off: not in a list, a tab or a count', first.all === 2700 && first.shown === 2700 && first.tabs.reduce((n, x) => n + x.rows.length, 0) === 2700 && !first.rows.some((r) => r.entry.work.adult), [first.all, first.shown]);
  adult(true); const withAdult = S.shelve(rows, p3, c3); ok('18+ on: all of them are back', withAdult.all === 3000 && withAdult.tabs.map((x) => x.rows.length).join() === '750,750,750,750'); adult(false);
  t = performance.now(); const finder = new T.TwinFinder(big); const tIdx = performance.now() - t; t = performance.now(); for (let i = 0; i < 50; i++) finder.find(big[i].work); const tTwin = (performance.now() - t) / 50; console.log(`     twins: index ${tIdx.toFixed(0)} ms, one work ${tTwin.toFixed(2)} ms`); ok('twins: a library of 3,000 is asked quickly', tIdx < 5000 && tTwin < 60, { tIdx, tTwin });

  // ---- filters and orders
  const few = [
    entry(1, { title: 'Berserk', authors: ['Miura Kentarou'], status: 'hiatus', genres: ['Action', 'Horror'], score: 93, year: 1989 }, { readKeys: ['n:1', 'n:2'], last: { key: 'n:2', releaseId: 's1|/2', page: 0, pages: 20, at: T0 - 5 }, category: ['c1'], al: { id: 1, status: 'CURRENT', progress: 2, score: 100 } }),
    entry(2, { title: 'Solo Leveling', origin: 'ko', longStrip: true, status: 'finished', genres: ['Action', 'Fantasy'], score: 84, year: 2018, sourceRefs: [{ sourceId: 's2', url: '/2', edition: 'main', linkedBy: 'id' }] }, { lang: 'ar', category: ['c1', 'c2'] }),
    entry(3, { title: 'Look Back', format: 'oneshot', status: 'finished', genres: ['Drama'], year: 2021 }, { readKeys: ['x:one'], category: ['c2'] }),
    entry(4, { title: 'Älice', status: undefined, genres: ['Romance'], year: 2015, synopses: [{ lang: 'en', text: 'She wakes up in another world.', from: 'al' }] }, { lang: 'pt-BR' }),
    entry(5, { title: 'هجوم العمالقة', status: 'finished', genres: ['Action', 'Drama'], year: 2009, score: 85 }, { lang: 'ar', category: ['gone'] }),
    entry(6, { title: 'Secret', adult: true, genres: ['Rare'], score: 99 }, { category: ['c3'] }), entry(7, { title: 'Child', genres: ['Never'] }),
  ];
  const inf = new Map([['al:1', { total: 380, unread: 378, marks: ['n:5'], newestAt: 50, foundAt: 9, checkedAt: 3, own: 14, note: 'Read the 2016 film first' }], ['al:2', { total: 200, unread: 200, newestAt: 40, foundAt: 8, checkedAt: 5 }], ['al:3', { total: 1, unread: 0, newestAt: 30 }], ['al:4', { total: 12, unread: 4, newestAt: 60, checkedAt: 1 }], ['al:5', { total: 139, unread: 139 }]]);
  const cats = [{ id: 'c1', name: 'Reading' }, { id: 'c2', name: 'مؤجل' }, { id: 'c3', name: 'Empty' }], prefs = S.cleanShelf({ catSort: { c2: { by: 'unread', desc: true } } });
  const R = S.shelfRows({ entries: few, infos: inf, cats, downloaded: (k) => (k === 'al:2' ? 30 : 0), source: (id) => (id === 's2' ? { name: 'My folder', local: true } : { name: 'Source One' }) });
  const see = (patch = {}, q) => S.shelve(R, { ...prefs, tabs: false, ...patch }, cats, { q }); const flt = (f) => keys(see({ filter: { ...S.noFilter(), ...f } }).rows);
  ok('tabs: no category first when a work is in none (or in one deleted), then the categories; each its own order', JSON.stringify(S.shelve(R, prefs, cats).tabs.map((x) => [x.name, keys(x.rows), x.unread])) === '[["","4,5",143],["Reading","1,2",578],["مؤجل","2,3",200],["Empty","",0]]', S.shelve(R, prefs, cats).tabs.map((x) => [x.name, keys(x.rows), x.unread]));
  ok('works for adults with child-character tags are never there', !keys(see().rows).includes('7') && !keys(see().rows).includes('6') && !JSON.stringify(S.choices(see().rows)).includes('Rare'));
  ok('three states: downloaded, unread, started, bookmarked, finished, tracked, own interval', flt({ flags: { downloaded: 1 } }) === '2' && flt({ flags: { unread: -1 } }) === '3' && flt({ flags: { started: 1 } }) === '1,3' && flt({ flags: { bookmarked: 1 } }) === '1' && flt({ flags: { finished: 1, unread: 1 } }) === '2,5' && flt({ flags: { tracked: -1 } }) === '2,3,4,5' && flt({ flags: { every: 1 } }) === '1');
  ok('type, status, language, source: any of those wanted, none of those left out', flt({ kinds: { manhwa: 1, oneshot: 1 } }) === '2,3' && flt({ kinds: { longstrip: -1 } }) === '1,3,4,5' && flt({ status: { finished: 1, oneshot: 1 } }) === '2,3,5' && flt({ status: { unknown: 1 } }) === '4' && flt({ langs: { ar: 1 } }) === '2,5' && flt({ sources: { s2: -1 } }) === '1,3,4,5');
  ok('tags: every one wanted', flt({ tags: { Action: 1, Drama: 1 } }) === '5' && flt({ tags: { Action: 1, Drama: -1 } }) === '1,2');
  ok('«downloaded only» goes on top of the filters', keys(see({ onlyDownloaded: true }).rows) === '2' && S.filtersOn({ onlyDownloaded: true, filter: { ...S.noFilter(), flags: { unread: 1 }, tags: { a: -1 } } }) === 3);
  ok('a filter is turned: these → not these → off', JSON.stringify([S.turn({}, 'x'), S.turn({ x: 1 }, 'x'), S.turn({ x: -1 }, 'x')]) === '[{"x":1},{"x":-1},{}]');
  const order = (by, desc = false) => keys(S.shelve(R, { ...prefs, tabs: false, sort: { by, desc } }, cats).tabs[0].rows);
  ok('orders: name (accents and scripts), chapters, last read, checked, newest, found, added, scores', order('title') === '4,1,3,2,5' && order('chapters', true) === '1,2,5,4,3' && order('lastRead', true).startsWith('1') && order('checked') === '4,1,2,3,5' && order('newest', true) === '4,1,2,3,5' && order('found', true) === '1,2,4,3,5' && order('added', true) === '1,2,3,4,5' && order('score', true) === '1,5,2,4,3' && order('mine') === '1,4,3,2,5', [order('title'), order('chapters', true), order('checked'), order('newest', true), order('found', true), order('score', true), order('mine')]);
  ok('unread: nothing left always comes last, both ways', order('unread') === '4,5,2,1,3' && order('unread', true) === '1,2,5,4,3', [order('unread'), order('unread', true)]);
  const rnd = (seed) => keys(S.shelve(R, { ...prefs, tabs: false, seed, sort: { by: 'random', desc: false } }, cats).tabs[0].rows); ok('random: the same until shuffled again', rnd(3) === rnd(3) && new Set([1, 2, 3, 4, 5, 6].map(rnd)).size > 3);
  ok('a random one: not the one just opened', S.anyOne(see().rows, 'al:4', 0).key !== 'al:4' && S.anyOne([see().rows[0]], see().rows[0].key, 0.99) && S.anyOne([], undefined, 0.5) === undefined);
  const b = S.badges(R[1], { badges: { downloaded: true, unread: true, local: true, lang: true } }); ok('badges: only those switched on, never a nought', JSON.stringify(b) === '{"downloaded":30,"unread":200,"local":true,"lang":"ar"}' && JSON.stringify(S.badges(R[2], { badges: { downloaded: true, unread: true, local: true, lang: false } })) === '{}');

  {
  // ---- the language its chapters were counted in; tags that may not be named; counts of a work never looked at
  const auto = S.shelfRows({ entries: [entry(20, {}, { lang: undefined }), entry(21, {}, { lang: undefined }), entry(22, {}, { lang: 'ko' })], infos: new Map([['al:20', { total: 9, unread: 2, lang: 'ar' }], ['al:21', { total: 0, unread: 0, lang: 'ar' }], ['al:22', { total: 9, unread: 2, lang: 'ar' }]]), cats: [] });
  ok('no language chosen: the one its chapters are counted in, on the badge and in the filter; none while there are none', auto.map((r) => r.lang ?? '-').join() === 'ar,-,ko' && keys(S.shelve(auto, { ...prefs, tabs: false, filter: { ...S.noFilter(), langs: { ar: 1 } } }, []).rows) === '20', auto.map((r) => r.lang));
  const asked = { ...prefs, filter: { ...S.noFilter(), tags: { Hentai: 1, Drama: 1 } } }, now = S.filtersNow(asked); ok('18+ off: a tag for adults chosen before is not among the filters, and does not empty the shelf', Object.keys(now.filter.tags).join() === 'Drama' && S.filtersOn(now) === 1 && Object.keys(asked.filter.tags).length === 2 && S.filtersNow(prefs) === prefs, now.filter.tags);
  const kn = (n, l) => ({ k: `n:${n}`, n, l: [l], f: 1 }); await N.editInfo('al:20', { total: 2, unread: 2, lang: 'ar' }); await K.keep().set(N.knownKey('al:20'), [kn(1, 'ar'), kn(2, 'ar'), kn(3, 'en'), kn(4, 'en')]); const re = await N.recount({ workKey: 'al:20', readKeys: ['n:1'] }, undefined); ok('counted again without a language said: in the one it was counted in', re.total === 2 && re.unread === 1 && re.lang === 'ar', re);
  const none = await N.recount({ workKey: 'al:23', readKeys: [] }, 'en'); ok('counted again before any chapter is known: not said to have none', none.total === undefined && none.unread === undefined, none);
  }

  // ---- the buttons that empty a search are a whole finger wide on a phone (only a PC has them smaller)
  const css = ['library', 'days'].map((n) => require('node:fs').readFileSync(`${F.SRC}/styles/manga-${n}.css`, 'utf8')).join('\n'); const small = [...css.matchAll(/([^{}]*\.(?:ml-x|mgd-x))\s*\{([^}]*)\}/g)].filter((m) => !/\.wide|html\.pc/.test(m[1]) && Number(/(?:^|[ ;])width: (\d+)px/.exec(m[2])?.[1] ?? 48) < 48).map((m) => m[1].trim()); ok('the button that empties a search: 48 px on a phone', small.length === 0 && css.includes('.ml-x {') && css.includes('.mgd-x {'), small);

  // ---- search
  const find = (q) => keys(see({}, q).rows.sort((a, b) => a.key < b.key ? -1 : 1));
  ok('search: names, authors, tags, notes, synopses, sources', find('berserk') === '1' && find('kentarou') === '1' && find('horror') === '1' && find('2016 film') === '1' && find('another world') === '4' && find('my folder') === '2' && find('alice') === '4');
  ok('search: Arabic however it is written, Arabic digits and commas', find('هجوم العمالقه') === '5' && find('هُجُوم') === '5' && find('year:٢٠٠٩') === '5' && find('action، drama') === '5');
  { const N = S.shelfRows({ entries: [{ ...few[0], work: { ...few[0].work, titles: [...few[0].work.titles, { text: '鬼滅の刃', lang: 'ja', kind: 'alt', from: 'al' }] } }], infos: inf, cats }); const got = (q) => S.shelve(N, { ...prefs, tabs: false }, cats, { q }).shown; ok('search: a name in mainland, Taiwan or Japanese characters is one name', ['鬼灭之刃', '鬼滅之刃', '鬼滅の刃', '鬼滅の', 'title:鬼灭', '鬼灯'].map(got).join() === '1,1,1,1,1,0'); }
  ok('search: words side by side, ||, &&, brackets, minus, quotes', find('action -horror') === '2,5' && find('horror || romance') === '1,4' && find('(horror || drama) && action') === '1,5' && find('-(action || drama)') === '4' && find('"look back"') === '3' && find('--action') === '1,2,5' && find("'look back'") === '3');
  ok('search: fields', find('author:miura') === '1' && find('tag:action -tag:"drama"') === '1,2' && find('tag:act') === '' && find('type:manhwa') === '2' && find('-manhwa') === '1,3,4,5' && find('status:completed') === '2,3,5' && find('lang:ar') === '2,5' && find('lang:pt') === '4' && find('cat:reading') === '1,2' && find('note:film') === '1' && find('src_id:s2') === '2' && find('desc:wakes') === '4', find('status:completed'));
  ok('search: numbers, ranges, days', find('unread>5') === '1,2,5' && find('chapters:>150') === '1,2' && find('total<=12') === '3,4' && find('year:2015-2020') === '2,4' && find('year:2018-') === '2,3' && find('year:-2000') === '1' && find('score>=85') === '1,5' && find('fi=14') === '1' && find('id:3') === '3' && find('added>=2026-01-01') === '1,2,3,4,5' && find('added<2026') === '' && find('added:2026-12') === '1,2,3,4,5' && find('added:2026-01-01..2026-12-31') === '1,2,3,4,5' && find('read=2') === '1');
  ok('search: what is not understood is looked for as typed', find('colour:blue') === '' && find('unread>many') === '' && S.shelve(R, prefs, cats, { q: '   ' }).shown === 5 && M.shelfSearch.shelfQuery('') === null);
  let bad = 0; for (const q of [')', '(', '((((', ')) berserk', '-', '||', '&& ||', '- -', '"', '"open', 'a:"', '('.repeat(400) + 'x', '-('.repeat(200), 'year:-', 'added:2026-99', '[*+?', '\\', 'tag:', '>', 'unread>', '\u0000']) { try { S.shelve(R, prefs, cats, { q }); } catch { bad++; } } ok('search: nothing typed is an error; a bracket too many ends nothing', bad === 0 && find(')) berserk') === '1' && find('(berserk') === '1');

  // ---- categories
  ok('a new work: into the category chosen, into none, or asked — also when the one chosen is gone', S.intoOnAdd(base, []).length === 0 && S.intoOnAdd({ into: 'ask' }, cats) === null && S.intoOnAdd({ into: 'c2' }, cats)[0] === 'c2' && S.intoOnAdd({ into: '' }, cats).length === 0 && S.intoOnAdd({ into: 'gone' }, cats) === null);
  const inA = [entry(1, {}, { category: ['c1', 'c2'] }), entry(2, {}, { category: ['c2'] })]; const sh = S.sharedCategories(cats, inA); const re = S.recategorised(inA, { c1: 1, c2: -1 });
  ok('categories of several works: all, some; put in and taken out, the rest as it was', sh.c1 === -1 && sh.c2 === 1 && !sh.c3 && re.every((e) => e.category.join() === 'c1') && re[0].key === 'al:1' && S.recategorised(inA, { c1: 1 })[1].category.join() === 'c2,c1');
  ok('what is kept is read whatever is there', S.cleanShelf('x').layout === 'comfortable' && S.cleanShelf({ catSort: { c1: { by: 'evil', desc: 1 } }, filter: { flags: { unread: 5, started: 1, evil: 1 }, tags: { x: -1 } } }).catSort.c1.by === 'title' && S.cleanShelf({ upright: 1e9 }).upright === 12 && JSON.stringify(S.cleanShelf({ filter: { flags: { unread: 5, started: 1, evil: 1 } } }).filter.flags) === '{"started":1}');

  // ---- many at once
  const pick = new S.Picked(); const tab = S.shelve(R, { ...prefs, tabs: false }, cats).tabs[0].rows; pick.toggle(tab[1].key); pick.through(tab[3].key, tab); ok('picked: from one to another, all, the opposite, only what is shown', pick.keys.size === 3 && (pick.opposite(tab), pick.keys.size === 2) && (pick.all(tab), pick.keys.size === 5) && (pick.keepOnly(tab.slice(0, 2)), pick.keys.size === 2) && pick.of(few).length === 2);
  const kn = [1, 2, 3, 4].map((n) => ({ k: `n:${n}`, n, l: n === 3 ? ['ar'] : ['en'], f: T0 })); const mk = (...a) => JSON.stringify(N.marking('al:1', kn, 'en', ...a));
  ok('marked read and unread: all in its language, the earlier ones, some', mk(true) === '{"key":"al:1","read":["n:1","n:2","n:4"]}' && mk(true, { upTo: 2 }) === '{"key":"al:1","read":["n:1","n:2"]}' && mk(false) === '{"key":"al:1","unread":"all","last":null}' && mk(false, { keys: ['x:a'] }) === '{"key":"al:1","unread":["x:a"]}');
  const c = N.counted([...kn, { k: 'n:5', n: 5, v: '2', l: ['en'], f: T0, at: 7 }, { k: 'n:5.5', n: 5.5, x: 1, l: ['en'], f: 1 }, { k: 'n:6', n: 6, p: ['n:6#1', 'n:6#2'], l: ['en'], f: 1 }, { k: 'x:note', l: ['en'], f: 1 }], N.marksIn(['n:1', 'vol:2', 'n:6#1', 'n:6#2']), 'en'); ok('counts are of its language, numbered ones without extras; a volume read and all parts read count', c.total === 5 && c.unread === 2 && c.top === 6, c);
  const one = N.counted([{ k: 'x:oneshot', l: ['en'], f: 1 }], N.marksIn([]), 'en'); ok('a work without a single number counts what it has', one.total === 1 && one.unread === 1);

  // ---- twins
  const lib = [entry(10, { title: 'Naruto', authors: ['Kishimoto Masashi'], ids: { al: 10, md: ['u1'] } }), entry(11, { title: 'Chainsaw Man', authors: ['Tatsuki Fujimoto'] }), entry(12, { title: 'Vinland Saga', authors: ['Makoto Yukimura'] })]; const tw = new T.TwinFinder(lib);
  const w = (o) => F.work(99, { key: 'src:s9|/x', ids: {}, sourceRefs: [{ sourceId: 's9', url: '/x', edition: 'main', linkedBy: 'title' }], ...o }); const ask = (o, f = tw) => f.find(w(o)).map((x) => `${x.entry.workKey}/${x.sure}`).join();
  ok('twins: the same number in a catalogue is the same work', ask({ title: 'ナルト', ids: { md: ['u1'] } }) === 'al:10/same');
  ok('twins: the same name is asked about, not when someone else wrote it or it has another number', ask({ title: 'NARUTO (Official Colored)' }) === 'al:10/likely' && ask({ title: 'Naruto', authors: ['Masashi Kishimoto'] }) === 'al:10/likely' && ask({ title: 'Naruto', authors: ['Someone Else'] }) === '' && ask({ title: 'Naruto', ids: { al: 777 } }) === '');
  ok('twins: a longer name by the same author is; its second part, a one-shot or a fan\'s story is not', ask({ title: 'Vinland Saga: New Print', authors: ['Yukimura Makoto'] }) === 'al:12/likely' && ask({ title: 'Vinland Saga: New Print' }) === '' && ask({ title: 'Chainsaw Man Part 2', authors: ['Tatsuki Fujimoto'] }) === '' && ask({ title: 'Naruto', format: 'oneshot' }) === '' && ask({ title: 'Naruto', doujinshi: true }) === '');
  const hand = (h) => new T.TwinFinder(lib, { same: [], apart: [], ...h }); ok('twins: «Keep both» and «Join» are remembered', ask({ title: 'Naruto' }, hand({ apart: [['al:10', 'src:s9|/x']] })) === '' && ask({ title: 'Other' }, hand({ same: [['src:s9|/x', 'al:10']] })) === 'al:10/same');
  const j = T.joined(lib[0].work, w({ title: 'ナルト', ids: { mb: 5 }, cover: 'https://x/c.jpg' })); ok('twins: joined, the other\'s places and names are added', j.key === 'al:10' && j.sourceRefs.length === 2 && j.ids.al === 10 && j.ids.mb === 5 && j.titles.length === 2 && j.cover === 'https://x/c.jpg' && M.works.keysOf(j).includes('src:s9|/x'));

  // ---- the store, and profiles kept apart
  S.shelfPrefs.set({ ...prefs, layout: 'list' }); await N.setNote('al:1', 'mine\r\n\r\nkept\u202e'); await N.toggleMark('al:1', 'n:3'); const p2 = P.addProfile('Second'); P.setActive(p2.id); K.keep();
  const other = await N.infoOf('al:1'); const otherShelf = S.shelfPrefs.get(); await N.setNote('al:1', 'theirs'); P.setActive('p1'); const mine = await N.infoOf('al:1');
  ok('profiles: orders, notes and marks of one are not the other\'s', otherShelf.layout === 'comfortable' && !otherShelf.catSort.c2 && S.shelfPrefs.get().catSort.c2 && !other.note && mine.note === 'mine\n\nkept' && mine.marks.join() === 'n:3' && (await K.keep(p2.id).get('info:al:1')).note === 'theirs');
  await Promise.all(Array.from({ length: 30 }, (_, i) => N.toggleMark('al:1', `n:${100 + i}`, true))); ok('changes to one work made at once are all kept', (await N.infoOf('al:1')).marks.length === 31);
  await N.setNote('al:1', ' '); ok('an empty note is no note', !('note' in (await N.infoOf('al:1'))));
  P.removeProfile(p2.id); const s0 = await K.sweep(); P.purgeGone('another run'); const s1 = await K.sweep(); ok('a profile deleted for good takes its records along, not before', s0 === 0 && s1 >= 1 && (await K.keep(p2.id).many('')).size === 0 && (await K.keep('p1').many('')).size > 0, [s0, s1]);
  await K.keep().write([['hist:src:a|1', { w: {}, c: [], d: [] }], ['info:src:a|1', { note: 'n' }]]); await M.adopt.adopt(['src:a|1'], 'al:55'); ok('a work whose key gets better keeps what was its own', (await N.infoOf('al:55')).note === 'n' && !!(await K.keep().get('hist:al:55')) && !(await K.keep().get('info:src:a|1')));
  const late = await M.adopt.infosFor([{ workKey: 'al:77', work: F.work(77, { ids: { al: 77, md: ['uu'] } }) }].map((e) => e)); await N.setNote('md:uu', 'older'); const found2 = await M.adopt.infosFor([{ workKey: 'al:77', work: F.work(77, { ids: { al: 77, md: ['uu'] } }) }]); ok('and the shelf finds it under the older key, and brings it along', !late.get('al:77') && found2.get('al:77').note === 'older' && (await N.infoOf('al:77')).note === 'older' && !(await K.keep().get('info:md:uu')));
  await K.keep().write([['hist:al:55', undefined], ['hist:al:56', { w: F.work(56), c: [{ k: 'n:1', r: 's|/1', p: 0, of: 1, at: 5, s: 9 }], d: [[1, 'en', 9, 0]] }]]); await K.keep().set('run', { x: 1 }); const packed = JSON.parse(JSON.stringify(await K.packKeep())), held = Object.keys(packed.p1); await K.keep().write(held.map((k) => [k, undefined])); await K.keep().set('info:al:56', { note: 'here meanwhile' });
  const n = await K.unpackKeep({ p1: { ...packed.p1, 'info:al:56': { note: 'of the file' }, run: { x: 2 }, evil: 1, 'known:x': [{ k: 4 }], 'hist:y': { w: 1 }, log: { a: 1 } }, 'p1:info:z': { 'info:q': {} }, __proto__: 3 }); ok('packed for the backup and put back; a run under way, strange keys and damaged records are not taken', !('run' in packed.p1) && n === held.length + 1 && (await N.infoOf('al:55')).note === 'n' && !!(await K.keep().get('hist:al:56')) && (await K.keep().get('run')).x === 1 && !(await K.keep().get('hist:y')) && !(await K.keep().get('known:x')), [n, held]);
  await K.undoUnpack(true); ok('and the restore taken back: as it was before it', (await N.infoOf('al:56')).note === 'here meanwhile' && !(await K.keep().get('info:al:55')) && !(await K.keep().get('hist:al:56'))); await K.undoUnpack(true);

  // ---- the table
  const odd = S.shelfRows({ entries: [entry(1, { title: '=HYPERLINK("http://x")', authors: ['A, B'] }), entry(2, { title: 'Hidden', adult: true })], infos: new Map(), cats: [] }); const csv = S.asTable(odd, { title: 'Title', authors: 'Authors', address: 'Address' });
  ok('the table: columns asked for, commas and quotes kept, no formulas, nothing hidden', csv === '\ufeffTitle,Authors,Address\r\n"\'=HYPERLINK(""http://x"")","A, B",https://anilist.co/manga/1\r\n', csv);
}
main().then(F.done).catch((e) => { console.error(e); process.exit(1); });
