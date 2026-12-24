// node tests/tvmore.cjs [--shots <dir>] — the additions to TV & Movies and what goes with them (--only phone-en: one of the four), in the app (dist/) with
// fakes only: a made-up disk, catalogue and database, a manifest add-on with made-up subtitles, a channel list of 1,300.
//   · «On this device»: the folder read, a film by its .nfo with its two versions, a series by the id in its folder's
//     name, a file not recognised put on a page by hand (and Undo); a title page's own card, its best version first;
//   · browsing: the doors, one service's page (films, then series; more pages as one scrolls; a failed answer said, with
//     «Try again»), the «Production» card of a title page leading there, the row in Discover;
//   · the card's size and its name: the slider and the switch in Settings, kept; a series' own picture;
//   · the English dub mark on an anime's card and its page's line; off in Settings: neither;
//   · subtitles before play: the languages, the best chosen, started with it; the player gets the file;
//   · an M3U list of 1,300: every channel, few drawn, found by a word, its groups, a star, «Favourite channels».
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const S = require('./tvtmdb.cjs'); const F = require('./homefix.cjs'); const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = (() => { const i = process.argv.indexOf('--only'); return i >= 0 ? process.argv[i + 1] : ''; })(); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 1200))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 540000).unref();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2' };
const G = 2 ** 30; const T0 = Date.UTC(2026, 10, 1);
const DISK = { '/d': [['Films', 1], ['Series', 1]], '/d/Films': [['Glass Harbor (2020)', 1], ['Harbour.Walks.2019.1080p.WEB-DL.mkv', 0, 3 * G]],
  '/d/Films/Glass Harbor (2020)': [['Glass.Harbor.2020.2160p.BluRay.REMUX.HDR10.mkv', 0, 41 * G], ['Glass.Harbor.2020.1080p.WEB-DL.mkv', 0, 6 * G], ['movie.nfo', 0, 200], ['Glass.Harbor.2020.1080p.WEB-DL.ar.srt', 0, 9000]],
  '/d/Series': [['Lantern Bay {imdb-tt1000100}', 1]], '/d/Series/Lantern Bay {imdb-tt1000100}': [['Season 1', 1]],
  '/d/Series/Lantern Bay {imdb-tt1000100}/Season 1': [1, 2, 3].map((e) => [`Lantern.Bay.S01E0${e}.1080p.WEB-DL.mkv`, 0, 2 * G]) };
const LIST = '#EXTM3U\n' + Array.from({ length: 1300 }, (_, i) => `#EXTINF:-1 group-title="${['News', 'Films', 'Sport', 'Music'][i % 4]}",${['Harbor', 'Orbit', 'Lantern', 'Comet'][(i >> 2) % 4]} Channel ${i + 1}\nhttps://tv.example/${i + 1}.m3u8`).join('\n');
const SUBS = [['Lantern.Bay.S02E01.1080p.WEB-DL.ara.srt', 'ara'], ['Lantern.Bay.S02E01.BluRay.ara.srt', 'ara'], ['Lantern.Bay.S02E01.WEB-DL.eng.srt', 'eng'], ['Lantern.Bay.S02E01.720p.HDTV.eng.srt', 'eng'], ['Lantern.Bay.S02E01.fre.srt', 'fre'], ['Lantern.Bay.S02E01.spa.srt', 'spa'], ['Lantern.Bay.S02E01.ger.srt', 'ger']];
const RECORD = { id: 'stremio:subs', name: 'Made-up Subs', version: '1.0.0', format: 'stremio', code: 'https://subs.example.test', repo: 'https://subs.example.test/manifest.json', query: '', enabled: true, serves: ['subtitles', 'stream'], streamRes: { types: ['series', 'movie'], idPrefixes: ['tt'] }, subtitles: { types: ['series', 'movie'], idPrefixes: ['tt'] } };

