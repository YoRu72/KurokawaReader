// node tests/cwnew.cjs [en|ar] [--shots <dir>] : «New episodes» and what «Continue watching» adds (library/cwMore.ts,
// library/cwFrames.ts, views/newEpisodes.ts), in the app (dist/) with made-up series only (tests/homefix.cjs):
//   TV — the episodes out since a series was last watched (the last 45 days, not seen) as a row with its count;
//   «Dismiss» one (Undo), «Dismiss all», still dismissed after a reload; the next-up card's «+2»; a caught-up series
//   whose next episode has a day shows «Airs in»; a card taken off comes back once its next episode came out after
//   that (and not before); a part-watched card shows the frame saved where it stopped, the cover again with the frames
//   «Off» (Settings → Profiles and library); Anime — the list's aired episodes past its progress as the row, «+2»,
//   a show taken off back once an episode aired since. Phone 390 and computer 1258; targets 48 px on the phone;
//   right-to-left in Arabic. Shots only with --shots.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const NOW = Date.now(); const D = 864e5; const iso = (ms) => new Date(ms).toISOString();
// (Made-up series: each its episodes and their days.)
const ep = (id, s, e, at, name) => ({ id: `${id}:${s}:${e}`, season: s, episode: e, name: name ?? `Chapter ${e}`, released: iso(at), thumbnail: `https://img.example/bg/${e + 2}.png` });
const SERIES = {
  // seen E1, E2 ten days ago; E3, E4 out since (the row: 2); E5 in three days
  tt300001: [ep('tt300001', 1, 1, NOW - 60 * D), ep('tt300001', 1, 2, NOW - 50 * D), ep('tt300001', 1, 3, NOW - 5 * D, 'The Salt Map'), ep('tt300001', 1, 4, NOW - 2 * D, 'Paper Boats'), ep('tt300001', 1, 5, NOW + 3 * D)],
  // caught up: E2 in two days
  tt300003: [ep('tt300003', 1, 1, NOW - 30 * D), ep('tt300003', 1, 2, NOW + 2 * D + 5 * 3600e3)],
  // taken off twenty days ago; E2 out three days ago → back
  tt300005: [ep('tt300005', 1, 1, NOW - 40 * D), ep('tt300005', 1, 2, NOW - 3 * D)],
  // taken off an hour ago; E2 out three days ago → stays off
  tt300007: [ep('tt300007', 1, 1, NOW - 40 * D), ep('tt300007', 1, 2, NOW - 3 * D)],
};
const seed = {
  'kt.tv.seen': JSON.stringify({ 'tt300001:1:1': NOW - 10 * D, 'tt300001:1:2': NOW - 10 * D, 'tt300003:1:1': NOW - 8 * D, 'tt300005:1:1': NOW - 25 * D, 'tt300007:1:1': NOW - 25 * D }),
  'kt.cw': JSON.stringify({ on: true, minPct: 2, nextUp: true, removed: { 'tv:tt300005': NOW - 20 * D, 'tv:tt300007': NOW - 3600e3, 'anime:502': NOW - 20 * D, 'anime:503': NOW - 3600e3 } }),
  'kt.player.memory': JSON.stringify({ '/v/velvet-02.mkv': { pos: 600, duration: 1500, at: NOW - 1000, imdbId: 'tt300009', season: 2, episode: 2, show: 'Velvet Static', cover: 'https://img.example/bg/1.png' } }),
  'kt.anilist.token': 'MADE-UP-TOKEN', 'kt.anilist.user': JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' }),
};
// (A small JPEG-like frame: a solid violet PNG as a data URL, put in the frames' store as the player would.)
const FRAME = `data:image/png;base64,${F.solid([120, 70, 200]).toString('base64')}`;
const now = Math.floor(NOW / 1000);
const media = (id, name, progress, next, extra = {}) => ({ id, idMal: null, title: { romaji: name, english: name, native: null, userPreferred: name }, synonyms: [], coverImage: { large: `https://img.example/poster/${id % 9}.png`, extraLarge: `https://img.example/poster/${id % 9}.png`, color: '#446688' }, bannerImage: `https://img.example/bg/${id % 7}.png`, format: 'TV', status: 'RELEASING', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026 }, genres: ['Drama'], averageScore: 75, popularity: 1000, isAdult: false, siteUrl: '', nextAiringEpisode: next, mediaListEntry: { id: id + 1000, status: 'CURRENT', progress, score: 0 }, description: 'A made-up show.', duration: 24, studios: { nodes: [] }, prequels: { edges: [] }, ...extra });
const LIST = [media(501, 'Cinder Atlas', 3, { airingAt: now + 2 * 86400, episode: 6 }), media(502, 'Iron Orchard', 1, { airingAt: now + 3 * 86400, episode: 3 }), media(503, 'Blue Hour Club', 1, { airingAt: now + 3 * 86400, episode: 3 })];

