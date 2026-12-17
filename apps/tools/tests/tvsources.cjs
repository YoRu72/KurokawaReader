// The torrent sites that also serve a film's or an episode's page (repo/tools/torrent-search: TorrentsDB, TheRARBG,
// Torrents-CSV, Internet Archive, and Nyaa's live-action section) run against made-up answers (tests/data/sources/)
// through a fake fetch — no site is ever asked; and the app's side of them (src/streams/sites.ts: which sites a
// title's page asks, what it tells them, which of their rows are that film or hold that episode, and the streams made
// of them), compiled with stubs. Checked per source: the address asked, what is read (hash, size, seeders, date, the
// file of a season pack), what is left out (another work, a hashless row), duplicates, one polite retry on 429, and a
// plain sentence — never a crash or an empty list — for a web page or an answer of an unknown shape.
const path = require('node:path'); const fs = require('node:fs'); const { pathToFileURL } = require('node:url'); const esb = require('esbuild');
const ROOT = path.join(__dirname, '..', '..', '..'); const REPO = path.join(ROOT, 'repo', 'tools'); const DATA = path.join(__dirname, 'data', 'sources'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const data = (f) => fs.readFileSync(path.join(DATA, f), 'utf8');
const mod = async (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
/** A fake fetch: `answer(url)` gives { status, body } (or throws); every address asked is kept. */
const fake = (answer) => { const asked = []; const f = async (url) => { asked.push(String(url)); const a = await answer(String(url), asked.length); return new Response(a.body ?? '', { status: a.status ?? 200 }); }; f.asked = asked; return f; };
const HEX = (c) => c.repeat(40);
const EP = { kind: 'series', title: 'Lantern Harbor', titles: ['Lantern Harbor'], imdb: 'tt9900001', season: 1, episode: 2 };
const FILM = { kind: 'movie', title: 'The Paper Lighthouse', titles: ['The Paper Lighthouse'], imdb: 'tt9900002', year: 1931 };
const ctx = (fetch, title, settings = {}) => ({ fetch, lang: 'en', settings, title });
const throwsWords = async (what, p, re) => { try { await p; ok(what, false, 'no error'); } catch (e) { ok(`${what}: «${String(e.message).slice(0, 90)}»`, re.test(e.message) && !/undefined|TypeError|is not a function/.test(e.message), e.message); } };
const PAGE = { body: '<!DOCTYPE html><html><title>Just a moment…</title></html>' };

(async () => {
  /* ---------- TorrentsDB ---------- */
  {
    const T = await mod('torrent-search/torrentsdb.mjs');
    let f = fake(() => ({ body: data('torrentsdb-lantern.json') }));
    const rs = await T.search('Lantern Harbor', ctx(f, EP));
    ok('TorrentsDB: the episode asked by its own id', f.asked.length === 1 && f.asked[0] === 'https://torrentsdb.com/stream/series/tt9900001:1:2.json', f.asked);
    ok('TorrentsDB: a bad hash, a nameless row and a copy left out', rs.length === 3 && new Set(rs.map((r) => r.magnet)).size === 3, rs.map((r) => r.title));
    const r1 = rs[0]; const r2 = rs.find((r) => r.magnet.includes(HEX('2')));
    ok('TorrentsDB: the release read (name, size, seeders, site, quality, sure of the episode)', r1.title === 'Lantern Harbor S01E02 1080p WEB-DL x264-QUAY' && r1.size === Math.round(1.5 * 1073741824) && r1.seeds === 41 && r1.date === 'EZTV' && r1.quality === '1080p' && r1.meta.exact === 'episode' && r1.meta.site === 'EZTV', r1);
    ok('TorrentsDB: a season pack\'s file named, with its index; the trackers in the magnet', r2.meta.fileIdx === 4 && r2.meta.file === 'S01E02. The Second Tide.mkv' && /&tr=udp%3A%2F%2Ftracker\.example\.test%3A6969/.test(r2.magnet) && !/dht/.test(r2.magnet), r2);
    ok('TorrentsDB: a file from the pack line when there is no file name hint', rs.find((r) => r.magnet.includes(HEX('3')))?.meta.file === 'Lantern.Harbor.S01E02.720p.mkv');
    f = fake(() => ({ body: JSON.stringify({ streams: [{ title: 'Lantern Harbor S01-S03 1080p\nFeaturettes/Season 2/Podcast 02.mkv\n📅 S01E02 👤 9 💾 110 MB ⚙️ X', infoHash: HEX('5'), fileIdx: 70 }] }) }));
    const px = (await T.search('', ctx(f, EP)))[0];
    ok('TorrentsDB: a pack\'s file with its folders kept for the app', px?.meta.file === 'Podcast 02.mkv' && px.meta.path === 'Featurettes/Season 2/Podcast 02.mkv' && !rs.find((r) => r.magnet.includes(HEX('1'))).meta.path, px?.meta);
    f = fake(() => ({ body: '{"streams":[]}' })); await T.search('', ctx(f, FILM));
    ok('TorrentsDB: a film asked by its IMDb id', f.asked[0] === 'https://torrentsdb.com/stream/movie/tt9900002.json', f.asked);
    f = fake(() => ({ body: '{"streams":[]}' }));
    ok('TorrentsDB: nothing to ask by (no IMDb id; a series without an episode): no request', (await T.search('Lantern Harbor', ctx(f, undefined))).length === 0 && (await T.search('x', ctx(f, { ...EP, episode: undefined }))).length === 0 && f.asked.length === 0);
    f = fake(() => ({ body: '{"streams":[]}' })); await T.search('tt9900002', ctx(f, undefined));
    ok('TorrentsDB: an IMDb id typed is asked as a film', f.asked[0]?.endsWith('/stream/movie/tt9900002.json'), f.asked);
    f = fake((u, n) => (n === 1 ? { status: 429 } : { body: data('torrentsdb-lantern.json') }));
    ok('TorrentsDB: one polite retry on 429', (await T.search('', ctx(f, EP))).length === 3 && f.asked.length === 2);
    f = fake(() => ({ status: 503 })); await throwsWords('TorrentsDB: still busy after the retry', T.search('', ctx(f, EP)), /TorrentsDB: HTTP 503/); ok('TorrentsDB: … asked twice, not more', f.asked.length === 2);
    f = fake(() => ({ status: 404 })); ok('TorrentsDB: an id it does not know is no result, not an error', (await T.search('', ctx(f, EP))).length === 0);
    f = fake(() => PAGE); await throwsWords('TorrentsDB: a web page', T.search('', ctx(f, EP)), /web page instead of its list/);
    f = fake(() => ({ body: '{"metas":[]}' })); await throwsWords('TorrentsDB: an unknown shape', T.search('', ctx(f, EP)), /shape this source does not know/);
  }
  /* ---------- TheRARBG ---------- */
  {
    const T = await mod('torrent-search/therarbg.mjs');
    let f = fake((u) => ({ body: data(/S01E02/.test(decodeURIComponent(u)) ? 'therarbg-lantern-ep.json' : 'therarbg-lantern-season.json') }));
    const rs = await T.search('Lantern Harbor', ctx(f, EP));
    ok('TheRARBG: an episode asked by name with S01E02 and with S01, in the TV category', f.asked.length === 2 && f.asked.includes('https://therarbg.to/get-posts/keywords:Lantern%20Harbor%20S01E02:category:TV/?format=json') && f.asked.includes('https://therarbg.to/get-posts/keywords:Lantern%20Harbor%20S01:category:TV/?format=json'), f.asked);
    ok('TheRARBG: another work (its IMDb id) and a hashless row left out; a copy in both answers once', rs.length === 4 && !rs.some((r) => r.magnet.includes(HEX('c'))) && rs.filter((r) => r.magnet.includes(HEX('b'))).length === 1, rs.map((r) => r.title));
    const b = rs.find((r) => r.magnet.includes(HEX('b')));
    ok('TheRARBG: the release read (lower-case hash, size, seeders, peers, date, quality, the work matched)', b.magnet.startsWith(`magnet:?xt=urn:btih:${HEX('b')}&dn=`) && b.size === 1710612736 && b.seeds === 55 && b.peers === 4 && b.date === new Date(1797100000 * 1000).toISOString().slice(0, 10) && b.quality === '1080p' && b.meta?.exact === 'title', b);
    ok('TheRARBG: seeders first', rs.every((r, i) => !i || rs[i - 1].seeds >= r.seeds), rs.map((r) => r.seeds));
    f = fake(() => ({ body: '{"results":[]}' })); await T.search('', ctx(f, FILM));
    ok('TheRARBG: a film by its IMDb id in the films category', f.asked.length === 1 && f.asked[0] === 'https://therarbg.to/get-posts/keywords:tt9900002:category:Movies/?format=json', f.asked);
    f = fake(() => ({ body: '{"results":[]}' })); await T.search('lantern: harbor/2', ctx(f, undefined));
    ok('TheRARBG: what was typed, without a category, its colons and slashes dropped', f.asked[0] === 'https://therarbg.to/get-posts/keywords:lantern%20harbor%202/?format=json', f.asked);
    f = fake((u) => (/S01E02/.test(decodeURIComponent(u)) ? { status: 500 } : { body: data('therarbg-lantern-season.json') }));
    ok('TheRARBG: one ask failing, the other\'s rows kept', (await T.search('', ctx(f, EP))).length === 3);
    f = fake((u, n) => (n === 1 ? { status: 429 } : { body: '{"results":[]}' })); await T.search('', ctx(f, FILM));
    ok('TheRARBG: one polite retry on 429', f.asked.length === 2);
    f = fake(() => PAGE); await throwsWords('TheRARBG: a web page', T.search('', ctx(f, EP)), /web page instead of its list/);
    f = fake(() => ({ body: '{"detail":"x"}' })); await throwsWords('TheRARBG: an unknown shape', T.search('', ctx(f, FILM)), /shape this source does not know/);
  }
  /* ---------- Torrents-CSV ---------- */
  {
    const T = await mod('torrent-search/torrentscsv.mjs');
    let f = fake(() => ({ body: data('torrentscsv-lantern.json') }));
    const rs = await T.search('Lantern Harbor', ctx(f, EP, { size: 25 }));
    ok('Torrents-CSV: an episode by name with S01E02, the number of results asked', f.asked[0] === 'https://torrents-csv.com/service/search?q=Lantern%20Harbor%20S01E02&size=25', f.asked);
    ok('Torrents-CSV: a bad hash and a copy left out; seeders first', rs.length === 2 && rs[0].seeds === 80, rs.map((r) => r.title));
    const a = rs.find((r) => r.magnet.includes(HEX('4')));
    ok('Torrents-CSV: the site in front of a name dropped; size, seeders, date', a.title === 'Lantern Harbor S01E02 1080p WEB h264-QUAY' && a.size === 1610612736 && a.seeds === 20 && a.peers === 2 && a.date === new Date(1796000000 * 1000).toISOString().slice(0, 10), a);
    f = fake(() => ({ body: '{"torrents":[]}' })); await T.search('', ctx(f, FILM));
    ok('Torrents-CSV: a film by its name and year', new URL(f.asked[0]).searchParams.get('q') === 'The Paper Lighthouse 1931', f.asked);
    f = fake(() => ({ body: '{"torrents":[]}' })); ok('Torrents-CSV: an IMDb id typed (it has no id search): no request', (await T.search('tt9900002', ctx(f, undefined))).length === 0 && !f.asked.length);
    f = fake((u, n) => (n === 1 ? { status: 429 } : { body: data('torrentscsv-lantern.json') }));
    ok('Torrents-CSV: one polite retry on 429', (await T.search('', ctx(f, EP))).length === 2 && f.asked.length === 2);
    f = fake(() => PAGE); await throwsWords('Torrents-CSV: a web page', T.search('', ctx(f, EP)), /web page instead of its list/);
    f = fake(() => ({ body: '[1,2]' })); await throwsWords('Torrents-CSV: an unknown shape', T.search('', ctx(f, EP)), /shape this source does not know/);
  }
  /* ---------- Internet Archive ---------- */
  {
    const T = await mod('torrent-search/archive.mjs');
    // (Each item's page: the same made-up files under its own identifier.)
    const item = (id) => { const j = JSON.parse(data('archive-item.json')); j.metadata.identifier = id; return JSON.stringify(j); };
    let f = fake((u) => ({ body: u.includes('/advancedsearch.php') ? data('archive-search.json') : item(decodeURIComponent(u.split('/metadata/')[1])) }));
    const rs = await T.search('', ctx(f, FILM));
    const q = new URL(f.asked[0]).searchParams.get('q');
    ok('Archive: a film asked by its name and year among the feature films', /collection:feature_films/.test(q) && /title:\(The Paper Lighthouse\)/.test(q) && /year:\[1930 TO 1932\]/.test(q), q);
    ok('Archive: only the items whose title is the film\'s opened (not its trailer)', f.asked.length === 3 && f.asked.includes('https://archive.org/metadata/paper_lighthouse_1931') && f.asked.includes('https://archive.org/metadata/PaperLighthouse1931_restored') && !f.asked.some((u) => /trailer/.test(u)), f.asked);
    const mine = rs.filter((r) => r.link === 'https://archive.org/details/paper_lighthouse_1931');
    ok('Archive: the uploaded video files and the best copy the Archive made (no 512kb, iPod or PSP copy, no Ogg copy, picture, subtitles or torrent)', JSON.stringify(mine.map((r) => r.meta.file).sort()) === JSON.stringify(['HD/Paper Lighthouse 1080.mp4', 'PaperLighthouse.ia.mp4', 'PaperLighthouse.mp4']), mine.map((r) => r.meta.file));
    { // (An item with an unplayable upload — only device copies play —, and one with a small or unmeasured upload.)
      const items = { a: [{ name: 'Lighthouse.avi', source: 'original', height: '480' }, { name: 'Lighthouse_512kb.mp4', format: '512Kb MPEG4', source: 'derivative', height: '240' }, { name: 'Lighthouse_ipod.m4v', format: 'iPod Video', source: 'derivative', height: '240', size: '9' }],
        b: [{ name: 'Small.mp4', source: 'original', height: '240' }, { name: 'Wide.mp4', source: 'original', height: '800', width: '1920' }, { name: 'Unknown.mp4', source: 'original' }] };
      const g = fake((u) => ({ body: u.includes('/advancedsearch.php') ? JSON.stringify({ response: { docs: [{ identifier: 'a', title: 'The Paper Lighthouse' }, { identifier: 'b', title: 'The Paper Lighthouse' }] } }) : JSON.stringify({ metadata: { identifier: u.split('/metadata/')[1], title: 'The Paper Lighthouse' }, files: items[u.split('/metadata/')[1]] }) }));
      const xs = await T.search('', ctx(g, FILM)); const q = Object.fromEntries(xs.map((r) => [r.meta.file, r.quality ?? '']));
      ok('Archive: only device copies playable → one of them kept', xs.filter((r) => r.link.endsWith('/a')).length === 1, xs.map((r) => r.meta.file));
      ok('Archive: quality from the real picture — 240 lines is not 480p, a wide 1920×800 film is 1080p, an unmeasured file unnamed', q['Small.mp4'] === '240p' && q['Wide.mp4'] === '1080p' && q['Unknown.mp4'] === '', q); }
    const hd = mine.find((r) => r.quality === '1080p');
    ok('Archive: a direct address (its path encoded), size, quality from the height, said to be direct', hd && hd.url === 'https://archive.org/download/paper_lighthouse_1931/HD/Paper%20Lighthouse%201080.mp4' && hd.size === 1902907166 && !hd.magnet && hd.meta.direct === true && hd.meta.exact === 'title' && hd.title.startsWith('The Paper Lighthouse (1931) — '), hd);
    f = fake(() => ({ body: '{}' })); ok('Archive: a series is not asked', (await T.search('', ctx(f, EP))).length === 0 && !f.asked.length);
    f = fake(() => PAGE); await throwsWords('Archive: a web page', T.search('', ctx(f, FILM)), /web page instead of its search/);
    f = fake(() => ({ body: '{"items":[]}' })); await throwsWords('Archive: an unknown shape', T.search('', ctx(f, FILM)), /shape this source does not know/);
    f = fake((u, n) => (n === 1 ? { status: 429 } : { body: '{"response":{"docs":[]}}' })); await T.search('', ctx(f, FILM));
    ok('Archive: one polite retry on 429', f.asked.length === 2);
  }
  /* ---------- Nyaa, live-action section ---------- */
  {
    const N = await mod('torrent-search/nyaa.mjs');
    const f = fake(() => ({ body: `<rss><channel><item><title>[Grp] Lantern Harbor E02 [1080p]</title><guid>https://nyaa.si/view/1</guid><pubDate>Tue, 01 Oct 2024 10:00:00 -0000</pubDate><nyaa:seeders>9</nyaa:seeders><nyaa:leechers>1</nyaa:leechers><nyaa:infoHash>${HEX('6')}</nyaa:infoHash><nyaa:size>1.1 GiB</nyaa:size></item></channel></rss>` }));
    const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'index.json'), 'utf8')); const live = ix.addons.find((a) => a.id === 'torrent-search-nyaa-live');
    const settings = Object.fromEntries((live?.settings ?? []).map((s) => [s.id, s.value]));
    const rs = await N.search('Lantern Harbor', ctx(f, EP, settings));
    ok('Nyaa live action: its own section asked, with the title\'s name', new URL(f.asked[0]).searchParams.get('c') === '4_0' && /lantern harbor/i.test(new URL(f.asked[0]).searchParams.get('q')) && rs.length === 1, f.asked);
    const it = (t, c) => `<item><title>${t}</title><guid>https://nyaa.si/view/${c}</guid><nyaa:seeders>3</nyaa:seeders><nyaa:infoHash>${HEX(c)}</nyaa:infoHash><nyaa:size>1 GiB</nyaa:size></item>`;
    const rss = (...xs) => ({ body: `<rss><channel>${xs.join('')}</channel></rss>` });
    let g = fake(() => rss(it('Lantern.Harbor.S01E02.1080p.WEB', '1'), it('[Grp] Lantern Harbor - E02 [720p]', '2'), it('Lantern Harbor EP02 1080p', '3'), it('[Raw] Harbor Lights - 02 [Lantern Edition]', '4'), it('The Lantern of Harbor Street E02', '5')));
    const ls = await N.search('Lantern Harbor', ctx(g, EP, settings));
    ok('Nyaa live action: an episode asked as «S01E02», «E02» and «EP02» in one request', new URL(g.asked[0]).searchParams.get('q') === '(lantern harbor s01e02)|(lantern harbor e02)|(lantern harbor ep02)', g.asked);
    ok('Nyaa live action: only rows carrying the title\'s name kept', JSON.stringify(ls.map((r) => r.title)) === JSON.stringify(['Lantern.Harbor.S01E02.1080p.WEB', '[Grp] Lantern Harbor - E02 [720p]', 'Lantern Harbor EP02 1080p']), ls.map((r) => r.title));
    g = fake(() => rss()); await N.search('Lantern Harbor', ctx(g, { ...EP, season: 2 }, settings));
    ok('Nyaa live action: a later season asked as «S02E02» only (a row without a season is the first season\'s)', new URL(g.asked[0]).searchParams.get('q') === 'lantern harbor s02e02', g.asked);
    g = fake((u, n) => (n === 1 ? rss(it('[Raw] Harbor Lights - 02', '4')) : rss(it('Lantern Harbor 第2話', '7'))));
    const fb = await N.search('Lantern Harbor', ctx(g, EP, settings));
    ok('Nyaa live action: other works only in the first answer → the name asked as it is', g.asked.length === 2 && new URL(g.asked[1]).searchParams.get('q') === 'Lantern Harbor' && fb.length === 1 && fb[0].magnet.includes(HEX('7')), { asked: g.asked, fb: fb.map((r) => r.title) });
  }
  /* ---------- the app's side (src/streams/sites.ts) ---------- */
  {
    const STUBS = {
      addons: `export const loadIndex = async () => globalThis.__index; export const installed = (id) => globalThis.__installed.includes(id); export const needsApp = (a) => a.minApp === '99';`,
      'addons/search': `export const askSource = async (a, q, c) => { globalThis.__asked.push([a.id, q, c]); return globalThis.__rows; };`,
    };
    const stubPlugin = { name: 'stubs', setup(b) {
      b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
    } };
    const out = path.join(__dirname, '.tvsources-sites.mjs');
    await esb.build({ entryPoints: [path.join(SRC, 'streams', 'sites.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: out, plugins: [stubPlugin], logLevel: 'error' });
    try {
      const S = await import(pathToFileURL(out).href);
      const site = (id, more = {}) => ({ id, kind: 'torrent-search', name: id, version: '1', module: `torrent-search/${id}.mjs`, streams: true, ...more });
      globalThis.__index = { addons: [site('a'), site('b', { streams: undefined }), site('c'), site('d', { minApp: '99' }), site('e', { kind: 'subtitle-source' })] }; globalThis.__installed = ['a', 'b', 'd', 'e'];
      ok('sites: only the installed torrent sites marked for a title\'s page that this app can take', JSON.stringify((await S.titleSites()).map((a) => a.id)) === '["a"]');
      globalThis.__index = { addons: [site('a'), site('f', { serves: ['movie'] }), site('g', { serves: ['movie', 'series'] })] }; globalThis.__installed = ['a', 'f', 'g'];
      const ids = async (k) => JSON.stringify((await S.titleSites(k)).map((a) => a.id));
      ok('sites: a site of films only not asked (no empty chip) on an episode\'s page; asked on a film\'s', (await ids('series')) === '["a","g"]' && (await ids('movie')) === '["a","f","g"]', [await ids('series'), await ids('movie')]);
      const ep = { kind: 'title', type: 'series', metaId: 'tt9900001', season: 1, episode: 2, name: 'Lantern Harbor' };
      const film = { kind: 'title', type: 'movie', metaId: 'tt9900002', name: 'The Paper Lighthouse', year: 1931 };
      ok('sites: what a site is told of an episode', JSON.stringify(S.titleCtx(ep)) === JSON.stringify({ kind: 'series', title: 'Lantern Harbor', titles: ['Lantern Harbor'], imdb: 'tt9900001', season: 1, episode: 2 }), S.titleCtx(ep));
      ok('sites: nothing to tell (no name, not an IMDb id)', S.titleCtx({ kind: 'title', type: 'movie', metaId: 'kitsu:5' }) === null && S.titleCtx({ kind: 'title', type: 'movie', metaId: 'tt1' }).imdb === 'tt1');
      const fit = (n, t = ep, sure) => S.fits(n, t, sure);
      ok('fits: its own episode (also written 1x02)', fit('Lantern.Harbor.S01E02.1080p.WEB-DL') === 'one' && fit('Lantern Harbor 1x02 720p') === 'one' && fit('[Grp] Lantern Harbor E02 [1080p]') === 'one');
      ok('fits: another episode or season left out', fit('Lantern.Harbor.S01E03.1080p') === null && fit('Lantern.Harbor.S02E02.1080p') === null && fit('Lantern Harbor S03 1080p') === null);
      ok('fits: its season\'s pack, a pack of several seasons, a run of episodes around it', fit('Lantern Harbor S01 COMPLETE 1080p') === 'pack' && fit('Lantern Harbor S01-S03 1080p') === 'pack' && fit('Lantern Harbor S01E01-E05 720p') === 'pack', [fit('Lantern Harbor S01 COMPLETE 1080p'), fit('Lantern Harbor S01-S03 1080p'), fit('Lantern Harbor S01E01-E05 720p')]);
      ok('fits: another work that only names this one left out; the name with a country or year kept', fit('The Quiet Coast S01E02 Lantern Harbor 1080p') === null && fit('Lantern.Harbor.US.S01E02.720p') === 'one' && fit('Lantern Harbor (2024) S01E02 1080p') === 'one', [fit('Lantern.Harbor.US.S01E02.720p'), fit('Lantern Harbor (2024) S01E02 1080p')]);
      ok('fits: a site sure of the work: only the episode checked', fit('灯塔港 S01E02 1080p', ep, true) === 'one' && fit('灯塔港 S01E05 1080p', ep, true) === null);
      ok('fits: a film — its year, not a year far off, not an episode', fit('The.Paper.Lighthouse.1931.1080p.BluRay', film) === 'one' && fit('The Paper Lighthouse 1998 720p', film) === null && fit('The Paper Lighthouse S01E01', film) === null);
      { // (A name that only starts with the title's is another work; years read from the name, not the reader's guess.)
        const house = { ...ep, name: 'House' }; const lost = { ...ep, name: 'Lost' };
        ok('fits: another show starting with the same words left out («House of the Dragon» for «House», «Lost Girl» for «Lost»); the show with a country, year or season kept', fit('House.of.the.Dragon.S01E02.1080p.WEB', house) === null && fit('Lost.Girl.S01E02.720p', lost) === null && fit('House.S01E02.1080p', house) === 'one' && fit('House.US.S01E02', house) === 'one' && fit('House (2004) S01E02', house) === 'one' && fit('House.S01.1080p.BluRay', house) === 'pack' && fit('Lantern Harbor 灯塔港 S01E02 1080p') === 'one', [fit('House.US.S01E02', house), fit('House (2004) S01E02', house), fit('House.S01.1080p.BluRay', house), fit('Lantern Harbor 灯塔港 S01E02 1080p')]);
        const mv = (name, year) => ({ ...film, name, year });
        ok('fits: a sequel or another film with a year far off left out («Rocky II 1979» for «Rocky», «Alien 1979» for «Aliens»)', fit('Rocky.II.1979.1080p.BluRay', mv('Rocky', 1976)) === null && fit('Alien.1979.1080p', mv('Aliens', 1986)) === null && fit('Rocky.1976.1080p', mv('Rocky', 1976)) === 'one');
        ok('fits: a film with a year in its title kept on its own releases («Blade Runner 2049», «Wonder Woman 1984», «2012»)', fit('Blade.Runner.2049.2017.1080p.BluRay.x264', mv('Blade Runner 2049', 2017)) === 'one' && fit('Blade Runner 2049 (2017) 2160p', mv('Blade Runner 2049', 2017)) === 'one' && fit('Wonder.Woman.1984.2020.1080p', mv('Wonder Woman 1984', 2020)) === 'one' && fit('2012.2009.1080p', mv('2012', 2009)) === 'one' && fit('Blade.Runner.1982.1080p', mv('Blade Runner 2049', 2017)) === null, [fit('Blade.Runner.2049.2017.1080p.BluRay.x264', mv('Blade Runner 2049', 2017)), fit('Blade Runner 2049 (2017) 2160p', mv('Blade Runner 2049', 2017)), fit('Wonder.Woman.1984.2020.1080p', mv('Wonder Woman 1984', 2020)), fit('2012.2009.1080p', mv('2012', 2009))]);
        ok('fits: «Season 1-3» a pack of seasons 1 to 3, not episodes 1 to 3', fit('Lantern.Harbor.Season.1-3.1080p', { ...ep, season: 2, episode: 5 }) === 'pack' && fit('Lantern Harbor Seasons 1-3 1080p', { ...ep, season: 1, episode: 5 }) === 'pack' && fit('Lantern.Harbor.Season.1-3.1080p', { ...ep, season: 4, episode: 5 }) === null, [fit('Lantern.Harbor.Season.1-3.1080p', { ...ep, season: 2, episode: 5 }), fit('Lantern Harbor Seasons 1-3 1080p', { ...ep, season: 1, episode: 5 })]);
      }
      const src = { id: 'site:a', name: 'A', kind: 'provider' };
      const exact = S.asStream({ title: '灯塔港 第一季', magnet: `magnet:?xt=urn:btih:${HEX('2')}&dn=x`, size: 3e10, seeds: 7, source: 'x', meta: { exact: 'episode', file: 'S01E02. The Second Tide.mkv', fileIdx: 4, site: 'rutor' } }, ep, src);
      ok('stream: a sure row kept with its file and index, the site named, the hash and seeders read', exact && exact.infoHash === HEX('2') && exact.fileIdx === 4 && exact.filename === 'S01E02. The Second Tide.mkv' && exact.name === 'rutor' && exact.seeders === 7 && exact.release.accuracy === 'high' && exact.release.episode === 2, exact);
      const sure = (file) => S.asStream({ title: 'Lantern Harbor Complete S01-S05 1080p', magnet: `magnet:?xt=urn:btih:${HEX('9')}&dn=x`, source: 'x', meta: { exact: 'episode', file, fileIdx: 3 } }, ep, src);
      ok('stream: a sure row whose file names another season left out (a pack\'s extra, another season\'s «02»); a file that names none kept', sure('Lantern Harbor S05 02.mkv') === null && sure('Lantern Harbor - S02 Extra - Minisodes.mkv') === null && !!sure('Lantern Harbor S01 02.mkv') && !!sure('1x02 - Second Tide.mp4') && !!sure('Second Tide.mkv'));
      { // (TorrentsDB's wrong «sure» files: a pack's extras, the other show's episode in a two-show pack, a tiny file.)
        const row = (title, file, c, size, path) => ({ title, magnet: `magnet:?xt=urn:btih:${HEX(c)}&dn=x`, size, source: 'x', meta: { exact: 'episode', file, fileIdx: 1, ...(path ? { path } : {}) } });
        const one = (r, rows = [r]) => S.asStream(r, ep, src, rows);
        ok('stream: … «Featurettes/…», «Extras/», «Season 00/» left out; «Lantern Harbor Complete + Extras/Season 1/» kept', ['Featurettes/Season 2/Podcast 02.mkv', 'Extras/Lantern Harbor S01E02.mkv', 'Season 00/Lantern Harbor S01E02.mkv'].every((p) => one(row('Lantern Harbor Complete', p.split('/').pop(), 'a', 2e9, p)) === null) && !!one(row('Lantern Harbor Complete + Extras', 'Lantern Harbor S01E02.mkv', 'a', 2e9, 'Lantern Harbor Complete + Extras/Season 1/Lantern Harbor S01E02.mkv')));
        const duo = [row('The Quiet Coast - Lantern Harbor Complete Series', 'The Quiet Coast_S01E02_Mijo.mkv', 'b', 9e8, 'The Quiet Coast/S01/The Quiet Coast_S01E02_Mijo.mkv'), row('The Quiet Coast - Lantern Harbor Complete Series', 'Lantern Harbor_S01E02_Tide.mkv', 'b', 1.2e9, 'Lantern Harbor/S01/Lantern Harbor_S01E02_Tide.mkv')];
        ok('stream: in a two-show pack the other show\'s S01E02 left out, this show\'s kept', one(duo[0], duo) === null && one(duo[1], duo)?.filename === 'Lantern Harbor_S01E02_Tide.mkv', duo.map((r) => !!one(r, duo)));
        const qxr = [row('Lantern Harbor S01-S05 1080p', 'Podcast 02.mkv', 'c', 1.1e8), row('Lantern Harbor S01-S05 1080p', 'Lantern Harbor (2024) - S01E02 - Tide.mkv', 'c', 2.1e9), row('Lantern Harbor S01-S05 1080p', 'Lantern Harbor S01E02 sample.mkv', 'c', 3e7)];
        ok('stream: a pack\'s file without the show\'s name and episode, or far smaller, beside one with them, left out', one(qxr[0], qxr) === null && one(qxr[2], qxr) === null && !!one(qxr[1], qxr), qxr.map((r) => !!one(r, qxr)));
        const alone = one(row('Lantern Harbor S01-S05 1080p', 'Podcast 02.mkv', 'd', 1.1e8));
        ok('stream: alone, a file naming neither the show nor a season listed but not trusted (never picked by itself)', alone?.loose === true && alone.release.accuracy === 'medium' && !one(row('x', 'Lantern.Harbor.S01E02.mkv', 'e', 2e9)).loose && !one(row('x', 's01e02.avi', 'e', 2e9)).loose, alone);
      }
      { // (TheRARBG's films are matched by the IMDb id: a pack of several films tagged with it is still a pack.)
        const fr = (title) => S.asStream({ title, magnet: `magnet:?xt=urn:btih:${HEX('f')}&dn=x`, size: 9e9, source: 'x', meta: { exact: 'title' } }, film, src);
        const packs = ['The Paper Lighthouse 1-4 Pack 1931-1950 1080p', 'The Paper Lighthouse Collection 1080p BluRay', 'The Paper Lighthouse Trilogy 720p', 'The Paper Lighthouse Duology', 'The.Paper.Lighthouse.1931-1950.1080p'].map(fr);
        ok('stream: a film row naming a range, «Pack», «Collection», «Trilogy»… is a pack: listed, not trusted, not picked by itself', packs.every((x) => x && x.release.type === 'batch' && x.loose === true && x.release.accuracy === 'medium'), packs.map((x) => [x?.title, x?.release.type, x?.loose]));
        const solo = ['The.Paper.Lighthouse.1931.1080p.BluRay.DTS-HD.MA.5.1-GRP', 'The Paper Lighthouse 1931 2160p WEB-DL DDP5 1 H 265-GRP', 'The.Paper.Lighthouse.1931.1080p.x265-10bit'].map(fr);
        ok('stream: … a single film (audio «5.1», «x265-10bit») stays trusted', solo.every((x) => x && !x.loose && !x.release.type && x.release.accuracy === 'high'), solo.map((x) => [x?.title, x?.loose]));
        const coll = S.asStream({ title: 'The.Collection.2005.1080p.BluRay', magnet: `magnet:?xt=urn:btih:${HEX('f')}`, source: 'x', meta: { exact: 'title' } }, { ...film, name: 'The Collection', year: 2005 }, src);
        ok('stream: a film named «The Collection» is not a pack for its own name', coll && !coll.loose, coll);
      }
      const pack = S.asStream({ title: 'Lantern Harbor S01 COMPLETE 1080p WEB', magnet: `magnet:?xt=urn:btih:${HEX('D')}&dn=x`, seeds: 30, source: 'x' }, ep, src);
      ok('stream: a season pack marked as one (its file picked when it comes), resolution read', pack?.release.type === 'batch' && pack.resolution === 1080 && pack.release.accuracy === 'medium', pack?.release);
      ok('stream: a row with only a torrent file address, or another episode, left out', S.asStream({ title: 'Lantern Harbor S01E02', url: 'https://x.test/a.torrent', source: 'x' }, ep, src) === null && S.asStream({ title: 'Lantern Harbor S01E04', magnet: `magnet:?xt=urn:btih:${HEX('7')}`, source: 'x' }, ep, src) === null);
      const direct = S.asStream({ title: 'The Paper Lighthouse (1931) — PaperLighthouse.mp4', url: 'https://archive.org/download/p/PaperLighthouse.mp4', size: 8e8, quality: '480p', source: 'x', meta: { direct: true, exact: 'title', site: 'Internet Archive' } }, film, src);
      ok('stream: a direct file played by its address', direct && direct.url === 'https://archive.org/download/p/PaperLighthouse.mp4' && !direct.infoHash && direct.resolution === 480 && direct.release.url === direct.url, direct);
      globalThis.__asked = []; globalThis.__rows = [{ title: 'Lantern.Harbor.S01E02.1080p', magnet: `magnet:?xt=urn:btih:${HEX('1')}`, seeds: 3, source: 'a' }, { title: 'Lantern.Harbor.S01E09.1080p', magnet: `magnet:?xt=urn:btih:${HEX('8')}`, source: 'a' }];
      const got = await S.askSite(site('a'), ep, src);
      ok('askSite: asked by the name and told the title; its rows that are the episode as streams', globalThis.__asked.length === 1 && globalThis.__asked[0][1] === 'Lantern Harbor' && globalThis.__asked[0][2].episode === 2 && got.length === 1 && got[0].sourceId === 'site:a', { asked: globalThis.__asked, got: got.map((x) => x.title) });
      const tOut = path.join(__dirname, '.tvsources-trust.mjs');
      await esb.build({ entryPoints: [path.join(SRC, 'streams', 'trust.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: tOut, logLevel: 'error' });
      try { const U = await import(pathToFileURL(tOut).href); ok('trust: a row the app is not sure of is never picked by itself', U.untrusted({ infoHash: HEX('1'), title: 'x', size: 2e9, loose: true }) === 'not-sure-of-title' && U.untrusted({ infoHash: HEX('1'), title: 'x', size: 2e9 }) === null); } finally { fs.rmSync(tOut, { force: true }); }
    } finally { fs.rmSync(out, { force: true }); }
  }
  /* ---------- the catalogue ---------- */
  {
    const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'index.json'), 'utf8')); const by = Object.fromEntries(ix.addons.map((a) => [a.id, a]));
    const NEW = ['torrent-search-torrentsdb', 'torrent-search-therarbg', 'torrent-search-torrentscsv', 'torrent-search-nyaa-live', 'torrent-search-archive'];
    ok('catalogue: the new sites are the Torrent search add-on\'s, marked for title pages', NEW.every((k) => by['torrent-search'].children.includes(k) && by[k]?.kind === 'torrent-search' && by[k].parent === 'torrent-search' && by[k].streams === true), NEW.map((k) => by[k]?.id));
    ok('catalogue: each module exists, a description in all five languages', NEW.every((k) => fs.existsSync(path.join(REPO, by[k].module)) && by[k].description && ['ar', 'ja', 'ko', 'zh'].every((l) => by[k].descriptions?.[l])));
    ok('catalogue: each setting\'s label in all five languages', NEW.every((k) => (by[k].settings ?? []).every((s) => s.label && ['ar', 'ja', 'ko', 'zh'].every((l) => s.labels?.[l]))), NEW.flatMap((k) => (by[k].settings ?? []).filter((s) => !['ar', 'ja', 'ko', 'zh'].every((l) => s.labels?.[l])).map((s) => `${k}.${s.id}`)));
    ok('catalogue: the Internet Archive says it serves films only; the others serve both', JSON.stringify(by['torrent-search-archive'].serves) === '["movie"]' && NEW.filter((k) => k !== 'torrent-search-archive').every((k) => !by[k].serves));
    ok('catalogue: the sites already there are not marked (the built-in torrents carry them)', ix.addons.filter((a) => a.kind === 'torrent-search' && !NEW.includes(a.id)).every((a) => !a.streams));
  }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack); process.exit(1); });
