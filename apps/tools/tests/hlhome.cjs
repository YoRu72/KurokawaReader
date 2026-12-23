// node tests/hlhome.cjs : the home rows' logic in node, made-up titles only:
//   · rows without repeats (ui/rowDedupe.ts): page order claims, the hero kept out, a short row filled back to 16, a
//     ranked row kept whole, the catalogue's order kept;
//   · one show a franchise (anime/franchise.ts): seasons, parts, «The Movie», subtitles and roman numerals folded; the
//     first TV series kept (or the first met for a ranked row); music videos and specials left out;
//   · sequels and prequels walked (films left out, direction kept, nearest first, capped, asks capped);
//   · «Surprise me» (tv/surprise.ts): never what the profile has, not what was picked lately (14 days, 80 kept), the
//     memory set aside when nothing else is left;
//   · anime kept out (tv/animeHide.ts): the genre, animation from Japan, an anime catalogue's id; an animated title
//     without a country asked once and the answer kept (and not asked again), off by default;
//   · the layout's row names (cleaned, reset by the own name), numerals, hero rows (four at most), «Reset» keeping the
//     anime switch;
//   · «Hide what I have watched» (library/hideSeen.ts, anime/homeMore.ts, tv/tmdbSeen.ts): what counts as finished, the
//     hero, a title marked from its card kept in place until the next drawing, a home come back to filled again
//     when one of its titles was finished meanwhile, a short row's next pages (two at most), an empty row, places kept.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 500)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', define: { 'import.meta.env': '{}' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const ids = (xs) => xs.map((x) => x.id).join(',');

