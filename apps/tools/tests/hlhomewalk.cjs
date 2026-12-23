// node tests/hlhomewalk.cjs [en|ar] : the home rows' extras in the browser, every request answered here with made-up
// titles and generated pictures (nothing real is reached):
//   · TV & Movies home (a computer): no title in two rows of the page (a ranked row keeps its list), the hero's titles
//     not repeated below it; «Surprise me» over a strip of covers opens a title the profile has not got;
//   · the layout editor: a row renamed in place (the page follows), «Renamed» puts its name back; the Top-10 numerals
//     turned on for a row and the hero fed from a chosen row (after the page is drawn again); «Keep anime out» takes
//     the anime-looking titles out of the rows;
//   · a card's menu «Set as background» copies the title's wide picture into the background library and chooses it;
//   · the phone's TV search: empty, «Try a genre» (48 px chips; one opens Browse on it) and «Surprise me»; with words,
//     the first result is the «Top match» (its picture, «Open», the watchlist) and the grid holds the rest;
//   · Anime: one show a franchise in the rows; the search's top match with its sequels and prequels.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
const cors = F.cors;

// (Catalogues that overlap: popular 0–29, new 20–59, best rated 40–79 — so the rows have titles in common to leave out.)
const WINDOWS = { top: [0, 30], year: [20, 60], imdbRating: [40, 80] };
async function catalogues(ctx, o = {}) {
  await ctx.route('https://cinemeta-catalogs.strem.io/**', (r) => {
    const u = r.request().url(); const type = u.includes('/movie/') ? 'movie' : 'series'; const cat = /\/(top|year|imdbRating)\/catalog\//.exec(u)?.[1] ?? 'top';
    const [a, b] = /genre=Animation/.test(u) ? [100, 120] : WINDOWS[cat];
    const metas = Array.from({ length: b - a }, (_, k) => { const i = a + k; return F.TV(i, type, { id: `tt${type === 'movie' ? 2 : 1}${String(i).padStart(6, '0')}`, imdb_id: `tt${type === 'movie' ? 2 : 1}${String(i).padStart(6, '0')}`, name: `${F.NAMES[i % F.NAMES.length]} ${i}`, poster: `https://img.example/poster/${i}.png`, background: `https://img.example/bg/${i}.png`, ...(o.anime && i % 5 === 1 ? { genres: ['Animation', 'Action'], country: 'Japan' } : {}) }); });
    r.fulfill({ headers: cors, json: { metas } });
  });
  // (The search: two series and a film for any words.)
  await ctx.route('https://v3-cinemeta.strem.io/**', (r) => {
    const u = r.request().url();
    if (u.includes('/catalog/')) { const type = u.includes('/movie/') ? 'movie' : 'series'; const metas = type === 'series' ? [F.TV(3, 'series', { name: 'Glass Harbour Chronicle', description: 'A harbour town and its paper boats.' }), F.TV(5, 'series', { name: 'Echo Valley Lights' })] : [F.TV(9, 'movie', { name: 'Paper Comets Film' })]; return r.fulfill({ headers: cors, json: { metas } }); }
    r.fulfill({ headers: cors, json: { meta: F.TV(1, 'series') } });
  });
}
// (AniList: the home's rows — a franchise's seasons side by side in «Best rated» — and the search with a franchise.)
const now = Math.floor(Date.now() / 1000);
const M = (id, romaji, extra = {}) => ({ id, idMal: null, title: { romaji, english: romaji, native: null, userPreferred: romaji }, synonyms: [], coverImage: { large: `https://img.example/poster/${id % 40}.png`, extraLarge: `https://img.example/poster/${id % 40}.png`, color: '#446688' }, bannerImage: `https://img.example/bg/${id % 40}.png`, format: 'TV', status: 'FINISHED', episodes: 12, season: 'FALL', seasonYear: 2020, startDate: { year: 2020 }, genres: ['Drama'], averageScore: 80, popularity: 1000, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, nextAiringEpisode: null, mediaListEntry: null, description: 'A made-up show.', duration: 24, studios: { nodes: [] }, prequels: { edges: [] }, ...extra });
const REL = { 501: [[502, 'SEQUEL', 'Northbound Lanterns Season 2', 2021], [499, 'PREQUEL', 'Northbound Lanterns Origins', 2018], [590, 'SEQUEL', 'Northbound Lanterns the Movie', 2022, 'MOVIE']], 502: [[503, 'SEQUEL', 'Northbound Lanterns Final Season', 2027, 'TV', 'NOT_YET_RELEASED']], 499: [], 503: [] };
async function anilist(ctx) {
  await ctx.route('https://graphql.anilist.co/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: cors, body: '' });
    const body = JSON.parse(r.request().postData() || '{}'); const q = body.query || ''; let data;
    if (q.includes('trending:')) data = { trending: { media: Array.from({ length: 12 }, (_, i) => M(100 + i, `Trend Show ${i}`)) }, airing: { media: Array.from({ length: 6 }, (_, i) => M(200 + i, `Airing Show ${i}`, { status: 'RELEASING' })) }, season: { media: Array.from({ length: 6 }, (_, i) => M(300 + i, `Season Show ${i}`)) },
      top: { media: [M(401, 'Cinder Atlas Season 2', { seasonYear: 2022 }), M(402, 'Cinder Atlas', { seasonYear: 2019 }), M(403, 'Velvet Static'), M(404, 'Cinder Atlas: Ember Arc', { format: 'MOVIE', seasonYear: 2023 }), M(405, 'Hollow Meridian'), M(406, 'Iron Orchard')] }, movies: { media: [M(601, 'Blue Hour Club Movie', { format: 'MOVIE' })] } };
    else if (/media\(id_in: \$ids, type: ANIME\) \{ id relations/.test(q)) {
      // (Each show asked for, its relations and theirs: two steps a request.)
      const edges = (id, deep) => ({ edges: (REL[id] ?? []).map(([nid, rt, name, year, format = 'TV', status = 'FINISHED']) => ({ relationType: rt, node: { id: nid, type: 'ANIME', format, status, seasonYear: year, startDate: { year }, title: { english: name, romaji: name, userPreferred: name, native: null }, coverImage: { large: `https://img.example/poster/${nid % 40}.png` }, ...(deep ? { relations: edges(nid, false) } : {}) } })) });
      data = { Page: { media: body.variables.ids.map((id) => ({ id, relations: edges(id, true) })) } };
    }
    else if (q.includes('Page(')) data = { Page: { pageInfo: { hasNextPage: false }, media: [M(501, 'Northbound Lanterns', { bannerImage: 'https://img.example/bg/7.png' }), M(510, 'Glass Harbour'), M(511, 'Saltwater Kings')] } };
    else data = {};
    r.fulfill({ headers: cors, json: { data } });
  });
}

