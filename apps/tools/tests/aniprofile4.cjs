// node tests/aniprofile4.cjs [en|ar] : AniList profiles, stage 4 — activity, social and Find a user against the made-up
// AniList of tests/helpers/almock.cjs: the composer on one's own page only (a post sent once; kept while AniList is away
// and sent when it is back), the scopes This user / Following / Global, a like and a reply sent, a spoiler hidden until
// tapped; Following / Followers with counts (tabs on a phone, two columns on a computer), Follow from a row; Find a user
// (a page on a phone, a dialog on a computer) with results and «Recently viewed»; the reviews opening on AniList.
const { chromium } = require('playwright'); const path = require('node:path');
const M = require('./helpers/almock.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  // (A follower with a long name and no space — 20 characters, AniList's longest —, not followed back: it must not run over its Follow button.)
  M.USERS[9100] = { id: 9100, name: 'Wwwwwwwwwwwwwwwwwwww', about: '', donatorTier: 0, isFollowing: false, isFollower: true, scoreFormat: 'POINT_10', count: 12, seed: 1 };
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  const muts = (re) => mock.state.mutations.filter((m) => re.test(m.q)).length;
  try {
    { const { ctx, p } = await M.page(br, mock, web.base, { lang });
      await p.goto(web.base + '#/anime?tab=user&q=~activity'); await p.waitForSelector('.apa-card');
      ok('own page: the composer', !!(await p.$('.apa-compose textarea')));
      ok('scopes: This user / Following / Global', (await p.$$('.apa-scopes .chip')).length === 3);
      const sp = await p.$('.apa-spoiler'); ok('a spoiler hidden', !!sp && !/last two episodes/.test(await p.$eval('.apa-feed', (e) => e.innerText)));
      await sp.click(); await sleep(100); ok('tapped: shown', /last two episodes/.test(await p.$eval('.apa-feed', (e) => e.innerText)));
      await p.fill('.apa-compose textarea', 'A made-up post'); await p.click('.apa-compose .btn'); await sleep(1200);
      ok('Post: sent once, shown in the feed', mock.state.posts.length === 1 && /A made-up post/.test(await p.$eval('.apa-feed', (e) => e.innerText)), mock.state.posts);
      await ctx.setOffline(true); mock.state.mode = 'down'; await p.fill('.apa-compose textarea', 'Kept post'); await p.click('.apa-compose .btn'); await sleep(1800);
      const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.al.ops') || '[]'));
      ok('offline: the post kept, shown', kept.length === 1 && kept[0].k === 'post' && /Kept post/.test(await p.$eval('.apa-feed', (e) => e.innerText)), kept);
      mock.state.mode = 'ok'; await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(2500);
      ok('back online: the kept post sent, once', mock.state.posts.length === 2 && mock.state.posts[1].text === 'Kept post', mock.state.posts);
      // (like, reply)
      mock.state.mutations.length = 0; const lk = await p.$('.apa-card .apa-like[aria-pressed=false]'); await lk.click(); await sleep(900);
      ok('like: sent, pressed', muts(/ToggleLikeV2/) === 1 && (await lk.getAttribute('aria-pressed')) === 'true');
      await p.click('.apa-card .apa-bar > button:last-child'); await p.fill('.apa-write input', 'A made-up reply'); await p.press('.apa-write input', 'Enter'); await sleep(900);
      ok('reply: sent, shown', mock.state.replies.length === 1 && /A made-up reply/.test(await p.$eval('.apa-feed', (e) => e.innerText)));
      mock.state.actPages = 3; await p.click('.apa-scopes .chip >> nth=2'); await p.waitForFunction(() => /tama_river|hoshi_note|orbit_cat/.test(document.querySelector('.apa-feed')?.innerText || ''));
      ok('Global: others\' activity', true);
      // (Load more, AniList away for a moment: the next try asks for the same page, none left out.)
      await p.waitForSelector('.apa-more:not([hidden])', { timeout: 60000 });
      mock.state.mode = 'down'; await p.click('.apa-more'); await p.waitForFunction(() => document.querySelector('.apa-more')?.hasAttribute('disabled') === false, null, { timeout: 60000 }); mock.state.mode = 'ok';
      for (const n of [2, 3]) { await p.click('.apa-more'); await p.waitForFunction((k) => new RegExp(`A post of page ${k}`).test(document.querySelector('.apa-feed').innerText), n, { timeout: 20000 }).catch(() => undefined); }
      const got = await p.$eval('.apa-feed', (e) => [2, 3].filter((k) => e.innerText.includes(`A post of page ${k}`))); ok('Load more after a failure: the page that failed is asked again', got.join() === '2,3', got); mock.state.actPages = 1;
      // ---- social
      await p.click('.ap-tab[data-sec=social]'); await p.waitForSelector('.ap-user-row');
      const tabs = await p.$$eval('.aps-tabs .chip', (x) => x.map((b) => b.innerText.replace(/\s+/g, ' ')));
      ok('phone: Following / Followers with counts', tabs.length === 2 && tabs.every((x) => /\d/.test(x)), tabs);
      await p.click('.aps-tabs .chip >> nth=1'); await sleep(200); ok('Followers: «Follows you»', (await p.$$('.ap-user-row .ap-badge.follows')).length > 0);
      const counts = async () => (await p.$$eval('.aps-tabs .apl-n', (x) => x.map((n) => Number(n.innerText.replace(/\D/g, '')))));
      const pressed = async (name) => p.$$eval('.ap-user-row', (x, n) => x.filter((r) => r.querySelector('.who b')?.innerText === n).map((r) => r.querySelector('.ap-follow')?.getAttribute('aria-pressed')), name);
      // (a long name stops short of its button; the end of the list can be scrolled clear of the bottom bar)
      const clash = await p.$$eval('.ap-user-row', (x) => x.filter((r) => { const n = r.querySelector('.who b').getBoundingClientRect(); const b = r.querySelector('.ap-follow')?.getBoundingClientRect(); return b && n.right > b.left + 1 && n.left < b.right - 1; }).map((r) => r.innerText));
      ok('a long name never runs over the Follow button', !clash.length, clash);
      await p.evaluate(() => { document.querySelector('.ap-view > .body').scrollTop = 1e6; }); await sleep(300);
      const ends = await p.evaluate(() => { const rows = [...document.querySelectorAll('.ap-user-row')]; return [rows[rows.length - 1].getBoundingClientRect().bottom, document.querySelector('.bottom-nav').getBoundingClientRect().top]; });
      ok('the last row scrolls clear of the bottom bar', ends[0] <= ends[1], ends);
      const c0 = await counts();
      mock.state.mutations.length = 0; const fb = await p.$('.ap-user-row .ap-follow[aria-pressed=false]'); const who = await fb.evaluate((b) => b.closest('.ap-user-row').querySelector('.who b').innerText); await fb.click(); await sleep(900); ok('Follow from a row: sent', muts(/ToggleFollow/) === 1);
      ok('own page: the Following count goes up by one', (await counts())[0] === c0[0] + 1, [c0, await counts()]);
      await p.click('.aps-tabs .chip >> nth=0'); await sleep(200); ok('the one followed is in Following, as Following', (await pressed(who)).join() === 'true', [who, await pressed(who)]);
      // (someone in both lists, unfollowed in Following: the Followers row says Follow too)
      await p.$$eval('.ap-user-row', (x) => x.find((r) => r.querySelector('.who b')?.innerText === 'hoshi_note').querySelector('.ap-follow').click()); await sleep(900);
      await p.click('.aps-tabs .chip >> nth=1'); await sleep(200);
      ok('unfollowed in one list: the other list follows', (await pressed('hoshi_note')).join() === 'false' && (await counts())[0] === c0[0], [await pressed('hoshi_note'), await counts()]);
      await p.$$eval('.ap-user-row', (x) => x.find((r) => r.querySelector('.who b')?.innerText === 'hoshi_note').querySelector('.ap-follow').click()); await sleep(900);
      // ---- someone else's activity: no composer
      await p.goto(web.base + '#/anime?tab=user&q=tama_river~activity'); await p.waitForSelector('.apa-card'); ok('someone else\'s page: no composer', !(await p.$('.apa-compose')));
      // ---- find a user (phone: a page)
      await p.goto(web.base + '#/anime?tab=finduser'); await p.waitForSelector('.apu-search input'); await p.fill('.apu-search input', 'ri'); await p.waitForSelector('.apu .ap-user-row');
      const found = await p.$$eval('.apu .ap-user-row', (x) => x.map((r) => r.innerText));
      ok('Find a user: results, and the users viewed lately', found.some((x) => /tama_river/.test(x)) && /tama_river/.test(found.join(' ')), found);
      await p.goto(web.base + '#/anime?tab=user&q=tama_river~reviews'); await p.waitForSelector('.apr-row'); ok('reviews: listed', (await p.$$('.apr-row')).length === 2);
      const tr = await p.$eval('.ap-tab[data-sec=reviews]', (b) => { const r = b.getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
      ok('opened straight on Reviews: its tab in sight in the strip', tr[0] >= 0 && tr[1] <= tr[2], tr);
      ok(`${lang}: digits 0-9`, !/[٠-٩]/.test(await p.$eval('.ap-view', (e) => e.innerText)));
      ok('phone: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true });
      await p.goto(web.base + '#/anime?tab=user&q=~social'); await p.waitForSelector('.ap-soc-cols'); ok('computer: two columns', (await p.$$('.ap-soc-cols > section')).length === 2);
      // (followed from the Followers column: the same person joins the Following column beside it, the count and the rows in step)
      const col = (i) => p.$$eval(`.ap-soc-cols > section:nth-child(${i}) .ap-user-row .who b`, (x) => x.map((n) => n.innerText));
      const f0 = await col(1); const fb2 = await p.$('.ap-soc-cols > section:nth-child(2) .ap-follow[aria-pressed=false]'); const who2 = await fb2.evaluate((b) => b.closest('.ap-user-row').querySelector('.who b').innerText); await fb2.click(); await sleep(900);
      const f1 = await col(1); ok('computer: followed from Followers joins the Following column', !f0.includes(who2) && f1.includes(who2) && f1.length === f0.length + 1 && Number((await p.$eval('.aps-tabs [data-n=following]', (n) => n.innerText)).replace(/\D/g, '')) === f1.length, [who2, f0, f1]);
      await p.click('.ap-side-item[data-sec=activity]'); await p.waitForSelector('.apa-card'); ok('computer: the favourites side card', !!(await p.$('.apa-side')));
      await p.click('.ap-pcacts .ap-round.flat >> nth=0'); await p.waitForSelector('.sheet.ap-find .apu-search'); ok('computer: Find a user is a dialog', true);
      ok('computer: no page errors', !p.errors.length, p.errors); await ctx.close(); }
  } catch (e) { ok('ran through', false, String(e && e.stack || e)); }
  await br.close(); web.close(); mock.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
