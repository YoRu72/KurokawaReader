// node tests/p14walk.cjs [en|ar] [--shots <dir>] : the title page extras and the computer's home extras walked in the app
// (dist/), with made-up titles and fakes only:
//   title page (computer 1280, phone 412 and 360) — the neutral «Rating 7.4» chip (no site's name anywhere on the page), the
//   advisory line, the episodes' ratings, the tools row (three equal-width buttons on one line, targets 40/48 px): the rating grid sheet
//   (opaque, contrast, nothing through it, teal cells) and the random episode (unwatched first); the alert switch (kept per
//   profile, the permission asked when it is first turned on; what it tells: episodes / a new season); Settings →
//   Notifications: «Send a test notification», the list of alerts (badge, picture, remove, open) and Discord / Telegram
//   (entries checked, «Send a test» to a stub);
//   computer home — «Browse by genre» chips open Browse on the genre, «Picked for you» hidden until history, then shown
//   (seen titles left out), the spotlight switch in the layout editor turns the hero's dots off and on.
// Dark theme; shots only with --shots, names P14-*.png, taken after the opening animations; no native dialog.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, `P14-${name}.png`) }); };
const DC = require('./dialogcheck.cjs');
const surface = (p, tag, sel, what) => DC.surface(p, ok, tag, sel, what, { wait: 700 });
const NOW = Date.now(); const DAY = 86400e3; const iso = (d) => new Date(NOW + d * DAY).toISOString();
const vid = (s, e, r, d = -100) => ({ id: `tt3000001:${s}:${e}`, season: s, episode: e, title: `Made-up episode ${s}.${e}`, released: iso(d), ...(r ? { rating: r } : {}) });
const META = { id: 'tt3000001', imdb_id: 'tt3000001', type: 'series', name: 'Glass Harbour', poster: 'https://img.example/poster/1.png', background: 'https://img.example/bg/1.png', releaseInfo: '2021–', imdbRating: '7.4', genres: ['Drama', 'Mystery'], runtime: '50 min', certification: 'TV-14', description: 'A harbour town and a missing lighthouse keeper.',
  videos: [vid(1, 1, '7.1'), vid(1, 2, '7.9'), vid(1, 3, '8.6'), vid(1, 4, '6.8'), vid(2, 1, '8.2'), vid(2, 2, '9.1'), vid(2, 3, '7.5', 30), vid(0, 1)] };
const NOTE = () => { window.__notes = []; window.__asked = 0; class N { constructor(t, o) { window.__notes.push({ t, b: o?.body }); } } N.permission = 'default'; N.requestPermission = async () => { window.__asked++; N.permission = 'granted'; return 'granted'; }; window.Notification = N; };
const warm = (rgb) => { const [r, g, b] = DC.rgbaOf(rgb); return r > b + 30 && g > b + 10; };

