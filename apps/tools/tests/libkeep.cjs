// The library on screen (0.28), against made-up titles, a stubbed phone (412×915) and a computer's window (1440×900) and
// an AniList kept in memory — no real list, site or download:
//   press and hold (a right-click) on a card, a search result and a schedule row gives the same menu: details, watch,
//   library, status; «Add to library» puts it in and on the list, the status sheet changes both, «Remove» asks: from
//   here only, or from the list too; the library shows the account's titles with their progress, on a computer too;
//   the sheet that deletes files says that the title stays, and it does; its switch off takes it out of the library
//   and leaves the list alone; a series' download the same.
// Run after a build: node tests/libkeep.cjs [en|ar] [--shots <dir>]
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 500000).unref();
const COL = ['#2e6b62', '#6b3a6e', '#2d4a74', '#4a3a78', '#356b4a', '#6b3a55', '#2f5e70', '#4d4a7a'];
const art = (i) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="340"><rect width="240" height="340" fill="${COL[i % 8]}"/><circle cx="${60 + (i * 37) % 120}" cy="120" r="54" fill="${COL[(i + 3) % 8]}"/></svg>`);
const NAMES = ['Harbor of Small Lights', 'Paper Lantern Express', 'The Ninth Platform', 'Salt Wind Diaries', 'Moss Garden Detectives', 'Clockwork Orchard', 'Blue Hour Radio', 'Winter Mapmaker'];
const NOW = Math.floor(Date.now() / 1000);

function makeAl() {
  const S = { saves: [], removed: [], list: new Map([[501, ['CURRENT', 3]], [502, ['CURRENT', 11]], [503, ['PLANNING', 0]], [504, ['COMPLETED', 12]], [505, ['PAUSED', 5]]].map(([id, [status, progress]], k) => [id, { id: 9000 + id, status, progress, score: 0, updatedAt: NOW - 1000 * k }])) };
  const show = (id) => { const i = (id - 501) % 8; const e = S.list.get(id); return { id, idMal: null, type: 'ANIME', title: { romaji: NAMES[i], english: NAMES[i], native: null, userPreferred: NAMES[i] }, synonyms: [], coverImage: { large: art(i), extraLarge: art(i), medium: art(i), color: COL[i] }, bannerImage: null, format: 'TV', status: 'FINISHED', episodes: i ? 12 : 24, duration: 24, season: 'FALL', seasonYear: 2024, startDate: { year: 2024, month: 10, day: 2 }, endDate: {}, genres: ['Drama'], averageScore: 80, popularity: 10, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, description: 'A quiet story.', studios: { nodes: [] }, nextAiringEpisode: null, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, mediaListEntry: e ? { ...e, startedAt: {}, completedAt: {} } : null }; };
  S.answer = (b) => {
    const q = b.query || ''; const v = b.variables || {}; const ids = [501, 502, 503, 504, 505, 506, 507, 508];
    if (/DeleteMediaListEntry/.test(q)) { for (const [k, e] of S.list) if (e.id === v.id) { S.list.delete(k); S.removed.push(k); } return { DeleteMediaListEntry: { deleted: true } }; }
    if (/SaveMediaListEntry/.test(q)) { const id = v.mediaId ?? v.media ?? v.id; S.saves.push([id, v.status, v.progress]); const e = { id: 9000 + id, score: 0, ...S.list.get(id), status: v.status, progress: v.progress, updatedAt: NOW }; S.list.set(id, e); return { SaveMediaListEntry: e }; }
    if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [{ name: 'All', status: 'CURRENT', entries: [...S.list].map(([id, e]) => ({ ...e, media: show(id) })) }] } };
    if (/p1: Page[^{]*\{ pageInfo \{ hasNextPage \} airingSchedules/.test(q)) return Object.fromEntries([...q.matchAll(/(p\d+): Page/g)].map(([, k]) => [k, { pageInfo: { hasNextPage: false }, airingSchedules: k === 'p1' ? [506, 507].map((id, n) => ({ airingAt: NOW + 3600 * (n + 1), episode: 4, media: show(id) })) : [] }]));
    if (/airingSchedules/.test(q)) return { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [506, 507].map((id, k) => ({ id: k, airingAt: NOW + 3600 * (k + 1), episode: 4, mediaId: id, media: show(id) })) } };
    if (/Media\(id: \$id/.test(q)) return { Media: show(v.id) };
    if (/id_in/.test(q)) return { Page: { media: (v.ids || []).map(show) } };
    if (/Page/.test(q)) return { Page: { pageInfo: { hasNextPage: false }, media: ids.map(show), mediaList: [] } };
    return {};
  };
  return S;
}

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const AR = lang === 'ar'; const W = AR ? { add: /^إضافة إلى المكتبة/, rm: /^إزالة من المكتبة/, st: /^الحالة/, watch: /^(شاهد|مشاهدة)/ } : { add: /^Add to library/, rm: /^Remove from library/, st: /^Status/, watch: /^Watch/ };
    for (const pc of [false, true]) {
      const tag = `${lang} ${pc ? 'pc1440' : 'phone412'}`; const S = makeAl(); const errs = [];
      const ctx = await br.newContext({ viewport: pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }, deviceScaleFactor: pc ? 1 : 2, hasTouch: !pc, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
      await ctx.route((u) => !u.href.startsWith(base) && !u.href.startsWith('data:') && !u.href.startsWith('blob:'), (r) => { const q = r.request(); if (/graphql\.anilist\.co/.test(q.url())) { if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: F.cors }); return r.fulfill({ headers: F.cors, json: { data: S.answer(JSON.parse(q.postData() || '{}')) } }); } return r.abort(); });
      await ctx.exposeFunction('__al', (body) => JSON.stringify({ data: S.answer(JSON.parse(body)) }));
      await ctx.addInitScript(({ lang, pc, cover }) => {
        window.__ktRetryScale = 0.05;
        Object.defineProperty(Navigator.prototype, 'onLine', { get: () => true }); // (A machine with only localhost counts as offline, and the app then starts on Downloads.)
        if (!localStorage.getItem('kr.lang')) { localStorage.setItem('kr.lang', lang); const s = { addons: ['anime', 'tv'], uiMode: 'dark' }; localStorage.setItem('kt.settings', JSON.stringify(s)); localStorage.setItem('kr.tools.settings', JSON.stringify(s)); localStorage.setItem('kt.onboard', 'done'); localStorage.setItem('kt.anilist.token', 'x'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'me', scoreFormat: 'POINT_10' })); }
        if (pc) { document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('pc')); return; }
        const task = (id, name, meta) => ({ id, kind: 'http', name, source: { url: `https://x/${id}` }, dir: '/sdcard/Download', state: 'done', done: 700 << 20, total: 700 << 20, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: name, size: 700 << 20, done: 700 << 20, priority: 1 }], addedAt: Date.now() - 6e4, doneAt: Date.now() - 5e4, meta });
        const gone = () => JSON.parse(localStorage.getItem('__gone') || '[]');
        const tasks = () => [task('h4', 'Harbor of Small Lights - 04.mkv', { anilistId: 501, episode: 4, title: 'Harbor of Small Lights', cover }), task('w1', 'Winter Mapmaker - 01.mkv', { anilistId: 508, episode: 1, title: 'Winter Mapmaker' }), task('q1', 'The Quiet Orbit S01E01.mkv', { imdbId: 'tt300001', season: 1, episode: 1, title: 'The Quiet Orbit · S01E01' })].filter((x) => !gone().includes(x.id));
        const subs = {}; const K = new Proxy({ addListener: (ev, cb) => { (subs[ev] ??= []).push(cb); return Promise.resolve({ remove() {} }); }, list: async () => ({ tasks: tasks() }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
          remove: async (o) => { localStorage.setItem('__gone', JSON.stringify([...gone(), o.id])); for (const cb of subs.tasksChanged ?? []) cb({ tasks: tasks() }); return {}; },
          listDir: async (o) => ({ entries: o.path === '/sdcard/Download' ? tasks().map((t) => ({ name: t.name, path: `/sdcard/Download/${t.name}`, dir: false, size: 700 << 20, mtime: 1 })) : [], exists: true }),
          httpRequest: async (o) => (/graphql\.anilist/.test(o.url) ? { status: 200, url: o.url, headers: {}, body: await window.__al(o.body) } : { status: 404, url: o.url, headers: {}, body: '' }) },
        { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: K }, PluginHeaders: [] };
      }, { lang, pc, cover: art(0) });
      const shot = async (n) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, `${n}-${pc ? 'pc' : 'phone'}-${lang}.png`) }); };
      const hold = async (sel) => { const el = p.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await p.waitForTimeout(250); if (pc) await el.click({ button: 'right' }); else { const b = await el.boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 60)); await p.mouse.down(); await p.waitForTimeout(620); await p.mouse.up(); } await p.waitForSelector('.lib-menu'); await p.waitForFunction(() => !document.querySelector('.lib-menu-wait')); return p.$$eval('.lib-menu .dest-row', (r) => r.map((x) => x.textContent.trim())); };
      const pick = async (re) => { const rs = await p.$$eval('.lib-menu .dest-row', (r) => r.map((x) => x.textContent.trim())); const i = rs.findIndex((x) => re.test(x)); if (i < 0) throw new Error(`no row ${re} in ${rs}`); await p.click(`.lib-menu .dest-row >> nth=${i}`); await p.waitForTimeout(400); };
      const lib = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.anime.library') || '{"items":{}}').items);
      const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await p.waitForTimeout(100); } return !!(await f()); };

      // ---- the library: the account's titles, their progress
      await p.goto(`${base}#/anime?tab=library`); await until(async () => (await p.$$('.lib-titles .anime-card')).length >= 5, 45000);
      const cards = await p.$$eval('.lib-titles .anime-card', (c) => c.map((x) => [x.dataset.key, x.querySelector('.anime-badge')?.textContent ?? '']));
      ok(`${tag}: the library holds the account's titles with their progress`, ['501', '502', '503', '504', '505'].every((id) => cards.some((c) => c[0] === id)) && /3 \/ 24|٣ \/ ٢٤/.test(cards.find((c) => c[0] === '501')?.[1] ?? ''), cards);
      ok(`${tag}: its statuses to choose from, each with its count`, (await p.$$eval('.list-status .chip', (c) => c.map((x) => x.dataset.status))).join() === 'ALL,CURRENT,PLANNING,COMPLETED,PAUSED' || !pc, await p.$$eval('.list-status .chip', (c) => c.map((x) => x.textContent)));
      await shot('library');

      // ---- the menu: on a card of the season, then in, its status, out again
      await p.goto(`${base}#/anime?tab=season`); await p.waitForSelector('.anime-card[data-key="507"]');
      let r = await hold('.anime-card[data-key="507"]');
      ok(`${tag}: a card's menu: details, watch, add to library, status`, W.watch.test(r[1]) && W.add.test(r[2]) && W.st.test(r[3]), r); await shot('card-menu');
      const small = await p.$$eval('.lib-menu .dest-row', (x) => x.map((b) => Math.round(b.getBoundingClientRect().height)).filter((n) => n < 48)); ok(`${tag}: its rows at least 48 px on a phone`, pc || !small.length, small);
      await pick(W.add); ok(`${tag}: «Add to library»: in it, and on the list as Planning`, await until(async () => (await lib())[507]?.status === 'PLANNING' && S.list.get(507)?.status === 'PLANNING'), [S.saves, (await lib())[507]]);
      r = await hold('.anime-card[data-key="507"]'); ok(`${tag}: then «Remove from library» and its status`, W.rm.test(r[2]) && W.st.test(r[3]) && r[3].length > 8, r);
      await pick(W.st); await p.waitForSelector('.lib-status'); await shot('status-sheet'); await p.click('.lib-status [data-status="PAUSED"]');
      ok(`${tag}: the status chosen, here and on the list`, await until(async () => (await lib())[507]?.status === 'PAUSED' && S.list.get(507)?.status === 'PAUSED'), S.saves);
      await hold('.anime-card[data-key="507"]'); await pick(W.rm); await p.waitForSelector('.lib-remove'); await shot('remove-sheet');
      await p.click('.lib-remove [data-act="here"]'); await p.waitForTimeout(500);
      ok(`${tag}: «Only from this app's library»: out of it, the list untouched`, !(await lib())[507] && S.list.has(507) && !S.removed.length, [await lib(), S.removed]);
      await hold('.anime-card[data-key="505"]'); await pick(W.rm); await p.click('.lib-remove [data-act="account"]'); await p.waitForTimeout(400);
      ok(`${tag}: «From my AniList list too»: held while it can be undone`, !(await lib())[505] && S.list.has(505));
      await p.click('.undo-snack[data-mode=undo] .toast-act'); await p.waitForTimeout(700); ok(`${tag}: Undo: back with its progress, nothing deleted there`, (await lib())[505]?.progress === 5 && S.list.get(505)?.progress === 5 && !S.removed.length, S.removed);

      // ---- the schedule's rows
      await p.goto(`${base}#/anime?tab=schedule`); await p.waitForSelector('.sched-row'); r = await hold('.sched-row'); ok(`${tag}: a schedule row has the same menu`, W.watch.test(r[1]) && (W.add.test(r[2]) || W.rm.test(r[2])) && W.st.test(r[3]), r); await p.keyboard.press('Escape');

      if (!pc) {
        // ---- files deleted, the title kept
        await p.goto(`${base}#/anime/501`); await p.waitForSelector('.ep-row[data-ep="4"].have'); await shot('entry');
        await p.click('.wl-btn.on'); await p.waitForSelector('.track-sheet .progress-num'); ok(`${tag}: the show's page: 3 of 24`, /3 \/ 24|٣ \/ ٢٤/.test(await p.$eval('.track-sheet .progress-num', (e) => e.textContent))); await p.keyboard.press('Escape'); await p.waitForSelector('.track-sheet', { state: 'detached' });
        const openDel = async () => { await p.click('.ep-row[data-ep="4"] .ep-actions button[data-icon="more"]:not(.ep-note-btn)'); await p.waitForSelector('.ep-menu .dest-row'); await p.click('.ep-menu .dest-row.danger'); await p.waitForSelector('.lib-keep'); };
        await openDel(); const k = await p.$eval('.lib-keep', (e) => ({ on: e.querySelector('input').checked, role: e.querySelector('input').getAttribute('role'), text: e.textContent, h: e.getBoundingClientRect().height }));
        ok(`${tag}: the delete sheet: the title kept, said with its progress`, k.on && k.role === 'switch' && /24|٢٤/.test(k.text) && k.h >= 48, k); await shot('delete-sheet');
        await p.click('.ep-del-opts [data-act="whole"], .sheet .btn.primary.danger'); await until(() => p.evaluate(() => /h4/.test(localStorage.getItem('__gone') || ''))); await p.waitForTimeout(400);
        ok(`${tag}: the files deleted, the title still in the library and on the list`, (await lib())[501]?.progress === 3 && S.list.get(501)?.progress === 3, (await lib())[501]);
        await p.goto(`${base}#/anime?tab=library`); await p.waitForSelector('.lib-titles .anime-card[data-key="501"]'); ok(`${tag}: and still shown there`, true);
        ok(`${tag}: a title whose files are on the phone is in the library, not on the list by itself`, !!(await lib())[508] && !S.list.has(508), Object.keys(await lib()));
        // ---- changed on the site since the last sync: the page shows what the list has now, and counts from it
        S.list.set(502, { ...S.list.get(502), progress: 9 }); await p.goto(`${base}#/anime/502`); await p.click('.wl-btn.on'); await p.waitForSelector('.track-sheet .progress-num');
        ok(`${tag}: the page has the list's number, not the library's older one`, await until(async () => /^\D*(9|٩) \/ /.test(await p.$eval('.progress-num', (e) => e.textContent)) && (await lib())[502]?.progress === 9), [await p.$eval('.progress-num', (e) => e.textContent), (await lib())[502]]); await p.keyboard.press('Escape'); await p.waitForSelector('.track-sheet', { state: 'detached' });
        // ---- the downloads' own sheet, the switch off
        await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.task-card'); await p.click('.task-card[data-id="q1"]'); await p.waitForTimeout(700);
        const rm = await p.$('.btn.text.danger, .btn.danger'); if (rm) { await rm.click(); await p.waitForSelector('.remove-files'); ok(`${tag}: «Remove»: nothing about the library while only the entry goes`, await p.$eval('.lib-keep', (e) => e.hidden).catch(() => true)); await p.click('.remove-files'); await p.waitForTimeout(200);
          ok(`${tag}: with the files deleted: the series can be put in the library`, await p.$eval('.lib-keep', (e) => !e.hidden && !e.querySelector('input').checked)); await p.click('.lib-keep'); await shot('downloads-remove'); await p.click('.sheet .btn.primary.danger'); await p.waitForTimeout(600);
          ok(`${tag}: …and it is`, await p.evaluate(() => (JSON.parse(localStorage.getItem('kt.tv.watchlist') || '[]')).some((x) => x.id === 'tt300001' && x.type === 'series' && x.name === 'The Quiet Orbit')), await p.evaluate(() => localStorage.getItem('kt.tv.watchlist'))); } else ok(`${tag}: the download's own «Remove»`, false);
      }
      ok(`${tag}: no page errors`, !errs.length, errs); await ctx.close();
    }
  }
  await br.close(); web.close(); console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
