// node tests/onboard.cjs [--shots <dir>]: the first start's setup in steps (src/ui/onboard.ts) in the built app (dist/),
// phone (390) and computer (1258) web pages, made-up titles only (tests/homefix.cjs answers every request):
//   a fresh profile → the setup at the first start: welcome (the language: Arabic lays the page right to left at once;
//   the look), the home («Simple» → no hero, compact rows in the profile's layout), subtitles and audio (the subtitle list
//   is Settings' own; audio languages kept in the order tapped; «Original language first» a switch), genres (five at
//   most: a sixth waits), the summary, «Start» → gone for good; the app closed half-way → shown again; Escape and the
//   close button end it; an install in use before (settings stored) never sees it; never under a test driver;
//   phone tap targets 48 px; Settings → TV & Movies carries «Home layout» and «Genres you like»;
//   Android (the plugin faked): one more step after the welcome, the phone's videos — access asked (the system's answer
//   said in place, granted or refused), «Continue without», its line in the summary, en and ar, upright and turned —;
//   none on the web or a computer; a phone in use before (a player's memory, no settings stored) never sees the setup.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const at = args.indexOf('--shots'); const SHOTS = at >= 0 ? args[at + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

async function page(br, base, o) {
  // (The language from the device's own — a fresh install has no «kr.lang»: one stored is a mark of an install in use.)
  const locale = o.lang === 'ar' ? 'ar' : 'en-US';
  const ctx = await br.newContext(o.pc ? { viewport: { width: 1258, height: 820 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark', locale } : { viewport: o.vp || { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark', locale });
  await F.routes(ctx, {});
  await ctx.addInitScript((o) => {
    if (!o.driver) Object.defineProperty(navigator, 'webdriver', { get: () => false });
    if (o.android) {
      // (The phone's plugin: the system's window answered 300 ms after it is asked — granted, or refused with o.deny —,
      // the call answered then, as KtPlugin's permission callback does. o.early: an older plugin that answered at once,
      // before the window closed; o.hang: one that never answers. window.__grant(): access given outside the setup.)
      window.__calls = []; let granted = false; window.__grant = () => { granted = true; };
      const api = { addListener: () => ({ remove() {} }), mediaAccess: async (a) => {
        if (!a.ask) return { granted };
        window.__calls.push('ask');
        if (o.hang) return new Promise(() => undefined);
        if (o.early) { setTimeout(() => { if (!o.deny) granted = true; }, 300); return { granted }; }
        await new Promise((r) => setTimeout(r, 300)); if (!o.deny) granted = true; return { granted };
      } };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => ({ remove() {} }), minimizeApp: () => {}, exitApp: () => {} } } };
    }
    if (!sessionStorage.getItem('primed')) { sessionStorage.setItem('primed', '1'); if (o.langSaved) localStorage.setItem('kr.lang', o.langSaved); if (o.checked) localStorage.setItem('kt.update.lastCheck', String(Date.now())); if (o.used) localStorage.setItem('kt.settings', JSON.stringify({ uiMode: 'dark' })); if (o.state) localStorage.setItem('kt.onboard', o.state); if (o.memory) localStorage.setItem('kt.player.memory', '{}'); }
  }, o);
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto(base); return { ctx, p };
}
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(450); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const step = (p) => p.$eval('.ob-card', (e) => e.dataset.step);
const next = async (p) => { await p.click('.ob-next'); await p.waitForTimeout(320); };
const small = (p) => p.evaluate(() => [...document.querySelectorAll('.onboard button, .onboard input[role=switch]')].filter((b) => b.offsetParent && !b.closest('.kt-sublang-row')).map((b) => { const r = (b.closest('label') ?? b).getBoundingClientRect(); return { c: b.className, w: Math.round(r.width), h: Math.round(r.height) }; }).filter((r) => r.h < 48 || r.w < 44));