module.exports = { catalogues, anilist };
if (require.main === module) (async () => {
  setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    // ---------- a computer: the TV & Movies home
    {
      const tag = `${lang} pc`; const { ctx, p } = await F.open(br, { pc: true, w: 1258, h: 900, lang }); await catalogues(ctx); await anilist(ctx);
      await ctx.addInitScript(() => { if (!localStorage.getItem('kt.tv.watchlist')) localStorage.setItem('kt.tv.watchlist', JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ id: `tt1${String(i).padStart(6, '0')}`, type: 'series', name: 'x', added: 1 })).filter((_, i) => i !== 7))); });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-rail[data-row="movie:rated"] .dc-land'); await p.waitForTimeout(800);
      const rows = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.dc-rail[data-row]')].filter((x) => !x.hidden && x.querySelector('.kc[data-key]')).map((x) => [x.dataset.row, [...x.querySelectorAll('.kc[data-key]')].map((c) => c.dataset.key)])));
      const r = await rows(); const heroKeys = await p.evaluate(() => [...document.querySelectorAll('.dc-hero [data-key], .dc-hero-dots [data-key]')].map((x) => x.dataset.key));
      const plain = ['series:year', 'movie:year', 'series:rated', 'movie:rated']; const dup = [];
      for (let i = 0; i < plain.length; i++) for (let j = i + 1; j < plain.length; j++) for (const k of r[plain[i]] ?? []) if ((r[plain[j]] ?? []).includes(k)) dup.push(k);
      for (const k of r['series:top']) if ((r['series:year'] ?? []).includes(k)) dup.push(`top/new ${k}`);
      ok(`${tag}: no title twice down the page (new series start after the popular ones: ${r['series:year']?.[0]})`, !dup.length && r['series:year'][0] === 'tt1000030' && r['series:rated'][0] === 'tt1000060', dup.slice(0, 6));
      ok(`${tag}: the ranked rows keep their whole list (#1 first)`, r['series:top'][0] === 'tt1000000' && r['series:top'].length === 24);
      // surprise
      const sp = await p.evaluate(() => { const b = document.querySelector('.dc-surprise'); const sec = b?.closest('[data-row]'); return b ? { imgs: b.querySelectorAll('.dc-surprise-strip img').length, h: b.getBoundingClientRect().height, row: sec?.dataset.row, words: b.textContent } : null; });
      ok(`${tag}: «Surprise me» on the home, over a strip of covers (${sp?.imgs})`, sp && sp.imgs >= 10 && sp.h >= 56 && sp.row === 'surprise', sp);
      await p.click('.dc-surprise'); await p.waitForFunction(() => /#\/tv\/(series|movie)\//.test(location.hash));
      const went = await p.evaluate(() => decodeURIComponent(location.hash));
      ok(`${tag}: it opens a title the profile has not got (the only series not in the watchlist, or a film)`, /tt1000007|tt2\d{6}/.test(went), went);
      await p.goBack(); await p.waitForSelector('.dc-customize');
      // the layout editor: rename, numerals, hero
      await p.click('.dc-customize'); await p.waitForSelector('.hl-row[data-k="series:year"] .hl-rename');
      await p.click('.hl-row[data-k="series:year"] .hl-rename'); await p.waitForSelector('.hl-name-input');
      await p.fill('.hl-name-input', 'Fresh harbour picks'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
      const rn = await p.evaluate(() => ({ title: document.querySelector('.dc-rail[data-row="series:year"] .dc-title').textContent, aria: document.querySelector('.dc-rail[data-row="series:year"]').getAttribute('aria-label'), chip: !!document.querySelector('.hl-row[data-k="series:year"] .hl-renamed'), list: document.querySelector('.hl-row[data-k="series:year"] .grow').textContent }));
      ok(`${tag}: a row renamed in place: the page's title and spoken name follow, «Renamed» beside it`, rn.title === 'Fresh harbour picks' && rn.aria === rn.title && rn.chip && rn.list === rn.title, rn);
      await p.click('.hl-row[data-k="series:year"] .hl-renamed'); await p.waitForTimeout(150);
      ok(`${tag}: «Renamed» puts the row's own name back`, await p.evaluate(() => !document.querySelector('.hl-row[data-k="series:year"] .hl-renamed') && !/Fresh/.test(document.querySelector('.dc-rail[data-row="series:year"] .dc-title').textContent)));
      await p.click('.hl-row[data-k="series:year"] .hl-rename'); await p.fill('.hl-name-input', 'Kept name'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
      await p.click('.hl-row[data-k="movie:rated"] .hl-num'); await p.click('.hl-row[data-k="series:rated"] .hl-feed'); await p.waitForTimeout(100);
      const pressed = await p.evaluate(() => [document.querySelector('.hl-row[data-k="movie:rated"] .hl-num').getAttribute('aria-pressed'), document.querySelector('.hl-row[data-k="series:rated"] .hl-feed').getAttribute('aria-pressed'), document.querySelector('.hl-row[data-k="series:top"] .hl-num').getAttribute('aria-pressed')]);
      ok(`${tag}: the numerals and the hero's rows are toggles (pressed shown)`, pressed.join() === 'true,true,true', pressed);
      await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.waitForSelector('.dc-rail[data-row="movie:rated"] .dc-land');  await p.waitForTimeout(600);
      const after = await p.evaluate(() => ({ ranked: document.querySelector('.dc-rail[data-row="movie:rated"]').classList.contains('dc-ranked'), badge: document.querySelector('.dc-rail[data-row="movie:rated"] .dc-land')?.textContent ?? '', hero: [...document.querySelectorAll('.dc-hero [data-key]')].map((x) => x.dataset.key).slice(0, 3), name: document.querySelector('.dc-rail[data-row="series:year"] .dc-title').textContent }));
      ok(`${tag}: after the editor closes: the best-rated films ranked, the hero fed from the best-rated series, the name kept`, after.ranked && /#/.test(after.badge) && after.hero.length && after.hero.every((k) => /^tt10000[4-7]\d$/.test(k)) && after.name === 'Kept name', after);
      ok(`${tag}: the «Catalogues» tile of the renamed row follows its name`, await p.evaluate(() => document.querySelector('.dc-cat[data-for="series:year"] .dc-cat-text b')?.textContent === 'Kept name'));
      // (A hidden row claims no titles: hiding the popular series gives the new series their list back from the start.)
      await p.click('.dc-customize'); await p.waitForSelector('.hl-row[data-k="series:top"] input[role="switch"]'); await p.click('.hl-row[data-k="series:top"] input[role="switch"]'); await p.waitForTimeout(300);
      const hid = await p.evaluate(() => [...document.querySelectorAll('.dc-rail[data-row="series:year"] .kc[data-key]')].map((c) => c.dataset.key)[0]);
      await p.click('.hl-row[data-k="series:top"] input[role="switch"]'); await p.waitForTimeout(300);
      const back = await p.evaluate(() => [...document.querySelectorAll('.dc-rail[data-row="series:year"] .kc[data-key]')].map((c) => c.dataset.key)[0]);
      ok(`${tag}: a hidden row claims none of the titles below it; shown again, it does (${hid} / ${back})`, hid === 'tt1000020' && back === 'tt1000030', { hid, back });
      await p.keyboard.press('Escape'); await p.waitForTimeout(800); await p.waitForSelector('.dc-rail[data-row="series:top"] .dc-land');
      // card menu: set as background
      await p.click('.dc-rail[data-row="series:top"] .dc-land >> nth=0', { button: 'right' }); await p.waitForSelector('.lib-menu');
      // (The menu's rows come in two steps — the title's own, the watchlist's, after —: «Set as background» stays last.)
      await p.waitForFunction(() => /background|خلفية/.test([...document.querySelectorAll('.lib-menu .dest-row')].pop()?.textContent || ''), null, { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(400);
      const menu = await p.evaluate(() => [...document.querySelectorAll('.lib-menu .dest-row')].map((b) => b.textContent.trim()));
      const bgAt = menu.findIndex((x) => /background|خلفية/i.test(x));
      ok(`${tag}: the card's menu offers «Set as background» (its last row)`, bgAt >= 2 && bgAt === menu.length - 1 && menu.filter((x) => /background|خلفية/i.test(x)).length === 1, menu);
      await p.click(`.lib-menu .dest-row >> nth=${bgAt}`); await p.waitForFunction(() => /scene:user:/.test(JSON.parse(localStorage.getItem('kt.settings') || '{}').animBg || ''), null, { timeout: 15000 }).catch(() => undefined);
      const bg = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); return { bg: s.animBg, lib: (s.animBgLib || []).map((x) => x.name) }; });
      ok(`${tag}: the title's wide picture copied into the background library and chosen`, /^scene:user:/.test(bg.bg || '') && bg.lib.length === 1 && /Glass Harbour 0/.test(bg.lib[0]), bg);
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
    // ---------- a computer: anime kept out of TV & Movies
    {
      const tag = `${lang} pc anime out`; const { ctx, p } = await F.open(br, { pc: true, w: 1258, h: 900, lang }); await catalogues(ctx, { anime: true }); await anilist(ctx);
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-rail[data-row="series:top"] .dc-land'); await p.waitForTimeout(500);
      const animeOn = () => p.evaluate(() => [...document.querySelectorAll('.dc-rail[data-row] .kc[data-key]')].map((c) => Number(c.dataset.key.slice(-6))).filter((i) => i % 5 === 1).length);
      const before = await animeOn();
      await p.click('.dc-customize'); await p.waitForSelector('.hl-hideanime input'); await p.click('.hl-hideanime input'); await p.keyboard.press('Escape'); await p.waitForTimeout(800); await p.waitForSelector('.dc-rail[data-row="series:top"] .dc-land'); await p.waitForTimeout(400);
      const afterN = await animeOn();
      ok(`${tag}: «Keep anime out of these rows»: the anime-looking titles (${before}) leave the rows`, before > 5 && afterN === 0, { before, afterN });
      await p.goto(`${base}#/settings/tv`); await p.waitForSelector('.tv-hide-anime input');
      ok(`${tag}: the same switch in Settings → TV & Movies, on`, await p.evaluate(() => document.querySelector('.tv-hide-anime input').checked && document.querySelector('.tv-hide-anime input').getAttribute('role') === 'switch'));
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
    // ---------- the phone: TV search
    {
      const tag = `${lang} phone`; const { ctx, p } = await F.open(br, { pc: false, w: 390, h: 844, lang }); await catalogues(ctx); await anilist(ctx);
      await p.goto(`${base}#/tv?tab=search`); await p.waitForSelector('.tse-chip'); await p.waitForTimeout(300);
      const em = await p.evaluate(() => ({ chips: document.querySelectorAll('.tse-chip').length, minH: Math.min(...[...document.querySelectorAll('.tse-chip')].map((c) => c.getBoundingClientRect().height)), surprise: !!document.querySelector('.tv-search-empty .dc-surprise'), sh: document.querySelector('.tv-search-empty .dc-surprise')?.getBoundingClientRect().height }));
      ok(`${tag}: the empty search: «Try a genre» (${em.chips} chips, 48 px) and «Surprise me»`, em.chips >= 20 && em.minH >= 48 && em.surprise && em.sh >= 56, em);
      await p.click('.tse-chip[data-genre="Comedy"]'); await p.waitForFunction(() => /tab=browse/.test(location.hash));
      // (Browse's genre chips are drawn once its page is built: waited for, not read the moment the address changes.)
      ok(`${tag}: a genre opens Browse on it`, await p.waitForFunction(() => JSON.parse(localStorage.getItem('kt.tv.discover')).genre === 'Comedy' && !!document.querySelector('.tv-genres .chip.on'), null, { timeout: 5000 }).then(() => true, () => false));
      await p.goto(`${base}#/tv?tab=search&q=harbour`); await p.waitForSelector('.tm-card'); await p.waitForTimeout(300);
      const tm = await p.evaluate(() => { const c = document.querySelector('.tm-card'); return { key: c.dataset.key, name: c.querySelector('.tm-name').textContent, bg: !!c.querySelector('.tm-bg'), label: c.querySelector('.tm-label').textContent, open: c.querySelector('.tm-open').getBoundingClientRect().height, list: !!c.querySelector('.tm-list'), grid: [...document.querySelectorAll('.tv-card .anime-title')].map((x) => x.textContent), w: c.getBoundingClientRect().width }; });
      ok(`${tag}: with words: the first result is the «Top match» over its picture (Open 48 px, the watchlist), the grid holds the rest`, tm.name === 'Glass Harbour Chronicle' && tm.bg && tm.open >= 48 && tm.list && tm.grid.length === 2 && !tm.grid.includes(tm.name) && tm.w <= 390, tm);
      await p.click('.tm-list'); ok(`${tag}: the top match's watchlist button adds it`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.watchlist') || '[]').some((w) => w.name === 'Glass Harbour Chronicle') && document.querySelector('.tm-list').getAttribute('aria-pressed') === 'true'));
      // anime: one show a franchise; the search's top match and its sequels and prequels
      await p.goto(`${base}#/anime?tab=discover`); await p.waitForSelector('.dc-rail .kc[data-key="401"], .dc-rail .kc[data-key="402"]'); await p.waitForTimeout(400);
      const top = await p.evaluate(() => { const rail = [...document.querySelectorAll('.dc-rail')].find((r) => r.querySelector('.kc[data-key="402"], .kc[data-key="401"]')); return [...rail.querySelectorAll('.kc[data-key]')].map((c) => c.dataset.key); });
      ok(`${tag}: anime «Best rated»: one show a franchise — the first TV series of it kept`, top.join() === '402,403,405,406', top);
      ok(`${tag}: «Surprise me» on the anime home too`, await p.evaluate(() => !!document.querySelector('.dc-surprise-box .dc-surprise')));
      await p.goto(`${base}#/anime?tab=search&q=lanterns`); await p.waitForSelector('.tm-card'); await p.waitForSelector('.tm-rel-card', { timeout: 10000 }).catch(() => undefined);
      const rel = await p.evaluate(() => ({ top: document.querySelector('.tm-card .tm-name')?.textContent, rel: [...document.querySelectorAll('.tm-rel-card')].map((c) => c.dataset.id + ':' + c.querySelector('.tm-rel-kind').textContent), title: document.querySelector('.tm-rel-title')?.textContent }));
      ok(`${tag}: anime search: the top match, then its prequels and sequels in order (films left out)`, rel.top === 'Northbound Lanterns' && rel.rel.map((x) => x.split(':')[0]).join() === '499,502,503' && !!rel.title, rel);
      ok(`${tag}: no page errors`, !p.errs.length, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
