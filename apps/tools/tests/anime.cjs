// The Anime add-on in a browser: the repository served from disk, AniList answered by a stub — installing the
// add-on from Settings, the season chart, a show's page, the torrent picker running the bundled providers.
const { chromium } = require('playwright');
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res); });
const MEDIA = (id, n) => ({ id, idMal: id, title: { romaji: `Sousou no Frieren ${n}`, english: `Frieren ${n}`, native: '葬送のフリーレン', userPreferred: `Frieren ${n}` }, synonyms: ['Frieren at the Funeral'], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'RELEASING', episodes: 28, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, genres: ['Adventure', 'Fantasy'], averageScore: 90, popularity: 100000, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, nextAiringEpisode: { airingAt: Math.floor(Date.now() / 1000) + 90000, episode: 6 }, mediaListEntry: null, duration: 24, description: 'A synopsis.', studios: { nodes: [{ name: 'Madhouse' }] }, airingSchedule: { nodes: [1, 2, 3, 4, 5].map((e) => ({ airingAt: Math.floor(Date.now() / 1000) - (6 - e) * 604800, episode: e })) }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } });
(async () => {
  const web = serve(DIST).listen(0); const repo = serve(REPO).listen(0);
  const port = web.address().port, rport = repo.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const rel = r.request().url().split('/main/repo/')[1]; const f = path.join(REPO, rel); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: /\.mjs$/.test(f) ? 'text/plain' : (MIME[path.extname(f)] || 'application/octet-stream') }); });  // (GitHub serves .mjs as text/plain)
  // (The catalogue's mirror — Jikan — asked beside AniList: a made-up empty answer, never the real site.)
  await p.route('https://api.jikan.moe/**', (r) => r.fulfill({ json: { data: [], pagination: { has_next_page: false } }, headers: { 'access-control-allow-origin': '*' } }));
  await p.route('https://graphql.anilist.co/**', (r) => { const body = JSON.parse(r.request().postData() || '{}'); const q = body.query; (globalThis.__al ??= []).push(body); const data = /p0: Page\(page: 1, perPage: 50\) \{ studios/.test(q) ? { p0: { studios: [{ id: 11, name: 'MAPPA', isAnimationStudio: true, favourites: 9000 }, { id: 12, name: 'ufotable', isAnimationStudio: true, favourites: 8000 }, { id: 13, name: 'Aniplex', isAnimationStudio: false, favourites: 500 }] } } : /studios\(search: \$q/.test(q) ? { Page: { studios: [{ id: 14, name: 'Studio Bind', isAnimationStudio: true, favourites: 100, media: { nodes: [] } }] } } : /s0: Studio\(search/.test(q) ? { s0: { id: 11, name: 'MAPPA', isAnimationStudio: true, media: { nodes: [] } }, s1: { id: 12, name: 'ufotable', isAnimationStudio: true, media: { nodes: [] } } } : /Studio\(id: \$id\) \{ media\(isMain/.test(q) ? { Studio: { media: { pageInfo: { hasNextPage: false }, nodes: body.variables.id === 11 ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }] } } } : /GenreCollection/.test(q) ? { GenreCollection: ['Action', 'Drama', 'Fantasy'], MediaTagCollection: [{ name: 'Isekai', category: 'Setting', isAdult: false }, { name: 'Magic', category: 'Theme', isAdult: false }] } : /Media\(id/.test(q) ? { Media: MEDIA(1, 1) } : /airingSchedules/.test(q) ? ((d) => ({ ...d, p1: d.Page }))({ Page: { pageInfo: { hasNextPage: false }, airingSchedules: [{ airingAt: Math.floor(Date.now() / 1000) + 3600, episode: 6, media: MEDIA(1, 1) }] } }) : { Page: { pageInfo: { hasNextPage: false }, media: [MEDIA(1, 1), MEDIA(2, 2), MEDIA(3, 3)] } }; r.fulfill({ json: { data } }); });
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAYAAAA7KqwyAAAAEklEQVR42mP8z8DwnxEPYBxVSAoA0KkFE3ZgS1AAAAAASUVORK5CYII=', 'base64');
  await p.route(/artworks\.thetvdb\.com/, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  await p.route('https://api.ani.zip/**', (r) => r.fulfill({ json: { mappings: {}, episodes: Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [String(n), { image: `https://artworks.thetvdb.com/e${n}.jpg`, title: { en: `Part ${n}` } }])) } }));
  await p.route('https://arm.haglund.dev/**', (r) => r.fulfill({ json: { anidb: 17617, kitsu: 46474, imdb: 'tt22248376' } }));
  await p.route('https://nyaa.si/**', (r) => r.fulfill({ contentType: 'application/xml', body: `<rss><channel><item><title>[SubsPlease] Sousou no Frieren - 05 (1080p) [AAAA].mkv</title><nyaa:infoHash>0123456789abcdef0123456789abcdef01234567</nyaa:infoHash><nyaa:size>1.3 GiB</nyaa:size><nyaa:seeders>900</nyaa:seeders><nyaa:leechers>20</nyaa:leechers><pubDate>Fri, 31 Oct 2026 10:00:00 -0000</pubDate></item><item><title>[Judas] Sousou no Frieren (Season 1) [1080p] (Batch)</title><nyaa:infoHash>89abcdef0123456789abcdef0123456789abcdef</nyaa:infoHash><nyaa:size>20 GiB</nyaa:size><nyaa:seeders>300</nyaa:seeders><nyaa:leechers>5</nyaa:leechers><pubDate>Fri, 31 Oct 2026 10:00:00 -0000</pubDate></item><item><title>[X] Sousou no Frieren - 04 (720p).mkv</title><nyaa:infoHash>aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</nyaa:infoHash><nyaa:size>500 MiB</nyaa:size><nyaa:seeders>10</nyaa:seeders><nyaa:leechers>1</nyaa:leechers><pubDate>Fri, 31 Oct 2026 10:00:00 -0000</pubDate></item></channel></rss>` }));
  await p.route('https://torrentio.strem.fun/**', (r) => r.fulfill({ json: { streams: [{ name: 'Torrentio\n1080p', title: 'Frieren 05 [Erai]\n👤 120 💾 1.1 GB ⚙️ NyaaSi', infoHash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', sources: ['tracker:udp://x/announce'] }] } }));
  await p.route(/^https:\/\/(rs\.animethemes\.moe|kitsu\.app)\//, (r) => r.fulfill({ status: 404, body: '' }));
  await p.route('https://seadex.moe/**', (r) => r.fulfill({ json: { items: [{ expand: { trs: [{ infoHash: 'cccccccccccccccccccccccccccccccccccccccc', isBest: true, releaseGroup: 'Vodes', dualAudio: true, tracker: 'Nyaa', files: [{ length: 1000 }] }] } }] } }));
  // (AnimeTosho read from its pages, nekoBT's and SubsPlease's JSON — made-up answers, never the real sites.)
  await p.route('https://animetosho.org/**', (r) => r.fulfill({ contentType: 'text/html', body: `<html><body><div class="home_list_filter"></div><div class="home_list_entry home_list_entry_compl_1"><div class="date" title="Date/time submitted: 06/04/2026 19:23">19:23</div><div class="size" title="Total file size: 5,000 bytes">5 KB</div><div class="link"><a href="https://animetosho.org/view/x.n1">Frieren 05 tosho</a></div><div class="links"><a href="magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&amp;dn=x">Magnet</a> <span title="Seeders: 3 / Leechers: 1">[3/1]</span></div></div></body></html>` }));
  await p.route('https://nekobt.to/**', (r) => r.fulfill({ json: { error: false, data: { results: [{ id: '1', uploaded_at: 1, title: '[Kite] Sousou no Frieren - 05 (1080p)', infohash: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', magnet: null, filesize: '1000', seeders: '4', leechers: '0', completed: '1', batch: false }] } } }));
  // (Tokyo Toshokan: an empty feed of the test's own. Left out, the page asked the real site, and the test failed when it was down.)
  await p.route(/tokyotosho\.info/, (r) => r.fulfill({ contentType: 'application/rss+xml', body: '<?xml version="1.0"?><rss version="2.0"><channel><title>t</title></channel></rss>' }));
  await p.route('https://subsplease.org/**', (r) => r.fulfill({ contentType: 'text/html', body: '[]' }));
  await p.goto(`http://127.0.0.1:${port}/#/settings/addons`); await p.waitForSelector('.addon-row');
  const rows = await p.$$eval('.addon-row b', (els) => els.map((e) => e.textContent)); console.log('add-ons:', rows.join(', '));
  const anime = (await p.$$('.addon-row')).find(async () => true); void anime;
  await p.click('.addon-row:has-text("Anime") .btn'); await p.waitForSelector('.toast');
  { const inst = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).addons.join(',')); console.log('installed:', inst); if (!/anime/.test(inst)) errors.push('the Anime add-on installed'); }
  await p.waitForSelector('[data-dest="anime"]'); await p.click('[data-dest="anime"]'); await p.click('.chip[aria-pressed]:has-text("Season")'); await p.waitForSelector('.anime-card');
  { const n = await p.$$eval('.anime-card', (e) => e.length); console.log('season cards:', n, await p.$eval('.season-head h2', (e) => e.textContent)); if (n < 3) errors.push('season cards'); }
  await p.screenshot({ path: 'shot-anime-season.png' });
  await p.click('.chip:has-text("Schedule")'); await p.waitForSelector('.sched-row'); console.log('schedule:', await p.$eval('.sched-row .anime-title', (e) => e.textContent), await p.$eval('.sched-until', (e) => e.textContent));
  await p.click('.sched-row'); await p.waitForSelector('.ep-row'); { const all = await p.$$eval('.ep-row', (e) => e.length), aired = await p.$$eval('.ep-row:not(.future)', (e) => e.length); console.log('episodes:', all, 'aired rows:', aired); if (all !== 28 || aired !== 5) errors.push(`episode rows ${all}/${aired}`); }
  // (AN3: the pictures come as their rows near the screen.)
  await p.$eval('.ep-row', (e) => e.scrollIntoView({ block: 'center' }));
  await p.waitForFunction(() => document.querySelectorAll('.ep-row .ep-pic img').length > 0, null, { timeout: 4000 }).catch(() => undefined);
  const pics = await p.$$eval('.ep-row .ep-pic img', (e) => e.map((x) => x.getAttribute('src'))); console.log('episode pictures:', pics.length);
  if (!pics.some((x) => /thetvdb\.com\/e2/.test(x))) errors.push('episode pictures from ani.zip');
  await p.screenshot({ path: 'shot-anime-entry.png' });
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 300)); });
  // (An episode's torrents: its row's menu → «Choose a release…».)
  const findTorrents = async () => { await p.locator('.ep-row:not(.future)').nth(4).locator('.ep-actions button[aria-label="Episode options"]').evaluate((b) => b.click()); await p.waitForSelector('.ep-menu .dest-row[data-act="magnet"]'); await p.click('.ep-menu .dest-row[data-act="magnet"]'); };
  await findTorrents(); await p.waitForSelector('.sheet'); await p.waitForTimeout(3000);
  console.log('sheet:', (await p.$eval('.sheet', (e) => e.innerText)).slice(0, 600));
  await p.waitForSelector('.torrent-list .result-row'); await p.waitForFunction(() => !document.querySelector('.provider-chips .busy'));
  console.log('chips:', await p.$$eval('.provider-chips .chip', (e) => e.map((x) => x.className + ' ' + x.title)).then((x) => x.join(' | ')));
  console.log('providers:', await p.$$eval('.provider-chips .chip', (e) => e.map((x) => x.textContent.trim())).then((x) => x.join(' | ')));
  { const rs = await p.$$eval('.torrent-list .result-row .result-title', (e) => e.map((x) => x.textContent)); console.log('results:', rs.join(' | ')); if (!rs.length) errors.push('torrent results'); }
  await p.screenshot({ path: 'shot-anime-torrents.png' });
  // Each release's tags read from its name; a best-release list's best first.
  const tagRows = await p.$$eval('.torrent-list .result-row', (e) => e.map((x) => [...x.querySelectorAll('.rel-tag')].map((y) => y.textContent).join(',')));
  console.log('tags:', tagRows.join(' | ')); if (!/Best pick/.test(tagRows[0] ?? '')) errors.push('the best release first, tagged');
  // Source by source, as the stream list (src/views/streamList.ts): the best release first in its own group, then a
  // group per source in the sources' order, each with its count; the season pack still a row with its «Batch»; a
  // source's chip shows that source alone.
  {
    const groups = await p.$$eval('.torrent-list .stream-group', (e) => e.map((x) => ({ id: x.dataset.source, head: x.querySelector('.stream-group-head').innerText.replace(/\s+/g, ' '), rows: x.querySelectorAll('.result-row').length })));
    console.log('groups:', JSON.stringify(groups));
    if (groups[0]?.id !== 'best' || !/Best release/.test(groups[0].head) || groups[0].rows !== 1) errors.push('the best release first, in its own group');
    if (groups.length < 4 || !groups.slice(1).every((g) => /\d/.test(g.head))) errors.push('a group per source with its count');
    const nyaa = groups.find((g) => /^Nyaa/.test(g.head)); if (!nyaa || nyaa.rows < 2) errors.push('the Nyaa group with its rows');
    const pack = await p.$$eval('.torrent-list .stream-group .result-row', (e) => e.filter((x) => /Batch/.test(x.innerText)).map((x) => x.querySelector('.result-title').textContent));
    if (!pack.some((x) => /Season 1/.test(x))) errors.push('the season pack still offered, marked Batch');
    if (await p.$('.src-filter-btn[aria-expanded=false]')) await p.click('.src-filter-btn');
    await p.click('.provider-chips .chip:has-text("Torrentio")');
    const one = await p.$$eval('.torrent-list .stream-group', (e) => e.map((x) => x.dataset.source)); console.log('one source:', one.join(','));
    if (one.filter((x) => x !== 'best').length !== 1) errors.push('a source chip shows that source alone');
    await p.click('.provider-chips .chip:has-text("Torrentio")');
    if ((await p.$$('.torrent-list .stream-group')).length !== groups.length) errors.push('the chip tapped again shows every source');
  }
  await p.click('.switch-row.small input'); console.log('unfiltered:', await p.$$eval('.torrent-list .result-row', (e) => e.length));
  // The same episode's releases again: the sources' answers kept, not asked for again.
  {
    let hits = 0; const count = (r) => { if (/nyaa\.si|torrentio|animetosho|releases\.moe|nekobt|subsplease|mikanani/.test(r.url())) hits++; }; p.on('request', count);
    await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    const t0 = Date.now(); await findTorrents();
    await p.waitForSelector('.torrent-list .result-row'); await p.waitForFunction(() => !document.querySelector('.provider-chips .busy'));
    const ms = Date.now() - t0; p.off('request', count); console.log('again:', hits, 'requests,', ms, 'ms');
    if (hits !== 0 || ms > 3000) errors.push('the same episode again: answered from what was found');
  }
  // An episode tapped: its sheet with Watch now, Download the best release, Choose a release.
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  await p.locator('.ep-row:not(.future)').nth(2).locator('.ep-title').click(); await p.waitForSelector('.ep-sheet .dest-row'); await p.waitForTimeout(400);
  const epRows = await p.$$eval('.ep-sheet .dest-row', (r) => r.map((x) => x.innerText.split('\n')[0]));
  console.log('episode sheet:', epRows.join(' | '));
  if (!epRows.some((x) => /Watch now/.test(x)) || !epRows.some((x) => /Choose a release/.test(x))) errors.push('episode sheet');
  // Watch now, as in another app: the releases to choose from (searched by any name), the best first; the pick remembered.
  await p.locator('.ep-sheet .dest-row', { hasText: 'Watch now' }).click(); await p.waitForSelector('.sheet .src-mode'); await p.waitForSelector('.torrent-list .result-row', { timeout: 20000 });
  if ((await p.$eval('.src-mode [aria-pressed=true]', (e) => e.dataset.mode)) !== 'stream') errors.push('the watching sheet says what a tap does: «Watch» pressed');
  await p.click('.torrent-list .result-row >> nth=0'); await p.waitForTimeout(600);
  const picked = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.watchPick') || '{}')); console.log('remembered:', JSON.stringify(picked));
  if (!Object.values(picked).length) errors.push('the release picked to watch remembered');
  // A range reviewed before adding (another app's): episodes 4–5, each with its pick.
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  await p.click('.tv-actions .ep-dl-menu'); await p.click('.ep-menu-choose'); await p.locator('.sheet').getByText('A range', { exact: true }).click(); await p.waitForSelector('.sheet .stg-range input.text-input');
  await p.fill('.sheet .stg-range input.text-input >> nth=0', '4'); await p.dispatchEvent('.sheet .stg-range input.text-input >> nth=0', 'change'); await p.fill('.sheet .stg-range input.text-input >> nth=1', '5'); await p.dispatchEvent('.sheet .stg-range input.text-input >> nth=1', 'change');
  await p.click('.sheet .btn.primary'); await p.waitForSelector('.range-row.review', { timeout: 30000 }); await p.waitForTimeout(4000);
  const review = await p.$$eval('.range-row.review', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ').slice(0, 90)));
  console.log('review:', review.join(' || '), '| actions:', await p.$eval('.sheet .sheet-actions, .sheet .actions', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '?'));
  if (review.length !== 2) errors.push('review');
  // Search by genre and tag: the filters sheet, a genre and a tag (and one left out), results asked with them.
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  {
    // A word not finished yet («Grot»): AniList finds nothing (whole words only), MyAnimeList's search (an open MAL API) finds the
    // start of the word, and its show is read from AniList by its MyAnimeList id.
    await p.route('https://graphql.anilist.co/**', (r) => { const b = JSON.parse(r.request().postData() || '{}'); if (b.variables?.q === 'Grot' || (b.variables?.q && /^Grot/.test(b.variables.q))) return r.fulfill({ json: { data: { Page: { pageInfo: { hasNextPage: false }, media: [] } } } }); if (b.variables?.mal) return r.fulfill({ json: { data: { Page: { pageInfo: { hasNextPage: false }, media: b.variables.mal.includes(77) ? [MEDIA(77, 'Grotesqque')] : [] } } } }); return r.fallback(); });
    await p.route('https://api.jikan.moe/**', (r) => r.fulfill({ json: { data: /q=Grot/.test(r.request().url()) ? [{ mal_id: 77 }] : [] }, headers: { 'access-control-allow-origin': '*' } }));
    await p.goto(`http://127.0.0.1:${port}/#/anime?tab=search`); await p.waitForSelector('.search-form .search-input'); await p.evaluate(() => { localStorage.removeItem('kt.anime.search'); });
    await p.fill('.search-form .search-input', 'Grot'); await p.waitForTimeout(1500);
    const found = await p.evaluate(() => document.querySelector('.view .body')?.innerText || '');
    console.log(/Grotesqque/.test(found) ? 'ok   «Grot» finds Grotesqque (start of a word, through MyAnimeList)' : 'FAIL «Grot» found nothing: ' + found.slice(0, 200)); if (!/Grotesqque/.test(found)) errors.push('prefix search');
    await p.fill('.search-form .search-input', ''); await p.waitForTimeout(500); await p.evaluate(() => localStorage.removeItem('kt.anime.search'));
    await p.unroute('https://api.jikan.moe/**');
  }
  await p.goto(`http://127.0.0.1:${port}/#/anime?tab=search`); await p.waitForSelector('.anime-filter-btn'); await p.waitForTimeout(500);
  await p.click('.anime-filter-btn'); await p.waitForSelector('.anime-filters .chip'); await p.waitForTimeout(300);
  await p.locator('.anime-filters .chip', { hasText: 'Fantasy' }).click(); await p.locator('.anime-filters details', { hasText: 'Setting' }).locator('summary').click();
  await p.locator('.anime-filters .chip', { hasText: 'Isekai' }).click(); await p.locator('.anime-filters details', { hasText: 'Theme' }).locator('summary').click();
  await p.locator('.anime-filters .tf-cat .chip', { hasText: 'Magic' }).click(); await p.locator('.anime-filters .tf-cat .chip', { hasText: 'Magic' }).click();
  await p.screenshot({ path: path.join(__dirname, 'shot-anime-filters-en.png') });
  // Studios from the list: typed to narrow it, two ticked (one only AniList's search found), then «Done».
  await p.locator('.anime-filters .chip', { hasText: 'Choose studios' }).click(); await p.waitForSelector('.studio-picker .sp-row');
  const listed = await p.$$eval('.studio-picker .sp-row .sp-name', (e) => e.map((x) => x.textContent)); console.log('studio list:', listed.join(', '));
  await p.fill('.studio-picker .search-input', 'mapp'); await p.waitForTimeout(100);
  const narrowed = await p.$$eval('.studio-picker .sp-row .sp-name', (e) => e.map((x) => x.textContent));
  await p.click('.studio-picker .sp-row:has-text("MAPPA")');
  await p.fill('.studio-picker .search-input', 'bind'); await p.waitForSelector('.studio-picker .sp-row:has-text("Studio Bind")', { timeout: 3000 }).catch(() => undefined);
  await p.click('.studio-picker .sp-row:has-text("Studio Bind")').catch(() => undefined);
  const ticked = await p.$$eval('.studio-picker .sp-row.on .sp-name', (e) => e.map((x) => x.textContent));
  if (listed.join() !== 'MAPPA,ufotable,Aniplex' || narrowed.join() !== 'MAPPA' || ticked.join() !== 'MAPPA,Studio Bind') errors.push('studio list: ' + JSON.stringify({ listed, narrowed, ticked }));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('.studio-picker .btn.primary'); await p.waitForTimeout(150);
  await p.click('.anime-filters ~ * .btn.primary, .sheet .btn.primary'); await p.waitForTimeout(900);
  // (A studio's works are asked for first, and the questions go one after another: the search itself comes when those have answered.)
  for (let i = 0; i < 60 && !(globalThis.__al || []).some((b) => /tag_in/.test(b.query) && b.variables.tags); i++) await p.waitForTimeout(200);
  const asked = (globalThis.__al || []).filter((b) => /tag_in/.test(b.query)).pop();
  const activeChips = await p.$$eval('.anime-active .chip', (r) => r.map((x) => x.innerText.trim()));
  console.log('search vars:', JSON.stringify(asked && asked.variables), 'active:', activeChips.join(' | '), 'cards:', await p.$$eval('.anime-grid .anime-card, .anime-grid > *', (r) => r.length));
  // A studio chosen with the genres: the search kept to its works, by id; its chip among the active ones.
  if (!asked || JSON.stringify(asked.variables.ids) !== '[1,2,3]' || !activeChips.includes('MAPPA') || !activeChips.includes('Studio Bind')) errors.push('studio filter: ' + JSON.stringify(asked && asked.variables.ids));
  if (!asked || JSON.stringify(asked.variables.genres) !== '["Fantasy"]' || JSON.stringify(asked.variables.tags) !== '["Isekai"]' || JSON.stringify(asked.variables.notTags) !== '["Magic"]') errors.push('tag search');
  console.log(errors.length ? 'errors ' + JSON.stringify(errors) : 'all passed');
  await br.close(); web.close(); repo.close(); process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.message)); process.exit(1); });
