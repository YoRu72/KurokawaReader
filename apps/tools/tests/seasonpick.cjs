// node tests/seasonpick.cjs [en|ar] [--shots <dir>]: choosing what «Download season» downloads (src/views/seasonPackSheet.ts,
// src/anime/seasonPack.ts, the entry in src/anime/auto.ts `addFor`), on a stubbed computer (1280×800) and phone (360×800),
// dark. One made-up show (6 episodes out) and one stand-in source: a release per episode from «Lumen» and Lumen's batch
// of 1–6; the engine stubbed (its «add», «torrentInfo», «setFiles», «resume» recorded; nothing reaches the network).
// Checked: every episode row has a tick (a role=checkbox, 48 px on the phone), all on at first; a row tapped or its tick
// turns it off, the count, size and the button («Download selected») follow; «None» → the button off; «All» back;
// «Download» hands over only the episodes left on. «Take the batch»: its files read from the engine (the rows by episode
// while they are being read), the extra off at first; a file turned off and the extra on → exactly those files (and the
// subtitle beside a chosen video) handed to the engine with the batch. The batch's files not to be had: the choice by
// episode, the download added paused, and once the engine reports the files their priorities set, then started.
// Arabic mirrored (the tick at the right, file names left to right); no label out of its box.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const A = require('./uiaudit.cjs');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': A.mime(f) }); fs.createReadStream(f).pipe(res); }).listen(0);
const BASE = `http://127.0.0.1:${web.address().port}`;
const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const BATCH_HASH = 'b7'.repeat(20);
// (The stand-in source: Lumen's episodes 1–6 one by one, and its batch for the show.)
const STANDIN = `const H = (n) => ('c' + String(n).padStart(2, '0')).repeat(14).slice(0, 40);
const B = { title: '[Lumen] Hoshizora no Kissaten (01-06) [1080p] [Batch]', link: 'magnet:?xt=urn:btih:${BATCH_HASH}', hash: '${BATCH_HASH}', size: 2.2e9, seeders: 30, leechers: 0, downloads: 1, accuracy: 'high', type: 'batch' };
export default { async test() { return true; }, async movie() { return []; }, async batch() { return [B]; },
  async single(q) { if (!(q.episode >= 1 && q.episode <= 6)) return [B]; return [{ title: '[Lumen] Hoshizora no Kissaten - ' + String(q.episode).padStart(2, '0') + ' [1080p].mkv', link: 'magnet:?xt=urn:btih:' + H(q.episode), hash: H(q.episode), size: 3.5e8 + q.episode * 1e6, seeders: 12, leechers: 0, downloads: 1, accuracy: 'high' }]; } };`;
const IX = (() => { const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'index.json'), 'utf8'));
  ix.addons = ix.addons.filter((a) => a.kind !== 'anime-provider'); ix.addons.find((a) => a.id === 'anime').children = ['anime-standin'];
  ix.addons.push({ id: 'anime-standin', kind: 'anime-provider', parent: 'anime', name: 'Stand-in', description: 'A test source.', version: '1.0.0', module: 'anime/anime-standin.mjs', sha256: crypto.createHash('sha256').update(STANDIN).digest('hex'), size: Buffer.byteLength(STANDIN), icon: 'magnet' }); return ix; })();
const ID = 7311;
const MEDIA = { id: ID, idMal: null, title: { romaji: 'Hoshizora no Kissaten', english: 'The Starlit Cafe', native: '星空の喫茶店', userPreferred: 'Hoshizora no Kissaten' }, synonyms: [],
  coverImage: { large: '', extraLarge: '', color: '#3f5c6b' }, format: 'TV', status: 'RELEASING', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 2 }, genres: ['Slice of Life'], averageScore: 80, popularity: 10, isAdult: false,
  siteUrl: `https://anilist.co/anime/${ID}`, nextAiringEpisode: { episode: 7, airingAt: Math.floor(Date.now() / 1000) + 5 * 86400 }, duration: 24, description: 'A stand-in.', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } };
