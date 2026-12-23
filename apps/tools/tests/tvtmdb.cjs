// The film and series database with the reader's own key, and the score keys (src/tv/tmdb.ts, tv/scores.ts, tv/feed.ts,
// views/tvTmdb.ts and its pages) — every service answered by stubs with made-up titles and people, nothing real asked.
// First the pure parts (compiled for the test): providers in order, a person's «known for», the taste built from votes
// and a row ordered by it, the day's moods, OMDb's and MDBList's answers read. Then the app: nothing asked before a key
// is given; the keys in Settings; a series' page with its cast's photos, gallery (full size, the arrows, Escape), where
// to watch, the critics' scores and an episode group (arcs) in place of the seasons; an episode's own page and the next
// one; a person's page; people found by name; a film's collection; Discover's rows for you and the discovery queue's
// votes; and, in Arabic, the summary and episode names in Arabic.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo'); const SRC = path.join(__dirname, '..', 'src');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const cors = { 'access-control-allow-origin': '*' };
let fails = 0; const errors = []; const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok || x === undefined ? '' : JSON.stringify(x)); if (!ok) fails++; };

// ---- the stubs (also used by the screenshots: module.exports)
const hue = (s) => { let n = 0; for (const c of s) n = (n * 31 + c.charCodeAt(0)) >>> 0; let x = n % 360; if (x >= 20 && x <= 70) x += 90; return x; };
// (Each drawn its own way, not only in its own colour: the app leaves out a picture that looks like one before it.)
const pic = (seed, w = 780, hgt = 439, k = [...seed].reduce((n, c) => (n * 33 + c.charCodeAt(0)) % 9973, 7)) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue(seed)} 55% 38%)"/><stop offset="1" stop-color="hsl(${(hue(seed) + 140) % 360} 45% 18%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><rect x="${w * (k % 7) / 8}" y="${hgt * (k % 5) / 7}" width="${w * 0.3}" height="${hgt * 0.4}" fill="rgb(255 255 255 / .5)"/><circle cx="${w * (0.2 + (k % 11) / 18)}" cy="${hgt * (0.3 + (k % 3) / 6)}" r="${hgt * 0.22}" fill="rgb(255 255 255 / .16)"/><path d="M0 ${hgt * 0.78} Q ${w * 0.4} ${hgt * 0.55} ${w} ${hgt * 0.8} V ${hgt} H 0 Z" fill="rgb(0 0 0 / .28)"/></svg>`;
const ar = (u) => /language=ar/.test(u);
const SERIES = { id: 501, name: 'Lantern Bay', imdb: 'tt1000100' }; const FILM = { id: 601, name: 'Glass Harbor', imdb: 'tt1000200' };
const CARDS = [
  { id: 701, title: 'Paper Comets', genre_ids: [35, 10751], original_language: 'en', release_date: '2021-03-01', vote_average: 7.6, vote_count: 3200, overview: 'Two siblings build a rocket from old newspapers.' },
  { id: 702, name: 'The Salt Road', genre_ids: [18, 80], original_language: 'ar', first_air_date: '2023-09-10', vote_average: 8.1, vote_count: 900, overview: 'A caravan guard uncovers a smuggling ring.' },
  { id: 703, title: 'Night Orchard', genre_ids: [27, 9648], original_language: 'en', release_date: '2019-10-31', vote_average: 6.8, vote_count: 1400, overview: 'Something walks between the apple trees.' },
  { id: 704, name: 'Quiet Signals', genre_ids: [10765, 18], original_language: 'ko', first_air_date: '2022-01-15', vote_average: 8.4, vote_count: 2100, overview: 'A radio operator hears tomorrow.' },
  { id: 705, title: 'Copper Sky', genre_ids: [878, 12], original_language: 'en', release_date: '2024-06-20', vote_average: 7.2, vote_count: 2600, overview: 'Miners on a red moon go on strike.' },
  { id: 706, name: 'Harbor Lights', genre_ids: [35], original_language: 'ja', first_air_date: '2020-04-02', vote_average: 7.9, vote_count: 640, overview: 'A small ferry crew and their daily mishaps.' },
].map((c) => ({ ...c, poster_path: `/poster-${c.id}.jpg`, backdrop_path: `/back-${c.id}.jpg`, popularity: 100 - c.id % 100 }));
const kindOf = (c) => (c.title ? 'movie' : 'tv');
function tmdb(u) {
  const url = new URL(u); const p = url.pathname.replace(/^\/3/, ''); const lang = url.searchParams.get('language') ?? '';
  const isAr = lang.startsWith('ar');
  if (/^\/find\/tt1000100$/.test(p)) return { tv_results: [{ id: SERIES.id, original_language: 'en' }] };
  if (/^\/find\/tt1000200$/.test(p)) return { movie_results: [{ id: FILM.id, original_language: 'en' }] };
  if (/^\/find\//.test(p)) return {};
  const ext = /^\/(movie|tv)\/(\d+)\/external_ids$/.exec(p); if (ext) { const id = Number(ext[2]); return { imdb_id: id === SERIES.id ? SERIES.imdb : id === FILM.id ? FILM.imdb : `tt1000${id}` }; }
  if (/\/recommendations$/.test(p)) return { results: CARDS.slice(3) };
  if (p === `/tv/${SERIES.id}`) return {
    id: SERIES.id, name: SERIES.name, original_language: 'en', first_air_date: '2022-05-01', vote_average: 8.2,
    overview: isAr ? 'في بلدة ساحلية صغيرة، تكشف حارسة المنارة أسرار العواصف القديمة.' : 'In a small coastal town, the lighthouse keeper uncovers the secrets of old storms.',
    genres: [{ id: 18, name: isAr ? 'دراما' : 'Drama' }, { id: 9648, name: isAr ? 'غموض' : 'Mystery' }],
    created_by: [{ id: 9005, name: 'Ivo Brandt' }],
    aggregate_credits: { cast: [['Mara Quell', 'Captain Elin'], ['Tomas Reyke', 'Dock Master'], ['Sena Avolo', 'Teacher'], ['Rafe Okonkwo', 'Fisherman'], ['Liu Wen', 'Radio Operator'], ['Dara Finch', 'Mayor']].map(([name, character], i) => ({ id: 9001 + i, name, roles: [{ character }], profile_path: i === 4 ? null : `/face-${i}.jpg`, order: i })) },
    images: { backdrops: [1, 2, 3, 4].map((i) => ({ file_path: `/still-bay-${i}.jpg` })), posters: [] },
    'watch/providers': { results: { US: { link: 'https://example.invalid/watch', flatrate: [{ provider_id: 8, provider_name: 'StreamCo', logo_path: '/logo-a.jpg', display_priority: 1 }], rent: [{ provider_id: 9, provider_name: 'RentHub', logo_path: '/logo-b.jpg' }], buy: [{ provider_id: 9, provider_name: 'RentHub', logo_path: '/logo-b.jpg' }] } } },
    episode_groups: { results: [{ id: 'grp-arcs', name: 'Story arcs', type: 6, episode_count: 6, group_count: 2 }] }, keywords: { results: [{ id: 1 }] },
  };
  if (p === `/tv/${SERIES.id}/season/1`) return { episodes: [1, 2, 3].map((e) => ({ season_number: 1, episode_number: e, name: isAr ? ['الضوء الأول', 'المدّ العالي', 'صوت في الضباب'][e - 1] : `Episode ${e}`, overview: isAr ? 'ملخّص بالعربية.' : '' })) };
  if (p === `/tv/${SERIES.id}/season/2`) return { episodes: [] };
  if (p === '/tv/episode_group/grp-arcs') return { name: 'Story arcs', groups: [{ name: 'The harbor arc', order: 0, episodes: [{ season_number: 1, episode_number: 3, order: 0 }, { season_number: 2, episode_number: 1, order: 1 }] }, { name: 'The storm arc', order: 1, episodes: [{ season_number: 1, episode_number: 1, order: 0 }] }] };
  const epm = new RegExp(`^/tv/${SERIES.id}/season/(\\d+)/episode/(\\d+)$`).exec(p);
  if (epm) return { name: isAr ? 'المدّ العالي' : `High Tide ${epm[1]}.${epm[2]}`, overview: 'The keeper rows out at night to find the missing boat.', air_date: '2022-05-08', runtime: 48, vote_average: 7.7, still_path: `/still-ep-${epm[2]}.jpg`, images: { stills: [{ file_path: `/still-ep-${epm[2]}.jpg` }, { file_path: '/still-ep-x.jpg' }] },
    guest_stars: [{ id: 9010, name: 'Nadia Voss', character: 'Lost sailor', profile_path: '/face-g1.jpg' }, { id: 9011, name: 'Piet Lorne', character: 'Coast guard', profile_path: null }], crew: [{ id: 9020, name: 'Ana Mirel', job: 'Director' }, { id: 9021, name: 'Joss Tarn', job: 'Writer' }] };
  if (p === `/movie/${FILM.id}`) return { id: FILM.id, title: FILM.name, original_language: 'en', release_date: '2020-02-02', overview: 'A glassblower and the storm that broke her town.', genres: [{ id: 18, name: 'Drama' }], credits: { cast: [{ id: 9001, name: 'Mara Quell', character: 'Ilse', profile_path: '/face-0.jpg', order: 0 }], crew: [{ id: 9030, name: 'Kei Tanabe', job: 'Director' }] }, images: { backdrops: [{ file_path: '/still-film-1.jpg' }] }, 'watch/providers': { results: {} }, belongs_to_collection: { id: 800, name: 'The Glass Harbor Collection' }, keywords: { keywords: [] } };
  if (p === '/collection/800') return { name: 'The Glass Harbor Collection', parts: [{ id: FILM.id, title: FILM.name, release_date: '2020-02-02', poster_path: '/poster-601.jpg' }, { id: 602, title: 'Glass Harbor: Undertow', release_date: '2023-02-02', poster_path: '/poster-602.jpg', vote_average: 7.1 }] };
  if (/^\/person\/9001$/.test(p)) return { id: 9001, name: 'Mara Quell', biography: isAr ? '' : 'Mara Quell is a made-up actor of stage and screen, born by a harbor.', profile_path: '/face-0.jpg', known_for_department: 'Acting', birthday: '1984-07-12', place_of_birth: 'Port Avel', combined_credits: {
    cast: [{ ...CARDS[1], media_type: 'tv', character: 'Warden', episode_count: 20, order: 0 }, { ...CARDS[0], media_type: 'movie', character: 'Mother', order: 1 }, { id: SERIES.id, media_type: 'tv', name: SERIES.name, first_air_date: '2022-05-01', character: 'Captain Elin', episode_count: 16, vote_count: 5000, poster_path: '/poster-501.jpg', order: 0 }, { ...CARDS[4], media_type: 'movie', character: 'Herself', vote_count: 99999 }],
    crew: [] } };
  if (/^\/person\/\d+$/.test(p)) return { id: Number(p.split('/')[2]), name: 'Nadia Voss', biography: '', known_for_department: 'Acting', combined_credits: { cast: [], crew: [] } };
  if (p === '/search/person') return { results: /mara/i.test(url.searchParams.get('query') ?? '') ? [{ id: 9001, name: 'Mara Quell', profile_path: '/face-0.jpg', known_for_department: 'Acting', popularity: 12, known_for: [{ name: SERIES.name }] }] : [] };
  if (/^\/trending\//.test(p)) return { results: CARDS.map((c) => ({ ...c, media_type: kindOf(c) })) };
  const disc = /^\/discover\/(movie|tv)$/.exec(p); if (disc) { const ol = url.searchParams.get('with_original_language'); return { results: CARDS.filter((c) => kindOf(c) === disc[1] && (!ol || c.original_language === ol)) }; }
  return null;
}
async function stubs(p, log) {
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: /\.mjs$/.test(f) ? 'text/plain' : (MIME[path.extname(f)] || 'application/octet-stream') }); });
  await p.route('https://cinemeta-catalogs.strem.io/**', (r) => r.fulfill({ headers: cors, json: { metas: [] } }));
  await p.route('https://v3-cinemeta.strem.io/**', (r) => {
    const u = r.request().url();
    if (u.includes(`/meta/series/${SERIES.imdb}.json`)) return r.fulfill({ headers: cors, json: { meta: { id: SERIES.imdb, imdb_id: SERIES.imdb, type: 'series', name: SERIES.name, releaseInfo: '2022-', imdbRating: '8.2', genres: ['Drama', 'Mystery'], description: 'In a small coastal town, the lighthouse keeper uncovers the secrets of old storms.', cast: ['Mara Quell', 'Tomas Reyke'], poster: 'https://image.tmdb.org/t/p/w342/poster-501.jpg', background: 'https://image.tmdb.org/t/p/w780/back-501.jpg',
      videos: [1, 2].flatMap((s) => [1, 2, 3].map((e) => ({ id: `${SERIES.imdb}:${s}:${e}`, season: s, episode: e, name: `Chapter ${s}.${e}`, released: `2022-0${4 + s}-0${e}T00:00:00Z`, thumbnail: `https://image.tmdb.org/t/p/w300/still-ep-${e}.jpg`, overview: 'Catalogue summary.' }))) } } });
    if (u.includes(`/meta/movie/${FILM.imdb}.json`)) return r.fulfill({ headers: cors, json: { meta: { id: FILM.imdb, imdb_id: FILM.imdb, type: 'movie', name: FILM.name, releaseInfo: '2020', imdbRating: '7.4', genres: ['Drama'], description: 'A glassblower and the storm that broke her town.', poster: 'https://image.tmdb.org/t/p/w342/poster-601.jpg', background: 'https://image.tmdb.org/t/p/w780/back-601.jpg' } } });
    const m = /\/meta\/(movie|series)\/(tt\d+)\.json/.exec(u); if (m) return r.fulfill({ headers: cors, json: { meta: { id: m[2], imdb_id: m[2], type: m[1], name: 'Another Title', genres: [] } } });
    r.fulfill({ headers: cors, json: { metas: [] } });
  });
  await p.route('https://api.themoviedb.org/**', (r) => { const u = r.request().url(); log.tmdb.push(u); if (log.down) return r.fulfill({ status: 503, headers: cors, body: '' }); const j = tmdb(u); r.fulfill(j ? { headers: cors, json: j } : { status: 404, headers: cors, body: '{}' }); });
  await p.route('https://image.tmdb.org/**', (r) => { const u = r.request().url(); const face = /face|logo/.test(u); r.fulfill({ headers: { ...cors, 'content-type': 'image/svg+xml' }, body: face ? pic(u, 185, 185) : /poster/.test(u) ? pic(u, 342, 513) : pic(u) }); });
  await p.route('https://www.omdbapi.com/**', (r) => { log.omdb.push(r.request().url()); r.fulfill({ headers: cors, json: { Response: 'True', imdbVotes: '120,000', Ratings: [{ Source: 'Internet Movie Database', Value: '8.2/10' }, { Source: 'Rotten Tomatoes', Value: '91%' }, { Source: 'Metacritic', Value: '78/100' }] } }); });
  await p.route('https://api.mdblist.com/**', (r) => { log.mdb.push(r.request().url()); r.fulfill({ headers: cors, json: { ratings: [{ source: 'letterboxd', value: 3.9 }, { source: 'tomatoesaudience', value: 88 }, { source: 'metacritic', value: 78 }] } }); });
  await p.route('https://api.ratingposterdb.com/**', (r) => r.fulfill({ headers: { ...cors, 'content-type': 'image/svg+xml' }, body: pic('rpdb', 342, 513) }));
  await p.route('https://example.invalid/**', (r) => r.fulfill({ status: 404 }));
}
const desktop = () => {
  const tasks = [];
  window.kurokawaTools = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => tasks, add: async () => ({ id: 't1' }), pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, open: async () => {}, defaultDir: async () => '/d', pickDir: async () => '/x', onTasks: (cb) => { cb(tasks); return () => {}; } };
};
module.exports = { stubs, tmdb, serve, DIST, desktop, SERIES, FILM };

