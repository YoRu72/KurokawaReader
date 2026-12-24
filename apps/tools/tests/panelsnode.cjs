// node tests/panelsnode.cjs : what the panels of Anime and TV & Movies rest on, in plain node — no browser, no network.
//   · a search by words costs one or two of AniList's thirty requests a minute, and shows the first thing it has
//   · TV's catalogues: one request an address, kept over a restart, the kept copy given when the network fails
//   · the schedule's days: the ones that did not come named, a service that is away not asked for a whole month
//   · the diary's days are the user's own, not the world clock's
//   · the seasons of a series read in few requests, whole or not kept (anime/seasonWalk.ts, views/animeFranchise.ts' chain)
process.env.TZ = 'Asia/Riyadh';
const path = require('node:path'); const url = require('node:url'); const { world, show } = require('./helpers/alnode.cjs');
let fails = 0; const ok = (name, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const load = (f) => import(url.pathToFileURL(path.join(__dirname, '..', 'src', f)).href);

(async () => {
  // ---------------------------------------------- the seasons of a series
  {
    const W = await load('anime/seasonWalk.ts');
    // (A made-up series of eight seasons, a film beside the third, a special between two that is not a season, a manga it was made from.)
    const node = (id, format = 'TV', type = 'ANIME') => ({ id, type, format, title: { userPreferred: `Season ${id}` }, seasonYear: 2010 + id });
    const own = (id) => (id >= 1 && id <= 8 ? [...(id > 1 ? [{ relationType: 'PREQUEL', node: node(id - 1) }] : []), ...(id < 8 ? [{ relationType: 'SEQUEL', node: node(id + 1) }] : []), ...(id === 3 ? [{ relationType: 'SEQUEL', node: node(30, 'MOVIE') }, { relationType: 'SEQUEL', node: node(31, 'SPECIAL') }] : []), { relationType: 'ADAPTATION', node: node(900, 'MANGA', 'MANGA') }] : []);
    const two = (id) => own(id).map((e) => ({ ...e, node: { ...e.node, relations: { edges: own(e.node.id) } } }));
    const asker = (failAt = 0) => { const a = { n: 0, ids: [], ask: async (ids) => { a.n++; a.ids.push(ids); if (a.n === failAt) throw new Error('refused'); return ids.map((id) => ({ id, edges: two(id) })); } }; return a; };
    const ids = (c, root) => [...c.before.map((n) => n.id), root, ...c.after.map((n) => n.id)].join(' ');
    for (const root of [1, 4, 8]) {
      const known = new Map(); W.learn(known, root, two(root)); const a = asker();   // (the page's own request brought the first two steps)
      const whole = await W.readOn(known, (k) => W.chainOf(k, root).open, a.ask, 6);
      ok(`seasons: eight of them, opened on season ${root}: whole after ${1 + a.n} requests, the film and the special left out`, whole && ids(W.chainOf(known, root), root) === '1 2 3 4 5 6 7 8' && a.n + 1 <= 4, [whole, a.ids, ids(W.chainOf(known, root), root)]);
    }
    { const known = new Map(); W.learn(known, 1, two(1)); const a = asker(2); const whole = await W.readOn(known, (k) => W.chainOf(k, 1).open, a.ask, 6);
      ok('seasons: a request that fails: said to be cut, what was read is there', !whole && ids(W.chainOf(known, 1), 1).startsWith('1 2 3 4'), ids(W.chainOf(known, 1), 1));
      const b = asker(); const again = await W.readOn(known, (k) => W.chainOf(k, 1).open, b.ask, 6); ok('seasons: … and the next visit reads on from there', again && b.n === 2 && ids(W.chainOf(known, 1), 1) === '1 2 3 4 5 6 7 8', b.ids); }
    { const known = new Map(); const extra = (episodes) => [{ relationType: 'PREQUEL', node: { ...node(40, 'ONA'), episodes } }, { relationType: 'SEQUEL', node: node(2) }]; W.learn(known, 1, extra(1)); known.set(2, []); known.set(40, []);
      ok('seasons: a web extra of one episode is none of them, a web series is', ids(W.chainOf(known, 1), 1) === '1 2' && (W.learn(known, 1, extra(12)), ids(W.chainOf(known, 1), 1)) === '40 1 2', ids(W.chainOf(known, 1), 1)); }
    { const known = new Map(); W.learn(known, 4, two(4)); const a = asker(); await W.readOn(known, (k) => W.openEnds(k, 4), a.ask, 9); ok('relations of the best match: both ends in one request each step, no show asked for twice', a.n <= 3 && new Set(a.ids.flat()).size === a.ids.flat().length && !a.ids.flat().includes(30), a.ids); }
    { const known = new Map(); const loop = (id) => [{ relationType: 'SEQUEL', node: node(id === 1 ? 2 : 1) }]; W.learn(known, 1, loop(1)); W.learn(known, 2, loop(2)); const c = W.chainOf(known, 1); ok('seasons: two that name each other do not go round', ids(c, 1) === '1 2' && !c.open.length, c); }
  }
  // ---------------------------------------------- the same with the app's own queue: its page, then the rest
  {
    const own = (id) => (id >= 1 && id <= 8 ? [[id - 1, 'PREQUEL'], [id + 1, 'SEQUEL']].filter(([i]) => i >= 1 && i <= 8).map(([i, relationType]) => ({ relationType, node: { id: i, type: 'ANIME', format: 'TV', status: 'FINISHED', seasonYear: 2010 + i, title: { userPreferred: `Season ${i}`, romaji: `Season ${i}`, english: null, native: null }, coverImage: { large: 'x' } } })) : []);
    const two = (id) => ({ edges: own(id).map((e) => ({ ...e, node: { ...e.node, relations: { edges: own(e.node.id) } } })) });
    const w = await world({ entry: `export * as al from './anilist'; export * as fr from './anime/franchise';`, answer: (q, v) => (/id_in: \$ids, type: ANIME\) \{ id relations/.test(q) ? { Page: { media: v.ids.map((id) => ({ id, relations: two(id) })) } } : null) });
    let got; void w.fr.animeRelations(3).then((l) => { got = l; }); await w.run(5000);
    ok(`best match: its relations in ${w.log.length} requests, kept for the session`, got && got.map((r) => r.id).join(' ') === '2 1 4 5 6 7 8' && w.log.length <= 3, [got?.map((r) => r.id), w.log.length]);
    const n = w.log.length; let g2; void w.fr.animeRelations(5, undefined, () => true).then((l) => { g2 = l; }); await w.run(5000); ok('best match: another season of the same series: nothing asked', w.log.length === n && g2.length === 7, w.log.length - n);
    let g3; void w.fr.animeRelations(77, undefined, () => false).then((l) => { g3 = l; }); await w.run(5000); ok('best match: gone again before the word was finished: nothing asked', w.log.length === n && g3.length === 0, w.log.length - n);
  }
  // ---------------------------------------------- a search by words
  {
    const one = (id, mal) => show(id, { idMal: mal ?? null }); const page = (media, hasNextPage = false) => ({ Page: { pageInfo: { hasNextPage }, media } });
    const entry = `export * as al from './anilist'; export * as sw from './anime/studioWords';`;
    const J = (n) => ({ body: JSON.stringify({ data: Array.from({ length: n }, (_, i) => ({ mal_id: 900 + i, title: `Mirror ${i}`, type: 'TV', status: 'Finished Airing', genres: [] })), pagination: { has_next_page: false } }) });
    const finds = {}; const mk = (o = {}) => world({ entry, source: 'auto', answer: (q, v) => (/media\(search: \$q, id_in/.test(q) ? page(v.mal ? v.mal.slice(0, 3).map((m, i) => one(60 + i, m)) : (finds[v.q] ?? 0) ? Array.from({ length: finds[v.q] }, (_, i) => one(10 + i)) : []) : null), ...o });
    const go = async (w, q, extra = {}) => { const parts = []; let r, e; const t0 = w.now(); const p = w.al.searchBy({ q }, 1, { part: (x) => parts.push({ at: w.now() - t0, n: x.media.length }), ...extra }).then((x) => { r = x; r.at = w.now() - t0; }, (x) => { e = x; }); await w.wait(p, 60000); return { r, e, parts, al: w.log.filter((x) => x.q), mi: w.log.filter((x) => x.url) }; };
    finds['night ferry'] = 12; { const w = await mk({ other: () => J(3) }); const x = await go(w, 'night ferry'); ok('search: words that find shows cost one request, the mirror is not asked', x.r.media.length === 12 && x.al.length === 1 && !x.mi.length, [x.al.length, x.mi.length]); }
    finds['night ferry'] = 12; { const w = await mk({ other: () => J(3) }); const x = await go(w, 'night ferry Season 2'); ok('search: «Season 2» taken off only when nothing was found: two requests, the words that found them said', x.r.media.length === 12 && x.r.used === 'night ferry' && x.al.length === 2, [x.r, x.al.map((y) => y.v.q)]); }
    { const w = await mk({ other: () => J(3) }); const x = await go(w, 'Grotes'); ok('search: a word not finished yet: the mirror\'s names, read from AniList: two requests', x.r.media.map((a) => a.id).join() === '60,61,62' && x.al.length === 2 && x.mi.length === 1, [x.r.media.map((a) => a.id), x.al.length, x.mi.length]); }
    { const w = await mk({ other: () => ({ body: JSON.stringify({ data: [], pagination: {} }) }) }); const x = await go(w, 'qwx zvv ktt pqq rrs'); ok('search: words that find nothing anywhere cost at most three, and end', x.r && !x.r.media.length && x.al.length <= 3, x.al.map((y) => y.v.q)); }
    finds['ferry'] = 2; { const w = await mk({ other: () => 'hang' }); const x = await go(w, 'ferry'); ok('search: two found while the mirror hangs: shown at once, done after about three seconds, not twelve', x.parts[0]?.n === 2 && x.parts[0].at < 800 && x.r.at < 4500 && x.r.media.length === 2, [x.parts, x.r.at]); }
    { const w = await mk({ other: () => J(3) }); w.hang = () => true; const x = await go(w, 'ferry'); ok('search: AniList not answering: the mirror\'s shows by two seconds', x.parts[0]?.n === 3 && x.parts[0].at <= 2000, x.parts); }
    { const w = await mk(); const L = w.sw.looksLikeStudio; ok('search: studios asked for only when the words look like one', ['Studio Nowhere', 'mappa', 'Kyoto Ani', 'ghibli', 'Made-up Works'].every((q) => L(q, ['Made-up Works'])) && !['night ferry', 'one', 'a', 'frieren', 'spy x family', 'harbour'].some((q) => L(q, ['Made-up Works'])), ['Studio Nowhere', 'mappa', 'Kyoto Ani', 'ghibli', 'Made-up Works', 'night ferry', 'one', 'a', 'frieren', 'spy x family', 'harbour'].map((q) => [q, L(q, ['Made-up Works'])])); }
  }
  // ---------------------------------------------- the mirror's pages are 25 long, AniList's 50
  {
    const w = await world({ source: 'auto', other: (u) => ({ body: JSON.stringify({ data: [{ mal_id: Number(/page=(\d+)/.exec(u)[1]), title: 'x', genres: [] }], pagination: { has_next_page: true } }) }) }); w.hang = () => true;
    const asked = []; for (const [pg, mi] of [[1, undefined], [1, 2], [2, undefined]]) { let r; await w.wait(w.al.searchBy({ q: 'abc' }, pg, {}, mi).then((x) => { r = x; }), 90000); asked.push(r?.media[0]?.idMal); }
    ok('the mirror\'s page: the one said, else the first that follows AniList\'s', asked.join() === '1,2,3', asked);
  }
  // ---------------------------------------------- TV's catalogues and the schedule's days
  {
    const entry = `export * as c from './tv/tvCache'; export * as d from './tv/mazeDay'; export * as cm from './tv/cinemeta'; export * as g from './anime/guide'; export * as r from './ui/netReason';`;
    const list = (n) => ({ body: JSON.stringify({ metas: Array.from({ length: n }, (_, i) => ({ id: `tt${i}`, type: 'movie', name: `Film ${i}` })) }) });
    const w = await world({ entry, other: () => list(4) }); let a, b; await w.wait(Promise.all([w.cm.catalog('movie', 'top'), w.cm.catalog('movie', 'top')]).then(([x, y]) => { a = x; b = y; }));
    ok('TV list: asked for twice at once, one request', a.metas.length === 4 && b.metas.length === 4 && w.log.length === 1, w.log.length); await w.run(1000);
    const w2 = await world({ entry }); for (const [k, v] of w.db) w2.db.set(k, v); w2.window.dispatchEvent(new Event('kt:fresh')); let k; await w2.wait(w2.cm.keptCatalog('movie', 'top').then((x) => { k = x; })); ok('TV list: there after a restart without a request', k?.length === 4 && !w2.log.length, [k, w2.log.length]);
    await w2.run(3600e3); let v, at = w2.now(); await w2.wait(w2.cm.catalog('movie', 'top').then((x) => { v = x; at = w2.now() - at; })); ok('TV list: a network that refuses: the kept list, within three seconds', v?.metas.length === 4 && at <= 3000, [v, at]);
    for (const [name, hang] of [['refuses', false], ['never answers', true]]) {
      // (A cold start: the store opens after two seconds, long after the request has gone out.)
      const c = await world({ entry }); for (const [k2, x] of w.db) c.db.set(k2, x); c.slowDb = 2000; c.window.dispatchEvent(new Event('kt:fresh')); if (hang) c.hang = () => true;
      await c.run(1000); let got, t0 = c.now(); await c.wait(c.cm.catalog('movie', 'top').then((x) => { got = x; t0 = c.now() - t0; }, (e) => { got = String(e); }), 20000);
      ok(`TV list: a store slow to open and a network that ${name}: the kept list still, within five seconds`, got?.metas?.length === 4 && t0 <= 5000, [got, t0]);
    }
    { let n = 0; const w5 = await world({ entry, other: () => (++n === 1 ? 'hang' : list(3)) }); void w5.cm.catalog('movie', 'top').catch(() => undefined); await w5.run(3000); void w5.cm.catalog('movie', 'top').catch(() => undefined); await w5.run(5000); const asked = w5.log.length; let x; await w5.wait(w5.cm.catalog('movie', 'top').then((y) => { x = y; }), 3000);
      ok('TV list: asked beside a request that has just gone out: one request; pressed again once it hangs: a new one, answered', asked === 1 && w5.log.length === 2 && x?.metas.length === 3, [asked, w5.log.length, x]); }
    const day = (n) => `2026-12-${20 + n}`; const eps = (u) => ({ body: JSON.stringify([{ id: Number(/date=2026-12-(\d+)/.exec(u)[1]) * 2 + (/web/.test(u) ? 1 : 0), season: 1, number: 1, name: 'Ep', airstamp: '2026-12-23T18:00:00Z', show: { id: 1, name: 'Show', externals: { imdb: 'tt1' }, summary: 'long words not kept' } }]) });
    const w3 = await world({ entry, other: (u) => (/date=2026-12-2[25]/.test(u) ? { status: 503 } : eps(u)) }); let d; await w3.wait(w3.d.mazeDays([0, 1, 2, 3, 4, 5, 6].map(day), { keep: true }).then((x) => { d = x; })); ok('schedule: the days that did not come are named, the rest is there', d.missing.join() === `${day(2)},${day(5)}` && d.eps.length === 10 && !d.old && !JSON.stringify(d.eps).includes('not kept'), [d.missing, d.eps.length]);
    const n3 = w3.log.length; await w3.wait(w3.d.mazeDays([0, 1, 2, 3, 4, 5, 6].map(day), { keep: true }).then((x) => { d = x; })); ok('schedule: «Try again» asks only for what is missing', w3.log.length - n3 === 4, w3.log.length - n3);
    const w4 = await world({ entry }); let e4; await w4.wait(w4.d.mazeDays(Array.from({ length: 30 }, (_, i) => `2026-11-${i + 1}`)).catch((e) => { e4 = e; })); ok('schedule: a service that is away is not asked for the whole month', !!e4 && w4.log.length <= 7, w4.log.length);
    const act = (iso) => ({ createdAt: Date.parse(iso) / 1000, progress: '3', status: 'watched episode', media: { id: 1, title: { userPreferred: 'Show' } } }); const Y = w4.g.yearReview([act('2026-03-01T22:30:00Z'), act('2026-03-02T10:00:00Z')], 2026); ok('diary: an evening counted on the day it was where the user is', Y.busiest.date === '2026-03-02' && Y.busiest.episodes === 2 && [...w4.g.diaryDays([act('2026-03-01T22:30:00Z')]).keys()][0] === '2026-03-02', Y.busiest);
    { let down = true; const J = (x) => ({ body: JSON.stringify(x) }); const w6 = await world({ entry, other: (u) => (/imdb=tt404/.test(u) ? { status: 404 } : down ? { status: 503 } : /lookup/.test(u) ? J({ id: 7 }) : J([{ season: 1, number: 1, name: 'First', image: { medium: 'a.jpg' } }])) });
      const show = (id) => ({ id, type: 'series', name: 'X', videos: [{ id: `${id}:1:1`, season: 1, episode: 1 }] }); const fill = async (m) => { let x; await w6.wait(w6.cm.fillStills(m).then((y) => { x = y; })); return x; };
      const m = show('tt9'); const one = await fill(m); down = false; const two = await fill(m); ok('episode pictures: a service that was away is asked again in the same session', one === false && two === true && m.videos[0].thumbnail === 'a.jpg' && m.videos[0].name === 'First', [one, two, m]);
      const n6 = w6.log.length; await fill(show('tt9')); await fill(show('tt404')); await fill(show('tt404')); ok('episode pictures: an answer, and «not there», are asked for once', w6.log.length - n6 === 1, w6.log.length - n6); }
    const why = (m) => w4.r.netReason(new Error(m)); ok('reasons: a status, a time limit and a cut connection are said in words', why('HTTP 404') === 'animeNetGone' && why('HTTP 403') === 'animeNetRefused' && why('HTTP 503') === 'animeNetServer' && why('HTTP 429') === 'animeNetBusy' && why('timeout') === 'animeNetTimeout' && why('Failed to fetch') === 'animeNetCut' && w4.r.netReason(new SyntaxError('Unexpected token')) === 'animeNetBad', ['HTTP 404', 'HTTP 403', 'timeout'].map(why));
  }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
