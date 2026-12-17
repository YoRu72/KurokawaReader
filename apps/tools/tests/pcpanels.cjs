// node tests/pcpanels.cjs [--shots <dir>] — P10/P12/P14 on a computer: the episodes drawer, the stream switcher, the
// 0–9 jump marks, the shortcuts page's conflict warning, the black-screen recovery. With fakes only: the title data
// (v3-cinemeta) and a manifest add-on's streams answered by routes, the desktop bridge a stand-in.
//   · alone: the switcher's filters (quality and format read from the text, a choice no stream has put back to «any»,
//     cached only never empties the list, the count of filters on), the stream playing found by its hash or address;
//   · the drawer: Shift+E opens it at the end side (the start side in Arabic), 440 px at most over a shade; this
//     episode («Now playing», Restart) and the season's others from the title data; Escape closes it, the focus back;
//   · the switcher: W opens it; the add-on's streams listed as they come, the one playing first and marked; Filters:
//     the quality chips with their counts, one picked narrows the list and counts on the button, Reset; Escape closes
//     the filters first, then the switcher; a stream picked plays in place (a new player on its address);
//   · a digit held: the ten marks over the seek bar, the one jumped to lit, gone 1.6 s after it is let go;
//   · Settings → Shortcuts: a key another action has said in its row, the key still asked for;
//   · a video with sound and no picture (0×0): asked again after 6 s, «1 of 5» said.
// KT_CLIP=<file> plays that file instead of the repository's clip (screenshots).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const esb = require('esbuild'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const CLIP = process.env.KT_CLIP || path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
/** Arabic-Indic digits read as ASCII. */
const nd = (x) => String(x ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));

