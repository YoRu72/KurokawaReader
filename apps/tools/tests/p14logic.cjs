// The title page extras in node (src/tv/extras.ts, src/tv/alerts.ts), made-up titles only: the rating value (one decimal,
// AniList's 0-100 brought to 0-10), the advisory and related titles read from a title's own data, the rating grid's data
// (columns by season, steps 0-4, none under two rated episodes), the random episode (unwatched first, all seen: any aired),
// the alert diff (first look tells nothing; later only what newly aired) and the check that raises one notice per title,
// «picked for you» ranking (hidden under three titles of history, watched or listed ones left out, best share first),
// and the stores (alerts, genres, where to watch) kept per profile or shared as designed.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
globalThis.window = globalThis; globalThis.document = { documentElement: { classList: { contains: () => false } }, addEventListener() {}, createElement() { return { style: {}, classList: { add() {} }, append() {}, setAttribute() {}, addEventListener() {} }; }, body: {} };
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.navigator = { language: 'en' };
const ep = (s, e, rating, released = '2020-01-01T00:00:00Z') => ({ id: `x:${s}:${e}`, season: s, episode: e, name: `E${e}`, released, ...(rating !== undefined ? { rating } : {}) });
(async () => {
  const X = await load('tv/extras.ts');
  // rating
  ok('rating: one decimal', X.ratingValue('7.4') === '7.4' && X.ratingValue(7) === '7.0' && X.ratingValue('8,26') === '8.3');
  ok('rating: AniList 0-100 -> 0-10', X.ratingValue(82, 100) === '8.2' && X.ratingValue(0, 100) === null);
  ok('rating: junk is none', X.ratingValue('') === null && X.ratingValue('n/a') === null && X.ratingValue(undefined) === null && X.ratingValue(11) === null);
  // advisory / similar
  ok('advisory: age rating read', X.advisoryOf({ certification: 'PG-13' }) === 'PG-13' && X.advisoryOf({ contentRating: ' TV-MA ' }) === 'TV-MA');
  ok('advisory: none, empty, markup and overlong', X.advisoryOf({}) === null && X.advisoryOf({ certification: 'Not Rated' }) === null && X.advisoryOf({ advisory: '<b>Strong language</b>' }) === 'Strong language' && X.advisoryOf({ advisory: 'x'.repeat(300) }) === null);
  const map = (x) => (x && x.id && x.name ? { id: x.id, type: 'series', name: x.name, genres: [] } : null);
  ok('similar: from the data, once each, junk skipped', X.similarOf({ similar: [{ id: 'a', name: 'A' }, { id: 'a', name: 'A' }, 5, { id: 'b', name: 'B' }] }, map).map((m) => m.id).join() === 'a,b');
  ok('similar: absent -> empty (the row stays hidden)', X.similarOf({}, map).length === 0 && X.similarOf(null, map).length === 0);
  // grid
  const vs = [ep(1, 1, '7.0'), ep(1, 2, '9.0'), ep(2, 1, '8.0'), ep(2, 3, '6.0'), ep(0, 1, '9.9'), ep(2, 2)];
  const g = X.ratingGrid(vs);
  ok('grid: columns by season, specials out, rows by episode number', g.columns.map((c) => c.season).join() === '1,2' && g.rows.join() === '1,2,3', g);
  ok('grid: min/max and steps 0..4', g.min === 6 && g.max === 9 && g.columns[1].cells.get(3).step === 0 && g.columns[0].cells.get(2).step === 4 && g.columns[0].cells.get(1).step >= 1, g.columns);
  ok('grid: a gap stays a gap', !g.columns[1].cells.has(2));
  ok('grid: under two rated episodes -> none', X.ratingGrid([ep(1, 1, '8.0'), ep(1, 2)]) === null && X.ratingGrid(undefined) === null);
  ok('grid: all equal -> the middle step', X.ratingGrid([ep(1, 1, '8.0'), ep(1, 2, '8.0')]).columns[0].cells.get(1).step === 2);
  // random
  const all = [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1, undefined, '2999-01-01T00:00:00Z'), ep(0, 1)];
  const aired = (v) => Date.parse(v.released) <= Date.now(); const seen = new Set(['1:1', '1:2']);
  const pick = (rng) => X.randomEpisode(all, (v) => seen.has(`${v.season}:${v.episode}`), aired, rng);
  ok('random: unwatched first (only 1:3 qualifies)', [0, 0.5, 0.99].every((r) => { const v = pick(() => r); return v.season === 1 && v.episode === 3; }));
  seen.add('1:3'); const seenAll = new Set(); for (const r of [0, 0.4, 0.9]) { const v = pick(() => r); seenAll.add(`${v.season}:${v.episode}`); }
  ok('random: all seen -> any aired one; never specials or unaired', [...seenAll].every((k) => ['1:1', '1:2', '1:3'].includes(k)) && seenAll.size === 3, [...seenAll]);
  ok('random: nothing aired -> null', X.randomEpisode([ep(1, 1, undefined, '2999-01-01T00:00:00Z')], () => false, aired) === null);
  // diff
  const now = X.airedKeys([ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1, undefined, '2999-01-01T00:00:00Z'), ep(0, 1)], aired);
  ok('diff: aired keys only, specials out', now.map((x) => x.key).join() === '1:1,1:2,1:3' && now[2].label === 'S1E3');
  ok('diff: the first look tells nothing but keeps the list', X.diffEpisodes(null, now).fresh.length === 0 && X.diffEpisodes(null, now).keep.length === 3);
  const d = X.diffEpisodes(['1:1', '1:2'], now);
  ok('diff: only the newly aired', d.fresh.map((x) => x.key).join() === '1:3' && d.keep.join() === '1:1,1:2,1:3');
  ok('diff: nothing new -> nothing told', X.diffEpisodes(['1:1', '1:2', '1:3'], now).fresh.length === 0);
  ok('diff: an episode removed from the data is not told again when it returns', X.diffEpisodes(['1:1', '1:2', '1:3'], now.slice(0, 2)).keep.length === 3);
  // picked for you
  const T = (id, genres, r) => ({ id, type: 'series', name: id, genres, imdbRating: r });
  const hist = [{ genres: ['Drama', 'Crime'] }, { genres: ['Drama'] }, { genres: ['Mystery', 'Drama'] }];
  const cands = [T('a', ['Comedy'], '9'), T('b', ['Drama'], '7'), T('c', ['Drama', 'Crime'], '6'), T('d', ['Mystery'], '8'), T('e', ['Drama'], '8'), T('seen', ['Drama'], '9')];
  const r = X.pickedForYou(hist, cands, new Set(['seen']));
  ok('picked: best share first, ties by rating, none of other genres, seen left out', r.map((m) => m.id).join() === 'e,b,c,d', r.map((m) => m.id));
  ok('picked: hidden until three titles of history', X.pickedForYou(hist.slice(0, 2), cands, new Set()).length === 0 && X.pickedForYou([{ genres: [] }, ...hist.slice(0, 2)], cands, new Set()).length === 0);
  ok('names: each once', X.uniqueNames([' A ', 'B', 'A', '']).join() === 'A,B');

  // an add-on's title data: rating, advisory, related titles, episode ratings read; a plain one adds none of them
  const AC = await load('tv/addonCatalog.ts');
  const rich = AC.mapMeta({ id: 'x:1', type: 'series', name: 'Lumen Street', imdbRating: 8.25, certification: 'TV-PG', similar: [{ id: 'x:2', type: 'series', name: 'Echo Valley', genres: ['Drama'] }, { nope: 1 }], videos: [{ id: 'v1', season: 1, episode: 1, title: 'One', rating: '8.0' }, { id: 'v2', season: 1, episode: 2, title: 'Two' }] }, 'addon');
  ok('add-on data: advisory, related titles and episode ratings read', rich.advisory === 'TV-PG' && rich.similar.length === 1 && rich.similar[0].id === 'x:2' && rich.videos[0].rating === '8.0' && rich.videos[1].rating === undefined, rich);
  const plain = AC.mapMeta({ id: 'x:3', type: 'series', name: 'Plain' }, 'addon'); ok('add-on data: none of them when absent', plain.advisory === undefined && plain.similar === undefined);
  // stores and the check
  const P = await load('library/profiles.ts'); P.migrate({});
  const A = await load('tv/alerts.ts');
  A.setAlert({ id: 'tt1', kind: 'tv', name: 'Glass Harbour', known: ['1:1'] }, true); A.setAlert({ id: 'tt2', kind: 'tv', name: 'Paper Comets', known: null }, true);
  ok('alerts: stored, found by id', A.alerts().length === 2 && A.alertOf('tt1').name === 'Glass Harbour');
  const told = [];
  const load2 = async (a) => (a.id === 'tt1' ? [{ key: '1:1', label: 'S1E1' }, { key: '1:2', label: 'S1E2' }] : a.id === 'tt2' ? [{ key: '1:1', label: 'S1E1' }] : null);
  let n = await A.checkAlerts(load2, (a, f) => { told.push(`${a.id}:${f.map((x) => x.label).join('+')}`); });
  ok('check: one notice for the title with a new episode, none for the first look', n === 1 && told.join() === 'tt1:S1E2', told);
  ok('check: the list kept afterwards', A.alertOf('tt1').known.join() === '1:1,1:2' && A.alertOf('tt2').known.join() === '1:1');
  n = await A.checkAlerts(load2, () => { told.push('again'); }); ok('check: the same episodes are not told twice', n === 0 && told.length === 1);
  n = await A.checkAlerts(async () => { throw new Error('offline'); }, () => { told.push('x'); }); ok('check: a failing lookup tells nothing and loses nothing', n === 0 && A.alerts().length === 2);
  A.setAlert({ id: 'tt1', kind: 'tv', name: 'Glass Harbour' }, false); ok('alert off removes it', !A.alertOf('tt1') && A.alerts().length === 1);
  A.noteGenres('tt1', ['Drama', 'Crime']); ok('genres noted', A.genreLog().tt1.join() === 'Drama,Crime');
  A.recordWhere('tt1', ['My Add-on', 'My Add-on', 'Other']); ok('where to watch: names once each; cleared when none', A.whereOf('tt1').join() === 'My Add-on,Other' && (A.recordWhere('tt1', []), A.whereOf('tt1').length === 0));
  // per profile
  const keys = P.PROFILE_KEYS; ok('alerts and genres are per profile; where-to-watch is shared', keys.includes('kt.tv.alerts') && keys.includes('kt.tv.genres') && !keys.includes('kt.tv.where'));
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