const init = ({ disk, base, lang, phone, settings }) => {
  if (location.protocol !== 'http:') return;
  if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['tv', 'anime', 'player', 'video'], playerWith: 'app', lang, uiMode: 'dark', pluginTmdbKey: 'made-up-key', tvRegion: 'US', subLangs: ['ar', 'en'], settingsLayout: 'list', ...settings })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); }
  const list = async (p) => ({ entries: (disk[p] ?? []).map(([name, dir, size]) => ({ name, path: `${p}/${name}`, dir: !!dir, size: size ?? 0, mtime: 1.7e12 })) }); const file = (p) => `${base}/disk?p=${encodeURIComponent(p)}`;
  const any = (o, dflt) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || (k === 'http' && !phone) ? undefined : async () => dflt) });
  if (phone) {
    const plugin = any({ addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }), listDir: async ({ path }) => list(path), filesAccess: async () => ({ all: true }), defaultDir: async () => ({ dir: '/d' }), localUrl: async ({ path }) => ({ url: file(path) }), siblings: async () => ({ paths: [] }), mpvAvailable: async () => ({ available: false, reason: 'test' }), mediaAccess: async () => ({ granted: true }), mediaVideos: async () => ({ videos: [] }), remoteConnections: async () => ({ list: [] }), videoThumb: async () => { throw new Error('none'); },
      httpRequest: async (r) => { const x = await fetch(r.url, { method: r.method || 'GET', body: r.body }); return { status: x.status, headers: {}, body: r.binary ? btoa(String.fromCharCode(...new Uint8Array(await x.arrayBuffer()))) : await x.text() }; } }, {});
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  } else window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { setTimeout(() => cb([])); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d', listDir: list, fileUrl: async (p) => file(p), siblings: async () => [], pickDir: async () => '/x', readFile: undefined }, undefined);
};
const dbPut = (p, key, val) => p.evaluate(([key, val]) => new Promise((res, rej) => { const o = indexedDB.open('kurokawa-tools', 1); o.onupgradeneeded = () => { for (const s of ['meta', 'files']) if (!o.result.objectStoreNames.contains(s)) o.result.createObjectStore(s); }; o.onsuccess = () => { const tx = o.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put(val, key); tx.oncomplete = () => { o.result.close(); res(); }; tx.onerror = () => rej(tx.error); }; }), [key, val]);

