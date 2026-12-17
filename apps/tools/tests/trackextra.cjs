// node tests/trackextra.cjs: Trakt and Simkl beyond the sync (src/sync/extra.ts, simklAnime.ts, listsImport.ts), in
// node against a stand-in answered in this file (made-up titles; the real services are never reached):
//   · Trakt comments (top / newest, the page count from its header, replies, like / unlike, post — five words —,
//     delete), the profile's ratings (read once, looked up by IMDb id; rate and take back), recommendations, the
//     watchlist, the «my shows» calendar, anticipated, the profile's lists into Collections (made once, never twice);
//   · Simkl's community score (by IMDb id and by MAL id, one request each), the lists by status with ratings and
//     counts, set / clear a status, rate, the numbers, anime grouped by franchise, trending and the v2 calendar from
//     the open data files, «up next» matched to the profile's lists;
//   · an anime episode watched → Simkl's history by MAL and AniList ids, once; out of reach → kept and sent later;
//   · the public calls need only the client id; the account's calls carry the token; nothing without a client id.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const log = []; let offline = false; let routes = [];
const answer = (status, body, headers = {}) => ({ status, body: typeof body === 'string' ? body : JSON.stringify(body), headers });
globalThis.window = {
  setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
  kurokawaTools: { http: async (o) => {
    if (offline) throw new Error('offline');
    const u = new URL(o.url); const body = o.body ? JSON.parse(o.body) : null; log.push({ method: o.method || 'GET', host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: o.headers || {}, body });
    for (const [m, re, f] of routes) if ((o.method || 'GET') === m && re.test(u.host + u.pathname)) { const a = f(u, body); return { url: o.url, ...a }; }
    return { url: o.url, ...answer(404, {}) };
  } },
};
const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * as X from './sync/extra'; export * as store from './sync/store'; export * as SA from './sync/simklAnime'; export * as LI from './sync/listsImport'; export * as col from './library/collections'; export * as P from './library/profiles'; export * as net from './sync/net';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'neutral', target: 'es2022', logLevel: 'silent', external: ['node:*'] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const show = (i) => ({ title: `Made-up Show ${i}`, year: 2020 + (i % 5), ids: { trakt: i, imdb: `tt90000${String(i).padStart(2, '0')}`, slug: `made-up-${i}` } });
const film = (i) => ({ title: `Made-up Film ${i}`, year: 2019, ids: { trakt: 100 + i, imdb: `tt80000${String(i).padStart(2, '0')}` } });
const cmt = (i, extra = {}) => ({ id: 500 + i, comment: `A made-up comment number ${i} about this title`, spoiler: false, review: false, replies: 0, likes: i, created_at: '2026-11-0' + ((i % 9) + 1) + 'T10:00:00.000Z', user_stats: { rating: 7 }, user: { username: `viewer${i}`, name: null }, ...extra });

