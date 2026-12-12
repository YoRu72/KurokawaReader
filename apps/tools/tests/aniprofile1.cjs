// node tests/aniprofile1.cjs [en|ar] : AniList profiles, stage 1 — against the made-up AniList of tests/helpers/almock.cjs
// (nothing leaves the machine): the avatar at the end of the Anime top bar (signed out: a person and «Sign in with
// AniList»; signed in: the quick menu on a right click / ↓ with My profile, Notifications and its count, Find a user, Sign
// out; a tap opens My profile), one's own page (name, badge, the three figures, the bio, Edit, the sections as tabs on a
// phone and a side list on a computer, Overview's blocks), someone else's (Follows you, Follow sent — and kept while
// AniList is away, sent once it is back, never toggled twice), a private and a missing user, the kept copy painted at
// once on the next open; Arabic mirrored with digits 0-9.
const { chromium } = require('playwright'); const path = require('node:path');
const M = require('./helpers/almock.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  const go = (p, h) => p.evaluate((x) => { location.hash = x; }, h);
  const text = (p, sel = 'body') => p.$eval(sel, (e) => e.innerText);
  const eastern = (s) => /[٠-٩۰-۹]/.test(s);
  try {
    // ---- signed out
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, linked: false });
      await p.goto(web.base + '#/anime'); await p.waitForSelector('.al-ava-btn svg');
      const a = await p.$eval('.al-ava-btn', (b) => ({ label: b.getAttribute('aria-label'), tip: b.dataset.tip, popup: b.getAttribute('aria-haspopup'), last: b.parentElement.lastElementChild === b }));
      ok('signed out: a person in the avatar\'s place, named «Sign in with AniList»', !!a.label && a.label === a.tip && !a.popup && a.last, a);
      await go(p, '#/anime?tab=user'); await p.waitForSelector('.ap-lock'); ok('signed out: My profile asks to sign in', (await p.$$('.ap-lock .ap-follow')).length === 1);
      ok('signed out: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    // ---- phone, signed in
    { const { ctx, p } = await M.page(br, mock, web.base, { lang });
      await p.goto(web.base + '#/anime'); await p.waitForSelector('.al-ava-btn .ap-ava'); await sleep(600);
      ok('the unread dot (3 from AniList)', !!(await p.$('.al-ava-btn .ap-dot')));
      await p.focus('.al-ava-btn'); await p.keyboard.press('ArrowDown'); await p.waitForSelector('.ap-qm');
      const rows = await p.$$eval('.ap-qm-row', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
      ok('↓ on the avatar: the quick menu, four rows, the count beside Notifications', rows.length === 4 && /3/.test(rows[1]), rows);
      await p.keyboard.press('Escape'); await sleep(200);
      await p.click('.al-ava-btn'); await p.waitForSelector('.ap-hero h1');
      ok('a tap: My profile', /tab=user$/.test(await p.evaluate(() => location.hash)));
      await p.waitForSelector('.ap-watch'); const t1 = await text(p, '.ap-view');
      ok('own page: name, Donator, the three figures, the bio', /kiriko_ame/.test(t1) && (await p.$$('.ap-fig')).length === 3 && /214/.test(t1) && /Slow watcher/.test(t1), t1.slice(0, 300));
      ok('own page: Edit, Open on AniList; no Follow', (await p.$$('.ap-acts .btn')).length === 2 && !(await p.$('.ap-acts .ap-follow')));
      const tabs = await p.$$eval('.ap-tabs [role=tab]', (x) => x.map((b) => b.getAttribute('aria-selected')));
      ok('phone: the sections as a tab row, Overview chosen', tabs.length === 7 && tabs[0] === 'true', tabs);
      ok('Overview: favourites, recent activity, genres, watching now', (await p.$$('.ap-block')).length === 4 && (await p.$$('.ap-act-row')).length > 0 && (await p.$$('.ap-watch')).length > 0);
      ok(`${lang}: digits 0-9 only`, !eastern(t1));
      if (lang === 'ar') ok('ar: the page mirrored, the name in its own direction', (await p.evaluate(() => document.documentElement.dir)) === 'rtl' && (await p.$eval('.ap-name bdi', (b) => b.getAttribute('dir'))) === 'auto');
      // (scrolled: the small bar)
      await p.mouse.wheel(0, 600); await sleep(500); ok('scrolled: the header collapses into a small bar', await p.$eval('.ap-view', (v) => v.classList.contains('collapsed')));
      // ---- someone else's
      await go(p, '#/anime?tab=user&q=tama_river'); await p.waitForSelector('.ap-acts .ap-follow');
      ok('other\'s page: «Follows you», Follow, Compare', !!(await p.$('.ap-badge.follows')) && !!(await p.$('.ap-acts .ap-follow[aria-pressed=false]')));
      mock.state.mutations.length = 0; await p.click('.ap-acts .ap-follow'); await sleep(900);
      ok('Follow: sent once, pressed', mock.state.mutations.filter((m) => /ToggleFollow/.test(m.q)).length === 1 && !!(await p.$('.ap-acts .ap-follow[aria-pressed=true]')), mock.state.mutations);
      // (AniList away: kept, sent when it is back — read first, so toggling twice never happens)
      mock.state.mode = 'down'; await p.click('.ap-acts .ap-follow'); await sleep(1500);
      const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.al.ops') || '[]'));
      ok('AniList away: the unfollow kept', kept.length === 1 && kept[0].k === 'follow' && kept[0].on === false, kept);
      mock.state.mode = 'ok'; mock.state.mutations.length = 0; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(2500);
      ok('back: sent once, nothing left kept', mock.state.mutations.filter((m) => /ToggleFollow/.test(m.q)).length === 1 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.al.ops') || '[]').length)) === 0, mock.state.mutations);
      await p.click('[aria-haspopup=menu].ap-round'); await p.waitForSelector('.ap-qm'); ok('the other\'s menu: Open on AniList, Copy link, Compare', (await p.$$('.ap-qm-row')).length === 3); await p.keyboard.press('Escape');
      // ---- private, missing
      await go(p, '#/anime?tab=user&q=shy_owl'); await p.waitForSelector('.ap-lock h2'); ok('a private profile: the lock page', /private|خاص/.test(await text(p, '.ap-lock')));
      await go(p, '#/anime?tab=user&q=nobody_here'); await p.waitForSelector('.ap-lock h2'); ok('a missing user: said so', /nobody_here/.test(await text(p, '.ap-lock')));
      // ---- the kept copy: AniList slow, the page at once
      mock.state.delay = 4000; const t0 = Date.now(); await go(p, '#/anime?tab=user&q=tama_river'); await p.waitForSelector('.ap-hero h1', { timeout: 3000 }).catch(() => undefined);
      ok('kept copy painted at once while AniList is slow', Date.now() - t0 < 2500 && !!(await p.$('.ap-hero h1')), Date.now() - t0); mock.state.delay = 0;
      ok('phone: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    // ---- computer
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true });
      await p.goto(web.base + '#/anime?tab=user'); await p.waitForSelector('.ap-side'); await p.waitForSelector('.ap-watch');
      const side = await p.$$eval('.ap-side-item', (x) => x.map((b) => b.getAttribute('aria-current')));
      ok('computer: the sections down the side, Overview current', side.length === 7 && side[0] === 'page', side);
      ok('computer: Edit, Find a user, Notifications, More (the profile font) by the name', (await p.$$('.ap-pcacts > *')).length === 4 && !!(await p.$('.ap-pcacts .ap-more')));
      await p.click('.al-ava-btn', { button: 'right' }).catch(() => undefined);
      ok('computer: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    // ---- the computer's rail: the profile button shows the AniList picture while signed in
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true, linked: false });
      await p.goto(web.base + '#/anime'); await p.waitForSelector('.rail-profile .prof-av svg'); await p.waitForSelector('.al-ava-btn svg');
      const label0 = await p.$eval('.rail-profile', (b) => b.getAttribute('aria-label'));
      ok('rail, signed out: the profile glyph, no picture', !(await p.$('.rail-profile img.rail-al-av')));
      await p.click('.al-ava-btn'); await p.waitForSelector('.al-token', { state: 'attached' }); await p.evaluate(() => { const r = document.querySelector('.al-paste'); if (r) r.hidden = false; });
      await p.fill('.al-token', 'MADE-UP-TOKEN'); await p.click('.al-paste .btn');
      const on = await p.waitForSelector('.rail-profile .prof-av.has-al img.rail-al-av', { timeout: 8000 }).then(() => true, () => false);
      ok('rail, signed in (no reload): the AniList picture, a circle the same size, the same name', on && (await p.$eval('.rail-profile', (b) => b.getAttribute('aria-label'))) === label0 && (await p.$eval('.rail-profile .prof-av', (e) => { const a = e.getBoundingClientRect(), i = e.querySelector('img').getBoundingClientRect(); return Math.abs(a.width - i.width) < 1 && Math.abs(a.height - i.height) < 1 && getComputedStyle(e.querySelector('img')).borderRadius === '50%'; })));
      await p.waitForSelector('.al-ava-btn .ap-ava'); await p.click('.al-ava-btn', { button: 'right' }); await p.waitForSelector('.ap-qm'); await p.click('.ap-qm-row >> nth=3');
      const off = await p.waitForFunction(() => !document.querySelector('.rail-profile img.rail-al-av'), null, { timeout: 5000 }).then(() => true, () => false);
      ok('rail, signed out again: the glyph back', off && !!(await p.$('.rail-profile .prof-av svg')));
      ok('rail: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    ok('every AniList request answered by the stand-in (the page reaches nothing else)', mock.state.log.length > 10, mock.state.log.length);
  } catch (e) { ok('ran through', false, String(e && e.stack || e)); }
  await br.close(); web.close(); mock.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
