// A show's further parts (views/animeMore.ts, anime/alDetail.ts), against a stand-in AniList on loopback (made-up
// shows, characters and users; every other outside address refused — never the real sites):
//   other titles (each once, none equal to the heading) and tags by rank, spoiler tags hidden until asked, a tag
//   opening the tag search; related anime as covers (opening their page) and the manga and novels apart (opening
//   AniList, outside); characters with their voice actors named, never pictured; the list states' donut and the score
//   bars; recommendations weighed by rating (the show itself and adult works left out); discussions asked for only when
//   scrolled to, a thread's comments with replies under their comment, spoilers hidden, markup never run as HTML.
//   The page's details asked for once however often it redraws. Phone (390) and PC (1258), dark; Arabic mirrored.
// node tests/animedetail.cjs [en|ar]      KT_SHOTS=<folder> keeps the pictures elsewhere
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const lang = process.argv[2] || 'en';
const SHOTS = process.env.KT_SHOTS || path.join(__dirname, 'shots-animedetail'); fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let fails = 0; const check = (what, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra).slice(0, 400))); if (!ok) fails++; };

const calls = []; let BASE = ''; let fails9002 = 0; // (refused twice: the app asks once more by itself after five seconds before it says anything)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAYAAAA7KqwyAAAAEklEQVR42mP8z8DwnxEPYBxVSAoA0KkFE3ZgS1AAAAAASUVORK5CYII=', 'base64');
const img = (n) => `${BASE}/img/${n}.png`;
const MEDIA = (id) => ({ id, idMal: 501, title: { romaji: 'Hoshizora Kissa', english: 'Starlit Cafe', native: '星空喫茶', userPreferred: 'Starlit Cafe' }, synonyms: ['Starlight Coffee', 'starlit cafe'], coverImage: { large: img('c'), extraLarge: img('c'), color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 3, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Slice of Life'], averageScore: 77, popularity: 1000, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, nextAiringEpisode: null, mediaListEntry: null, duration: 24, description: 'A made-up show about a café under the stars.', studios: { nodes: [{ id: 1, name: 'Made-up Studio' }] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [{ relationType: 'SEQUEL', node: { id: 102, title: { userPreferred: 'Starlit Cafe 2' }, format: 'TV' } }] }, bannerImage: null, trailer: null });
const node = (id, type, format, title, rel, extra = {}) => ({ relationType: rel, node: { id, type, format, status: 'FINISHED', seasonYear: 2027, averageScore: 70, siteUrl: `https://anilist.co/${type.toLowerCase()}/${id}`, title: { userPreferred: title, romaji: title }, coverImage: { large: img(`r${id}`) }, startDate: { year: 2027 }, ...extra } });
const DETAIL = {
  id: 101, title: MEDIA(101).title, synonyms: ['Starlight Coffee', 'starlit cafe'],
  tags: [{ name: 'Cafe', rank: 60, isMediaSpoiler: false, isGeneralSpoiler: false }, { name: 'Iyashikei', rank: 92, isMediaSpoiler: false, isGeneralSpoiler: false }, { name: 'Secret Twin', rank: 40, isMediaSpoiler: true, isGeneralSpoiler: false }],
  stats: { statusDistribution: [{ status: 'COMPLETED', amount: 1200 }, { status: 'CURRENT', amount: 300 }, { status: 'PLANNING', amount: 500 }, { status: 'DROPPED', amount: 0 }], scoreDistribution: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((s, i) => ({ score: s, amount: i * 10 + 1 })) },
  relations: { edges: [node(103, 'ANIME', 'MOVIE', 'Starlit Cafe Movie', 'SIDE_STORY'), node(102, 'ANIME', 'TV', 'Starlit Cafe 2', 'SEQUEL', { status: 'NOT_YET_RELEASED' }), node(201, 'MANGA', 'MANGA', 'Starlit Cafe (Manga)', 'SOURCE'), node(202, 'MANGA', 'NOVEL', 'Starlit Cafe Stories', 'ADAPTATION')] },
  characters: { edges: [
    { role: 'MAIN', node: { id: 1, siteUrl: 'https://anilist.co/character/1', favourites: 2400, name: { full: 'Mira Hoshino', native: '星野ミラ' }, image: { large: img('ch1') } }, ja: [{ id: 11, name: { full: 'Aki Madeup', native: '架空アキ' } }], en: [{ id: 12, name: { full: 'Jo Example', native: null } }] },
    { role: 'SUPPORTING', node: { id: 2, siteUrl: 'https://anilist.co/character/2', favourites: 0, name: { full: 'Ren Tsukimi', native: null }, image: { large: img('ch2') } }, ja: [], en: [] }] },
  recommendations: { nodes: [
    { rating: 5, mediaRecommendation: { id: 301, type: 'ANIME', isAdult: false, format: 'TV', seasonYear: 2020, averageScore: 70, title: { userPreferred: 'Moonlit Bakery' }, coverImage: { large: img('m301'), color: '#336699' } } },
    { rating: 40, mediaRecommendation: { id: 302, type: 'ANIME', isAdult: false, format: 'TV', seasonYear: 2021, averageScore: 80, title: { userPreferred: 'Sunrise Tea House' }, coverImage: { large: img('m302') } } },
    { rating: 99, mediaRecommendation: { id: 303, type: 'ANIME', isAdult: true, format: 'OVA', seasonYear: 2019, title: { userPreferred: 'Adult Only Made-up' }, coverImage: { large: img('m303') } } },
    { rating: 50, mediaRecommendation: { id: 101, type: 'ANIME', isAdult: false, format: 'TV', title: { userPreferred: 'Starlit Cafe' }, coverImage: { large: img('c') } } }] },
};
const THREADS = [{ id: 9001, title: 'Episode 1 discussion', body: 'What did you think? ~!The owner is a star!~ img220(https://example.invalid/x.png)', replyCount: 2, viewCount: 50, isLocked: false, isSticky: true, createdAt: 1790000000, siteUrl: 'https://anilist.co/forum/thread/9001', user: { name: 'made_up_user' } },
  { id: 9002, title: 'Favourite drink?', body: 'Mine is <b>tea</b>.', replyCount: 0, viewCount: 5, isLocked: true, isSticky: false, createdAt: 1790100000, siteUrl: 'https://anilist.co/forum/thread/9002', user: { name: 'another_made_up' } }];
const COMMENTS = [{ id: 1, comment: 'Loved it <script>window.__pwned = 1</script> **so** calm', likeCount: 3, createdAt: 1790000100, user: { name: 'replier_one' }, childComments: [{ id: 2, comment: 'Same here [link](https://example.invalid)', likeCount: 0, createdAt: 1790000200, user: { name: 'replier_two' }, childComments: null }] }];
const answer = (q, v) => {
  if (/threadComments/.test(q)) return { Page: { pageInfo: { hasNextPage: false }, threadComments: v.id === 9001 ? COMMENTS : [] } };
  if (/threads\(/.test(q)) return { Page: { pageInfo: { hasNextPage: false }, threads: THREADS } };
  // (The page and its further parts in one request: AniList's own answer holds both, and the entry of the one signed in.)
  if (/characters\(/.test(q)) { const id = v.id ?? 101; return { Media: { ...MEDIA(id), ...DETAIL, id } }; }
  if (/Viewer/.test(q)) return { Viewer: { id: 9001, name: 'Test Viewer', mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (/Media\(id/.test(q)) return { Media: MEDIA(v.id ?? 101) };
  if (/GenreCollection/.test(q)) return { GenreCollection: ['Slice of Life'], MediaTagCollection: [{ name: 'Iyashikei', category: 'Theme', isAdult: false, isMediaSpoiler: false, description: '' }] };
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [{ entries: [{ id: 1, status: 'COMPLETED', progress: 3, score: 9, media: MEDIA(101) }, { id: 2, status: 'PLANNING', progress: 0, score: 0, media: { ...MEDIA(400), title: { userPreferred: 'Planned Made-up', romaji: 'Planned Made-up' } } }] }] } };
  if (/perPage: 6\) \{ nodes/.test(q)) return { Page: { media: [{ id: 101, recommendations: { nodes: [...DETAIL.recommendations.nodes, { rating: 80, mediaRecommendation: { id: 400, type: 'ANIME', isAdult: false, format: 'TV', title: { userPreferred: 'Planned Made-up' }, coverImage: { large: img('m400') } } }] } }] } };
  return { Page: { pageInfo: { hasNextPage: false }, media: [MEDIA(101)], studios: [], airingSchedules: [] } };
};
const read = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => ok(b)); });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, accept', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  const send = (status, body, type = 'application/json') => { const b = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body); res.writeHead(status, { ...cors, 'content-type': type }); res.end(b); };
  if (req.method === 'OPTIONS') return send(204, '');
  if (u.pathname === '/graphql') { const body = JSON.parse(await read(req)); calls.push(body); if (/threadComments/.test(body.query) && body.variables?.id === 9002 && fails9002 < 2) { fails9002++; return send(400, { errors: [{ message: 'made-up failure', status: 400 }], data: null }); } return send(200, { data: answer(body.query, body.variables || {}) }); }
  if (u.pathname.startsWith('/img/')) return send(200, PNG, 'image/png');
  let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'no', 'text/plain');
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const detailCalls = () => calls.filter((c) => /characters\(/.test(c.query)).length;
const threadCalls = () => calls.filter((c) => /threads\(/.test(c.query)).length;

(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); BASE = `http://127.0.0.1:${server.address().port}`;
  const br = await chromium.launch(); const outside = [];
  const newPage = async (viewport, phone, lng = lang) => {
    const ctx = await br.newContext({ viewport, colorScheme: 'dark', deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const u = new URL(r.request().url()); if (u.host !== 'graphql.anilist.co') { outside.push(u.href); return r.fulfill({ status: 404, body: '' }); }
      const q = r.request(); const resp = await fetch(BASE + '/graphql', { method: q.method(), headers: q.headers(), body: q.postDataBuffer() ?? undefined });
      const headers = {}; resp.headers.forEach((v, k) => { headers[k] = v; }); r.fulfill({ status: resp.status, headers, body: Buffer.from(await resp.arrayBuffer()) });
    });
    const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await p.addInitScript(([lng]) => {
      if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', lng); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
        localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); }
      window.__ext = []; window.open = (u) => { window.__ext.push(u); return null; };
    }, [lng]);
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, `${name}-${lang}.png`) });

  // ================= the phone =================
  const p = await newPage({ width: 390, height: 844 }, true);
  await p.goto(`${BASE}/#/anime/101`); await p.waitForSelector('.anime-head');
  await p.waitForSelector('.anime-about', { timeout: 15000 });
  const about = await p.evaluate(() => ({ rows: [...document.querySelectorAll('.anime-about .al-title-row')].map((r) => [r.querySelector('.al-title-k').textContent, r.querySelector('.al-title-v').textContent]),
    tags: [...document.querySelectorAll('.anime-about .al-tag')].map((x) => x.querySelector('span').textContent), reveal: !!document.querySelector('.al-tag-reveal'),
    before: [...document.querySelectorAll('.anime-entry > section')].map((s) => s.className.split(' ').find((c) => /^anime-|^dc-rail|^card$/.test(c))) }));
  check('other titles: native, romaji and the new synonym, none equal to the heading', JSON.stringify(about.rows.map((r) => r[1])) === JSON.stringify(['星空喫茶', 'Hoshizora Kissa', 'Starlight Coffee']), about.rows);
  check('tags by rank, the spoiler tag hidden behind a reveal', JSON.stringify(about.tags) === JSON.stringify(['Iyashikei', 'Cafe']) && about.reveal, about);
  await p.click('.al-tag-reveal'); const spoil = await p.$$eval('.al-tag.spoil', (xs) => xs.map((x) => x.querySelector('span').textContent));
  check('the reveal shows the spoiler tag, marked', spoil.length === 1 && spoil[0] === 'Secret Twin', spoil);
  // Rails
  const rails = await p.evaluate(() => Object.fromEntries(['al-related-rail', 'al-adapt-rail', 'al-chars-rail', 'al-recs-rail'].map((k) => { const el = document.querySelector('.' + k); return [k, el ? [...el.querySelectorAll('.dc-poster')].map((c) => ({ t: c.querySelector('.dc-poster-title').textContent, s: c.querySelector('.dc-poster-sub').textContent, b: c.querySelector('.dc-badge')?.textContent ?? '', img: !!c.querySelector('img') })) : null]; })));
  check('related anime as covers, sequel first, upcoming said', rails['al-related-rail']?.map((x) => x.t).join('|') === 'Starlit Cafe 2|Starlit Cafe Movie' && rails['al-related-rail'][0].img && /Upcoming|قريبًا|近日|공개|即将/.test(rails['al-related-rail'][0].s), rails['al-related-rail']);
  check('the manga and novels in their own row, the source first', rails['al-adapt-rail']?.map((x) => x.t).join('|') === 'Starlit Cafe (Manga)|Starlit Cafe Stories', rails['al-adapt-rail']);
  check('the old text chips of related works gone once the covers came', !(await p.$('.anime-entry section.card:not(.anime-about) .chips button.chip > small')));
  check('characters with the Japanese voice actor named', rails['al-chars-rail']?.[0]?.t === 'Mira Hoshino' && rails['al-chars-rail'][0].s === 'Aki Madeup' && rails['al-chars-rail'].length === 2, rails['al-chars-rail']);
  check('recommendations by rating, the show itself and adult works left out', rails['al-recs-rail']?.map((x) => x.t).join('|') === 'Sunrise Tea House|Moonlit Bakery', rails['al-recs-rail']);
  // Stats
  const stats = await p.evaluate(() => ({ legend: [...document.querySelectorAll('.al-legend li')].map((l) => l.dataset.status), arcs: document.querySelectorAll('.al-donut-svg circle').length, bars: document.querySelectorAll('.al-score').length, mid: document.querySelector('.al-donut-mid b')?.textContent,
    colours: [...document.querySelectorAll('.al-dot')].map((d) => getComputedStyle(d).backgroundColor) }));
  check('donut: the states with members, most first, and the total', JSON.stringify(stats.legend) === JSON.stringify(['COMPLETED', 'PLANNING', 'CURRENT']) && stats.arcs === 4 && /2/.test(stats.mid ?? ''), stats);
  check('ten score bars', stats.bars === 10, stats);
  const warm = stats.colours.filter((c) => { const m = c.match(/\d+/g).map(Number); const [r, g, b] = m; return r > 180 && g > 120 && b < 110; });
  check('no yellow, amber or orange in the chart', !warm.length, stats.colours);
  // Characters: the sheet — the character's drawing; voice actors by name only
  await p.click('.al-chars-rail .dc-poster'); await p.waitForSelector('.al-char-sheet');
  const cs = await p.evaluate(() => ({ text: document.querySelector('.al-char-sheet').textContent, imgs: document.querySelectorAll('.al-char-sheet img').length }));
  check('character sheet: native name, both voice actors named, one picture (the drawing)', /星野ミラ/.test(cs.text) && /Aki Madeup/.test(cs.text) && /Jo Example/.test(cs.text) && cs.imgs === 1, cs);
  await p.waitForTimeout(500); await shot(p, 'phone-character');
  await p.evaluate(() => document.querySelector('.al-char-sheet .sheet-actions .btn, .al-char-sheet .btn.tonal')?.click());
  await p.waitForTimeout(200);
  check('«Open on AniList» goes outside, to the character', (await p.evaluate(() => window.__ext)).some((u) => /anilist\.co\/character\/1/.test(u)) || outside.some((u) => /character\/1/.test(u)), await p.evaluate(() => window.__ext));
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  // Discussions: asked only when scrolled to
  check('discussions not asked for before the card is near', threadCalls() === 0, threadCalls());
  await p.evaluate(() => document.querySelector('.anime-threads').scrollIntoView());
  await p.waitForSelector('.al-thread', { timeout: 10000 });
  const th = await p.$$eval('.al-thread', (xs) => xs.map((x) => x.querySelector('.al-thread-t').textContent));
  check('threads listed', th.join('|') === 'Episode 1 discussion|Favourite drink?' && threadCalls() === 1, th);
  await p.click('.al-thread[data-id="9001"]'); await p.waitForSelector('.al-thread-sheet .al-comment');
  const ts = await p.evaluate(() => ({ op: document.querySelector('.al-op .al-post').textContent, spoilBtn: !!document.querySelector('.al-op .al-spoiler'), media: !!document.querySelector('.al-op .al-post-media'),
    comments: [...document.querySelectorAll('.al-comment')].map((c) => [c.dataset.depth, c.querySelector('.al-post').textContent.trim()]), script: document.querySelectorAll('.al-thread-sheet script, .al-thread-sheet b').length, pwned: !!window.__pwned }));
  check('the post: its spoiler hidden, its picture named not shown', ts.spoilBtn && ts.media && !/owner is a star/.test(ts.op), ts);
  check('comments in order, the reply under its comment', ts.comments.length === 2 && ts.comments[0][0] === '0' && ts.comments[1][0] === '1' && /so calm/.test(ts.comments[0][1]) && ts.comments[1][1] === 'Same here link' && ts.comments[0][1] === 'Loved it so calm', ts.comments);
  check('markup in a post never run or drawn as HTML', !ts.script && !ts.pwned, ts);
  await p.click('.al-op .al-spoiler'); check('the spoiler shown when tapped', /owner is a star/.test(await p.textContent('.al-op .al-post')));
  await shot(p, 'phone-thread');
  await p.keyboard.press('Escape'); await p.waitForSelector('.al-thread-sheet', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  // (A thread whose comments could not be read, nor when asked again: the reason and «Try again» in the sheet, as the list of threads has it.)
  await p.click('.al-thread[data-id="9002"]'); const again = await p.waitForSelector('.al-comments .al-part-fail button.net-btn', { timeout: 15000 }).catch(() => null); const said = again ? await p.$eval('.al-comments .al-part-fail .hint', (x) => x.textContent.trim()) : ''; if (again) await again.click();
  check('comments that failed: tried again from the sheet', !!again && said.length > 5 && fails9002 === 2 && await p.waitForFunction(() => { const c = document.querySelector('.al-comments'); return !!c && !c.querySelector('button, .spinner') && !!c.querySelector('.hint'); }, null, { timeout: 10000 }).then(() => true, () => false));
  await p.keyboard.press('Escape'); await p.waitForSelector('.al-thread-sheet', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  // The page's own redraws (a list change) keep the parts and ask nothing again
  const n0 = detailCalls(); await p.evaluate(() => window.scrollTo(0, 0)); await p.click('.al-related-rail .dc-poster'); await p.waitForFunction(() => /\/anime\/102/.test(location.hash));
  check('a related cover opens its page', true);
  await p.goBack(); await p.waitForSelector('.al-chars-rail', { timeout: 10000 });
  check('the details kept for the session (none asked for again)', detailCalls() === n0 + 1 || detailCalls() === n0, { n0, now: detailCalls() });
  // A tag opens the tag search
  await p.click('.al-tag:not(.spoil)'); await p.waitForFunction(() => /tab=search&tag=Iyashikei/.test(location.hash));
  check('a tag opens the search by that tag', true);
  await p.goBack(); await p.waitForSelector('.anime-about'); await p.waitForSelector('.al-chars-rail');
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(800);
  await p.evaluate(() => document.querySelector('.anime-about').scrollIntoView({ block: 'start' })); await p.waitForTimeout(300); await shot(p, 'phone-about');
  await p.evaluate(() => document.querySelector('.al-chars-rail').scrollIntoView({ block: 'start' })); await p.waitForTimeout(300); await shot(p, 'phone-rails');
  await p.evaluate(() => document.querySelector('.anime-stats').scrollIntoView({ block: 'start' })); await p.waitForTimeout(300); await shot(p, 'phone-stats');
  const small = await p.evaluate(() => [...document.querySelectorAll('.anime-about button, .al-thread, .al-legend li')].filter((b) => b.tagName === 'BUTTON').map((b) => b.getBoundingClientRect()).filter((r) => r.height && r.height < 47.5).length);
  check('phone tap targets at least 48 px', !small, small);
  // The home's «Recommended for you»: from the list's watched shows, nothing already on the list, no adult works
  await p.goto(`${BASE}/#/anime`); await p.waitForSelector('.al-foryou-rail .dc-poster', { timeout: 15000 });
  const fy = await p.$$eval('.al-foryou-rail .dc-poster .dc-poster-title', (xs) => xs.map((x) => x.textContent));
  const seedQ = calls.find((c) => /perPage: 6\) \{ nodes/.test(c.query));
  check('home: recommended for you, seeded by the watched show, nothing on the list, no adult works', fy.join('|') === 'Sunrise Tea House|Moonlit Bakery' && JSON.stringify(seedQ?.variables?.ids) === '[101]', { fy, ids: seedQ?.variables });
  await p.evaluate(() => document.querySelector('.al-foryou-rail').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await shot(p, 'phone-foryou');
  check('phone: no page errors', !p.errors.length, p.errors);

  // ================= the computer =================
  const q = await newPage({ width: 1258, height: 900 }, false);
  await q.goto(`${BASE}/#/anime/101`); await q.waitForSelector('.al-chars-rail', { timeout: 15000 });
  await q.evaluate(() => document.querySelector('.anime-about').scrollIntoView({ block: 'start' })); await q.waitForTimeout(300); await shot(q, 'pc-about');
  await q.evaluate(() => document.querySelector('.al-related-rail').scrollIntoView({ block: 'start' })); await q.waitForTimeout(300); await shot(q, 'pc-rails');
  await q.evaluate(() => document.querySelector('.anime-stats').scrollIntoView({ block: 'start' })); await q.waitForSelector('.al-thread', { timeout: 10000 }); await q.waitForTimeout(300); await shot(q, 'pc-stats');
  const rtl = await q.evaluate(() => document.documentElement.dir);
  if (lang === 'ar') {
    const side = await q.evaluate(() => { const r = document.querySelector('.al-title-row'); const k = r.querySelector('.al-title-k').getBoundingClientRect(); const v = r.querySelector('.al-title-v').getBoundingClientRect(); return k.left > v.left; });
    check('Arabic: right to left, the label on the right', rtl === 'rtl' && side, { rtl, side });
  }
  check('pc: no page errors', !q.errors.length, q.errors);
  // (The page's older parts — episode pictures, fillers, dubs, openings and endings, the second mark — ask their own sites; refused here like everything outside.)
  const older = /^https:\/\/(api\.ani\.zip|arm\.haglund\.dev|rs\.animethemes\.moe|kitsu\.app|raw\.githubusercontent\.com\/(ThaUnknown|RockinChaos\/AniSchedule|YoRu72\/KurokawaReader\/main\/repo)|www\.animefillerlist\.com)\//;
  const others = outside.filter((u) => !older.test(u) && !/anilist\.co\/(character|forum|anime|manga)/.test(u));
  check('the new parts ask nothing but the stand-in AniList (AniList pages opened outside)', !others.length, others);
  await br.close(); server.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
