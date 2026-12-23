// node tests/tagfilter.cjs [en|ar] [--shots <dir>] : the Anime search's Filters sheet — tags as readable collapsible categories,
// three-state chips (icon + look), the chosen strip, the tag search, the relevance and spoiler options, the genres' chips, the
// draft (closing drops it, «Show results» applies it), the count (summary line, button badge) and the query sent
// (tag_in, tag_not_in, minimumTagRank). AniList is a made-up stub (made-up tags, no real service). Dark theme; gapcheck on the
// sheet at 360, 412 and 1280; shots only with --shots, names TAG1-*.png.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs'); const G = require('./gapcheck.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(600); await p.screenshot({ path: path.join(SHOTS, `TAG1-${name}.png`) }); };
const TAGS = [
  { name: 'Harbour Racing', category: 'Theme-Game-Sport', description: 'Boats raced between made-up harbours.', isAdult: false }, { name: 'Lantern Chess', category: 'Theme-Game-Sport', description: 'A tournament of lantern chess.', isAdult: false }, { name: 'Moon Football', category: 'Theme-Game-Sport', isAdult: false },
  { name: 'Medieval Era', category: 'Setting-Time', description: 'Set in a made-up middle age.', isAdult: false }, { name: 'Far Future', category: 'Setting-Time', isAdult: false },
  { name: 'Quiet Hero', category: 'Cast-Main Cast', isAdult: false }, { name: 'Twin Siblings', category: 'Cast-Main Cast', isAdult: false },
  { name: 'Calligraphy', category: 'Theme-Arts', isAdult: false }, { name: 'Lone Item', category: 'Odd-Group', isAdult: false },
  { name: 'Hidden Twist', category: 'Theme-Drama', isAdult: false, isGeneralSpoiler: true, isMediaSpoiler: false }, { name: 'Quiet Spoiler', category: 'Theme-Drama', isAdult: false, isGeneralSpoiler: false, isMediaSpoiler: true }, { name: 'Open Plot', category: 'Theme-Drama', isAdult: false, isGeneralSpoiler: false, isMediaSpoiler: false },
  { name: 'Adult Thing', category: 'Sexual Content', isAdult: true, isGeneralSpoiler: false, isMediaSpoiler: false },
];
const GENRES = ['Action', 'Comedy', 'Drama', 'Fantasy', 'Mystery', 'Romance', 'Sci-Fi'];
// (UIHUNT2: a genre's chip is named in the app's language; the query still sends AniList's English id)
const MYSTERY = { en: 'Mystery', ar: 'غموض' };
const NAMES = { en: { sport: 'Sports and games', time: 'Time period', cast: 'Main cast', odd: 'Odd · Group', drama: 'Drama' }, ar: { sport: 'الرياضة والألعاب', time: 'الحقبة الزمنية', cast: 'الشخصيات الرئيسية', odd: 'Odd · Group', drama: 'الدراما' } };
const open = async (br, lang, o) => {
  const { ctx, p } = await F.open(br, { ...o, lang, settings: { uiMode: 'dark' } }); p.asked = [];
  await ctx.route('https://graphql.anilist.co/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: F.cors, body: '' });
    const b = JSON.parse(r.request().postData() || '{}'); p.asked.push(b); const q = b.query || '';
    const data = /MediaTagCollection/.test(q) ? { GenreCollection: GENRES, MediaTagCollection: TAGS } : { Page: { pageInfo: { hasNextPage: false }, media: [] } };
    r.fulfill({ headers: F.cors, json: { data } });
  });
  return { ctx, p };
};
const sheet = async (p, base) => { await p.goto(`${base}#/anime?tab=search`); await p.evaluate(() => localStorage.removeItem('kt.anime.search')); await p.reload(); await p.waitForSelector('.anime-filter-btn'); await p.click('.anime-filter-btn'); await p.waitForSelector('.anime-filters .tf-cat'); await p.waitForTimeout(500); };
const cat = (p, name) => p.locator('.tf-cat', { has: p.locator('summary', { hasText: name }) });
const chip = (p, name) => p.locator('.anime-filters .tf-cat .tf-chip', { hasText: new RegExp(`^${name}$`) });
const gaps = async (p, label, pc, rtl) => { const found = await G.check(p, { pc, rtl, scope: '.anime-filters' }); ok(`${label}: gapcheck 0 findings`, !found.length, found.slice(0, 4)); };

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const N = NAMES[lang]; const rtl = lang === 'ar';
    {
      const { ctx, p } = await open(br, lang, { w: 412, h: 860 }); await sheet(p, base);
      const heads = await p.$$eval('.tf-cat summary .tf-cat-name', (e) => e.map((x) => x.textContent));
      ok(`${lang}: category names readable`, heads.includes(N.sport) && heads.includes(N.time) && heads.includes(N.cast) && heads.includes(N.odd) && !heads.some((x) => /^(Theme|Setting|Cast)-/.test(x)), heads);
      ok(`${lang}: hidden by default — a spoiler tag and an adult tag`, !(await p.locator('.tf-chip', { hasText: /Hidden Twist|Adult Thing/ }).count()) && !heads.includes('Sexual content'));
      ok(`${lang}: all collapsed at first`, (await p.locator('.tf-cat[open]').count()) === 0);
      const row = await p.$eval('.tf-cat summary', (e) => ({ h: e.getBoundingClientRect().height, fs: getComputedStyle(e).fontSize, n: getComputedStyle(e.querySelector('.tf-cat-name')).fontSize }));
      ok(`${lang}: a row is 48 px, title size the list's`, row.h >= 47.5 && row.fs === '15px', row);
      const badge = await cat(p, N.sport).locator('.tf-badge').textContent(); ok(`${lang}: count in a badge, no superscript`, /^[0-9]+$/.test(badge) && !(await p.locator('.tf-cat sup').count()), badge);
      await cat(p, N.sport).locator('summary').click(); await p.waitForTimeout(350);
      const tr = await cat(p, N.sport).locator('.tf-chev svg').evaluate((e) => getComputedStyle(e).transform); ok(`${lang}: chevron turns when open`, tr !== 'none' && /matrix\(-1/.test(tr), tr);
      await cat(p, N.time).locator('summary').click(); await cat(p, N.time).locator('summary').click(); await p.waitForTimeout(100);
      ok(`${lang}: opens and closes in place`, (await p.locator('.tf-cat[open]').count()) === 1);
      // three states
      const c = chip(p, 'Harbour Racing'); await c.click();
      let st = await c.evaluate((e) => ({ cls: e.className, svg: e.querySelector('svg')?.innerHTML, pressed: e.getAttribute('aria-pressed') })); ok(`${lang}: tap 1 → required with a check`, /\bon\b/.test(st.cls) && /polyline/.test(st.svg) && st.pressed === 'true', st);
      await c.click(); await p.waitForTimeout(450); st = await c.evaluate((e) => ({ cls: e.className, svg: e.querySelector('svg')?.innerHTML, strike: getComputedStyle(e.querySelector('.tf-name')).textDecorationLine, bg: getComputedStyle(e).backgroundColor }));
      ok(`${lang}: tap 2 → left out: outlined, minus, struck`, /\bnot\b/.test(st.cls) && /M5 12h14/.test(st.svg) && st.strike === 'line-through' && st.bg === 'rgba(0, 0, 0, 0)', st);
      await c.click(); st = await c.evaluate((e) => ({ cls: e.className, svg: !!e.querySelector('svg') })); ok(`${lang}: tap 3 → neutral`, !/\b(on|not)\b/.test(st.cls) && !st.svg, st);
      // chosen strip
      await c.click(); await cat(p, N.time).locator('summary').click(); const far = chip(p, 'Far Future'); await far.click(); await far.click(); await p.waitForTimeout(150);
      const strip = await p.$$eval('.tf-chosen .tf-chip', (e) => e.map((x) => [x.className.replace(/chip small tf-chip /, ''), x.textContent])); ok(`${lang}: chosen strip — required first, then left out`, strip.length === 2 && /on/.test(strip[0][0]) && /not/.test(strip[1][0]) && /Harbour Racing/.test(strip[0][1]), strip);
      ok(`${lang}: category shows chosen/total`, /^[0-9]+\/[0-9]+$/.test(await cat(p, N.sport).locator('.tf-badge').textContent()), await cat(p, N.sport).locator('.tf-badge').textContent());
      await p.locator('.tf-chosen .tf-chip', { hasText: 'Far Future' }).click(); ok(`${lang}: one tap takes a chosen tag off`, (await p.locator('.tf-chosen .tf-chip').count()) === 1 && !/\b(on|not)\b/.test(await far.getAttribute('class')));
      await p.locator('.tf-chosen .btn', { hasText: /./ }).click(); ok(`${lang}: Clear tags empties the strip and hides it`, await p.locator('.tf-chosen').first().isHidden());
      // find a tag
      await p.fill('.tf-input', 'medieval'); await p.waitForTimeout(200);
      ok(`${lang}: search shows only the matching category, open`, (await p.locator('.tf-cat').count()) === 1 && (await p.locator('.tf-cat[open]').count()) === 1 && (await p.locator('.tf-cat .tf-chip').count()) === 1);
      await p.fill('.tf-input', 'tournament'); await p.waitForTimeout(150); ok(`${lang}: search finds by description`, (await p.locator('.tf-cat .tf-chip', { hasText: 'Lantern Chess' }).count()) === 1);
      await p.fill('.tf-input', 'zzzz'); await p.waitForTimeout(150); ok(`${lang}: «No tag matches» when empty`, await p.locator('.tf-none').isVisible());
      const xb = await p.$eval('.tf-x', (e) => { const r = e.getBoundingClientRect(), f = e.closest('.tf-find').getBoundingClientRect(); return { end: Math.round(document.dir === 'rtl' || getComputedStyle(e).direction === 'rtl' ? r.left - f.left : f.right - r.right), w: r.width }; }); ok(`${lang}: × inside the field, ≥ 8 px from its edge`, xb.end >= 8 && xb.w >= 40, xb);
      await p.click('.tf-x'); ok(`${lang}: × clears the search and brings the rows back`, (await p.inputValue('.tf-input')) === '' && (await p.locator('.tf-cat').count()) >= 4);
      ok(`${lang}: the category left open stays open`, await cat(p, N.sport).evaluate((e) => e.open));
      // options
      const rank = await p.$eval('.tf-rank-out', (e) => e.textContent); ok(`${lang}: relevance starts at 18 %`, /18/.test(rank), rank);
      await p.$eval('.tf-rank input', (e) => { e.value = '40'; e.dispatchEvent(new Event('input', { bubbles: true })); }); ok(`${lang}: relevance slider shows its value`, /40/.test(await p.textContent('.tf-rank-out')));
      await p.locator('.switch-row').filter({ has: p.locator('input') }).first().click(); await p.waitForTimeout(150);
      await p.locator('.tf-cat summary', { hasText: N.drama }).click().catch(() => undefined); await p.waitForTimeout(150);
      ok(`${lang}: spoiler tags shown once the switch is off, adult ones never`, (await p.locator('.tf-chip', { hasText: 'Hidden Twist' }).count()) === 1 && (await p.locator('.tf-chip', { hasText: 'Adult Thing' }).count()) === 0);
      await p.locator('.switch-row').filter({ has: p.locator('input') }).first().click(); await p.waitForTimeout(150);
      ok(`${lang}: spoiler tags hidden again`, (await p.locator('.tf-chip', { hasText: 'Hidden Twist' }).count()) === 0);
      // description: long press (phone), the «i» key
      await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox(); await p.mouse.move(bb.x + 10, bb.y + 10); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); await p.waitForTimeout(150);
      ok(`${lang}: long press shows the tag's description`, /made-up harbours/.test(await p.evaluate(() => document.querySelector('.toast')?.textContent || '')));
      await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await chip(p, 'Lantern Chess').focus(); await p.keyboard.press('i'); await p.waitForTimeout(150);
      ok(`${lang}: «i» shows the description`, /lantern chess/.test(await p.evaluate(() => document.querySelector('.toast')?.textContent || '')));
      // genres
      await p.locator('.anime-filters .af-sec', { has: p.locator('h4', { hasText: lang === 'en' ? 'Genres' : /./ }) }).first();
      const gchip = p.locator('.anime-filters .tf-chip:not(.small)', { hasText: new RegExp(`^${MYSTERY[lang]}$`) }); await gchip.scrollIntoViewIfNeeded(); await gchip.click(); await p.waitForTimeout(100);
      ok(`${lang}: genre chip filled with a check, in its own chosen strip`, /polyline/.test(await gchip.evaluate((e) => e.querySelector('svg')?.innerHTML || '')) && (await p.locator('.tf-chosen:not([hidden]) .tf-chip', { hasText: MYSTERY[lang] }).count()) === 1);
      // count
      const sum = await p.textContent('.af-summary span'); ok(`${lang}: summary line counts the filters`, /[0-9]/.test(sum) && !(await p.locator('.af-summary').isHidden()), sum);
      // draft: closing drops it
      await p.click('.sheet-head .icon-btn'); await p.waitForTimeout(400); await p.click('.anime-filter-btn'); await p.waitForSelector('.anime-filters .tf-cat'); await p.waitForTimeout(300);
      ok(`${lang}: closing with × drops the changes`, (await p.locator('.tf-chosen:not([hidden])').count()) === 0 && (await p.locator('.af-summary').isHidden()));
      // apply
      await cat(p, N.sport).locator('summary').click(); await chip(p, 'Harbour Racing').click(); await cat(p, N.time).locator('summary').click(); await chip(p, 'Far Future').click(); await chip(p, 'Far Future').click();
      await p.$eval('.tf-rank input', (e) => { e.value = '40'; e.dispatchEvent(new Event('input', { bubbles: true })); });
      await p.locator('.anime-filters .tf-chip:not(.small)', { hasText: new RegExp(`^${MYSTERY[lang]}$`) }).click();
      await p.click('.af-actions .btn.primary'); await p.waitForTimeout(900);
      const asked = p.asked.filter((b) => /tag_in/.test(b.query)).pop(); const v = asked && asked.variables;
      ok(`${lang}: query sent with tag_in, tag_not_in, minimumTagRank`, !!v && JSON.stringify(v.tags) === '["Harbour Racing"]' && JSON.stringify(v.notTags) === '["Far Future"]' && v.minTagRank === 40 && /tag_not_in: \$notTags/.test(asked.query) && /minimumTagRank: \$minTagRank/.test(asked.query), v);
      const badgeTxt = await p.textContent('.af-badge'); ok(`${lang}: Filters button carries the count`, badgeTxt.trim() === '3', badgeTxt);
      const act = await p.$$eval('.anime-active .chip', (e) => e.map((x) => x.textContent)); ok(`${lang}: chosen chips row above the results, with Clear all`, act.length === 4 && act.some((x) => /Harbour Racing/.test(x)), act);
      await shot(p, `search-chips-phone412-${lang}`);
      await ctx.close();
    }
    // the sheet at each size: shots and gaps
    for (const [name, o, pc] of [['phone412', { w: 412, h: 860 }, false], ['phone360', { w: 360, h: 780 }, false], ['pc1280', { w: 1280, h: 800, pc: true }, true]]) {
      const { ctx, p } = await open(br, lang, o); await sheet(p, base);
      await shot(p, `sheet-top-${name}-${lang}`);
      await cat(p, N.sport).locator('summary').click(); await cat(p, N.time).locator('summary').click(); await chip(p, 'Harbour Racing').click(); await chip(p, 'Far Future').click(); await chip(p, 'Far Future').click(); await p.locator('.anime-filters .tf-chip:not(.small)', { hasText: new RegExp(`^${MYSTERY[lang]}$`) }).click();
      await p.evaluate(() => document.querySelector('.anime-filters .tf')?.scrollIntoView({ block: 'start' })); await shot(p, `tags-${name}-${lang}`);
      await gaps(p, `${lang} ${name}`, pc, rtl);
      const sz = await p.$$eval('.anime-filters .tf-chip, .anime-filters .tf-cat summary', (e) => Math.min(...e.map((x) => x.getBoundingClientRect().height))); ok(`${lang} ${name}: targets ≥ ${pc ? 40 : 40} px (chips 40, rows ${pc ? 40 : 48})`, sz >= 39.5, sz);
      const bar = await p.$$eval('.af-actions .btn', (e) => e.map((x) => x.getBoundingClientRect())); ok(`${lang} ${name}: bottom bar — two equal buttons ≥ 8 px apart`, bar.length === 2 && Math.abs(bar[0].width - bar[1].width) < 1.5 && Math.abs(bar[0].right - bar[1].left) >= 7.5 || Math.abs(bar[1].right - bar[0].left) >= 7.5, bar.map((r) => [r.x, r.width]));
      if (pc) { const cols = await p.$eval('.anime-filters .sheet-body', (e) => getComputedStyle(e).gridTemplateColumns.split(' ').length); ok(`${lang} pc: two columns of parts`, cols === 2, cols);
        await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok(`${lang} pc: Esc closes`, (await p.locator('.anime-filters').count()) === 0); }
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
