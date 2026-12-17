// node tests/trackui.cjs [en|ar] [--shots <dir>] : Trakt and Simkl beyond the sync, walked in the app (dist/) against
// a stand-in answered here (made-up titles; the real services are never reached), computer 1258 and phone 390, dark:
//   · a film's page: the «Trakt and Simkl» card — Simkl's score, the profile's rating on each service (the 1–10
//     sheet; the rating sent), its Simkl list (the status sheet; sent), Trakt's comments (top, a spoiler hidden until
//     tapped, replies opened in place, a like, «Write a comment» — Post off until five words —, the posted one first);
//   · no application values entered: no card, and nothing asked of either service;
//   · TV & Movies → Discover: the Trakt rows (watchlist, up next, recommendations) and the Simkl rows (watching, plan
//     to watch, up next, trending) with their posters; a tap opens the title;
//   · Schedule: the profile's Trakt episode marked «Yours» and added; «Premieres» from Trakt's anticipated lists;
//   · Settings → Sync: «Bring my Trakt lists» (collections made), «My Simkl lists» (numbers, statuses with counts,
//     kinds, anime grouped by franchise);
//   · targets ≥ 48 px on the phone (40 on the computer), no yellow, amber or orange, right-to-left in Arabic.
// Shots only with --shots (TS-*.png).
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(600); await p.screenshot({ path: path.join(SHOTS, `TS-${name}.png`) }); };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-expose-headers': 'x-pagination-page-count' };
const NAMES = ['Harbor Lights', 'Paper Moons', 'The Quiet Orchard', 'Glass Rivers', 'North of Nowhere', 'Saltwater Days', 'Lantern Street', 'Velvet Static', 'The Long Thaw', 'Copper Fields'];
const show = (i) => ({ title: NAMES[i % 10], year: 2020 + (i % 5), ids: { trakt: i, imdb: `tt90000${String(i).padStart(2, '0')}` } });
const film = (i) => ({ title: `${NAMES[(i + 3) % 10]} (Film)`, year: 2019, ids: { trakt: 100 + i, imdb: `tt80000${String(i).padStart(2, '0')}` } });
const WORDS = ['A gentle, patient story that rewards a second look.', 'The second half drags, but the ending lands beautifully and quietly.', 'Spoiler: the lighthouse keeper was the narrator all along, which reframes every scene.', 'Great score, great cast, small budget, big heart.', 'Not for everyone. I loved it anyway.'];
const cmt = (i, extra = {}) => ({ id: 500 + i, comment: WORDS[i % WORDS.length], spoiler: i === 2, review: i === 3, replies: i === 1 ? 2 : 0, likes: 40 - i * 3, created_at: `2026-11-1${i % 9}T10:00:00.000Z`, user_stats: { rating: 6 + (i % 4) }, user: { username: `viewer${i}`, name: ['Mira', 'Tomas', 'Ines', 'Kofi', 'Yuna'][i % 5] }, ...extra });
const today = new Date(); today.setHours(0, 0, 0, 0); const inDays = (d, h = 20) => new Date(today.getTime() + d * 86400_000 + h * 3600_000).toISOString();

