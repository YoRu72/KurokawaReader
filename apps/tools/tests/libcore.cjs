// The library's core in node (src/library/*), with a storage made here and made-up titles:
//   · collections: create, rename, add/remove a title (toggle), reorder, delete and Undo (snapshot/restore), per profile;
//   · import: a good file read; hostile, oversized and garbage files refused with a reason and nothing changed; unknown
//     fields dropped, picture links never kept, names cut, sizes capped, ids checked;
//   · home layout: a row moved (never above the locked first row), a new row at its default place, hidden rows, reset
//     and its Undo, per profile;
//   · continue watching: the 2 % floor and the watched mark, one card a show (newest), «Next episode up» after a finished
//     episode, removed until played again, off;
//   · library sort/filter: each order, filters, the words, remembered per profile.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const T = (i, extra = {}) => ({ kind: 'tv', id: `tt300000${i}`, type: i % 2 ? 'movie' : 'series', name: ['Glass Harbour', 'Paper Comets', 'Echo Valley', 'The Ninth Tide', 'Lumen Street'][i % 5], year: String(2019 + i), rating: (6 + i * 0.5).toFixed(1), poster: `https://img.example/poster/${i}.png`, ...extra });

(async () => {
  const P = await load('library/profiles.ts'); P.migrate({});
  const C = await load('library/collections.ts'); const L = await load('library/homeLayout.ts'); const W = await load('library/continueWatching.ts'); const V = await load('library/libView.ts');

  // ---------- collections
  const a = C.createCollection('Weekend'); const b = C.createCollection('  Rainy‮ days\u0000 ');
  ok('created, names cleaned (no control or direction-override characters)', C.collections().length === 2 && b.name === 'Rainy days', b.name);
  C.renameCollection(a.id, 'Weekend films'); ok('renamed', C.collectionOf(a.id).name === 'Weekend films');
  ok('a title added (first), its picture link kept when it comes from the app', C.addToCollection(a.id, T(1)) && C.addToCollection(a.id, T(2)) && C.collectionOf(a.id).items[0].id === 'tt3000002' && C.collectionOf(a.id).items[0].poster === 'https://img.example/poster/2.png');
  ok('added again: taken out (a toggle)', C.addToCollection(a.id, T(2)) === false && !C.inCollection(a.id, T(2)) && C.inCollection(a.id, T(1)));
  ok('the lists a title is in', C.collectionsWith(T(1)).map((c) => c.id).join() === a.id);
  ok('reordered: down, up, not past the ends', C.moveCollection(a.id, 1) && C.collections()[1].id === a.id && !C.moveCollection(a.id, 1) && C.moveCollection(a.id, -1) && C.collections()[0].id === a.id);
  const snap = C.snapshot(); C.deleteCollection(a.id);
  ok('deleted', !C.collectionOf(a.id)); C.restore(snap); ok('Undo: back, with its titles and place', C.collections()[0].id === a.id && C.collectionOf(a.id).items.length === 1);
  ok('a title with a bad id or no name is refused', !C.addToCollection(a.id, { kind: 'tv', id: '../../etc', name: 'x' }) && !C.addToCollection(a.id, { kind: 'anime', id: 'abc', name: 'x' }) && !C.addToCollection(a.id, { kind: 'tv', id: 'tt1', name: '  ' }));

  // ---------- export / import
  C.addToCollection(a.id, { kind: 'anime', id: '142', name: 'Northbound Lanterns', year: '2026' });
  const file = C.exportCollections();
  const j = JSON.parse(file);
  ok('export: versioned, the lists and titles, no picture links', j.format === 'kurokawa-collections' && j.v === 1 && j.lists.length === 2 && !/img\.example/.test(file));
  const before = C.snapshot();
  const r = C.parseImport(file); ok('import of an exported file: read back whole', r.ok && r.lists.length === 2 && r.lists[0].items.length === 2 && r.dropped === 0, r);
  ok('…and nothing written until applied', C.snapshot() === before);
  const n = C.applyImport(r.lists); ok('applied: added after the reader\'s own, with new ids', n === 2 && C.collections().length === 4 && C.collections()[2].id !== a.id);
  const bad = [
    ['garbage', 'not json at all {'], ['empty text', ''], ['a number', '42'], ['an array', '[]'], ['another format', JSON.stringify({ format: 'other', v: 1, lists: [] })],
    ['a newer version', JSON.stringify({ format: 'kurokawa-collections', v: 2, lists: [{ name: 'x', items: [] }] })],
    ['no lists with a name', JSON.stringify({ format: 'kurokawa-collections', v: 1, lists: [{ items: [] }, 7, null] })],
    ['oversized (over 1 MB)', JSON.stringify({ format: 'kurokawa-collections', v: 1, lists: [{ name: 'x', items: [], pad: 'x'.repeat(1100 * 1024) }] })],
  ];
  const now = C.snapshot();
  for (const [what, text] of bad) { const x = C.parseImport(text); ok(`refused: ${what} → «${x.why}»`, x.ok === false && typeof x.why === 'string', x); }
  ok('a refused file changed nothing', C.snapshot() === now);
  const hostile = JSON.stringify({ format: 'kurokawa-collections', v: 1, __proto__: { polluted: 1 }, script: '<script>alert(1)</script>', lists: [
    { name: '<img src=x onerror=alert(1)>', home: 'yes', run: 'rm -rf /', items: [
      { kind: 'tv', id: 'tt3000009', name: 'Velvet Static', poster: 'https://evil.example/track.png', onclick: 'x()', type: 'series', year: '2024', rating: 8.4 },
      { kind: 'tv', id: 'javascript:alert(1)', name: 'bad id' }, { kind: 'file', id: '/etc/passwd', name: 'bad kind' }, { kind: 'anime', id: 77, name: 'A number id', rating: '99' },
      { kind: 'tv', id: 'tt3000009', name: 'Velvet Static again' }, { kind: 'tv', id: 'tt3000010', name: 'x'.repeat(5000), year: '<b>' },
    ] },
    ...Array.from({ length: 80 }, (_, i) => ({ name: `List ${i}`, items: Array.from({ length: i === 0 ? 900 : 1 }, (_, k) => ({ kind: 'anime', id: String(k + 1), name: `T${k}` })) })),
  ] });
  const hx = C.parseImport(hostile);
  const first = hx.ok && hx.lists[0];
  ok('hostile file: read with the bad parts dropped (50 lists at most, 500 titles a list)', hx.ok && hx.lists.length === 50 && hx.lists[1].items.length === 500 && hx.dropped > 0, hx.ok ? { n: hx.lists.length, d: hx.dropped } : hx);
  ok('hostile file: the name kept only as text (no markup runs: it is never HTML), cut to 80', first.name.startsWith('<img') && first.name.length <= 80);
  ok('hostile file: a bad id, a bad kind and a repeat dropped; a picture link never kept; unknown fields gone', first.items.length === 3 && first.items.every((x) => !x.poster && !('onclick' in x)) && first.items[0].rating === '8.4' && first.items[1].id === '77' && !first.items[1].rating, first.items);
  ok('hostile file: a long title cut to 200, a bad year dropped', first.items[2].name.length === 200 && !first.items[2].year);
  ok('hostile file: nothing reached the app\'s objects', ({}).polluted === undefined);
  ok('import when full: only as many lists as there is room for', C.applyImport(hx.lists) === 46 && C.collections().length === 50 && C.applyImport(hx.lists) === 0);

  // per profile
  const p2 = P.addProfile('Two'); P.setActive(p2.id);
  ok('collections are per profile: the second profile has none', C.collections().length === 0);
  C.createCollection('Mine'); P.setActive('p1'); ok('…and the first profile\'s are untouched', C.collections().length === 50 && !C.collections().some((c) => c.name === 'Mine'));

  // ---------- home layout
  const D = ['cont', 'series:top', 'cats', 'movie:top', 'genres', 'series:year'];
  ok('default order: as the home gives it, the locked row first', L.arrange('tv', D, 'cont').join() === D.join());
  L.moveRow('tv', D, 'genres', 1, 'cont');
  ok('a row moved to the top lands under the locked first row', L.arrange('tv', D, 'cont').join() === 'cont,genres,series:top,cats,movie:top,series:year', L.arrange('tv', D, 'cont'));
  L.moveRow('tv', D, 'series:year', 0, 'cont'); ok('never above the locked row', L.arrange('tv', D, 'cont')[0] === 'cont' && L.arrange('tv', D, 'cont')[1] === 'series:year');
  ok('the locked row itself does not move', L.moveRow('tv', D, 'cont', 4, 'cont')[0] === 'cont');
  const D2 = [...D.slice(0, 3), 'col:new', ...D.slice(3)];
  ok('a row the layout does not know yet (a new collection) takes its default place', L.arrange('tv', D2, 'cont').indexOf('col:new') === L.arrange('tv', D2, 'cont').indexOf('cats') + 1, L.arrange('tv', D2, 'cont'));
  L.setHidden('tv', 'cats', true); ok('a row hidden', L.isHidden('tv', 'cats') && !L.isHidden('anime', 'cats'));
  L.setLayout({ hero: false, density: 'compact', hideUnreleased: true });
  const was = L.resetLayout(); const after = L.layout();
  ok('reset: default order, nothing hidden, hero on, comfortable (the unreleased choice kept)', L.arrange('tv', D, 'cont').join() === D.join() && !L.isHidden('tv', 'cats') && after.hero && after.density === 'comfortable' && after.hideUnreleased);
  L.putLayout(was); ok('Undo of the reset: all as it was', !L.layout().hero && L.layout().density === 'compact' && L.isHidden('tv', 'cats') && L.arrange('tv', D, 'cont')[1] === 'series:year');
  P.setActive(p2.id); ok('home layout per profile: the second profile has the defaults', L.layout().hero && L.arrange('tv', D, 'cont').join() === D.join()); P.setActive('p1');
  ok('a broken layout reads as the defaults', (() => { localStorage.setItem('kt.home.layout', '{"order":{"tv":"x"},"hero":0,"density":"huge"}'); const l = L.layout(); L.putLayout(was); return l.hero === true && l.density === 'comfortable' && Array.isArray(l.order.tv); })());

  // ---------- continue watching
  const H = [
    { key: 'a1', pos: 600, duration: 1440, at: 100, imdbId: 'tt1', season: 1, episode: 2, show: 'Glass Harbour' },
    { key: 'a0', pos: 1440, duration: 1440, at: 90, imdbId: 'tt1', season: 1, episode: 1, watched: true },
    { key: 'b', pos: 10, duration: 1440, at: 95, imdbId: 'tt2' },
    { key: 'c', pos: 1400, duration: 1440, at: 80, imdbId: 'tt3', season: 2, episode: 5 },
    { key: 'd', pos: 6000, duration: 6200, at: 70, imdbId: 'tt4' },
    { key: 'e', pos: 300, duration: 1440, at: 60, anilistId: 55, episode: 3 },
    { key: 'f', pos: 300, duration: 1440, at: 50 },
  ];
  let e = W.cwEntries(H, { watchedPct: 90 });
  ok('part watched between 2 % and the watched mark; one card a show, its newest memory', e.map((x) => `${x.show}:${x.kind}`).join() === 'tv:tt1:part,tv:tt3:next,anime:55:part', e.map((x) => `${x.show}:${x.kind}`));
  ok('under 2 % (a start) not shown; a film past the mark not shown (no next episode)', !e.some((x) => x.show === 'tv:tt2' || x.show === 'tv:tt4'));
  ok('sorted by last watched', e.map((x) => x.m.at).join() === '100,80,60');
  W.setCw({ minPct: 10 }); ok('the floor raised to 10 %: a 21 % part stays, a 0.7 % one still out', W.cwEntries(H, { watchedPct: 90 }).length === 3);
  W.setCw({ minPct: 2 });
  ok('a watched mark of 99 %: the 97 % episode stays a part', W.cwEntries(H, { watchedPct: 99 }).find((x) => x.show === 'tv:tt3').kind === 'part');
  W.setCw({ nextUp: false }); ok('«Next episode up» off: finished episodes give no card', !W.cwEntries(H, { watchedPct: 90 }).some((x) => x.kind === 'next')); W.setCw({ nextUp: true });
  const prev = W.removeFromCw('tv:tt1', 150); e = W.cwEntries(H, { watchedPct: 90 });
  ok('removed from continue watching', !e.some((x) => x.show === 'tv:tt1'));
  ok('…until it is played again', W.cwEntries([...H, { key: 'a2', pos: 200, duration: 1440, at: 160, imdbId: 'tt1', season: 1, episode: 3 }], { watchedPct: 90 })[0].show === 'tv:tt1');
  W.setCw(prev); ok('Undo of the removal', W.cwEntries(H, { watchedPct: 90 })[0].show === 'tv:tt1');
  W.setCw({ on: false }); ok('continue watching off: no cards', W.cwEntries(H, { watchedPct: 90 }).length === 0); W.setCw({ on: true });
  P.setActive(p2.id); ok('continue-watching choices per profile', W.cwPrefs().on && Object.keys(W.cwPrefs().removed).length === 0); P.setActive('p1');

  // ---------- library sort/filter
  const items = [0, 1, 2, 3, 4].map((i) => ({ id: `tt${i}`, type: i % 2 ? 'movie' : 'series', name: ['Paper Comets', 'echo Valley', 'Glass Harbour', 'The Ninth Tide', 'Lumen Street'][i], year: i === 3 ? undefined : String(2020 + ((i * 3) % 5)), rating: i === 2 ? undefined : (6 + i).toFixed(1), added: 10 + i }));
  const seen = new Set(['tt1', 'tt2']); const names = (v, o = {}) => V.libShown(items, { ...V.LIB_DEFAULT, ...v }, { watched: (x) => seen.has(x.id), ...o }).map((x) => x.name.split(' ')[0]).join();
  ok('recent: newest added first', names({}) === 'Lumen,The,Glass,echo,Paper', names({}));
  ok('title: A–Z, case aside', names({ sort: 'title' }) === 'echo,Glass,Lumen,Paper,The', names({ sort: 'title' }));
  ok('year: newest first, no year last', names({ sort: 'year' }).endsWith('The'), names({ sort: 'year' }));
  ok('rating: best first, no rating last', names({ sort: 'rating' }) === 'Lumen,The,echo,Paper,Glass', names({ sort: 'rating' }));
  ok('filters: type, watched, not watched, collection, words', names({ type: 'movie' }) === 'The,echo' && names({ watched: 'watched' }) === 'Glass,echo' && names({ watched: 'unwatched', type: 'series' }) === 'Lumen,Paper' && names({ col: 'x' }, { inCol: (x) => x.id === 'tt4' }) === 'Lumen' && names({}, { q: 'VALLEY' }) === 'echo');
  V.setLibView({ sort: 'title', type: 'movie', watched: 'unwatched', col: 'c1' });
  ok('remembered', JSON.stringify(V.libView()) === JSON.stringify({ sort: 'title', type: 'movie', watched: 'unwatched', col: 'c1' }));
  P.setActive(p2.id); ok('remembered per profile (the second has the defaults)', JSON.stringify(V.libView()) === JSON.stringify(V.LIB_DEFAULT)); P.setActive('p1');
  localStorage.setItem('kt.lib.view', '{"sort":"evil","type":5}'); ok('a broken choice reads as the defaults', V.libView().sort === 'recent' && V.libView().type === 'all');

  // ---------- the play queue (library/queue.ts): add, no twice, remove, toggle, move, reorder, neighbours, the one
  // playing, what was watched since queued pruned (never the one playing), per profile, Undo, a broken store.
  const Q = await load('library/queue.ts');
  const film = { kind: 'tv', mid: 'tt5000001', type: 'movie', name: 'Paper Comets' }; const e1 = { kind: 'tv', mid: 'tt5000002', type: 'series', name: 'Echo Valley', season: 1, episode: 1 };
  const e3 = { ...e1, episode: 3 }; const an = { kind: 'anime', mid: '777', name: 'Lumen Street', season: 1, episode: 4 }; const show = { kind: 'tv', mid: 'tt5000003', type: 'series', name: 'The Ninth Tide' };
  ok('added in order; the same one never twice', Q.add(film, 1000) && Q.add(e1, 1000) && Q.add(e3, 1000) && !Q.add({ ...e3 }, 1000) && Q.queue().map((x) => x.name).join() === 'Paper Comets,Echo Valley,Echo Valley');
  ok('neighbours: after, before, none past the ends', Q.after(e1).episode === 3 && Q.before(e1).mid === 'tt5000001' && Q.after(e3) === null && Q.before(film) === null && Q.after({ kind: 'tv', mid: 'tt9' }) === null);
  ok('toggle: out, then in again (at the end)', Q.toggle(film) === false && !Q.isQueued(film) && Q.toggle(film) === true && Q.queue()[2].mid === 'tt5000001');
  const ids = Q.queue().map((x) => x.id); Q.move(ids[2], 0); ok('moved to the top', Q.queue()[0].id === ids[2] && Q.queue()[1].id === ids[0]);
  Q.reorder([ids[1], ids[0], ids[2]]); ok('reordered by ids', Q.queue().map((x) => x.id).join() === [ids[1], ids[0], ids[2]].join());
  ok('nav: not queued → the queue\'s first as next; queued → its neighbours', Q.navOf({ kind: 'tv', mid: 'tt9' }).next.id === ids[1] && Q.navOf({ kind: 'tv', mid: 'tt9' }).prev === null && Q.navOf(e1).prev.id === ids[1] && Q.navOf(e1).next.id === ids[2]);
  Q.add(an, 1000); Q.add(show, 1000);
  ok('a show queued without an episode stands for any of its episodes while one plays', Q.itemOf({ kind: 'tv', mid: 'tt5000003', season: 2, episode: 5 })?.name === 'The Ninth Tide' && Q.after({ kind: 'tv', mid: 'tt5000003', season: 2, episode: 5 }) === null && Q.before({ kind: 'tv', mid: 'tt5000003', season: 1, episode: 1 }).mid === '777');
  const qseen = [{ imdbId: 'tt5000002', season: 1, episode: 1, watched: true, at: 2000 }, { imdbId: 'tt5000002', season: 1, episode: 3, watched: true, at: 500 }, { anilistId: 777, episode: 4, watched: true, at: 3000 }, { imdbId: 'tt5000003', season: 1, episode: 1, watched: true, at: 3000 }, { imdbId: 'tt5000001', watched: false, at: 3000 }];
  Q.setPlaying(an, qseen);
  ok('watched since queued: pruned; watched before it was queued, not; the one playing, never; a show without an episode stays', !Q.isQueued(e1) && Q.isQueued(e3) && Q.isQueued(an) && Q.isQueued(show) && Q.isQueued(film) && Q.playingKey() === 'anime:777:1:4', Q.queue().map((x) => Q.keyOf(x)));
  Q.setPlaying(null, qseen); ok('…and once it stops playing, it goes too', !Q.isQueued(an));
  const qsnap = Q.snapshot(); Q.clear(); ok('cleared; Undo brings it back', !Q.queue().length && (Q.restore(qsnap), Q.queue().length === 3));
  P.setActive(p2.id); ok('per profile (the second has its own, empty)', Q.queue().length === 0 && Q.add(film) && Q.queue().length === 1); P.setActive('p1'); ok('…the first\'s untouched', Q.queue().length === 3);
  localStorage.setItem('kt.queue', '{"nope":1}'); ok('a broken store reads as empty', Q.queue().length === 0);
  localStorage.setItem('kt.queue', JSON.stringify([{ id: 'a', kind: 'evil', mid: 'x' }, { id: 'b', kind: 'tv', mid: 'tt1', name: 'Ok' }])); ok('items of an unknown kind dropped', Q.queue().length === 1 && Q.queue()[0].id === 'b');

  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
