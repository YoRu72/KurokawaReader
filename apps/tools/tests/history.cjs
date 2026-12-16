// node tests/history.cjs [en|ar] [--shots <dir>] : the library's History, its date groups and its featured titles,
// with made-up titles and fakes only (tests/homefix.cjs; nothing real is reached):
//   in node (src/library/history.ts): the player's memory and the watched marks merged — one entry a title, the newest
//   memory deciding, watched at 90 % or marked, marks alone adding their title —; the date groups (today, this week,
//   this month, each year, no date) in order; the type counts and the filter; the titles taken off (back once watched
//   again); the featured picks the same while the app is open, those gone replaced;
//   in the app, computer 1258 and phone 390: the library's Watchlist / History switch (kept); the watchlist cut by the
//   date it was added, or one list; the sort sheet's type chips with their counts; History: one card a title in date
//   groups, a title known only by its marks named from the catalogue, «… left» and «Watched», the type chips with counts,
//   Posters / Episodes, One list, the words (the toolbar's field; a phone's own field), a card opening the title at its
//   season, «Remove from history» and Undo (the player's memory back); the featured titles over the pane, off and on;
//   targets 48 px on the phone; right-to-left in Arabic. Shots only with --shots.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); const el = await p.$('.lib-hist:not([hidden]) .hist-bar, .lib-wl:not([hidden]) .lib-bar'); if (el) { await el.evaluate((x) => x.scrollIntoView({ block: 'start' })); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `${name}-list.png`) }); await el.evaluate(() => { const s = document.scrollingElement; if (s) s.scrollTop = 0; for (const x of document.querySelectorAll('*')) if (x.scrollTop) x.scrollTop = 0; }); } };
// (Digits as the app writes them in the language: either set, compared as Western ones.)
const W = (x) => String(x).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const DAY = 864e5; const NOW = Date.now();