function stub() {
  const seen = []; const S = { posted: [], rated: [], listed: [] };
  const handle = (u, method, body) => {
    const p = u.pathname; const host = u.host; seen.push({ host, method, p, body });
    if (host === 'api.trakt.tv') {
      if (/^\/(movies|shows)\/tt\d+\/comments\/(likes|newest|oldest)$/.test(p)) return [200, [S.posted[0], ...Array.from({ length: 5 }, (_, i) => cmt(i))].filter(Boolean), { 'x-pagination-page-count': '2' }];
      if (/^\/comments\/501\/replies$/.test(p)) return [200, [cmt(7, { comment: 'Agreed, the ending made the whole thing click.' }), cmt(8, { comment: 'I fell asleep in the middle, will try again.' })]];
      if (/^\/comments\/\d+\/like$/.test(p)) return [204, ''];
      if (p === '/comments' && method === 'POST') { const c = cmt(9, { id: 900, comment: body.comment, spoiler: body.spoiler, user: { username: 'me-made-up', name: 'Me' }, likes: 0 }); S.posted.unshift(c); return [201, c]; }
      if (/^\/sync\/ratings\/(movies|shows)$/.test(p)) return [200, [{ rating: 8, movie: film(1) }]];
      if (/^\/sync\/ratings(\/remove)?$/.test(p)) { S.rated.push(body); return [201, {}]; }
      if (/^\/recommendations\/movies$/.test(p)) return [200, Array.from({ length: 8 }, (_, i) => film(i + 10))];
      if (/^\/recommendations\/shows$/.test(p)) return [200, Array.from({ length: 8 }, (_, i) => show(i + 10))];
      if (p === '/sync/watchlist/movies') return [200, Array.from({ length: 3 }, (_, i) => ({ listed_at: `2026-10-0${i + 1}T00:00:00Z`, movie: film(i + 20) }))];
      if (p === '/sync/watchlist/shows') return [200, Array.from({ length: 3 }, (_, i) => ({ listed_at: `2026-11-0${i + 1}T00:00:00Z`, show: show(i + 20) }))];
      if (/^\/calendars\/my\/shows\//.test(p)) return [200, [{ first_aired: inDays(1), episode: { season: 3, number: 4, title: 'The Tide Table' }, show: show(1) }, { first_aired: inDays(2), episode: { season: 1, number: 8, title: 'Ferry at Dawn' }, show: show(2) }]];
      if (p === '/shows/anticipated') return [200, [{ show: { ...show(30), first_aired: inDays(5) } }, { show: { ...show(31), first_aired: inDays(12) } }]];
      if (p === '/movies/anticipated') return [200, [{ movie: { ...film(30), released: inDays(8).slice(0, 10) } }]];
      if (p === '/users/me/lists') return [200, [{ name: 'Rainy Sundays', item_count: 2, ids: { trakt: 71 } }]];
      if (p === '/users/me/lists/71/items') return [200, [{ type: 'movie', movie: film(1) }, { type: 'show', show: show(2) }]];
    }
    if (host === 'api.simkl.com') {
      if (p === '/ratings') return [200, { simkl: { rating: 7.84, votes: 2310 } }];
      if (p === '/sync/all-items/') return [200, {
        movies: [{ status: 'completed', user_rating: 9, movie: film(1) }, { status: 'plantowatch', movie: film(2) }, { status: 'plantowatch', movie: film(3) }],
        shows: [{ status: 'watching', watched_episodes_count: 7, total_episodes_count: 20, last_watched_at: '2026-12-01T00:00:00Z', show: { ...show(1), ids: { ...show(1).ids, simkl: 3001 } } }, { status: 'watching', watched_episodes_count: 2, show: show(4) }, { status: 'hold', show: show(5) }, { status: 'dropped', show: show(6) }, { status: 'completed', watched_episodes_count: 30, show: show(7) }],
        anime: [{ status: 'watching', watched_episodes_count: 3, total_episodes_count: 12, show: { title: 'Starfall Academy', year: 2024, ids: { simkl: 4001, mal: 70001, anilist: 80001 } } }, { status: 'watching', watched_episodes_count: 1, show: { title: 'Starfall Academy Season 2', year: 2025, ids: { simkl: 4002, mal: 70002 } } }, { status: 'completed', watched_episodes_count: 12, show: { title: 'Moonlit Bakery', year: 2023, ids: { simkl: 4005, mal: 70005, anilist: 80005 } } }],
      }];
      if (/^\/sync\/(add-to-list|history\/remove|ratings|ratings\/remove|history)$/.test(p)) { S.listed.push({ p, body }); return [201, {}]; }
    }
    if (host === 'data.simkl.in') {
      if (/trending/.test(p)) return [200, { tv: Array.from({ length: 4 }, (_, i) => ({ title: NAMES[(i + 5) % 10], ids: { simkl_id: 10 + i, imdb: `tt91000${i}0` } })), movies: Array.from({ length: 4 }, (_, i) => ({ title: `${NAMES[i]} (Film)`, ids: { simkl_id: 20 + i, imdb: `tt81000${i}0` } })), anime: [] }];
      if (/calendar\/v2\/tv/.test(p)) return [200, { calendar: [{ simkl_id: 3001, date: inDays(3), episode: { season: 3, episode: 5 } }], metadata: { 3001: { title: NAMES[1], ids: { imdb: 'tt9000001' } } } }];
      if (/calendar\/v2\/anime/.test(p)) return [200, { calendar: [], metadata: {} }];
      if (/calendar\/v2\/movie_release/.test(p)) return [200, { calendar: [{ simkl_id: 5001, date: inDays(20) }], metadata: { 5001: { title: 'Lantern Street (Film)', ids: { imdb: 'tt8300001' } } } }];
    }
    if (host === 'api.tvmaze.com') {
      const d = u.searchParams.get('date'); const base = Date.parse(`${d}T00:00:00Z`);
      if (!u.pathname.endsWith('/web') || d !== today.toISOString().slice(0, 10)) return [200, []];
      return [200, [0, 1, 2].map((i) => ({ id: 7000 + i, season: 1, number: i + 1, name: `Chapter ${i + 1}`, airstamp: new Date(base + (20 + i) * 3600_000).toISOString(), _embedded: { show: { id: 60 + i, name: NAMES[(i + 6) % 10], image: null, externals: { imdb: `tt95000${i}0` }, webChannel: { name: 'Made-up Stream' } } } }))];
    }
    return [404, {}];
  };
  return { seen, S, handle };
}

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const open = async (o) => {
    const st = stub();
    const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark' } });
    const reply = (r) => { const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS, body: '' }); let b = null; try { b = q.postData() ? JSON.parse(q.postData()) : null; } catch { b = null; } const [s, j, hd = {}] = st.handle(new URL(q.url()), q.method(), b); return r.fulfill({ status: s, headers: { ...CORS, 'content-type': 'application/json', ...hd }, body: typeof j === 'string' ? j : JSON.stringify(j) }); };
    for (const host of ['api.trakt.tv', 'api.simkl.com', 'data.simkl.in', 'api.tvmaze.com']) await ctx.route(`https://${host}/**`, reply);
    // (One anime, the one Simkl lists as Watching with three episodes seen; AniList has no entry for it.)
    await ctx.route('https://graphql.anilist.co/**', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS, body: '' }); const q = JSON.parse(r.request().postData() || '{}').query || '';
      const m = { id: 80001, idMal: 70001, title: { romaji: 'Starfall Academy', english: 'Starfall Academy', native: null, userPreferred: 'Starfall Academy' }, synonyms: [], coverImage: { large: 'https://img.example/poster/3.png', extraLarge: 'https://img.example/poster/3.png', color: '#446688' }, bannerImage: 'https://img.example/bg/3.png', format: 'TV', status: 'FINISHED', episodes: 12, season: 'FALL', seasonYear: 2024, startDate: { year: 2024 }, genres: ['Drama'], averageScore: 78, popularity: 1000, isAdult: false, siteUrl: 'https://anilist.co/anime/80001', nextAiringEpisode: null, mediaListEntry: null, description: 'A made-up school in the clouds.', duration: 24, studios: { nodes: [] }, relations: { edges: [] }, links: [], streamingEpisodes: [], airingSchedule: { nodes: [] } };
      return r.fulfill({ headers: CORS, json: { data: /Media\(id/.test(q) ? { Media: m } : { Page: { pageInfo: { hasNextPage: false }, media: [m] }, MediaListCollection: { lists: [] } } } }); });
    await ctx.route('https://images.metahub.space/**', (r) => { const n = parseInt(r.request().url().replace(/\D/g, '').slice(-2), 10) || 0; return r.fulfill({ headers: CORS, contentType: 'image/png', body: F.backdrop(n % 7 + 2) }); });
    await ctx.route('https://simkl.in/**', (r) => r.fulfill({ headers: CORS, contentType: 'image/png', body: F.backdrop(4) }));
    await ctx.route('https://v3-cinemeta.strem.io/**', (r) => { const id = /(tt\d+)/.exec(r.request().url())?.[1] ?? 'tt8000001'; const movie = r.request().url().includes('/movie/'); return r.fulfill({ headers: CORS, json: { meta: { id, imdb_id: id, type: movie ? 'movie' : 'series', name: movie ? 'Paper Moons (Film)' : NAMES[1], poster: 'https://img.example/poster/2.png', background: 'https://img.example/bg/2.png', description: 'A made-up story of a small harbour town and the people who keep its lights on through one long winter.', releaseInfo: '2019', imdbRating: '7.4', genres: ['Drama', 'Mystery'], runtime: '1h 52min', videos: movie ? [] : [{ id: `${id}:1:1`, season: 1, episode: 1, name: 'Pilot', released: '2020-01-01T00:00:00Z' }] } } }); });
    if (o.creds !== false) await ctx.addInitScript(() => {
      localStorage.setItem('kt.sync.secret.trakt', JSON.stringify({ id: ['tcid', 'fake', '51'].join('-'), secret: ['tsec', 'fake', '52'].join('-') })); localStorage.setItem('kt.sync.secret.simkl', JSON.stringify({ id: ['scid', 'fake', '53'].join('-'), secret: '' }));
      if (!localStorage.getItem('kt.sync.trakt.p1.token')) { localStorage.setItem('kt.sync.trakt.p1.token', JSON.stringify({ access: ['tok', 'fake', '61'].join('-'), name: 'me-made-up', at: Date.now() })); localStorage.setItem('kt.sync.simkl.p1.token', JSON.stringify({ access: ['tok', 'fake', '62'].join('-'), name: 'me', at: Date.now() })); }
    });
    return { ctx, p, st };
  };
  const targets = (p, root, min) => p.evaluate(([root, min]) => [...document.querySelectorAll(`${root} button, ${root} .switch-row`)].filter((e) => e.offsetParent !== null && !e.closest('.dc-row')).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < min - 0.5), [root, min]);
  const warm = (p, root) => p.evaluate((root) => [...document.querySelectorAll(`${root}, ${root} *`)].filter((e) => e.offsetParent !== null).flatMap((e) => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.color].map((c) => ({ c, t: e.className })); }).filter(({ c }) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(c); if (!m || (m[4] !== undefined && Number(m[4]) < 0.05)) return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hue; if (mx === r) hue = ((g - b) / (mx - mn)) * 60; else if (mx === g) hue = (2 + (b - r) / (mx - mn)) * 60; else hue = (4 + (r - g) / (mx - mn)) * 60; if (hue < 0) hue += 360; return hue >= 20 && hue <= 65; }), root);

  // ---- no application values: no card, nothing asked
  {
    const { ctx, p, st } = await open({ pc: true, w: 1258, h: 860, lang: 'en', creds: false });
    await p.goto(`${base}#/tv/movie/tt8000001`); await p.waitForSelector('.tv-entry .anime-head'); await p.waitForTimeout(800);
    ok('no application values: no Trakt and Simkl card, nothing asked of either service', !(await p.$('.trk-card')) && !st.seen.some((x) => /trakt|simkl/.test(x.host)), st.seen.map((x) => x.host));
    await ctx.close();
  }
  for (const lang of LANGS) {
    for (const form of ['pc', 'phone']) {
      const pc = form === 'pc'; const tag = `${lang} ${pc ? 'pc1258' : 'p390'}`; const min = pc ? 40 : 48; const sfx = `${pc ? 'pc' : 'phone'}-${lang}`; const full = lang === 'en';
      const { ctx, p, st } = await open({ pc, w: pc ? 1258 : 390, h: pc ? 860 : 844, lang, dpr: SHOTS ? 2 : 1 });
      // ================= the film's page
      await p.goto(`${base}#/tv/movie/tt8000001`); await p.waitForSelector('.trk-card'); await p.$eval('.trk-card', (e) => e.scrollIntoView({ block: 'start' }));
      await p.waitForSelector('.trk-card .trk-comment'); await p.waitForSelector('.trk-score'); await p.waitForTimeout(400);
      ok(`${tag}: Simkl's score with its votes`, /7[.,٫]8|٧٫٨/.test(await p.textContent('.trk-score')), await p.textContent('.trk-score'));
      ok(`${tag}: the profile's Trakt rating shown on its button`, /8|٨/.test(await p.textContent('.trk-rate-trakt')) && (await p.$eval('.trk-rate-trakt', (b) => b.classList.contains('on'))), await p.textContent('.trk-rate-trakt'));
      ok(`${tag}: the Simkl list: Completed`, (await p.textContent('.trk-status')).includes(lang === 'en' ? 'Completed' : 'أكملته'), await p.textContent('.trk-status'));
      ok(`${tag}: comments: five, the spoiler hidden, a review marked`, (await p.$$('.trk-comment')).length === 5 && (await p.$$('.trk-spoil')).length === 1 && !!(await p.$('.trk-review')) && !!(await p.$('.trk-more:not([hidden])')));
      ok(`${tag}: right-to-left as the language`, (await p.evaluate(() => getComputedStyle(document.querySelector('.trk-card')).direction)) === (lang === 'ar' ? 'rtl' : 'ltr'));
      ok(`${tag}: card targets ≥ ${min} px`, (await targets(p, '.trk-card', min)).length === 0, await targets(p, '.trk-card', min));
      ok(`${tag}: no yellow, amber or orange`, (await warm(p, '.trk-card')).length === 0, await warm(p, '.trk-card'));
      await shot(p, `title-${sfx}`);
      if (full) {
        await p.click('.trk-sort [data-sort=oldest]'); await p.waitForFunction(() => document.querySelectorAll('.trk-comment').length === 5);
        ok(`${tag}: sorts Top, Newest and Oldest; Oldest asked of Trakt`, (await p.$$('.trk-sort .chip')).length === 3 && st.seen.some((x) => /\/comments\/oldest$/.test(x.p)));
        await p.click('.trk-reveal'); ok(`${tag}: a tap reads the spoiler`, !(await p.$('.trk-spoil')));
        await p.click('.trk-open-replies'); await p.waitForSelector('.trk-comment.reply'); ok(`${tag}: replies opened in place`, (await p.$$('.trk-comment.reply')).length === 2);
        const before = await p.textContent('.trk-comment[data-id="500"] .trk-like');
        await p.click('.trk-comment[data-id="500"] .trk-like'); await p.waitForFunction(() => document.querySelector('.trk-comment[data-id="500"] .trk-like')?.getAttribute('aria-pressed') === 'true');
        ok(`${tag}: like: sent, counted`, st.seen.some((x) => x.method === 'POST' && x.p === '/comments/500/like') && Number(await p.textContent('.trk-comment[data-id="500"] .trk-like')) === Number(before) + 1);
        await p.click('.trk-write-btn'); await p.waitForSelector('.trk-input');
        await p.fill('.trk-input', 'Lovely, slow and warm'); ok(`${tag}: Post off below five words`, await p.$eval('.trk-post', (b) => b.disabled));
        await p.fill('.trk-input', 'Lovely, slow and warm. Recommended.'); ok(`${tag}: …on at five`, await p.$eval('.trk-post', (b) => !b.disabled));
        ok(`${tag}: the spoiler mark is a switch`, (await p.getAttribute('.trk-spoiler-sw', 'role')) === 'switch');
        await shot(p, `write-${sfx}`);
        await p.click('.trk-post'); await p.waitForSelector('.trk-comment[data-id="900"]');
        ok(`${tag}: posted: sent with the film's id, shown first, deletable`, st.S.posted.length === 1 && st.seen.find((x) => x.p === '/comments' && x.method === 'POST').body.movie.ids.imdb === 'tt8000001' && (await p.$eval('.trk-list', (l) => l.firstElementChild.dataset.id)) === '900' && !!(await p.$('.trk-comment[data-id="900"] .trk-del')));
        await p.click('.trk-rate-trakt'); await p.waitForSelector('.trk-stars'); await p.waitForTimeout(700); await shot(p, `rate-${sfx}`);
        ok(`${tag}: the 1–10 sheet, the current one marked, «Take back»`, (await p.$$('.trk-star')).length === 10 && (await p.getAttribute('.trk-star:nth-child(8)', 'aria-pressed')) === 'true' && !!(await p.$('.trk-unrate')));
        ok(`${tag}: rating targets ≥ ${min} px`, (await p.$$eval('.trk-star', (bs, min) => bs.every((b) => b.getBoundingClientRect().height >= min - 0.5), min)));
        await p.click('.trk-star:nth-child(9)'); await p.waitForFunction(() => /9/.test(document.querySelector('.trk-rate-trakt')?.textContent ?? ''));
        ok(`${tag}: rated 9: sent to Trakt`, st.S.rated.some((b) => b.movies?.[0]?.rating === 9 && b.movies[0].ids.imdb === 'tt8000001'));
        await p.click('.trk-status'); await p.waitForSelector('.trk-status-sheet [data-status=hold]'); await shot(p, `status-${sfx}`);
        await p.click('.trk-status-sheet [data-status=hold]'); await p.waitForFunction(() => /On hold/.test(document.querySelector('.trk-status')?.textContent ?? ''));
        ok(`${tag}: On hold: sent to Simkl`, st.S.listed.some((x) => x.p === '/sync/add-to-list' && x.body.movies?.[0]?.to === 'hold'));
      }
      // ================= an anime's page: Simkl's part of the card (by MAL and AniList ids), Simkl's watched episodes marked
      await p.goto(`${base}#/anime/80001`); await p.waitForSelector('.ep-row[data-ep="4"]', { timeout: 20000 }); await p.waitForSelector('.trk-card .trk-status'); await p.waitForSelector('.ep-row.sk-seen');
      ok(`${tag}: anime page: Simkl's score and the list status (Watching)`, !!(await p.$('.trk-card .trk-score')) && (await p.textContent('.trk-status')).includes(lang === 'en' ? 'Watching' : 'أشاهده'), await p.textContent('.trk-card'));
      ok(`${tag}: anime page: no Trakt comments (no IMDb id)`, !(await p.$('.trk-card .trk-comments')));
      ok(`${tag}: anime page: Simkl's three watched episodes marked seen, the fourth not`, (await p.$$eval('.ep-row.sk-seen', (rs) => rs.map((r) => r.dataset.ep))).join() === '1,2,3' && !(await p.$('.ep-row[data-ep="4"].seen')));
      ok(`${tag}: anime card targets ≥ ${min} px`, (await targets(p, '.trk-card', min)).length === 0, await targets(p, '.trk-card', min));
      await p.$eval('.trk-card', (e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80)); await shot(p, `anime-${sfx}`);
      // ================= Discover
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.trk-rail[data-row="trakt-rec-m"] .dc-poster'); await p.waitForSelector('.trk-rail[data-row="simkl-trend"] .dc-poster'); await p.waitForTimeout(600);
      const rows = await p.$$eval('.trk-rail', (rs) => rs.filter((r) => !r.hidden).map((r) => [r.dataset.row, r.querySelectorAll('.dc-poster').length]));
      ok(`${tag}: Discover: the Trakt and Simkl rows with their cards`, ['trakt-wl', 'trakt-up', 'trakt-rec-m', 'trakt-rec-s', 'simkl-watching', 'simkl-plan', 'simkl-up', 'simkl-trend'].every((k) => rows.some(([r, n]) => r === k && n > 0)), rows);
      ok(`${tag}: the anime of the Simkl rows kept to their own (Starfall Academy under Watching)`, (await p.textContent('.trk-rail[data-row="simkl-watching"]')).includes('Starfall Academy'));
      await p.$eval('.trk-rail[data-row="trakt-up"]', (e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -60)); await shot(p, `discover-${sfx}`);
      await p.click('.trk-rail[data-row="trakt-rec-s"] .dc-poster'); await p.waitForFunction(() => /#\/tv\/series\/tt9000010/.test(location.hash));
      ok(`${tag}: a tap opens the title`, true);
      // ================= Schedule
      await p.evaluate(() => localStorage.setItem('kt.tv.schedPrem', '0')); await p.evaluate(() => localStorage.setItem('kt.tv.schedMine', '1'));
      await p.goto(`${base}#/tv?tab=schedule`); await p.waitForSelector('.sched-row.mine');
      const mine = await p.$$eval('.sched-row.mine', (rs) => rs.map((r) => r.textContent));
      ok(`${tag}: the «yours» mark is a small icon`, await p.$$eval('.tv-sched-mine svg', (ss) => ss.every((x) => x.getBoundingClientRect().height <= 20)));
      ok(`${tag}: Schedule «Yours»: the Trakt and Simkl episodes added`, mine.some((x) => x.includes(NAMES[1]) && /S03E04/.test(x)) && mine.some((x) => x.includes(NAMES[2])) && mine.some((x) => /S03E05/.test(x)), mine);
      await shot(p, `schedule-${sfx}`);
      // (The release-alerts bell is a chip too and sits last; the Premieres chip is the last of the others.)
      const premChip = (await p.$$('.tv-sched-head .chip:not(.alerts-bell)')).at(-1); await premChip.click(); await p.waitForSelector('.prem-row');
      const prem = await p.$$eval('.prem-row', (rs) => rs.map((r) => r.textContent));
      ok(`${tag}: Premieres: Trakt's anticipated series and film and Simkl's film release, by date`, prem.length === 4 && prem[0].includes(NAMES[0]) && prem[1].includes('(Film)') && prem[3].includes('Lantern Street'), prem);
      await shot(p, `premieres-${sfx}`);
      // ================= Settings → Sync
      await p.goto(`${base}#/settings/sync`); await p.waitForSelector('#sync .sync-sk-lists');
      ok(`${tag}: Sync card: «Bring my Trakt lists» and «My Simkl lists»`, !!(await p.$('#sync .sync-lists')) && !!(await p.$('#sync .sync-sk-lists')));
      if (full) {
        await p.click('#sync .sync-lists'); await p.waitForFunction(() => JSON.parse(localStorage.getItem('kt.collections') || localStorage.getItem('kt.library.collections') || '{}')?.lists?.some?.((c) => c.name === 'Rainy Sundays') || document.body.textContent.includes('lists brought'));
        ok(`${tag}: Trakt lists brought into Collections (said)`, await p.evaluate(() => document.body.textContent.includes('1 lists brought into Collections (2 titles added)')));
      }
      await p.click('#sync .sync-sk-lists'); await p.waitForSelector('.sk-grid .dc-poster'); await p.waitForTimeout(700);
      // (Film 1 was put On hold above: no film is being watched or completed.)
      ok(`${tag}: Simkl lists: the numbers`, full ? (await p.textContent('.sk-stats')) === '0 films · 3 series · 3 anime · 55 episodes watched' : (await p.textContent('.sk-stats')).length > 10, await p.textContent('.sk-stats'));
      const counts = await p.$$eval('.sk-status-row .chip', (cs) => cs.map((c) => [c.dataset.status, c.textContent]));
      ok(`${tag}: five statuses, each counted`, counts.length === 5 && counts[0][0] === 'watching' && /4|٤/.test(counts[0][1]), counts);
      const watching = await p.$$eval('.sk-grid .dc-poster', (cs) => cs.map((c) => c.textContent));
      ok(`${tag}: Watching: series with their progress, anime seasons under one franchise card`, watching.length === 3 && watching.some((x) => x.includes('Starfall Academy') && /2/.test(x)) && watching.some((x) => /7 \/ 20|٧ \/ ٢٠/.test(x)), watching);
      ok(`${tag}: Simkl lists targets ≥ ${min} px`, (await targets(p, '.sk-lists-sheet', min)).filter((x) => !/dc-poster|icon-btn/.test(x.c)).length === 0, await targets(p, '.sk-lists-sheet', min));
      ok(`${tag}: Simkl lists: no yellow, amber or orange`, (await warm(p, '.sk-lists-sheet')).length === 0, await warm(p, '.sk-lists-sheet'));
      await shot(p, `simkllists-${sfx}`);
      await p.click('.sk-kind-row [data-kind=anime]'); await p.click('.sk-status-row [data-status=completed]');
      ok(`${tag}: filtered: completed anime`, (await p.$$eval('.sk-grid .dc-poster', (cs) => cs.map((c) => c.textContent))).join().includes('Moonlit Bakery'));
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
