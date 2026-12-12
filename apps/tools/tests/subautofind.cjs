// node tests/subautofind.cjs [en|ar]: «Find subtitles automatically» found where it is looked for and the sources'
// failures said in plain words, on a stubbed phone (412×915) with two made-up stand-in sources (nothing leaves
// 127.0.0.1): the switch in the player's Subtitles menu (Tracks, under the ways to add one; a switch, ≥ 48 px) and in the
// subtitle sources' settings; a search by hand with it off → a failed source said by name and why, with what it asks
// (the site's check), and the one offer «Turn on» (never twice); on → the best applied, said with its language and
// source and «Change»; nothing sure → said once per video with «Show»; every source failing → said; none found → said.
// The work picked for a file (cardPick.ts): a series' name not sent after a film of a like name, a film's year.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const crypto = require('node:crypto'); const { execFileSync } = require('node:child_process');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-subautofind-')); const SHOTS = process.env.KT_SHOTS || path.join(MEDIA, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const T0 = Date.now();
fs.mkdirSync(path.join(MEDIA, 'Download')); fs.mkdirSync(path.join(MEDIA, 'served'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '20', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', path.join(MEDIA, 'Download', 'clip.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
for (const e of [1, 2, 3, 4, 5, 6]) fs.copyFileSync(path.join(MEDIA, 'Download', 'clip.webm'), path.join(MEDIA, 'Download', `Kumo 0${e}.webm`));
const srt = (x) => `1\n00:00:00,000 --> 00:01:00,000\n${x}\n`;
for (const [n, x] of [['own.fr.srt', 'OWN FR'], ['own.ar.srt', 'OWN AR'], ['ar.srt', 'AUTO AR'], ['en.srt', 'AUTO EN'], ['fr.srt', 'AUTO FR'], ['b.srt', 'AUTO B']]) fs.writeFileSync(path.join(MEDIA, 'served', n), srt(x));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
});
const SHOW = { id: 6161, idMal: 6162, title: { romaji: 'Kumo no Ue', english: 'Kumo', native: 'Kumo', userPreferred: 'Kumo' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#5c6bc0' }, format: 'TV', status: 'FINISHED', episodes: 6, season: 'FALL', seasonYear: 2025, startDate: { year: 2025, month: 10, day: 1 }, genres: [], averageScore: 70, popularity: 1, isAdult: false, siteUrl: 'https://anilist.co/anime/6161', nextAiringEpisode: null, mediaListEntry: null, duration: 24, description: 'Made up.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } };
// Two stand-in sources; what they answer is set by the test (localStorage «test.mode»).
const mod = (who) => `export async function search(q) {
  const B = globalThis.__subBase; const m = localStorage.getItem('test.mode') || 'good'; const ep = q.animeEpisode ?? q.episode; (globalThis.__subQ ??= []).push({ who: '${who}', ep });
  const r = (title, language, file, e) => ({ title, language, site: 'Stand-in ${who}', url: B + '/media/served/' + file, episode: e, downloads: 5 });
  if (m === 'allfail') throw new Error('HTTP 503');
  if (m === 'none') return [];
  if ('${who}' === 'B') { if (m === 'failB') throw Object.assign(new Error('the site asks for a browser check'), { code: 'check', site: 'https://stand-in-b.invalid' }); return []; }
  if (m === 'weak') return [r('Kumo - 09', 'ar', 'ar.srt', 9), r('Kumo - 10', 'en', 'en.srt', 10)];
  return [r('Kumo - ' + String(ep).padStart(2, '0'), 'en', 'en.srt', ep), r('Kumo - ' + String(ep).padStart(2, '0'), 'ar', 'ar.srt', ep)]; }`;
const MODS = { A: mod('A'), B: mod('B') };
(async () => {
  web.listen(0, '127.0.0.1'); await new Promise((r) => web.on('listening', r)); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'index.json'), 'utf8'));
  ix.addons = ix.addons.filter((a) => a.kind !== 'subtitle-source'); ix.addons.find((a) => a.id === 'subtitles').children = ['subs-a', 'subs-b'];
  for (const w of ['A', 'B']) ix.addons.push({ id: `subs-${w.toLowerCase()}`, kind: 'subtitle-source', parent: 'subtitles', name: `Stand-in ${w}`, description: 'A test source.', version: '1.0.0', module: `subs/standin${w}.mjs`, sha256: crypto.createHash('sha256').update(MODS[w]).digest('hex'), size: Buffer.byteLength(MODS[w]), icon: 'subtitles' });
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const p = await br.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); p.on('pageerror', (e) => errors.push(e.message));
  let modLoads = 0;
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url(); const m = /\/main\/repo\/(.*)$/.exec(u);
    if (m && m[1] === 'tools/index.json') return r.fulfill({ json: ix });
    const sm = m && /^tools\/subs\/standin([AB])\.mjs$/.exec(m[1]); if (sm) modLoads++; if (sm) return r.fulfill({ body: MODS[sm[1]], contentType: 'text/plain' });
    if (m) { const f = path.join(REPO, m[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); }
    return r.fulfill({ status: 404, body: '' });
  });
  await p.exposeFunction('__http', (o) => {
    if (/graphql\.anilist\.co/.test(o.url)) { const q = JSON.parse(o.body || '{}').query || ''; return { status: 200, headers: {}, body: JSON.stringify({ data: /Media\(id/.test(q) ? { Media: SHOW } : { Page: { pageInfo: { hasNextPage: false }, media: [SHOW] } } }) }; }
    const sv = /^http:\/\/127\.0\.0\.1:\d+\/media\/(served\/[^?]*)/.exec(o.url);
    if (sv) { const f = path.join(MEDIA, decodeURIComponent(sv[1])); if (fs.existsSync(f)) { const b = fs.readFileSync(f); return { status: 200, headers: {}, body: o.binary ? b.toString('base64') : b.toString('utf8') }; } }
    return { status: 404, headers: {}, body: '' };
  });
  const task = (e) => ({ id: `k${e}`, kind: 'http', name: `Kumo 0${e}.webm`, source: { url: `https://x/${e}.webm` }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: `Kumo 0${e}.webm`, size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now(), engine: 'native', meta: { anilistId: 6161, episode: e, title: 'Kumo' } });
  await p.addInitScript(([port, lang, tasks]) => {
    if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime', 'subtitles'], playerWith: 'app', downloadDir: '/sdcard/Download', settingsLayout: 'list' })); localStorage.setItem('kt.player', JSON.stringify({ resume: 'never' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
    globalThis.__subBase = `http://127.0.0.1:${port}`;
    Object.defineProperty(navigator, 'connection', { configurable: true, get: () => ({ type: localStorage.getItem('test.net') || 'wifi', saveData: false }) });
    const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.replace(/^\/sdcard\//, '')}` }), siblings: async () => ({ paths: [] }), filesList: async () => ({ exists: false, entries: [] }), httpRequest: async (o) => window.__http(o) };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
  }, [port, LANG, [1, 2, 3, 4, 5, 6].map(task)]);
  const clear = () => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim, .toast').forEach((e) => e.remove()));
  const cue = (re, ms = 12000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('.kt-subs')?.textContent || ''), re.source, { timeout: ms }).then(() => true, () => false);
  const subsNow = () => p.evaluate(() => document.querySelector('.kt-subs')?.textContent || '');
  const searches = () => p.evaluate(() => (globalThis.__subQ ?? []).length);
  const mode = (m) => p.evaluate((m) => localStorage.setItem('test.mode', m), m);
  const page = async () => { await p.goto(`${BASE}/#/anime/6161`); await p.waitForSelector('.ep-row[data-ep="1"] button[data-icon="play"]', { timeout: 15000 }); };
  const play = async (e) => { await clear(); await p.click(`.ep-row[data-ep="${e}"] button[data-icon="play"]`); await p.waitForSelector('.kt-player video.kt-video'); };
  const closePlayer = async () => { await clear(); await p.click('.kt-top button[data-icon="back"]'); await p.waitForSelector('.kt-player', { state: 'detached' }); };
  const settings = async () => { await p.goto(`${BASE}/#/settings/sublangs`); await p.waitForSelector('#sublangs', { timeout: 15000 }); await p.waitForSelector('.sub-settings .sub-auto-on', { timeout: 15000 }); await p.evaluate(() => document.querySelector('.sub-settings')?.scrollIntoView({ block: 'start' })); };
  const reload = async () => { await p.reload(); };
  const toastText = (ms = 9000) => p.waitForSelector('.toast.with-action', { timeout: ms }).then((e) => e.textContent(), () => '');

  const shot = async (name) => { await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `subsauto-${name}-${LANG}.png`) }); };
  const prefs = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.player') || '{}'));
  const toastWith = (re, ms = 12000) => p.waitForFunction((s) => [...document.querySelectorAll('.toast')].some((e) => new RegExp(s).test(e.textContent || '')), re.source, { timeout: ms }).then(() => p.evaluate((s) => [...document.querySelectorAll('.toast')].find((e) => new RegExp(s).test(e.textContent || ''))?.textContent || '', re.source), () => '');
  const W = LANG === 'ar'
    ? { offer: /يبحث التطبيق/, from: /أُضيفت ترجمة تلقائيًّا/, notSure: /لا ترجمة تناسب/, none: /لم يُعثر تلقائيًّا/, failed: /تعذّر البحث|ترجمات/, check: /تحققًا من المتصفح/, open: /افتح الموقع/, down: /لا يعمل الآن/, autoOn: /تلقائيًّا/ }
    : { offer: /look for subtitles by itself/, from: /Subtitle added automatically/, notSure: /No subtitle surely fits/, none: /No subtitle found for this video/, failed: /look for subtitles/i, check: /asks for a browser check/, open: /Open the site/, down: /not working right now/, autoOn: /Find subtitles automatically/ };
  const menu = async () => { await clear(); await p.click('.kt-top button[data-icon="subtitles"]'); await p.waitForSelector('.sheet .kt-auto-switch', { timeout: 10000 }); };

  // The work a file names (pure): a series' name never sent after the catalogue's first film; a film's year kept apart.
  { const esb = require('esbuild'); const o = esb.buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'subs', 'cardPick.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); const C = m.exports;
    const card = (kind, title, year, titles = [title]) => ({ kind, title, titles, year, ids: {} });
    const bb = [card('movie', 'El Camino', 2019), card('series', 'Breaking Bad', 2008)];
    ok('a series file («Breaking Bad» S01E05): the series, not the catalogue\'s first film', C.bestCard(bb, 'Breaking Bad', { season: 1, episode: 5 }).title === 'Breaking Bad');
    ok('«The Office US» S03E05: «The Office» the series, not «The Usual Office» the film', C.bestCard([card('movie', 'The Usual Office', 2019), card('series', 'The Office', 2005)], 'The Office US', { season: 3, episode: 5 }).title === 'The Office');
    ok('an anime of that name first (ties keep the order: anime first)', C.bestCard([card('anime', 'Fool Night', 2026), card('series', 'Furu Naito', 2026)], 'Fool Night', { season: 1, episode: 10 }).kind === 'anime');
    ok('a film by its year («Inception 2010» → «Inception», 2010)', C.fileTitle('Inception 2010', 2010) === 'Inception' && C.bestCard([card('series', 'Inception', 2026), card('movie', 'Inception', 2010)], 'Inception', { year: 2010 }).kind === 'movie');
  }

  // Off by default: nothing asked; the switch in the Subtitles menu, under the ways to add one.
  await page(); await play(1); await p.waitForTimeout(5000);
  ok('off by default: no search by itself', (await searches()) === 0);
  await menu();
  const sw = await p.evaluate(() => { const row = document.querySelector('.sheet .kt-auto-switch'); const i = row?.querySelector('input'); const adds = document.querySelector('.sheet .kt-sub-adds'); const r = row.getBoundingClientRect();
    return { role: i?.getAttribute('role'), type: i?.type, on: i?.checked, after: !!adds && !!(adds.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING), h: r.height, text: row.textContent }; });
  ok('the Subtitles menu (Tracks): «Find subtitles automatically» as a switch, off, under the ways to add one', sw.role === 'switch' && sw.on === false && sw.after && W.autoOn.test(sw.text), sw);
  ok('…a phone-sized target (≥ 48 px)', sw.h >= 48, sw.h);
  await p.evaluate(() => document.querySelector('.sheet .kt-auto-switch')?.scrollIntoView({ block: 'center' })); await shot('menu');

  // A search by hand with it off: a source that failed said by name and why, with what it asks; then the one offer.
  await mode('failB'); await p.click('.sheet .kt-subadd[data-act="find"]'); await p.waitForSelector('.sheet .pcx-sp-sform');
  await p.waitForFunction(() => document.querySelector('.sheet .pcx-pop-search-in')?.value, null, { timeout: 8000 }).catch(() => undefined);
  await p.click('.sheet .pcx-sp-sform button[type="submit"]');
  await p.waitForSelector('.sheet .pcx-sp-fails .pcx-sp-fail', { timeout: 15000 }).catch(() => undefined);
  const fl = await p.evaluate(() => ({ n: document.querySelectorAll('.sheet .pcx-sp-res').length, head: document.querySelector('.sheet .pcx-sp-fails-head')?.textContent || '', line: document.querySelector('.sheet .pcx-sp-fail small')?.textContent || '', fix: document.querySelector('.sheet .pcx-sp-fix')?.textContent || '', fixH: document.querySelector('.sheet .pcx-sp-fix')?.getBoundingClientRect().height || 0 }));
  ok('results from the source that answered, and the one that failed said beside them', fl.n >= 1 && /Stand-in B/.test(fl.line), fl);
  ok('…why in plain words (a browser check), with «Open the site» one tap away (≥ 48 px)', W.check.test(fl.line) && W.open.test(fl.fix) && fl.fixH >= 48, fl);
  await p.evaluate(() => document.querySelector('.sheet .pcx-sp-fails')?.scrollIntoView({ block: 'center' })); await shot('failed');
  const offer = await toastWith(W.offer, 8000);
  ok('…then «Find subtitles automatically» offered once, with «Turn on»', !!offer && !!(await p.$('.toast.with-action .toast-act')), offer);
  await shot('offer');
  const q0 = await searches(); await p.click('.toast.with-action .toast-act');
  await p.waitForFunction((n) => (globalThis.__subQ ?? []).length > n, q0, { timeout: 15000 }).catch(() => undefined);
  ok('«Turn on»: on, and this video searched at once', (await prefs()).autoSubs === true && (await searches()) > q0, { prefs: (await prefs()).autoSubs, q: await searches() });
  await closePlayer();
  await p.evaluate(() => localStorage.setItem('kt.player', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.player') || '{}'), autoSubs: false })));
  await mode('good'); await play(1); await menu(); await p.click('.sheet .kt-subadd[data-act="find"]'); await p.waitForSelector('.sheet .pcx-sp-sform'); await p.waitForFunction(() => document.querySelector('.sheet .pcx-pop-search-in')?.value, null, { timeout: 8000 }).catch(() => undefined); await p.click('.sheet .pcx-sp-sform button[type="submit"]');
  await p.waitForSelector('.sheet .pcx-sp-res', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(3000);
  ok('the offer never twice', !(await toastWith(W.offer, 1500)));
  await closePlayer(); await p.evaluate(() => localStorage.setItem('kt.player', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.player') || '{}'), autoSubs: true })));

  // On: the best applied, said with its language and source, «Change» beside.
  await mode('good'); await p.evaluate(() => localStorage.removeItem('kt.subApplied')); await play(2);
  ok('on: the best applied (this episode, Arabic first)', await cue(/AUTO AR/));
  const from = await toastWith(W.from); ok('…said with its language and its source, «Change» beside', W.from.test(from) && /Stand-in A/.test(from) && !!(await p.$('.toast.with-action .toast-act')), from);
  await shot('applied'); await closePlayer();

  // Nothing sure: said once for the video, with «Show».
  await mode('weak'); await play(3);
  const ns = await toastWith(W.notSure); ok('nothing sure: said, with «Show»', !!ns && !!(await p.$('.toast.with-action .toast-act')), ns);
  await p.click('.toast.with-action .toast-act'); await p.waitForSelector('.sheet .kt-auto .kt-auto-row', { timeout: 8000 }).catch(() => undefined);
  ok('«Show»: what was found, to choose from', (await p.$$('.sheet .kt-auto .kt-auto-row')).length === 2);
  await closePlayer(); await play(3); await p.waitForTimeout(7000);
  ok('…said once per video (opened again: not again)', !(await toastWith(W.notSure, 500))); await closePlayer();

  // Every source failing: said, plainly; none found: said.
  await mode('allfail'); await play(4);
  const af = await toastWith(W.down); ok('every source failed: said, by name and why in plain words', /Stand-in A/.test(af) && /Stand-in B/.test(af), af);
  await menu(); await p.waitForSelector('.sheet .kt-auto-fails .kt-auto-fail', { timeout: 5000 }).catch(() => undefined);
  ok('…and in the Subtitles menu, each source that failed', (await p.$$('.sheet .kt-auto-fails .kt-auto-fail')).length === 2);
  await closePlayer();
  await mode('none'); await play(5); ok('none found: said', !!(await toastWith(W.none))); await closePlayer();

  // The switch in the menu turns it off and on; and it is in the subtitle sources' settings.
  await play(6); await menu(); await p.click('.sheet .kt-auto-switch input'); ok('the menu\'s switch turns it off', (await prefs()).autoSubs === false);
  await p.click('.sheet .kt-auto-switch input'); ok('…and on', (await prefs()).autoSubs === true); await closePlayer();
  await p.goto(`${BASE}/#/settings/addons`); await p.waitForSelector('.addon-row[data-id="subtitles"] button.icon-btn[data-icon="settings"]', { timeout: 15000 }).catch(() => undefined);
  await p.click('.addon-row[data-id="subtitles"] button.icon-btn[data-icon="settings"]').catch(() => undefined);
  const inSet = await p.waitForSelector('.sheet .sub-auto-on input[role="switch"]', { timeout: 8000 }).then((e) => e.isChecked(), () => null);
  ok('in the subtitle sources\' settings too (Add-ons → Subtitles), as a switch showing it is on', inSet === true, inSet);

  await br.close(); web.close();
  ok('no page errors', errors.length === 0, errors);
  fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(`${Math.round((Date.now() - T0) / 1000)} s`); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