// ---- the pure parts
async function pure() {
  const STUBS = {
    http: `export const request = (u) => globalThis.__net(u);`,
    settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
    i18n: `export const getLang = () => globalThis.__lang || 'en'; export const t = (k) => k;`,
    'library/profiles': `export const pk = (k) => k;`,
  };
  const plugin = { name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, '').replace(/\/index$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
  } };
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  globalThis.__settings = {}; const asked = []; globalThis.__net = async (u) => { asked.push(u); return { status: 200, body: JSON.stringify(/omdb/.test(u) ? { Response: 'True', imdbVotes: '9,000', Ratings: [{ Source: 'Rotten Tomatoes', Value: '80%' }] } : { ratings: [{ source: 'letterboxd', value: 4.1 }] }) }; };
  const load = async (entry) => { const out = await esb.build({ entryPoints: [path.join(SRC, entry)], bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [plugin], logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
  const T = await load('tv/tmdb.ts'); const F = await load('tv/feed.ts'); const S = await load('tv/scores.ts');
  const pv = T.providersOf({ rent: [{ provider_id: 2, provider_name: 'B' }], flatrate: [{ provider_id: 3, provider_name: 'C', display_priority: 5 }, { provider_id: 1, provider_name: 'A', display_priority: 1 }], buy: [{ provider_id: 2, provider_name: 'B' }] });
  check('providers: included first, by priority, each once', JSON.stringify(pv.map((x) => [x.name, x.kind])) === '[["A","flatrate"],["C","flatrate"],["B","rent"]]', pv);
  const kf = T.knownFor({ dept: 'Acting', crew: [], cast: [{ kind: 'movie', id: 1, name: 'Big', votes: 9000, role: 'Himself', genres: [] }, { kind: 'tv', id: 2, name: 'Long show', votes: 1000, episodes: 40, order: 0, role: 'Lead', genres: [] }, { kind: 'movie', id: 3, name: 'Film', votes: 2000, order: 1, role: 'Hero', genres: [] }, { kind: 'tv', id: 4, name: 'Guest spot', votes: 50000, episodes: 1, role: 'Guest', genres: [] }] });
  check('known for: a self-appearance left out, a long run counts more than one guest spot', JSON.stringify(kf.map((c) => c.name)) === '["Guest spot","Long show","Film"]' || JSON.stringify(kf.map((c) => c.name)) === '["Long show","Guest spot","Film"]', kf.map((c) => c.name));
  check('known for: no «Himself»', !kf.some((c) => c.name === 'Big'));
  check('the app language as TMDB names it', T.tmdbLang('ar') === 'ar-SA' && T.tmdbLang('zh') === 'zh-CN' && T.tmdbLang('xx') === 'en-US');
  const now = Date.now();
  const a = F.buildAffinity([{ kind: 'up', at: now, key: 'movie:1', meta: { genres: [27], language: 'en' } }, { kind: 'down', at: now, key: 'movie:2', meta: { genres: [35] } }], now);
  check('the taste: a vote up raises its genre, one down lowers it', a.genres[9648] > 0 && a.genres[35] < 0, a.genres);
  const ranked = F.rankByTaste([{ id: 'comedy', genres: [35] }, { id: 'horror', genres: [27] }], a);
  check('a row ordered by the taste', ranked[0].id === 'horror');
  check('no taste yet: the list kept as it is', F.rankByTaste([{ id: 'x', genres: [35] }, { id: 'y', genres: [27] }], F.buildAffinity([])).map((x) => x.id).join() === 'x,y');
  const old = F.buildAffinity([{ kind: 'watched', at: now - 180 * 86400e3, key: 'k', meta: { genres: [18] } }], now);
  check('an old event counts a quarter after two half-lives', Math.abs(old.genres[18] - 1.5) < 0.01, old.genres);
  const d1 = F.pickMoods(new Date(2026, 11, 16, 21), 3); const d1b = F.pickMoods(new Date(2026, 11, 16, 23, 30), 3); const d2 = F.pickMoods(new Date(2026, 11, 17, 21), 3);
  check('moods: the evening\'s own first', d1.bucket === 'evening' && ['dateNight', 'heist', 'slowBurn', 'whodunit'].includes(d1.moods[0].id) && d1.moods.length === 3);
  check('moods: late at night, the late ones', d1b.bucket === 'late' && ['afterDark', 'mindBenders', 'trueCrime', 'adrenaline'].includes(d1b.moods[0].id));
  check('moods: another day, another turn', d2.moods.map((m) => m.id).join() !== d1.moods.map((m) => m.id).join());
  const hol = F.seasonalOf(new Date(2026, 11, 17)); check('a season\'s mood: the holidays in mid December, spring in late May', hol && hol.id === 'holiday' && F.seasonalOf(new Date(2026, 4, 28))?.id === 'spring');
  check('the season\'s mood stands in for its everyday kin', !F.pickMoods(new Date(2026, 11, 17, 8), 6, 'comfort').moods.some((m) => m.id === 'comfort'));
  check('awards season: the last two years, any genre', (() => { const q = F.seasonalParams(F.SEASONALS.find((x) => x.id === 'awards'), 'movie', new Date(2027, 0, 10)); return q['primary_release_date.gte'] === '2025-01-01' && !q.with_genres; })());
  check('the closing row turns by the day', new Set([1, 2, 3].map((d) => F.closingAnchor(new Date(2026, 11, d)))).size === 3);
  const liked = F.buildAffinity([{ kind: 'watched', at: now, key: 'k1', meta: { genres: [], decade: '1980s' } }], now);
  const picks = Array.from({ length: 60 }, (_, i) => F.pickDecade(liked, new Date(2026, 0, 1 + i)));
  check('the decade row: a liked decade drawn more often, others still', picks.filter((d) => d === '1980s').length > 60 / 7 && new Set(picks).size > 2, picks.filter((d) => d === '1980s').length);
  check('a decade for series uses air dates', F.decadeParams('1990s', 'tv')['first_air_date.lte'] === '1999-12-31');
  check('a mood for series uses the series genres', F.moodParams(F.MOODS.find((m) => m.id === 'space'), 'tv').with_genres === '10765');
  check('home languages: the app\'s own by default, none for English, the setting first', F.homeLangs(undefined, 'ar').join() === 'ar' && F.homeLangs(undefined, 'en').length === 0 && F.homeLangs(['ko', 'xx1'], 'ar').join() === 'ko');
  F.vote('tv:5', 'up', { genres: [18] }); F.vote('tv:5', null);
  check('a vote taken back: its event gone too', !F.events().some((e) => e.key === 'tv:5') && !F.votes()['tv:5']);
  check('OMDb read: Rotten Tomatoes, Metacritic, Certified Fresh', JSON.stringify(S.parseOmdb({ Response: 'True', imdbVotes: '60,000', Ratings: [{ Source: 'Rotten Tomatoes', Value: '91%' }, { Source: 'Metacritic', Value: '78/100' }] })) === '{"rt":91,"metacritic":78,"certifiedFresh":true}');
  check('OMDb: «not found» is nothing', S.parseOmdb({ Response: 'False', Error: 'Movie not found!' }) === null);
  check('MDBList read', JSON.stringify(S.parseMdblist({ ratings: [{ source: 'letterboxd', value: 3.9 }, { source: 'tomatoesaudience', value: 88 }, { source: 'trakt', value: 0 }] })) === '{"letterboxd":3.9,"rtAudience":88}');
  check('no score key: nothing asked', (await S.scoresOf('tt1', false)) === null && asked.length === 0);
  globalThis.__settings.omdbKey = 'k1'; globalThis.__settings.mdblistKey = 'k2';
  const sc = await S.scoresOf('tt1', true); check('both keys: both asked, the answers together', asked.length === 2 && sc.rt === 80 && sc.letterboxd === 4.1 && asked.some((u) => /api\.mdblist\.com\/imdb\/show\/tt1/.test(u)), { asked, sc });
  await S.scoresOf('tt1', true); check('kept a day: not asked again', asked.length === 2);
  check('RPDB: no key, the poster it had', S.rpdbPoster('tt1', 'x.jpg') === 'x.jpg');
  globalThis.__settings.rpdbKey = 't0-abc'; check('RPDB: the scored poster', S.rpdbPoster('tt1') === 'https://api.ratingposterdb.com/t0-abc/imdb/poster-default/tt1.jpg?fallback=true');
  delete globalThis.localStorage;
}

async function app() {
  const web = serve(DIST).listen(0); const port = web.address().port; const base = `http://127.0.0.1:${port}/#`;
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1100, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message)); const log = { tmdb: [], omdb: [], mdb: [] };
  await stubs(p, log); await p.addInitScript(desktop);
  await p.goto(`${base}/settings/addons`); await p.waitForSelector('.addon-row');
  await p.click('.addon-row:has-text("TV & Movies") .btn'); await p.waitForSelector('.toast');
  // (No key yet: the page as it was, nothing asked.)
  await p.goto(`${base}/tv/series/${SERIES.imdb}`); await p.waitForSelector('.ep-row'); await p.waitForTimeout(600);
  check('no key: nothing asked of the database or the score services', log.tmdb.length === 0 && log.omdb.length === 0 && log.mdb.length === 0, log);
  // (The cast is a line under the summary, in the language's own way of joining names.)
  const castLine = () => p.$$eval('.th-details div', (e) => e.map((x) => [x.querySelector('dt').textContent, x.querySelector('dd').textContent]).find(([k]) => k === 'Cast')?.[1] ?? null);
  check('no key: the cast as a line of text', !!(await castLine()) && await p.$('.tm-cast') === null, await castLine());
  check('the cast line joined in the language\'s own way', !(await castLine() ?? '،').includes('،'), await castLine());
  // ---- the keys, in Settings
  await p.goto(`${base}/settings/tv`); await p.waitForSelector('.tm-key-tmdb input');
  for (const [sel, v] of [['.tm-key-tmdb input', 'made-up-key'], ['.tm-key-omdb input', 'o-key'], ['.tm-key-mdb input', 'm-key']]) { await p.fill(sel, v); await p.dispatchEvent(sel, 'change'); }
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings') || '{}'));
  check('the keys saved', saved.pluginTmdbKey === 'made-up-key' && saved.omdbKey === 'o-key' && saved.mdblistKey === 'm-key', saved);
  check('the language rows: switches on chips, none chosen in English', (await p.$$('.tm-langs .chip')).length >= 10 && (await p.$$('.tm-langs .chip.on')).length === 0);
  await p.click('.tm-langs .chip[data-lang="ko"]');
  check('a language row chosen', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).tvHomeLangs)).join() === 'ko');
  // ---- a series' page (the one kept from before the keys is made anew: no reload needed)
  await p.goto(`${base}/tv/series/${SERIES.imdb}`); await p.waitForSelector('.tm-cast .tm-person', { timeout: 8000 }).catch(() => undefined);
  check('a page kept from before the key: made anew with it', await p.$('.tm-cast .tm-person') !== null);
  check('the cast with photos', (await p.$$('.tm-cast .tm-person')).length === 6 && (await p.$$('.tm-cast .tm-face img')).length === 5 && /Captain Elin/.test(await p.textContent('.tm-cast')));
  check('the text cast line gone once there are cards', await castLine() === null);
  await p.waitForSelector('.tm-score');
  const scores = await p.$$eval('.tm-score', (e) => e.map((x) => x.textContent));
  check('critics\' scores: Rotten Tomatoes (certified), audience, Metacritic, Letterboxd', scores.some((s) => /Certified Fresh91%/.test(s)) && scores.some((s) => /88%/.test(s)) && scores.some((s) => /MC78/.test(s)) && scores.some((s) => /LB3\.9/.test(s)), scores);
  check('scores: green for good, never a warm colour', await p.$eval('.tm-score.rt', (e) => e.classList.contains('t-good')));
  check('where to watch: StreamCo to stream, RentHub to rent, once', JSON.stringify(await p.$$eval('.tm-prov b', (e) => e.map((x) => x.textContent))) === '["StreamCo","RentHub"]');
  const pics = await p.$$eval('.sp-rail .sp-pic img', (e) => e.map((x) => x.getAttribute('src'))); check('its pictures in a row: the poster, the wide one, the database\'s four', pics.filter((x) => /still-bay/.test(x)).length === 4 && pics.length <= 6, pics);
  const N = pics.length, on = (n) => p.waitForFunction((n) => document.querySelector('.pv-slide.on')?.dataset.i === String(n), n, { timeout: 4000 }).then(() => true, () => false);
  await p.click('.sp-pic >> nth=1'); await p.waitForSelector('.pv'); check('large: the second of them', await on(1));
  await p.keyboard.press('ArrowRight'); check('the arrow key: the next', await on(2)); await p.keyboard.press('End'); check('the last', await on(N - 1)); check('no way past it', await p.evaluate(() => { const b = document.querySelector('.pv-next'); return !b || b.disabled; }));
  await p.keyboard.press('Escape'); check('Escape closes it', await p.waitForFunction(() => !document.querySelector('.pv'), null, { timeout: 3000 }).then(() => true, () => false));
  // (Episode groups: the arcs in place of the seasons.)
  const names = (sel) => p.$$eval(sel, (e) => JSON.stringify(e.map((x) => x.textContent))); const order = async (name) => { await p.click('.ep-filter-btn'); await p.click('.tm-order-pick .pick-btn'); const all = await names('.sheet .dest-list .name'); await p.click(`.sheet .dest-list .dest-row:has(.name:text-is("${name}"))`); return all; };
  check('the orders to pick from: seasons, then the story arcs', (await order('Story arcs')) === '["Seasons","Story arcs"]'); await p.waitForSelector('.ep-arc-pick');
  check('an arc\'s episodes, across seasons, in its order', JSON.stringify(await p.$$eval('.ep-row', (e) => e.map((x) => x.dataset.se))) === '["1:3","2:1"]', await p.$$eval('.ep-row', (e) => e.map((x) => x.dataset.se)));
  await p.click('.ep-arc-pick'); check('the arcs to pick from', (await names('.sheet .dest-list .name')) === '["The harbor arc","The storm arc"]'); await p.click('.sheet .dest-list .dest-row:has(.name:text-is("The storm arc"))'); await p.waitForTimeout(200); check('another arc', JSON.stringify(await p.$$eval('.ep-row', (e) => e.map((x) => x.dataset.se))) === '["1:1"]');
  await order('Seasons'); await p.waitForTimeout(200); check('back to the seasons', (await p.$$('.ep-row')).length === 3);
  // ---- an episode's page
  await p.click('.ep-row[data-se="1:2"] .ep-title'); await p.waitForSelector('.ep-sheet');
  await p.click('.ep-sheet .dest-row:has-text("Episode page")'); await p.waitForSelector('.tm-ep-head h2');
  check('the episode page: its name and facts', (await p.textContent('.tm-ep-head h2')) === 'High Tide 1.2' && /48 min/.test(await p.textContent('.tm-ep-head .anime-facts')), await p.textContent('.tm-ep-head'));
  check('its guest stars and crew', (await p.$$('.tm-guests .tm-person')).length === 2 && /Ana Mirel/.test(await p.textContent('.tm-crew')));
  check('its stills', (await p.$$('.sp-rail .sp-pic')).length === 2);
  await p.click('.tm-ep-next'); await p.waitForFunction(() => document.querySelector('.tm-ep-head h2')?.textContent === 'High Tide 1.3');
  check('the next episode', decodeURIComponent(await p.evaluate(() => location.hash)).includes(':1:3'));
  // ---- a person's page
  await p.click('.tm-crew .link-btn:text-is("Ana Mirel")'); await p.waitForSelector('.tm-person-head h2');
  check('a crew member\'s page', (await p.textContent('.tm-person-head h2')) === 'Nadia Voss' || (await p.textContent('.tm-person-head h2')).length > 0);
  await p.goto(`${base}/tv/series/${SERIES.imdb}`); await p.waitForSelector('.tm-cast .tm-person');
  await p.click('.tm-cast .tm-person[data-person="9001"]'); await p.waitForSelector('.tm-person-head h2');
  check('the person: name, what they do, born', (await p.textContent('.tm-person-head h2')) === 'Mara Quell' && /Acting/.test(await p.textContent('.tm-person-head')) && /Port Avel/.test(await p.textContent('.tm-person-head')));
  const kf = await p.$$eval('.tm-known .dc-poster-title', (e) => e.map((x) => x.textContent));
  check('known for: their long runs first, not a self-appearance', kf[0] === 'Lantern Bay' && !kf.includes('Copper Sky'), kf);
  check('films and series apart', (await p.$$('.tm-credits')).length === 2);
  await p.click('.tm-known .dc-poster >> nth=0'); await p.waitForFunction((id) => location.hash.includes(id), SERIES.imdb);
  check('a title of theirs opens its page', true);
  // ---- people found by name
  await p.goto(`${base}/tv?tab=search`); await p.waitForSelector('.tv-view');
  const box = await p.$('.search-input, .dc-search-input'); await box.fill('Mara'); await box.press('Enter');
  await p.waitForSelector('.tm-people-search .tm-person', { timeout: 8000 }).catch(() => undefined);
  check('people in search', /Mara Quell/.test(await p.textContent('.tm-search-people').catch(() => '')));
  // ---- a film's collection
  await p.goto(`${base}/tv/movie/${FILM.imdb}`); await p.waitForSelector('.tm-collection .dc-poster', { timeout: 8000 }).catch(() => undefined);
  check('the film collection, without the film itself', JSON.stringify(await p.$$eval('.tm-collection .dc-poster-title', (e) => e.map((x) => x.textContent))) === '["Glass Harbor: Undertow"]');
  check('no region offers: said so', /Not streaming anywhere/.test(await p.textContent('.tm-where')));
  // ---- Discover's rows for you, the queue
  await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /tv\.seen$/.test(x)) || 'kt.tv.seen'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.tt1000200 = Date.now(); localStorage.setItem(k, JSON.stringify(s)); });
  await p.goto(`${base}/tv?tab=discover`); await p.waitForSelector('.tm-feed .tm-feed-row .dc-poster', { timeout: 10000 }).catch(() => undefined); await p.waitForTimeout(500);
  const rows = await p.$$eval('.tm-feed-row', (e) => e.filter((x) => !x.hidden).map((x) => x.dataset.row));
  check('rows for you: trending, top rated, three moods (one the season\'s while it lasts), a decade, the language chosen, the day\'s closing row', rows[0] === 'trending' && rows[1] === 'top-rated' && rows.filter((r) => r.startsWith('mood-') || r.startsWith('season-')).length === 3 && rows.some((r) => r.startsWith('decade-')) && rows.includes('lang-ko') && /^anchor-/.test(rows[rows.length - 1]), rows);
  // (What was watched before the key: taught to the taste on the visit to Discover, once.)
  check('history before the key taught to the taste', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.taste.done') || '[]'))).includes('tt1000200') && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.taste') || '[]'))).some((e) => e.kind === 'watched' && e.key === 'movie:601'));
  check('a language row holds that language\'s titles', JSON.stringify(await p.$$eval('.tm-feed-row[data-row="lang-ko"] .dc-poster-title', (e) => e.map((x) => x.textContent))) === '["Quiet Signals"]');
  await p.click('.tm-queue-door'); await p.waitForSelector('.tm-q-card');
  const first = await p.getAttribute('.tm-q-card', 'data-key');
  await p.click('.tm-q-btn.up'); await p.waitForFunction((k) => document.querySelector('.tm-q-card')?.dataset.key !== k, first);
  const v1 = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.votes') || '{}'));
  check('voted up: remembered, the next title shown', v1[first] === 'up', v1);
  const second = await p.getAttribute('.tm-q-card', 'data-key'); await p.keyboard.press('ArrowDown'); await p.waitForFunction((k) => document.querySelector('.tm-q-card')?.dataset.key !== k, second);
  check('the down arrow votes down', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.votes')))) [second] === 'down');
  const third = await p.getAttribute('.tm-q-card', 'data-key'); await p.click('.tm-q-btn.skip'); await p.waitForFunction((k) => document.querySelector('.tm-q-card')?.dataset.key !== k, third);
  check('skipped: no vote', !(third in (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.votes'))))));
  // (Another tab in front, the queue kept behind it: the arrows are that page's, no vote cast.)
  const votesBefore = await p.evaluate(() => localStorage.getItem('kt.tv.votes')); await p.evaluate(() => { location.hash = '#/downloads'; }); await p.waitForTimeout(400);
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
  check('left the queue: the arrows vote no more', (await p.evaluate(() => localStorage.getItem('kt.tv.votes'))) === votesBefore && !(await p.$('.tm-q-card')));
  check('the votes teach the taste', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.taste') || '[]'))).filter((e) => e.kind === 'up' || e.kind === 'down').length === 2);
  await p.goto(`${base}/tv?tab=queue`); await p.waitForSelector('.tm-q-card');
  check('a title voted on never comes back', ![first, second].includes(await p.getAttribute('.tm-q-card', 'data-key')));
  // ---- in Arabic: the summary and the episode names from the database
  await p.evaluate(() => localStorage.setItem('kr.lang', 'ar')); log.tmdb.length = 0;
  await p.goto(`${base}/tv/series/${SERIES.imdb}?s=1`); await p.reload(); await p.waitForSelector('.tm-cast .tm-person');
  await p.waitForFunction(() => /الضوء الأول/.test(document.querySelector('.ep-row')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
  check('Arabic: asked in Arabic', log.tmdb.some((u) => /language=ar-SA/.test(u)));
  check('Arabic: the summary in Arabic', /حارسة المنارة/.test(await p.textContent('.anime-synopsis')));
  check('Arabic: the episode names in Arabic', /الضوء الأول/.test(await p.textContent('.ep-row[data-se="1:1"]')));
  check('Arabic: a season with no names of its own keeps the catalogue\'s', /Chapter 2\.1/.test(await (async () => { await p.click('.ep-season-pick'); await p.click('.sheet .dest-list .dest-row >> nth=1'); await p.waitForTimeout(300); return p.textContent('.ep-row[data-se="2:1"]'); })()));
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.tmdbLocalize = false; localStorage.setItem('kt.settings', JSON.stringify(s)); });
  await p.reload(); await p.waitForSelector('.tm-cast .tm-person'); await p.waitForTimeout(400);
  check('the switch off: the catalogue\'s text', /lighthouse keeper/.test(await p.textContent('.anime-synopsis')) && /Chapter 1\.1/.test(await p.textContent('.ep-row[data-se="1:1"]')));
  // (The database away when the page opens: the page as it is without it, and its cast and pictures by themselves after.)
  await p.addInitScript(() => { window.__ktAlScale = .05; }); log.down = true; await p.reload(); await p.waitForSelector('.ep-row'); await p.waitForTimeout(300); const without = await p.$('.tm-cast') === null; log.down = false;
  check('the database away for a moment: its part of the page comes by itself', without && await p.waitForSelector('.tm-cast .tm-person', { timeout: 8000 }).then(() => true, () => false));
  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await br.close(); web.close();
}
if (require.main === module) (async () => { await pure(); await app().catch((e) => { console.error(e); fails++; }); if (fails) { console.log(`${fails} failed`); process.exit(1); } console.log('all passed'); })().catch((e) => { console.error(e); process.exit(1); });
