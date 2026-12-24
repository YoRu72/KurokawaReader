// node tests/cardmenu.cjs [en|ar] [--shots <dir>] : a title card's menu rows, «Share as link» and the computer's hover
// preview, in the app (dist/) with made-up titles and fakes only (tests/homefix.cjs; AniList and the catalogue answered
// here):
//   menu (PC 1258, right-click): the library (added, then «Remove from library»), «Mark all watched» (every
//   aired episode and the series marked; Undo puts the marks back), «Mark as unwatched», «Auto-download new episodes»
//   (a follow made from the episode after the latest out; «Stop auto-downloading»), «Open in the browser», «Share as
//   link» (kurokawatools://title/series/<id> copied); a «continue watching» card streamed from an address: «Copy stream
//   link»; an anime: the same rows and its status without an account, and with one «Add to library» sent as Planning;
//   title links: kurokawatools://title/<kind>/<id> handed to the app opens the page; a bad one is said so, nothing opened;
//   hover preview (PC): after the dwell a panel with the title, the facts, the synopsis; the part watched («Resume S1 E2»,
//   its bar); moving to another card moves it; leaving closes it; its «List» puts the title on the watchlist; off in
//   Settings (no panel then); never on a phone (touch); the menu on a phone is a sheet with 48 px rows.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const NOW = Date.now(); const DAY = 864e5;
const iso = (d) => new Date(NOW + d * DAY).toISOString();

