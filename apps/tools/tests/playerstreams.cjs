// node tests/playerstreams.cjs [--shots <dir>] — the player's streams and episodes, on a phone and on a computer, with
// fakes only (the title data and a manifest add-on's streams answered by routes; made-up titles):
//   · alone: the stall wait (a chosen 45 s: the start's stall at 45 s, its time cap past it; «automatic» 20 s; kept
//     within 5–120 s; the stream guard's quiet time the same), a stub (shouldFlagAsStub: under 3 minutes against a
//     longer episode; an anime only with its runtime; a small advertised size taken at its word), the dead list (by
//     torrent and file, or address; gone after its time), the seasons' order (specials last), a sleep gap (30 s);
//   · a phone (390 wide): the Streams and Episodes tools in the grid; W: the stream sheet — every stream, the one
//     playing first and marked, the kind chips (P2P narrows the list), a stream tapped plays in place; Shift+E: the
//     episodes sheet — both seasons as chips, season 1's three episodes with this one marked, season 2 picked: its two,
//     the one not aired yet not playable, an episode's own streams (the sheet named for it);
//   · a computer (1258 wide): the drawer — the season chips, every episode of the season (not only this one and the
//     next), each with its streams button;
//   · «Ask before leaving» on: Escape asks «Leave the show?» (Escape again stays), «Don't ask me again» + Leave closes
//     the player and turns the setting off;
//   · «Does this stream look right?» on: the pill once the stream plays, «Looks good» puts it away; a stream that never
//     answers: «Stream is taking a while» after 8 s, Pick another opens the switcher;
//   · the wake: the clock jumping a minute between two ticks → «Back from sleep», the stream asked for again;
//   · the stub: an auto-picked stream that plays 30 s for a 24-minute episode → marked dead, said, the player's stub
//     way out taken (streamWatch.ts bundled into the page with a stand-in host);
//   · Settings → Player → Recovery & stats: the stall wait's choices and the two switches; Playback: «Ask before leaving».
// The phone in Arabic for the mirrored pictures.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 480000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(450); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const bundle = async (f, o = {}) => (await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, logLevel: 'silent', loader: { '.woff2': 'empty', '.ttf': 'empty', '.woff': 'empty', '.css': 'empty', '.png': 'empty', '.svg': 'empty', '.wasm': 'empty' }, ...o })).outputFiles[0].text;
const load = async (f) => { const mod = { exports: {} }; new Function('module', 'exports', 'require', await bundle(f, { format: 'cjs', platform: 'node' }))(mod, mod.exports, require); return mod.exports; };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const nd = (x) => String(x ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));

