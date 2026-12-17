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
//     anime switch.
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

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
