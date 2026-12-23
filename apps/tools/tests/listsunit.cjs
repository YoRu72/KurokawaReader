// Three small pieces without a screen: a long M3U list (src/video/bigLists.ts — its items in the database, looked through,
// its favourites following a channel whose address changed), subtitles chosen before play (src/subs/before.ts — by
// language, the best match), and the timetable of English dubs (src/anime/dubs.ts). Made-up lists only.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const eq = (what, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); const ok = a === b; console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : `\n     got  ${a}\n     want ${b}`); if (!ok) fails++; };
const store = new Map(); globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { if (String(v).length > 200000) throw new Error('full'); store.set(k, String(v)); }, removeItem: (k) => store.delete(k) };
globalThis.__db = new Map();
const STUBS = { http: `export const request = async (u) => globalThis.__net(u);`, settings: `export const getSettings = () => ({});`, db: `export const db = { getMeta: async (k) => globalThis.__db.get(k), setMeta: async (k, v) => { globalThis.__db.set(k, v); } };`, 'library/profiles': `export const keyFor = (b, id) => b + ':' + id; export const activeProfile = () => ({ id: 'me' });` };
const plugin = { name: 'stubs', setup(b) { b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\/index$/, ''); return STUBS[rel] ? { path: rel, namespace: 'stub' } : undefined; }); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' })); } };
const load = async (code) => { const out = await esb.build({ stdin: { contents: code, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [plugin], logLevel: 'error' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
(async () => {
  const { B, P } = await load(`export * as B from './video/bigLists'; export * as P from './video/playlists';`);
  const ch = (i, g = i % 40) => ({ url: `https://tv.example/${i}.m3u8`, name: `Channel ${i}`, group: `Group ${g}`, added: 1 });
  const many = Array.from({ length: 12000 }, (_, i) => ch(i));
  const p = await B.createList('Long', many, 'https://lists.example/long.m3u');
  eq('a list of 12,000: its record is small, its count whole', [P.playlistOf(p.id).items.length, B.countOf(P.playlistOf(p.id)), store.get('kt.playlists:me').length < 2000], [1, 12000, true]);
  eq('and every item is there', (await B.itemsHere(P.playlistOf(p.id))).length, 12000);
  const s = await B.createList('Short', many.slice(0, 20), 'a.m3u'); eq('a short one stays whole in its record', [P.playlistOf(s.id).items.length, P.playlistOf(s.id).big ?? null], [20, null]);
  eq('groups with their counts, in the list’s order', B.groupsOf(many).slice(0, 2), [['Group 0', 300], ['Group 1', 300]]);
  const favs = new Set([many[5].url, many[45].url]);
  eq('looked through: words, group, favourites', [B.look(many, { q: 'channel 119', group: '', fav: false }, favs).length, B.look(many, { q: '', group: 'Group 3', fav: false }, favs).length, B.look(many, { q: '', group: '', fav: true }, favs).map((x) => x.name)], [132, 300, ['Channel 5', 'Channel 45']]);
  eq('accents and Arabic marks are no obstacle', B.look([{ name: 'Télé Un', url: 'a' }, { name: 'قَنَاة', url: 'b' }], { q: 'tele', group: '', fav: false }, new Set()).length + B.look([{ name: 'قَنَاة', url: 'b' }], { q: 'قناة', group: '', fav: false }, new Set()).length, 2);
  eq('a channel marked, then let go', [B.toggleFav(many[7]), B.favourites().length, B.toggleFav(many[7]), B.favourites().length], [true, 1, false, 0]);
  B.toggleFav(many[9]); const moved = many.map((x, i) => (i === 9 ? { ...x, url: 'https://tv.example/new9.m3u8' } : x)).slice(0, 5000);
  eq('read again with fewer channels', [await B.replaceItems(P.playlistOf(p.id), moved), (await B.itemsHere(P.playlistOf(p.id))).length], [5000, 5000]);
  eq('the favourite followed its channel’s new address', B.favourites().map((x) => x.url), ['https://tv.example/new9.m3u8']);
  await B.replaceItems(P.playlistOf(p.id), many.slice(0, 50)); eq('short now: back in its record', [P.playlistOf(p.id).items.length, P.playlistOf(p.id).big ?? null], [50, null]);
  await B.createList('Lost', many, 'x.m3u').then((q) => { globalThis.__db.clear(); return B.replaceItems(q, []).catch(() => 0).then(() => 0); }); const lost = await B.createList('Lost 2', many, 'x.m3u'); await B.createList('Other', many, 'y.m3u'); globalThis.__db.clear();
  eq('a long list whose items are not on this device is told apart from an empty one', await (await load(`export * as B from './video/bigLists';`)).B.itemsHere(P.playlistOf(lost.id)), null);

  // (A backup: a list read from a file is nowhere else, one read from an address can be read again.)
  const K = await load(`export * from './backupKept';`); await B.createList('From a file', many, 'box.m3u'); const recs = JSON.parse(store.get('kt.playlists:me')); const mine = recs.find((x) => x.name === 'From a file').id; const net = await B.createList('From an address', many, 'https://lists.example/a.m3u'); globalThis.__db.set('tv.disk.hand', { titles: { 'a|2020': 'out' }, files: {} });
  const data = { 'kt.p.ab12.playlists': store.get('kt.playlists:me'), 'kt.settings': '{}' }; const kept = JSON.parse(JSON.stringify(await K.keptFor(data, true)));
  eq('a backup takes along the channels of a list read from a file, and the titles put right by hand', [kept.lists[mine]?.length, net.id in kept.lists, kept.hand.titles, (await K.keptFor({ 'kt.settings': '{}' }, false))], [12000, false, { 'a|2020': 'out' }, null]);
  globalThis.__db.clear(); globalThis.__db.set('tv.disk.hand', { titles: { 'a|2020': { id: 'tt1' } }, files: {} }); await K.putKept(kept, data, true); eq('put back; what is here already stays', [globalThis.__db.get(`m3u.items:${mine}`)?.length, globalThis.__db.get('tv.disk.hand').titles], [12000, { 'a|2020': { id: 'tt1' } }]);
  await K.putKept({ lists: { [mine]: 'x', other: [{ url: 'a', name: 'b' }] }, hand: 5 }, data, true); eq('nothing the backup does not name is written', globalThis.__db.has('m3u.items:other'), false);

  const S = await load(`export * from './subs/before';`); const sub = (title, language, score, o = {}) => ({ r: { title, language, site: 's', ...o }, score, pack: !!o.pack, otherLang: false, applied: false });
  const xs = [sub('en pack', 'en', 90, { pack: true }), sub('en ep', 'en', 130), sub('ar partial', 'ar', 135, { partial: true }), sub('ar ep', 'ar', 128), sub('fr ep', 'fr', 100), sub('fr ep 2', 'fr', 99), sub('de', 'de', 98), sub('none', '', 60)];
  const g = S.byLanguage(xs, ['ar', 'en']);
  eq('languages: mine in my order, then the most found, the unnamed last', g.map((x) => `${x.lang}${x.items.length}`), ['ar2', 'en2', 'fr2', 'de1', '?1']);
  const best = (...a) => { const y = S.bestOf(...a); return y && [y.x.r.title, y.sure]; };
  eq('the best: this very episode, whole, in my first language', best(g, 4, ['ar', 'en']), ['ar ep', true]);
  eq('the language of the last episode', best(g, 4, ['ar', 'en'], 'en'), ['en ep', true]);
  eq('only a pack: chosen, not called the best', best(S.byLanguage([xs[0]], ['en']), 4, ['en']), ['en pack', false]);
  eq('nothing in my languages: nothing chosen', best(S.byLanguage([xs[4]], ['en']), 4, ['en']), null);

  const D = await load(`export * from './anime/dubs';`); const row = (id, ep, d, n = 12) => ({ episodeDate: d, episodeNumber: ep, episodes: n, media: { media: { id } } });
  const ids = D.parseDubs([row(1, 9, '2026-12-24T19:00:00Z'), row(2, 1, '2026-12-30T17:00:00Z', null), row(3, 5, 'bad'), row(1, 10, '2026-12-31T19:00:00Z'), {}, null].filter((x) => x !== null));
  eq('the timetable read, the nearest episode of a show kept', Object.entries(ids).map(([k, v]) => [k, v.ep, v.total ?? null]), [['1', 9, 12], ['2', 1, null]]);
  const now = Date.parse('2026-12-23T00:00:00Z'); eq('how many are out in English', [D.dubbedSoFar(ids[1], now), D.dubbedSoFar(ids[1], now + 3 * 86400e3), D.dubbedSoFar(ids[2], now)], [8, 9, 0]);
  eq('a broken answer: no shows', D.parseDubs({ nope: 1 }), {});
  console.log(fails ? `${fails} failed` : 'all good'); process.exit(fails ? 1 : 0);
})();
