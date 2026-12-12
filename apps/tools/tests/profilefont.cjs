// node tests/profilefont.cjs [en|ar] : the profile font (views/aniProfileFont.ts), against the made-up AniList of
// tests/helpers/almock.cjs, the Google Fonts stylesheet answered here (a stub: a serif of the system's as «Fraunces»,
// any other family refused) — nothing leaves the machine. One's own page: More → Profile font, the suggestions (never
// Amiri), a bad name refused with Harbor's message, a family set (kept in the settings, so in the backup), its
// stylesheet added while the page is shown and let go when it closes, the app's fonts after it (Arabic, CJK); a family
// that does not load leaves the app's font; someone else's page untouched; the app's font again.
const { chromium } = require('playwright'); const path = require('node:path'); const fs = require('node:fs');
const M = require('./helpers/almock.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SERIF = ['/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf', '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf'].find((f) => fs.existsSync(f));
/** The stand-in Google Fonts: what was asked for is kept. */
async function fonts(p) {
  const asked = [];
  await p.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (r) => {
    const u = new URL(r.request().url()); asked.push(u.href);
    if (u.host === 'fonts.gstatic.com') return SERIF ? r.fulfill({ status: 200, contentType: 'font/ttf', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(SERIF) }) : r.fulfill({ status: 404 });
    const fam = (u.searchParams.get('family') || '').split(':')[0];
    if (fam !== 'Fraunces') return r.fulfill({ status: 400, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: 'no such family' });
    return r.fulfill({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: [400, 700].map((w) => `@font-face { font-family: 'Fraunces'; font-style: normal; font-weight: ${w}; font-display: swap; src: url(https://fonts.gstatic.com/s/fraunces/stub.ttf) format('truetype'); unicode-range: U+0000-00FF; }`).join('\n') });
  });
  return asked;
}
const state = (p) => p.evaluate(() => { const v = document.querySelector('.ap-view'); const links = [...document.querySelectorAll('link[data-ap-font]')].map((l) => l.href); return { links, on: !!v?.classList.contains('ap-font'), ff: v ? getComputedStyle(v).fontFamily : '', h1: v?.querySelector('h1') ? getComputedStyle(v.querySelector('h1')).fontFamily : '', saved: JSON.parse(localStorage.getItem('kt.settings') || '{}').profileFont }; });
const openSheetFrom = async (p, sel) => { await p.click(sel); await p.waitForSelector('.ap-qm .ap-qm-row'); await p.click('.ap-qm .ap-qm-row >> nth=0'); await p.waitForSelector('.apfo-sheet .apfo-chips .chip'); };

