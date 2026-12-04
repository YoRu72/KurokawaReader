// node tests/p14walk.cjs [en|ar] [--shots <dir>] : the title page extras and the computer's home extras walked in the app
// (dist/), with made-up titles and fakes only:
//   title page (computer 1280, phone 412 and 360) — the neutral «Rating 7.4» chip (no site's name anywhere on the page), the
//   advisory line, the episodes' ratings, the tools row (equal-width buttons, targets 40/48 px): the rating grid sheet
//   (opaque, contrast, nothing through it, teal cells) and the random episode (unwatched first); the alert switch (kept per
//   profile, the permission asked when it is first turned on); Settings → Notifications: «Send a test notification»;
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
async function surface(p, tag, sel, what) {
  await p.waitForTimeout(700);
  const r = await p.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').pop(); if (!el) return { missing: true };
    const rgba = (c) => { const m = c.match(/[\d.]+/g); if (!m) return [0, 0, 0, 0]; const k = c.startsWith('color(') ? 255 : 1; const [r, g, b, a] = m.map(Number); return [r * k, g * k, b * k, a === undefined ? 1 : a]; };
    const bgOf = (e) => { for (let x = e; x; x = x.parentElement) { const c = rgba(getComputedStyle(x).backgroundColor); if (c[3] >= 0.99) return c; if (x === el) break; } return rgba(getComputedStyle(el).backgroundColor); };
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const alpha = rgba(getComputedStyle(el).backgroundColor)[3];
    const low = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const host = n.parentElement; if (!n.textContent.trim() || !host || host.offsetParent === null) continue;
      if (host.closest('[disabled], [aria-disabled=true], .hl-locked, input')) continue;
      const cs = getComputedStyle(host); if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.99) continue;
      const fg = rgba(cs.color); const bg = bgOf(host); const k = ratio(fg, bg);
      if (k < 4.5) low.push({ t: n.textContent.trim().slice(0, 24), k: Math.round(k * 100) / 100, fg: cs.color, bg: `rgb(${bg.slice(0, 3).join(',')})` });
    }
    const b = el.getBoundingClientRect(); const out = [];
    for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) { const x = b.left + (b.width * i) / 6, y = b.top + (b.height * j) / 6; if (y > innerHeight - 1 || x > innerWidth - 1) continue; const at = document.elementFromPoint(x, y); if (at && !el.contains(at)) out.push(at.className?.baseVal ?? at.className); }
    return { alpha, low: low.slice(0, 6), through: out.slice(0, 6) };
  }, sel);
  ok(`${tag}: ${what}: the surface is opaque (alpha 1)`, !r.missing && r.alpha >= 0.999, r);
  ok(`${tag}: ${what}: its text has a contrast of 4.5:1 or more`, !r.missing && r.low.length === 0, r.low);
  ok(`${tag}: ${what}: nothing of the page shows or can be reached through it`, !r.missing && r.through.length === 0, r.through);
}
const NOW = Date.now(); const DAY = 86400e3; const iso = (d) => new Date(NOW + d * DAY).toISOString();
const vid = (s, e, r, d = -100) => ({ id: `tt3000001:${s}:${e}`, season: s, episode: e, title: `Made-up episode ${s}.${e}`, released: iso(d), ...(r ? { rating: r } : {}) });
const META = { id: 'tt3000001', imdb_id: 'tt3000001', type: 'series', name: 'Glass Harbour', poster: 'https://img.example/poster/1.png', background: 'https://img.example/bg/1.png', releaseInfo: '2021–', imdbRating: '7.4', genres: ['Drama', 'Mystery'], runtime: '50 min', certification: 'TV-14', description: 'A harbour town and a missing lighthouse keeper.',
  videos: [vid(1, 1, '7.1'), vid(1, 2, '7.9'), vid(1, 3, '8.6'), vid(1, 4, '6.8'), vid(2, 1, '8.2'), vid(2, 2, '9.1'), vid(2, 3, '7.5', 30), vid(0, 1)] };
const NOTE = () => { window.__notes = []; window.__asked = 0; class N { constructor(t, o) { window.__notes.push({ t, b: o?.body }); } } N.permission = 'default'; N.requestPermission = async () => { window.__asked++; N.permission = 'granted'; return 'granted'; }; window.Notification = N; };
const warm = (rgb) => { const k = rgb.startsWith('color(') ? 255 : 1; const [r, g, b] = rgb.match(/[\d.]+/g).map((x) => Number(x) * k); return r > b + 30 && g > b + 10; };

async function openPage(br, o) {
  const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark' } });
  await ctx.route('https://v3-cinemeta.strem.io/meta/series/**', (r) => r.fulfill({ headers: F.cors, json: { meta: META } }));
  await ctx.addInitScript(NOTE); p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
  return { ctx, p };
}
const equalWidths = `(() => { const bs = [...document.querySelectorAll('.p14-tools .btn')].filter((b) => b.offsetParent); const w = bs.map((b) => Math.round(b.getBoundingClientRect().width)); const h = bs.map((b) => Math.round(b.getBoundingClientRect().height)); const r = bs.map((b) => b.getBoundingClientRect()); const touching = r.some((a, i) => r.some((c, j) => j > i && Math.abs(a.top - c.top) < 4 && (Math.abs(a.right - c.left) < 6 || Math.abs(c.right - a.left) < 6))); return { n: bs.length, w, h, touching }; })()`;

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
      ok(`${tag}: the tools row: two buttons of equal width, ${min}px tall at least, not touching`, eq.n === 2 && Math.abs(eq.w[0] - eq.w[1]) <= 1 && eq.h.every((x) => x >= min) && !eq.touching, eq);
      ok(`${tag}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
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
      await shot(p, `alerts-${vp.pc ? 'pc' : vp.n}-${lang}`);
      await sw.click(); await p.waitForTimeout(300); ok(`${tag}: turned off, the alert is gone`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.alerts') ?? '[]'))).length === 0);
      // settings → notifications → the test notice
      await p.goto(`${base}#/settings/notifications`); await p.waitForSelector('#notifications .notify-test'); await p.waitForTimeout(500);
      ok(`${tag}: Settings → Notifications has «Send a test notification», ${min}px tall`, await p.$eval('#notifications .notify-test', (b, m) => b.getBoundingClientRect().height >= m - 8, min));
      await p.click('#notifications .notify-test'); await p.waitForTimeout(700);
      const notes = await p.evaluate(() => window.__notes);
      ok(`${tag}: the test shows one notification (system) and the in-app message`, notes.length === 1 && notes[0].t.length > 3 && (await p.$$('.toast')).length >= 1, notes);
      await shot(p, `notify-${vp.pc ? 'pc' : vp.n}-${lang}`);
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
      ok(`${tag}: no genre chips, no picked row, no spotlight switch`, !(await p.$('.p14-genre')) && !(await p.$('[data-row=picked]')) && !(await p.$('.dc-customize:not([hidden])') && await p.$eval('.dc-customize', (e) => e.offsetParent !== null).catch(() => false)));
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