// (The catalogue's page of a series: three episodes out, one to come.)
async function catalogue(ctx) {
  await ctx.route('https://v3-cinemeta.strem.io/**', (r) => {
    const m = /\/meta\/(movie|series)\/([^/.]+)/.exec(r.request().url()); const type = m?.[1] ?? 'series'; const id = m?.[2] ?? 'tt300001'; const i = Number(id.slice(-1)) || 0;
    const videos = type === 'series' ? [1, 2, 3, 4].map((e) => ({ id: `${id}:1:${e}`, season: 1, episode: e, name: `Made-up episode ${e}`, released: iso(e === 4 ? 9 : -40 + e) })) : undefined;
    r.fulfill({ headers: F.cors, json: { meta: F.TV(i, type, { id, imdb_id: id, ...(videos ? { videos } : {}) }) } });
  });
}
// (AniList: a show's page and the list entry written, on top of the home's answers.)
async function anilist(ctx, sent) {
  await F.anilist(ctx);
  await ctx.route('https://graphql.anilist.co/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    const b = JSON.parse(r.request().postData() || '{}'); const q = b.query || '';
    const show = (id) => ({ id, idMal: null, title: { romaji: 'Lantern Drift', english: 'Lantern Drift', native: null, userPreferred: 'Lantern Drift' }, synonyms: [], coverImage: { large: 'https://img.example/poster/2.png', extraLarge: 'https://img.example/poster/2.png', color: '#446688' }, bannerImage: 'https://img.example/bg/2.png', format: 'TV', status: 'FINISHED', episodes: 12, season: 'FALL', seasonYear: 2025, startDate: { year: 2025 }, genres: ['Adventure'], averageScore: 81, popularity: 10, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, nextAiringEpisode: null, mediaListEntry: null, description: 'A made-up show about lanterns drifting down a river town.', duration: 24, studios: { nodes: [] }, relations: { edges: [] } });
    if (/SaveMediaListEntry/.test(q)) { sent.push(b.variables); return r.fulfill({ headers: F.cors, json: { data: { SaveMediaListEntry: { id: 77, status: b.variables.status, progress: b.variables.progress, score: 0 } } } }); }
    if (/Media\(id: \$id/.test(q)) return r.fulfill({ headers: F.cors, json: { data: { Media: show(b.variables.id) } } });
    if (/media\(id_in: \$ids/.test(q)) return r.fulfill({ headers: F.cors, json: { data: { Page: { media: (b.variables.ids || []).map(show) } } } });
    return r.fallback();
  });
}
async function open(br, o) {
  const { ctx, p } = await F.open(br, { ...o, dpr: SHOTS ? 2 : 1, settings: { uiMode: 'dark', ...(o.settings ?? {}) } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: o.base });
  await catalogue(ctx); const sent = []; await anilist(ctx, sent); p.sent = sent;
  if (o.seed) await ctx.addInitScript((seed) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v); }, o.seed);
  return { ctx, p };
}
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('.lib-menu .dest-row')].map((b) => b.textContent.trim()));
async function menuOf(p, sel) { await p.click(sel, { button: 'right' }); await p.waitForSelector('.lib-menu'); await p.waitForFunction(() => !document.querySelector('.lib-menu-wait')); return rows(p); }
const pick = async (p, re) => { const i = (await rows(p)).findIndex((x) => re.test(x)); if (i < 0) throw new Error('no row ' + re); await p.click(`.lib-menu .dest-row >> nth=${i}`); await p.waitForTimeout(500); };
const store = (p, k) => p.evaluate((k) => { const key = Object.keys(localStorage).find((x) => x.endsWith(k)); return key ? JSON.parse(localStorage.getItem(key)) : null; }, k);
const settings = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings') || '{}'));
const away = (p) => p.mouse.move(5, 5);

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const AR = lang === 'ar';
    const L = AR ? { watch: /مشاهدة|شاهد/, status: /^الحالة/, wl: /إضافة إلى المكتبة/, wlOff: /إزالة من المكتبة/, all: /تحديد الكل/, un: /كغير مشاهَد/, auto: /تنزيل الحلقات الجديدة/, stop: /إيقاف التنزيل/, web: /المتصف/, share: /مشاركة كرابط/, stream: /نسخ رابط البث/, resume: /استئناف م١ ح٢|استئناف م1 ح2/, queue: /إضافة إلى قائمة الانتظار/, bg: /تعيين كخلفية/ }
      : { watch: /^Watch/, status: /^Status/, wl: /^Add to library/, wlOff: /^Remove from library/, all: /Mark all watched/, un: /Mark as unwatched/, auto: /Auto-download new episodes/, stop: /Stop auto-downloading/, web: /Open in the browser/, share: /Share as link/, stream: /Copy stream link/, resume: /Resume S1 E2/, queue: /Add to queue/, bg: /Set as background/ };
    // ================= the computer: the menu
    {
      const tag = `${lang} pc1258`;
      const seed = { 'kt.player.memory': JSON.stringify({ 'https://media.example/v/harbour-s1e2.mkv': { pos: 900, duration: 2400, at: NOW - 1000, imdbId: 'tt300001', season: 1, episode: 2, show: 'The Quiet Orbit', cover: 'https://img.example/bg/1.png' } }) };
      const { ctx, p } = await open(br, { pc: true, w: 1258, h: 860, lang, base, seed });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(600);
      const card = '.dc-k-land >> nth=0 >> .dc-land >> nth=0';
      const id = await p.getAttribute(card, 'data-key');
      let r = await menuOf(p, card);
      ok(`${tag}: a series card's menu: details, watch, library, add to collection, add to queue, mark all watched, auto-download, browser, share, set as background`, r.length === 10 && L.watch.test(r[1]) && L.wl.test(r[2]) && L.queue.test(r[4]) && L.all.test(r[5]) && L.auto.test(r[6]) && L.web.test(r[7]) && L.share.test(r[8]) && L.bg.test(r[9]), r);
      await shot(p, `menu-pc1258-${lang}`);
      await pick(p, L.wl);
      ok(`${tag}: «Add to library» puts it there`, ((await store(p, 'kt.tv.watchlist')) ?? []).some((x) => x.id === id));
      r = await menuOf(p, card); ok(`${tag}: then the row is «Remove from library»`, L.wlOff.test(r[2]), r);
      await pick(p, L.all);
      const seen = (await store(p, 'kt.tv.seen')) ?? {};
      ok(`${tag}: «Mark all watched»: the series and its three aired episodes (not the one to come)`, seen[id] && seen[`${id}:1:1`] && seen[`${id}:1:3`] && !seen[`${id}:1:4`], seen);
      await p.click('.undo-snack[data-mode=undo] .toast-act'); await p.waitForTimeout(300);
      ok(`${tag}: Undo takes the marks back`, !Object.keys((await store(p, 'kt.tv.seen')) ?? {}).some((k) => k.startsWith(id)));
      await menuOf(p, card); await pick(p, L.all);
      r = await menuOf(p, card); ok(`${tag}: a watched series offers «Mark as unwatched»`, r.some((x) => L.un.test(x)), r);
      await pick(p, L.un);
      ok(`${tag}: «Mark as unwatched» clears the series' marks`, !Object.keys((await store(p, 'kt.tv.seen')) ?? {}).some((k) => k.startsWith(id)));
      await menuOf(p, card); await pick(p, L.auto);
      const fol = ((await settings(p)).tvFollows ?? []).find((f) => f.id === id);
      ok(`${tag}: «Auto-download new episodes»: followed from the episode after the latest out`, fol && fol.enabled && fol.season === 1 && fol.episode === 4, fol);
      r = await menuOf(p, card); ok(`${tag}: then «Stop auto-downloading»`, r.some((x) => L.stop.test(x)), r);
      await pick(p, L.stop); ok(`${tag}: stopped`, !((await settings(p)).tvFollows ?? []).some((f) => f.id === id));
      await menuOf(p, card); await pick(p, L.share);
      const clip = await p.evaluate(() => navigator.clipboard.readText());
      ok(`${tag}: «Share as link» copies kurokawatools://title/series/<id>`, clip === `kurokawatools://title/series/${id}`, clip);
      // continue watching streamed from an address: «Copy stream link»
      await p.waitForSelector('.dc-cont'); r = await menuOf(p, '.dc-cont');
      ok(`${tag}: a streamed «continue watching» card offers «Copy stream link»`, r.some((x) => L.stream.test(x)), r);
      await pick(p, L.stream);
      ok(`${tag}: the stream's address copied`, (await p.evaluate(() => navigator.clipboard.readText())) === 'https://media.example/v/harbour-s1e2.mkv');
      // title links
      await p.goto(`${base}#/add?u=${encodeURIComponent('kurokawatools://title/series/tt300005')}`); await p.waitForFunction(() => location.hash.startsWith('#/tv/series/'), null, { timeout: 8000 }).catch(() => undefined);
      ok(`${tag}: a series link opens its page`, (await p.evaluate(() => location.hash)) === '#/tv/series/tt300005', await p.evaluate(() => location.hash));
      await p.goto(`${base}#/add?u=${encodeURIComponent('kurokawatools://title/anime/104')}`); await p.waitForFunction(() => location.hash.startsWith('#/anime/'), null, { timeout: 8000 }).catch(() => undefined);
      ok(`${tag}: an anime link opens its page`, (await p.evaluate(() => location.hash)) === '#/anime/104', await p.evaluate(() => location.hash));
      // (Read over the page that is open: another place first, so that what opens is seen.)
      await p.goto(`${base}#/downloads`); await p.waitForFunction(() => !document.querySelector('.anime-entry-view')); await p.evaluate(() => { window.__under = document.querySelector('#app > .view'); document.querySelectorAll('.toast').forEach((x) => x.remove()); });
      await p.goto(`${base}#/add?u=${encodeURIComponent('kurokawatools://title/anime/<script>')}`); await p.waitForTimeout(1200);
      const bad = await p.evaluate(() => ({ hash: location.hash, toast: !!document.querySelector('.toast'), same: !!window.__under && window.__under.isConnected, sheet: !!document.querySelector('.sheet') }));
      ok(`${tag}: a bad link is said so, nothing opened`, bad.hash === '#/downloads' && bad.toast && bad.same && !bad.sheet, bad);
      // anime: without an account, then with one
      await p.goto(`${base}#/anime?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(500);
      r = await menuOf(p, '.dc-k-land >> nth=0 >> .dc-land >> nth=0');
      ok(`${tag}: an anime without an account: the same rows as a series, and its status`, r.length === 11 && L.watch.test(r[1]) && L.wl.test(r[2]) && L.status.test(r[3]) && L.queue.test(r[5]) && L.auto.test(r[7]) && L.web.test(r[8]) && L.share.test(r[9]) && L.bg.test(r[10]), r);
      await p.keyboard.press('Escape');
      await p.evaluate(() => { localStorage.setItem('kt.anilist.token', 'x'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 1, name: 'me', scoreFormat: 'POINT_10' })); });
      await p.reload(); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(500);
      r = await menuOf(p, '.dc-k-land >> nth=0 >> .dc-land >> nth=0');
      ok(`${tag}: with an account: the same`, L.wl.test(r[2]) && L.status.test(r[3]) && r.length === 11, r);
      if (AR) await shot(p, `menu-anime-pc1258-${lang}`);
      await pick(p, L.wl); await p.waitForTimeout(900);
      ok(`${tag}: «Add to library» sends PLANNING to AniList`, p.sent.some((v) => v.status === 'PLANNING'), p.sent);
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
    // ================= the computer: the hover preview
    {
      const tag = `${lang} pc1258 hover`;
      const seed = { 'kt.player.memory': JSON.stringify({ 'online:tt300002:1:2': { pos: 1200, duration: 3000, at: NOW - 1000, imdbId: 'tt300002', season: 1, episode: 2, show: 'Northbound Lanterns' } }) };
      const { ctx, p } = await open(br, { pc: true, w: 1258, h: 860, lang, base, seed });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(800);
      const row = '.dc-k-land >> nth=0';
      // (The panel closes on any scroll, as Harbor's: the row is brought into view first and both cards are in it.)
      await p.locator(`${row} >> .dc-land >> nth=0`).scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
      await p.hover(`${row} >> .dc-land >> nth=1`); await p.waitForTimeout(200);
      ok(`${tag}: not before the dwell`, await p.evaluate(() => !document.querySelector('.hp-panel')));
      await p.waitForSelector('.hp-panel', { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(400);
      const pan = await p.evaluate(() => { const x = document.querySelector('.hp-panel'); return x ? { title: x.querySelector('.hp-title')?.textContent, syn: x.querySelector('.hp-synopsis')?.textContent ?? '', facts: x.querySelector('.hp-facts')?.textContent ?? '', go: x.querySelector('.hp-go')?.textContent, bar: !!x.querySelector('.hp-bar'), r: x.getBoundingClientRect().toJSON() } : null; });
      ok(`${tag}: after the dwell a panel: the title, the facts, the synopsis`, pan && pan.title && pan.syn.length > 40 && pan.facts.length > 3, pan);
      ok(`${tag}: kept inside the window`, pan && pan.r.left >= 20 && pan.r.right <= 1258 - 20 && pan.r.top >= 20 && pan.r.bottom <= 860, pan?.r);
      await shot(p, `hover-pc1258-${lang}`);
      // the part watched: «Resume S1 E2» and its bar (the card of tt300002)
      const resumeCard = `${row} >> .dc-land[data-key="tt300002"]`;
      await p.hover(resumeCard); await p.waitForFunction(() => /Northbound/.test(document.querySelector('.hp-title')?.textContent ?? ''), null, { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(400);
      const res = await p.evaluate(() => ({ title: document.querySelector('.hp-title')?.textContent, go: document.querySelector('.hp-go')?.textContent, bar: !!document.querySelector('.hp-bar'), n: document.querySelectorAll('.hp-panel').length }));
      ok(`${tag}: moving to another card moves the panel (one panel)`, /Northbound/.test(res.title ?? '') && res.n === 1, res);
      ok(`${tag}: the part watched: «Resume S1 E2» and its bar`, L.resume.test(res.go ?? '') && res.bar, res);
      await shot(p, `hover-resume-pc1258-${lang}`);
      await away(p); await p.waitForTimeout(500);
      ok(`${tag}: leaving card and panel closes it`, await p.evaluate(() => !document.querySelector('.hp-panel')));
      // «List»: the watchlist
      await p.hover(`${row} >> .dc-land >> nth=0`); await p.waitForSelector('.hp-panel .hp-list', { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(300);
      const hid = await p.getAttribute(`${row} >> .dc-land >> nth=0`, 'data-key');
      if (await p.$('.hp-panel .hp-list')) { await p.hover('.hp-panel'); await p.click('.hp-panel .hp-list'); await p.waitForTimeout(400); }
      ok(`${tag}: its «List» puts the title on the watchlist`, ((await store(p, 'kt.tv.watchlist')) ?? []).some((x) => x.id === hid));
      ok(`${tag}: then «List» shows it is on the list`, await p.evaluate(() => document.querySelector('.hp-panel .hp-list')?.getAttribute('aria-pressed') === 'true'));
      await away(p); await p.waitForTimeout(400);
      await p.hover(`${row} >> .dc-land >> nth=0`); await p.waitForSelector('.hp-panel .hp-list', { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(300);
      ok(`${tag}: a title already on the watchlist opens with «List» on (a click would take it off)`, await p.evaluate(() => document.querySelector('.hp-panel .hp-list.on')?.getAttribute('aria-pressed') === 'true'));
      await p.keyboard.press('Escape'); await p.waitForTimeout(250);
      ok(`${tag}: Escape closes it, the page stays`, await p.evaluate(() => !document.querySelector('.hp-panel') && location.hash.startsWith('#/tv')));
      await away(p); await p.hover(`${row} >> .dc-land >> nth=1`); await p.waitForSelector('.hp-panel', { timeout: 4000 }).catch(() => undefined);
      await p.evaluate(() => { const r = document.querySelector('.dc-k-land .dc-row, .dc-k-land .rail, .dc-k-land [class*=scroll]') || document.scrollingElement; r.dispatchEvent(new Event('scroll')); });
      await p.waitForTimeout(250);
      ok(`${tag}: a scroll closes it`, await p.evaluate(() => !document.querySelector('.hp-panel')));
      await away(p); await p.waitForTimeout(400);
      // the setting
      await p.goto(`${base}#/settings`); await p.waitForTimeout(800);
      const sw = await p.evaluate(() => { const l = [...document.querySelectorAll('label.switch-row')].find((x) => /Card previews|معاينة البطاقات/.test(x.textContent)); return l ? l.querySelector('input').checked : null; });
      ok(`${tag}: Settings › Appearance has «Card previews» (on)`, sw === true, sw);
      await p.evaluate(() => { const l = [...document.querySelectorAll('label.switch-row')].find((x) => /Card previews|معاينة البطاقات/.test(x.textContent)); l.querySelector('input').click(); });
      await p.waitForTimeout(300); if (SHOTS && !AR) await p.evaluate(() => [...document.querySelectorAll('label.switch-row')].find((x) => /Card previews/.test(x.textContent))?.scrollIntoView({ block: 'center' }));
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(600);
      await p.hover(`${row} >> .dc-land >> nth=1`); await p.waitForTimeout(1200);
      ok(`${tag}: off in Settings: no panel`, await p.evaluate(() => !document.querySelector('.hp-panel')));
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
    // ================= the phone: no preview; the menu as a sheet
    {
      const tag = `${lang} phone390`;
      const { ctx, p } = await open(br, { pc: false, w: 390, h: 844, lang, base });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-poster'); await p.waitForTimeout(600);
      const sel = '.dc-rail:not([hidden]) .dc-poster[aria-haspopup] >> nth=0';
      await p.hover(sel).catch(() => undefined); await p.waitForTimeout(1000);
      ok(`${tag}: never a hover preview on a phone`, await p.evaluate(() => !document.querySelector('.hp-panel')));
      const box = await p.locator(sel).boundingBox();
      await p.dispatchEvent(sel, 'pointerdown', { button: 0, clientX: box.x + 20, clientY: box.y + 20, pointerType: 'touch' }); await p.waitForTimeout(650);
      await p.dispatchEvent(sel, 'pointerup', { button: 0, pointerType: 'touch' });
      await p.waitForSelector('.lib-menu .dest-row'); await p.waitForFunction(() => !document.querySelector('.lib-menu-wait'));
      const r = await rows(p);
      ok(`${tag}: a long press: the menu as a sheet, with the title's rows`, r.length >= 6 && r.some((x) => L.share.test(x)), r);
      const small = await p.evaluate(() => [...document.querySelectorAll('.lib-menu .dest-row')].map((b) => Math.round(b.getBoundingClientRect().height)).filter((x) => x < 48));
      ok(`${tag}: rows at least 48 px tall`, !small.length, small);
      await shot(p, `menu-phone390-${lang}`);
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
