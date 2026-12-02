// node tests/homehero.cjs [en|ar] : the home's hero (src/ui/homeHero.ts) on TV & Movies, with fakes only (the catalogue
// and the pictures are made here; nothing else is reached), the page's clock faked:
//   · the computer: the hero's titles come from its source rows (8, the popular series and films in turn), pill dots
//     (the shown one 32 px wide); the logo when the title has one, its name when it has none or the logo fails; facts,
//     chips (status, rating — no service's name), the synopsis held to 3 lines, «Open», «Details», «Add to list»;
//   · it turns every 8 s (not at 7.9 s), and waits while the pointer is on it, while it holds the focus, while the
//     window is hidden; it goes on when they end;
//   · it follows the card under the pointer in its rows after a short rest (not before), and a card that is not among
//     its own titles is shown too; the focus moved onto a card does the same; a dot click goes to that title;
//   · the bottom fade takes the artwork's colour (read back from a generated picture), kept for the next time (at once
//     then); a warm (orange) picture gives a greyed colour, never orange; nothing sampled before the picture is there;
//   · right-to-left: the text block and the dots on the right, the text read right-to-left;
//   · the phone: stacked (no synopsis, no «Add to list»), «Details» and «Open» 48 px tall and apart, swiped from one
//     title to the next (the dots follow), turning every 8 s; it does not follow a card (no pointer).
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const AT = (p) => p.evaluate(() => Number(document.querySelector('.dc-hero').dataset.at));
const hueOf = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const d = mx - mn; if (!d) return { h: 0, s: 0 }; let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; const l = (mx + mn) / 2; return { h: h * 60, s: d / (1 - Math.abs(2 * l - 1)) }; };

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  // (Title 0 of the series row: a solid teal picture; title 7 (the first film): a solid orange one; title 2: a logo that fails.)
  const meta = (i, type) => (i === 0 && type === 'series' ? { background: 'https://img.example/solid/20-140-150.png' } : i === 7 && type === 'movie' ? { background: 'https://img.example/solid/230-140-30.png' } : i === 2 && type === 'series' ? { logo: 'https://img.example/missing/2.svg' } : {});
  for (const lang of LANGS) {
    // ---------- the computer
    {
      const tag = `${lang} pc 1280`; const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang, meta });
      await p.clock.install();
      // (The hero's fade read the moment it is put into the page, before any idle time.)
      await p.addInitScript(() => { new MutationObserver((ms, mo) => { const el = document.querySelector('.dc-hero:not(.skeleton)'); if (!el) return; mo.disconnect(); window.__fresh = { fade: el.style.getPropertyValue('--dc-fade'), kept: localStorage.getItem('kt.hero.fade') }; }).observe(document, { childList: true, subtree: true }); });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-hero-slide.on'); await p.waitForSelector('.dc-land');
      const fresh = await p.evaluate(() => window.__fresh);
      const h0 = await p.evaluate(() => { const el = document.querySelector('.dc-hero'); const s = [...el.querySelectorAll('.dc-hero-slide')]; const on = el.querySelector('.dc-hero-slide.on'); const d = [...el.querySelectorAll('.dc-dot')].map((x) => x.getBoundingClientRect()); const desc = on.querySelector('.dc-hero-desc'); const cs = getComputedStyle(desc);
        return { n: s.length, dots: d.length, onW: d[0].width, offW: d[1].width, keys: s.map((x) => x.dataset.key), at: el.dataset.at, logo: !!on.querySelector('img.dc-hero-logo'), facts: on.querySelector('.dc-hero-facts').textContent, chips: [...on.querySelectorAll('.dc-chip')].map((c) => c.className + ':' + c.textContent), clamp: cs.webkitLineClamp, descH: desc.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight), text: el.textContent, btns: [...on.querySelectorAll('.dc-hero-btn')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, h: r.height, l: r.left, r: r.right }; }) }; });
      ok(`${tag}: 8 titles from the two source rows taken in turn, 8 dots, the first shown`, h0.n === 8 && h0.dots === 8 && h0.at === '0' && h0.keys[0] === 'tt300000' && h0.keys[1] === 'tt310007' && h0.keys[2] === 'tt300001', h0);
      ok(`${tag}: pill dots — the shown one 32 px wide, the others 8 px`, Math.abs(h0.onW - 32) < 1 && Math.abs(h0.offW - 8) < 1, h0);
      ok(`${tag}: the first title shows its logo, facts and chips (status, rating), no service's name`, h0.logo && /2024/.test(h0.facts) && h0.chips.some((c) => /k-status/.test(c)) && h0.chips.some((c) => /k-rating:7\.0/.test(c.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)))) && !/imdb/i.test(h0.text), h0);
      ok(`${tag}: the synopsis is held to 3 lines`, h0.clamp === '3' && h0.descH <= h0.lh * 3 + 2, h0);
      ok(`${tag}: «Open», «Details», «Add to list» are at least 40 px tall and apart`, h0.btns.length === 3 && h0.btns.every((b) => b.h >= 40) && h0.btns.slice(1).every((b, i) => Math.min(Math.abs(b.l - h0.btns[i].r), Math.abs(h0.btns[i].l - b.r)) >= 8), h0.btns);
      const names = await p.evaluate(() => [...document.querySelectorAll('.dc-hero-slide')].map((s) => ({ key: s.dataset.key, logo: !!s.querySelector('img.dc-hero-logo'), name: s.querySelector('h2.dc-hero-title')?.textContent ?? '' })));
      ok(`${tag}: a title without a logo shows its name instead`, names.filter((x) => Number(x.key.slice(-1)) % 2 === 1).every((x) => !x.logo && x.name.length > 2), names);
      ok(`${tag}: no colour sampled before the picture is there (nothing kept, no fade at the first frame)`, !fresh.fade && !fresh.kept, fresh);
      // (The fade of the first, teal picture.)
      await p.clock.runFor(400); await p.waitForFunction(() => !!document.querySelector('.dc-hero').style.getPropertyValue('--dc-fade'), null, { timeout: 8000 }).catch(() => undefined);
      const fade = await p.evaluate(() => ({ c: document.querySelector('.dc-hero').style.getPropertyValue('--dc-fade'), kept: JSON.parse(localStorage.getItem('kt.hero.fade') ?? '{}') }));
      const fh = fade.c ? hueOf(fade.c) : { h: -1, s: 0 };
      ok(`${tag}: the bottom fade takes the teal artwork's colour (${fade.c}, hue ${fh.h.toFixed(0)}°) and keeps it`, fh.h > 170 && fh.h < 200 && fh.s > 0.3 && Object.values(fade.kept).includes(fade.c) && Object.keys(fade.kept).some((k) => k.includes('solid/20-140-150')), fade);
      // ---- the clock: 8 s a turn (the clock stopped; the hero's turn started afresh by a dot)
      await p.clock.pauseAt(await p.evaluate(() => Date.now() + 500)); await p.evaluate(() => document.querySelectorAll('.dc-dot')[0].click()); await p.clock.runFor(50);
      await p.clock.runFor(7800); const a79 = await AT(p); await p.clock.runFor(700); const a81 = await AT(p);
      ok(`${tag}: it turns after 8 s, not before (${a79} at 7.9 s → ${a81} at 8.1 s)`, a79 === 0 && a81 === 1, { a79, a81 });
      await p.waitForFunction(() => !!document.querySelector('.dc-hero').style.getPropertyValue('--dc-fade') && getComputedStyle(document.querySelector('.dc-hero')).getPropertyValue('--dc-fade'), null, { timeout: 8000 }).catch(() => undefined);
      await p.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem('kt.hero.fade') ?? '{}')).some((k) => k.includes('230-140-30')), null, { timeout: 8000 }).catch(() => undefined);
      const warm = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.hero.fade') ?? '{}')['https://img.example/solid/230-140-30.png']);
      ok(`${tag}: a warm (orange) picture gives a greyed fade, never orange (${warm})`, !!warm && hueOf(warm).s < 0.2, warm);
      await p.clock.runFor(8100); ok(`${tag}: and again 8 s later`, (await AT(p)) === 2);
      // pointer on the hero
      const hb = await p.evaluate(() => { const r = document.querySelector('.dc-hero').getBoundingClientRect(); return { x: r.left + r.width * 0.7, y: r.top + r.height * 0.4 }; });
      await p.mouse.move(hb.x, hb.y); await p.clock.runFor(20000); const held = await AT(p); const why = await p.evaluate(() => document.querySelector('.dc-hero').dataset.paused);
      await p.mouse.move(5, 5); await p.clock.runFor(8100); const after = await AT(p);
      ok(`${tag}: it waits while the pointer is on it (20 s: stays ${held}, «${why}»), then goes on`, held === 2 && /pointer/.test(why) && after === 3, { held, why, after });
      // focus in the hero
      await p.evaluate(() => document.querySelector('.dc-hero-slide.on .dc-hero-details').focus()); await p.clock.runFor(20000); const heldF = await AT(p);
      await p.evaluate(() => document.activeElement.blur()); await p.clock.runFor(8100);
      ok(`${tag}: it waits while it holds the focus`, heldF === 3 && (await AT(p)) === 4, { heldF });
      // the window hidden
      await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      await p.clock.runFor(30000); const heldH = await AT(p); const clk = await p.evaluate(() => document.querySelector('.dc-hero').dataset.clock);
      await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); }); await p.clock.runFor(8100);
      ok(`${tag}: it waits while the window is hidden (clock ${clk}), and goes on when it is back`, heldH === 4 && clk === 'stopped' && (await AT(p)) === 5, { heldH, clk });
      // ---- following a card of its rows (the pointer rests on the 3rd series card: hero title 4)
      await p.evaluate(() => document.querySelector('.tv-body').scrollTo(0, 360)); await p.clock.runFor(100);
      const card = p.locator('.dc-k-land >> nth=0').locator('.dc-land >> nth=2'); await card.hover(); await p.clock.runFor(300); const early = await AT(p); await p.clock.runFor(250); const late = await AT(p);
      ok(`${tag}: the pointer resting on a card of its row: followed after the rest (${early} at 0.3 s → ${late})`, early === 5 && late === 4, { early, late });
      const k = await p.locator('.dc-k-land >> nth=0').locator('.dc-land >> nth=6').getAttribute('data-key');
      await p.locator('.dc-k-land >> nth=0').locator('.dc-land >> nth=6').hover(); await p.clock.runFor(600);
      const ex = await p.evaluate(() => { const on = document.querySelector('.dc-hero-slide.on'); return { at: document.querySelector('.dc-hero').dataset.at, extra: on.classList.contains('dc-hero-extra'), key: on.dataset.key, dotOn: document.querySelectorAll('.dc-dot.on').length }; });
      ok(`${tag}: a card that is not among its titles is shown too (no dot marked)`, ex.at === '-1' && ex.extra && ex.key === k && ex.dotOn === 0, ex);
      await p.mouse.move(5, 5); await p.evaluate(() => document.querySelector('.dc-k-land .dc-land:nth-child(2)').focus()); await p.clock.runFor(600);
      ok(`${tag}: the focus moved onto a card is followed the same way`, (await AT(p)) === 2);
      await p.evaluate(() => document.activeElement.blur());
      await p.evaluate(() => document.querySelector('.tv-body').scrollTo(0, 0)); await p.clock.runFor(100);
      await p.click('.dc-dot >> nth=6'); await p.clock.runFor(100); ok(`${tag}: a dot goes to its title`, (await AT(p)) === 6);
      // ---- right-to-left / left-to-right layout
      const lay = await p.evaluate(() => { const el = document.querySelector('.dc-hero'); const hr = el.getBoundingClientRect(); const tx = el.querySelector('.dc-hero-slide.on .dc-hero-text'); const tr = tx.getBoundingClientRect(); const dr = el.querySelector('.dc-hero-dots').getBoundingClientRect(); return { dir: getComputedStyle(tx).direction, fromL: tr.left - hr.left, fromR: hr.right - tr.right, dotsL: dr.left - hr.left, dotsR: hr.right - dr.right }; });
      ok(`${tag}: the text and the dots sit on the ${lang === 'ar' ? 'right' : 'left'} and read ${lang === 'ar' ? 'right-to-left' : 'left-to-right'}`, lang === 'ar' ? lay.dir === 'rtl' && lay.fromR < lay.fromL && lay.dotsR < lay.dotsL : lay.dir === 'ltr' && lay.fromL < lay.fromR && lay.dotsL < lay.dotsR, lay);
      // ---- the logo that fails: the name instead (title 2 is hero title 4)
      await p.click('.dc-dot >> nth=4'); await p.clock.runFor(1500);
      const broke = await p.evaluate(() => { const on = document.querySelector('.dc-hero-slide.on'); return { img: !!on.querySelector('img.dc-hero-logo'), name: on.querySelector('h2.dc-hero-title')?.textContent }; });
      ok(`${tag}: a logo that fails to load leaves the title's name`, !broke.img && !!broke.name, broke);
      // ---- «Add to list», «Details»
      await p.click('.dc-hero-slide.on .dc-hero-list'); await p.clock.runFor(100);
      const wl = await p.evaluate(() => ({ pressed: document.querySelector('.dc-hero-slide.on .dc-hero-list').getAttribute('aria-pressed'), list: localStorage.getItem('kt.tv.watchlist') ?? JSON.stringify(Object.keys(localStorage)) }));
      ok(`${tag}: «Add to list» puts the title in the watchlist and says so`, wl.pressed === 'true' && /tt300002/.test(wl.list), wl);
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      // ---- the kept colour is there at once next time
      const q = await ctx.newPage(); q.errs = []; q.on('pageerror', (e) => q.errs.push(e.message));
      await q.goto(`${base}#/tv?tab=discover`); await q.waitForSelector('.dc-hero-slide.on');
      const again = await q.evaluate(() => document.querySelector('.dc-hero').style.getPropertyValue('--dc-fade'));
      ok(`${tag}: next time the kept colour is there at once (${again})`, again === fade.c, again);
      await p.click('.dc-hero-slide.on .dc-hero-details'); await p.waitForFunction(() => location.hash.startsWith('#/tv/series/'));
      ok(`${tag}: «Details» opens the title's page`, /#\/tv\/series\/tt300002/.test(await p.evaluate(() => location.hash)));
      await ctx.close();
    }
    // ---------- the phone
    {
      const tag = `${lang} phone 412`; const { ctx, p } = await F.open(br, { pc: false, w: 412, h: 860, lang, meta });
      await p.clock.install();
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-hero-slide.on'); await p.waitForSelector('.dc-land');
      const ph = await p.evaluate(() => { const on = document.querySelector('.dc-hero-slide.on'); const vis = (s) => { const e = on.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }; const bs = [...on.querySelectorAll('.dc-hero-btn')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => { const r = b.getBoundingClientRect(); return { t: b.className, h: r.height, l: r.left, r: r.right }; }); const tx = on.querySelector('.dc-hero-text'); return { desc: vis('.dc-hero-desc'), list: vis('.dc-hero-list'), bs, align: getComputedStyle(tx).textAlign, logo: vis('.dc-hero-logo') }; });
      ok(`${tag}: stacked — logo, facts, chips; no synopsis, no «Add to list»; centred`, !ph.desc && !ph.list && ph.logo && ph.align === 'center', ph);
      ok(`${tag}: «Details» (a pill) and «Open» are at least 48 px tall and apart`, ph.bs.length === 2 && ph.bs.every((b) => b.h >= 48) && Math.min(Math.abs(ph.bs[1].l - ph.bs[0].r), Math.abs(ph.bs[0].l - ph.bs[1].r)) >= 8, ph.bs);
      await p.clock.pauseAt(await p.evaluate(() => Date.now() + 500)); await p.evaluate(() => document.querySelectorAll('.dc-dot')[0].click()); await p.clock.runFor(800); await p.clock.runFor(7000); const ph79 = await AT(p);
      await p.clock.runFor(400);
      ok(`${tag}: it turns by itself after 8 s`, ph79 === 0 && (await AT(p)) === 1, { ph79 });
      // (A swipe, once the turn's own scroll is over: the track scrolled to the fourth title.)
      await p.clock.runFor(1000);
      await p.evaluate(() => { const tr = document.querySelector('.dc-hero-track'); const rtl = getComputedStyle(tr).direction === 'rtl'; tr.scrollTo({ left: (rtl ? -3 : 3) * tr.clientWidth, behavior: 'auto' }); });
      await p.clock.runFor(800); await p.waitForTimeout(100); await p.clock.runFor(100);
      const sw = await p.evaluate(() => ({ sl: document.querySelector('.dc-hero-track').scrollLeft, w: document.querySelector('.dc-hero-track').clientWidth, at: document.querySelector('.dc-hero').dataset.at, dot: [...document.querySelectorAll('.dc-dot')].findIndex((d) => d.classList.contains('on')) }));
      ok(`${tag}: a swipe moves to another title and the dots follow`, sw.at === '3' && sw.dot === 3, sw);
      await p.evaluate(() => document.querySelector('.dc-k-land .dc-land:nth-child(6)').focus()); await p.clock.runFor(800);
      ok(`${tag}: it does not follow a card on the phone`, (await AT(p)) === 3);
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