(async () => {
  // ---------- rows without repeats
  const D = await load('ui/rowDedupe.ts');
  const T = (n) => ({ id: `t${n}` });
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => T(a + i));
  {
    const r = D.dedupeRows([{ key: 'a', items: range(0, 20) }, { key: 'b', items: range(10, 40) }], (x) => x.id, [], { min: 16 });
    ok('the first row keeps all; the second leaves out what the first holds', r.get('a').length === 20 && ids(r.get('b')) === ids(range(20, 40)), ids(r.get('b')));
    const s = D.dedupeRows([{ key: 'a', items: range(0, 20) }, { key: 'b', items: range(5, 25) }], (x) => x.id, [], { min: 16 });
    ok('a row left short takes titles back up to 16, all in the catalogue\'s order', s.get('b').length === 16 && ids(s.get('b')) === ids([...range(5, 16), ...range(20, 25)]), ids(s.get('b')));
    const hr = D.dedupeRows([{ key: 'a', items: range(0, 30) }], (x) => x.id, ['t0', 't1', 't2']);
    ok('the hero\'s titles stay out of the rows', !hr.get('a').some((x) => ['t0', 't1', 't2'].includes(x.id)) && hr.get('a').length === 27);
    const hs = D.dedupeRows([{ key: 'a', items: range(0, 17) }], (x) => x.id, ['t0', 't1', 't2']);
    ok('…unless the row would be too short: then the hero\'s come back last', hs.get('a').length === 16 && hs.get('a')[0].id === 't0' && hs.get('a')[1].id === 't1' && !hs.get('a').some((x) => x.id === 't2'), ids(hs.get('a')));
    const rk = D.dedupeRows([{ key: 'a', items: range(0, 20) }, { key: 'top', items: range(0, 10), keep: true }, { key: 'c', items: range(0, 40) }], (x) => x.id, ['t0']);
    ok('a ranked row keeps its whole list (its numbers are its order) and still claims it', rk.get('top').length === 10 && rk.get('top')[0].id === 't0' && rk.get('c')[0].id === 't20', [ids(rk.get('top')), rk.get('c')[0]]);
  }

  // ---------- franchises
  const F = await load('anime/franchise.ts');
  {
    const A = (id, romaji, format = 'TV', year = 2020, extra = {}) => ({ id, title: romaji, titleRomaji: romaji, synonyms: [], genres: [], isAdult: false, url: '', format, seasonYear: year, ...extra });
    ok('base titles: seasons, parts, ordinals, final season, «The Movie», subtitles and numerals folded', ['Glass Harbour Season 2', 'Glass Harbour: The Lighthouse Arc', 'Glass Harbour 2nd Season', 'Glass Harbour Part 2', 'Glass Harbour The Final Season', 'Glass Harbour the Movie', 'Glass Harbour II'].every((x) => F.baseTitle(x) === 'glass harbour'), ['Glass Harbour Season 2', 'Glass Harbour II'].map(F.baseTitle));
    const list = [A(5, 'Paper Comets Season 3', 'TV', 2024), A(6, 'Echo Valley', 'TV', 2021), A(7, 'Paper Comets the Movie', 'MOVIE', 2022), A(8, 'Paper Comets', 'TV', 2019), A(9, 'Echo Valley Season 2', 'OVA', 2023), A(10, 'Cinder Atlas Song', 'MUSIC', 2020)];
    const one = F.dedupeFranchises(list);
    ok('one show a franchise, in the order first met; its first TV series kept; music left out', ids(one) === '8,6', ids(one));
    ok('a ranked row keeps the entry it met first', ids(F.dedupeFranchises(list, true)) === '5,6', ids(F.dedupeFranchises(list, true)));
    // the walk
    const N = (id, format = 'TV', year = 2020, status = 'FINISHED') => ({ id, format, seasonYear: year, status, title: { english: `Show ${id}` }, coverImage: { large: `https://img.example/poster/${id}.png` } });
    const graph = { 1: [{ relationType: 'SEQUEL', node: N(2, 'TV', 2021) }, { relationType: 'PREQUEL', node: N(0, 'TV', 2019) }, { relationType: 'SEQUEL', node: N(90, 'MOVIE', 2022) }, { relationType: 'ADAPTATION', node: N(70) }],
      2: [{ relationType: 'SEQUEL', node: N(3, 'TV', 2023, 'NOT_YET_RELEASED') }, { relationType: 'PREQUEL', node: N(1) }], 0: [{ relationType: 'PREQUEL', node: N(-1, 'ONA', 2017) }], 3: [], [-1]: [] };
    let asks = 0; const rel = await F.walkRelations(1, async (id) => { asks++; return graph[id] ?? []; });
    ok('relations: prequels newest first, then sequels oldest first; films and other relations left out', rel.map((r) => `${r.kind}:${r.id}`).join(',') === 'prequel:0,prequel:-1,sequel:2,sequel:3', rel.map((r) => `${r.kind}:${r.id}`));
    ok('…an unreleased sequel marked, covers and years kept', rel.find((r) => r.id === 3).upcoming && rel[0].cover && rel[0].year === 2019);
    const chain = (id) => [{ relationType: 'SEQUEL', node: N(id + 1, 'TV', 2000 + id) }];
    let n2 = 0; const long = await F.walkRelations(1, async (id) => { n2++; return chain(id); }, 5);
    ok('a long chain: at most the asks allowed', n2 === 5 && long.length === 5, [n2, long.length]);
  }

  // ---------- surprise
  const P = await load('library/profiles.ts'); P.migrate({});
  const S = await load('tv/surprise.ts');
  {
    const pool = Array.from({ length: 6 }, (_, i) => ({ id: `tt${i}` }));
    const owned = new Set(['tt0', 'tt1']); const got = [];
    for (let i = 0; i < 4; i++) got.push(S.pick(pool, (x) => x.id, owned).id);
    ok('four picks: never what the profile has, never the same twice', new Set(got).size === 4 && !got.some((x) => owned.has(x)), got);
    const fifth = S.pick(pool, (x) => x.id, owned).id;
    ok('everything picked lately: the memory is set aside rather than giving nothing', !owned.has(fifth), fifth);
    ok('nothing left at all: null', S.pick(pool, (x) => x.id, new Set(pool.map((x) => x.id))) === null);
    ok('the picks remembered for 14 days, 80 at most', S.RECENT_DAYS === 14 && S.RECENT_CAP === 80 && S.recentIds().size === 4);
    for (let i = 0; i < 100; i++) S.remember(`x${i}`); ok('…80 kept', S.recentIds().size === 80);
  }

  // ---------- anime kept out
  const L = await load('library/homeLayout.ts');
  const H = await load('tv/animeHide.ts');
  {
    const metas = [{ id: 'tt1', genres: ['Animation', 'Action'], country: 'Japan' }, { id: 'tt2', genres: ['Anime'] }, { id: 'kitsu:9', genres: [] }, { id: 'tt3', genres: ['Animation'], country: 'USA' }, { id: 'tt4', genres: ['Drama'] }, { id: 'tt5', type: 'series', genres: ['Animation'] }, { id: 'tt6', type: 'movie', genres: ['Animation'] }];
    ok('off by default: the rows as they are', H.withoutAnime(metas).length === metas.length);
    L.setLayout({ hideAnime: true });
    ok('on: the anime genre, animation from Japan, an anime id out; Western animation and drama stay', ids(H.withoutAnime(metas)) === 'tt3,tt4,tt5,tt6', ids(H.withoutAnime(metas)));
    const asked = []; let found = 0;
    await H.detect(metas, async (type, id) => { asked.push(`${type}:${id}`); return id === 'tt5' ? { genres: ['Animation'], country: 'Japan' } : { genres: ['Animation'], country: 'France' }; }, () => { found++; });
    ok('animated titles without a country: their page asked (by type), anime found told once', asked.sort().join() === 'movie:tt6,series:tt5' && found === 1, [asked, found]);
    ok('…and taken out of the rows from then on', ids(H.withoutAnime(metas)) === 'tt3,tt4,tt6');
    asked.length = 0; H.forgetDetected(); await H.detect(metas, async (type, id) => { asked.push(id); return {}; }, () => undefined);
    ok('the answers kept (read back from storage): nothing asked again', asked.length === 0 && ids(H.withoutAnime(metas)) === 'tt3,tt4,tt6', asked);
    L.setLayout({ hideAnime: false });
  }

  // ---------- layout: names, numerals, hero rows
  {
    L.setRowName('tv', 'series:top', '  My‮   picks\u0007 ', 'Popular series');
    ok('a row renamed: one line, no control or direction characters', L.rowName('tv', 'series:top', 'Popular series') === 'My picks', L.rowName('tv', 'series:top', 'x'));
    L.setRowName('tv', 'series:top', 'Popular series', 'Popular series'); ok('given its own name back: the rename is gone', !('series:top' in (L.layout().names.tv ?? {})));
    L.setRowName('tv', 'series:top', 'Mine', 'Popular series'); L.setRowName('tv', 'series:top', '', 'Popular series'); ok('an empty name puts its own back', L.rowName('tv', 'series:top', 'Popular series') === 'Popular series');
    ok('numerals: the row\'s default until chosen', L.isRanked('tv', 'series:top', true) && !L.isRanked('tv', 'movie:rated', false));
    L.setRanked('tv', 'movie:rated', true, false); L.setRanked('tv', 'series:top', false, true);
    ok('numerals turned on for a row, off for another', L.isRanked('tv', 'movie:rated', false) && !L.isRanked('tv', 'series:top', true));
    L.setRanked('tv', 'movie:rated', false, false); ok('…back to its default: nothing kept for it', !('movie:rated' in L.layout().ranked.tv));
    for (const k of ['a', 'b', 'c', 'd', 'e']) L.setHeroRow('anime', k, true);
    ok('hero rows: four at most, the oldest choice goes', L.heroRowsOf('anime', ['a', 'b', 'c', 'd', 'e']).join() === 'b,c,d,e', L.layout().heroRows);
    L.setHeroRow('anime', 'c', false); ok('a row taken out of the hero', L.heroRowsOf('anime', ['a', 'b', 'c', 'd', 'e']).join() === 'b,d,e');
    ok('rows the page no longer has are not used', L.heroRowsOf('anime', ['b']).join() === 'b');
    L.setLayout({ hideAnime: true }); localStorage.setItem('kt.home.layout', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.home.layout')), names: { tv: { x: 5, y: 'ok' } }, ranked: { tv: { z: 'yes', w: true } } }));
    ok('a stored layout read safely (a name not text dropped, a numeral not a switch dropped)', JSON.stringify(L.layout().names.tv) === '{"y":"ok"}' && JSON.stringify(L.layout().ranked.tv) === '{"w":true}', L.layout());
    const was = L.resetLayout();
    ok('«Reset layout»: names, numerals and hero rows gone; the anime switch kept', !Object.keys(L.layout().names).length && !Object.keys(L.layout().heroRows).length && L.layout().hideAnime === true);
    L.putLayout(was); ok('…and its Undo brings them back', L.heroRowsOf('anime', ['b', 'd', 'e']).length === 3);
  }

  // ---------- «Hide what I have watched»
  {
    globalThis.localStorage = new Mem(); globalThis.window ??= globalThis; globalThis.addEventListener ??= () => undefined; const sent = []; const wasSend = globalThis.dispatchEvent; globalThis.dispatchEvent = (e) => { sent.push(e.type); return true; };
    const H = await load('library/hideSeen.ts'); const put = (k, v) => localStorage.setItem(k, JSON.stringify(v)); const DAY = 864e5; const now = Date.now();
    ok('off by default: nothing is left out', !H.hideSeenOn() && !H.leftOut('tv')({ id: 'tt1' }));
    put('kt.tv.seen', { tt1: now, tt2: now, 'tt3:1:1': now, 'tt3:1:2': now, 'tt4:1:1': now });
    ok('…also of what is marked seen', !H.leftOut('tv')({ id: 'tt1' }) && !H.leftOut('anime')({ id: 1, entry: { status: 'COMPLETED' } }));
    H.setHideSeen(true); ok('switched on: kept in the profile\'s layout, the homes kept behind drawn anew', H.hideSeenOn() && JSON.parse(localStorage.getItem('kt.home.layout')).hideSeen === true && sent.includes('kt:forget'), sent);
    const page = (id, status, eps) => ({ id, status, videos: eps.map(([season, episode, days]) => ({ season, episode, released: new Date(now + days * DAY).toISOString() })) });
    const tv = (id, at) => H.tvDone(at)({ id });
    ok('a film and a series marked seen are finished; a series begun is not', tv('tt1') && tv('tt2') && !tv('tt3') && !tv('tt4') && !tv('tt9'));
    const p3 = page('tt3', 'Continuing', [[0, 1, -900], [1, 1, -40], [1, 2, -20], [2, 1, 5]]);
    ok('every episode out seen (specials aside): finished once its page was read, which is handed on', H.noteSeries(p3) === p3 && tv('tt3'));
    ok('…until the next one airs', !tv('tt3', now + 6 * DAY));
    H.noteSeries(page('tt4', 'Continuing', [[1, 1, -40], [1, 2, -20]])); ok('an episode out not seen: not finished', !tv('tt4'));
    put('kt.tv.seen', { 'tt3:1:1': now, 'tt5:1:1': now }); ok('an episode\'s mark taken off: not finished any more', !tv('tt3'));
    H.noteSeries(page('tt5', 'Ended', [[1, 1, -400]])); ok('an ended series: for good', tv('tt5', now + 900 * DAY));
    H.noteSeries(page('tt5', 'Continuing', [[1, 1, -400]])); ok('no day known for the next: two weeks', tv('tt5', now + 13 * DAY) && !tv('tt5', now + 15 * DAY));
    H.noteSeries(page('tt5', 'Continuing', [[1, 1, -400], [1, 2, -1]])); ok('a new episode out: its note goes', !tv('tt5'));
    H.noteSeries(page('tt6', 'Ended', [])); ok('a page with no episodes says nothing', !tv('tt6'));
    // anime
    const an = (status, id = 1) => H.animeDone()({ id, ...(status ? { entry: { status } } : {}) });
    ok('anime: Completed only — watching, again, paused, dropped, planned and unlisted stay', an('COMPLETED') && !['CURRENT', 'REPEATING', 'PAUSED', 'DROPPED', 'PLANNING', ''].some((s) => an(s)));
    put('kt.anime.library', { items: { 7: { status: 'COMPLETED', src: 'app' }, 8: { status: 'CURRENT', src: 'al' }, 9: { status: 'PLANNING', src: 'files' } } });
    ok('…the app\'s own list counts with no account, is the newest word with one, and says nothing of a title there for its files', an('', 7) && !an('COMPLETED', 8) && an('COMPLETED', 9) && !an('', 9));
    { const d = H.animeDone(); const was = d({ id: 8 }); put('kt.anime.library', { items: { 7: { status: 'COMPLETED', src: 'app' }, 8: { status: 'COMPLETED', src: 'al' }, 9: { status: 'PLANNING', src: 'files' } } });
      ok('…as the list stood when asked: a show finished after it is the next drawing\'s', !was && !d({ id: 8 }) && H.animeDone()({ id: 8 })); put('kt.anime.library', { items: { 7: { status: 'COMPLETED', src: 'app' }, 8: { status: 'CURRENT', src: 'al' }, 9: { status: 'PLANNING', src: 'files' } } }); }
    // a tracking service's own suggestions (views/trackRails.ts)
    put('kt.tv.seen', { tt1: now, 'tt4:1:1': now }); const sg = [{ imdb: 'tt1', name: 'a' }, { imdb: 'tt4', name: 'b' }, { anilist: 7, name: 'c' }];
    ok('a service\'s suggestions without what was finished; one begun, and one with no IMDb id, stay', H.suggested(sg, H.leftOut('tv')).map((x) => x.name).join() === 'b,c');
    // the hero: what is left out never reaches it
    const U = await load('ui/homeHero.ts'); const done = H.animeDone(); const hs = [{ id: 7 }, { id: 11 }, { id: 8 }].filter((a) => !done(a));
    ok('the hero is picked from what is left', U.pickHeroItems([{ key: 'trending', items: hs }], { id: (a) => String(a.id), art: () => true, source: ['trending'] }).map((a) => a.id).join() === '11,8');
    // marked from a card
    put('kt.tv.seen', { tt1: now }); const d1 = H.leftOut('tv'); const first = [d1({ id: 'tt1' }), d1({ id: 'tt2' })]; put('kt.tv.seen', { tt1: now, tt2: now }); H.sameDrawing(); const d2 = H.leftOut('tv');
    ok('marked from its card: the title keeps its place in the page drawn for the mark, what was out stays out', !first[1] && first[0] && !d2({ id: 'tt2' }) && d2({ id: 'tt1' }));
    ok('…and leaves with the next drawing', H.leftOut('tv')({ id: 'tt2' }));
    const e = { id: 21, entry: { status: 'CURRENT' } }; const a1 = H.leftOut('anime'); a1(e); e.entry = { status: 'COMPLETED' }; H.sameDrawing(); const a2 = H.leftOut('anime');
    ok('…an anime the same', !a2(e) && H.leftOut('anime')(e));
    // (A page put back on the screen is told by one name, main.ts's; a page listening for another never hears it.)
    {
      const fs = require('node:fs'); const files = fs.readdirSync(SRC, { recursive: true }).filter((f) => /\.ts$/.test(f)); const sent = /app\.appendChild\(current\); window\.dispatchEvent\(new Event\('([^']+)'\)\)/.exec(fs.readFileSync(path.join(SRC, 'main.ts'), 'utf8'))?.[1];
      const deaf = files.filter((f) => /addEventListener\('kt:(kept|shown|return|come)[^']*'/.test(fs.readFileSync(path.join(SRC, f), 'utf8').replaceAll(`'${sent}'`, "''")));
      ok('a page come back to: one name, never Back\'s own, and heard by all who wait for it', !!sent && sent !== 'kt:back' && !deaf.length, [sent, deaf]);
    }
    // a home put away under a page opened from it, and come back to
    {
      const was = globalThis.window; const bus = new EventTarget(); globalThis.window = bus; const body = { isConnected: true }; const back = () => bus.dispatchEvent(new Event('kt:returned')); let again = 0;
      put('kt.tv.seen', { tt1: now }); let d = H.leftOut('tv'); d({ id: 'tt1' }); d({ id: 'tt2' }); const stop = H.whenBack('tv', body, () => { again++; d = H.leftOut('tv'); d({ id: 'tt1' }); d({ id: 'tt2' }); });
      back(); ok('come back to with nothing finished meanwhile: the home stays as it was', again === 0, again);
      put('kt.tv.seen', { tt1: now, tt2: now }); body.isConnected = false; back(); ok('…another place come back to: nothing done', again === 0, again);
      body.isConnected = true; back(); ok('a title finished on its own page: gone from the home come back to', again === 1 && d({ id: 'tt2' }), again);
      back(); ok('…once', again === 1, again); put('kt.tv.seen', { tt2: now }); back(); ok('a mark taken off: the title back', again === 2 && !d({ id: 'tt1' }) && d({ id: 'tt2' }), again);
      H.sameDrawing(); const held = H.leftOut('tv'); held({ id: 'tt1' }); put('kt.tv.seen', { tt1: now, tt2: now }); H.sameDrawing(); H.leftOut('tv')({ id: 'tt1' }); let left = 0; const stop2 = H.whenBack('tv', body, () => { left++; H.leftOut('tv')({ id: 'tt1' }); }); stop(); back();
      ok('…one kept in place for its mark leaves when the home is come back to', left === 1 && H.leftOut('tv')({ id: 'tt1' }), left);
      stop2(); put('kt.tv.seen', {}); back(); ok('the home closed: nothing more', left === 1 && again === 2, [left, again]);
      const show = { id: 31, entry: { status: 'CURRENT' } }; H.leftOut('anime')(show); let seen = 0; const stop3 = H.whenBack('anime', body, () => { seen++; }); put('kt.anime.library', { items: { 31: { status: 'COMPLETED', src: 'app' } } }); back(); stop3(); ok('an anime the same', seen === 1, seen);
      globalThis.window = was;
    }
    // short and empty rows
    const N = (a, b) => Array.from({ length: b - a }, (_, i) => ({ id: a + i })); const pager = (pages) => { const asked = []; return { asked, next: async (n) => { asked.push(n); const x = pages[n - 1]; if (x instanceof Error) throw x; return x ?? []; } }; };
    const run = async (gone, pages) => { const pg = pager(pages); const all = await H.enough(N(0, 20), (xs) => xs.filter((x) => !gone(x.id)), pg.next); return { all, left: all.filter((x) => !gone(x.id)).length, asked: pg.asked.join() }; };
    let r = await run((i) => i < 12, [N(20, 40)]); ok('eight left: nothing more asked', r.asked === '' && r.left === 8, r);
    r = await run((i) => i < 13, [N(15, 35), N(35, 55)]); ok('seven left: the next page, no title twice', r.asked === '1' && r.all.length === 35 && r.left === 22, [r.asked, r.all.length]);
    r = await run((i) => i < 500, [N(20, 40), N(40, 60), N(60, 80)]); ok('all seen: two more pages at most, the row then empty', r.asked === '1,2' && r.left === 0, r.asked);
    r = await run((i) => i < 19, [new Error('no')]); ok('a page that fails: the row shows what it has', r.asked === '1' && r.left === 1);
    r = await run((i) => i < 19, []); ok('the end of the catalogue: asked no further', r.asked === '1' && r.left === 1);
    ok('a title\'s place is its own in the whole list', H.placesOf(N(5, 9)).get(7) === 2);
    H.setHideSeen(false); r = await run((i) => i < 500, [N(20, 40)]); ok('switched off: no page asked besides', r.asked === ''); H.setHideSeen(true);
    // the Anime home's rows, asked for one at a time
    const M = await load('anime/homeMore.ts'); const S = (a, b, status) => N(a, b).map((x) => ({ ...x, title: `Show ${x.id}`, popularity: x.id % 2 ? 50000 : 100, ...(status ? { entry: { status } } : {}) }));
    const data = { trending: S(1, 21, 'COMPLETED'), airing: S(30, 50), season: S(60, 80), top: S(100, 120, 'COMPLETED'), movies: [] }; const asks = []; let drawn = 0; const ctl = new AbortController();
    const left = (k, xs) => xs.filter((a) => a.entry?.status !== 'COMPLETED'); const mk = (ask) => M.homeMore({ adult: false, signal: ctl.signal, left, drawn: () => { drawn++; }, ask });
    const m = mk(async (f, pg) => { asks.push(`${f.sort}:${pg}`); return f.sort === 'TRENDING_DESC' ? S(pg * 30 - 25, pg * 30 + 5) : S(200 + pg * 10, 210 + pg * 10); });
    m.check(data); m.check(data); ok('anime: the rows left short wait for more, the others and one with no list do not', m.waits('trending') && m.waits('top') && !m.waits('airing') && !m.waits('movies'));
    await new Promise((f) => setTimeout(f, 60)); const w = m.with(data);
    ok('…each asked once, in turn; a page after the first only when still short; only well-known shows among the best rated', asks.join() === 'TRENDING_DESC:1,SCORE_DESC:1,SCORE_DESC:2' && drawn === 2 && !m.waits('trending') && !m.waits('top'), [asks, drawn]);
    ok('…added after the page\'s own, none twice, the other rows as they were', left('', w.trending).length === 14 && new Set(w.trending.map((a) => a.id)).size === w.trending.length && left('', w.top).length === 10 && left('', w.top).every((a) => a.id % 2) && w.airing === data.airing, [w.trending.length, w.top.length]);
    const again = mk(async () => { asks.push('again'); return []; }); ok('…kept: the page opened again has them at once', left('', again.with(data).trending).length === 14); again.check(data); ok('…and nothing is asked', !again.waits('trending') && !asks.includes('again'));
    const mirrored = mk(async () => []); localStorage.setItem('kt.cache.animeIdx', '{}'); const mm = { ...data, season: S(60, 80, 'COMPLETED').map((a) => ({ ...a, mirror: true })) }; mirrored.check(mm); ok('…the stand-in catalogue\'s shows: waits for AniList\'s own answer', !mirrored.waits('season'));
    // the database's rows (its own numbers)
    const X = await load('tv/tmdbSeen.ts'); put('kt.tmdb.numbers', { tt1: 'movie:12', tt2: 'tv:12', tt3: '' }); const gone = X.goneOf((x) => x.id === 'tt1');
    ok('the database\'s titles are known by the number learned for them', gone({ kind: 'movie', id: 12 }) && !gone({ kind: 'tv', id: 12 }) && !gone({ kind: 'movie', id: 13 }));
    const cs = (a, b) => N(a, b).flatMap((x) => [{ kind: 'movie', id: x.id }, { kind: 'tv', id: x.id }]); const pagesAsked = [];
    const wr = await X.wholeRow(async (p) => { pagesAsked.push(p); return cs(p * 10, p * 10 + 10); }, (c) => c.id >= 18); ok('…a row of them left short takes the next page; a film and a series of one number are two titles', pagesAsked.join() === '1,2' && wr.length === 40, [pagesAsked, wr.length]);
    // the layout
    const L = await load('library/homeLayout.ts'); L.resetLayout(); ok('«Reset layout» keeps the switch', L.layout().hideSeen === true);
    globalThis.dispatchEvent = wasSend;
  }

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