// (The batch's files: six episodes, an NCOP, a subtitle beside episode 3, a note.)
const DIR = '[Lumen] Hoshizora no Kissaten (01-06)';
const FILES = [...[1, 2, 3, 4, 5, 6].map((n) => ({ index: n - 1, path: `${DIR}/[Lumen] Hoshizora no Kissaten - ${String(n).padStart(2, '0')} [1080p].mkv`, size: 3.6e8 + n * 1e6 })),
  { index: 6, path: `${DIR}/Extras/[Lumen] Hoshizora no Kissaten - NCOP1 [1080p].mkv`, size: 6e7 },
  { index: 7, path: `${DIR}/[Lumen] Hoshizora no Kissaten - 03 [1080p].ass`, size: 4e4 },
  { index: 8, path: `${DIR}/readme.txt`, size: 900 }];
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no dist (npm run build first)'); process.exit(1); }
  const br = await chromium.launch();
  for (const [kind, vp] of [['pc1280', { width: 1280, height: 800 }], ['phone360', { width: 360, height: 800 }]]) {
    const pc = kind === 'pc1280'; const tag = `${kind} ${LANG}`;
    const ctx = await br.newContext({ viewport: vp, colorScheme: 'dark', deviceScaleFactor: 2, ...(pc ? {} : { hasTouch: true, isMobile: true }) });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const u = r.request().url(); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (/graphql\.anilist\.co/.test(u)) { const q = JSON.parse(r.request().postData() || '{}').query || ''; return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(/Media\(id/.test(q) ? { data: { Media: MEDIA } } : { data: { Page: { pageInfo: { hasNextPage: false }, media: [] } } }) }); }
      const m = /\/main\/repo\/(.*)$/.exec(u);
      if (m && m[1] === 'tools/index.json') return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(IX) });
      if (m && m[1] === 'tools/anime/anime-standin.mjs') return r.fulfill({ status: 200, headers: cors, contentType: 'text/plain', body: STANDIN });
      if (m) { const f = path.join(REPO, m[1]); return fs.existsSync(f) ? r.fulfill({ status: 200, headers: cors, body: fs.readFileSync(f) }) : r.fulfill({ status: 404, headers: cors, body: '' }); }
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    await A.stubShell(ctx, { pc, lang: LANG, base: BASE });
    // (The engine: «add» recorded; «torrentInfo» answers the batch's files when let (window.__info: 'files' | 'hold' |
    // 'fail'); «setFiles» and «resume» recorded; the task list pushed by the test.)
    await ctx.addInitScript(([ID, FILES, HASH]) => {
      if (!sessionStorage.getItem('sp-seeded')) { sessionStorage.setItem('sp-seeded', '1'); const st = JSON.parse(localStorage.getItem('kt.settings') || '{}'); st.addons = (st.addons || []).filter((x) => x !== 'anime' && x !== 'anime-standin'); localStorage.setItem('kt.settings', JSON.stringify(st)); }
      localStorage.setItem('kt.anime.epseason', JSON.stringify({ [ID]: { at: Date.now(), off: 0, season: 1 } }));
      window.__added = []; window.__calls = []; window.__info = 'files'; window.__subs = [];
      const task = (o) => ({ id: `t${window.__added.length}`, kind: 'torrent', name: 'x', source: o.source, dir: '/d', state: o.paused ? 'paused' : 'metadata', done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: Date.now(), meta: o.meta });
      const info = async (src) => { const s = src?.source ?? src; if (!String(s?.magnet ?? '').includes(HASH)) throw new Error('no metadata'); if (window.__info === 'fail') throw new Error('no metadata'); while (window.__info === 'hold') await new Promise((r) => setTimeout(r, 50)); if (window.__info === 'fail') throw new Error('no metadata'); return { name: 'pack', infoHash: HASH, total: 1, files: FILES }; };
      window.__emitTasks = (ts) => { window.__emit?.('tasksChanged', { tasks: ts }); for (const f of window.__subs) f(ts); };
      if (window.kurokawaTools) { const k = window.kurokawaTools; window.kurokawaTools = new Proxy(k, { get: (t, x) => (x === 'add' ? async (o) => { window.__added.push(o); return task(o); } : x === 'torrentInfo' ? info : x === 'setFiles' ? async (id, p) => { window.__calls.push(['setFiles', id, p.join('')]); } : x === 'resume' ? async (id) => { window.__calls.push(['resume', id]); } : x === 'onTasks' ? (cb) => { window.__subs.push(cb); return () => undefined; } : t[x]) }); }
      const C = window.Capacitor; if (C) { const k = C.Plugins.KurokawaTools; C.Plugins.KurokawaTools = new Proxy(k, { get: (t, x) => (x === 'add' ? async (o) => { window.__added.push(o); return { task: task(o) }; } : x === 'torrentInfo' ? async (o) => ({ info: await info(o) }) : x === 'setFiles' ? async (o) => { window.__calls.push(['setFiles', o.id, o.priorities.join('')]); } : x === 'resume' ? async (o) => { window.__calls.push(['resume', o.id]); } : t[x]) }); }
    }, [ID, FILES, BATCH_HASH]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const shot = async (n) => { if (!SHOTS) return; await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await sleep(250); await p.screenshot({ path: path.join(SHOTS, `spick-${n}-${kind}-${LANG}.png`) }); };
    const settle = (fn, ms = 30000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
    const total = async () => digits(await p.textContent('.sp-sheet .sp-total'));
    const goState = () => p.$eval('.sp-sheet .sp-go', (b) => ({ off: b.disabled, text: b.textContent }));
    const ticks = () => p.$$eval('.sp-sheet .sp-ep', (els) => els.map((e) => ({ ep: e.dataset.ep, file: e.dataset.file, on: e.querySelector('.sp-tick')?.getAttribute('aria-checked') === 'true', off: e.classList.contains('off') })));
    const openSheet = async () => { await p.click('.tv-actions .ep-dl-menu'); await settle(() => !!document.querySelector('.ep-menu-season:not(:disabled)'), 10000); await p.click('.ep-menu-season'); return settle(() => !!document.querySelector('.sp-sheet .sp-ep .sp-tick') && !document.querySelector('.sp-sheet .sp-status .spinner'), 60000); };

    await p.goto(`${BASE}/#/settings/addons`); await p.waitForSelector('.addon-row[data-id="anime"] .btn', { timeout: 15000 }); await p.click('.addon-row[data-id="anime"] .btn');
    ok(`${tag}: the Anime add-on and the stand-in installed`, await settle(() => JSON.parse(localStorage.getItem('kt.settings')).addons.includes('anime-standin'), 20000));
    await p.goto(`${BASE}/#/anime/${ID}`);
    ok(`${tag}: «Season» on the show's page`, await settle(() => !!document.querySelector('.tv-actions .ep-dl-menu'), 20000));
    ok(`${tag}: the sheet opens with the episodes found`, await openSheet());

    // ---------- episode by episode ----------
    let r = await ticks();
    ok(`${tag}: six episode rows, each with a tick, all on`, r.length === 6 && r.every((x) => x.on && !x.off), r);
    // (Measured once the sheet has finished opening: mid-way its scale makes every size a little small.)
    await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity && a.playState === "running").map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2000))]));
    const tk = await p.$eval('.sp-sheet .sp-ep .sp-tick', (b) => { const q = b.getBoundingClientRect(); return { role: b.getAttribute('role'), w: q.width, h: q.height, native: !!document.querySelector('.sp-sheet .sp-ep input[type=checkbox]') }; });
    ok(`${tag}: the tick is the app's own (role=checkbox, no native box), ${pc ? '≥ 40' : '≥ 48'} px`, tk.role === 'checkbox' && !tk.native && tk.w >= (pc ? 39.5 : 47.5) && tk.h >= (pc ? 39.5 : 47.5), tk);
    const before = await total();
    ok(`${tag}: the total counts six`, /\b6\b/.test(before) && (await goState()).text.length > 0, before);
    await p.click('.sp-sheet .sp-ep[data-ep="2"] .sp-ep-main');
    await p.click('.sp-sheet .sp-ep[data-ep="4"] .sp-tick');
    r = await ticks();
    ok(`${tag}: a row tapped and a tick tapped turn 2 and 4 off (dimmed)`, r.filter((x) => !x.on).map((x) => x.ep).join() === '2,4' && r.filter((x) => x.off).length === 2, r);
    const after = await total(); const gs = await goState();
    ok(`${tag}: the count and size follow (4), «Download selected»`, /\b4\b/.test(after) && after !== before && !gs.off && gs.text === (LANG === 'ar' ? 'تنزيل المحدد' : 'Download selected'), [after, gs]);
    if (LANG === 'ar') { const m = await p.evaluate(() => { const row = document.querySelector('.sp-ep'); const a = row.querySelector('.sp-tick').getBoundingClientRect(); const b = row.querySelector('.sp-ep-main').getBoundingClientRect(); return { tickRight: a.left > b.left, dir: getComputedStyle(row).direction }; }); ok(`${tag}: mirrored — the tick at the right`, m.tickRight && m.dir === 'rtl', m); }
    await p.evaluate(() => document.querySelector('.sp-sheet .sp-eps').scrollIntoView({ block: 'start' })); await shot('episodes');
    await p.click('.sp-sheet .sp-pick-none');
    ok(`${tag}: «None» → every row off, the button off`, (await ticks()).every((x) => !x.on) && (await goState()).off);
    await p.click('.sp-sheet .sp-pick-all');
    ok(`${tag}: «All» → every row on, «Download all»`, (await ticks()).every((x) => x.on) && (await goState()).text === (LANG === 'ar' ? 'تنزيل الكل' : 'Download all'));
    await p.click('.sp-sheet .sp-ep[data-ep="2"] .sp-tick'); await p.click('.sp-sheet .sp-ep[data-ep="4"] .sp-tick');
    const au = await A.run(p, { pc, rtl: LANG === 'ar', kinds: ['overflow-label', 'stray-text', 'missing-label', 'empty-icon'], scope: '.sp-sheet' });
    ok(`${tag}: no label leaves its box, nothing unlabelled`, !au.length, au);
    await p.click('.sp-sheet .sp-go');
    ok(`${tag}: «Download selected» hands over 1, 3, 5, 6 only`, await settle(() => window.__added.length >= 4, 15000) && await sleep(300).then(() => p.evaluate(() => window.__added.map((o) => o.meta?.episode).sort((a, b) => a - b).join())) === '1,3,5,6', await p.evaluate(() => window.__added.map((o) => o.meta?.episode)));
    await settle(() => !document.querySelector('.sp-sheet'), 5000);

    // ---------- the batch: its files ----------
    await p.evaluate(() => { window.__added = []; window.__info = 'hold'; });
    ok(`${tag}: opens again, the batch offered`, await openSheet() && !!(await p.$('.sp-sheet .sp-batch .sp-take')));
    await p.click('.sp-sheet .sp-batch .sp-take');
    ok(`${tag}: taking the batch reads its files (rows by episode meanwhile)`, await settle(() => !!document.querySelector('.sp-sheet .sp-pack-state .spinner') && document.querySelectorAll('.sp-sheet .sp-pack-ep').length === 6, 5000));
    await p.evaluate(() => { window.__info = 'files'; });
    ok(`${tag}: … then its files: six episodes and the NCOP (subtitle and note not rows)`, await settle(() => document.querySelectorAll('.sp-sheet .sp-file').length === 7, 8000), await p.evaluate(() => document.querySelectorAll('.sp-sheet .sp-file').length));
    r = await ticks();
    ok(`${tag}: the episodes on, the extra off at first`, r.filter((x) => x.on).map((x) => x.file).join() === '0,1,2,3,4,5' && r.find((x) => x.file === '6')?.on === false, r);
    const nm = await p.$eval('.sp-sheet .sp-file .sp-file-name', (e) => ({ dir: getComputedStyle(e).direction, text: e.textContent }));
    ok(`${tag}: a file's name left to right`, nm.dir === 'ltr' && /Hoshizora/.test(nm.text), nm);
    await p.click('.sp-sheet .sp-file[data-file="4"] .sp-ep-main'); await p.click('.sp-sheet .sp-file[data-file="6"] .sp-tick');
    const tf = await total();
    ok(`${tag}: the total counts files (6 of 7)`, /\b6\b/.test(tf) && (LANG === 'ar' ? /الملفات/.test(tf) : /files/.test(tf)), tf);
    await p.evaluate(() => document.querySelector('.sp-sheet .sp-batch').scrollIntoView({ block: 'start' })); await shot('batch');
    await p.click('.sp-sheet .sp-go');
    ok(`${tag}: the batch handed over once with exactly the files chosen (+ 03's subtitle)`, await settle(() => window.__added.length === 1, 15000) && await p.evaluate(() => { const o = window.__added[0]; return JSON.stringify(o.files) === '[0,1,2,3,5,6,7]' && !o.paused && o.meta?.batch === true; }), await p.evaluate(() => window.__added.map((o) => ({ files: o.files, paused: o.paused, meta: o.meta?.batch }))));
    await settle(() => !document.querySelector('.sp-sheet'), 5000);

    // ---------- the batch: its files not to be had first ----------
    // (A fresh page: the files read above are kept for a while per torrent.)
    await p.reload(); await settle(() => !!document.querySelector('.tv-actions .ep-dl-menu'), 20000);
    await p.evaluate(() => { window.__added = []; window.__calls = []; window.__info = 'fail'; });
    ok(`${tag}: opens again`, await openSheet());
    await p.click('.sp-sheet .sp-batch .sp-take');
    ok(`${tag}: no file list → the episodes, said so`, await settle(() => !!document.querySelector('.sp-sheet .sp-pack-state') && !document.querySelector('.sp-sheet .sp-pack-state .spinner') && document.querySelectorAll('.sp-sheet .sp-pack-ep').length === 6, 8000));
    await p.click('.sp-sheet .sp-pack-ep[data-ep="5"] .sp-tick');
    ok(`${tag}: the total «about»`, /\b5\b/.test(await total()));
    await shot('batch-later');
    await p.click('.sp-sheet .sp-go');
    ok(`${tag}: added paused, no file list given`, await settle(() => window.__added.length === 1, 15000) && await p.evaluate(() => window.__added[0].paused === true && !window.__added[0].files));
    await sleep(300);
    ok(`${tag}: nothing started before the files are known`, await p.evaluate(() => !window.__calls.length), await p.evaluate(() => window.__calls));
    await p.evaluate((FILES) => { window.__emitTasks([{ id: 't1', kind: 'torrent', name: 'pack', source: window.__added[0].source, dir: '/d', state: 'paused', done: 0, total: 1, downSpeed: 0, upSpeed: 0, addedAt: Date.now(), files: FILES.map((f) => ({ ...f, done: 0, priority: 1 })), meta: window.__added[0].meta }]); }, FILES);
    ok(`${tag}: the engine's files → episode 5 left out (and the extra, the note), then started`, await settle(() => window.__calls.length >= 2, 5000) && await p.evaluate(() => JSON.stringify(window.__calls) === JSON.stringify([['setFiles', 't1', '111101010'], ['resume', 't1']])), await p.evaluate(() => window.__calls));
    ok(`${tag}: no page errors`, !errs.length, errs.slice(0, 3));
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
