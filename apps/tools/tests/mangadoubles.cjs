// Works that stand in the library twice (src/manga/doubles.ts), in node, over the real library in memory:
//   · proven ones (one catalogue's number, one entry of a source) become one card with everything both had, and the way back;
//   · only likely ones are left alone and named; one taken apart is its own card again and is never joined again;
//   · what was joined is told once; works for adults are in no list while the switch is off;
//   · and several works' next chapters are put in the downloads at once (src/manga/addMany.ts).
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, T0, work, chapters } = F;
globalThis.window = globalThis.window ?? Object.assign(new EventTarget(), { location: { hash: '' } }); globalThis.CustomEvent = globalThis.CustomEvent ?? class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };
async function main() {
  const M = await F.load(['doubles', 'keep', 'known', 'library', 'addMany']); const { doubles: D, keep: K, known: N, library: L, addMany: Q } = M; K.useBacking(K.inMemory()); const lib = L.libraryPort;
  const one = (key, ids, titles, o = {}) => ({ ...work(1), key, ids, titles: titles.map((text, i) => ({ text, kind: i ? 'alt' : 'main', from: 'al' })), sourceRefs: [{ sourceId: 's1', url: `/m/${key}`, edition: 'main', linkedBy: 'id' }], ...o }); const read = (n) => Array.from({ length: n }, (_, i) => `n:${i + 1}`);
  const cat = L.addCategory('Later').id;
  lib.change([
    { key: 'al:1', work: one('al:1', { al: 1 }, ['Harbor Days'], { authors: ['Lena Moss'] }), read: read(5), addedAt: T0 },
    { key: 'src:s2|/hd', work: one('src:s2|/hd', { al: 1 }, ['Harbor Days'], { authors: ['Lena Moss'], sourceRefs: [{ sourceId: 's2', url: '/hd', edition: 'main', linkedBy: 'title' }] }), read: read(9), category: [cat], addedAt: T0 - 9e8, last: { key: 'n:9', releaseId: 's2|/9', page: 3, pages: 18, at: T0 } },
    { key: 'al:2', work: one('al:2', { al: 2 }, ['The Lamp'], { authors: ['Jon Avery'] }), addedAt: T0 }, { key: 'al:3', work: one('al:3', { al: 3 }, ['The Lamp'], { authors: ['Mira Halden'] }), addedAt: T0 },
    { key: 'src:s1|/n', work: one('src:s1|/n', {}, ['Night'], { adult: true }), addedAt: T0 }, { key: 'src:s2|/n', work: one('src:s2|/n', {}, ['Night'], { adult: true, sourceRefs: [{ sourceId: 's1', url: '/m/src:s1|/n', edition: 'main', linkedBy: 'id' }] }), addedAt: T0 },
  ]);
  await N.setNote('src:s2|/hd', 'Lent to a friend'); const was = JSON.stringify(lib.get('src:s2|/hd'));
  // (Asked by three at once — the library's page, a work's, the reader —: joined once, written down once.)
  const looks = await Promise.all([D.tidyDoubles(), D.tidyDoubles(), D.tidyDoubles()]), r = looks[0]; ok('three looks at once join once', looks.map((x) => x.joined).join() === '1,0,0' && (await D.joinings()).length === 1, [looks.map((x) => x.joined), (await D.joinings()).length]); const e = lib.get('al:1'); ok('proven doubles are one card', r.joined === 1 && !lib.get('src:s2|/hd'), [r.joined, lib.all().map((x) => x.workKey)]);
  ok('with everything both had', e.readKeys.length === 9 && e.work.sourceRefs.length === 2 && e.category.includes(cat) && e.addedAt === T0 - 9e8 && e.last?.key === 'n:9' && (await N.infoOf('al:1')).note === 'Lent to a friend', [e.readKeys.length, e.work.sourceRefs, e.category, e.last, await N.infoOf('al:1')]);
  ok('two works of one name by two people stay two', !!lib.get('al:2') && !!lib.get('al:3')); ok('told once', await D.news() === 1 && (await D.newsSeen(), await D.news()) === 0); ok('a second look finds nothing', (await D.tidyDoubles()).joined === 0);
  const j = (await D.joinings())[0]; const a = await D.takeApart(j, 0); ok('taken apart: as it was', JSON.stringify(lib.get('src:s2|/hd')) === was && (await N.infoOf('src:s2|/hd')).note === 'Lent to a friend', [lib.get('src:s2|/hd'), JSON.parse(was)]); ok('and the other without what was not its own', lib.get('al:1').readKeys.length === 5 && lib.get('al:1').work.sourceRefs.length === 1 && !lib.get('al:1').category.length, lib.get('al:1'));
  ok('never joined again', (await D.tidyDoubles()).joined === 0 && !!lib.get('src:s2|/hd')); await a.undo(); ok('taken back: one card again', !lib.get('src:s2|/hd') && lib.get('al:1').readKeys.length === 9 && (await D.joinings()).length === 1);
  const aged = D.together([[lib.get('al:2').work, { rating: 'safe', tags: ['drama'], genres: ['Drama'] }], [lib.get('al:3').work, { rating: 'erotica', adult: true, adultFrom: ['s1'], young: 'cast', tags: ['drama', 'school'], genres: ['School'] }]].map(([w, o]) => ({ workKey: w.key, work: { ...w, ...o }, category: [], preferredGroups: [], readKeys: [], addedAt: T0 })))[0].work;
  ok('who it is for, as either of them says it', aged.adult && aged.rating === 'erotica' && aged.young === 'cast' && aged.tags.join() === 'drama,school' && aged.adultFrom.join() === 's1', aged);
  // (Not the same after all: what only the other card said of its age goes with it; what was learned since stays.)
  const plain = one('al:5', { al: 5 }, ['Tide Line'], { rating: 'safe' }), grown = one('al:6', { al: 6 }, ['Tide Lines'], { rating: 'erotica', adult: true, adultFrom: ['s2'] }), word = (w) => JSON.stringify([w.adult, w.adultFrom, w.rating, w.young]);
  const once = async (since) => { lib.change([plain, grown].map((x) => ({ key: x.key, work: x, addedAt: T0 }))); await D.joinWorks([[lib.get('al:5'), lib.get('al:6')]], 'user'); const one1 = lib.get('al:5').work; if (since) lib.change([{ key: 'al:5', work: { ...one1, ...since } }]); await D.takeApart((await D.joinings()).find((x) => x.key === 'al:5'), 0); const out = [one1, lib.get('al:5').work, lib.get('al:6').work].map(word); lib.change(['al:5', 'al:6'].map((key) => ({ key, gone: true }))); return out; };
  globalThis.__adult = true; const [one1, five, six] = await once(); ok('taken apart: each says of its age what it said before', one1 !== word(plain) && five === word(plain) && six === word(grown), [one1, five, six]);
  const since = await once({ rating: 'explicit' }); ok('… but what was learned while they were one stays', JSON.parse(since[1])[2] === 'explicit' && JSON.parse(since[1])[0] === true, since); globalThis.__adult = undefined;
  const g = await D.joinWorks([[lib.get('al:2'), lib.get('al:3')]], 'user'); ok('two joined by hand', g.n === 1 && !lib.get('al:3')); await g.undo(); ok('and back', !!lib.get('al:3') && (await D.joinings()).length === 1);
  { const two = [lib.get('al:2'), lib.get('al:3')], had = (await D.joinings()).length, [x, y] = await Promise.all([D.joinWorks([two], 'user'), D.joinWorks([two], 'user')]); ok('«Join» twice in a hurry: one joining', x.n === 1 && y.n === 0 && (await D.joinings()).length === had + 1, [x.n, y.n]);
    // (Undo while looks at the library are under way: both cards again, and they stay two.)
    const cards = JSON.stringify(two); const [, ...more] = await Promise.all([x.undo(), D.tidyDoubles(), D.tidyDoubles()]); await D.tidyDoubles(); ok('… and «Undo», with looks going on: both as they were', JSON.stringify([lib.get('al:2'), lib.get('al:3')]) === cards && more.every((l) => !l.joined) && !L.handLinks().same.length && (await D.joinings()).length === had, [more.map((l) => l.joined), L.handLinks()]); }
  // (A chapter read while the joining is being written down is on the one card.)
  { const slow = { ...K.keep(), get: (x) => K.keep().get(x), many: (x) => K.keep().many(x), set: (a, v) => K.keep().set(a, v), change: (...x) => K.keep().change(...x), write: async (o) => { if (!slow.done) { slow.done = true; lib.change([{ key: 'al:3', read: ['n:7'] }]); } return K.keep().write(o); } }; const g = await D.joinWorks([[lib.get('al:2'), lib.get('al:3')]], 'user', { keep: slow }); ok('read meanwhile: not lost', lib.get('al:2').readKeys.includes('n:7'), lib.get('al:2').readKeys); await g.undo(); lib.change([{ key: 'al:3', unread: ['n:7'] }]); }
  // (The database refusing in the middle: nothing is joined, nothing is lost, nothing is told.)
  await N.setNote('al:3', 'Mine'); const cards = JSON.stringify(lib.all()), told = (await D.joinings()).length;
  const refuse = (n) => { const w = K.keep().write.bind(K.keep()); let i = 0; return { get: (x) => K.keep().get(x), many: (x) => K.keep().many(x), set: (x, v) => w([[x, v]]), change: (...x) => { if (++i > n) throw new Error('full'); return K.keep().change(...x); }, write: async (o) => { if (++i === n) throw new Error('full'); return w(o); } }; };
  for (const n of [1, 2]) ok(`refused at write ${n}: as before`, await D.joinWorks([[lib.get('al:2'), lib.get('al:3')]], 'user', { keep: refuse(n) }) === null && JSON.stringify(lib.all()) === cards && (await D.joinings()).length === told && (await N.infoOf('al:3')).note === 'Mine', [n, (await D.joinings()).length, told, await N.infoOf('al:3')]);
  ok('two that were refused are not held as joined by hand', !L.handLinks().same.length, L.handLinks());

  // ---- a category taken away and back: the same one, in its place, with the works hidden now too
  const c2 = L.addCategory('Finished').id; lib.change([{ key: 'al:2', category: [cat, c2] }, { key: 'src:s1|/n', category: [cat] }]); globalThis.__adult = false; const putBack = L.removeCategory(cat); ok('gone from its works', !lib.get('al:2').category.includes(cat) && !L.categories().some((c) => c.id === cat)); putBack(); globalThis.__adult = true;
  ok('back, first as before, in every work', L.categories({ all: true })[0].id === cat && lib.get('al:2').category.includes(cat) && lib.get('src:s1|/n').category.includes(cat), [L.categories({ all: true }), lib.get('al:2').category, lib.get('src:s1|/n')?.category]);
  globalThis.__adult = false; ok('works for adults: not joined, not named while they are off', (await D.joinings()).every((x) => x.main.entry.work.titles[0].text !== 'Night')); 

  // ---- many works' next chapters
  const src = [['s1', 'en'], ['s2', 'en']].map(([id, lang]) => ({ id, name: id, lang, home: '', repo: 'r', pkg: id, version: 1, warning: 'safe', ownServer: false, supported: true })); const asked = []; const engine = { chapters: async (id, url) => { asked.push(url); if (/al:3/.test(url)) throw new Error('no'); return chapters(1, 12); } }; const jobs = [];
  const q = await Q.queueMany([lib.get('al:1'), lib.get('al:2'), lib.get('al:3')], 2, { engine, sources: src, add: async (l) => { jobs.push(...l); } }); const of = (k) => jobs.filter((x) => x.workKey === k).map((x) => x.chapterKey).join();
  ok('the next two of each, from where reading stopped', of('al:1') === 'n:10,n:11' && of('al:2') === 'n:1,n:2' && q.chapters === 4 && q.works === 2, [of('al:1'), of('al:2'), q]); ok('the one nobody answered for is named', q.failed.map((x) => x.workKey).join() === 'al:3');
}
main().then(F.done, (e) => { console.error(e); process.exit(1); });
