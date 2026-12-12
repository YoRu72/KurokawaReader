// node tests/aniprofile5.cjs [en|ar] : AniList profiles, stage 5 — notifications, compare, the private / missing profile
// and the ended sign-in, against the made-up AniList of tests/helpers/almock.cjs: notifications New / Earlier with a dot
// on the unread (manga left out), a page on a phone and a panel under the avatar on a computer, the count cleared;
// Compare's affinity ring, Shared with the difference coloured (teal higher, rose lower), Only them with Add, Only me;
// AniList refusing the sign-in (401): the avatar dashed with a refresh mark, «Your AniList sign-in has ended» with Later /
// Sign in again, the edit made meanwhile kept (not lost) and sent once signed in again.
const { chromium } = require('playwright'); const path = require('node:path');
const M = require('./helpers/almock.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  try {
    { const { ctx, p } = await M.page(br, mock, web.base, { lang });
      await p.goto(web.base + '#/anime?tab=notifs'); await p.waitForSelector('.apn-row');
      const n = await p.$$eval('.apn-row', (x) => x.map((r) => r.className));
      ok('notifications: six (the manga one left out), three unread', n.length === 6 && n.filter((c) => /unread/.test(c)).length === 3, n);
      ok('New / Earlier', (await p.$$('.apn-h')).length === 2);
      ok('opened: the count cleared on AniList', mock.state.unread === 0);
      ok('names and titles in their own direction', (await p.$$eval('.apn-row bdi', (x) => x.every((b) => b.getAttribute('dir') === 'auto'))));
      // ---- compare
      await p.goto(web.base + '#/anime?tab=compare&q=tama_river'); await p.waitForSelector('.apc-ring');
      const aff = await p.$eval('.apc-ring', (e) => e.getAttribute('aria-label')); ok('the affinity ring', /\d+%/.test(aff) || /few/.test(aff), aff);
      const diffs = await p.$$eval('.apc-diff', (x) => x.map((d) => [d.className, d.innerText, getComputedStyle(d).color]));
      ok('differences coloured: up teal, down rose', diffs.some((d) => /up/.test(d[0])) && diffs.some((d) => /down/.test(d[0])), diffs.slice(0, 4));
      await p.click('.chips [role=tab] >> nth=1'); await sleep(200); mock.state.saved.length = 0;
      await p.click('.apc-item .btn'); await sleep(900); ok('Only them → Add: saved as Planning', mock.state.saved.length === 1 && mock.state.saved[0].status === 'PLANNING', mock.state.saved);
      await p.goto(web.base + '#/anime?tab=compare&q=shy_owl'); await p.waitForSelector('.ap-lock'); ok('compare with a private user: the lock page', true);
      ok('phone: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true });
      mock.state.unread = 3; await p.goto(web.base + '#/anime'); await p.waitForSelector('.al-ava-btn .ap-ava'); await sleep(600);
      await p.click('.al-ava-btn', { button: 'right' }); await p.waitForSelector('.ap-qm'); await p.click('.ap-qm-row >> nth=1'); await p.waitForSelector('.apn-panel .apn-row');
      const r = await p.$eval('.apn-panel', (e) => e.getBoundingClientRect()); const a = await p.$eval('.al-ava-btn', (e) => e.getBoundingClientRect());
      ok('computer: notifications in a panel under the avatar', r.top >= a.bottom - 1 && r.width < 460, [r, a]);
      await p.keyboard.press('Escape');
      await p.goto(web.base + '#/anime?tab=compare&q=tama_river'); await p.waitForSelector('.apc-cols'); ok('computer: compare side by side', (await p.$$('.apc-col')).length === 3);
      // ---- the sign-in ends
      await p.goto(web.base + '#/anime?tab=user&q=~list'); await p.waitForSelector('.apl-edit'); mock.state.mode = '401';
      await p.click('.apl-edit'); await p.waitForSelector('.ape-form'); await p.fill('#ape-score', '4'); await p.click('.ape-save'); await sleep(1500);
      const st = await p.evaluate(() => ({ exp: !!localStorage.getItem('kt.anilist.expired'), tok: !!localStorage.getItem('kt.anilist.token'), pend: Object.keys(JSON.parse(localStorage.getItem('kt.settings') || '{}').anilistPending || {}).length }));
      ok('401: the sign-in marked ended, the edit kept (not lost)', st.exp && !st.tok && st.pend === 1, st);
      await p.goto(web.base + '#/anime'); await p.waitForSelector('.al-ava-btn.ended'); ok('the avatar dimmed, dashed, with the refresh mark', !!(await p.$('.al-ava-btn.ended .ap-renew')));
      await p.click('.al-ava-btn'); await p.waitForSelector('.ap-ended');
      const txt = await p.$eval('.ap-ended', (e) => e.innerText); ok('«sign-in has ended», Later / Sign in again, the waiting edit said', (await p.$$('.ap-ended .ap-two .btn')).length === 2 && /1/.test(txt), txt);
      await p.click('.ap-ended .ap-two .btn >> nth=0'); await sleep(200); ok('Later: closed, still ended', !(await p.$('.ap-ended')) && !!(await p.$('.al-ava-btn.ended')));
      // (Sign in again: on the web the token is pasted; once linked, the edit that waited is sent)
      mock.state.mode = 'ok'; mock.state.saved.length = 0;
      await p.click('.al-ava-btn'); await p.waitForSelector('.ap-ended'); await p.click('.ap-ended .ap-two .btn >> nth=1');
      await p.waitForSelector('.al-token', { state: 'attached' }); await p.evaluate(() => { const r = document.querySelector('.al-paste'); if (r) r.hidden = false; });
      await p.fill('.al-token', 'MADE-UP-TOKEN-2'); await p.click('.al-paste .btn'); await sleep(3000);
      const after = await p.evaluate(() => ({ exp: !!localStorage.getItem('kt.anilist.expired'), user: !!localStorage.getItem('kt.anilist.user'), pend: Object.keys(JSON.parse(localStorage.getItem('kt.settings') || '{}').anilistPending || {}).length }));
      ok('signed in again: the waiting edit sent, nothing left', !after.exp && after.user && after.pend === 0 && mock.state.saved.some((x) => x.score === 4), [after, mock.state.saved]);
      ok('the avatar back to normal', !(await p.$('.al-ava-btn.ended')));
      ok('computer: no page errors', !p.errors.length, p.errors); await ctx.close(); }
  } catch (e) { ok('ran through', false, String(e && e.stack || e)); }
  await br.close(); web.close(); mock.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
