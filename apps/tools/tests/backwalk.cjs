// node tests/backwalk.cjs (English: the walk finds Settings' rows by their names) : the owner's recording of 0.27.0 — Back pressed again and again from one's AniList
// profile replayed every screen ever seen (tabs, sheets, the same page twice, scroll states) and went round. Here the
// same walk, Back taken two ways on a phone — the App plugin's event, and the WebView's own history step (what Android
// does when the page does not take the key) —, and a computer's keys: the open layer first, then up inside the tab,
// then the downloads once, then out; a page come back to scrolled as it was; Backspace deletes in a text field.
const { chromium } = require('playwright'); const path = require('node:path');
const M = require('./helpers/almock.cjs');
const lang = 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fakeAndroid = () => {
  window.__min = 0;
  // (No httpRequest: AniList asked by the page's own fetch, which the made-up AniList answers.)
  const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), httpRequest: undefined };
  // (`listen` false: the plugin's event is not taken — the WebView steps back through its own history, as it does then.)
  const App = { addListener: (ev, fn) => { if (ev === 'backButton' && window.__listen !== false) window.__back = fn; return { remove() {} }; }, minimizeApp: () => { window.__min++; }, exitApp: () => {} };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App }, PluginHeaders: [] };
};
(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  try {
    for (const how of ['key', 'webview']) {
      const { ctx, p } = await M.page(br, mock, web.base, { lang });
      await p.addInitScript(fakeAndroid); if (how === 'webview') await p.addInitScript(() => { window.__listen = false; });
      const L = (s) => `${how === 'key' ? 'Back key' : 'WebView history'}: ${s}`;
      const where = () => p.evaluate(() => ({ h: location.hash || '#/', sheets: document.querySelectorAll('.sheet').length, band: !!document.querySelector('.kset-rail-me:not([hidden])') && getComputedStyle(document.querySelector('.kset-rail')).display !== 'none', title: (document.querySelector('.view .topbar h1, .view .topbar .title') || {}).innerText || '' }));
      const press = async () => { await p.evaluate(() => (window.__back ? window.__back() : history.back())); await sleep(700); return where(); };
      const seen = [];
      await p.goto(web.base + '#/'); await sleep(1200); if (how === 'key') await p.waitForFunction(() => typeof window.__back === 'function', null, { timeout: 15000 }).catch(() => {});
      ok(L('the page takes the key only when asked to'), (await p.evaluate(() => typeof window.__back === 'function')) === (how === 'key'));
      // Anime, Season among its tabs, the list scrolled, then one's own profile from the avatar.
      await p.click('[data-dest="anime"]'); await p.waitForSelector('.al-ava-btn .ap-ava'); await sleep(800);
      const scrolled = await p.evaluate(() => { const b = document.querySelector('.view .body'); b.scrollTop = 400; return b.scrollTop; });
      await p.evaluate(() => document.querySelector('.al-ava-btn').click()); await p.waitForSelector('.ap-hero h1'); await sleep(400);
      ok(L('one\'s profile open'), /tab=user/.test((await where()).h));
      let s = await press(); seen.push(s);
      ok(L('Back on the profile: up to Anime (not the downloads, not another tab)'), s.h === '#/anime' && !s.sheets, s);
      await sleep(800); const back = await p.evaluate(() => document.querySelector('.view .body')?.scrollTop ?? 0);
      ok(L('Anime come back to scrolled as it was'), scrolled > 100 && Math.abs(back - scrolled) < 40, { scrolled, back });
      s = await press(); seen.push(s); ok(L('Back on Anime: the downloads'), s.h === '#/' && !s.sheets, s);
      // Settings: Account & setup, Profiles and library scrolled, Manage profiles' sheet.
      await p.evaluate(() => { location.hash = '#/settings'; }); await sleep(900);
      await p.getByText('Account & setup').first().click(); await sleep(500);
      await p.locator('button:visible', { hasText: 'Profiles and library' }).first().click(); await sleep(600);
      await p.evaluate(() => { const b = document.querySelector('.view .body'); if (b) b.scrollTop = 200; });
      await p.locator('button:visible', { hasText: 'Manage profiles' }).first().click(); await p.waitForSelector('.sheet'); await sleep(400);
      ok(L('Profiles and library with Manage profiles open'), /#\/settings\/library/.test((await where()).h) && (await where()).sheets === 1, await where());
      s = await press(); seen.push(s); ok(L('Back: the sheet closes, the page stays'), !s.sheets && /#\/settings\/library/.test(s.h), s);
      s = await press(); seen.push(s); ok(L('Back: up to the band, Account & setup'), s.h === '#/settings' && !s.sheets && /Account/.test(s.title), s);
      s = await press(); seen.push(s); ok(L('Back: Settings\' home'), s.h === '#/settings' && !s.sheets && !/Account/.test(s.title), s);
      s = await press(); seen.push(s); ok(L('Back on Settings\' home: the downloads'), s.h === '#/' && !s.sheets, s);
      s = await press(); seen.push(s);
      ok(L('Back on the downloads\' top: stays, a warning first'), s.h === '#/' && (await p.evaluate(() => window.__min)) === 0 && !!(await p.$('.toast')), s);
      s = await press(); ok(L('Back again: the app to the background'), s.h === '#/' && (await p.evaluate(() => window.__min)) === 1, s);
      ok(L('no sheet ever opened again, no page twice in a row'), seen.every((x, i) => !x.sheets && (i === 0 || JSON.stringify(x) !== JSON.stringify(seen[i - 1]) || x.h === '#/')), seen);
      ok(L('no page errors'), !p.errors.length, p.errors); await ctx.close();
    }
    // ---- a computer: Alt+←, Backspace, the mouse's back button, Esc, a text field.
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true });
      const h = () => p.evaluate(() => location.hash || '#/');
      await p.goto(web.base + '#/'); await sleep(1200);
      await p.evaluate(() => { location.hash = '#/anime'; }); await p.waitForSelector('.al-ava-btn'); await sleep(500);
      await p.evaluate(() => { location.hash = '#/anime?tab=user'; }); await p.waitForSelector('.ap-hero h1'); await sleep(300);
      await p.keyboard.press('Alt+ArrowLeft'); await sleep(500); ok('PC Alt+←: the profile up to Anime', (await h()) === '#/anime', await h());
      await p.keyboard.press('Alt+ArrowRight'); await sleep(500); ok('PC Alt+→: forward to the profile again', (await h()) === '#/anime?tab=user', await h());
      await p.click('body', { position: { x: 600, y: 300 } }).catch(() => undefined);
      await p.keyboard.press('Backspace'); await sleep(500); ok('PC Backspace: up to Anime', (await h()) === '#/anime', await h());
      await p.keyboard.press('Backspace'); await sleep(500); ok('PC Backspace on Anime: the downloads', (await h()) === '#/', await h());
      await p.keyboard.press('Backspace'); await sleep(400); ok('PC Backspace on the downloads: stays', (await h()) === '#/', await h());
      await p.evaluate(() => { location.hash = '#/anime'; }); await sleep(500); await p.evaluate(() => { location.hash = '#/anime?tab=user'; }); await p.waitForSelector('.ap-hero h1'); await sleep(300);
      await p.evaluate(() => { window.dispatchEvent(new MouseEvent('mousedown', { button: 3, bubbles: true })); window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true })); }); await sleep(500);
      ok('PC mouse back button: up to Anime', (await h()) === '#/anime', await h());
      await p.evaluate(() => history.back()); await sleep(600); ok('PC the shell\'s / browser\'s own Back: the same Back (Anime → downloads)', (await h()) === '#/', await h());
      // Esc: what is open only; a text field: Backspace deletes there and goes nowhere.
      await p.evaluate(() => { location.hash = '#/settings/library'; }); await sleep(900);
      await p.locator('.view .body button:visible', { hasText: 'Manage profiles' }).first().click(); await p.waitForSelector('.sheet'); await sleep(300);
      await p.keyboard.press('Escape'); await sleep(400); ok('PC Esc: the sheet closes, the page stays', !(await p.$('.sheet')) && (await h()) === '#/settings/library', await h());
      await p.keyboard.press('Escape'); await sleep(300); ok('PC Esc with nothing open: stays', (await h()) === '#/settings/library', await h());
      const field = p.locator('.kset-search input, input[type=search]').first(); await field.click(); await field.type('abc'); await p.keyboard.press('Backspace'); await sleep(400);
      ok('PC Backspace in a text field: deletes a letter, stays', (await field.inputValue()) === 'ab' && (await h()) === '#/settings/library', { v: await field.inputValue(), h: await h() });
      ok('PC no page errors', !p.errors.length, p.errors); await ctx.close(); }
  } catch (e) { fails++; console.log('FAIL', e.stack || e); }
  await br.close(); mock.close?.(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
