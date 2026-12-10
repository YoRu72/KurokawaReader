// node tests/aniprofile2.cjs [en|ar] : AniList profiles, stage 2 — the anime list and the entry editor, against the
// made-up AniList of tests/helpers/almock.cjs: the status tabs with counts and the user's own list after them, search,
// sort and the format filter; phone rows; the computer's sortable table and the cover grid; the scores in the viewer's
// format (10.0 here); the editor (a sheet on a phone, a dialog on a computer; switches, not check boxes; Delete / Cancel
// / Save) saving status, score, progress, rewatches, notes, private and hidden in one request; a save while AniList is
// away kept and sent later; a deletion asked first. Arabic: mirrored, digits 0-9.
const { chromium } = require('playwright'); const path = require('node:path');
const M = require('./helpers/almock.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  const eastern = (s) => /[٠-٩۰-۹]/.test(s);
  try {
    { const { ctx, p } = await M.page(br, mock, web.base, { lang });
      await p.goto(web.base + '#/anime?tab=user&q=~list'); await p.waitForSelector('.apl-row');
      const tabs = await p.$$eval('.apl-tabs [role=tab]', (x) => x.map((b) => b.innerText.replace(/\s+/g, ' ')));
      ok('status tabs with counts, the own list «Train shows» last', tabs.length === 7 && /Train shows/.test(tabs[6]) && tabs.every((x) => /\d/.test(x)), tabs);
      const rows = await p.$$eval('.apl-row', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
      ok('phone: cover rows with format, progress and the score out of 10', rows.length > 0 && rows.every((r) => /\/ 10/.test(r)), rows.slice(0, 2));
      ok('score in the viewer\'s format (one decimal)', /\b\d\.\d\b/.test(rows.join(' ')), rows.slice(0, 2));
      await p.fill('.apl-search input', 'zzzz'); await sleep(400); ok('search: nothing matches → said so', !!(await p.$('.apl .ap-empty')));
      await p.fill('.apl-search input', ''); await sleep(400);
      await p.click('.apl-tabs [role=tab] >> nth=2'); await sleep(200); const n2 = (await p.$$('.apl-row')).length; ok('another status tab', n2 > 0, n2);
      // ---- the editor
      await p.click('.apl-tabs [role=tab] >> nth=0'); await sleep(200);
      await p.click('.apl-row .apl-edit'); await p.waitForSelector('.ape-form');
      const sw = await p.$$eval('.ape input[type=checkbox]', (x) => x.map((i) => i.getAttribute('role')));
      ok('editor: Private and Hide as switches', sw.length === 2 && sw.every((r) => r === 'switch'), sw);
      const acts = await p.$$eval('.sheet.ape .ap-three .btn', (x) => x.map((b) => Math.round(b.getBoundingClientRect().width)));
      ok('Delete / Cancel / Save of equal width', acts.length === 3 && Math.max(...acts) - Math.min(...acts) <= 2, acts);
      mock.state.saved.length = 0;
      await p.fill('#ape-score', '8.5'); await p.click('.ape-step button[aria-label$="' + (lang === 'ar' ? 'أكثر' : 'More') + '"] >> nth=1'); await p.fill('#ape-rep', '2'); await p.fill('#ape-notes', 'Made-up note'); await p.click('label.switch:has(#ape-priv)');
      await p.click('.ape-save'); await sleep(900);
      const s = mock.state.saved[0] || {};
      ok('Save: one request with score, progress, rewatches, notes, private', mock.state.saved.length === 1 && s.score === 8.5 && s.repeat === 2 && s.notes === 'Made-up note' && s.private === true && s.progress >= 1, s);
      ok('the sheet closed, the row shows 8.5', !(await p.$('.ape-form')) && /8\.5/.test(await p.$eval('.apl-rows', (e) => e.innerText)));
      // (AniList away: kept)
      mock.state.mode = 'down'; await p.click('.apl-row .apl-edit'); await p.waitForSelector('.ape-form'); await p.fill('#ape-score', '6'); await p.click('.ape-save'); await sleep(1800);
      const pend = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings') || '{}').anilistPending || {});
      ok('AniList away: the save kept to send later', Object.keys(pend).length === 1, pend);
      mock.state.mode = 'ok'; mock.state.saved.length = 0; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(2500);
      ok('back: sent', mock.state.saved.length === 1 && mock.state.saved[0].score === 6, mock.state.saved);
      // (delete, asked first)
      const before = (await p.$$('.apl-row')).length; await p.click('.apl-row .apl-edit'); await p.waitForSelector('.ape-form'); await p.click('.ape-del'); await p.waitForSelector('.sheet .btn.danger:not(.ape-del)');
      await p.click('.sheet .ap-two .btn.danger'); await sleep(900);
      ok('Delete: asked, sent, the row gone', mock.state.deleted.size === 1 && (await p.$$('.apl-row')).length === before - 1);
      ok(`${lang}: digits 0-9`, !eastern(await p.$eval('.ap-view', (e) => e.innerText)));
      ok('phone: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true });
      await p.goto(web.base + '#/anime?tab=user&q=~list'); await p.waitForSelector('.apl-table');
      const ths = await p.$$eval('.apl-table th', (x) => x.length); ok('computer: a table with six columns (and the edit one)', ths === 7, ths);
      await p.click('.apl-table th:nth-child(2) button'); await sleep(200);
      const sorted = await p.$eval('.apl-table th:nth-child(2)', (e) => e.getAttribute('aria-sort'));
      const sc = await p.$$eval('.apl-table tbody td:nth-child(2)', (x) => x.map((d) => Number(d.innerText) || 0));
      ok('the score column sorted and marked', sorted !== 'none' && sc.every((v, i) => !i || (sorted === 'descending' ? sc[i - 1] >= v : sc[i - 1] <= v)), [sorted, sc]);
      await p.click('.apl-view-switch [data-v=grid]'); await sleep(200); ok('the cover grid', (await p.$$('.apl-cell')).length > 0);
      await p.click('.apl-cell .apl-edit'); await p.waitForSelector('.ape-form'); const w = await p.$eval('.sheet.ape', (e) => e.getBoundingClientRect().width);
      ok('computer: the editor a dialog with two columns', w > 600 && (await p.$$('.ape-col')).length === 2, w); await p.keyboard.press('Escape');
      await p.goto(web.base + '#/anime?tab=user&q=tama_river~list'); await p.waitForSelector('.apl-table, .apl-grid'); ok('someone else\'s list: no edit', !(await p.$('.apl-edit')));
      ok('computer: no page errors', !p.errors.length, p.errors); await ctx.close(); }
  } catch (e) { ok('ran through', false, String(e && e.stack || e)); }
  await br.close(); web.close(); mock.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