async function openPage(br, o) {
  const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark' } });
  await ctx.route('https://v3-cinemeta.strem.io/meta/series/**', (r) => r.fulfill({ headers: F.cors, json: { meta: META } }));
  await ctx.addInitScript(NOTE); p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
  return { ctx, p };
}
const equalWidths = `(() => { const bs = [...document.querySelectorAll('.p14-tools .btn')].filter((b) => b.offsetParent); const w = bs.map((b) => Math.round(b.getBoundingClientRect().width)); const h = bs.map((b) => Math.round(b.getBoundingClientRect().height)); const r = bs.map((b) => b.getBoundingClientRect()); const touching = r.some((a, i) => r.some((c, j) => j > i && Math.abs(a.top - c.top) < 4 && (Math.abs(a.right - c.left) < 6 || Math.abs(c.right - a.left) < 6))); return { n: bs.length, w, h, touching, oneLine: r.every((a) => Math.abs(a.top - r[0].top) < 2) }; })()`;

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    for (const vp of [{ n: 'pc1280', pc: true, w: 1280, h: 860 }, { n: 'phone412', w: 412, h: 860 }, { n: 'phone360', w: 360, h: 780 }]) {
      const tag = `${lang} ${vp.n}`; const { ctx, p } = await openPage(br, { ...vp, lang }); const min = vp.pc ? 40 : 48;
      await p.addInitScript(() => localStorage.setItem('kt.tv.seen', JSON.stringify({ 'tt3000001:1:1': Date.now() - 9e6, 'tt3000001:1:2': Date.now() - 8e6, 'tt3000001:1:3': Date.now() - 7e6 })));
      await p.goto(`${base}#/tv/series/tt3000001`); await p.waitForSelector('.tv-entry .ep-row'); await p.waitForTimeout(500);
      const chip = await p.$eval('.p14-rating', (e) => e.textContent.trim()).catch(() => '');
      ok(`${tag}: one neutral rating chip «${lang === 'ar' ? 'التقييم' : 'Rating'} 7.4»`, chip === (lang === 'ar' ? 'التقييم 7.4' : 'Rating 7.4') && (await p.$$('.p14-rating')).length === 1, chip);
      ok(`${tag}: no other site's name or mark on the page`, !(await p.evaluate(() => /imdb|rotten|metacritic|tmdb|anilist/i.test(document.body.innerText + [...document.querySelectorAll('[aria-label],[title]')].map((e) => e.getAttribute('aria-label') + e.title).join(' ')))));
      ok(`${tag}: the advisory line is plain text`, await p.$eval('.p14-advisory', (e) => /TV-14/.test(e.textContent)).catch(() => false));
      ok(`${tag}: each episode with a rating shows it small`, (await p.$$eval('.ep-row .ep-rate', (e) => e.length)) >= 4);
      const eq = await p.evaluate(equalWidths);
      // (Three tools — rating grid, random episode, AI «Find an episode» — in one row of equal columns at every width: none left alone on a line.)
      ok(`${tag}: the tools row: three buttons of equal width on one line, ${min}px tall at least, not touching`, eq.n === 3 && Math.max(...eq.w) - Math.min(...eq.w) <= 1 && eq.oneLine && eq.h.every((x) => x >= min) && !eq.touching, eq);
      ok(`${tag}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (SHOTS) await p.$eval('.p14-tools', (e) => e.scrollIntoView({ block: 'center' }));
      await shot(p, `title-${vp.pc ? 'pc' : vp.n}-${lang}`);
      // the rating grid
      await p.click('.p14-grid-btn'); await p.waitForSelector('.p14-grid-sheet');
      const cells = await p.$$eval('.p14-grid-sheet .p14-cell:not(.none)', (c) => c.map((x) => ({ t: x.textContent.trim(), bg: getComputedStyle(x).backgroundColor, cls: x.className })));
      ok(`${tag}: the grid holds the 7 rated episodes, one decimal each`, cells.length === 7 && cells.every((c) => /^\d\.\d$/.test(c.t.replace(/[٠-٩]/g, '0'))), cells.length);
      ok(`${tag}: the grid's colours are cool (no yellow, amber or orange)`, cells.every((c) => !warm(c.bg)), cells.map((c) => c.bg));
      ok(`${tag}: highest rating deepest, lowest lightest`, cells.find((c) => c.t.includes('9.1')).cls.includes('s4') && cells.find((c) => c.t.includes('6.8')).cls.includes('s0'));
      await surface(p, tag, '.p14-grid-sheet', 'the rating grid'); await shot(p, `grid-${vp.pc ? 'pc' : vp.n}-${lang}`);
      await p.keyboard.press('Escape'); await p.waitForTimeout(500); if (await p.$('.p14-grid-sheet')) await p.click('.p14-grid-sheet .sheet-head .icon-btn'); await p.waitForTimeout(400);
      // the random episode: unwatched first (1.1-1.3 are seen)
      const got = []; for (let i = 0; i < 4; i++) { await p.click('.p14-random'); await p.waitForSelector('.ep-sheet', { timeout: 4000 }).catch(() => undefined); got.push(await p.evaluate(() => /S(\d+)E(\d+)/.exec(document.querySelector('.ep-sheet .sheet-head h3')?.textContent.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) ?? '')?.slice(1, 3).join(':'))); await p.keyboard.press('Escape'); await p.waitForTimeout(450); if (await p.$('.ep-sheet')) await p.click('.ep-sheet .sheet-head .icon-btn'); await p.waitForTimeout(350); }
      ok(`${tag}: the random episode is an unwatched aired one (never 1.1-1.3, never the unaired 2.3, never a special)`, got.every((k) => ['1:4', '2:1', '2:2'].includes(k)), got);
      // the alert switch
      const sw = p.locator('.p14-alert input'); ok(`${tag}: the alert switch is a switch, off at first`, (await sw.getAttribute('role')) === 'switch' && !(await sw.isChecked()));
      ok(`${tag}: its row is ${min}px tall at least`, await p.$eval('.p14-alert', (e, m) => e.getBoundingClientRect().height >= m, min));
      await sw.click(); await p.waitForTimeout(600);
      const st = await p.evaluate(() => ({ a: JSON.parse(localStorage.getItem('kt.tv.alerts') ?? '[]'), asked: window.__asked }));
      ok(`${tag}: turning it on keeps the aired episodes and asks the permission once`, st.a.length === 1 && st.a[0].id === 'tt3000001' && st.a[0].known.length === 6 && st.asked === 1, st);
      ok(`${tag}: the alert keeps the title's picture and page`, st.a[0]?.poster === 'https://img.example/poster/1.png' && /#\/tv\/series\/tt3000001/.test(st.a[0]?.open ?? ''), st.a[0]);
      // what it tells: two switches under it, both on; the last one on cannot be turned off
      await p.waitForSelector('.alert-kinds input'); const kinds = p.locator('.alert-kinds input');
      ok(`${tag}: under it, «every new episode» and «a new season» switches, both on, ${min}px tall`, (await kinds.count()) === 2 && (await kinds.nth(0).isChecked()) && (await kinds.nth(1).isChecked()) && (await p.$$eval('.alert-kinds .switch-row', (r, m) => r.every((x) => x.getBoundingClientRect().height >= m), min)) && (await kinds.nth(0).getAttribute('role')) === 'switch');
      await shot(p, `alerts-${vp.pc ? 'pc' : vp.n}-${lang}`);
      await kinds.nth(0).click(); await p.waitForTimeout(200);
      const k2 = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.alerts'))[0]);
      ok(`${tag}: episodes off is kept; the seasons switch, the last one on, is locked`, k2.episodes === false && k2.seasons === true && await p.locator('.alert-kinds input').nth(1).isDisabled(), k2);
      await p.locator('.alert-kinds input').nth(0).click(); await p.waitForTimeout(200);
      await sw.click(); await p.waitForTimeout(300); ok(`${tag}: turned off, the alert is gone`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.alerts') ?? '[]'))).length === 0);
      // settings → notifications → the test notice
      await p.goto(`${base}#/settings/notifications`); await p.waitForSelector('#notifications .notify-test'); await p.waitForTimeout(500);
      ok(`${tag}: Settings → Notifications has «Send a test notification», ${min}px tall`, await p.$eval('#notifications .notify-test', (b, m) => b.getBoundingClientRect().height >= m - 8, min));
      await p.click('#notifications .notify-test'); await p.waitForTimeout(700);
      const notes = await p.evaluate(() => window.__notes);
      ok(`${tag}: the test shows one notification (system) and the in-app message`, notes.length === 1 && notes[0].t.length > 3 && (await p.$$('.toast')).length >= 1, notes);
      await shot(p, `notify-${vp.pc ? 'pc' : vp.n}-${lang}`);
      // the list of alerts (its badge cleared by opening it) and Discord / Telegram
      await p.evaluate(() => { localStorage.setItem('kt.tv.alerts', JSON.stringify([{ id: 'tt3000001', kind: 'tv', name: 'Glass Harbour', known: ['1:1'], poster: 'https://img.example/poster/1.png', open: '#/tv/series/tt3000001', episodes: true, seasons: true }, { id: '900001', kind: 'anime', name: 'Paper Comets', known: null, episodes: false, seasons: true }])); localStorage.setItem('kt.tv.alertsUnseen', JSON.stringify(['tt3000001'])); });
      const hits = []; await ctx.route('https://discord.com/api/webhooks/**', (r) => { if (r.request().method() === 'POST') hits.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 204, headers: { ...F.cors, 'access-control-allow-methods': 'POST' }, body: '' }); });
      await p.reload(); await p.waitForSelector('#notifications .alerts-bell'); await p.waitForTimeout(400);
      const bell = await p.$eval('#notifications .alerts-bell', (b) => ({ t: b.textContent, badge: b.querySelector('.alerts-badge')?.textContent, h: b.getBoundingClientRect().height }));
      ok(`${tag}: Settings → Notifications: the alerts' bell with their number and the unseen badge, ${min}px`, /2|٢/.test(bell.t) && /1|١/.test(bell.badge ?? '') && bell.h >= min - 1, bell);
      await shot(p, `hooks-${vp.pc ? 'pc' : vp.n}-${lang}`);
      await p.click('#notifications .alerts-bell'); await p.waitForSelector('.alerts-sheet .alert-item'); await p.waitForTimeout(400);
      const items = await p.$$eval('.alerts-sheet .alert-item', (xs) => xs.map((x) => ({ id: x.dataset.id, img: !!x.querySelector('img.alert-poster'), told: x.classList.contains('told'), sub: x.querySelector('small').textContent, rm: x.querySelector('.icon-btn').getBoundingClientRect().height })));
      ok(`${tag}: the list: each title, its picture (or a bell), what it tells, the new one marked`, items.length === 2 && items.find((i) => i.id === 'tt3000001').img && items.find((i) => i.id === 'tt3000001').told && !items.find((i) => i.id === '900001').img && items.every((i) => i.rm >= min), items);
      ok(`${tag}: opening the list clears the badge`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.alertsUnseen') ?? '[]'))).length === 0);
      await surface(p, tag, '.alerts-sheet', 'the list of alerts'); await shot(p, `alertlist-${vp.pc ? 'pc' : vp.n}-${lang}`);
      await p.click('.alerts-sheet .alert-item[data-id="900001"] .icon-btn'); await p.waitForTimeout(300);
      ok(`${tag}: remove takes the alert away`, (await p.$$('.alerts-sheet .alert-item')).length === 1 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.alerts')).length)) === 1);
      await p.click('.alerts-sheet .alert-open'); await p.waitForTimeout(600);
      ok(`${tag}: a tap opens the title's page`, /#\/tv\/series\/tt3000001/.test(p.url()), p.url());
      await p.goto(`${base}#/settings/notifications`); await p.waitForSelector('#notifications [data-hook=discord]'); await p.waitForTimeout(300);
      ok(`${tag}: Discord / Telegram off at first, their tests disabled`, (await p.$$eval('#notifications .hook-test', (b) => b.every((x) => x.disabled))) && (await p.$$eval('#notifications .hook-state', (s) => s.every((x) => !x.classList.contains('on')))));
      await p.type('#notifications [data-hook=discord]', 'https://exa'); await p.waitForTimeout(150);
      ok(`${tag}: an entry is checked as it is typed (no leaving the field needed), the focus kept`, await p.$eval('#notifications .hook-state', (x) => x.classList.contains('bad')) && await p.evaluate(() => document.activeElement?.getAttribute('data-hook') === 'discord'));
      await p.press('#notifications [data-hook=discord]', 'Tab'); await p.waitForTimeout(150);
      ok(`${tag}: leaving a field moves the focus to the next one (nothing redrawn under it)`, await p.evaluate(() => document.activeElement?.closest('#notifications') != null && document.activeElement?.getAttribute('data-hook') !== 'discord'));
      await p.fill('#notifications [data-hook=discord]', 'https://example.invalid/hook'); await p.press('#notifications [data-hook=discord]', 'Tab'); await p.waitForTimeout(200);
      ok(`${tag}: a wrong address is told at once`, await p.$eval('#notifications .hook-state', (x) => x.classList.contains('bad')));
      await p.fill('#notifications [data-hook=discord]', 'https://discord.com/api/webhooks/123456/madeUpToken'); await p.press('#notifications [data-hook=discord]', 'Tab'); await p.waitForTimeout(200);
      ok(`${tag}: a Discord webhook address is accepted, the test enabled`, await p.$eval('#notifications .hook-state', (x) => x.classList.contains('on')) && !(await p.$eval('#notifications .hook-test', (b) => b.disabled)));
      ok(`${tag}: the address is kept out of backups (its key)`, await p.evaluate(() => !!JSON.parse(localStorage.getItem('kt.webhooks.secret') ?? '{}').discord?.includes('discord.com')));
      await p.click('#notifications .hook-test'); await p.waitForTimeout(900);
      ok(`${tag}: «Send a test» posts one message to the address (stub)`, hits.length === 1 && hits[0].username === 'Kurokawa Tools' && hits[0].embeds?.length === 1, hits);
      await p.fill('#notifications [data-hook=tgToken]', '123456:madeUpTokenMadeUpToken00'); await p.press('#notifications [data-hook=tgToken]', 'Tab'); await p.fill('#notifications [data-hook=tgChat]', '-100123456'); await p.press('#notifications [data-hook=tgChat]', 'Tab'); await p.waitForTimeout(200);
      ok(`${tag}: Telegram: a token and chat id accepted, the token hidden`, (await p.$$eval('#notifications .hook-state.on', (x) => x.length)) === 2 && (await p.getAttribute('#notifications [data-hook=tgToken]', 'type')) === 'password');
      ok(`${tag}: the fields are ${min}px tall at least`, await p.$$eval('#notifications .hook-rows input, #notifications .hook-test', (xs, m) => xs.every((x) => x.getBoundingClientRect().height >= m - 1), min));
      ok(`${tag}: no horizontal overflow (Notifications)`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await p.evaluate(() => document.querySelector('#notifications .hook-head')?.scrollIntoView({ block: 'start' })); await shot(p, `hooks-set-${vp.pc ? 'pc' : vp.n}-${lang}`);
      ok(`${tag}: no native dialog, no page errors`, p.dialogs === 0 && p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ---------- the computer's home extras
    {
      const tag = `${lang} pc1280 home`; const { ctx, p } = await openPage(br, { pc: true, w: 1280, h: 860, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(700);
      const chips = await p.$$eval('.p14-genre .chip', (c) => c.map((x) => ({ g: x.dataset.genre, h: Math.round(x.getBoundingClientRect().height), t: x.textContent.trim() })));
      ok(`${tag}: «Browse by genre»: a chip for each genre, 40px tall, named`, chips.length >= 19 && chips.every((c) => c.h >= 40 && c.t), chips.slice(0, 3));
      ok(`${tag}: «Picked for you» is hidden while there is no history`, await p.$eval('[data-row=picked]', (e) => e.hidden || e.offsetParent === null));
      await shot(p, `home-genres-${lang}`);
      await p.click('.p14-genre .chip[data-genre="Drama"]'); await p.waitForTimeout(600);
      const pref = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.discover') ?? '{}'));
      ok(`${tag}: a genre chip opens Browse filtered on it`, pref.genre === 'Drama' && (await p.$('.tv-body .anime-grid, .tv-body .kc-grid, .tv-body .skeleton, .tv-body .kc-grid-skel')) !== null, pref);
      // history: three titles with genres; the seen one is left out of the row
      await p.evaluate(() => { localStorage.setItem('kt.tv.seen', JSON.stringify({ tt3000001: Date.now(), tt3000002: Date.now(), tt3000003: Date.now() })); localStorage.setItem('kt.tv.genres', JSON.stringify({ tt3000001: ['Drama', 'Mystery'], tt3000002: ['Drama'], tt3000003: ['Mystery'] })); localStorage.setItem('kt.tv.tab', 'discover'); });
      await p.goto(`${base}#/tv?tab=discover`); await p.reload(); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(1200);
      const pk = await p.evaluate(() => { const r = document.querySelector('[data-row=picked]'); return { shown: !!r && !r.hidden && r.offsetParent !== null, keys: r ? [...r.querySelectorAll('.dc-land')].map((c) => c.dataset.key) : [] }; });
      ok(`${tag}: «Picked for you» shows once there is history, the seen titles left out`, pk.shown && pk.keys.length > 0 && !pk.keys.includes('tt3000001') && !pk.keys.includes('tt3000002'), pk);
      await p.evaluate(() => document.querySelector('[data-row=picked]')?.scrollIntoView({ block: 'center' })); await shot(p, `home-picked-${lang}`);
      // the spotlight
      await p.evaluate(() => document.querySelector('.tv-body').scrollTo(0, 0)); await p.waitForTimeout(300);
      const dots = () => p.evaluate(() => { const d = document.querySelector('.dc-hero-dots'); return !!d && !d.hidden && d.querySelectorAll('.dc-dot').length; });
      ok(`${tag}: the spotlight turns the hero through several titles (dots)`, (await dots()) >= 2, await dots());
      await shot(p, `home-spotlight-${lang}`);
      await p.click('.dc-customize'); await p.waitForSelector('.hl-sheet .hl-spotlight input'); await p.waitForTimeout(600);
      ok(`${tag}: the layout editor has a Spotlight switch, on`, await p.$eval('.hl-spotlight input', (i) => i.checked));
      await surface(p, tag, '.hl-sheet', 'the layout editor');
      await p.click('.hl-spotlight input'); await p.waitForTimeout(500);
      ok(`${tag}: switched off, the hero shows one title (no dots)`, !(await dots()));
      await p.click('.hl-spotlight input'); await p.waitForTimeout(500);
      ok(`${tag}: switched on again, the dots return`, (await dots()) >= 2);
      ok(`${tag}: no native dialog, no page errors`, p.dialogs === 0 && p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ---------- the phone's home: none of the computer's extras
    {
      const tag = `${lang} phone412 home`; const { ctx, p } = await openPage(br, { w: 412, h: 860, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-rail', { state: 'attached' }); await p.waitForTimeout(1200);
      const pickedShown = () => p.evaluate(() => { const r = document.querySelector('[data-row=picked]'); return { shown: !!r && !r.hidden && r.offsetParent !== null, n: r ? r.querySelectorAll('.kc:not(.kc-skel)').length : 0 }; });
      ok(`${tag}: no genre chips, no spotlight switch; «Picked for you» hidden with no history and no genres picked`, !(await p.$('.p14-genre')) && !(await pickedShown()).shown && !(await p.$('.dc-customize:not([hidden])') && await p.$eval('.dc-customize', (e) => e.offsetParent !== null).catch(() => false)));
      // (the genres picked at the first start — ui/onboard.ts — fill «Picked for you» on a phone too, with no history)
      await p.evaluate(() => localStorage.setItem('kt.taste.genres', JSON.stringify(['Drama'])));
      await p.reload(); await p.waitForSelector('.dc-row .kc:not(.kc-skel)'); await p.waitForTimeout(1200);
      const ps = await pickedShown(); ok(`${tag}: a genre picked → «Picked for you» shown on the phone, with cards`, ps.shown && ps.n > 0, ps);
      if (SHOTS) { await p.evaluate(() => document.querySelector('[data-row=picked]')?.scrollIntoView({ block: 'start' })); await shot(p, `home-picked-phone-${lang}`); }
      // (the «Simple» home chosen there: no hero, compact cards — on a phone as on a computer)
      const w0 = await p.$eval('[data-row=picked] .kc:not(.kc-skel)', (e) => e.getBoundingClientRect().width);
      await p.evaluate(() => localStorage.setItem('kt.home.layout', JSON.stringify({ v: 1, order: {}, hidden: {}, hero: false, spotlight: true, density: 'compact', hideUnreleased: false })));
      await p.reload(); await p.waitForSelector('.dc-row .kc:not(.kc-skel)'); await p.waitForTimeout(1200);
      const simple = await p.evaluate(() => ({ heroOff: document.querySelector('.dc-hero-box')?.offsetParent === null, compact: !!document.querySelector('.body.dc-page.dc-compact'), w: document.querySelector('[data-row=picked] .kc:not(.kc-skel)').getBoundingClientRect().width }));
      ok(`${tag}: the «Simple» home on a phone: no hero, smaller cards`, simple.heroOff && simple.compact && simple.w < w0, { ...simple, w0 });
      ok(`${tag}: no page errors`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
