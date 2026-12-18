// node tests/aniprofile3.cjs [en|ar] : AniList profiles, stage 3 — favourites and statistics against the made-up AniList
// of tests/helpers/almock.cjs: the four groups (anime covers, round characters and staff with their role, studio tiles),
// «Drag to reorder» only on one's own page; a tile moved by Alt+arrow and by a mouse drag, the new order sent (kept while
// AniList is away); one taken out from its menu; the statistics' totals, the score bars 1-10, the formats' bar and
// legend, the release years (computer), the genres table sorted by the column chosen. No yellow in the charts.
const { chromium } = require('playwright'); const path = require('node:path');
const M = require('./helpers/almock.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const warm = (rgb) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(rgb); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hh = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; hh = (hh * 60 + 360) % 360; return hh >= 25 && hh <= 65; };
(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  try {
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true });
      await p.goto(web.base + '#/anime?tab=user&q=~favourites'); await p.waitForSelector('.apf-group');
      ok('four groups', (await p.$$('.apf-group')).length === 4);
      ok('own: «Drag to reorder»', (await p.$$('.apf-group .hint')).length === 4);
      ok('characters round, staff with a role, studios as cards', !!(await p.$('.apf-character .apf-round')) && /Director|Composer/.test(await p.$eval('.apf-staff', (e) => e.innerText)) && (await p.$$('.apf-stile')).length === 3);
      // (studios: a picture — their best known show's, asked with the favourites — and the whole name over it; none: the name on a plain surface, never initials)
      const st = await p.$$eval('.apf-studio .apf-stile', (x) => x.map((e) => ({ pic: !!e.querySelector('img') && e.classList.contains('has-pic'), name: e.querySelector('.apf-sname')?.innerText.replace(/\s+/g, ' ') })));
      ok('studios: two with a picture, the third without; each with its whole name', st.length === 3 && st[0].pic && st[1].pic && !st[2].pic && st[0].name === 'Studio Kawase' && /^Blue Heron Works/.test(st[1].name) && st[2].name === 'Atelier Nine', st);
      const sn = await p.$eval('.apf-studio .apf-item >> nth=1', (e) => { const n = e.querySelector('.apf-sname'); const c = e.querySelector('.apf-stile').getBoundingClientRect(); const r = n.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(n).lineHeight); return { lines: Math.round(r.height / lh), inside: r.bottom <= c.bottom + 0.5 && r.top >= c.top }; });
      const es = await p.$eval('.apf-studio .apf-item >> nth=0', (e) => { const c = e.querySelector('.apf-stile').getBoundingClientRect(); const r = e.querySelector('.apf-sname').getBoundingClientRect(); return document.documentElement.dir === 'rtl' ? r.left - c.left < c.right - r.right : c.right - r.right < r.left - c.left; });
      ok('a long studio name: two lines at most, inside its card; a short one at the foot toward the end', sn.lines <= 2 && sn.inside && es, [sn, es]);
      await p.focus('.apf-studio .apf-tile >> nth=0'); mock.state.order.length = 0; await p.keyboard.press('Alt+ArrowDown'); await sleep(800);
      ok('studios: Alt+↓ moves one, the order sent', mock.state.order.length === 1 && (await p.$eval('.apf-studio .apf-sname', (e) => e.innerText)) !== 'Studio Kawase', mock.state.order);
      const names = () => p.$$eval('.apf-anime .apf-name', (x) => x.map((n) => n.innerText));
      const n0 = await names(); mock.state.order.length = 0;
      await p.focus('.apf-anime .apf-tile >> nth=0'); await p.keyboard.press('Alt+ArrowDown'); await sleep(800);
      const n1 = await names(); ok('Alt+↓: the first moved one later, the order sent', n1[1] === n0[0] && n1[0] === n0[1] && mock.state.order.length === 1 && mock.state.order[0].ids.length === n0.length, [n0.slice(0, 2), n1.slice(0, 2), mock.state.order]);
      ok('the focus stays on the moved tile', (await p.evaluate(() => document.activeElement?.innerText || '')).includes(n0[0]));
      // (a mouse drag: the third onto the first)
      const a = await p.$('.apf-anime .apf-item >> nth=2'); const b = await p.$('.apf-anime .apf-item >> nth=0'); const ra = await a.boundingBox(); const rb = await b.boundingBox();
      await p.mouse.move(ra.x + ra.width / 2, ra.y + 40); await p.mouse.down(); await p.mouse.move(ra.x + ra.width / 2 - 20, ra.y + 40, { steps: 3 }); await p.mouse.move(rb.x + rb.width / 2, rb.y + 40, { steps: 8 }); await p.mouse.up(); await sleep(800);
      const n2 = await names(); ok('a mouse drag moves a tile, sent again', n2[0] === n1[2] && mock.state.order.length === 2, [n1.slice(0, 3), n2.slice(0, 3)]);
      ok('the drag opened no show', /favourites/.test(await p.evaluate(() => location.hash)) || /tab=user/.test(await p.evaluate(() => location.hash)));
      // (taken out from its menu)
      await p.click('.apf-character .apf-tile >> nth=0', { button: 'right' }); await p.waitForSelector('.ap-qm'); mock.state.mutations.length = 0;
      await p.click('.ap-qm-row >> nth=2'); await sleep(900); ok('a character taken out: ToggleFavourite sent, the tile gone', mock.state.mutations.some((m) => /ToggleFavourite/.test(m.q)) && (await p.$$('.apf-character .apf-tile')).length === 5);
      // ---- statistics
      await p.click('.ap-side-item[data-sec=stats]'); await p.waitForSelector('.aps-totals');
      ok('five totals', (await p.$$('.aps-totals .ap-fig')).length === 5);
      ok('score bars 1-10', (await p.$$('.aps-bar')).length === 10);
      ok('formats bar and legend; release years (computer)', (await p.$$('.aps-card .bar i')).length >= 5 && !!(await p.$('.aps-svg rect')));
      await p.click('.aps-genres th:nth-child(3) button'); await sleep(200);
      ok('genres sorted by the mean, the column marked', (await p.$eval('.aps-genres th:nth-child(3)', (e) => e.getAttribute('aria-sort'))) === 'descending');
      const cols = await p.$$eval('.aps-bar i, .aps-card .bar i, .aps-svg rect, .aps-g i', (x) => x.map((e) => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' ? getComputedStyle(e).backgroundColor : getComputedStyle(e).fill));
      ok('no yellow / amber / orange in the charts', !cols.some(warm), cols.filter(warm));
      ok('computer: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    { const { ctx, p } = await M.page(br, mock, web.base, { lang });
      await p.goto(web.base + '#/anime?tab=user&q=tama_river~favourites'); await p.waitForSelector('.apf-group');
      ok('someone else\'s favourites: no reorder hint', !(await p.$('.apf-group .hint')));
      ok('phone: studios as cards with pictures', (await p.$$('.apf-studio .apf-stile.has-pic')).length === 2);
      await p.evaluate(() => { document.querySelector('.ap-view > .body').scrollTop = 1e6; }); await sleep(300);
      const sb = await p.evaluate(() => [document.querySelector('.apf-studio').getBoundingClientRect().bottom, document.querySelector('.bottom-nav').getBoundingClientRect().top]);
      ok('phone: the studios scroll clear of the bottom bar', sb[0] <= sb[1], sb);
      await p.click('.apf-studio .apf-tile >> nth=0'); await p.waitForFunction(() => /\/anime\/studio\/50\d/.test(location.hash)); ok('a studio tapped: its page', true);
      await p.goBack(); await p.waitForSelector('.ap-tab[data-sec=stats]');
      await p.click('.ap-tab[data-sec=stats]'); await p.waitForSelector('.aps-totals'); ok('phone stats: no release years', !(await p.$('.aps-svg')));
      ok(`${lang}: digits 0-9`, !/[٠-٩]/.test(await p.$eval('.ap-view', (e) => e.innerText)));
      ok('phone: no page errors', !p.errors.length, p.errors); await ctx.close(); }
  } catch (e) { ok('ran through', false, String(e && e.stack || e)); }
  await br.close(); web.close(); mock.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