async function logic() {
  class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
  globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
  const out = await esb.build({ entryPoints: [path.join(__dirname, '..', 'src', 'library', 'history.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const H = mod.exports;
  const mem = [
    { key: 'a1', imdbId: 'tt9000001', season: 1, episode: 3, pos: 600, duration: 1500, at: NOW - 2 * 3600e3, show: 'Glass Harbour' },
    { key: 'a0', imdbId: 'tt9000001', season: 1, episode: 2, pos: 1500, duration: 1500, at: NOW - DAY * 1.5, show: 'Glass Harbour', watched: true },
    { key: 'b', imdbId: 'tt9100002', pos: 5500, duration: 6000, at: NOW - DAY * 3 },
    { key: 'c', anilistId: 77, season: 1, episode: 4, pos: 10, duration: 1440, at: NOW - DAY * 40, show: 'Paper Comets' },
    { key: '/v/home-video.mkv', pos: 20, duration: 60, at: NOW },
  ];
  const seen = { 'tt9100002': NOW - DAY * 9, 'tt9000003:2:5': NOW - DAY * 400, 'tt9000003:2:4': NOW - DAY * 401, 'tt9000001:1:1': NOW - DAY * 20 };
  const e = H.mergeHistory(mem, seen, { watchedPct: 90, nameOf: (k, id) => (id === 'tt9100002' ? { name: 'Echo Valley', poster: 'p.png' } : undefined) });
  ok('merge: one entry a title (memories and marks), files with no title left out', e.length === 4 && e.map((x) => x.key).join() === 'tv:tt9000001,tv:tt9100002,anime:77,tv:tt9000003', e.map((x) => x.key));
  const g = e[0];
  ok('merge: the newest memory decides the episode and the progress; both memories kept with it', g.episode === 3 && Math.abs(g.progress - 0.4) < 1e-9 && !g.watched && g.mems.join() === 'a1,a0' && g.type === 'series', g);
  ok('merge: a film past 90 % is watched, named from the library', e[1].watched && e[1].type === 'movie' && e[1].name === 'Echo Valley' && e[1].poster === 'p.png');
  ok('merge: an anime from its AniList id', e[2].kind === 'anime' && e[2].id === '77' && e[2].name === 'Paper Comets');
  ok('merge: a title known by its marks only: its newest mark, its episode, watched, no name yet', e[3].season === 2 && e[3].episode === 5 && e[3].watched && e[3].name === '' && e[3].date === seen['tt9000003:2:5'] && !e[3].mems.length, e[3]);
  const gr = H.groupByDate(e, (x) => x.date, NOW);
  const y = new Date(NOW).getFullYear(); const y40 = new Date(NOW - DAY * 40).getFullYear();
  ok('date groups: today, this week, then the year(s), in order', gr.map((x) => x.b + (x.year ?? '')).join() === ['today', 'week', ...(y40 === y ? [`year${y}`] : [`year${y40}`]), `year${new Date(NOW - DAY * 400).getFullYear()}`].join(), gr.map((x) => x.b + (x.year ?? '')));
  ok('date groups: this month; no date last', H.bucketFor(NOW - DAY * 12, NOW).b === 'month' && H.groupByDate([{ d: null }, { d: NOW }], (x) => x.d, NOW).map((x) => x.b).join() === 'today,none');
  ok('counts by type', JSON.stringify(H.countByType(e)) === JSON.stringify({ all: 4, movie: 1, series: 3 }));
  ok('filter: a type and words', H.filterHist(e, 'series', 'glass').length === 1 && H.filterHist(e, 'movie').length === 1 && H.filterHist(e, 'all', 'nothing').length === 0);
  ok('prefs: the defaults (watchlist, posters, grouped, featured on)', JSON.stringify(H.histPrefs()) === JSON.stringify(H.HIST_DEFAULT));
  H.setHistPrefs({ pane: 'history', view: 'episodes', flat: true, hidden: { 'tv:tt9000001': NOW - 3600e3 } });
  ok('prefs kept; a title taken off is hidden until watched again', H.histPrefs().pane === 'history' && H.histPrefs().view === 'episodes' && H.isHidden({ key: 'tv:tt9000001', date: NOW - 2 * 3600e3 }) && !H.isHidden({ key: 'tv:tt9000001', date: NOW }));
  const items = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, wide: i === 6 }));
  const p1 = H.pickFeatured(items, 'watchlist'); const p2 = H.pickFeatured(items, 'watchlist');
  ok('featured: four picks, a title with a wide picture among them, the same again', p1.length === 4 && p1.some((x) => x.id === 't6') && p1.map((x) => x.id).join() === p2.map((x) => x.id).join(), p1);
  const gone = p1[0].id; const p3 = H.pickFeatured(items.filter((x) => x.id !== gone), 'watchlist');
  ok('featured: a title gone is replaced, the others kept', p3.length === 4 && !p3.some((x) => x.id === gone) && p1.slice(1).every((x) => p3.some((z) => z.id === x.id)));
  ok('featured: none when nothing is shown', H.pickFeatured([], 'history').length === 0);
}

// ---- in the app
const seedOf = () => ({
  'kt.tv.watchlist': JSON.stringify([
    { id: 'tt300004', type: 'series', name: 'Saltwater Kings', year: '2021', rating: '7.4', added: NOW - 3600e3 },
    { id: 'tt310008', type: 'movie', name: 'Midnight Cartography', year: '2019', rating: '8.1', added: NOW - DAY * 3 },
    { id: 'tt300006', type: 'series', name: 'Midnight Cartography', year: '2024', added: NOW - DAY * 20 },
    { id: 'tt310010', type: 'movie', name: 'Lumen Street', year: '2022', rating: '6.9', added: Date.UTC(2024, 4, 2) }]),
  'kt.player.memory': JSON.stringify({
    '/v/glass-s1e3.mkv': { pos: 600, duration: 1500, at: NOW - 2 * 3600e3, imdbId: 'tt300001', season: 1, episode: 3, show: 'Glass Harbour', cover: 'https://img.example/bg/1.png' },
    '/v/glass-s1e2.mkv': { pos: 1500, duration: 1500, watched: true, at: NOW - DAY * 1.2, imdbId: 'tt300001', season: 1, episode: 2, show: 'Glass Harbour', cover: 'https://img.example/bg/1.png' },
    '/v/echo.mkv': { pos: 5900, duration: 6000, at: NOW - DAY * 4, imdbId: 'tt310007', show: 'Echo Valley', cover: 'https://img.example/bg/7.png' },
    '/v/comets-04.mkv': { pos: 300, duration: 1440, at: NOW - DAY * 40, anilistId: 101, season: 1, episode: 4, show: 'Paper Comets', cover: 'https://img.example/bg/4.png' } }),
  'kt.tv.seen': JSON.stringify({ 'tt310007': NOW - DAY * 4, 'tt300002:2:5': NOW - DAY * 400 }),
});
// (Each title's own page from the made-up catalogue: its index from its id.)
const metaRoute = async (ctx) => ctx.route('https://v3-cinemeta.strem.io/**', (r) => { const m = /\/meta\/(movie|series)\/tt3[01]000?(\d+)\.json/.exec(r.request().url()); const i = m ? Number(m[2]) : 1; return r.fulfill({ headers: F.cors, json: { meta: F.TV(i, m ? m[1] : 'series', { description: 'A made-up story about a made-up place, told over a few evenings.', genres: ['Drama', 'Mystery'] }) } }); });
async function open(br, o) {
  const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark' } }); await metaRoute(ctx);
  await ctx.addInitScript((seed) => { if (localStorage.getItem('kt.test.seeded')) return; localStorage.setItem('kt.test.seeded', '1'); localStorage.setItem('kt.tv.tab', 'watchlist'); for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v); }, seedOf());
  return { ctx, p };
}
const store = (p, name) => p.evaluate((n) => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.endsWith(n)) return JSON.parse(localStorage.getItem(k)); } return null; }, name);
const heads = (p) => p.evaluate(() => [...document.querySelectorAll('.lib-hist:not([hidden]) .hist-h > span:first-child, .lib-wl:not([hidden]) .hist-h > span:first-child')].map((x) => x.textContent));
const small = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < 47.5 || x.w < 47.5)`;

(async () => {
  await logic();
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    for (const pc of [true, false]) {
      const tag = `${lang} ${pc ? 'pc1258' : 'phone390'}`; const { ctx, p } = await open(br, pc ? { pc: true, w: 1258, h: 860, lang, dpr: SHOTS ? 2 : 1 } : { w: 390, h: 844, lang, dpr: SHOTS ? 2 : 1 });
      await p.goto(`${base}#/tv?tab=watchlist`); await p.waitForSelector('.lib-pane'); await p.waitForSelector('.lib-wl .hist-h'); await p.waitForTimeout(400);
      // ---- the watchlist: by date, the counts, the featured titles
      const wh = await heads(p);
      ok(`${tag}: the watchlist cut by when added: today, this week, this month, 2024`, wh.length === 4 && W(wh[3]) === '2024', wh);
      await p.waitForSelector('.lib-hero .dc-hero-slide', { timeout: 8000 }).catch(() => null);
      const hero1 = await p.evaluate(() => [...document.querySelectorAll('.lib-hero .dc-hero-slide')].map((s) => s.dataset.key));
      ok(`${tag}: featured titles over the watchlist, picked from it`, hero1.length >= 2 && hero1.every((k) => ['tt300004', 'tt310008', 'tt300006', 'tt310010'].includes(k)), hero1);
      await p.waitForTimeout(500);
      const heroArt = await p.evaluate(() => [...document.querySelectorAll('.lib-hero .dc-hero-img')].map((i) => i.dataset.src ?? i.getAttribute('src')));
      ok(`${tag}: the featured titles' own wide pictures fetched from the catalogue`, heroArt.some((u) => /\/bg\//.test(u)), heroArt);
      if (lang === 'en') await shot(p, `watchlist-${pc ? 'pc' : 'phone'}-dark-en`);
      // (Grouped / One list: a computer's bar; a phone's sort sheet.)
      if (!pc) { await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-flat-chip'); }
      await p.click(pc ? '.lib-flat [data-k=flat]' : '.lib-flat-chip[data-k=flat]'); await p.waitForTimeout(200);
      ok(`${tag}: «One list»: no date headings`, (await heads(p)).length === 0 && (await p.evaluate(() => document.querySelectorAll('.lib-wl .lib-grid .kc').length)) === 4);
      await p.click(pc ? '.lib-flat [data-k=grouped]' : '.lib-flat-chip[data-k=grouped]'); await p.waitForTimeout(200);
      ok(`${tag}: grouped again`, (await heads(p)).length === 4);
      if (pc) await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-count');
      const counts = await p.evaluate(() => [...document.querySelectorAll('.lib-sheet .lib-group')[1].querySelectorAll('.chip')].map((c) => c.querySelector('.lib-count')?.textContent));
      ok(`${tag}: the sheet's type chips with their counts (all 4, series 2, films 2)`, W(counts.join()) === '4,2,2', counts);
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      if (await p.$('.lib-sheet')) { await p.click('.lib-done').catch(() => null); await p.waitForTimeout(300); }
      // ---- History
      await p.click('.lib-pane [data-k=history]'); await p.waitForSelector('.lib-hist .hist-group .kc'); await p.waitForTimeout(600);
      const hh = await heads(p); const y40 = new Date(NOW - DAY * 40).getFullYear(); const y400 = new Date(NOW - DAY * 400).getFullYear();
      ok(`${tag}: History in date groups: today, this week, then the years`, hh.length === 4 && hh[2].replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) === String(y40) && hh[3].replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) === String(y400), hh);
      const cards = await p.evaluate(() => [...document.querySelectorAll('.lib-hist [data-hist]')].map((c) => ({ k: c.dataset.hist, t: c.querySelector('.anime-title')?.textContent, line: c.querySelector('.hist-line')?.textContent })));
      ok(`${tag}: one card a title, newest first (two episodes of a show: one card)`, cards.map((c) => c.k).join() === 'tv:tt300001,tv:tt310007,anime:101,tv:tt300002', cards);
      await p.waitForFunction(() => [...document.querySelectorAll('.lib-hist [data-hist="tv:tt300002"] .anime-title')].some((x) => x.textContent === 'Northbound Lanterns'), null, { timeout: 8000 }).catch(() => null);
      const named = await p.evaluate(() => document.querySelector('.lib-hist [data-hist="tv:tt300002"] .anime-title')?.textContent);
      ok(`${tag}: a title known only by its marks named from the catalogue`, named === 'Northbound Lanterns', named);
      if (lang === 'en') ok(`${tag}: the time left of the part-watched episode, «Watched» on the film`, /15 min(utes)? left/.test(cards[0].line) && /S1 E3/.test(cards[0].line) && /Watched/.test(cards[1].line), cards.slice(0, 2));
      const tc = await p.evaluate(() => [...document.querySelectorAll('.hist-type')].map((c) => c.querySelector('.lib-count').textContent));
      ok(`${tag}: type chips with counts (4, films 1, series 3)`, W(tc.join()) === '4,1,3', tc);
      const hero2 = await p.evaluate(() => [...document.querySelectorAll('.lib-hero .dc-hero-slide')].map((s) => s.dataset.key));
      ok(`${tag}: the featured titles now from the history`, hero2.length >= 2 && hero2.every((k) => ['tt300001', 'tt310007', '101', 'tt300002'].includes(k)), hero2);
      if (lang === 'en') await shot(p, `history-posters-${pc ? 'pc' : 'phone'}-dark-en`);
      if (!pc) ok(`${tag}: targets at least 48 px (panes, featured, types, view, grouping, words)`, (await p.evaluate(small('.lib-seg button, .lib-feat, .hist-type, .hist-q'))).length === 0, await p.evaluate(small('.lib-seg button, .lib-feat, .hist-type, .hist-q')));
      if (lang === 'ar') {
        const rtl = await p.evaluate(() => { const b = [...document.querySelectorAll('.lib-pane button')].map((x) => x.getBoundingClientRect().left); return { dir: document.documentElement.dir, first: b[0], second: b[1] }; });
        ok(`${tag}: right to left (the first pane on the right)`, rtl.dir === 'rtl' && rtl.first > rtl.second, rtl);
        await shot(p, `history-posters-${pc ? 'pc' : 'phone'}-dark-ar`);
      }
      // the type chips, the words
      await p.click('.hist-type[data-type=movie]'); await p.waitForTimeout(200);
      ok(`${tag}: Films: the film only`, (await p.evaluate(() => [...document.querySelectorAll('.lib-hist [data-hist]')].map((c) => c.dataset.hist))).join() === 'tv:tt310007');
      await p.click('.hist-type[data-type=all]'); await p.waitForTimeout(200);
      await p.fill(pc ? '.dc-search input' : '.hist-q', 'glass');
      await p.waitForTimeout(300);
      const byWords = await p.evaluate(() => [...document.querySelectorAll('.lib-hist [data-hist]')].map((c) => c.dataset.hist));
      ok(`${tag}: the words keep «Glass Harbour»`, byWords.join() === 'tv:tt300001', byWords);
      await p.fill(pc ? '.dc-search input' : '.hist-q', '');
      await p.waitForTimeout(300);
      // Episodes, one list
      await p.click('.hist-view [data-k=episodes]'); await p.waitForSelector('.hist-eps .hist-ep'); await p.waitForTimeout(300);
      const eps = await p.evaluate(() => [...document.querySelectorAll('.hist-eps .hist-ep')].map((c) => ({ k: c.dataset.hist, bar: !!c.querySelector('.kc-bar'), line: c.querySelector('.dc-cont-text small')?.textContent ?? '', w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height) })));
      ok(`${tag}: Episodes: wide cards (16:9), the part-watched one with its bar and its episode`, eps.length === 4 && eps[0].bar && /S|E/.test(eps[0].line) && Math.abs(eps[0].w / eps[0].h - 16 / 9) < 0.05, eps);
      const dup = await p.evaluate(() => [...document.querySelectorAll('.hist-eps .hist-ep.kc-watched-on, .hist-eps .kc-watched-on')].filter((c) => c.querySelector('.dc-cont-chip')).map((c) => c.closest('[data-hist]')?.dataset.hist));
      ok(`${tag}: Episodes: a watched card carries one «Watched» mark, not two`, dup.length === 0, dup);
      if (lang === 'en') await shot(p, `history-episodes-${pc ? 'pc' : 'phone'}-dark-en`);
      await p.click('.hist-flat [data-k=flat]'); await p.waitForTimeout(200);
      ok(`${tag}: One list: no headings`, (await heads(p)).length === 0 && (await p.evaluate(() => document.querySelectorAll('.hist-eps .hist-ep').length)) === 4);
      await p.reload(); await p.waitForSelector('.lib-hist .hist-ep'); await p.waitForTimeout(300);
      const kept = await store(p, 'kt.lib.hist');
      ok(`${tag}: History, Episodes and One list kept after a reload`, kept.pane === 'history' && kept.view === 'episodes' && kept.flat === true && (await heads(p)).length === 0, kept);
      await p.click('.hist-view [data-k=posters]'); await p.click('.hist-flat [data-k=grouped]'); await p.waitForTimeout(300);
      // featured off and on
      await p.click('.lib-feat'); await p.waitForTimeout(200);
      ok(`${tag}: featured off: no hero`, await p.evaluate(() => document.querySelector('.lib-hero-box').hidden && !document.querySelector('.lib-hero')));
      await p.click('.lib-feat'); await p.waitForSelector('.lib-hero .dc-hero-slide');
      // remove and Undo
      const memKeys = async () => Object.keys(await store(p, 'kt.player.memory')).sort().join();
      const before = await memKeys();
      if (pc) { await p.hover('.hist-cell[data-key="tv:tt300001"]'); await p.click('.hist-cell[data-key="tv:tt300001"] .hist-rm'); }
      else { await p.click('[data-hist="tv:tt300001"]', { button: 'right' }).catch(() => null); await p.waitForSelector('.lib-menu .dest-row.danger', { timeout: 4000 }).catch(() => null); if (await p.$('.lib-menu .dest-row.danger')) await p.click('.lib-menu .dest-row.danger'); else await p.evaluate(() => { const c = document.querySelector('[data-hist="tv:tt300001"]'); c.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 300 })); }); }
      await p.waitForTimeout(400);
      if (!pc && await p.$('.lib-menu .dest-row.danger')) { await p.click('.lib-menu .dest-row.danger'); await p.waitForTimeout(400); }
      const after = await p.evaluate(() => [...document.querySelectorAll('.lib-hist [data-hist]')].map((c) => c.dataset.hist));
      ok(`${tag}: «Remove from history»: the title gone, the player's memories of it forgotten`, !after.includes('tv:tt300001') && !(await memKeys()).includes('glass'), { after, mem: await memKeys() });
      await p.click('.undo-snack[data-mode=undo] .toast-act'); await p.waitForTimeout(400);
      const back = await p.evaluate(() => [...document.querySelectorAll('.lib-hist [data-hist]')].map((c) => c.dataset.hist));
      ok(`${tag}: Undo: back, its memories as they were`, back[0] === 'tv:tt300001' && (await memKeys()) === before, { back, mem: await memKeys() });
      // a card opens the title at its season
      await p.click('[data-hist="tv:tt300001"]'); await p.waitForTimeout(300);
      ok(`${tag}: a card opens the title at its season`, /#\/tv\/series\/tt300001\?s=1$/.test(p.url()), p.url());
      ok(`${tag}: no page errors`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
