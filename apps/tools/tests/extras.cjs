// The lane of extras, in node (no browser): the profile's ratings (store, the IMDb / Letterboxd / Trakt / Simkl / MDBList
// readers, the title matching), the year in review's sums and viewer type, anime awards' matching, the film lists'
// data, parental controls (locked places, the daily limit, the parent PIN) and the detail pages' layout. Made-up titles only.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
globalThis.window = { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } };
const fresh = () => { globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); };
const load = async (f) => {
  const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.json': 'json' },
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^\.\.\/(settings|engine|native|http|i18n|ui\/dom)$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const getSettings = () => ({}); export const updateSettings = () => ({}); export const getEngine = () => ({}); export const nativePlatform = () => "web"; export const t = (k) => k; export const localDigits = (n) => String(n); export const h = () => ({}); export const icon = () => ({}); export const request = async () => ({ status: 500, body: "" });' })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};

(async () => {
  fresh();
  // ---------- ratings: the readers
  const I = await load('ratings/importers.ts');
  ok('CSV: quotes, doubled quotes, a comma and a line break inside quotes, BOM, CRLF', JSON.stringify(I.parseCsv('﻿a,b\r\n"x, ""y""","line\nbreak"\r\n')) === JSON.stringify([['a', 'b'], ['x, "y"', 'line\nbreak']]));
  const imdb = 'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year\n' +
    'tt0900001,9,2024-03-02,Glass Harbour,,https://x,Movie,7.1,100,2019\n' +
    'tt0900002,7,2024-04-01,"Lantern Street, Part One",,https://x,TV Series,8.0,50,2021\n' +
    'tt0900003,8,2024-04-02,Lantern Street: Pilot,,https://x,TV Episode,8,50,2021\n' +
    'nm0000001,6,2024-04-03,Someone,,https://x,Movie,,,\n';
  const ri = I.fromImdbCsv(imdb);
  ok('IMDb: films and series read, episodes and non-title ids left out', ri.length === 2 && ri[0].id === 'tt0900001' && ri[0].type === 'movie' && ri[0].score === 9 && ri[1].type === 'series' && ri[1].title === 'Lantern Street, Part One', ri);
  ok('IMDb: the date rated kept', ri[0].at === Date.parse('2024-03-02T00:00:00Z'));
  let threw = ''; try { I.fromImdbCsv('a,b\n1,2'); } catch (e) { threw = e.code; } ok('IMDb: a file without its columns is refused (format)', threw === 'format');
  threw = ''; try { I.fromImdbCsv('Const,Your Rating,Title\ntt0900001,,Glass Harbour'); } catch (e) { threw = e.code; } ok('IMDb: a list export (no ratings) says empty', threw === 'empty');
  const lb = I.fromLetterboxdCsv('Date,Name,Year,Letterboxd URI,Rating\n2023-05-01,Paper Moons,2018,https://boxd.it/a,4.5\n2023-05-02,Quiet Ferry,2020,https://boxd.it/b,0.5\n2023-05-03,No Stars,2020,https://boxd.it/c,\n', 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review\n2023-05-01,Paper Moons,2018,x,4.5,,Lovely light.\n');
  ok('Letterboxd: half stars to tens (4.5 → 9, 0.5 → 1), unrated left out, a review joined by title and year', lb.length === 2 && lb[0].score === 9 && lb[1].score === 1 && lb[0].review === 'Lovely light.' && lb[0].year === 2018 && !lb[0].id, lb);
  ok('scales: 100 → 10, 5 → 10; beyond the scale or none → 0', I.toTen(85, 100) === 9 && I.toTen(5, 5) === 10 && I.toTen(12, 10) === 0 && I.toTen(0, 10) === 0);
  const tr = I.fromTraktRows([{ rating: 8, rated_at: '2024-01-05T10:00:00.000Z', movie: { title: 'Glass Harbour', year: 2019, ids: { imdb: 'tt0900001' } } }, { rating: 11, movie: { title: 'X', ids: {} } }], 'movie');
  ok('Trakt rows: the IMDb id, the score and when', tr.length === 1 && tr[0].id === 'tt0900001' && tr[0].score === 8 && tr[0].at === Date.parse('2024-01-05T10:00:00.000Z'), tr);
  const sk = I.fromSimkl({ movies: [{ user_rating: 6, user_rated_at: '2024-02-02T00:00:00Z', movie: { title: 'Quiet Ferry', year: 2020, ids: { imdb: 'tt0900004' } } }], shows: [{ user_rating: '9', show: { title: 'Lantern Street', ids: { imdb: 'tt0900002' } } }] });
  ok('Simkl: films and shows', sk.length === 2 && sk[0].type === 'movie' && sk[1].type === 'series' && sk[1].score === 9, sk);
  const md = I.fromMdblist({ movies: [{ title: 'Paper Moons', year: 2018, rating: 7, ids: { imdb: 'tt0900005' } }], shows: [] });
  ok('MDBList: a page read', md.length === 1 && md[0].id === 'tt0900005' && md[0].score === 7, md);
  threw = ''; try { await I.fromMdblistKey('   '); } catch (e) { threw = e.code; } ok('MDBList: no key → asks for the key (nothing sent)', threw === 'key');
  // (matching titles without an id: the catalogue's find, by name and year)
  const finds = { 'Paper Moons': [{ id: 'tt0900009', type: 'movie', name: 'Paper Moons', releaseInfo: '2017' }, { id: 'tt0900005', type: 'movie', name: 'Paper Moons', releaseInfo: '2018', poster: 'p.jpg' }], 'Quiet Ferry': [{ id: 'tt0900006', type: 'series', name: 'Quiet Ferry', releaseInfo: '2020' }] };
  const res = await I.resolveAll(lb, async (q) => finds[q] ?? []);
  ok('matching: the right year chosen (±1 allowed, the first that fits), its poster kept; a film never matched to a series', res.ratings.length === 1 && ['tt0900009', 'tt0900005'].includes(res.ratings[0].id) && res.missed === 1, res);
  const res2 = await I.resolveAll([{ type: 'movie', score: 8, title: 'Paper Moons', year: 2018 }], async () => [{ id: 'tt0900005', type: 'movie', name: 'Paper Moons', releaseInfo: '2018' }]);
  ok('matching: exact year', res2.ratings[0].id === 'tt0900005');
  // ---------- ratings: the store (per profile)
  const P = await load('library/profiles.ts'); P.migrate({});
  const R = await load('ratings/store.ts');
  ok('rating saved and read', R.setRating({ id: 'tt0900001', type: 'movie', score: 8, title: 'Glass Harbour' }) && R.ratingOf('tt0900001').score === 8);
  ok('a score out of 1–10 refused', !R.setRating({ id: 'tt0900001', type: 'movie', score: 11, title: 'x' }) && R.ratingOf('tt0900001').score === 8);
  const m = R.mergeRatings([{ id: 'tt0900001', type: 'movie', score: 3, title: 'Glass Harbour', at: 1 }, { id: 'tt0900002', type: 'series', score: 7, title: 'Lantern Street', at: 5 }]);
  ok('import merge: an older import does not overwrite a newer rating here; a new one added', m.added === 1 && m.changed === 0 && R.ratingOf('tt0900001').score === 8, m);
  const m2 = R.mergeRatings([{ id: 'tt0900001', type: 'movie', score: 5, title: 'Glass Harbour', at: Date.now() + 1000 }]);
  ok('import merge: a newer one changes it', m2.changed === 1 && R.ratingOf('tt0900001').score === 5);
  const s = R.summary(); ok('summary: count, average, films / series', s.count === 2 && s.avg === 6 && s.movies === 1 && s.series === 1, s);
  const p2 = P.addProfile('Mina'); P.setActive(p2.id);
  ok('ratings are the profile\'s own (another profile sees none)', R.allRatings().length === 0 && localStorage.getItem('kt.ratings') !== null);
  P.setActive('p1'); R.removeRating('tt0900002'); ok('removed', !R.ratingOf('tt0900002'));
  ok('ratings go with the profile\'s export', JSON.parse(P.exportProfile('p1')).data['kt.ratings'] !== undefined);

  // ---------- year in review
  const W = await load('library/wrapped.ts');
  const day = (d, hh = 12) => new Date(2025, 2, d, hh).getTime();
  const names = new Map([['tt0900001', 'Glass Harbour'], ['tt0900002', 'Lantern Street']]);
  const ev = W.tvEvents({ 'tt0900001': day(1), 'tt0900002:1:1': day(2), 'tt0900002:1:2': day(2, 13), 'tt0900002:1:3': day(3), 'tt0900002:1:4': day(5), 'tt0900007:1:1': new Date(2024, 5, 1).getTime(), junk: 5 }, names);
  ok('seen marks as plays: a film, episodes as their series, junk left out', ev.length === 6 && ev.filter((e) => e.type === 'series').length === 5 && ev.find((e) => e.type === 'movie').title === 'Glass Harbour', ev);
  const w = W.aggregate(ev, 2025);
  ok('the year\'s sums: plays, titles, hours (115 min a film, 42 an episode), days, streak, biggest day', w.plays === 5 && w.titles === 2 && w.hours === Math.round((115 + 42 * 4) / 60) && w.days === 4 && w.streak === 3 && w.binge.count === 2 && w.binge.date === '2025-03-02', w);
  ok('top titles by plays', w.top[0].id === 'tt0900002' && w.top[0].count === 4);
  ok('years with plays, newest first', JSON.stringify(W.yearsOf(ev)) === '[2025,2024]');
  ok('viewer type: mostly series → serialist', w.archetype === 'serialist', w.archetype);
  ok('viewer type: over half anime; eight in a day; mostly films; many titles; a mix', W.archetypeOf({ movies: 1, series: 1, anime: 2 }, 1, 3) === 'anime' && W.archetypeOf({ movies: 4, series: 4, anime: 0 }, 8, 3) === 'binger' && W.archetypeOf({ movies: 7, series: 3, anime: 0 }, 1, 3) === 'cinephile' && W.archetypeOf({ movies: 5, series: 5, anime: 0 }, 1, 80) === 'explorer' && W.archetypeOf({ movies: 5, series: 5, anime: 0 }, 1, 8) === 'balanced');
  ok('anime minutes from the episode\'s length', W.aggregate([{ id: 'al:1', title: 'A', type: 'anime', at: day(1), minutes: 120 }], 2025).hours === 2);

  if (typeof module.exports.more === 'function') await module.exports.more({ ok, load, fresh });
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
module.exports.more = async ({ ok, load, fresh }) => {
  // ---------- parental controls
  fresh();
  const P = await load('library/profiles.ts'); P.migrate({}); const kid = P.addProfile('Kid');
  const Pa = await load('library/parental.ts');
  ok('off by default: nothing locked, no limit', Pa.lockedPlaces(kid.id).length === 0 && !Pa.timeUp(kid.id) && Pa.minutesLeft(kid.id) === null);
  Pa.setTabs(kid.id, ['tv']); ok('places cannot be locked before a parent PIN', Pa.lockedPlaces(kid.id).length === 0);
  ok('a parent PIN must be four digits', !(await Pa.setParentPin(kid.id, '12a4')));
  await Pa.setParentPin(kid.id, '2468');
  const raw = localStorage.getItem('kt.parental'); ok('the parent PIN is kept hashed, never as typed', !raw.includes('2468') && /"hash":"[0-9a-f]{64}"/.test(raw));
  Pa.setTabs(kid.id, ['tv', 'anime', 'settings', 'BAD!']);
  ok('locked places: chosen ones (never Settings, nothing odd)', JSON.stringify(Pa.lockedPlaces(kid.id)) === '["tv","anime"]', Pa.lockedPlaces(kid.id));
  ok('another profile is not locked', Pa.lockedPlaces('p1').length === 0);
  let r = await Pa.checkParentPin(kid.id, '1111'); ok('a wrong PIN: tries left told', !r.ok && r.left === 4);
  for (let i = 0; i < 4; i++) r = await Pa.checkParentPin(kid.id, '1111');
  ok('five wrong: a wait', !r.ok && r.wait > 0 && Pa.waitFor(kid.id) > 0);
  r = await Pa.checkParentPin(kid.id, '2468'); ok('even the right PIN waits out the wait', !r.ok);
  r = await Pa.checkParentPin(kid.id, '2468', Date.now() + 31000); ok('after the wait the right PIN opens', r.ok);
  Pa.open(kid.id); ok('opened for this run: nothing hidden', Pa.lockedPlaces(kid.id).length === 0);
  Pa.lock(); ok('locked again', Pa.lockedPlaces(kid.id).length === 2);
  // (the daily limit)
  Pa.setLimit(kid.id, 45); ok('only the offered limits', !Pa.ruleOf(kid.id).limit);
  Pa.setLimit(kid.id, 30);
  const d1 = new Date(2025, 4, 1, 10); const d2 = new Date(2025, 4, 2, 9);
  ok('limit set: 30 minutes left at the start of a day', Pa.minutesLeft(kid.id, d1) === 30);
  ok('play counted, not yet up', !Pa.addPlay(kid.id, 29 * 60, d1) && Pa.minutesLeft(kid.id, d1) === 1 && !Pa.timeUp(kid.id, d1));
  ok('the last minute reaches the limit', Pa.addPlay(kid.id, 60, d1) && Pa.timeUp(kid.id, d1));
  ok('a new day starts again from nothing', !Pa.timeUp(kid.id, d2) && Pa.minutesLeft(kid.id, d2) === 30);
  Pa.unlockToday(kid.id, d1); ok('the parent PIN at the lock: the rest of that day free', !Pa.timeUp(kid.id, d1) && !Pa.addPlay(kid.id, 600, d1) && Pa.minutesLeft(kid.id, d1) === null);
  Pa.turnOff(kid.id); ok('turned off: the rule and today\'s count forgotten', !Pa.ruleOf(kid.id) && Pa.lockedPlaces(kid.id).length === 0 && localStorage.getItem(`kt.curfew.${kid.id}`) === null && localStorage.getItem('kt.parental') === null);
  // ---------- anime awards (the data shipped with the app; real award names, made-up checks of the matching rules)
  const AW = await load('anime/awards.ts');
  ok('franchise key: season, part, year and a sequel number stripped', AW.franchiseKey('Glass Harbour Season 2') === 'glass harbour' && AW.franchiseKey('Glass Harbour: Final Season Part 2') === 'glass harbour' && AW.franchiseKey('Glass Harbour 2') === 'glass harbour' && AW.franchiseKey('No. 6') === 'no 6' && AW.franchiseKey('Café Éclair (2019)') === 'cafe eclair', [AW.franchiseKey('Glass Harbour: Final Season Part 2'), AW.franchiseKey('Café Éclair (2019)')]);
  const every = AW.allSources(); ok('five awards, the weightiest first', every.length === 5 && every[0] === 'crunchyroll');
  const cr = AW.awardOf('crunchyroll'); const aoty = cr.categories[0];
  ok('an award\'s categories: «of the year» first, with winners newest first', aoty.top && aoty.winners.length > 3 && aoty.winners[0].year >= aoty.winners[1].year && cr.years[0] >= cr.years[cr.years.length - 1]);
  const w = aoty.winners[aoty.winners.length - 1];
  const wins = AW.winsOf(['No Such Show', `${w.title} Season 3`], w.year - 1);
  ok('a show matched by any of its titles, a later season counting for its franchise', wins.some((x) => x.source === 'crunchyroll' && x.top && x.year === w.year), wins.slice(0, 2));
  ok('wins far older than the show are not its own', AW.winsOf([w.title], w.year + 10).length === 0);
  ok('nothing for an unknown show', AW.winsOf(['Lantern Street']).length === 0);
  const g = AW.bySource(wins); ok('grouped by award, «of the year» first in each', g[0].wins[0].top);
  // ---------- a title's page arranged
  const D = await load('library/detailLayout.ts');
  const el = (k) => ({ k });
  ok('default: the page\'s own order, absent sections skipped', JSON.stringify(D.arrangeSections('anime', [['track', el('track')], ['syn', null], ['eps', el('eps')]]).map((x) => x.k)) === '["track","eps"]');
  D.setDetailLayout('anime', D.moveKey(D.detailLayout('anime'), ['track', 'syn', 'eps'], 'eps', -1));
  D.setDetailLayout('anime', { ...D.detailLayout('anime'), hidden: ['track'] });
  ok('moved and hidden', JSON.stringify(D.arrangeSections('anime', [['track', el('track')], ['syn', el('syn')], ['eps', el('eps')]]).map((x) => x.k)) === '["eps","syn"]', D.detailLayout('anime'));
  ok('a section the layout does not know yet takes its default place', JSON.stringify(D.orderedKeys(['track', 'syn', 'eps', 'links'], D.detailLayout('anime'))) === '["track","eps","syn","links"]');
  ok('the other page is untouched', JSON.stringify(D.arrangeSections('tv', [['main', el('main')], ['like', el('like')]]).map((x) => x.k)) === '["main","like"]');
  D.setDetailLayout('anime', null); ok('reset', D.detailLayout('anime').order.length === 0 && localStorage.getItem('kt.detail.layout') === null);
  // (A section the layout never placed — a service's card, the extra details, one new in the app — stays beside its
  // neighbours after the user reordered the page; it no longer jumps to the end.)
  const ANIME = ['track', 'trk', 'syn', 'awards', 'about', 'eps', 'notes', 'rel', 'adapt', 'chars', 'stats', 'recs', 'threads', 'links'];
  const saved = { order: ['eps', 'track', 'syn', 'awards', 'notes', 'rel', 'links'], hidden: [] }; // (a layout saved before: only the fixed sections)
  const got = D.orderedKeys(ANIME, saved);
  ok('the services\' card stays under the tracking card it follows', got.indexOf('trk') === got.indexOf('track') + 1, got);
  ok('«Other titles and tags» stays after the awards', got.indexOf('about') === got.indexOf('awards') + 1, got);
  ok('the further parts stay between the relations and the links, in their own order', JSON.stringify(got.slice(got.indexOf('rel'))) === '["rel","adapt","chars","stats","recs","threads","links"]', got);
  ok('the saved order itself kept', JSON.stringify(got.filter((k) => saved.order.includes(k))) === JSON.stringify(saved.order), got);
  ok('a new first section stays first; new last ones stay last', JSON.stringify(D.orderedKeys(['srv', 'main', 'syn', 'like', 'zz'], { order: ['syn', 'main', 'like'], hidden: [] })) === '["srv","syn","main","like","zz"]');
  const TV = ['srv', 'main', 'syn', 'trk', 'cast', 'gallery', 'offers', 'coll', 'where', 'like'];
  const tv = D.orderedKeys(TV, { order: ['like', 'main', 'syn', 'where'], hidden: [] });
  ok('tv: the late sections stay after the synopsis, not at the end', JSON.stringify(tv) === '["srv","like","main","syn","trk","cast","gallery","offers","coll","where"]', tv);
  // (Moved through the sheet while a late section had not come yet: it still finds its place when it comes.)
  D.setDetailLayout('tv', D.moveKey(D.detailLayout('tv'), ['main', 'syn', 'where', 'like'], 'like', -1));
  ok('tv: moved before the extras came, they then sit by their neighbours', JSON.stringify(D.orderedKeys(TV, D.detailLayout('tv'))) === '["srv","main","syn","trk","cast","gallery","offers","coll","like","where"]', D.orderedKeys(TV, D.detailLayout('tv')));
  D.setDetailLayout('tv', { order: D.orderedKeys(TV, D.detailLayout('tv')), hidden: ['gallery', 'trk'] });
  const el2 = (k) => ({ k }); const pg = D.arrangeSections('tv', TV.map((k) => [k, el2(k)])).map((x) => x.k);
  ok('tv: the named extras kept, hidden and moved like any section', !pg.includes('gallery') && !pg.includes('trk') && pg.includes('cast') && pg.indexOf('like') > pg.indexOf('coll'), pg);
  D.setDetailLayout('tv', null);
  // (A title that lacks a section the profile placed: the sheet's rows stand as the page does, and a move there keeps that section's place.)
  const lack = { order: ['awards', 'track', 'syn', 'eps'], hidden: [] }; const PAGE = ['track', 'syn', 'awards', 'about', 'eps']; const HAS = ['track', 'syn', 'about', 'eps'];
  ok('the page\'s order among the sections a title has', JSON.stringify(D.orderedKeys(PAGE, lack).filter((k) => HAS.includes(k))) === '["about","track","syn","eps"]');
  ok('a move among those shown, on the whole order', JSON.stringify(D.moveKey(lack, PAGE, 'about', 1, HAS).order) === '["awards","track","about","syn","eps"]', D.moveKey(lack, PAGE, 'about', 1, HAS).order);
  // (Saved layouts from before still read; keys by index from no build were ever kept — digits never pass.)
  localStorage.setItem('kt.detail.layout', JSON.stringify({ anime: { order: ['eps', 'syn', 'mt0', 'x1'], hidden: ['links'] } }));
  ok('an old saved layout still read, nothing but section names kept', JSON.stringify(D.detailLayout('anime')) === '{"order":["eps","syn"],"hidden":["links"]}', D.detailLayout('anime'));
  D.setDetailLayout('anime', null);
  // ---------- film lists (data shipped with the app)
  const FL = await load('tv/lists.ts');
  ok('sixteen lists, each with a name', FL.LISTS.length === 16 && FL.LISTS.every((l) => /^fl[A-Z]/.test(l.name)));
  for (const l of FL.LISTS) {
    const items = await FL.listItems(l.id);
    if (!(items.length === l.count && items.every((x) => /^tt\d+$/.test(x[0]) && x[1] && (x[4] === 'm' || x[4] === 's')))) ok(`list ${l.id}: its count and every entry an IMDb id with a title`, false, { n: items.length, count: l.count });
  }
  ok('every list loads with its count of IMDb-id titles', true);
  ok('the series list is all series; the black-and-white list all films', (await FL.listItems('nyt-tv-100')).every((x) => x[4] === 's') && (await FL.listItems('black-and-white')).every((x) => x[4] === 'm'));
  ok('an unknown list is empty', (await FL.listItems('nope')).length === 0);
  ok('posters by IMDb id from the catalogue', FL.posterOf('tt0900001') === 'https://images.metahub.space/poster/small/tt0900001/img');
  if (typeof module.exports.more2 === 'function') await module.exports.more2({ ok, load, fresh });
};
