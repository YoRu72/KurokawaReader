// node tests/subsearchx.cjs [en|ar] [--shots <dir>] — the subtitle search and the Tracks tab, as Harbor's (S4b, S5b–S5d,
// S20, S21, S24), on a stubbed phone (390 × 844) and a computer (1258 × 800), dark; two made-up stand-in sources and a
// made-up show (nothing leaves 127.0.0.1):
//   · pure: the short release label (subs/releaseLabel.ts), the marquee's timing, the Wyzie source (off without a key,
//     its query, its rows, a refused key, nothing found);
//   · the search: each row's short label (the whole name its tooltip), its downloads; «Hide HI/SDH», «Forced only»,
//     «Sort by source» and «n of m»; a row's details; «Download to disk» (a download started); what was asked, the
//     filters, the results and the scroll kept when it opens again (no source asked again); the title suggestions (a
//     film and an anime, their kind and year), one picked searched as a film, «×» back to what is playing; the season
//     and episode steppers; «Too new» when the episode came out days ago and nothing was found;
//   · the phone's Tracks tab: each added subtitle's match in percent, «Better match · Use it», All/Embedded/External and
//     HI/Forced; every target ≥ 48 px;
//   · the computer's panel: a variant's short label, a long name sliding into view while pointed at.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const crypto = require('node:crypto'); const { pathToFileURL } = require('node:url');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 400000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nd = (x) => String(x ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const esb = require('esbuild');
const load = (file) => { const o = esb.buildSync({ entryPoints: [path.join(__dirname, '..', 'src', file)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };

const srt = (x) => `1\n00:00:00,000 --> 00:01:00,000\n${x}\n`;
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-subsearchx-'));
const SUBS = { 'Kumo.S01E01.1080p.WEB-DL-FLUX.en.srt': srt('FLUX EN'), 'Kumo.S01E01.720p.BluRay.x264.en.sdh.srt': srt('[RAIN] SDH EN'), 'Kumo.S01E01.WEBRip.ar.forced.srt': srt('FORCED AR'), 'got.srt': srt('GOT IT') };
for (const [n, b] of Object.entries(SUBS)) fs.writeFileSync(path.join(MEDIA, n), b);
const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const VIDEO = 'Kumo.S01E01.1080p.WEB-DL-FLUX.mkv';
const LONG = 'Kumo.S01E01.A.Very.Long.Release.Name.That.Never.Fits.In.One.Row.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTB';
const SHOW = { id: 7171, idMal: 7172, title: { romaji: 'Kumo', english: 'Kumo', native: 'Kumo', userPreferred: 'Kumo' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 6, season: 'FALL', seasonYear: 2025, startDate: { year: 2025, month: 10, day: 1 }, genres: [], averageScore: 70, popularity: 1, isAdult: false, siteUrl: 'https://anilist.co/anime/7171', nextAiringEpisode: null, mediaListEntry: null, duration: 24, description: '' };
const FILM = { imdb_id: 'tt9000001', name: 'Kumo the Film', releaseInfo: '2024', type: 'movie', poster: '' };
// (Two stand-in sources; what they answer is set by the test: localStorage «test.mode».)
const mod = (who) => `export async function search(q) {
  const B = globalThis.__subBase; const m = localStorage.getItem('test.mode') || 'good'; (globalThis.__subQ ??= []).push({ who: '${who}', kind: q.kind, ep: q.animeEpisode ?? q.episode });
  if (m === 'none') return [];
  const r = (title, language, extra) => ({ title, language, site: 'Stand-in ${who}', url: B + '/media/got.srt?n=' + encodeURIComponent(title), page: 'https://stand-in.invalid/${who}', episode: q.episode, ...extra });
  if ('${who}' === 'B') return [r('Kumo - 01 [Arabic]', 'ar', { downloads: 7 }), r('Kumo.S01E01.WEB.Signs.Forced', 'en', { forced: true })];
  return [r('Kumo.S01E01.1080p.WEB-DL-FLUX', 'en', { downloads: 12345 }), r('Kumo.S01E01.720p.BluRay.x264.SDH', 'en', { hi: true, downloads: 87 }), r('${LONG}', 'en', { downloads: 3 }),
    ...Array.from({ length: 22 }, (_, i) => r('Kumo.S01E01.Extra.' + (i + 1) + '.WEBRip-GRP', 'en', {}))]; }`;
const MODS = { A: mod('A'), B: mod('B') };

(async () => {
  // ---------- pure
  { const R = load('subs/releaseLabel.ts');
    ok('label: «WEB-DL · 1080p · FLUX» from a noisy name', R.releaseLabel('Kumo.S01E01.1080p.WEB-DL-FLUX.en.srt') === 'WEB-DL · 1080p · FLUX', R.releaseLabel('Kumo.S01E01.1080p.WEB-DL-FLUX.en.srt'));
    const remux = R.releaseLabel('Film.2019.2160p.UHD.BluRay.REMUX.HDR.HEVC.TrueHD.Atmos-FraMeSToR.mkv');
    ok('label: a remux with HDR and its codecs', remux === 'BluRay REMUX · 2160p · HDR · HEVC · TrueHD · Atmos · FRAMESTOR', remux);
    ok('label: a subtitle mark («.sdh.srt») never read as the group', R.releaseLabel('Kumo.S01E01.720p.BluRay.x264.en.sdh.srt') === 'BluRay · 720p · x264', R.releaseLabel('Kumo.S01E01.720p.BluRay.x264.en.sdh.srt'));
    ok('label: none for a name with no release words', R.releaseLabel('English') === undefined && R.releaseLabel('') === undefined);
    const M = load('ui/marquee.ts'); ok('marquee: 42 px a second, between 1.2 and 6 s', M.marqueeMs(0) === 1200 && M.marqueeMs(84) === 2000 && M.marqueeMs(1000) === 6000);
    const W = (await import(pathToFileURL(path.join(REPO, 'tools', 'subs', 'wyzie.mjs')).href)).default;
    const asked = []; const reply = (status, body) => async (u) => { asked.push(u); return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }); };
    const q = (fetch, extra = {}) => ({ title: 'Kumo', titles: ['Kumo'], kind: 'series', imdbId: 'tt9000002', season: 1, episode: 3, languages: ['en', 'ar'], fetch, ...extra });
    ok('Wyzie: off without a key (nothing asked, nothing failed)', (await W.search(q(reply(200, []), {}), { settings: {} })).length === 0 && asked.length === 0);
    const rows = await W.search(q(reply(200, [{ id: 1, url: 'https://x.invalid/1.srt', display: 'English', language: 'en', release: 'Kumo.S01E03.1080p.WEB-DL', isHearingImpaired: true, downloads: 42, source: 'opensubtitles' }, { url: '' }])), { settings: { apiKey: 'k-123' } });
    const u = new URL(asked[0]);
    ok('Wyzie: by IMDb id, season, episode, the languages and the key', u.origin + u.pathname === 'https://sub.wyzie.io/search' && u.searchParams.get('id') === 'tt9000002' && u.searchParams.get('season') === '1' && u.searchParams.get('episode') === '3' && u.searchParams.get('language') === 'en,ar' && u.searchParams.get('key') === 'k-123', asked[0]);
    ok('Wyzie: its rows (release, language, HI, downloads; no row without a file)', rows.length === 1 && rows[0].title === 'Kumo.S01E03.1080p.WEB-DL' && rows[0].language === 'en' && rows[0].hi === true && rows[0].downloads === 42 && rows[0].site === 'Wyzie', rows);
    let err = null; try { await W.search(q(reply(401, { message: 'bad key' })), { settings: { apiKey: 'nope' } }); } catch (e) { err = e; }
    ok('Wyzie: a refused key said as a key to fix (with where to get one)', err?.code === 'key' && /sub\.wyzie\.io/.test(err?.site ?? ''), err && { m: err.message, code: err.code });
    ok('Wyzie: nothing found is nothing, not a failure', (await W.search(q(reply(404, { message: 'No subtitles found' })), { settings: { apiKey: 'k' } })).length === 0);
  }

  // ---------- the app
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.wasm': 'application/wasm' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'text/plain; charset=utf-8';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
  });
  web.listen(0, '127.0.0.1'); await new Promise((r) => web.on('listening', r)); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'index.json'), 'utf8'));
  ok('the Wyzie source listed under Subtitles, with its key setting', ix.addons.find((a) => a.id === 'subtitles').children.includes('subs-wyzie') && ix.addons.find((a) => a.id === 'subs-wyzie')?.settings?.[0]?.id === 'apiKey');
  ix.addons = ix.addons.filter((a) => a.kind !== 'subtitle-source'); ix.addons.find((a) => a.id === 'subtitles').children = ['subs-a', 'subs-b'];
  for (const w of ['A', 'B']) ix.addons.push({ id: `subs-${w.toLowerCase()}`, kind: 'subtitle-source', parent: 'subtitles', name: `Stand-in ${w}`, description: 'A test source.', version: '1.0.0', module: `subs/standin${w}.mjs`, sha256: crypto.createHash('sha256').update(MODS[w]).digest('hex'), size: Buffer.byteLength(MODS[w]), icon: 'subtitles' });
  const recent = new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10);
  const answer = (o) => {
    if (/graphql\.anilist\.co/.test(o.url)) { const q = JSON.parse(o.body || '{}').query || ''; return { status: 200, headers: {}, body: JSON.stringify({ data: /Media\(id/.test(q) ? { Media: SHOW } : { Page: { pageInfo: { hasNextPage: false }, media: [SHOW] } } }) }; }
    if (/v3-cinemeta\.strem\.io\/catalog\/movie\/top\/search=/.test(o.url)) return { status: 200, headers: {}, body: JSON.stringify({ metas: [FILM] }) };
    if (/v3-cinemeta\.strem\.io\/meta\/movie\/tt9000001/.test(o.url)) return { status: 200, headers: {}, body: JSON.stringify({ meta: { ...FILM, released: '2024-05-01T00:00:00.000Z' } }) };
    if (/api\.ani\.zip\/mappings/.test(o.url)) return { status: 200, headers: {}, body: JSON.stringify({ episodes: { 1: { airdate: '2025-10-01', seasonNumber: 1, episodeNumber: 1 }, 3: { airdate: recent, seasonNumber: 1, episodeNumber: 3 } }, mappings: {} }) };
    const sv = /^http:\/\/127\.0\.0\.1:\d+\/media\/([^?]*)/.exec(o.url);
    if (sv) { const f = path.join(MEDIA, decodeURIComponent(sv[1])); if (fs.existsSync(f)) { const b = fs.readFileSync(f); return { status: 200, headers: {}, body: o.binary ? b.toString('base64') : b.toString('utf8') }; } }
    return { status: 404, headers: {}, body: '' };
  };
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const shotDir = SHOTS; if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

  for (const kind of (process.env.KT_ONLY ? [process.env.KT_ONLY] : ['phone', 'pc'])) {
    const PC = kind === 'pc'; const W = PC ? 1258 : 390, H = PC ? 800 : 844; const T = `${LANG} ${kind}:`;
    const ctx = await br.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, colorScheme: 'dark', ...(PC ? {} : { hasTouch: true, isMobile: true }) });
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    const shot = async (name) => { if (!shotDir) return; await sleep(400); await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.screenshot({ path: path.join(shotDir, `${name}-${PC ? 1258 : 390}-${LANG}.png`) }); };
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
      const u = r.request().url(); const m = /\/main\/repo\/(.*)$/.exec(u);
      if (m && m[1] === 'tools/index.json') return r.fulfill({ json: ix });
      const sm = m && /^tools\/subs\/standin([AB])\.mjs$/.exec(m[1]); if (sm) return r.fulfill({ body: MODS[sm[1]], contentType: 'text/plain' });
      if (m) { const f = path.join(REPO, m[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); }
      return r.fulfill({ status: 404, body: '' });
    });
    await p.exposeFunction('__http', (o) => answer(o));
    await p.addInitScript(([port, lang, pc]) => {
      if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime', 'subtitles', 'subs-a', 'subs-b'], playerWith: 'app', downloadDir: pc ? '/d' : '/sdcard/Download', settingsLayout: 'list', subLangs: ['en', 'ar'], lang, uiMode: 'dark', playerPauseOverlay: false })); localStorage.setItem('kt.player', JSON.stringify({ resume: 'never' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.firstrun', '1'); }
      globalThis.__subBase = `http://127.0.0.1:${port}`; globalThis.__added = [];
      const add = async (o) => { globalThis.__added.push(o); const task = { id: `s${globalThis.__added.length}`, kind: 'http', name: o.name || 'x', source: o.source, dir: o.dir || '/d', state: 'queued', done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: Date.now(), meta: o.meta }; return pc ? task : { task }; };
      if (pc) { const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) }); window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d', http: (o) => window.__http(o), add }); }
      else { const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), siblings: async () => ({ paths: [] }), filesList: async () => ({ exists: false, entries: [] }), httpRequest: async (o) => window.__http(o), add }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] }; }
    }, [port, LANG, PC]);
    await p.goto(`${BASE}/#/`); await sleep(1200);
    await p.evaluate(([url, name, subs]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url, name, subs, meta: { title: 'Kumo', anilistId: 7171, episode: 1 } } })), [`${BASE}/clip`, VIDEO, Object.keys(SUBS).filter((f) => f !== 'got.srt').map((f) => `${BASE}/media/${f}`)]);
    await p.waitForSelector('.kt-player video', { timeout: 15000 }); await sleep(2500);
    const clear = () => p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove()));
    const wake = async () => { await p.mouse.move(W / 2, H / 3); await p.mouse.move(W / 2 + 20, H / 3 + 20); await sleep(250); };
    const S = PC ? '.pcx-subpanel' : '.sheet';
    const openMenu = async () => {
      await clear(); await wake();
      if (PC) { await p.evaluate(() => (document.querySelector('[data-ctl="subs-menu"]') ?? document.querySelector('[data-ctl="subs"]'))?.click()); await p.waitForSelector('.pcx-subpanel', { timeout: 6000 }); }
      else { await p.evaluate(() => document.querySelector('.kt-top button[data-icon="subtitles"]')?.click()); await p.waitForSelector('.sheet .kt-sublist', { timeout: 10000 }); }
      await sleep(500);
    };
    const closeMenu = async () => { await p.keyboard.press('Escape'); await sleep(400); if (await p.$(S)) { await p.evaluate((s) => document.querySelectorAll(`${s}, .sheet-scrim, .scrim`).forEach((e) => e.remove()), S); await sleep(200); } };
    const openFind = async () => { if (PC) await p.click('.pcx-sp-fbtn[data-act="find"]'); else await p.click('.sheet .kt-subadd[data-act="find"]'); await p.waitForSelector(`${S} .pcx-sp-sform`); await p.waitForFunction((s) => document.querySelector(`${s} .pcx-pop-search-in`)?.value, S, { timeout: 8000 }).catch(() => undefined); await sleep(300); };
    const queries = () => p.evaluate(() => (globalThis.__subQ ?? []).length);
    const rows = () => p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-resrow`)].map((r) => ({ t: r.querySelector('.pcx-track-title').textContent, raw: r.querySelector('.pcx-track-title').title, meta: r.querySelector('.pcx-sp-meta').textContent, site: r.querySelector('.pcx-sp-meta > span').textContent })), S);
    const shown = () => p.evaluate((s) => nd0(document.querySelector(`${s} .pcx-sp-shown`)?.textContent ?? ''), S);
    await p.evaluate(() => { window.nd0 = (x) => String(x ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))); });

    // ---- the phone's Tracks tab (S4b) / the computer's variants (S20, S24)
    await openMenu();
    if (!PC) {
      const tr0 = await p.evaluate(() => ({ est: [...document.querySelectorAll('.sheet .kt-subrow')].map((r) => [r.querySelector('.name').textContent, r.querySelector('.kt-subsrc, .kt-submeta')?.textContent ?? '', r.querySelector('.kt-subest')?.textContent ?? null]), tabs: [...document.querySelectorAll('.sheet .kt-subfilt')].map((b) => [b.dataset.f, b.getBoundingClientRect().height, b.disabled]) }));
      ok(`${T} Tracks: each added subtitle with its match in percent`, tr0.est.length === 3 && tr0.est.every((r) => r[2] !== null), tr0.est);
      ok(`${T} Tracks: All / Embedded / External and HI / Forced, ≥ 48 px, Embedded off (none)`, tr0.tabs.map((x) => x[0]).join() === 'all,embedded,external,hideHI,forcedOnly' && tr0.tabs.every((x) => x[1] >= 48) && tr0.tabs[1][2] === true, tr0.tabs);
      // (the deaf one picked by hand as the main subtitle: then the FLUX one is offered as the better match. A switch
      // turned on beside a main one stacks it as the second — subTap.ts —, so the main one is turned off first.)
      const sdhRow = () => p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow')].find((r) => /sdh/i.test(r.textContent))?.classList.contains('on'));
      if (!(await sdhRow())) {
        await p.evaluate(() => document.querySelector('.sheet .kt-subrow.on input.kt-subsw')?.click()); await sleep(700);
        await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow')].find((r) => /sdh/i.test(r.textContent))?.querySelector('input.kt-subsw').click()); await sleep(700);
      }
      await closeMenu(); await openMenu();
      ok(`${T} the deaf subtitle on as the main one, by hand`, await sdhRow(), await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow')].map((r) => r.className + ' ' + r.textContent)));
      const bt = await p.evaluate(() => ({ text: document.querySelector('.sheet .kt-subbetter')?.textContent ?? '', h: document.querySelector('.sheet .kt-subbetter-use')?.getBoundingClientRect().height ?? 0 }));
      ok(`${T} «Better match · Use it» offered for the FLUX subtitle`, /FLUX/.test(bt.text) && bt.h >= 48, bt);
      await shot('tracks');
      await p.click('.sheet .kt-subbetter-use'); await sleep(800);
      const on = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow.on')].map((r) => r.textContent).join('|'));
      ok(`${T} «Use it»: the FLUX subtitle on, the offer gone`, /FLUX/.test(on) && !(await p.$('.sheet .kt-subbetter')), on);
      await p.click('.sheet .kt-subfilt[data-f="hideHI"]'); await sleep(300);
      const vis1 = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow')].filter((r) => !r.hidden).map((r) => r.textContent));
      ok(`${T} HI/SDH off: the deaf subtitle hidden`, vis1.length === 2 && !vis1.some((x) => /sdh/i.test(x)), vis1);
      await p.click('.sheet .kt-subfilt[data-f="hideHI"]'); await p.click('.sheet .kt-subfilt[data-f="forcedOnly"]'); await sleep(300);
      const vis2 = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow')].filter((r) => !r.hidden).map((r) => r.textContent));
      ok(`${T} Forced only: the forced one alone`, vis2.length === 1 && /forced/i.test(vis2[0]), vis2);
      await p.click('.sheet .kt-subfilt[data-f="forcedOnly"]'); await sleep(200);
    } else {
      const v = await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-row .pcx-track-title')].map((x) => ({ t: x.textContent, raw: x.dataset.raw })));
      ok(`${T} a variant's short label, the whole name kept`, v.some((x) => x.t === 'WEB-DL · 1080p · FLUX' && /WEB-DL-FLUX\.en\.srt$/.test(x.raw)), v);
    }

    // ---- the search
    await openFind();
    // (the stand-in sources are installed in the background at start: asked again while none is there yet)
    for (let i = 0; i < 4; i++) {
      await p.click(`${S} .pcx-sp-sform button[type="submit"]`);
      if (await p.waitForFunction((s) => document.querySelectorAll(`${s} .pcx-sp-resrow`).length >= 20 && !document.querySelector(`${s} .pcx-sp-line .pcx-sp-spin`), S, { timeout: 10000 }).then(() => true, () => false)) break;
    }
    await sleep(600);
    const r0 = await rows(); const flux = r0.find((x) => /FLUX/.test(x.raw));
    ok(`${T} a row's title is its short label, the whole name its tooltip`, !!flux && flux.t === 'WEB-DL · 1080p · FLUX' && flux.raw === 'Kumo.S01E01.1080p.WEB-DL-FLUX', flux);
    ok(`${T} …with its downloads, short («12.3K»)`, !!flux && /12[.,٫]3\s?(K|k|万|천|ألف)|1[.,٫]2\s?万|1\.2만/.test(nd(flux.meta)), flux?.meta);
    if (process.env.KT_DBG) console.log("DBG", JSON.stringify(await p.evaluate((s) => ({ n: document.querySelectorAll(`${s} .pcx-sp-search`).length, sh: [...document.querySelectorAll(".pcx-sp-shown")].map((x) => x.textContent), sheets: document.querySelectorAll(".sheet").length, res: document.querySelectorAll(".pcx-sp-resrow").length, st: [...document.querySelectorAll(".pcx-sp-line")].map((x) => x.textContent) }), S)));
    const total = 27; ok(`${T} «n of m»: all shown at first`, (await shown()).includes(String(total)) && (await shown()).split(/\D+/).filter(Boolean).every((n) => n === String(total)), await shown());
    const fh = await p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-chip`)].map((b) => b.getBoundingClientRect().height), S);
    ok(`${T} three filters${PC ? '' : ', ≥ 48 px'}`, fh.length === 3 && (PC || fh.every((x) => x >= 48)), fh);
    await shot('search');
    await p.click(`${S} .pcx-sp-chip[data-f="hideHI"]`); await sleep(500);
    let r1 = await rows(); ok(`${T} Hide HI/SDH: the deaf one gone, «${total - 1} of ${total}»`, !r1.some((x) => /SDH/.test(x.raw)) && (await shown()).includes(String(total - 1)), await shown());
    await p.click(`${S} .pcx-sp-chip[data-f="hideHI"]`); await p.click(`${S} .pcx-sp-chip[data-f="forcedOnly"]`); await sleep(500);
    r1 = await rows(); ok(`${T} Forced only: the forced one alone`, r1.length === 1 && /Forced/.test(r1[0].raw), r1);
    await p.click(`${S} .pcx-sp-chip[data-f="forcedOnly"]`); await p.click(`${S} .pcx-sp-chip[data-f="bySource"]`); await sleep(500);
    r1 = await rows(); const sites = r1.map((x) => x.site);
    ok(`${T} Sort by source: one source's rows, then the other's (A's 25 fill the first page)`, sites.length === 20 && sites.every((x) => /A$/.test(x)), sites);
    await p.click(`${S} .pcx-sp-chip[data-f="bySource"]`); await sleep(400);
    // (a row's details; «Download to disk»)
    await p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-resrow`)].find((r) => /FLUX/.test(r.querySelector('.pcx-track-title').title))?.querySelector('.pcx-sp-info').click(), S); await sleep(700);
    const det = await p.evaluate((s) => { const d = [...document.querySelectorAll(`${s} .pcx-sp-details`)].find((x) => !x.hidden); const b = [...document.querySelectorAll(`${s} .pcx-sp-ibtn`)].map((x) => x.getBoundingClientRect()); return { text: d?.textContent ?? '', page: !!d?.querySelector('.pcx-sp-page'), bw: Math.min(...b.map((x) => x.width)), bh: Math.min(...b.map((x) => x.height)) }; }, S);
    ok(`${T} details: the whole name, the source, the language, the downloads, «Open its page»`, /Kumo\.S01E01\.1080p\.WEB-DL-FLUX/.test(det.text) && /Stand-in A/.test(det.text) && /English/.test(det.text) && /12,345/.test(nd(det.text)) && det.page, det);
    if (!PC) ok(`${T} the details and save buttons ≥ 48 px`, det.bw >= 48 && det.bh >= 48, det);
    await p.evaluate((s) => document.querySelector(`${s} .pcx-sp-details:not([hidden])`)?.scrollIntoView({ block: 'center' }), S); await shot('details');
    await p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-resrow`)].find((r) => /FLUX/.test(r.querySelector('.pcx-track-title').title))?.querySelector('.pcx-sp-save').click(), S);
    await p.waitForFunction((s) => document.querySelector(`${s} .pcx-sp-save.done, ${s} .pcx-sp-save.fail`), S, { timeout: 8000 }).catch(() => undefined);
    const sv = await p.evaluate((s) => ({ cls: document.querySelector(`${s} .pcx-sp-save.done, ${s} .pcx-sp-save.fail`)?.className ?? '', added: (globalThis.__added ?? []).map((a) => ({ name: a.name, dir: a.dir, url: a.source?.url })) }), S);
    ok(`${T} «Download to disk»: a download of it started into the Subtitles folder`, /done/.test(sv.cls) && sv.added.length === 1 && /got\.srt\?n=/.test(sv.added[0].url) && /Subtitles/.test(sv.added[0].dir ?? ''), sv);
    // (S24: a long name slides while pointed at — the computer)
    if (PC) {
      await p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-resrow`)].find((r) => /Very\.Long/.test(r.querySelector('.pcx-track-title').title))?.scrollIntoView({ block: 'center' }), S); await sleep(200);
      const box = await p.evaluate((s) => { const r = [...document.querySelectorAll(`${s} .pcx-sp-resrow`)].find((x) => /Very\.Long/.test(x.querySelector('.pcx-track-title').title)).querySelector('.pcx-track-title'); const b = r.getBoundingClientRect(); return { x: b.x + 20, y: b.y + b.height / 2, over: r.scrollWidth - r.clientWidth }; }, S);
      await p.mouse.move(box.x, box.y); await sleep(1500);
      const mv = await p.evaluate((s) => { const el = [...document.querySelectorAll(`${s} .pcx-sp-resrow .pcx-track-title`)].find((x) => /Very\.Long/.test(x.title)); const i = el.querySelector('.kt-mq'); return { on: el.classList.contains('kt-mq-on'), tx: i ? new DOMMatrix(getComputedStyle(i).transform).m41 : 0 }; }, S);
      ok(`${T} a long name slides into view while pointed at`, box.over > 0 && mv.on && Math.abs(mv.tx) > 5, { box, mv });
      await p.mouse.move(5, 5); await sleep(700);
      const back = await p.evaluate((s) => !![...document.querySelectorAll(`${s} .pcx-sp-resrow .pcx-track-title`)].find((x) => /Very\.Long/.test(x.title)).querySelector('.kt-mq'), S);
      ok(`${T} …and back when left`, !back);
    }
    // (kept when it opens again)
    const scroller = `(() => { let e = document.querySelector('${S} .pcx-sp-search'); while (e) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight) return e; e = e.parentElement; } return null; })()`;
    await p.click(`${S} .pcx-sp-chip[data-f="hideHI"]`); await sleep(400);
    await p.evaluate(`(${scroller}).scrollTop = 300`); await sleep(200);
    const before = await p.evaluate(`(${scroller}).scrollTop`); const q0 = await queries();
    await closeMenu(); await openMenu(); await openFind();
    await p.waitForSelector(`${S} .pcx-sp-resrow`, { timeout: 6000 }).catch(() => undefined); await sleep(700);
    const kept = { n: (await rows()).length, hi: await p.evaluate((s) => document.querySelector(`${s} .pcx-sp-chip[data-f="hideHI"]`)?.getAttribute('aria-pressed'), S), top: await p.evaluate(`(${scroller})?.scrollTop ?? -1`), q: (await queries()) - q0 };
    ok(`${T} opened again: the results, the filter and the scroll as they were, no source asked again`, kept.n >= 20 && kept.hi === 'true' && Math.abs(kept.top - before) < 30 && kept.q === 0, { ...kept, before });
    await p.click(`${S} .pcx-sp-chip[data-f="hideHI"]`); await sleep(300);
    // ---- the title suggestions
    await p.evaluate(`(${scroller}).scrollTop = 0`);
    await p.fill(`${S} .pcx-pop-search-in`, ''); await p.type(`${S} .pcx-pop-search-in`, 'Kum', { delay: 30 });
    await p.waitForSelector(`${S} .pcx-sp-sug`, { timeout: 6000 }).catch(() => undefined); await sleep(300);
    const sg = await p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-sug`)].map((b) => ({ t: b.textContent, h: b.getBoundingClientRect().height })), S);
    ok(`${T} typing offers the works it matches: the anime and the film, each with its kind and year`, sg.length === 2 && sg.some((x) => /Kumo the Film/.test(x.t) && /2024|٢٠٢٤/.test(x.t)) && sg.some((x) => /^Kumo/.test(x.t) && /2025|٢٠٢٥/.test(x.t)), sg);
    if (!PC) ok(`${T} …each suggestion ≥ 48 px`, sg.every((x) => x.h >= 48), sg);
    await shot('suggest');
    const q1 = await queries();
    await p.evaluate((s) => [...document.querySelectorAll(`${s} .pcx-sp-sug`)].find((b) => /Film/.test(b.textContent)).dispatchEvent(new MouseEvent('click', { bubbles: true })), S);
    await p.waitForFunction(([s, n]) => (globalThis.__subQ ?? []).length > n && !document.querySelector(`${s} .pcx-sp-line .pcx-sp-spin`), [S, q1], { timeout: 15000 }).catch(() => undefined); await sleep(500);
    const fm = await p.evaluate((s) => ({ q: document.querySelector(`${s} .pcx-pop-search-in`).value, kind: document.querySelector(`${s} .pcx-sp-kind`)?.textContent ?? '', ep: !document.querySelector(`${s} .pcx-sp-stepnum.ep`)?.hidden, back: !document.querySelector(`${s} .pcx-sp-back`)?.hidden, asked: (globalThis.__subQ ?? []).slice(-1)[0] }), S);
    ok(`${T} the film picked: searched as a film, its kind and year said, no episode, «×» back`, fm.q === 'Kumo the Film' && fm.asked?.kind === 'movie' && /2024|٢٠٢٤/.test(fm.kind) && !fm.ep && fm.back, fm);
    await shot('picked');
    await p.click(`${S} .pcx-sp-back`); await sleep(400);
    await p.waitForFunction((s) => !document.querySelector(`${s} .pcx-sp-line .pcx-sp-spin`), S, { timeout: 15000 }).catch(() => undefined);
    const bk = await p.evaluate((s) => ({ q: document.querySelector(`${s} .pcx-pop-search-in`).value, ep: document.querySelectorAll(`${s} .pcx-sp-num`)[1]?.value, epShown: !document.querySelector(`${s} .pcx-sp-stepnum.ep`)?.hidden, back: !document.querySelector(`${s} .pcx-sp-back`)?.hidden, asked: (globalThis.__subQ ?? []).slice(-1)[0] }), S);
    const kd = await p.evaluate((s) => ({ kind: !document.querySelector(`${s} .pcx-sp-kind`)?.hidden, n: document.querySelectorAll(`${s} .pcx-sp-resrow`).length }), S);
    ok(`${T} «Back to what's playing»: the show and its episode again (its search kept from before)`, bk.q === 'Kumo' && nd(bk.ep) === '1' && bk.epShown && !bk.back && !kd.kind && kd.n >= 20, { ...bk, ...kd });
    // (the episode stepper: + searches episode 2)
    const q2 = await queries(); await p.click(`${S} .pcx-sp-stepnum.ep .pcx-sp-step:last-of-type`);
    await p.waitForFunction((n) => (globalThis.__subQ ?? []).length > n, q2, { timeout: 8000 }).catch(() => undefined); await sleep(300);
    const st = await p.evaluate((s) => ({ ep: document.querySelectorAll(`${s} .pcx-sp-num`)[1]?.value, asked: (globalThis.__subQ ?? []).slice(-1)[0] }), S);
    ok(`${T} the episode stepper: + searched episode 2`, nd(st.ep) === '2' && st.asked?.ep === 2, st);
    // ---- «Too new»
    await p.evaluate(() => localStorage.setItem('test.mode', 'none'));
    await p.click(`${S} .pcx-sp-stepnum.ep .pcx-sp-step:last-of-type`);
    await p.waitForSelector(`${S} .pcx-sp-toonew`, { timeout: 10000 }).catch(() => undefined);
    const tn = await p.evaluate((s) => document.querySelector(`${s} .pcx-sp-none`)?.textContent ?? '', S);
    ok(`${T} nothing found for episode 3, out three days ago: «Too new» said`, LANG === 'ar' ? /جديد جدًّا/.test(tn) : /Too new/.test(tn), tn);
    await shot('toonew');
    await p.evaluate(() => localStorage.setItem('test.mode', 'good'));
    if (LANG === 'ar') { const d = await p.evaluate((s) => getComputedStyle(document.querySelector(`${s} .pcx-sp-search`)).direction, S); ok(`${T} Arabic: the search reads right to left`, d === 'rtl', d); }
    ok(`${T} no page errors`, errors.length === 0, errors);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