(async () => {
  const { X, store, SA, LI, col, P, net } = await load(); P.migrate({}); net.setSleep(async () => {});
  // ---- nothing without the application's values
  ok('no client id: neither service is ready', !X.traktReady() && !X.simklReady() && !X.traktIn() && !X.simklIn());
  let threw = null; try { await X.comments('movie', 'tt8000001'); } catch (e) { threw = e.why; } ok('no client id: a call is refused before any request', threw === 'creds' && !log.length, threw);
  store.setCreds('trakt', { id: ['tcid', 'fake', '31'].join('-'), secret: ['tsec', 'fake', '32'].join('-') }); store.setCreds('simkl', { id: ['scid', 'fake', '33'].join('-') });
  ok('client ids entered: ready, not signed in', X.traktReady() && X.simklReady() && !X.traktIn() && !X.simklIn());

  // ================================ Trakt
  routes = [
    ['GET', /api\.trakt\.tv\/movies\/tt8000001\/comments\/likes$/, (u) => answer(200, Array.from({ length: 10 }, (_, i) => cmt(i, i === 2 ? { spoiler: true, replies: 2 } : i === 3 ? { review: true } : {})), { 'x-pagination-page-count': '3' })],
    ['GET', /api\.trakt\.tv\/movies\/tt8000001\/comments\/newest$/, () => answer(200, [cmt(20)], { 'x-pagination-page-count': '1' })],
    ['GET', /api\.trakt\.tv\/shows\/tt9000001\/seasons\/2\/episodes\/5\/comments\/likes$/, () => answer(200, [cmt(30)], {})],
    ['GET', /api\.trakt\.tv\/comments\/502\/replies$/, () => answer(200, [cmt(40, { parent_id: 502 }), cmt(41)])],
    ['POST', /api\.trakt\.tv\/comments\/\d+\/like$/, () => answer(204, '')], ['DELETE', /api\.trakt\.tv\/comments\/\d+\/like$/, () => answer(204, '')],
    ['POST', /api\.trakt\.tv\/comments$/, (u, b) => answer(201, { ...cmt(60), comment: b.comment, spoiler: b.spoiler, user: { username: 'me-made-up', name: 'Me' } })],
    ['POST', /api\.trakt\.tv\/comments\/\d+\/replies$/, (u, b) => answer(201, { ...cmt(61), comment: b.comment })],
    ['DELETE', /api\.trakt\.tv\/comments\/\d+$/, () => answer(204, '')],
    ['GET', /api\.trakt\.tv\/sync\/ratings\/movies$/, () => answer(200, [{ rating: 8, movie: film(1) }, { rating: 3, movie: film(2) }, { rating: 11, movie: film(3) }])],
    ['GET', /api\.trakt\.tv\/sync\/ratings\/shows$/, () => answer(200, [{ rating: 9, show: show(1) }])],
    ['POST', /api\.trakt\.tv\/sync\/ratings(\/remove)?$/, () => answer(201, { added: {} })],
    ['GET', /api\.trakt\.tv\/recommendations\/movies$/, () => answer(200, Array.from({ length: 6 }, (_, i) => film(i)).concat([{ title: 'No Id Film', ids: { trakt: 9 } }]))],
    ['GET', /api\.trakt\.tv\/recommendations\/shows$/, () => answer(200, Array.from({ length: 5 }, (_, i) => show(i)))],
    ['GET', /api\.trakt\.tv\/sync\/watchlist\/movies$/, () => answer(200, [{ listed_at: '2026-10-01T00:00:00Z', type: 'movie', movie: film(4) }])],
    ['GET', /api\.trakt\.tv\/sync\/watchlist\/shows$/, () => answer(200, [{ listed_at: '2026-11-01T00:00:00Z', type: 'show', show: show(4) }])],
    ['GET', /api\.trakt\.tv\/calendars\/my\/shows\/\d{4}-\d\d-\d\d\/14$/, () => answer(200, [{ first_aired: '2026-12-18T01:00:00.000Z', episode: { season: 2, number: 5, title: 'A Made-up Episode' }, show: show(1) }, { first_aired: '2026-12-19T01:00:00.000Z', episode: { season: 1 }, show: show(2) }])],
    ['GET', /api\.trakt\.tv\/shows\/anticipated$/, () => answer(200, [{ list_count: 9, show: { ...show(7), first_aired: '2027-01-10T02:00:00.000Z' } }, { list_count: 8, show: show(8) }])],
    ['GET', /api\.trakt\.tv\/movies\/anticipated$/, () => answer(200, [{ list_count: 9, movie: { ...film(7), released: '2027-01-20' } }])],
    ['GET', /api\.trakt\.tv\/users\/me\/lists$/, () => answer(200, [{ name: 'Made-up Rainy Day', item_count: 2, ids: { trakt: 71, slug: 'rainy' } }, { name: 'Made-up Classics', item_count: 1, ids: { trakt: 72 } }, { name: 'broken' }])],
    ['GET', /api\.trakt\.tv\/users\/me\/lists\/71\/items$/, () => answer(200, [{ type: 'movie', movie: film(1) }, { type: 'show', show: show(1) }, { type: 'person', person: { name: 'x' } }])],
    ['GET', /api\.trakt\.tv\/users\/me\/lists\/72\/items$/, () => answer(200, [{ type: 'movie', movie: film(2) }])],
  ];
  let r = await X.comments('movie', 'tt8000001');
  let q = log.at(-1);
  ok('comments: the film\'s top ones, a page of ten, «more» from the page count', r.list.length === 10 && r.more && q.path === '/movies/tt8000001/comments/likes' && q.query.page === '1' && q.query.limit === '10', { n: r.list.length, q });
  ok('comments: read only with the client id (no token, the api version)', q.headers['trakt-api-key'] === store.creds('trakt').id && q.headers['trakt-api-version'] === '2' && !q.headers.Authorization, q.headers);
  ok('comments: spoiler, review, replies, likes, the writer\'s own rating and name kept', r.list[2].spoiler && r.list[2].replies === 2 && r.list[3].review && r.list[5].likes === 5 && r.list[0].rating === 7 && r.list[0].name === 'viewer0', r.list.slice(0, 4));
  r = await X.comments('movie', 'tt8000001', 'newest', 3); ok('comments: newest, the last page → no more', r.list.length === 1 && !r.more && log.at(-1).query.page === '3', r);
  r = await X.comments('series', 'tt9000001', 'likes', 1, { season: 2, episode: 5 }); ok('comments: one episode\'s', r.list.length === 1 && log.at(-1).path === '/shows/tt9000001/seasons/2/episodes/5/comments/likes', log.at(-1).path);
  const rep = await X.replies(502); ok('replies of a comment', rep.length === 2 && rep[0].id === 540, rep);
  threw = null; try { await X.likeComment(502, true); } catch (e) { threw = e.why; } ok('liking needs the sign-in (refused before any request)', threw === 'auth', threw);
  // (Signed in: a made-up token kept as the sign-in would.)
  store.keepTok('trakt', { access: ['tok', 'fake', '41'].join('-'), name: 'me-made-up', at: Date.now() }); store.keepTok('simkl', { access: ['tok', 'fake', '42'].join('-'), name: 'me', at: Date.now() });
  ok('signed in to both', X.traktIn() && X.simklIn() && X.myName() === 'me-made-up');
  await X.likeComment(502, true); ok('like: POST /comments/502/like with the token', log.at(-1).method === 'POST' && log.at(-1).path === '/comments/502/like' && /^Bearer tok-fake-41$/.test(log.at(-1).headers.Authorization), log.at(-1));
  await X.likeComment(502, false); ok('unlike: DELETE', log.at(-1).method === 'DELETE' && log.at(-1).path === '/comments/502/like');
  ok('five words: counted as Trakt counts them (punctuation alone is not a word)', X.words('one two three four') === 4 && X.words(' one  two three four five ') === 5 && X.words('a b c d — !') === 4 && X.words('واحد اثنان ثلاثة أربعة خمسة') === 5);
  const posted = await X.postComment('movie', 'tt8000001', 'This made-up film was a quiet delight', true);
  q = log.at(-1); ok('post: the comment, its spoiler mark and the film by IMDb id', q.path === '/comments' && q.body.comment === 'This made-up film was a quiet delight' && q.body.spoiler === true && q.body.movie.ids.imdb === 'tt8000001' && posted.user === 'me-made-up', { q, posted });
  await X.postComment('series', 'tt9000001', 'five words for this show', false); ok('post on a series: under «show»', log.at(-1).body.show.ids.imdb === 'tt9000001' && !log.at(-1).body.movie);
  await X.postReply(502, 'and a reply of five words', false); ok('reply: POST /comments/502/replies', log.at(-1).path === '/comments/502/replies' && log.at(-1).body.comment === 'and a reply of five words');
  await X.deleteComment(560); ok('delete: DELETE /comments/560', log.at(-1).method === 'DELETE' && log.at(-1).path === '/comments/560');
  // ---- ratings
  let n0 = log.length; const r1 = await X.traktRating('movie', 'tt8000001'); const r2 = await X.traktRating('movie', 'tt8000002'); const r3 = await X.traktRating('movie', 'tt8000003'); const r4 = await X.traktRating('series', 'tt9000001');
  ok('ratings: each kind read once, looked up by IMDb id (out of range ignored)', r1 === 8 && r2 === 3 && r3 === null && r4 === 9 && log.length - n0 === 2, { r1, r2, r3, r4, n: log.length - n0 });
  await X.traktRate('movie', 'tt8000005', 7); q = log.at(-1); ok('rate: POST /sync/ratings with the film and its rating', q.path === '/sync/ratings' && q.body.movies[0].rating === 7 && q.body.movies[0].ids.imdb === 'tt8000005', q.body);
  ok('…known at once without asking again', (await X.traktRating('movie', 'tt8000005')) === 7 && log.at(-1) === q);
  await X.traktRate('movie', 'tt8000001', null); q = log.at(-1); ok('take back: /sync/ratings/remove without a rating', q.path === '/sync/ratings/remove' && q.body.movies[0].rating === undefined && q.body.movies[0].ids.imdb === 'tt8000001' && (await X.traktRating('movie', 'tt8000001')) === null, q.body);
  await X.traktRate('series', 'tt9000002', 12); ok('rate: a series under «shows», kept within 1–10', log.at(-1).body.shows[0].rating === 10);
  // ---- rows
  const recM = await X.recommendations('movie'); ok('recommendations: films with an IMDb id, the poster by it', recM.length === 6 && recM[0].type === 'movie' && recM[0].poster === 'https://images.metahub.space/poster/medium/tt8000000/img' && log.at(-1).query.ignore_collected === 'true' && !!log.at(-1).headers.Authorization, recM[0]);
  const recS = await X.recommendations('series'); ok('recommendations: series', recS.length === 5 && recS.every((x) => x.type === 'series'));
  const wl = await X.traktWatchlist(); ok('watchlist: series and films, the newest added first', wl.length === 2 && wl[0].imdb === 'tt9000004' && wl[0].type === 'series' && wl[1].type === 'movie', wl);
  const cal = await X.myShowsCalendar('2026-12-16', 14); ok('my shows calendar: the episode, its time and title; one without a number left out', cal.length === 1 && cal[0].season === 2 && cal[0].episode === 5 && cal[0].epTitle === 'A Made-up Episode' && cal[0].at === '2026-12-18T01:00:00.000Z' && log.at(-1).path === '/calendars/my/shows/2026-12-16/14', cal);
  const antS = await X.anticipated('series'); const antM = await X.anticipated('movie');
  ok('anticipated: series with a first date (one without left out), films by release', antS.length === 1 && antS[0].at === '2027-01-10T02:00:00.000Z' && antM.length === 1 && antM[0].at === '2027-01-20' && log.at(-1).query.extended === 'full' && !log.at(-1).headers.Authorization, { antS, antM });
  // ---- lists into Collections
  let res = await LI.importTraktLists(); let cs = col.collections();
  ok('lists: each one a collection of its name, its titles with IMDb ids', res.lists === 2 && res.added === 3 && cs.find((c) => c.name === 'Made-up Rainy Day').items.length === 2 && cs.find((c) => c.name === 'Made-up Classics').items[0].id === 'tt8000002', { res, cs });
  res = await LI.importTraktLists(); ok('lists again: nothing added twice, no second collection', res.added === 0 && col.collections().length === 2, res);

  // ================================ Simkl
  const allItems = {
    movies: [{ status: 'completed', user_rating: 8, last_watched_at: '2026-10-01T00:00:00Z', movie: film(1) }, { status: 'plantowatch', added_to_watchlist_at: '2026-11-01T00:00:00Z', movie: film(2) }],
    shows: [{ status: 'watching', user_rating: null, watched_episodes_count: 7, total_episodes_count: 20, last_watched_at: '2026-12-01T00:00:00Z', show: { ...show(1), ids: { ...show(1).ids, simkl: 3001 } } }, { status: 'hold', show: show(2) }, { status: 'dropped', show: show(3) }, { status: 'plantowatch', show: { ...show(5), ids: { ...show(5).ids, simkl: 3005 } } }],
    anime: [
      { status: 'watching', watched_episodes_count: 3, total_episodes_count: 12, show: { title: 'Made-up Sky Saga', year: 2024, ids: { simkl: 4001, mal: 70001, anilist: 80001 } } },
      { status: 'watching', watched_episodes_count: 1, show: { title: 'Made-up Sky Saga Season 2', year: 2025, ids: { simkl: 4002, mal: 70002 } } },
      { status: 'completed', watched_episodes_count: 24, show: { title: 'Made-up Sky Saga: The Final Part 2', year: 2026, ids: { simkl: 4003, mal: 70003 } } },
      { status: 'completed', anime_type: 'movie', watched_episodes_count: 1, show: { title: 'Made-up River Film', year: 2023, ids: { simkl: 4004, mal: 70004 } } },
      { status: 'bogus', show: { title: 'x', ids: { mal: 1 } } },
    ],
  };
  const today = new Date(); today.setHours(0, 0, 0, 0); const inDays = (d) => new Date(today.getTime() + d * 86400_000 + 3600_000).toISOString();
  routes = [
    ['GET', /api\.simkl\.com\/ratings$/, (u) => answer(200, u.searchParams.get('imdb') === 'tt8000001' ? { simkl: { rating: 7.84, votes: 1234 } } : u.searchParams.get('mal') === '70001' ? { simkl: { rating: 8.4, votes: 50 } } : null)],
    ['GET', /api\.simkl\.com\/sync\/all-items\/$/, () => answer(200, allItems)],
    ['POST', /api\.simkl\.com\/sync\/(add-to-list|history\/remove|ratings|ratings\/remove|history)$/, () => answer(201, { added: {} })],
    ['GET', /data\.simkl\.in\/discover\/trending\/today_100\.json$/, () => answer(200, { tv: [{ title: 'Trend Show A', release_date: '05/03/2024', ids: { simkl_id: 1, imdb: 'tt9100001' } }, { title: 'Trend Show B', ids: { simkl_id: 2 } }], movies: [{ title: 'Trend Film A', ids: { simkl_id: 3, imdb: 'tt8100001' } }], anime: [{ title: 'Trend Anime A', anime_type: 'tv', poster: '12/abc', ids: { simkl_id: 4, mal: 71111 } }] })],
    ['GET', /data\.simkl\.in\/calendar\/v2\/tv\.json$/, () => answer(200, { calendar: [{ simkl_id: 3001, date: inDays(2), episode: { season: 2, episode: 6 } }, { simkl_id: 3009, date: inDays(3), episode: { season: 1, episode: 1 } }, { simkl_id: 3005, date: inDays(40), episode: { season: 1, episode: 1 } }, { simkl_id: 99, date: 'nope' }], metadata: { 3001: { title: 'Made-up Show 1', ids: { imdb: 'tt9000001' } }, 3009: { title: 'Brand-new Made-up Show', poster: '34/xyz', ids: { imdb: 'tt9200009' } }, 3005: { title: 'Made-up Show 5', ids: { imdb: 'tt9000005' } } } })],
    ['GET', /data\.simkl\.in\/calendar\/v2\/movie_release\.json$/, () => answer(200, { calendar: [{ simkl_id: 5001, date: inDays(9) }], metadata: { 5001: { title: 'Made-up Harbour Film', ids: { imdb: 'tt8300001' } } } })],
    ['GET', /data\.simkl\.in\/calendar\/v2\/anime\.json$/, () => answer(200, { calendar: [{ simkl_id: 4001, date: inDays(1), episode: { episode: 4 } }], metadata: { 4001: { title: 'Made-up Sky Saga', ids: { mal: 70001 } } } })],
  ];
  n0 = log.length; const sc = await X.simklScore({ imdb: 'tt8000001' }); await X.simklScore({ imdb: 'tt8000001' }); const sm = await X.simklScore({ mal: 70001 }); const none = await X.simklScore({ imdb: 'tt8000009' });
  q = log[n0]; ok('score: Simkl\'s, by IMDb id and by MAL id, once each, the client id in the query', sc.rating === 7.8 && sc.votes === 1234 && sm.rating === 8.4 && none === null && log.length - n0 === 3 && q.query.imdb === 'tt8000001' && q.query.fields === 'simkl' && q.query.client_id === store.creds('simkl').id && !q.headers.Authorization, { sc, sm, n: log.length - n0, q });
  const all = await X.simklAll(); ok('lists: every title with its status (an unknown status left out), rating, counts; anime marked', all.length === 10 && all.find((x) => x.imdb === 'tt8000001').rating === 8 && all.find((x) => x.imdb === 'tt9000001').watched === 7 && all.find((x) => x.imdb === 'tt9000001').total === 20 && all.filter((x) => x.anime).length === 4 && all.find((x) => x.mal === 70004).type === 'movie', all);
  ok('lists: asked with the token and «extended=full», once for a few minutes', log.at(-1).query.extended === 'full' && /^Bearer /.test(log.at(-1).headers.Authorization) && (await X.simklAll()) === all);
  ok('entry by IMDb, by MAL, by AniList id', (await X.simklEntry({ imdb: 'tt9000002' })).status === 'hold' && (await X.simklEntry({ mal: 70002 })).status === 'watching' && (await X.simklEntry({ anilist: 80001 })).mal === 70001);
  await X.setSimklStatus({ imdb: 'tt9000003' }, 'series', false, 'watching'); q = log.at(-1);
  ok('status: POST /sync/add-to-list under «shows» with «to»', q.path === '/sync/add-to-list' && q.body.shows[0].to === 'watching' && q.body.shows[0].ids.imdb === 'tt9000003', q.body);
  ok('…the kept list follows', (await X.simklEntry({ imdb: 'tt9000003' })).status === 'watching');
  await X.setSimklStatus({ mal: 70004, anilist: 80004 }, 'movie', true, 'completed'); ok('status of an anime film: under «movies» by MAL and AniList ids', log.at(-1).body.movies[0].ids.mal === 70004 && log.at(-1).body.movies[0].ids.anilist === 80004);
  await X.setSimklStatus({ mal: 70002 }, 'series', true, 'hold'); ok('status of an anime series: under «shows» by its own ids (lists have no «anime» bucket)', log.at(-1).body.shows[0].to === 'hold' && log.at(-1).body.shows[0].ids.mal === 70002);
  await X.setSimklStatus({ imdb: 'tt9000002' }, 'series', false, null); q = log.at(-1); ok('off the lists: /sync/history/remove, gone from the kept list', q.path === '/sync/history/remove' && q.body.shows[0].ids.imdb === 'tt9000002' && !q.body.shows[0].to && !(await X.simklEntry({ imdb: 'tt9000002' })), q.body);
  await X.simklRate({ imdb: 'tt8000002' }, 'movie', false, 6); ok('rate on Simkl: /sync/ratings, kept', log.at(-1).path === '/sync/ratings' && log.at(-1).body.movies[0].rating === 6 && (await X.simklEntry({ imdb: 'tt8000002' })).rating === 6);
  await X.simklRate({ imdb: 'tt8000002' }, 'movie', false, null); ok('take back on Simkl: /sync/ratings/remove', log.at(-1).path === '/sync/ratings/remove' && (await X.simklEntry({ imdb: 'tt8000002' })).rating === undefined);
  const st = X.statsOf(await X.simklAll(true));
  ok('numbers: films, series and anime watched or being watched, episodes, each status counted', st.films === 1 && st.series === 1 && st.anime === 4 && st.episodes === 7 + 3 + 1 + 24 + 1 && st.byStatus.plantowatch === 2 && st.byStatus.dropped === 1, st);
  const fr = X.byFranchise(all.filter((x) => x.anime));
  ok('franchises: a story\'s seasons and parts under one name, another apart', fr.length === 2 && fr.find((g) => g.items.length === 3).name === 'Made-up Sky Saga' && X.franchiseKey('Made-up Sky Saga 2nd Season') === X.franchiseKey('Made-up Sky Saga (TV)'), fr.map((g) => [g.name, g.items.length]));
  n0 = log.length; const tr = await X.simklTrending(); q = log[n0];
  ok('trending: interleaved series, film, anime; titles with no id the app opens left out; the client id in the query', tr.length === 3 && tr[0].imdb === 'tt9100001' && tr[0].year === 2024 && tr[1].type === 'movie' && tr[2].anime && tr[2].mal === 71111 && tr[2].poster === 'https://simkl.in/posters/12/abc_m.jpg' && q.host === 'data.simkl.in' && q.query.client_id === store.creds('simkl').id, { tr, q });
  const scal = await X.simklCalendar(); ok('calendar v2: airings joined to their titles (a bad date left out), TV and anime, by time', scal.length === 4 && scal[0].mal === 70001 && scal[0].anime && scal[1].season === 2 && scal[1].episode === 6, scal);
  const fr2 = await X.simklFilmReleases(); ok('film releases: Simkl\'s movie_release calendar read as films', fr2.length === 1 && fr2[0].type === 'movie' && fr2[0].imdb === 'tt8300001', fr2);
  const up = X.mineOf(scal, await X.simklAll(), today.getTime(), today.getTime() + 30 * 86400_000);
  ok('up next: the calendar\'s airings of what the profile watches or plans, within 30 days', up.length === 2 && up.some((x) => x.imdb === 'tt9000001') && up.some((x) => x.mal === 70001), up);

  // ================================ an anime episode watched → Simkl
  SA.setMalOf(async (id) => (id === 80001 ? 70001 : undefined));
  n0 = log.length; let how = await SA.sendAnimeWatched(80001, 4, Date.UTC(2026, 11, 1));
  q = log.at(-1); ok('anime watched: Simkl\'s history under «anime» by MAL and AniList ids, the entry\'s own episode (no season) and when', how === 'sent' && q.path === '/sync/history' && !q.body.shows && q.body.anime[0].ids.mal === 70001 && q.body.anime[0].ids.anilist === 80001 && !q.body.anime[0].seasons && q.body.anime[0].episodes[0].number === 4 && q.body.anime[0].episodes[0].watched_at === '2026-12-01T00:00:00.000Z', { how, q });
  how = await SA.sendAnimeWatched(80001, 4); ok('the same episode again: sent once', how === 'once' && log.length - n0 === 1, how);
  offline = true; how = await SA.sendAnimeWatched(80002, 1); offline = false; ok('out of reach: kept', how === 'kept', how);
  n0 = log.length; how = await SA.sendAnimeWatched(80002, 2); ok('the next one sends the kept one first, then itself', how === 'sent' && log.length - n0 === 2 && log[n0].body.anime[0].episodes[0].number === 1 && log[n0 + 1].body.anime[0].episodes[0].number === 2, log.slice(n0).map((x) => x.body));
  store.setPrefs('simkl', { history: false }); how = await SA.sendAnimeWatched(80003, 1); ok('«Send what I watch» off on Simkl: nothing sent', how === 'off');

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