async function open(br, o) {
  const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark' } });
  await ctx.route('https://v3-cinemeta.strem.io/**', (r) => { const id = (/\/meta\/series\/(tt\d+)\.json/.exec(r.request().url()) ?? [])[1]; const i = Number(String(id).slice(-1)) || 1; r.fulfill({ headers: F.cors, json: { meta: F.TV(i, 'series', { id, imdb_id: id, videos: SERIES[id] ?? [] }) } }); });
  await F.anilist(ctx);
  await ctx.route('https://graphql.anilist.co/**', (r) => { const q = JSON.parse(r.request().postData() || '{}').query || ''; if (r.request().method() === 'POST' && /MediaListCollection/.test(q)) return r.fulfill({ headers: F.cors, json: { data: { MediaListCollection: { lists: [{ entries: LIST.map((m) => ({ id: m.id + 1000, status: 'CURRENT', progress: m.mediaListEntry.progress, score: 0, startedAt: null, completedAt: null, media: m })) }] } } } }); if (r.request().method() === 'POST' && /Viewer/.test(q)) return r.fulfill({ headers: F.cors, json: { data: { Viewer: { id: 9001, name: 'Test Viewer', avatar: null, mediaListOptions: { scoreFormat: 'POINT_10' } } } } }); return r.fallback(); });
  await ctx.addInitScript(({ seed, frame }) => {
    if (localStorage.getItem('kt.test.seeded')) return; localStorage.setItem('kt.test.seeded', '1'); for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    const r = indexedDB.open('kt-cw-frames', 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { keyPath: 'id' }); r.onsuccess = () => { const tx = r.result.transaction('f', 'readwrite'); tx.objectStore('f').put({ id: 'kt.f./v/velvet-02.mkv', at: Date.now() - 1000, url: frame }); tx.oncomplete = () => r.result.close(); };
  }, { seed, frame: FRAME });
  p.on('dialog', (d) => void d.dismiss());
  return { ctx, p };
}
const neState = (p) => p.evaluate(() => { const r = document.querySelector('.ne-rail'); return { shown: !!r && !r.hidden && r.offsetParent !== null, count: r?.querySelector('.ne-count')?.textContent ?? '', cards: [...(r?.querySelectorAll('.ne-card') ?? [])].map((c) => c.dataset.key) }; });
const contCards = (p) => p.evaluate(() => [...document.querySelectorAll('.dc-rail:not(.ne-rail) .dc-cont')].filter((c) => c.offsetParent !== null).map((c) => ({ title: c.querySelector('.dc-cont-text b')?.textContent, line: c.querySelector('.dc-cont-text small')?.textContent ?? '', chip: c.querySelector('.dc-cont-chip')?.textContent ?? '', count: c.querySelector('.dc-cont-new')?.textContent ?? '', countLabel: c.querySelector('.dc-cont-new')?.getAttribute('aria-label') ?? '', img: c.querySelector('img')?.getAttribute('src') ?? '' })));
const small = (sel, min) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.w < ${min} - 0.5 || x.h < ${min} - 0.5)`;

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    for (const dev of [{ tag: 'pc1258', pc: true, w: 1258, h: 860 }, { tag: 'phone390', pc: false, w: 390, h: 844 }]) {
      const tag = `${lang} ${dev.tag}`; const { ctx, p } = await open(br, { ...dev, lang, dpr: SHOTS ? 2 : 1 });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.ne-rail .ne-card', { timeout: 20000 }); await p.waitForTimeout(1200);
      const ne = await neState(p);
      ok(`${tag}: «New episodes»: the episodes out since last watched (not the seen, not the coming), its count`, ne.shown && ['tt300001:1:3', 'tt300001:1:4', 'tt300005:1:2', 'tt300007:1:2'].every((k) => ne.cards.includes(k)) && ne.cards.length === 4 && /^[4٤]$/.test(ne.count), ne);
      ok(`${tag}: no page errors`, p.errs.length === 0, p.errs);
      const cw = await contCards(p);
      const a = cw.find((c) => c.title === F.NAMES[1]) ?? {}; // tt300001 → TV(1)
      ok(`${tag}: next-up card: «Next up» S1 E3 with «+2» and its words`, /E\s?[3٣]/.test(a.line) && /^\+[2٢]$/.test(a.count) && /[2٢]/.test(a.countLabel), a);
      ok(`${tag}: «+2» and the chip at opposite corners (no overlap)`, await p.evaluate(() => [...document.querySelectorAll('.dc-cont')].filter((c) => c.querySelector('.dc-cont-new') && c.querySelector('.dc-cont-chip')).every((c) => { const a = c.querySelector('.dc-cont-new').getBoundingClientRect(), b = c.querySelector('.dc-cont-chip').getBoundingClientRect(); return a.right <= b.left || b.right <= a.left; })));
      const b = cw.find((c) => c.title === F.NAMES[3]) ?? {};
      ok(`${tag}: a caught-up series: «Airs in» its next episode's time`, b.chip && b.chip.includes(lang === 'ar' ? 'تُعرض بعد' : 'Airs in') && (lang === 'ar' || /2/.test(b.chip)) && !b.count, b);
      const back = cw.some((c) => c.title === F.NAMES[5]); const still = cw.some((c) => c.title === F.NAMES[7]);
      ok(`${tag}: taken off, then a new episode came out: back (and the taking off let go)`, back && !(await p.evaluate(() => 'tv:tt300005' in JSON.parse(localStorage.getItem('kt.cw')).removed)), cw.map((c) => c.title));
      ok(`${tag}: taken off after the episode came out: stays off`, !still);
      const v = cw.find((c) => c.title === 'Velvet Static') ?? {};
      ok(`${tag}: the part-watched card shows the frame where it stopped`, v.img && v.img.startsWith('data:image/'), v.img?.slice(0, 40));
      if (!dev.pc) { const s = await p.evaluate(new Function(`return ${small('.ne-x, .ne-all', 48)}`)); ok(`${tag}: «Dismiss» and «Dismiss all» 48 px to touch`, s.length === 0, s); }
      if (lang === 'ar') ok(`${tag}: right-to-left: the dismiss button at the card's left`, await p.evaluate(() => { const c = document.querySelector('.ne-card'); const x = c.querySelector('.ne-x'); return x.getBoundingClientRect().left - c.getBoundingClientRect().left < 4; }));
      // (Two pictures: «Continue watching» with its «+2», «Airs in» and the saved frame; then «New episodes».)
      await p.evaluate(() => [...document.querySelectorAll('.dc-rail')].find((r) => r.querySelector('.dc-cont') && !r.classList.contains('ne-rail')).scrollIntoView({ block: 'center' }));
      await shot(p, `tv-continue-${dev.tag}-${lang}`);
      await p.evaluate(() => document.querySelector('.ne-rail').scrollIntoView({ block: 'center' }));
      await shot(p, `tv-newEps-${dev.tag}-${lang}`);
      // dismiss one, Undo, dismiss all, kept after a reload
      await p.click('.ne-rail .ne-card[data-key="tt300001:1:3"] .ne-x'); await p.waitForTimeout(200);
      let n2 = await neState(p); ok(`${tag}: «Dismiss»: that episode goes, the count follows`, !n2.cards.includes('tt300001:1:3') && n2.cards.length === 3, n2);
      await p.click('.undo-snack[data-mode=undo] .toast-act'); await p.waitForTimeout(300);
      n2 = await neState(p); ok(`${tag}: Undo puts it back`, n2.cards.includes('tt300001:1:3') && n2.cards.length === 4, n2);
      await p.click('.ne-rail .ne-all'); await p.waitForTimeout(300);
      n2 = await neState(p); ok(`${tag}: «Dismiss all»: the row goes`, !n2.shown, n2);
      await p.reload(); await p.waitForSelector('.dc-cont', { timeout: 20000 }); await p.waitForTimeout(1500);
      n2 = await neState(p); ok(`${tag}: dismissed episodes stay dismissed after a reload`, !n2.shown, n2);
      // frames «Off» in Settings → the cover again
      if (dev.pc) {
        await p.goto(`${base}#/settings/library`); await p.waitForSelector('.cw-frames .pick-btn'); await p.waitForTimeout(300);
        await p.evaluate(() => document.querySelector('.cw-frames').scrollIntoView({ block: 'center' })); await shot(p, `settings-frames-${dev.tag}-${lang}`);
        await p.click('.cw-frames .pick-btn'); await p.waitForSelector('.dest-list label.dest-row'); await p.click('.dest-list label.dest-row >> nth=0'); await p.waitForTimeout(400);
        ok(`${tag}: frames «Off»: kept as 0 days, the clear button gone`, await p.evaluate(() => localStorage.getItem('kt.cw.frameDays') === '0' && !document.querySelector('.cw-frames-clear')));
        await p.goto(`${base}#/tv?tab=discover`); await p.reload(); await p.waitForSelector('.dc-cont', { timeout: 20000 }); await p.waitForTimeout(1200);
        const v2 = (await contCards(p)).find((c) => c.title === 'Velvet Static') ?? {};
        ok(`${tag}: with the frames off the card shows the cover`, v2.img === 'https://img.example/bg/1.png', v2.img?.slice(0, 40));
      }
      // ---- anime
      await p.goto(`${base}#/anime?tab=discover`); await p.waitForSelector('.ne-rail .ne-card', { timeout: 20000 }); await p.waitForTimeout(1200);
      const an = await neState(p);
      ok(`${tag}: anime «New episodes»: the list's aired episodes past progress (4, 5 of one; 2 of two others)`, ['anime:501:4', 'anime:501:5', 'anime:502:2', 'anime:503:2'].every((k) => an.cards.includes(k)) && an.cards.length === 4, an);
      const acw = await contCards(p);
      const x = acw.find((c) => c.title === 'Cinder Atlas') ?? {};
      ok(`${tag}: anime next-up card: «+2»`, /^\+[2٢]$/.test(x.count), x);
      ok(`${tag}: anime «+2» and the chip at opposite corners`, await p.evaluate(() => [...document.querySelectorAll('.dc-cont')].filter((c) => c.querySelector('.dc-cont-new') && c.querySelector('.dc-cont-chip')).every((c) => { const a = c.querySelector('.dc-cont-new').getBoundingClientRect(), b = c.querySelector('.dc-cont-chip').getBoundingClientRect(); return a.right <= b.left || b.right <= a.left; })));
      ok(`${tag}: anime taken off, an episode aired since: back; taken off after: stays off`, acw.some((c) => c.title === 'Iron Orchard') && !acw.some((c) => c.title === 'Blue Hour Club'), acw.map((c) => c.title));
      await p.evaluate(() => document.querySelector('.ne-rail').scrollIntoView({ block: 'center' }));
      await shot(p, `anime-newEps-${dev.tag}-${lang}`);
      ok(`${tag}: no page errors (anime)`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