(async () => {
  const web = F.serve(); await new Promise((r) => web.listening ? r() : web.on('listening', r)); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const pc of [false, true]) {
    const tag = pc ? 'pc' : 'phone'; const { ctx, p } = await page(br, base, { pc });
    await p.waitForSelector('.onboard .ob-card');
    ok(`${tag}: a fresh profile → the setup at the first start, on its welcome step`, (await step(p)) === 'welcome' && await p.isVisible('.ob-next'));
    ok(`${tag}: the open setup is remembered (a restart mid-way shows it again)`, (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'open');
    if (!pc) ok(`${tag}: every button 48 px tall at least`, (await small(p)).length === 0, await small(p));
    if (!pc) ok(`${tag}: the whole screen, nothing wider than it`, await p.evaluate(() => { const r = document.querySelector('.ob-card').getBoundingClientRect(); return r.width === innerWidth && document.documentElement.scrollWidth <= innerWidth; }));
    await shot(p, `onboard-welcome-${tag}-en`);
    // the language: Arabic at once, then back
    await p.click('.ob-langs .ob-radio[data-v="ar"]'); await p.waitForFunction(() => document.documentElement.dir === 'rtl');
    ok(`${tag}: Arabic chosen → the setup in Arabic, right to left, at once`, /مرحبًا/.test(await p.textContent('.ob-card')) && await p.evaluate(() => { const c = document.querySelector('.ob-close').getBoundingClientRect(); return c.left < innerWidth / 2; }));
    if (!pc) await shot(p, 'onboard-welcome-phone-ar');
    await p.click('.ob-langs .ob-radio[data-v="en"]'); await p.waitForFunction(() => document.documentElement.dir === 'ltr');
    await p.click('.ob-radios:not(.ob-langs) .ob-radio[data-v="light"]'); await p.waitForTimeout(150);
    ok(`${tag}: the look chosen is kept in the settings`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings') || '{}').uiMode === 'light'));
    await p.click('.ob-radios:not(.ob-langs) .ob-radio[data-v="dark"]'); await p.waitForTimeout(150);
    // the home
    await next(p); ok(`${tag}: step 2: the home layout, «Featured» chosen by default`, (await step(p)) === 'layout' && (await p.getAttribute('.ob-layouts .ob-radio[data-v="featured"]', 'aria-checked')) === 'true');
    await p.click('.ob-layouts .ob-radio[data-v="simple"]');
    const lay = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.home.layout') || '{}'));
    ok(`${tag}: «Simple» → no hero, compact rows in the profile's home layout`, lay.hero === false && lay.density === 'compact' && (await p.getAttribute('.ob-layouts .ob-radio[data-v="simple"]', 'aria-checked')) === 'true', lay);
    await shot(p, `onboard-layout-${tag}-en`);
    if (!pc) { await p.click('.ob-back'); await p.click('.ob-langs .ob-radio[data-v="ar"]'); await p.waitForFunction(() => document.documentElement.dir === 'rtl'); await next(p); await shot(p, 'onboard-layout-phone-ar'); await p.click('.ob-back'); await p.click('.ob-langs .ob-radio[data-v="en"]'); await p.waitForFunction(() => document.documentElement.dir === 'ltr'); await next(p); await p.click('.ob-layouts .ob-radio[data-v="simple"]'); }
    // subtitles and audio
    await next(p); ok(`${tag}: step 3: subtitles and audio, with Settings' own subtitle list (Arabic, English by default)`, (await step(p)) === 'subs' && (await p.$$eval('.onboard .kt-sublang-name', (e) => e.map((x) => x.dataset.lang).join())) === 'ar,en');
    await p.click('.ob-audio .ob-chip[data-lang="ja"]'); await p.click('.ob-audio .ob-chip[data-lang="en"]');
    ok(`${tag}: audio languages kept in the order tapped, numbered`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player') || '{}').audioLangs?.join())) === 'ja,en' && (await p.textContent('.ob-audio .ob-chip[data-lang="en"] .ob-num')) === '2');
    ok(`${tag}: «Original language first» is a switch`, (await p.getAttribute('.ob-orig input', 'role')) === 'switch');
    await p.click('.ob-orig input'); ok(`${tag}: … turned on, kept`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player') || '{}').audioOriginal === true));
    if (!pc) ok(`${tag}: step 3: every button 48 px tall at least`, (await small(p)).length === 0, await small(p));
    await shot(p, `onboard-subs-${tag}-en`);
    // genres
    await next(p); ok(`${tag}: step 4: genres, «Skip for now» offered`, (await step(p)) === 'taste' && await p.isVisible('.ob-skip'));
    for (const g of ['Drama', 'Mystery', 'Sci-Fi', 'Comedy', 'Thriller']) await p.click(`.ob-genres .ob-chip[data-genre="${g}"]`);
    ok(`${tag}: five picked → kept per profile; the others wait`, (await p.evaluate(() => localStorage.getItem('kt.taste.genres'))) === JSON.stringify(['Drama', 'Mystery', 'Sci-Fi', 'Comedy', 'Thriller']) && await p.$eval('.ob-genres .ob-chip[data-genre="War"]', (b) => b.disabled));
    await p.click('.ob-genres .ob-chip[data-genre="Comedy"]'); ok(`${tag}: one let go → another can be picked`, !(await p.$eval('.ob-genres .ob-chip[data-genre="War"]', (b) => b.disabled)));
    await shot(p, `onboard-taste-${tag}-en`);
    // the summary
    await next(p); const sum = await p.textContent('.ob-sum');
    ok(`${tag}: the last step sums up what was chosen`, (await step(p)) === 'done' && /Simple/.test(sum) && /Japanese/.test(sum) && /Drama/.test(sum) && /Sci-Fi/.test(sum), sum);
    await shot(p, `onboard-done-${tag}-en`);
    await p.click('.ob-start'); await p.waitForTimeout(400);
    ok(`${tag}: «Start» closes it for good`, !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done');
    await p.reload(); await p.waitForTimeout(1500); ok(`${tag}: not shown at the next start`, !(await p.$('.onboard')));
    if (!pc) {
      // Settings → TV & Movies: the home and the genres can be changed there (the TV add-on installed)
      await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); s.addons = [...new Set([...(s.addons || []), 'tv'])]; localStorage.setItem('kt.settings', JSON.stringify(s)); });
      await p.goto(`${base}#/settings/tv`); await p.reload(); await p.waitForSelector('#tv .tv-taste');
      ok(`${tag}: Settings → TV & Movies: «Home layout» shows «Simple», the genres picked are on`, /Simple/.test(await p.textContent('#tv')) && (await p.$$eval('#tv .tv-taste .chip.on', (c) => c.map((x) => x.dataset.genre).join())) === 'Drama,Mystery,Sci-Fi,Thriller');
      if (SHOTS) { await p.evaluate(() => document.querySelector('#tv .tv-taste')?.scrollIntoView({ block: 'center' })); await shot(p, 'settings-tv-phone-en'); }
      await p.click('#tv .tv-taste .chip[data-genre="Drama"]'); ok(`${tag}: … a genre let go there`, !(await p.evaluate(() => localStorage.getItem('kt.taste.genres'))).includes('Drama'));
    }
    ok(`${tag}: no page errors`, p.errs.length === 0, p.errs); await ctx.close();
  }
  // half-way: shown again; Escape ends it; the close button ends it
  {
    const { ctx, p } = await page(br, base, { used: true, state: 'open' }); await p.waitForSelector('.onboard .ob-card');
    ok('the app closed half-way → shown again at the next start', true);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    ok('Escape ends it for good', !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done'); await ctx.close();
  }
  {
    const { ctx, p } = await page(br, base, {}); await p.waitForSelector('.onboard .ob-card'); await p.click('.ob-close'); await p.waitForTimeout(400);
    ok('the close button ends it for good', !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done'); await ctx.close();
  }
  // the dots go to their step (Harbor's Dots onJump); Settings → About replays the setup; a narrow Arabic phone's foot fits
  {
    const { ctx, p } = await page(br, base, { lang: 'ar' }); await p.setViewportSize({ width: 320, height: 640 }); await p.waitForSelector('.onboard .ob-card');
    const pips = await p.$$('.ob-pipb'); ok('the dots: one per counted step, each a button named for its step', pips.length === 4 && /[2٢]/.test(await pips[1].getAttribute('aria-label') || ''));
    await pips[2].click(); await p.waitForTimeout(320); ok('a dot → its step', (await step(p)) === 'subs' && (await p.$eval('.ob-pipb[aria-current="step"]', (b) => [...b.parentNode.children].indexOf(b))) === 2);
    const pr = await p.evaluate(() => [...document.querySelectorAll('.ob-pipb')].map((b) => b.getBoundingClientRect().left)); ok('Arabic: the dots run right to left', pr[0] > pr[3], pr);
    const over = await p.evaluate(() => { const f = document.querySelector('.ob-foot').getBoundingClientRect(); return [...document.querySelectorAll('.ob-foot button')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < f.left - 1 || r.right > f.right + 1 || r.height < 48; }).map((b) => b.className); });
    ok('Arabic, 320 px: the foot\'s buttons fit, 48 px tall', over.length === 0, over);
    const wide = await p.evaluate(() => document.querySelector('.ob-body').scrollWidth - document.querySelector('.ob-body').clientWidth); ok('Arabic, 320 px: nothing wider than the screen', wide <= 1, wide);
    if (SHOTS) { await shot(p, 'onboard-subs-phone320-ar'); await next(p); await shot(p, 'onboard-taste-phone320-ar'); await next(p); await shot(p, 'onboard-done-phone320-ar'); }
    await p.click('.ob-close'); await p.waitForTimeout(400);
    await p.goto(`${base}#/settings/about`); await p.reload(); await p.waitForSelector('.ob-replay'); await p.click('.ob-replay'); await p.waitForSelector('.onboard .ob-card');
    ok('Settings → About: «Replay setup» shows it again from its welcome', (await step(p)) === 'welcome');
    ok('no page errors (dots, replay)', p.errs.length === 0, p.errs); await ctx.close();
  }
  // Android: the phone's videos, a step of the setup (en, then ar; upright, then turned)
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await page(br, base, { android: true, lang }); await p.waitForSelector('.onboard .ob-card');
    const tag = `android ${lang}`;
    ok(`${tag}: the setup starts at its welcome, five counted steps`, (await step(p)) === 'welcome' && (await p.$$('.ob-pipb')).length === 5);
    await next(p); ok(`${tag}: step 2: the phone's videos, access not yet asked`, (await step(p)) === 'access' && await p.isVisible('.ob-grant') && await p.isVisible('.ob-skip') && !(await p.evaluate(() => window.__calls.includes('ask'))));
    ok(`${tag}: its kicker says step 2 of 5`, /[2٢]/.test(await p.textContent('.ob-kicker')) && /[5٥]/.test(await p.textContent('.ob-kicker')));
    ok(`${tag}: in the language chosen, the page's direction its own`, (await p.evaluate(() => document.documentElement.dir)) === (lang === 'ar' ? 'rtl' : 'ltr') && (lang === 'ar' ? /فيديوهاتك/ : /Your videos/).test(await p.textContent('.ob-card')));
    ok(`${tag}: every button 48 px tall at least`, (await small(p)).length === 0, await small(p));
    const card = await p.evaluate(() => { const b = document.querySelector('.ob-access-box'); const ic = b.querySelector('.ob-access-ic svg'); const w = b.querySelector('.ob-access-what'); return { ic: !!ic, what: w?.querySelector('b')?.textContent, why: w?.querySelector('small')?.textContent, side: ic && w ? Math.abs(ic.getBoundingClientRect().top - w.getBoundingClientRect().top) < 40 : false }; });
    ok(`${tag}: the access box reads as a card: an icon beside what is asked and why, the button under them`, card.ic && card.side && (lang === 'ar' ? /فيديوهات الهاتف/ : /phone's videos/).test(card.what || '') && (card.why || '').length > 20, card);
    await shot(p, `onboard-access-phone-${lang}`);
    await p.click('.ob-grant'); await p.waitForSelector('.ob-access-badge.ok', { timeout: 8000 });
    ok(`${tag}: «Allow access» asks the system; granted → said in place, the button gone, «Continue without» too`, await p.evaluate(() => window.__calls.includes('ask')) && !(await p.$('.ob-grant')) && !(await p.$('.ob-skip')) && (lang === 'ar' ? /تم السماح/ : /Allowed/).test(await p.textContent('.ob-access-state')));
    await shot(p, `onboard-access-granted-phone-${lang}`);
    await next(p); ok(`${tag}: then the home layout`, (await step(p)) === 'layout');
    for (let i = 0; i < 3; i++) await next(p);
    const sum = await p.textContent('.ob-sum'); ok(`${tag}: the summary says the videos are allowed`, (await step(p)) === 'done' && (lang === 'ar' ? /فيديوهاتك\s*مسموح/ : /Your videos\s*Allowed/).test(sum), sum);
    if (lang === 'ar') await shot(p, 'onboard-done-android-ar');
    await p.click('.ob-start'); await p.waitForTimeout(400); await p.reload(); await p.waitForTimeout(1500);
    ok(`${tag}: done once: not shown at the next start`, !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done');
    ok(`${tag}: no page errors`, p.errs.length === 0, p.errs); await ctx.close();
  }
  {
    const { ctx, p } = await page(br, base, { android: true, deny: true, lang: 'ar', vp: { width: 844, height: 390 } }); await p.waitForSelector('.onboard .ob-card'); await next(p);
    await p.click('.ob-grant'); const t0 = Date.now(); await p.waitForSelector('.ob-access-box[data-access="denied"]', { timeout: 3000 }).catch(() => undefined);
    ok('android, refused: said as soon as the system\'s window answers (not «Checking…» for a minute)', await p.$('.ob-access-box[data-access="denied"]') !== null && Date.now() - t0 < 2500, await p.textContent('.ob-access-box'));
    ok('android, refused: said in place, «Allow access» offered again, «Continue without» kept', /غير مسموح/.test(await p.textContent('.ob-access-state')) && await p.isVisible('.ob-grant') && await p.isVisible('.ob-skip'));
    ok('android, refused: asked once only (no asking again by itself)', (await p.evaluate(() => window.__calls.length)) === 1);
    const pad = await p.$eval('.ob-foot', (f) => getComputedStyle(f).paddingTop);
    ok('android, a short screen in Arabic: the foot\'s short padding (8 px) is not lost to a right-to-left rule', pad === '8px', pad);
    const over = await p.evaluate(() => [...document.querySelectorAll('.ob-access-box button, .ob-foot button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 48 || r.left < -1 || r.right > innerWidth + 1; }).map((b) => b.className));
    ok('android, phone turned, Arabic: the step\'s buttons fit, 48 px tall', over.length === 0, over);
    await shot(p, 'onboard-access-denied-phone-turned-ar');
    await p.click('.ob-skip'); await p.waitForTimeout(320); ok('android: «Continue without» → the home layout', (await step(p)) === 'layout');
    ok('android, refused: no page errors', p.errs.length === 0, p.errs); await ctx.close();
  }
  // Android: an older plugin that answered before the system's window closed, and one that never answers — the step
  // looks again when the app is in front again (focus, visibility, resume), and is never left on «Checking…».
  {
    const { ctx, p } = await page(br, base, { android: true, early: true }); await p.waitForSelector('.onboard .ob-card'); await next(p);
    await p.click('.ob-grant'); await p.waitForSelector('.ob-access-box[data-access="denied"]', { timeout: 3000 });
    ok('android, an early answer: refused for now, «Allow access» and «Continue without» there', await p.isVisible('.ob-grant') && await p.isVisible('.ob-skip'));
    await p.waitForTimeout(400); await p.evaluate(() => window.dispatchEvent(new Event('focus')));
    await p.waitForSelector('.ob-access-box[data-access="granted"]', { timeout: 3000 }).catch(() => undefined);
    ok('android, an early answer: the app in front again → looked at again, granted said in place', !!(await p.$('.ob-access-box[data-access="granted"]')) && !(await p.$('.ob-grant')));
    ok('android, an early answer: no page errors', p.errs.length === 0, p.errs); await ctx.close();
  }
  {
    const { ctx, p } = await page(br, base, { android: true, hang: true }); await p.waitForSelector('.onboard .ob-card'); await next(p);
    await p.click('.ob-grant'); await p.waitForTimeout(300);
    ok('android, no answer: «Checking…» while the system\'s window is up', (await p.getAttribute('.ob-access-box', 'data-access')) === 'busy');
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForSelector('.ob-access-box[data-access="denied"]', { timeout: 3000 }).catch(() => undefined);
    ok('android, no answer: back in front → looked at again: not allowed, «Allow access» and «Continue without» again', (await p.getAttribute('.ob-access-box', 'data-access')) === 'denied' && await p.isVisible('.ob-grant') && await p.isVisible('.ob-skip'));
    await p.evaluate(() => window.__grant()); await p.evaluate(() => document.dispatchEvent(new Event('resume'))); await p.waitForSelector('.ob-access-box[data-access="granted"]', { timeout: 3000 }).catch(() => undefined);
    ok('android: access given in the phone\'s settings meanwhile → said when the app resumes', (await p.getAttribute('.ob-access-box', 'data-access')) === 'granted');
    ok('android, no answer: no page errors', p.errs.length === 0, p.errs); await ctx.close();
  }
  // installs in use before the setup existed, with no settings stored: a language chosen, an update check made
  // (Android and the web alike), a player's memory (the web too)
  for (const [what, o] of [['a language chosen', { langSaved: 'en' }], ['an update check made', { checked: true }], ['a player\'s memory', { memory: true }]]) {
    for (const android of [false, true]) {
      if (android && o.memory) continue; // (the Android case below)
      const { ctx, p } = await page(br, base, { ...o, android }); await p.waitForTimeout(2000);
      ok(`${android ? 'android' : 'web'}: an install in use before (${what}, no settings stored) never sees it, marked done`, !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done'); await ctx.close();
    }
  }
  {
    const { ctx, p } = await page(br, base, { android: true, memory: true }); await p.waitForTimeout(2000);
    ok('android: a phone in use before (a player\'s memory, no settings stored) never sees it, and it is marked done', !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done'); await ctx.close();
  }
  // an install in use before the setup existed; a test driver
  {
    const { ctx, p } = await page(br, base, { used: true }); await p.waitForTimeout(2000);
    ok('an install already in use (settings stored) never sees it, and it is marked done', !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === 'done'); await ctx.close();
  }
  {
    const { ctx, p } = await page(br, base, { driver: true }); await p.waitForTimeout(2000);
    ok('never under a test driver (nor marked done)', !(await p.$('.onboard')) && (await p.evaluate(() => localStorage.getItem('kt.onboard'))) === null); await ctx.close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