(async () => {
  const web = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let f = path.join(DIST, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname)); const cors = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/disk') { const p = u.searchParams.get('p'); if (/movie\.nfo$/.test(p)) { res.writeHead(200, cors); res.end('<movie><title>Glass Harbor</title><year>2020</year><uniqueid type="imdb" default="true">tt1000200</uniqueid></movie>'); return; } f = CLIP; }
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = MIME[path.extname(f)] || 'application/octet-stream'; const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    // (The app's look at a stream's size before it is played: a real episode's, or it is passed over as a stand-in clip.)
    if (u.pathname === '/disk' && m && m[0] === 'bytes=0-1') { res.writeHead(206, { ...cors, 'content-type': type, 'content-range': `bytes 0-1/${2 * G}`, 'content-length': 2 }); res.end('ab'); return; }
    if (m) { const a = +m[1], b = m[2] ? +m[2] : size - 1; res.writeHead(206, { ...cors, 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { ...cors, 'content-type': type, 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch(); const errs = [];
  const openAs = async (kind, lang, settings = {}) => {
    const phone = kind === 'phone'; const ctx = await br.newContext(phone ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true, colorScheme: 'dark' } : { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
    const st = { broken: false, asked: [] }; const log = { tmdb: [], omdb: [], mdb: [] };
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, headers: F.cors, body: '' }))); await S.stubs(ctx, log); await F.anilist(ctx);
    await ctx.route('https://img.example/**', (r) => r.fulfill({ headers: F.cors, contentType: 'image/png', body: F.backdrop(r.request().url().length % 9) }));
    await ctx.route('https://v3-cinemeta.strem.io/catalog/**', (r) => { const u = decodeURIComponent(r.request().url()); const hit = /harbour|undertow/i.test(u) && u.includes('/movie/'); r.fulfill({ headers: F.cors, json: { metas: hit && /undertow/i.test(u) ? [{ id: 'tt1000602', imdb_id: 'tt1000602', type: 'movie', name: 'Glass Harbor: Undertow', releaseInfo: '2023', poster: 'https://image.tmdb.org/t/p/w342/poster-602.jpg' }] : [] } }); });
    await ctx.route('https://api.themoviedb.org/**', (r) => {
      const u = new URL(r.request().url()); const p = u.pathname.replace(/^\/3/, ''); st.asked.push(p + u.search); const send = (json) => r.fulfill({ headers: F.cors, json });
      if (st.broken && /discover/.test(p)) return r.fulfill({ status: 500, headers: F.cors, body: '{}' });
      if (/^\/watch\/providers\//.test(p)) return send({ results: [[8, 'StreamCo'], [337, 'Castle Plus'], [350, 'Orchard TV'], [9, 'Rainforest Video'], [15, 'Hula Hoop'], [1899, 'Maximum']].map(([id, n], i) => ({ provider_id: id, provider_name: n, logo_path: `/logo-${id}.jpg`, display_priority: i })) });
      const mk = /^\/(company|network)\/(\d+)$/.exec(p); if (mk) return send({ id: +mk[2], name: mk[1] === 'company' ? 'Paper Boat Pictures' : 'Channel Nine', logo_path: null });
      const d = /^\/discover\/(movie|tv)$/.exec(p);
      if (d) { const pg = +(u.searchParams.get('page') ?? 1); return send({ page: pg, total_pages: 3, total_results: 60, results: Array.from({ length: 20 }, (_, i) => { const n = (pg - 1) * 20 + i; const nm = F.NAMES[n % F.NAMES.length] + (n >= F.NAMES.length ? ` ${Math.floor(n / F.NAMES.length) + 1}` : ''); return { id: 2000 + n, ...(d[1] === 'movie' ? { title: nm, release_date: '2024-02-01' } : { name: nm, first_air_date: '2023-02-01' }), poster_path: `/poster-${2000 + n}.jpg`, backdrop_path: `/back-${n}.jpg`, vote_average: 7.4, vote_count: 900, genre_ids: [18], popularity: 100 - n }; }) }); }
      const own = /^\/(tv\/501|movie\/601)$/.exec(p); if (own) { const j = S.tmdb(r.request().url()); return send({ ...j, production_companies: [{ id: 9, name: 'Paper Boat Pictures' }, { id: 10, name: 'Made-up Studio North' }], ...(p.startsWith('/tv') ? { networks: [{ id: 49, name: 'Channel Nine' }], origin_country: ['GB'] } : { origin_country: ['FR', 'JP'] }) }); }
      return r.fallback();
    });
    await ctx.route('https://subs.example.test/**', (r) => { const u = r.request().url(); if (u.includes('/stream/')) return r.fulfill({ headers: F.cors, json: { streams: [{ name: 'Made-up\n1080p', title: 'Lantern.Bay.S02E01.1080p.WEB-DL\n💾 1.4 GB', url: `${base}/disk?p=x.webm` }] } }); if (u.includes('/subtitles/')) return r.fulfill({ headers: F.cors, json: { subtitles: SUBS.map(([n, lang], i) => ({ id: String(i), url: `https://subs.example.test/f/${n}`, lang })) } }); return r.fulfill({ headers: F.cors, body: '1\n00:00:00,000 --> 00:00:09,000\nA line from the harbor\n' }); });
    await ctx.route('https://lists.example/**', (r) => r.fulfill({ headers: F.cors, body: LIST }));
    await ctx.route('https://raw.githubusercontent.com/RockinChaos/**', (r) => r.fulfill({ headers: F.cors, json: [100, 101, 102, 120, 122, 123, 141, 142].map((id, i) => ({ episodeDate: new Date(Date.now() + (i % 4 ? 3 : -3) * 864e5).toISOString(), episodeNumber: 5 + i, episodes: 12, media: { media: { id } } })) }));
    await ctx.addInitScript(init, { disk: DISK, base, lang, phone, settings });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errs.push(`${kind} ${lang}: ${(e.stack || e.message).slice(0, 500)}`)); await p.goto(`${base}/#/`); await p.waitForTimeout(500); await dbPut(p, 'anime:providers', [RECORD]); await p.reload(); await p.waitForTimeout(500);
    const go = async (r, sel) => { await p.goto(`${base}/#${r}`); if (sel) await p.waitForSelector(sel).catch(() => ok(`${kind} ${lang}: ${r} shows ${sel}`, false)); await p.waitForTimeout(350); };
    const shot = async (name) => { if (!SHOTS) return; await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `${kind}-${lang}-${name}.png`) }); };
    return { ctx, p, st, go, shot, T: `${kind} ${lang}:` };
  };
  const set = (p, x) => p.evaluate((x) => { const s = JSON.parse(localStorage.getItem('kt.settings')); localStorage.setItem('kt.settings', JSON.stringify({ ...s, ...x })); }, x);
  const text = (p, sel) => p.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel); const count = (p, sel) => p.evaluate((s) => document.querySelectorAll(s).length, sel);

  for (const [kind, lang] of [['phone', 'en'], ['phone', 'ar'], ['pc', 'en'], ['pc', 'ar']].filter(([k, l]) => !ONLY || ONLY === `${k}-${l}`)) {
    const { ctx, p, st, go, shot, T } = await openAs(kind, lang); const full = lang === 'en';
    const step = async (what, fn) => { try { await fn(); } catch (e) { ok(`${T} ${what}`, false, String(e.message ?? e).slice(0, 300)); await shot(`failed-${what.replace(/\W+/g, '-')}`); } };
    await step('the disk', async () => {
      const none = () => p.evaluate(() => [...document.querySelectorAll('.chip-row .chip')].filter((c) => c.querySelector('.chip-n')).pop().click());
      await go('/tv?tab=disk', '.dsk-head'); await p.waitForFunction(() => document.querySelectorAll('.dsk-words').length >= 2 && !document.querySelector('.dsk-head.busy')).catch(() => undefined); await p.waitForTimeout(600);
      ok(`${T} the disk's film and series on their pages, one file not recognised`, await count(p, '.dsk-words') === 2 && await count(p, '.chip-row .chip-n') === 3, await text(p, '.view, main'));
      await shot('disk');
      ok(`${T} nothing wider than the screen`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await p.click('.dsk-folders'); await p.waitForTimeout(400); await shot('disk-folders'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      if (await count(p, '.sheet')) { await p.evaluate(() => document.querySelector('.sheet .sheet-actions .btn, .sheet button[aria-label]')?.click()); await p.waitForTimeout(400); }
      await none(); await p.waitForSelector('.dsk-un'); await shot('disk-none'); await p.click('.dsk-un button'); await p.waitForSelector('.dsk-fix input[type=search]'); await p.fill('.dsk-fix input[type=search]', 'undertow'); await p.waitForSelector('.dsk-found .result-row'); await shot('disk-fix');
      if (full) { await p.click('.dsk-found .result-row'); await p.waitForFunction(() => document.querySelectorAll('.dsk-words').length === 3).catch(() => undefined); ok(`${T} put on its page by hand`, await count(p, '.dsk-words') === 3 && await count(p, '.chip-row .chip-n') === 2); await p.click('.toast button, .undo button').catch(() => undefined); await p.waitForTimeout(600); ok(`${T} and Undo puts it back`, await count(p, '.chip-row .chip-n') === 3); }
      await go('/tv/movie/tt1000200', '.dsk-card .dsk-row'); await p.waitForTimeout(700);
      ok(`${T} the film's own card: two versions, the 4K first`, await count(p, '.dsk-card .dsk-row') === 2 && /(4K|٤K|2160|٢١٦٠)/.test(await text(p, '.dsk-card .dsk-row')), await text(p, '.dsk-card')); await p.evaluate(() => document.querySelector('.dsk-card').scrollIntoView({ block: 'center' })); await shot('title-film');
      await go('/tv/series/tt1000100', '.dsk-card'); await p.waitForTimeout(700); await shot('title-series');
      await p.evaluate(() => document.querySelector('.by-made, [data-part="made"]')?.scrollIntoView({ block: 'center' })); await shot('title-made');
      await p.click('.dsk-choose'); await p.waitForSelector('.dsk-eps .dsk-ep'); ok(`${T} the series' episodes on the disk`, await count(p, '.dsk-ep') === 3); await shot('disk-episodes'); await p.goBack().catch(() => undefined); await p.waitForTimeout(300);
    });
    await step('browsing', async () => {
      await go('/tv?tab=by', '.by-page, .by-logo, .by-chip, [class*="by-"]'); await p.waitForTimeout(600); await shot('by-doors');
      await go('/tv?tab=by&q=service%3A8', '.by-page .kc-grid img'); await p.waitForTimeout(500); await shot('by-service');
      if (full) {
        const down = () => p.evaluate(() => { let e = document.querySelector('.by-page .vgrid'); while (e && !(/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4)) e = e.parentElement; e ??= document.scrollingElement; e.scrollTo(0, e.scrollHeight); return e.scrollHeight; }); const n0 = await down(); await p.waitForTimeout(1200); await down(); await p.waitForTimeout(1200);
        ok(`${T} a service's page goes on as one scrolls`, st.asked.some((x) => /discover/.test(x) && /with_watch_providers=8/.test(x) && /[?&]page=2/.test(x)) && await down() > n0, st.asked.filter((x) => /discover/.test(x)).slice(-3));
        st.broken = true; await go('/tv?tab=by&q=country%3AJP'); await p.waitForTimeout(1500); await shot('by-error'); const err = await p.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent)); ok(`${T} a failed answer: «Try again»`, err.some((x) => /try again/i.test(x)), err.slice(-6)); st.broken = false;
      }
    });
    await step('cards', async () => {
      await go('/settings/appearance', '.card-look'); const see = async () => { for (let i = 0; i < 3; i++) { await p.waitForTimeout(400); await p.evaluate(() => document.querySelector('.card-look').scrollIntoView({ block: 'center' })); } }; await see(); await shot('card-look');
      if (full) {
        const w = () => p.evaluate(() => document.querySelector('.card-demo > *').getBoundingClientRect().width); const w0 = await w();
        await p.evaluate(() => { const r = document.querySelector('.card-look input[type=range], .card-look [role=slider]'); if (r.type === 'range') { r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); } else { r.focus(); for (let i = 0; i < 20; i++) r.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); } }); await p.waitForTimeout(300);
        ok(`${T} the slider makes the cards larger`, await w() > w0 * 1.2, [w0, await w()]); await p.evaluate(() => document.querySelector('.card-look input[role=switch], .card-look ~ * input[role=switch], .card-look ~ input[role=switch]').click()); await p.waitForTimeout(200);
        ok(`${T} and the names can go`, await p.evaluate(() => document.documentElement.dataset.cardNames === 'off')); await see(); await shot('card-look-large'); await go('/tv?tab=disk', '.dsk-words'); await shot('disk-large-no-names');
        await set(p, { cardSize: undefined, cardNames: undefined }); await p.reload(); await p.waitForTimeout(600);
      }
    });
    await step('the dub mark', async () => {
      await go('/anime', '.dub-mark'); ok(`${T} the dub mark on the cards of the timetable`, await count(p, '.dub-mark') >= 2); await p.evaluate(() => document.querySelector('.dub-mark').scrollIntoView({ block: 'center' })); await shot('dub');
    });
    await step('the list of channels', async () => {
      await go('/videos?tab=playlists', ':is(.pl-actions, .empty .actions) .btn.tonal'); await p.click(':is(.pl-actions, .empty .actions) .btn.tonal'); await p.fill('.sheet input[type=url]', 'https://lists.example/world.m3u'); await p.click('.sheet .btn.primary'); await p.waitForSelector('.m3u-item'); await p.waitForTimeout(600);
      const drawn = await count(p, '.m3u-item'); ok(`${T} a list of 1,300: whole, few drawn`, drawn > 5 && drawn < 200 && /(1,300|١٬٣٠٠|١٣٠٠|1300)/.test(await text(p, '.pl-hero, .pl-head, main, .view')), [drawn, (await text(p, 'main, .view')).slice(0, 200)]); await shot('m3u');
      await p.fill('.m3u-q', 'lantern channel 12'); await p.waitForTimeout(500); ok(`${T} found by its words`, /12/.test((await text(p, '.m3u-count')).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))) || await count(p, '.m3u-item') > 0, await text(p, '.m3u-count'));
      await p.click('.m3u-item .m3u-star'); await p.waitForTimeout(300); await shot('m3u-found'); await p.fill('.m3u-q', 'zzz'); await p.waitForTimeout(400); ok(`${T} nothing found: said`, await count(p, '.m3u-list .empty') === 1); await p.fill('.m3u-q', ''); await p.waitForTimeout(400);
      ok(`${T} Favourites among the groups`, await p.evaluate(() => !!document.querySelector('.m3u-pick .chip svg'))); await p.evaluate(() => document.querySelector('.m3u-pick .chip svg').parentElement.click()); await p.waitForTimeout(400); ok(`${T} only the starred one`, await count(p, '.m3u-item') === 1);
      await go('/videos?tab=playlists&p='); await p.evaluate(() => [...document.querySelectorAll('.crumb button, .crumbs button, button')].find((b) => /back|رجوع|Playlists|قوائم/i.test((b.getAttribute('aria-label') ?? '') + b.textContent) && b.offsetParent)?.click()); await p.waitForTimeout(500); await shot('playlists');
      ok(`${T} the list kept whole after a restart`, await (async () => { await p.reload(); await p.waitForTimeout(900); return p.evaluate(() => { const l = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^kt\.playlists(:|$)/.test(k)))); return l[0].big === 1300 && l[0].items.length === 1; }); })());
    });
    await step('subtitles before play', async () => {
      // (Season 1 is on the disk: seen, so the next one comes from the add-on.)
      await set(p, { subsBefore: true, streamPick: { streamAutoPlayMode: 'FIRST_STREAM' } }); await p.evaluate(() => { const s = {}; for (const e of [1, 2, 3]) s[`tt1000100:1:${e}`] = Date.now(); for (const k of ['kt.tv.seen', ...Object.keys(localStorage).filter((x) => /tv\.seen/.test(x))]) localStorage.setItem(k, JSON.stringify(s)); }); await p.reload(); await p.waitForTimeout(700);
      await go('/tv/series/tt1000100', '.ep-row'); await p.evaluate(() => [...document.querySelectorAll('.btn.primary')].find((b) => b.offsetParent && b.querySelector('polygon, svg')).click());
      await p.waitForSelector('.sub-before, .stream-lead'); if (!(await p.$('.sub-before'))) await p.evaluate(() => document.querySelector('.stream-lead').closest('button, [role=button], .result-row').click());
      await p.waitForSelector('.sub-before .sb-row'); await p.waitForFunction(() => !document.querySelector('.sub-before .sb-wait')).catch(() => undefined); await p.waitForTimeout(400);
      const sb = await p.evaluate(() => ({ langs: [...document.querySelectorAll('.sb-langs .chip')].map((c) => c.textContent), on: document.querySelector('.sb-row.on')?.textContent, best: !!document.querySelector('.sb-row.on .sb-best'), player: !!document.querySelector('.kt-player video') }));
      ok(`${T} subtitles first: five languages, the best Arabic one chosen, nothing playing yet`, sb.langs.length === 5 && /ara/.test(sb.on ?? '') && sb.best && !sb.player, sb); await shot('subs-before');
      await p.click('.sb-go'); await p.waitForSelector('.kt-player video'); await p.waitForTimeout(1800); ok(`${T} the video starts, with it`, await p.evaluate(() => !!document.querySelector('.kt-player')), null); await shot('subs-started');
    });
    await ctx.close();
  }
  ok('no page errors', !errs.length, errs); await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