(async () => {
  // ---- alone
  const F = await load('player/pc/streamFilter.ts');
  const it = (o) => ({ key: o.k, sourceId: o.src ?? 'a', sourceName: o.src ?? 'a', sourceKind: 'addon', resolution: o.r ?? 0, size: 0, cached: {}, release: { title: o.t ?? '' }, name: o.t, ...o });
  const L = [it({ k: '1', t: 'Show 1080p WEB-DL', r: 1080, url: 'http://x/1' }), it({ k: '2', t: 'Show 2160p BluRay REMUX', r: 2160, infoHash: 'aa' }), it({ k: '3', t: 'Show 720p WEBRip', r: 720, infoHash: 'bb', src: 'b' }), it({ k: '4', t: 'Show HDCAM', r: 480, infoHash: 'cc' }), it({ k: '5', t: 'Show 1080p HDTV', r: 1080, infoHash: 'dd' })];
  ok('quality read from the text: 4K, 1080p, 720p, CAM before the resolution', ['1080p', '4K', '720p', 'cam', '1080p'].every((q, i) => F.qualityKey(L[i]) === q), L.map(F.qualityKey));
  ok('format read from the text: WEB-DL, Remux, WEBRip, CAM, HDTV', ['WEB-DL', 'Remux', 'WEBRip', 'CAM', 'HDTV'].every((q, i) => F.formatOf(L[i]) === q), L.map(F.formatOf));
  const none = () => false;
  let v = F.applyFilters(L, { ...F.NO_FILTERS, quality: '1080p' }, none, false);
  ok('1080p: two left, one filter on; the counts over every stream, in order', v.list.length === 2 && v.active === 1 && JSON.stringify(v.quality.map((o) => [o.id, o.count])) === '[["4K",1],["1080p",2],["720p",1],["cam",1]]', v.quality);
  v = F.applyFilters(L, { ...F.NO_FILTERS, mode: 'direct', source: 'a' }, none, false); ok('direct only, one source: the address one', v.list.length === 1 && v.list[0].key === '1' && v.active === 2);
  v = F.applyFilters(L, { ...F.NO_FILTERS, quality: 'telesync', format: 'HDTV', source: 'zz' }, none, false); ok('a choice no stream has: back to «any»', v.filters.quality === 'all' && v.filters.source === 'all' && v.filters.format === 'HDTV' && v.list.length === 1);
  v = F.applyFilters(L, { ...F.NO_FILTERS, cachedOnly: true }, (s) => !!s.url, true); ok('cached only: the cached ones, the others counted', v.list.length === 1 && v.uncached === 4);
  v = F.applyFilters(L, { ...F.NO_FILTERS, cachedOnly: true }, none, true); ok('cached only with none cached: the whole list (never empty)', v.list.length === 5);
  ok('the one playing: by hash and file, or by address', F.isCurrent(L[1], { hash: 'AA' }) && !F.isCurrent({ ...L[1], fileIdx: 2 }, { hash: 'aa', fileIdx: 1 }) && F.isCurrent(L[0], { url: 'http://x/1' }) && !F.isCurrent(L[2], { url: 'http://x/1' }));

  // ---- the app, with a computer's stand-in bridge
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-pcpanels-')); const SOUND = path.join(MEDIA, 'sound.webm');
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=30', '-c:a', 'libopus', SOUND]); } catch { /* no ffmpeg: that part skipped */ }
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : p === '/sound' ? SOUND : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.mp4': 'video/mp4' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const base = `http://127.0.0.1:${port}`;
  const ID = 'tt0000001';
  const META = { meta: { id: ID, imdb_id: ID, type: 'series', name: 'Harbour Lights', poster: 'https://img.example/p.svg', videos: [1, 2, 3].map((e) => ({ id: `${ID}:1:${e}`, season: 1, episode: e, name: ['Arrival', 'The Second Tide', 'Third'][e - 1], released: '2024-01-0' + e + 'T00:00:00Z', thumbnail: `https://img.example/e${e}.svg` })) } };
  const LONG = 'Harbour.Lights.S01E01.1080p.WEB-DL.DDP5.1.H.264\n💾 1.4 GB 👤 120 ⚙️ Fake\nA long line of what this release holds: the English audio, three subtitle tracks, the chapters, a note from the group and more words so that it runs past two lines on purpose.';
  const STREAMS = [
    { name: 'Fake\n1080p', title: LONG, url: `${base}/clip?b=1` },
    { name: 'Fake\n2160p', title: 'Harbour.Lights.S01E01.2160p.BluRay.REMUX.HEVC\n💾 18.2 GB 👤 44', infoHash: 'a'.repeat(40), fileIdx: 0 },
    { name: 'Fake\n720p', title: 'Harbour.Lights.S01E01.720p.WEBRip.x265\n💾 600 MB 👤 9', infoHash: 'b'.repeat(40) },
    { name: 'Fake\nHDTV', title: 'Harbour.Lights.S01E01.1080p.HDTV.x264\n💾 2.1 GB', infoHash: 'c'.repeat(40) },
    { name: 'Fake\nPlaying', title: 'Harbour.Lights.S01E01.1080p.WEB\nthe one playing', url: `${base}/clip` },
  ];
  const RECORD = { id: 'stremio:fake', name: 'Fake Add-on', version: '1.0.0', format: 'stremio', code: 'https://addon.example.test/u', repo: 'https://addon.example.test/u/manifest.json', query: '', enabled: true, serves: ['stream'], streamRes: { types: ['series', 'movie'], idPrefixes: ['tt'] } };
  const br = await chromium.launch();
  const ctxOf = async (lang, theme = 'dark', vp = { width: 1280, height: 720 }, dsf = 1) => {
    const ctx = await br.newContext({ viewport: vp, colorScheme: theme, deviceScaleFactor: dsf });
    await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith(base)) return r.continue();
      if (u.startsWith('https://v3-cinemeta.strem.io/meta/series/')) return r.fulfill({ headers: cors, json: META });
      if (u.startsWith('https://img.example/')) return r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#2d4a63"/><circle cx="120" cy="30" r="14" fill="#8fb3d9"/></svg>' });
      if (u.startsWith('https://addon.example.test/u/stream/series/')) return r.fulfill({ headers: cors, json: { streams: STREAMS } });
      return r.fulfill({ status: 404, headers: cors, body: '' }); });
    await ctx.addInitScript(([lang, theme]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', lang, uiMode: theme, settingsLayout: 'list', playerPauseOverlay: false })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d' });
    }, [lang, theme]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(600);
    await p.evaluate((rec) => new Promise((res, rej) => { const o = indexedDB.open('kurokawa-tools', 1); o.onupgradeneeded = () => { for (const s of ['meta', 'files']) if (!o.result.objectStoreNames.contains(s)) o.result.createObjectStore(s); }; o.onsuccess = () => { const tx = o.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put([rec], 'anime:providers'); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }; o.onerror = () => rej(o.error); }), RECORD);
    await p.reload(); await p.waitForTimeout(800);
    return { ctx, p };
  };
  const play = async (p, url, name, meta) => { await p.evaluate(([url, name, meta]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url, name, ...(meta ? { meta } : {}) } })), [url, name, meta]); await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 }); await p.waitForTimeout(1200); };
  const wake = async (p) => { await p.mouse.move(640, 300); await p.mouse.move(660, 320); await p.waitForTimeout(250); };

  for (const [lang, theme] of [['en', 'dark'], ['ar', 'dark'], ['en', 'light']]) {
    const T = `${lang} ${theme}:`; const { ctx, p } = await ctxOf(lang, theme); const full = lang === 'en' && theme === 'dark';
    await play(p, `${base}/clip`, 'Harbour Lights S01E01', { title: 'Harbour Lights', imdbId: ID, season: 1, episode: 1 });
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); v.currentTime = 1; document.activeElement?.blur?.(); });
    // ---- the drawer
    await wake(p); const btn = await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].some((b) => /^(Episodes|الحلقات)$/.test(b.getAttribute('aria-label') ?? '')));
    ok(`${T} an episodes button in the top bar`, btn);
    await p.keyboard.press('Shift+KeyE'); await p.waitForSelector('.pcx-epd-wrap.open', { timeout: 5000 }).catch(() => undefined);
    await p.waitForSelector('.pcx-epd-row', { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(450);
    const d = await p.evaluate(() => { const a = document.querySelector('.pcx-epd'); const r = a.getBoundingClientRect(); const rows = [...document.querySelectorAll('.pcx-epd-row')];
      return { w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth, rows: rows.map((x) => ({ cur: x.hasAttribute('data-current'), label: x.querySelector('.pcx-epd-label')?.textContent, title: x.querySelector('.pcx-epd-title')?.textContent, play: x.querySelector('.pcx-epd-play')?.textContent })),
        shade: getComputedStyle(document.querySelector('.pcx-epd-scrim')).backgroundColor, focus: !!document.activeElement?.closest('.pcx-epd'), bars: !document.querySelector('.kt-player').classList.contains('hide-ui') }; });
    const atEnd = lang === 'ar' ? d.left === 0 : d.right === d.vw;
    ok(`${T} drawer: 440 px at the ${lang === 'ar' ? 'start (Arabic)' : 'end'} side, over a 35 % shade, the focus in, the bars held`, d.w === 440 && atEnd && /0\.35/.test(d.shade) && d.focus && d.bars, d);
    ok(`${T} drawer: the season's every episode from the title data, this one marked and Restart, the others with Play`, d.rows.length === 3 && d.rows[0].cur && /1/.test(nd(d.rows[0].label)) && /2/.test(nd(d.rows[1].label)) && d.rows[1].title === 'The Second Tide' && d.rows[0].play !== d.rows[1].play, d.rows);
    await shot(p, `drawer-${lang}-${theme}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(450);
    ok(`${T} drawer: Escape closes it (the player stays)`, await p.evaluate(() => !document.querySelector('.pcx-epd-wrap') && !!document.querySelector('.kt-player')));
    // ---- the switcher
    await p.keyboard.press('KeyW'); await p.waitForSelector('.pcx-sw-row', { timeout: 10000 }).catch(() => undefined); await p.waitForTimeout(600);
    const s = await p.evaluate(() => { const c = document.querySelector('.pcx-sw').getBoundingClientRect(); const rows = [...document.querySelectorAll('.pcx-sw-row')];
      return { w: Math.round(c.width), h: Math.round(c.height), vh: innerHeight, n: rows.length, first: rows[0]?.classList.contains('now'), nowText: rows[0]?.querySelector('.pcx-sw-now')?.textContent, count: document.querySelector('.pcx-sw-count').textContent, more: rows.some((r) => r.querySelector('.pcx-sw-more:not([hidden])')), back: getComputedStyle(document.querySelector('.pcx-sw-back')).backgroundColor }; });
    ok(`${T} switcher: the add-on's five streams, the one playing first and marked, 880 px at most and 82 % high`, s.n === 5 && s.first && !!s.nowText && s.w <= 880 && s.h <= Math.ceil(s.vh * 0.82) && /0\.72/.test(s.back), s);
    ok(`${T} switcher: the count said; Show more where the text runs long`, /5/.test(nd(s.count)) && s.more, s);
    await p.click('.pcx-sw-fbtn'); await p.waitForTimeout(250);
    const m = await p.evaluate(() => [...document.querySelectorAll('.pcx-sw-menu .pcx-sw-chip')].map((c) => c.textContent));
    ok(`${T} filters: kinds, the qualities with their counts, the formats`, m.some((x) => /^1080p\s*[3٣]$/.test(x.replace(/\s+/g, ' ').trim().replace(' ', ''))) && m.some((x) => /4K UHD/.test(x)) && m.some((x) => /Remux/.test(x)), m);
    await shot(p, `switcher-filters-${lang}-${theme}`);
    await p.evaluate(() => [...document.querySelectorAll('.pcx-sw-menu .pcx-sw-chip')].find((c) => /^4K UHD/.test(c.textContent))?.click()); await p.waitForTimeout(250);
    const f1 = await p.evaluate(() => ({ n: document.querySelectorAll('.pcx-sw-row').length, badge: document.querySelector('.pcx-sw-fbadge:not([hidden])')?.textContent }));
    ok(`${T} filters: 4K picked → the one playing and the 4K one, «1» on the button`, f1.n === 2 && /[1١]/.test(f1.badge ?? ''), f1);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(`${T} Escape: the filters first, the switcher stays`, await p.evaluate(() => document.querySelector('.pcx-sw-menu').hidden && !!document.querySelector('.pcx-sw')));
    if (full) {
      await p.click('.pcx-sw-fbtn'); await p.click('.pcx-sw-reset'); await p.waitForTimeout(200);
      ok(`${T} Reset: every stream back`, await p.evaluate(() => document.querySelectorAll('.pcx-sw-row').length === 5 && document.querySelector('.pcx-sw-fbadge').hidden));
      await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
      ok(`${T} Escape again: the switcher closed, the player still there`, await p.evaluate(() => !document.querySelector('.pcx-sw') && !!document.querySelector('.kt-player')));
      // ---- the 0–9 marks
      await wake(p); await p.keyboard.down('Digit5'); await p.waitForTimeout(250);
      const j = await p.evaluate(() => { const x = document.querySelector('.pcx-jump'); return x && !x.hidden ? { n: x.children.length, lit: [...x.children].findIndex((c) => c.classList.contains('lit')), bars: !document.querySelector('.kt-player').classList.contains('hide-ui') } : null; });
      ok(`${T} a digit held: ten marks over the bar, 5 lit, the bars shown`, !!j && j.n === 10 && j.lit === 5 && j.bars, j);
      await shot(p, `digit-chips-${lang}-${theme}`);
      await p.keyboard.up('Digit5'); await p.waitForTimeout(500); const still = await p.evaluate(() => !document.querySelector('.pcx-jump').hidden); await p.waitForTimeout(1500);
      ok(`${T} let go: shown 1.6 s more, then gone`, still && await p.evaluate(() => document.querySelector('.pcx-jump').hidden));
      // ---- a stream picked plays in place
      await p.keyboard.press('KeyW'); await p.waitForSelector('.pcx-sw-row', { timeout: 10000 }); await p.waitForTimeout(400);
      await p.evaluate(() => [...document.querySelectorAll('.pcx-sw-row')].find((r) => /1080p\.WEB-DL/.test(r.textContent))?.click());
      await p.waitForFunction(() => /[?&]b=1/.test(document.querySelector('.kt-player video')?.src ?? ''), null, { timeout: 15000 }).catch(() => undefined);
      ok(`${T} a stream picked: the player plays it in place`, await p.evaluate(() => /[?&]b=1/.test(document.querySelector('.kt-player video')?.src ?? '') && document.querySelectorAll('.kt-player').length === 1));
    } else {
      await p.keyboard.press('Escape'); await p.waitForTimeout(250);
      await wake(p); await p.keyboard.down('Digit3'); await p.waitForTimeout(250); await shot(p, `digit-chips-${lang}-${theme}`); await p.keyboard.up('Digit3');
    }
    ok(`${T} no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // ---- a folder's queue on a computer: «Playlist» opens the queue sheet (order, take out, count) — the episodes
  // drawer stays for shows, and a playlist's drawer offers «Edit queue» —; reordered by the keyboard and the pointer.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'dark', { width: 1258, height: 976 }, SHOTS ? 2 : 1);
    await p.evaluate((b) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/clip?f=1`, name: 'Folder 01.mkv', playlist: [1, 2, 3, 4].map((i) => ({ url: `${b}/clip?f=${i}`, name: `Folder 0${i}.mkv` })) } })), base);
    await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 }); await p.waitForTimeout(1200);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); document.activeElement?.blur?.(); });
    await wake(p); await p.keyboard.press('Shift+KeyE'); await p.waitForSelector('.pcx-epd-queue', { timeout: 5000 }).catch(() => undefined);
    ok(`queue ${lang}: a playlist's drawer offers «Edit queue»`, !!(await p.$('.pcx-epd-queue')));
    await shot(p, `pc-drawer-queue-${lang}`);
    await p.click('.pcx-epd-queue').catch(() => undefined); await p.waitForSelector('[data-menu="playlist"]', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(400);
    const head = () => p.$eval('[data-menu="playlist"] .sheet-head h3', (e) => e.textContent).catch(() => '');
    ok(`queue ${lang}: the queue sheet on a computer, «1 of 4»`, /[1١].*[4٤]/.test(await head()), await head());
    const names = () => p.$$eval('[data-menu="playlist"] .kt-plrow .name', (e) => e.map((x) => x.textContent.replace(/\D/g, '')).join(','));
    await p.focus('[data-menu="playlist"] [data-i="3"] .kt-pl-drag'); await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
    ok(`queue ${lang}: moved up by the keyboard (its handle, ↑)`, (await names()) === '01,02,04,03', await names());
    const hb = await p.$eval('[data-menu="playlist"] [data-i="3"] .kt-pl-drag', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const tb = await p.$eval('[data-menu="playlist"] [data-i="1"]', (e) => { const r = e.getBoundingClientRect(); return { y: r.y + 4 }; });
    await p.mouse.move(hb.x, hb.y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(hb.x, hb.y + ((tb.y - hb.y) * i) / 8); await p.mouse.up(); await p.waitForTimeout(250);
    ok(`queue ${lang}: dragged up with the pointer`, (await names()) === '01,03,02,04', await names());
    await shot(p, `pc-queue-sheet-${lang}`);
    await p.locator('[data-menu="playlist"] .kt-pl-bar .btn').first().click(); await p.click('[data-menu="playlist"] [data-i="3"] .kt-pl-main');
    await p.locator('[data-menu="playlist"] .kt-pl-bar .btn.danger').click(); await p.waitForTimeout(250);
    ok(`queue ${lang}: one taken out, the count follows («of 3»)`, /[3٣]/.test(await head()) && (await names()) === '01,03,02', [await head(), await names()]);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    // («Playlist» in ⋯ More: the same sheet, not the drawer.)
    await wake(p); await p.evaluate(() => document.querySelector('.kt-player [data-icon="more"]')?.click()); await p.waitForTimeout(400);
    await p.evaluate(() => { const r = [...document.querySelectorAll('.sheet .dest-row')].find((x) => /^(Playlist|قائمة التشغيل)/.test(x.textContent.trim())); r?.click(); }); await p.waitForTimeout(500);
    ok(`queue ${lang}: ⋯ → Playlist opens the queue sheet, not the drawer`, !!(await p.$('[data-menu="playlist"]')) && !(await p.$('.pcx-epd-wrap')));
    ok(`queue ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // ---- Settings → Shortcuts: the conflict said in the row
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang);
    await p.goto(`${base}/#/settings/shortcuts`); await p.waitForSelector('#shortcuts .kt-key-row', { timeout: 15000 }); await p.waitForTimeout(400);
    await p.evaluate(() => { const c = document.querySelector('#shortcuts .kt-key-row[data-action="streams"] .kt-key-chip:not(.add)'); c.scrollIntoView({ block: 'center' }); c.click(); }); await p.waitForTimeout(200);
    await p.keyboard.press('KeyF'); await p.waitForTimeout(300);
    const w = await p.evaluate(() => { const r = document.querySelector('#shortcuts .kt-key-row[data-action="streams"]'); return { text: r.querySelector('.kt-keys-conflict')?.textContent, waits: !!r.querySelector('.kt-key-chip.capturing') }; });
    ok(`shortcuts ${lang}: «F is used for Full screen» in the row, the key still asked for`, !!w.text && /F/.test(w.text) && w.waits, w);
    await p.evaluate(() => document.querySelector('#shortcuts .kt-keys-conflict').scrollIntoView({ block: 'center' })); await shot(p, `shortcuts-conflict-${lang}`);
    await p.keyboard.press('KeyQ'); await p.waitForTimeout(300);
    ok(`shortcuts ${lang}: another key taken, the warning gone`, await p.evaluate(() => !document.querySelector('.kt-keys-conflict') && (JSON.parse(localStorage.getItem('kt.player.keys') || '{}').streams ?? []).includes('KeyQ')));
    ok(`shortcuts ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // ---- sound and no picture: asked again (another player's black-screen check)
  if (fs.existsSync(SOUND)) {
    const { ctx, p } = await ctxOf('en');
    await play(p, `${base}/sound`, 'Episode 4');
    await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some((x) => /1/.test(x.textContent) && /5/.test(x.textContent)), null, { timeout: 15000 }).catch(() => undefined);
    const tt = await p.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent));
    ok('black screen: playing with no picture → asked again, «1 of 5»', tt.some((x) => /1/.test(x) && /5/.test(x)), tt);
    await shot(p, 'recovery-notice-en-dark');
    ok('black screen: no page errors', !p.errs.length, p.errs); await ctx.close();
  } else console.log('skip black screen: no ffmpeg');
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