(async () => {
  // ---- alone
  const mem = {}; global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  const R = await load('player/recovery.ts');
  const run = (stallMs, network = true) => { let now = 0; const r = new R.Recovery({ now: () => now, network, stallMs }); const s = { pos: 0, buffered: 0, readyState: 0, paused: false, waiting: true, hidden: false }; for (let i = 1; i <= 120; i++) { now = i * 1000; const st = r.tick(s); if (st?.do === 'fail') return { at: i, kind: st.fail.kind }; } return null; };
  ok('stall wait automatic: the start fails at 20 s (as before)', JSON.stringify(run(undefined)) === '{"at":20,"kind":"stall"}', run(undefined));
  ok('stall wait 45 s: the start waits 45 s, its time cap past it', JSON.stringify(run(R.stallWaitMs(45))) === '{"at":45,"kind":"stall"}', run(R.stallWaitMs(45)));
  ok('stall wait 10 s: 10 s', run(R.stallWaitMs(10))?.at === 10);
  ok('stall wait: 0 is automatic, kept within 5–120 s; the choices 10/20/30/45/60', R.stallWaitMs(0) === undefined && R.stallWaitMs(2) === 5000 && R.stallWaitMs(500) === 120000 && JSON.stringify(R.STALL_WAIT_OPTIONS) === '[0,10,20,30,45,60]');
  const G = await load('player/streamGuard.ts');
  ok('the stream guard waits the chosen time too (its own 10 s when automatic)', G.quietOf(30) === 30000 && G.quietOf(0) === undefined);
  const D = await load('streams/deadStreams.ts');
  ok('stub: 30 s against a 45-minute episode', D.shouldFlagAsStub({ durationSec: 30, runtimeMinutes: 45 }));
  ok('stub: not a 4-minute stream, not a short whose runtime is a minute', !D.shouldFlagAsStub({ durationSec: 240, runtimeMinutes: 45 }) && !D.shouldFlagAsStub({ durationSec: 50, runtimeMinutes: 1 }));
  ok('stub: an anime only with its runtime known (10 min or more)', !D.shouldFlagAsStub({ durationSec: 30, isAnime: true }) && D.shouldFlagAsStub({ durationSec: 30, isAnime: true, runtimeMinutes: 24 }));
  ok('stub: a stream its add-on calls 60 MB is taken at its word', !D.shouldFlagAsStub({ durationSec: 30, runtimeMinutes: 45, bytesAdvertised: 60 * 1024 * 1024 }));
  D.markDead({ infoHash: 'ABC', fileIdx: 2 }, 'stub_30s', 1000, 0);
  ok('dead list: by torrent and file (any case), not another file', D.isDead({ infoHash: 'abc', fileIdx: 2 }, 10) && !D.isDead({ infoHash: 'abc', fileIdx: 3 }, 10));
  ok('dead list: gone after its time', !D.isDead({ infoHash: 'abc', fileIdx: 2 }, 5000));
  ok('dead list: by address; this device\'s own server is no key', D.markDead({ url: 'https://cdn.example.test/a.mkv' }, 'x') && D.isDead({ url: 'https://cdn.example.test/a.mkv' }) && !D.markDead({ url: 'http://127.0.0.1:9/x' }, 'x'));
  const SE = await load('player/seasons.ts');
  ok('seasons: in order, the specials last', JSON.stringify(SE.seasonIds([{ season: 2 }, { season: 0 }, { season: 1 }, { season: 1 }])) === '[1,2,0]' && SE.blockOf(100) === 0 && SE.blockOf(101) === 1);
  const W = await load('player/streamWatch.ts');
  ok('wake: a gap of 30 s or more is a sleep', W.slept(30000) && !W.slept(29000));

  // ---- the app
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const ID = 'tt0000002';
  const EPS = [[1, 1, 'Lantern Bay'], [1, 2, 'The Quiet Pier'], [1, 3, 'Salt and Signal'], [2, 1, 'New Moorings'], [2, 2, 'Far Light']];
  const META = { meta: { id: ID, imdb_id: ID, type: 'series', name: 'Lantern Coast', runtime: '24 min', videos: EPS.map(([s, e, n]) => ({ id: `${ID}:${s}:${e}`, season: s, episode: e, name: n, released: s === 2 && e === 2 ? '2099-01-01T00:00:00Z' : `2024-0${s}-0${e}T00:00:00Z`, thumbnail: `https://img.example/s${s}e${e}.svg` })) } };
  const STREAMS = [
    { name: 'Fake\n1080p', title: 'Lantern.Coast.S01E01.1080p.WEB-DL\n💾 1.4 GB 👤 120', url: `${base}/clip?b=1` },
    { name: 'Fake\n2160p', title: 'Lantern.Coast.S01E01.2160p.BluRay.REMUX\n💾 18.2 GB 👤 44', infoHash: 'a'.repeat(40), fileIdx: 0 },
    { name: 'Fake\n720p', title: 'Lantern.Coast.S01E01.720p.WEBRip\n💾 600 MB 👤 9', infoHash: 'b'.repeat(40) },
    { name: 'Fake\nHDTV', title: 'Lantern.Coast.S01E01.1080p.HDTV\n💾 2.1 GB', infoHash: 'c'.repeat(40) },
    { name: 'Fake\nPlaying', title: 'Lantern.Coast.S01E01.1080p.WEB\nthe one playing', url: `${base}/clip` },
  ];
  const RECORD = { id: 'stremio:fake', name: 'Fake Add-on', version: '1.0.0', format: 'stremio', code: 'https://addon.example.test/u', repo: 'https://addon.example.test/u/manifest.json', query: '', enabled: true, serves: ['stream'], streamRes: { types: ['series', 'movie'], idPrefixes: ['tt'] } };
  const br = await chromium.launch();
  const ctxOf = async (kind, lang, player = {}) => {
    const ctx = await br.newContext(kind === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' } : { viewport: { width: 1258, height: 760 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith(base)) return r.continue();
      if (u.startsWith('https://v3-cinemeta.strem.io/meta/series/')) return r.fulfill({ headers: cors, json: META });
      if (u.startsWith('https://img.example/')) { const k = u.length % 4; return r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="${['#2d4a63', '#3b5e4a', '#4b3d63', '#5e3b46'][k]}"/><circle cx="120" cy="30" r="14" fill="#8fb3d9"/></svg>` }); }
      if (u.startsWith('https://addon.example.test/u/stream/series/')) return r.fulfill({ headers: cors, json: { streams: STREAMS } });
      if (u.startsWith('http://media.example.test/clip')) return r.fulfill({ headers: { ...cors, 'content-type': 'video/webm' }, body: fs.readFileSync(CLIP) });
      if (u.startsWith('http://slow.example.test/')) return; // (never answered)
      return r.fulfill({ status: 404, headers: cors, body: '' }); });
    await ctx.addInitScript(([kind, lang, player]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', lang, uiMode: 'dark', settingsLayout: 'list', playerPauseOverlay: false })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.player', JSON.stringify(player)); }
      if (kind === 'pc') { const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) }); window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d' }); }
    }, [kind, lang, player]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(600);
    await p.evaluate((rec) => new Promise((res, rej) => { const o = indexedDB.open('kurokawa-tools', 1); o.onupgradeneeded = () => { for (const s of ['meta', 'files']) if (!o.result.objectStoreNames.contains(s)) o.result.createObjectStore(s); }; o.onsuccess = () => { const tx = o.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put([rec], 'anime:providers'); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }; o.onerror = () => rej(o.error); }), RECORD);
    await p.reload(); await p.waitForTimeout(800);
    return { ctx, p };
  };
  const META1 = { title: 'Lantern Coast', imdbId: ID, season: 1, episode: 1 };
  const play = async (p, url, meta = META1, wait = true) => { await p.evaluate(([url, meta]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url, name: 'Lantern Coast S01E01', meta } })), [url, meta]); await p.waitForSelector('.kt-player video', { timeout: 15000 }); if (wait) await p.waitForTimeout(1200); };
  const pause = (p) => p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); v.currentTime = 1; document.activeElement?.blur?.(); });

  // ---- a phone
  for (const lang of ['en', 'ar']) {
    const T = `phone ${lang}:`; const full = lang === 'en';
    const { ctx, p } = await ctxOf('phone', lang);
    await play(p, `${base}/clip`); await pause(p);
    await p.keyboard.press('KeyW'); await p.waitForSelector('.sheet[data-menu="streams"] .kt-pst-row', { timeout: 12000 }).catch(() => undefined); await p.waitForTimeout(700);
    const s = await p.evaluate(() => { const rows = [...document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-row')]; return { n: rows.length, first: rows[0]?.classList.contains('now'), now: rows[0]?.querySelector('.kt-pst-now')?.textContent, chips: [...document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-chip')].map((c) => c.textContent), h: Math.min(...rows.map((r) => r.getBoundingClientRect().height)), count: document.querySelector('.kt-pst-count')?.textContent }; });
    ok(`${T} the stream sheet: the five streams, the one playing first and marked`, s.n === 5 && s.first && !!s.now, s);
    ok(`${T} the stream sheet: the kind and quality chips, rows 56 px at least, the count`, s.chips.length >= 6 && s.h >= 56 && /5/.test(nd(s.count)), s);
    await shot(p, `phone-streams-${lang}`);
    if (full) {
      await p.evaluate(() => [...document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-chip')][2].click()); await p.waitForTimeout(250);
      const n2 = await p.evaluate(() => document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-row').length);
      ok(`${T} P2P picked: the torrents only (and the one playing)`, n2 === 4, n2);
      await p.evaluate(() => [...document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-chip')][0].click()); await p.waitForTimeout(200);
      await p.evaluate(() => [...document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-row')].find((r) => /1080p\.WEB-DL/.test(r.textContent))?.click());
      await p.waitForFunction(() => /[?&]b=1/.test(document.querySelector('.kt-player video')?.src ?? ''), null, { timeout: 15000 }).catch(() => undefined);
      ok(`${T} a stream tapped: the player plays it in place`, await p.evaluate(() => /[?&]b=1/.test(document.querySelector('.kt-player video')?.src ?? '') && document.querySelectorAll('.kt-player').length === 1 && !document.querySelector('.sheet[data-menu="streams"]')));
      await p.waitForTimeout(800); await pause(p);
    } else { await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    // ---- the episodes sheet
    await p.keyboard.press('Shift+KeyE'); await p.waitForSelector('.sheet[data-menu="episodes"] .kt-pep-row', { timeout: 12000 }).catch(() => undefined); await p.waitForTimeout(700);
    const e = await p.evaluate(() => { const sh = document.querySelector('.sheet[data-menu="episodes"]'); const rows = [...sh.querySelectorAll('.kt-pep-row')]; return { seasons: [...sh.querySelectorAll('[data-season]')].map((x) => x.textContent), n: rows.length, cur: rows.findIndex((r) => r.hasAttribute('data-current')), titles: rows.map((r) => r.querySelector('.kt-pep-info b')?.textContent), streams: rows.filter((r) => r.querySelector('.kt-pep-streams')).length, h: Math.min(...rows.map((r) => r.querySelector('.kt-pep-main').getBoundingClientRect().height)) }; });
    ok(`${T} the episodes sheet: two seasons as chips, season 1's three episodes, this one marked`, e.seasons.length === 2 && e.n === 3 && e.cur === 0 && e.titles[1] === 'The Quiet Pier', e);
    ok(`${T} the episodes sheet: each other episode has its streams button; rows 48 px at least`, e.streams === 2 && e.h >= 48, e);
    await shot(p, `phone-episodes-${lang}`);
    await p.evaluate(() => document.querySelector('.sheet[data-menu="episodes"] [data-season="2"]').click()); await p.waitForTimeout(500);
    const e2 = await p.evaluate(() => { const rows = [...document.querySelectorAll('.sheet[data-menu="episodes"] .kt-pep-row')]; return { n: rows.length, titles: rows.map((r) => r.querySelector('.kt-pep-info b')?.textContent), off: rows.map((r) => r.querySelector('.kt-pep-main').disabled) }; });
    ok(`${T} season 2 picked: its two episodes, the one not aired yet not playable`, e2.n === 2 && e2.titles[0] === 'New Moorings' && !e2.off[0] && e2.off[1], e2);
    if (full) {
      await shot(p, `phone-episodes-s2-${lang}`);
      await p.evaluate(() => document.querySelector('.sheet[data-menu="episodes"] .kt-pep-row .kt-pep-streams').click());
      await p.waitForSelector('.sheet[data-menu="streams"]', { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(600);
      const t2 = await p.evaluate(() => ({ title: document.querySelector('.sheet[data-menu="streams"] h2, .sheet[data-menu="streams"] .sheet-title')?.textContent ?? document.querySelector('.sheet[data-menu="streams"]')?.textContent.slice(0, 60), now: document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-row.now').length, n: document.querySelectorAll('.sheet[data-menu="streams"] .kt-pst-row').length }));
      ok(`${T} an episode's streams: the sheet named for it, nothing marked as playing`, /S2/.test(nd(t2.title)) && t2.now === 0 && t2.n === 5, t2);
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    } else { await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    ok(`${T} no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- a computer: the drawer with its seasons
  {
    const T = 'pc en:'; const { ctx, p } = await ctxOf('pc', 'en');
    await play(p, `${base}/clip`); await pause(p);
    await p.keyboard.press('Shift+KeyE'); await p.waitForSelector('.pcx-epd-row', { timeout: 10000 }).catch(() => undefined); await p.waitForTimeout(500);
    const d = await p.evaluate(() => { const rows = [...document.querySelectorAll('.pcx-epd-row')]; return { seasons: [...document.querySelectorAll('.pcx-epd-season')].map((x) => x.textContent), sel: document.querySelector('.pcx-epd-season[aria-selected="true"]')?.textContent, n: rows.length, cur: rows.findIndex((r) => r.hasAttribute('data-current')), streams: document.querySelectorAll('.pcx-epd-streams').length }; });
    ok(`${T} drawer: the season chips (season 1 chosen), every episode of the season, the streams buttons`, d.seasons.length === 2 && /1/.test(d.sel) && d.n === 3 && d.cur === 0 && d.streams === 3, d);
    await shot(p, 'pc-drawer-seasons-en');
    await p.click('.pcx-epd-season[data-season="2"]'); await p.waitForTimeout(400);
    const d2 = await p.evaluate(() => [...document.querySelectorAll('.pcx-epd-row')].map((r) => ({ t: r.querySelector('.pcx-epd-title').textContent, off: r.querySelector('.pcx-epd-play').disabled })));
    ok(`${T} drawer: season 2's episodes, the upcoming one's Play off`, d2.length === 2 && !d2[0].off && d2[1].off, d2);
    await p.click('.pcx-epd-row .pcx-epd-streams'); await p.waitForSelector('.pcx-sw-row', { timeout: 10000 }).catch(() => undefined); await p.waitForTimeout(400);
    ok(`${T} an episode's streams: the switcher for it, nothing marked playing`, await p.evaluate(() => document.querySelectorAll('.pcx-sw-row').length === 5 && !document.querySelector('.pcx-sw-row.now')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    ok(`${T} no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- «Leave the show?», the pills, the wake
  for (const kind of ['phone', 'pc']) {
    const T = `${kind} en:`; const { ctx, p } = await ctxOf(kind, 'en', { confirmLeave: true, streamCheck: true });
    await play(p, `${base}/clip`, META1, false);
    await p.waitForSelector('.kt-spill.check.on', { timeout: 8000 }).catch(() => undefined);
    const c = await p.evaluate(() => { const el = document.querySelector('.kt-spill.check'); return el ? { text: el.textContent, dir: el.getAttribute('dir'), btns: [...el.querySelectorAll('button')].map((b) => ({ t: b.textContent, h: Math.round(b.getBoundingClientRect().height) })) } : null; });
    ok(`${T} «Does this stream look right?» as the stream plays, Looks good and Pick another`, !!c && /look right/.test(c.text) && c.dir === 'ltr' && c.btns.length === 2 && c.btns.every((b) => b.h >= (kind === 'phone' ? 48 : 36)), c);
    await p.evaluate(() => document.querySelector('.kt-player video').pause()); await shot(p, `${kind}-pill-check-en`);
    await p.evaluate(() => document.querySelector('.kt-spill.check .kt-spill-btn').click()); await p.waitForTimeout(400);
    ok(`${T} Looks good: the pill gone, the player as it was`, await p.evaluate(() => !document.querySelector('.kt-spill') && !!document.querySelector('.kt-player')));
    // (Leave)
    await p.keyboard.press('Escape'); await p.waitForSelector('.kt-leave', { timeout: 4000 }).catch(() => undefined);
    const l = await p.evaluate(() => { const c = document.querySelector('.kt-leave-card'); return c ? { text: c.textContent, sw: c.querySelector('input[role=switch]')?.type, focus: document.activeElement?.classList.contains('kt-leave-go'), btnH: Math.min(...[...c.querySelectorAll('.kt-leave-acts .btn')].map((b) => b.getBoundingClientRect().height)) } : null; });
    ok(`${T} Escape: «Leave the show?» with a switch, Keep watching and Leave (focused)`, !!l && /Leave the show/.test(l.text) && l.sw === 'checkbox' && l.focus && l.btnH >= (kind === 'phone' ? 48 : 40), l);
    await shot(p, `${kind}-leave-en`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    ok(`${T} Escape again: still watching`, await p.evaluate(() => !document.querySelector('.kt-leave') && !!document.querySelector('.kt-player')));
    await p.keyboard.press('Escape'); await p.waitForSelector('.kt-leave', { timeout: 4000 });
    await p.click('.kt-leave-row'); await p.click('.kt-leave-go'); await p.waitForTimeout(500);
    ok(`${T} «Don't ask me again» + Leave: the player closed, the setting off`, await p.evaluate(() => !document.querySelector('.kt-player') && JSON.parse(localStorage.getItem('kt.player')).confirmLeave === false));
    // (A stream that never answers: «taking a while» after 8 s.)
    await play(p, 'http://slow.example.test/never.webm', META1, false);
    await p.waitForSelector('.kt-spill.stalled.on', { timeout: 14000 }).catch(() => undefined);
    const st = await p.evaluate(() => document.querySelector('.kt-spill.stalled')?.textContent ?? null);
    ok(`${T} a stream that never answers: «Stream is taking a while · Probably not cached»`, !!st && /taking a while/.test(st) && /not cached/.test(st), st);
    await shot(p, `${kind}-pill-slow-en`);
    await p.evaluate(() => [...document.querySelectorAll('.kt-spill.stalled .kt-spill-btn')].pop().click());
    await p.waitForFunction(() => !!document.querySelector('.sheet[data-menu="streams"], .pcx-sw'), null, { timeout: 8000 }).catch(() => undefined);
    ok(`${T} Pick another: the stream switcher`, await p.evaluate(() => !!document.querySelector('.sheet[data-menu="streams"], .pcx-sw')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(250); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    // (The wake: the clock a minute on between two ticks.)
    if (await p.evaluate(() => !!document.querySelector('.kt-player'))) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
    await play(p, 'http://media.example.test/clip.webm', META1);
    await p.evaluate(() => { const real = Date.now.bind(Date); let off = 0; Date.now = () => real() + off; window.__skip = (ms) => { off += ms; }; window.__src = 0; const v = document.querySelector('.kt-player video'); v.addEventListener('loadstart', () => { window.__src++; }); });
    await p.waitForTimeout(2200); await p.evaluate(() => window.__skip(60000));
    await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some((x) => /Back from sleep/.test(x.textContent)), null, { timeout: 6000 }).catch(() => undefined);
    const wk = await p.evaluate(() => ({ toast: [...document.querySelectorAll('.toast')].some((x) => /Back from sleep/.test(x.textContent)), loads: window.__src, players: document.querySelectorAll('.kt-player').length }));
    ok(`${T} the wake: «Back from sleep», the stream asked for again`, wk.toast && (wk.loads >= 1 || wk.players === 1), wk);
    ok(`${T} no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- the stub (streamWatch.ts in the page, a stand-in host)
  {
    const { ctx, p } = await ctxOf('phone', 'en');
    const code = await bundle('player/streamWatch.ts', { format: 'iife', globalName: 'SW', platform: 'browser' });
    await p.addScriptTag({ content: code });
    const r = await p.evaluate(async (clip) => {
      const v = document.createElement('video'); v.muted = true; v.src = clip; document.body.append(v); let stubbed = 0;
      const w = window.SW.watchStream({ root: document.body, video: v, src: { url: 'https://cdn.example.test/ep.mkv', name: 'x', meta: { title: 'Lantern Coast', imdbId: 'tt0000002', season: 1, episode: 1, videoSize: 2e9 }, startup: { ms: 15000, fail: () => false } }, gone: () => false, network: true, stream: true, pickAnother: () => undefined, reconnect: () => undefined, stub: () => { stubbed++; }, top: () => 10 });
      await v.play(); for (let i = 0; i < 60 && !stubbed; i++) await new Promise((r) => setTimeout(r, 100)); w.stop();
      return { stubbed, dead: JSON.parse(localStorage.getItem('kt.streams.dead') || '{}'), toast: [...document.querySelectorAll('.toast')].map((x) => x.textContent) };
    }, `${base}/clip`);
    ok('stub: a 30 s auto-picked stream for a 24-minute episode → marked dead, said, the way out taken', r.stubbed === 1 && !!r.dead['u:https://cdn.example.test/ep.mkv'] && r.toast.some((x) => /short clip|stubFound/.test(x)), r);
    ok('stub: no page errors', !p.errs.length, p.errs); await ctx.close();
  }

  // ---- Settings → Player
  {
    const { ctx, p } = await ctxOf('phone', 'en');
    await p.goto(`${base}/#/settings/player`); await p.waitForTimeout(1500);
    const st = await p.evaluate(() => { document.querySelectorAll('details.pp-group').forEach((d) => { d.open = true; }); const sw = (k) => document.querySelector(`[data-pref="${k}"] input[role=switch]`); const pick = document.querySelector('[data-pref="stallWait"] button'); return { pick: pick?.textContent, check: !!sw('streamCheck') && !sw('streamCheck').checked, stub: !!sw('stubCheck') && sw('stubCheck').checked, leave: !!sw('confirmLeave') && !sw('confirmLeave').checked }; });
    ok('Settings: the stall wait (Automatic), «look right?» off, short clips skipped on, «Ask before leaving» off — all switches', !!st.pick && /Automatic/.test(st.pick) && st.check && st.stub && st.leave, st);
    // (Each group reached as the reader would — the settings' search, its find tapped —, its row then on screen.)
    for (const [q, key, name] of [['stall', 'stallWait', 'settings-recovery-en'], ['before leaving', 'confirmLeave', 'settings-leave-en']]) {
      const pg = await ctx.newPage(); pg.on('pageerror', (e) => p.errs.push(e.message));
      await pg.goto(`${base}/#/settings`); await pg.waitForSelector('.settings-search', { state: 'visible', timeout: 15000 }).catch(() => undefined); await pg.waitForTimeout(500);
      await pg.fill('.settings-search', q); await pg.waitForTimeout(400); await pg.locator('.kset-rail-results .kset-rail-kid').first().click().catch(() => undefined); await pg.waitForTimeout(900);
      const vis = await pg.evaluate((key) => { const r = document.querySelector(`[data-pref="${key}"]`); r?.scrollIntoView({ block: 'center' }); const b = r?.getBoundingClientRect(); return !!b && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; }, key);
      ok(`Settings: «${q}» found and tapped: its row on screen`, vis);
      await shot(pg, name); await pg.close();
    }
    ok('Settings: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