(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch();
  try {
    { const { ctx, p } = await M.page(br, mock, web.base, { lang }); const asked = await fonts(p);
      await p.goto(web.base + '#/anime?tab=user'); await p.waitForSelector('.ap-hero .ap-more'); await sleep(300);
      let s = await state(p); ok('no font: no stylesheet, nothing asked', !s.links.length && !s.on && !asked.length, [s, asked]);
      // ---- the sheet
      await openSheetFrom(p, '.ap-hero .ap-more');
      const chips = await p.$$eval('.apfo-chips .chip', (x) => x.map((c) => [c.textContent, c.getBoundingClientRect().height]));
      ok('eight suggestions, Amiri never among them', chips.length === 8 && !chips.some(([n]) => /amiri/i.test(n)), chips);
      ok('phone: suggestions and buttons at least 48 px tall', chips.every(([, hgt]) => hgt >= 48) && (await p.$$eval('.apfo-sheet .ap-two .btn, #apfo-input', (x) => x.every((b) => b.getBoundingClientRect().height >= 48))));
      ok('the field reads left to right', (await p.$eval('#apfo-input', (e) => [e.dir, e.maxLength])).join() === 'ltr,48');
      await p.fill('#apfo-input', 'Comic$Sans'); await p.click('.apfo-save'); await sleep(200);
      const err = await p.$eval('.apfo-err', (e) => [e.hidden, e.textContent]);
      ok('a bad name refused with Harbor\'s message', !err[0] && (lang === 'en' ? err[1] === 'Font name can only use letters, numbers, and spaces.' : /[؀-ۿ]/.test(err[1])) && !!(await p.$('.apfo-sheet')), err);
      await p.fill('#apfo-input', 'Amiri'); await p.click('.apfo-save'); await sleep(200);
      ok('Amiri refused', !(await p.$eval('.apfo-err', (e) => e.hidden)) && !!(await p.$('.apfo-sheet')) && (await state(p)).saved === undefined);
      await p.click('.apfo-chips .chip >> text=Fraunces'); ok('a suggestion fills the field and shows chosen', (await p.$eval('#apfo-input', (e) => e.value)) === 'Fraunces' && (await p.$eval('.apfo-chips .chip.on', (e) => e.textContent)) === 'Fraunces');
      await p.click('.apfo-save'); await sleep(900);
      s = await state(p);
      ok('set: kept in the settings (so in the backup), the sheet closed', s.saved === 'Fraunces' && !(await p.$('.apfo-sheet')), s);
      ok('the stylesheet added: Google Fonts css2, weights 400;500;600;700', s.links.length === 1 && /^https:\/\/fonts\.googleapis\.com\/css2\?family=Fraunces:wght@400;500;600;700&display=swap$/.test(s.links[0]), s.links);
      ok('the page in the family, the app\'s fonts after it (Arabic, CJK)', s.on && /^"?Fraunces"?,/.test(s.ff) && /Sultan/.test(s.ff) && /Inter/.test(s.ff) && /^"?Fraunces"?,/.test(s.h1), [s.ff, s.h1]);
      ok('the face loaded', SERIF ? await p.evaluate(() => document.fonts.load('16px Fraunces').then((f) => f.length > 0)) : true);
      const arWidth = await p.evaluate(() => { const v = document.querySelector('.ap-view'); const b = document.createElement('span'); b.textContent = 'مرحبا'; v.append(b); const a = getComputedStyle(b).fontFamily; b.remove(); return a; });
      ok('Arabic text still has Sultan in its stack', /Sultan/.test(arWidth), arWidth);
      // ---- kept: read again
      await p.reload(); await p.waitForSelector('.ap-hero .ap-more'); await sleep(700); s = await state(p);
      ok('persisted: shown in it again after a reload', s.saved === 'Fraunces' && s.links.length === 1 && s.on, s);
      // ---- someone else's page
      await p.goto(web.base + '#/anime?tab=user&q=tama_river'); await p.waitForSelector('.ap-hero .ap-follow'); await sleep(500); s = await state(p);
      ok('someone else\'s profile: untouched, the stylesheet let go', !s.links.length && !s.on && !/Fraunces/.test(s.ff), s);
      await p.click('.ap-hero-top .ap-round >> nth=-1'); await p.waitForSelector('.ap-qm .ap-qm-row');
      ok('someone else\'s More: no profile font row', !(await p.$$eval('.ap-qm .ap-qm-row', (x) => x.some((r) => r.querySelector('svg') && r.textContent && /font|خط/i.test(r.textContent)))));
      await p.keyboard.press('Escape'); await sleep(200);
      // ---- closed
      await p.goto(web.base + '#/anime?tab=user'); await p.waitForSelector('.ap-hero .ap-more'); await sleep(500);
      ok('own again: added', (await state(p)).links.length === 1);
      await p.goto(web.base + '#/anime'); await sleep(800);
      ok('the profile closed: the stylesheet removed', !(await state(p)).links.length);
      // ---- a family that does not load
      await p.goto(web.base + '#/anime?tab=user'); await p.waitForSelector('.ap-hero .ap-more'); await sleep(400);
      await openSheetFrom(p, '.ap-hero .ap-more'); await p.fill('#apfo-input', 'No Such Family'); await p.click('.apfo-save'); await sleep(1200); s = await state(p);
      ok('a family that does not load: the app\'s font, no stylesheet left, said', !s.links.length && !s.on && !/No Such/.test(s.ff) && !!(await p.$('.toast')), [s, asked.slice(-2)]);
      // ---- the app's font again
      await openSheetFrom(p, '.ap-hero .ap-more'); await p.click('.apfo-app'); await sleep(500); s = await state(p);
      ok('the app\'s font: the setting cleared, nothing added', s.saved === undefined && !s.links.length && !s.on, s);
      ok('phone: no page errors', !p.errors.length, p.errors); await ctx.close(); }
    { const { ctx, p } = await M.page(br, mock, web.base, { lang, pc: true }); await fonts(p);
      await p.goto(web.base + '#/anime?tab=user'); await p.waitForSelector('.ap-pcacts .ap-more'); await sleep(300);
      await openSheetFrom(p, '.ap-pcacts .ap-more'); await p.fill('#apfo-input', '  Fraunces '); await p.press('#apfo-input', 'Enter'); await sleep(800);
      const s = await state(p); ok('computer: set from the More of the actions (Enter, trimmed)', s.saved === 'Fraunces' && s.links.length === 1 && s.on, s);
      await p.goto(web.base + '#/anime?tab=user&q=hoshi_note'); await p.waitForSelector('.ap-pcacts .ap-follow'); await sleep(400);
      ok('computer: someone else\'s profile untouched, no More font row', !(await state(p)).links.length && !(await p.$('.ap-pcacts .ap-more')));
      ok('computer: no page errors', !p.errors.length, p.errors); await ctx.close(); }
  } catch (e) { ok('ran through', false, String(e && e.stack || e)); }
  await br.close(); web.close(); mock.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
