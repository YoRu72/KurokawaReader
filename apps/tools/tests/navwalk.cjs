// node tests/navwalk.cjs [en|ar]: the app gone through with one thumb on a pretend phone, English and Arabic —
//   1. a place left and come back to: its tab, scrolled as it was, the words typed; the open place tapped again: the top,
//      then its first tab; a page inside it: back to the tab it was opened from;
//   2. a place held: its inner places, one tap — or the finger slid onto one —; the same from a tile of «All places»;
//   3. the page swiped sideways: the next tab under the finger (Arabic: the other way), never from a row that scrolls
//      sideways nor from the screen's edge; the chosen name in view;
//   4. the bar: names on one line at 360 px in the five languages, with five places; the header (and the bar, when asked
//      to) away while a list is read down, back with the first move up, nothing left empty;
//   5. the search of the whole app: a place, a download, a setting opened at its row, a file, what was watched, the words
//      carried over to a section's own search; Back from what it opened, and from it;
//   6. Back from a section's first page; the app's held icon; Android having ended the app: opened where it was, a video only offered.
const { chromium } = require('playwright'); const F = require('./filesphone-fixture.cjs');
const LANGS = process.argv[2] ? [process.argv[2]] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 400000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ['Harbor of Small Lights', 'Paper Lantern Express', 'The Ninth Platform', 'Salt Wind Diaries', 'Moss Garden Detectives', 'Clockwork Orchard', 'Kite Over Asagiri', 'Winter Mapmaker'];
const pic = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="46" height="65"><rect width="46" height="65" fill="#357"/></svg>');
const med = (i) => ({ id: 100 + i, idMal: 800 + i, type: 'ANIME', title: { romaji: NAMES[i % 8], english: NAMES[i % 8], native: null, userPreferred: NAMES[i % 8] }, synonyms: [], coverImage: { large: pic, medium: pic, extraLarge: pic, color: '#446688' }, bannerImage: null, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, averageScore: 78, meanScore: 78, popularity: 100 - i, favourites: 5, genres: ['Drama'], isAdult: false, startDate: { year: 2026, month: 10, day: 1 }, endDate: {}, nextAiringEpisode: null, studios: { nodes: [], edges: [] }, tags: [], relations: { edges: [] }, recommendations: { nodes: [], edges: [] }, characters: { edges: [], nodes: [] }, staff: { edges: [] }, externalLinks: [], streamingEpisodes: [], rankings: [], stats: {}, mediaListEntry: null, siteUrl: '', description: 'Made up.' });
const al = (q, v) => {
  const pageInfo = { hasNextPage: false, total: 40, currentPage: 1, lastPage: 1 }; const many = (n, o = 0) => Array.from({ length: n }, (_, i) => med(i + o));
  if (q.includes('trending:')) return Object.fromEntries(['trending', 'airing', 'season', 'top', 'movies'].map((k, i) => [k, { media: many(12, i * 12) }]));
  if (/airingSchedules/.test(q)) return { Page: { pageInfo, airingSchedules: Array.from({ length: 24 }, (_, k) => ({ id: k, episode: 4, airingAt: Math.floor(Date.now() / 1000) + (k - 3) * 14000, media: med(k) })) } };
  if (/GenreCollection/.test(q)) return { GenreCollection: ['Action', 'Drama'], MediaTagCollection: [] };
  if (/Media\s*\(/.test(q)) return { Media: med((v.id ?? 100) - 100) };
  return { Page: { pageInfo, media: many(40), studios: [], threads: [] } };
};
// (The app's own Arabic, read where it stands: the corrected words are looked for, whatever they are now.)
const AR = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/i18n/ar.ts'), 'utf8'); const said = (k) => new RegExp(`\\b${k}: ?(['"])(.*?)\\1`).exec(AR)[2];
const first = (e) => `${String(e.message ?? e).split('\n')[0]}  (${/navwalk\.cjs:(\d+):\d+\)?\s*(?:\n|$)(?![\s\S]*navwalk\.cjs:\1)/.exec(String(e.stack))?.[0].trim() ?? ''})`;
const TASKS = Array.from({ length: 34 }, (_, i) => ({ id: `t${i}`, kind: 'http', name: i === 0 ? 'Harbor of Small Lights - 08.mkv' : `recording ${String(i).padStart(2, '0')}.zip`, source: { url: `https://x.example/${i}` }, dir: F.K, state: i < 2 ? 'downloading' : i === 2 ? 'failed' : 'done', done: 5e8, total: 1e9, downSpeed: i < 2 ? 1e6 : 0, upSpeed: 0, files: [], addedAt: 1.76e12 - i * 1e6, engine: 'native' }));
// (A trailer fetched to be watched is no download of the reader's: never found as one.)
TASKS.push({ ...TASKS[3], id: 'tr', name: 'Trailer of Small Lights.mp4', meta: { kind: 'trailer' } });
const ADDONS = ['anime', 'tv', 'player', 'files', 'subtitles', 'archives'];

(async () => {
  const web = await F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const z = await F.zipListing();
  const phone = async (lang, { w = 412, h = 915, set = {}, more = {} } = {}) => {
    const ctx = await br.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await ctx.route('**/*', (r) => { const u = r.request().url(); const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; if (u.startsWith(base) || /^(data|blob):/.test(u)) return r.continue();
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      if (/graphql\.anilist\.co/.test(u)) { const b = JSON.parse(r.request().postData() || '{}'); return r.fulfill({ headers, json: { data: al(b.query || '', b.variables || {}) } }); }
      return r.fulfill({ status: 404, headers, body: '' }); });
    await ctx.addInitScript(F.phone, { z, lang, K: F.K, P: F.P, SD: F.SD, ZIP: F.ZIP, many: 0 });
    await ctx.addInitScript(({ tasks, set, addons, more, lang }) => {
      if (sessionStorage.getItem('walk')) localStorage.setItem('kt.settings', localStorage.getItem('walk.set') ?? ''); else sessionStorage.setItem('walk', '1'), localStorage.setItem('kt.settings', JSON.stringify({ addons, ...set }));
      localStorage.setItem('kr.lang', sessionStorage.getItem('walk.lang') ?? lang); localStorage.setItem('kt.onboard', 'done'); if (!localStorage.getItem('kt.cache.animeIdx')) localStorage.setItem('kt.cache.animeLists', JSON.stringify({ 'list:0:CURRENT': { at: Date.now(), v: [{ id: 555, title: 'Lanterns Over Kanda', synonyms: ['Kanda no Akari'], seasonYear: 2024 }] } })); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      localStorage.setItem('kt.player.memory', JSON.stringify({ '/v/a.mkv': { pos: 700, duration: 1500, at: Date.now() - 1000, anilistId: 103, episode: 4, show: 'Salt Wind Diaries' } }));
      // (The fixture writes its own settings at every load: the page's last ones are put back over them.)
      const keep = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { keep.call(this, k, v); if (k === 'kt.settings') keep.call(localStorage, 'walk.set', v); }; keep.call(localStorage, 'walk.set', localStorage.getItem('kt.settings'));
      const P = window.Capacitor.Plugins.KurokawaTools; const x = { list: async () => ({ tasks }), httpRequest: undefined, revived: async () => JSON.parse(sessionStorage.getItem('walk.revived') ?? 'null') ?? { revived: false, go: null }, ...more };
      window.Capacitor.Plugins.KurokawaTools = new Proxy(P, { get: (t, k) => (k in x ? x[k] : t[k]) });
    }, { tasks: TASKS, set, addons: ADDONS, more, lang });
    const p = await ctx.newPage(); p.setDefaultTimeout(9000); const errs = []; p.on('pageerror', (e) => { if (!/Access is denied for this document/.test(e.message)) errs.push(e.message); }); /* (the fixture on about:blank) */ const cdp = await ctx.newCDPSession(p);
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
    const T = { ctx, p, errs, send, w, h,
      hash: () => p.evaluate(() => location.hash || '#/'),
      drag: async (a, b, { steps = 10, ms = 130, end = true, hold = 0 } = {}) => { await send('touchStart', [a]); if (hold) await sleep(hold); for (let i = 1; i <= steps; i++) { await send('touchMove', [[a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]]); await sleep(ms / steps); } if (end) { await send('touchEnd', []); await sleep(550); } },
      mid: (sel) => p.locator(sel).first().boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2]),
      tap: async (sel, ms = 500) => { await p.locator(sel).first().tap(); await sleep(ms); },
      hold: async (sel) => { const m = await T.mid(sel); await send('touchStart', [m]); await sleep(560); return m; },
      up: async (ms = 300) => { await send('touchEnd', []); await sleep(ms); },
      body: () => p.evaluate(() => { const b = [...document.querySelectorAll('#app .view > .body')].filter((e) => e.getClientRects().length).pop(); return b ? { y: Math.round(b.scrollTop), top: Math.round(b.getBoundingClientRect().top), max: b.scrollHeight - b.clientHeight } : null; }),
      tab: () => p.evaluate(() => [...document.querySelectorAll('#app .tabline')].filter((e) => e.getClientRects().length).map((l) => { const i = [...l.children].findIndex((x) => x.matches('.on, [aria-selected="true"]')); const r = l.children[i]?.getBoundingClientRect(); return { i, seen: !!r && r.left >= -1 && r.right <= innerWidth + 1 }; })[0]),
      back: async () => { await p.evaluate(() => window.__back()); await sleep(500); } };
    return T;
  };
  for (const lang of LANGS) {
    const rtl = lang === 'ar'; const L = (s) => `${lang}: ${s}`;
    try {
      const T = await phone(lang); const { p } = T; const bar = (d) => `.bottom-nav [data-dest="${d}"]`; const tab = (i) => `#app .tabline > button:nth-child(${i + 1})`;
      const to = (dir, y = 520) => { const [a, b] = (dir > 0) !== rtl ? [330, 90] : [90, 330]; return [[a, y], [b, y + 6]]; }; // (+1: the next)
      await p.goto(base + '#/'); await p.waitForSelector('.task-card'); await sleep(2200);
      // (Each part by itself: one that cannot go on leaves the others their turn.)
      const part = async (name, fn) => { try { await p.evaluate(() => { document.querySelectorAll('.sheet').forEach((x) => x.__close?.()); location.hash = '#/'; }); await sleep(700); await fn(); } catch (e) { fails++; console.log('FAIL', L(name), 'stopped:', first(e)); await T.send('touchEnd', []).catch(() => 0); } };
      // ---- 1. places kept
      await part('1', async () => {
        await T.tap(bar('anime'), 1500); await T.tap(tab(1), 1500); await p.waitForFunction(() => { const b = document.querySelector('#app .anime-view > .body'); return b && b.scrollHeight - b.clientHeight > 700; });
        await p.evaluate(() => { const v = document.querySelector('#app .anime-view'); v.dataset.was = 'mine'; v.querySelector(':scope > .body').scrollTop = 600; }); await sleep(300);
        // (`whole`: the very page that was left, not one made anew at its address.)
        const whole = async () => { const b = await T.body(); return [await T.hash(), b, await p.evaluate(() => document.querySelector('#app .anime-view')?.dataset.was ?? null)]; }; const asLeft = (x) => x[0] === '#/anime?tab=season' && Math.abs((x[1]?.y ?? 0) - 600) < 30 && x[2] === 'mine';
        await T.tap(bar('downloads')); ok(L('another place'), (await T.hash()) === '#/');
        await T.tap(bar('anime'), 900); { const x = await whole(); ok(L('come back to: the same tab, scrolled as it was'), asLeft(x), x); }
        // (A show opened by a link from elsewhere is a visit: Back returns to the link, the tab has kept its own page.)
        await T.tap(bar('downloads')); await p.evaluate(() => { location.hash = '#/anime/103'; }); await sleep(900); const there = await T.hash(); await T.back(); await sleep(400); ok(L('a show visited by a link, Back: where the link was'), there === '#/anime/103' && (await T.hash()) === '#/', [there, await T.hash()]);
        await T.tap(bar('anime'), 900); { const x = await whole(); ok(L('the tab after a visit: its own page still, scrolled as it was'), asLeft(x), x); }
        // (A tab chosen on such a visit is the visit's own.)
        await T.tap(bar('downloads')); await p.evaluate(() => { location.hash = '#/anime?tab=schedule'; }); await sleep(900); await T.tap(tab(3), 900); const on = await T.hash(); await T.back(); await sleep(400); ok(L('a tab chosen on a visit, Back: where the link was'), on === '#/anime?tab=list' && (await T.hash()) === '#/', [on, await T.hash()]);
        await T.tap(bar('anime'), 900); { const x = await whole(); ok(L('the tab after that visit: its own page still'), asLeft(x), x); }
        await p.evaluate(() => { location.hash = '#/anime/103'; }); await sleep(900); await T.back(); await sleep(400); { const x = await whole(); ok(L('a show opened from the page, Back: that page whole'), asLeft(x), x); }
        // (The line of tabs is away while a page is read down: a little up brings it back.)
        await T.drag([300, 400], [300, 460], { steps: 8, ms: 160 }); const y0 = (await T.body()).y; await T.tap(tab(0), 900); await T.tap(tab(1), 1500); { const b = await T.body(); ok(L('a tab left and come back to: scrolled as it was'), y0 > 400 && Math.abs(b.y - y0) < 50, [y0, b]); }
        await T.tap(bar('anime'), 900); { const b = await T.body(); ok(L('the open place tapped: the top of the same tab'), (await T.hash()) === '#/anime?tab=season' && b.y < 5, [await T.hash(), b]); }
        await T.tap(bar('anime'), 900); ok(L('tapped again at the top: its first tab'), (await T.tab())?.i === 0, [await T.hash(), await T.tab()]);
        await T.tap(tab(1), 900); await p.evaluate(() => { location.hash = '#/anime/103'; }); await sleep(900); await T.tap(bar('anime'), 900);
        ok(L('tapped on a page opened from a tab: that tab'), (await T.hash()) === '#/anime?tab=season', await T.hash());
        await T.tap(bar('downloads')); await T.tap('.downloads-view .hd-search, .downloads-view [data-icon="search"]'); await p.fill('.dl-search input', 'recording 1'); await sleep(500); const n0 = await p.locator('.task-card').count();
        await T.tap(bar('search')); await T.tap(bar('downloads')); ok(L('the words typed in Downloads are still there'), (await p.inputValue('.dl-search input')) === 'recording 1' && (await p.locator('.task-card').count()) === n0 && n0 > 0 && n0 < 34, n0);
        await T.tap('.downloads-view .hd-search, .downloads-view [data-icon="close"]');
      });
      // (A section's own search opened by its button: Back closes it onto the tab it covered.)
      await part('1b', async () => {
        await T.tap(bar('anime'), 700); await p.evaluate(() => { location.hash = '#/anime?tab=schedule'; }); await sleep(900); await T.tap('.anime-view .hd-search', 900); const on = await T.hash(); await T.back();
        ok(L('a section\'s search opened by its button: Back closes it'), on === '#/anime?tab=search' && (await T.hash()) === '#/anime?tab=schedule', [on, await T.hash()]);
      });
      // ---- 2. a place held
      await part('2', async () => {
        await T.hold(bar('anime')); const held = await p.$$eval('.hold-menu .hold-list .hold-row', (e) => e.map((x) => [x.dataset.go, Math.round(x.getBoundingClientRect().height)]));
        ok(L('Anime held: its tabs, 48 px each'), held.map((x) => x[0]).join() === 'discover,season,schedule,list,library,downloads' && held.every((x) => x[1] >= 48), held);
        const row = await T.mid('.hold-row[data-go="schedule"]'); await T.send('touchMove', [row]); await sleep(80); const lit = await p.$$eval('.hold-row.over', (e) => e.map((x) => x.dataset.go)); await T.up(1100);
        ok(L('the finger slid onto «Schedule» and let go: there'), lit.join() === 'schedule' && (await T.hash()) === '#/anime?tab=schedule' && !(await p.$('.hold-menu')), [lit, await T.hash()]);
        await T.hold(bar('downloads')); await T.up(); ok(L('let go where it was: the menu stays, no place opened'), !!(await p.$('.hold-menu')) && (await T.hash()) === '#/anime?tab=schedule');
        const box = await p.$eval('.hold-menu', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom]; }); ok(L('inside the screen'), box.every((x) => x >= 7), box);
        await T.tap('.hold-row[data-go="done"]', 700); ok(L('«Finished» tapped: the finished downloads'), (await T.hash()) === '#/?f=done' && (await p.locator('.task-card').count()) >= 1, await T.hash());
        await T.hold(bar('tv')); await T.up(); await T.back(); ok(L('Back closes the menu only'), !(await p.$('.hold-menu')) && (await T.hash()) === '#/?f=done', await T.hash());
        await T.tap('.nav-more', 700); await T.hold('.nav-places [data-dest="files"]'); await T.up(500); const vols = await p.$$eval('.hold-menu .hold-list .hold-row', (e) => e.map((x) => x.dataset.go));
        ok(L('Files held in «All places»: its storages'), vols.includes(F.P) && vols.includes(F.SD), vols);
        await T.tap(`.hold-row[data-go="${F.SD}"]`, 900); ok(L('one tapped: that storage, the menu gone'), decodeURIComponent(await T.hash()) === `#/files?p=${F.SD}` && !(await p.$('.sheet')), await T.hash());
        await p.evaluate((x) => { location.hash = `#/files?p=${encodeURIComponent(x)}`; }, F.K + '/Sub'); await sleep(900); await T.tap('.nav-more', 700); await T.tap('.nav-places [data-dest="files"]', 900);
        ok(L('Files opened again from inside a folder: the top of its storage'), [F.P, F.K].map((x) => `#/files?p=${x}`).includes(decodeURIComponent(await T.hash())), await T.hash());
      });
      // ---- 3. the tabs under the finger
      await part('3', async () => {
        await T.tap(bar('anime'), 700); await p.evaluate(() => { location.hash = '#/anime?tab=season'; }); await sleep(1500); const [a, b] = to(1);
        await T.drag(a, b, { end: false }); const mid = await p.evaluate(() => { const v = document.querySelector('#app .anime-view'); const x = new DOMMatrix(getComputedStyle(v.querySelector(':scope > .body')).transform).m41; const on = v.querySelector('.tabline > .on'); return { x, dx: parseFloat(getComputedStyle(on).getPropertyValue('--tab-dx')) || 0 }; });
        ok(L('the page is under the finger, the line goes along'), Math.abs(Math.abs(mid.x) - 240) < 14 && Math.sign(mid.x) === (rtl ? 1 : -1) && Math.sign(mid.dx) === (rtl ? -1 : 1), mid);
        await T.up(1300); ok(L('let go: the next tab'), (await T.hash()) === '#/anime?tab=schedule', await T.hash());
        await T.drag(...to(1)); await sleep(700); await T.drag(...to(1)); await sleep(700); { const x = await T.tab(); ok(L('two more: the library, its name in view'), (await T.hash()) === '#/anime?tab=library' && x.i === 4 && x.seen, [await T.hash(), x]); }
        await T.drag(...to(1)); await sleep(700); { const x = await T.tab(); ok(L('one more: the last, Downloads, its name in view'), (await T.hash()) === '#/anime?tab=downloads' && x.i === 5 && x.seen, [await T.hash(), x]); }
        await T.drag(...to(1)); await sleep(500); ok(L('past the last: stays, back in place'), (await T.hash()) === '#/anime?tab=downloads' && (await p.evaluate(() => !document.querySelector('#app .anime-view > .body').style.transform)), await T.hash());
        await T.drag(...to(-1)); await sleep(700); ok(L('the other way: the one before'), (await T.hash()) === '#/anime?tab=library', await T.hash());
        await T.drag([200, 400], [205, 620]); ok(L('a move down changes nothing'), (await T.hash()) === '#/anime?tab=library', await T.hash());
        await p.evaluate(() => { location.hash = '#/anime?tab=season'; }); await sleep(900); const edge = (x0) => T.drag([x0, 520], [x0 < 200 ? 240 : 170, 526]); await edge(8); await edge(404); ok(L('from the screen\'s edges: Android\'s Back, not a tab'), (await T.hash()) === '#/anime?tab=season', await T.hash());
        await p.evaluate(() => { location.hash = '#/anime?tab=discover'; }); await sleep(1500);
        const strip = await p.evaluate(() => { const s = [...document.querySelectorAll('#app .anime-view > .body *')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 100 && e.clientHeight > 90); if (!s) return null; s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect(); return r.top + r.height / 2; }); await sleep(300);
        if (strip) { await T.drag(...to(1, strip)); ok(L('a row of covers swiped: the row moves, not the tab'), !/tab=season/.test(await T.hash()), await T.hash()); } else ok(L('a row of covers to swipe'), false);
        await T.tap(bar('downloads'), 600); await p.evaluate(() => { location.hash = '#/?f=active'; }); await sleep(500);
      });
      // ---- 4. the bars
      await part('4', async () => {
        await p.evaluate(() => { location.hash = '#/'; }); await sleep(700); const wide = () => p.evaluate(() => { const v = [...document.querySelectorAll('#app .view > .body')].filter((e) => e.getClientRects().length).pop(); const n = document.querySelector('.bottom-nav').getBoundingClientRect(); return { top: Math.round(v.getBoundingClientRect().top), bar: Math.round(v.parentElement.querySelector(':scope > .topbar').getBoundingClientRect().bottom), bottom: Math.round(innerHeight - v.getBoundingClientRect().bottom), nav: Math.round(innerHeight - n.top), fab: Math.round(innerHeight - (document.querySelector('.downloads-view .fab')?.getBoundingClientRect().bottom ?? 0)) }; });
        const w0 = await wide(); await T.drag([300, 700], [300, 300], { steps: 14, ms: 260 }); await sleep(500); const w1 = await wide();
        ok(L('read down: the header and the tabs away, the page in their room, the bar stays'), w0.top > 90 && w1.top <= 2 && w1.bar <= 2 && w1.bottom === w0.bottom && w1.nav === w0.nav, [w0, w1]);
        await T.drag([300, 400], [300, 470], { steps: 8, ms: 160 }); await sleep(300); ok(L('the first move up brings them back'), (await wide()).top === w0.top, await wide());
        await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.navAway = true; localStorage.setItem('kt.settings', JSON.stringify(s)); }); await p.reload(); await p.waitForSelector('.task-card'); await sleep(1800);
        await T.drag([300, 700], [300, 300], { steps: 14, ms: 260 }); await sleep(500); const w2 = await wide(); ok(L('asked for: the bar away too, + down in its room'), w2.nav <= 0 && w2.fab < w0.fab - 30 && w2.fab >= 8, [w0, w2]);
        await T.drag([300, 400], [300, 470], { steps: 8, ms: 160 }); await sleep(300); const w3 = await wide(); ok(L('… and back'), w3.nav === w0.nav && w3.fab === w0.fab, [w0, w3]);
      });
      // ---- 5. the search of the whole app
      await part('5', async () => {
        await T.tap('.nav-more', 700); await T.tap('.nav-find', 900); ok(L('two taps from anywhere: the search, its field ready'), (await T.hash()) === '#/find' && (await p.evaluate(() => document.activeElement?.className)) === 'find-input', await T.hash());
        const find = async (q, ms = 900) => { await p.fill('.find-input', q); await sleep(ms); return p.evaluate(() => { const o = {}; let k = ''; for (const e of document.querySelector('.find-list').children) if (e.matches('.find-head')) k = e.textContent; else if (e.matches('.lk-card')) o[k] = [...e.querySelectorAll('.find-row b')].map((x) => x.textContent); return o; }); };
        const S = rtl ? { sched: said('animeSchedule'), set: 'التنقل بين', places: 'الأقسام', dl: 'التنزيلات', settings: 'الإعدادات', files: 'الملفات', watched: said('findWatched') } : { sched: 'schedule', set: 'swipe between', places: 'Places', dl: 'Downloads', settings: 'Settings', files: 'Files', watched: 'Watched' };
        let f = await find(S.sched); ok(L('a place inside a place'), (f[S.places] ?? []).length >= 1, f);
        f = await find('small lights'); ok(L('a download by its name, a trailer left out'), f[S.dl]?.length === 1 && f[S.dl][0].startsWith('Harbor'), f);
        f = await find('kanda no', 1500); ok(L('a title of the reader\'s list, by another of its names'), Object.values(f).some((l) => l[0]?.startsWith?.('Lanterns Over Kanda')), f);
        f = await find('salt wind'); ok(L('what was watched'), f[S.watched]?.[0] === 'Salt Wind Diaries', f);
        ok(L('the words carried over to each section\'s own search'), (Object.values(f).pop() ?? []).length >= 3 && Object.values(f).pop().every((x) => x.includes('salt wind')), f);
        await p.locator('.find-list > .lk-card').last().locator('.find-row').first().tap(); await sleep(1200); const own = decodeURIComponent(await T.hash()); await T.back();
        ok(L('one tapped: that search, and Back to the results'), own === '#/anime?tab=search&q=salt wind' && decodeURIComponent(await T.hash()) === '#/find?q=salt wind' && (await p.inputValue('.find-input')) === 'salt wind', [own, await T.hash()]);
        f = await find('deep', 1400); ok(L('a file of the phone'), (f[S.files] ?? []).some((x) => /^deep/i.test(x)), f); ok(L('looked for on the card too'), await p.evaluate((sd) => window.__calls.includes(`search:deep@${sd}`), F.SD));
        f = await find(S.set, 2200); ok(L('a setting'), (f[S.settings] ?? []).length >= 1, f);
        await p.locator('.find-row', { hasText: f[S.settings]?.[0] ?? '-' }).first().tap(); await sleep(1600);
        const at = await p.evaluate(() => { const r = document.querySelector('.settings-view .kset-jumped') ?? [...document.querySelectorAll('#general .switch-row')].find((e) => e.getClientRects().length); const b = r?.getBoundingClientRect(); return { h: location.hash, seen: !!b && b.top > 0 && b.bottom < innerHeight - 60, text: r?.textContent }; });
        ok(L('opened at its row'), at.h === '#/settings/general' && at.seen && (at.text ?? '').length > 5, at);
        // (Back from there, before the next part starts from the downloads again.)
        await T.back(); ok(L('Back: the search as it was'), decodeURIComponent(await T.hash()) === `#/find?q=${S.set}` && (await p.inputValue('.find-input')) === S.set, await T.hash());
        await T.back(); ok(L('Back again: where the search was opened from'), (await T.hash()) === '#/', await T.hash());
      });
      // ---- 6. Back, the held icon, a start after Android had ended the app
      await part('6', async () => {
        await T.tap(bar('anime'), 700); await T.back(); ok(L('Back on a section\'s first page: the downloads'), (await T.hash()) === '#/', await T.hash());
        await p.evaluate(() => sessionStorage.setItem('walk.revived', JSON.stringify({ revived: false, go: '/find' }))); await p.goto('about:blank'); await p.goto(base); await p.waitForSelector('.find-view'); await sleep(500); await T.back(); ok(L('the app\'s held icon: Search, with the downloads under it'), (await T.hash()) === '#/', await T.hash());
        await T.tap(bar('anime'), 600); await p.evaluate(() => { location.hash = '#/anime?tab=season'; }); await sleep(1500); await p.evaluate(() => { document.querySelector('#app .anime-view > .body').scrollTop = 600; }); await sleep(200);
        await p.evaluate(() => { window.dispatchEvent(new Event('ktleft')); sessionStorage.setItem('walk.revived', JSON.stringify({ revived: true, go: null })); localStorage.setItem('kt.tmp.playerFrom', JSON.stringify({ hash: '#/anime?tab=season', at: Date.now() - 6e5 })); });
        await p.goto('about:blank'); await p.goto(base); await p.waitForSelector('.anime-view'); await sleep(2600); { const b2 = await T.body(); ok(L('ended by Android and opened again: the same tab, scrolled as it was'), (await T.hash()) === '#/anime?tab=season' && Math.abs(b2.y - 600) < 40, [await T.hash(), b2]); }
        ok(L('… the video left offered, not started'), !(await p.$('.kt-player')) && /Salt Wind/.test((await p.$eval('.toast', (e) => e.textContent).catch(() => '')) ?? ''));
      });
      ok(L('no page errors'), !T.errs.length, T.errs); await T.ctx.close();
    } catch (e) { fails++; console.log('FAIL', lang, e.stack || e); }
  }
  // ---- 4. names on one line, five places, 360 px, the five languages; and on its side
  { const T = await phone('en', { w: 360, h: 740, set: { navMain: ['downloads', 'search', 'anime', 'tv', 'capture'] } }); const { p } = T;
    for (const lang of ['en', 'ar', 'ja', 'ko', 'zh']) {
      if (lang === 'en') await p.goto(base + '#/'); else { await p.evaluate((l) => sessionStorage.setItem('walk.lang', l), lang); await p.reload(); }
      await p.waitForSelector('.bottom-nav .nav-more'); await sleep(900);
      const n = await p.$$eval('.bottom-nav > button', (e) => e.map((x) => { const l = x.querySelector('.nav-label'); const r = x.getBoundingClientRect(); const cs = getComputedStyle(l); return { t: l.textContent, one: l.getBoundingClientRect().height > 8 && l.getBoundingClientRect().height < parseFloat(cs.fontSize) * 1.9 && l.scrollWidth <= l.clientWidth + 1 && !l.classList.contains('fit2'), px: parseFloat(cs.fontSize), big: r.width >= 48 && r.height >= 48, named: (x.getAttribute('aria-label') || x.title || '').length >= 2 }; }));
      ok(`360 px, ${lang}: six names whole on one line, 48 px each, each with its full name`, n.length === 6 && n.every((x) => x.one && x.px >= 12 && x.big && x.named), n);
    }
    ok('no page errors', !T.errs.length, T.errs); await T.ctx.close(); }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
