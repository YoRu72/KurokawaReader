// What a tag that is tapped or held stands for, and what «always leave out» does to what is found, in plain node:
// library/tagsOut.ts, tv/genres.ts, views/tagTap.ts (a title's words) and views/manga/tagRoad.ts (the ways of one word).
// The pages themselves: tests/tagtaps.cjs.     node tests/taglogic.cjs
const { build } = require('esbuild'); const path = require('node:path');
let fails = 0, oks = 0; const ok = (what, good, extra) => { console.log((good ? 'ok   ' : 'FAIL ') + what + (good || extra === undefined ? '' : `  ${JSON.stringify(extra).slice(0, 400)}`)); if (good) oks++; else fails++; };
const kept = new Map(); const store = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; }, clear: () => kept.clear() };
globalThis.HashChangeEvent = Event; const near = new EventTarget(); const loc = { hash: '#/manga', href: 'http://127.0.0.1/', host: '127.0.0.1', origin: 'http://127.0.0.1', search: '', pathname: '/' };
const el = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'contains' ? () => false : k === 'querySelector' || k === 'querySelectorAll' ? () => [] : el()), set: () => true, apply: () => el() });
Object.assign(globalThis, { localStorage: store, sessionStorage: store, location: loc, window: Object.assign(near, { localStorage: store, location: loc, setTimeout, clearTimeout, matchMedia: () => ({ matches: false, addEventListener() {} }) }), document: Object.assign(new EventTarget(), { documentElement: { lang: 'en', dir: 'ltr', dataset: {}, classList: { contains: () => false, toggle() {}, add() {}, remove() {} }, style: { setProperty() {} } }, querySelector: () => null, querySelectorAll: () => [], createElement: el, createElementNS: el, body: el(), head: el() }), history: { state: null, replaceState: (_s, _t, u) => { loc.hash = u.replace(/^[^#]*/, ''); }, pushState: (_s, _t, u) => { loc.hash = u.replace(/^[^#]*/, ''); } } });
(async () => {
  const r = await build({ stdin: { contents: `export * as O from './src/library/tagsOut'; export * as G from './src/tv/genres'; export { genresKept } from './src/tv/feed'; export * as T from './src/views/tagTap'; export * as M from './src/views/manga/tagRoad'; export { alwaysOut, setAdult } from './src/manga/policy'; export { routerInternals } from './src/router';`, resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'error', loader: { '.svg': 'text', '.css': 'empty', '.woff2': 'empty', '.ttf': 'empty', '.png': 'empty', '.wasm': 'empty' } });
  const m = { exports: {} }; new Function('module', 'exports', 'require', r.outputFiles[0].text)(m, m.exports, require); const { O, G, T, M, alwaysOut, setAdult, routerInternals, genresKept } = m.exports; const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---------- another catalogue's word for a genre ----------
  ok('a genre by another catalogue\'s word is the catalogue\'s own', same(['Science Fiction', 'Sci-Fi & Fantasy', ' talk show ', 'Kids', 'Horror', 'Film-Noir'].map(G.tvGenre), ['Sci-Fi', 'Sci-Fi', 'Talk-Show', 'Family', 'Horror', 'Film-Noir']));
  // ---------- always left out ----------
  const list = [{ n: 'a', genres: ['Horror'] }, { n: 'b', genres: ['Comedy'] }, { n: 'c', genres: ['Horror', 'Comedy'], entry: {} }], names = (l) => l.map((x) => x.n).join('');
  ok('nothing left out: the list itself', O.animeKept(list) === list && O.tvKept(list) === list);
  O.setOut('anime', 'Horror', true); O.setOut('tags', 'Cafe', true); O.setOut('tv', 'Sci-Fi', true); O.setOut('anime', 'Horror', true);
  ok('kept once each, by its kind', same(O.tagsOut(), { anime: ['Horror'], tags: ['Cafe'], tv: ['Sci-Fi'] }) && O.isOut('anime', 'Horror') && !O.isOut('tv', 'Horror'));
  ok('anime: gone from what is found, not what is on the reader\'s list', names(O.animeKept(list)) === 'bc'); ok('anime: asked for by name it is there', names(O.animeKept(list, ['Horror'])) === 'abc');
  ok('films: by any catalogue\'s word', names(O.tvKept([{ n: 'x', genres: ['Science Fiction'] }, { n: 'y', genres: ['Drama'] }, { n: 'z' }])) === 'yz');
  ok('films: asked for by another catalogue\'s word it is there', names(O.tvKept([{ n: 'x', genres: ['Science Fiction'] }], ['Science Fiction'])) === 'x');
  ok('the film database\'s numbers: left out too', names(genresKept([{ n: 'x', genres: [878] }, { n: 'y', genres: [18] }, { n: 'z', genres: [10765, 18] }])) === 'y');
  kept.set('kt.tags.out', '{"anime":"x","tags":[3,"","Cafe","Cafe"]}'); ok('a kept list that is not one: read as far as it goes', same(O.tagsOut(), { anime: [], tags: ['Cafe'], tv: [] })); kept.set('kt.tags.out', '{{'); ok('… or as none', same(O.tagsOut(), { anime: [], tags: [], tv: [] }));
  O.setOut('tv', 'War', true); O.setOut('tv', 'War', false); ok('the last one taken back: nothing is kept', !kept.has('kt.tags.out'));
  // ---------- a title's words ----------
  ok('anime: no genre for adults while 18+ is off', same(T.animeWords(['Action', 'Hentai'], false).map((w) => w.name), ['Action']) && T.animeWords(['Action', 'Hentai'], true).length === 2);
  ok('films: each once, none for adults', same(T.tvWords(['Sci-Fi', 'Science Fiction', 'Adult', ''], 'movie', false), [{ s: 'tv', name: 'Sci-Fi', type: 'movie' }]));
  ok('manga: where from, its form, its genres, each once; none for adults, none that names children', same(M.mangaWords({ origin: 'fr', format: 'oneshot', longStrip: true, genres: ['Drama', 'Smut', 'Shota', 'Manhwa'], tags: ['isekai', 'drama', 'Tea Ceremony'] }).map((w) => w.id ?? w.name), ['type:european', 'oneshot', 'long-strip', 'drama', 'isekai', 'Tea Ceremony']));
  // ---------- the ways of a word of a manga ----------
  const word = (id, name = '') => M.mangaRoad({ s: 'manga', name, ...(id ? { id } : {}) }), after = (f) => { f(); return loc.hash; };
  ok('no search yet: nothing to add it to', word('drama').add === null); ok('opened: the search on it alone', after(word('isekai').open) === '#/manga/search?tags=isekai', loc.hash);
  const both = word('drama'); ok('added to the search the reader came from, which is named', both.add?.what.length === 1 && after(both.add.go) === '#/manga/search?tags=drama,isekai', [both.add?.what, loc.hash]); ok('one that is in it already is not offered', word('drama').add === null);
  ok('the page a tag is on, opened from that search, still adds to it', (after(() => routerInternals.stack.push('/manga/work/al:1')), word('type:european').add?.what.length === 2));
  ok('types and forms', after(word('type:manhwa').open) === '#/manga/search?type=manhwa' && after(word('type:webtoon').open) === '#/manga/search?tags=long-strip' && after(word('oneshot').open) === '#/manga/search?tags=oneshot', loc.hash);
  ok('a word a site writes: its tag, or the words looked for', after(word('', 'Slice of Life').open) === '#/manga/search?tags=slice-of-life' && after(word('', 'Ghost Bakery').open) === '#/manga/search?q=Ghost+Bakery', loc.hash);
  ok('for adults while 18+ is off: no way at all', ['smut', 'shota', 'loli', 'adult-cast'].every((id) => { const x = word(id); return !x.open && !x.add && !x.out; }) && !word('', 'Smut').open);
  ok('… but a tag about who is in it has all of them', !!word('primarily-teen-cast').open && !!word('primarily-teen-cast').out);
  for (const id of ['type:european', 'long-strip', 'gore']) word(id).out.set(true);
  ok('always left out: a type, the long strip, a tag', alwaysOut().types.includes('european') && alwaysOut().types.includes('webtoon') && alwaysOut().tags.includes('gore') && word('type:webtoon').out.on, alwaysOut()); word('gore').out.set(false)(); ok('… taken back, and that undone', word('gore').out.on);
  for (const id of ['type:european', 'long-strip', 'gore']) word(id).out.set(false); ok('… all taken back', !alwaysOut().types.includes('european') && !alwaysOut().types.includes('webtoon') && !alwaysOut().tags.length, alwaysOut()); ok('manga itself cannot be left out of Manga', word('type:manga').out === null);
  setAdult(true); ok('18+ on: theirs open; what names children can only be left out', !!word('smut').open && !word('shota').open && !word('shota').add && !!word('shota').out);
  console.log(`${oks} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(String(e.stack).slice(0, 1500)); process.exit(1); });
