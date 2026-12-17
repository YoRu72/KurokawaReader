// node tests/homescrub.cjs [en|ar] : the index of the home's rows on the right edge (src/ui/homeRows.ts scrubber), with
// fakes only (catalogue and pictures made here):
//   · one mark per row shown, the row in view marked (it follows the scroll; the last row at the end of the page);
//   · a click on a mark, a drag along the index and the keys (↓ ↑ Home End) go to that row;
//   · scrolling measures nothing (the rows' places are read only when the page changes size);
//   · on the inline end (the right; the left in Arabic), at least 40 px wide, named for a reader;
//   · hidden when fewer than 4 rows are shown, there from 4; absent on the phone.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const RAILS = `[...document.querySelectorAll('.tv-body .dc-rail')].filter((r) => !r.closest('[hidden]') && r.offsetParent !== null)`;
const AT = (p) => p.evaluate(() => Number(document.querySelector('.dc-scrub').dataset.at));
const settle = (p) => p.waitForTimeout(350);

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    {
      const tag = `${lang} pc 1280`; const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForSelector('.dc-scrub:not([hidden])'); await p.waitForTimeout(800);
      const s0 = await p.evaluate(`(() => { const el = document.querySelector('.dc-scrub'); const r = el.getBoundingClientRect(); return { ticks: el.querySelectorAll('.dc-scrub-ticks i').length, rails: ${RAILS}.length, max: el.getAttribute('aria-valuemax'), label: el.getAttribute('aria-label'), role: el.getAttribute('role'), on: [...el.querySelectorAll('i')].findIndex((i) => i.classList.contains('on')), w: r.width, h: r.height, fromL: r.left, fromR: innerWidth - r.right }; })()`);
      ok(`${tag}: one mark per row (${s0.ticks} marks, ${s0.rails} rows), the first marked`, s0.ticks === s0.rails && s0.ticks >= 8 && s0.max === String(s0.rails) && s0.on === 0, s0);
      ok(`${tag}: on the ${lang === 'ar' ? 'left' : 'right'} edge, at least 40 px wide, a slider named for a reader`, s0.w >= 40 && (lang === 'ar' ? s0.fromL < 30 : s0.fromR < 30) && s0.role === 'slider' && s0.label.length > 3, s0);
      // follows the scroll
      for (const k of [3, 6]) {
        await p.evaluate(`(() => { const r = ${RAILS}[${k}]; const body = document.querySelector('.tv-body'); body.scrollTo(0, r.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 4); })()`); await settle(p);
        ok(`${tag}: scrolled to row ${k + 1}: its mark is marked`, (await AT(p)) === k, await AT(p));
      }
      await p.evaluate(() => { const b = document.querySelector('.tv-body'); b.scrollTo(0, b.scrollHeight); }); await settle(p);
      ok(`${tag}: at the end of the page the last row is marked`, (await AT(p)) === s0.rails - 1, await AT(p));
      // nothing measured while scrolling
      const calls = await p.evaluate(async () => { const orig = Element.prototype.getBoundingClientRect; let n = 0; Element.prototype.getBoundingClientRect = function () { n++; return orig.call(this); }; const b = document.querySelector('.tv-body'); for (let i = 0; i < 12; i++) { b.scrollTop = i * 90; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } Element.prototype.getBoundingClientRect = orig; return n; });
      ok(`${tag}: scrolling measures nothing (${calls} measurements over 12 scroll steps)`, calls === 0, calls);
      // a click on a mark
      await p.evaluate(() => document.querySelector('.tv-body').scrollTo(0, 0)); await settle(p);
      const tickAt = (i) => p.evaluate((i) => { const t = document.querySelectorAll('.dc-scrub-ticks i')[i].getBoundingClientRect(); const s = document.querySelector('.dc-scrub').getBoundingClientRect(); return { x: s.left + s.width / 2, y: t.top + t.height / 2 }; }, i);
      let pt = await tickAt(5); await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(150);
      const atClick = await AT(p);
      await p.waitForFunction(`(() => { const r = ${RAILS}[5]; const b = document.querySelector('.tv-body'); return Math.abs(r.getBoundingClientRect().top - b.getBoundingClientRect().top - 12) < 3; })()`, null, { timeout: 4000 }).catch(() => undefined);
      const top5 = await p.evaluate(`(() => { const r = ${RAILS}[5]; const b = document.querySelector('.tv-body'); return r.getBoundingClientRect().top - b.getBoundingClientRect().top; })()`);
      ok(`${tag}: a click on the 6th mark goes to the 6th row (${top5.toFixed(0)} px from the top)`, atClick === 5 && Math.abs(top5 - 12) < 3, { atClick, top5 });
      // a drag
      const a = await tickAt(1), z = await tickAt(7);
      await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x, (a.y + z.y) / 2, { steps: 4 }); await p.mouse.move(z.x, z.y, { steps: 4 }); await p.mouse.up(); await settle(p);
      const d7 = await p.evaluate(`(() => { const r = ${RAILS}[7]; const b = document.querySelector('.tv-body'); return { top: r.getBoundingClientRect().top - b.getBoundingClientRect().top, end: b.scrollTop + b.clientHeight >= b.scrollHeight - 2 }; })()`);
      ok(`${tag}: a drag down the index goes to the 8th row (at the top, or the page at its end)`, (await AT(p)) === 7 && (Math.abs(d7.top - 12) < 3 || (d7.end && d7.top > 12)), { at: await AT(p), d7 });
      // keys
      await p.evaluate(() => document.querySelector('.dc-scrub').focus()); await p.keyboard.press('ArrowUp'); await p.waitForTimeout(800); const ku = await AT(p);
      await p.keyboard.press('Home'); await p.waitForTimeout(800); const kh = await AT(p);
      ok(`${tag}: ↑ and Home on the index go up a row and to the first`, ku === 6 && kh === 0, { ku, kh });
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      if (lang === 'en') await p.screenshot({ path: '/tmp/p02/scrub.png' });
      await ctx.close();
    }
    // every catalogue empty: the rows that need none are left (the tiles, the genre chips, the genres, the film lists) —
    // 4 rows, the index shown; one of them hidden in the home's layout: fewer than 4, the index hidden
    for (const hide of [false, true]) {
      const tag = `${lang} pc 1280 (empty catalogues${hide ? ', the film lists hidden' : ''})`; const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang, count: 0 });
      if (hide) await ctx.addInitScript(() => localStorage.setItem('kt.home.layout', JSON.stringify({ v: 1, order: {}, hidden: { tv: ['lists'] } })));
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-cat'); await p.waitForTimeout(1500);
      const s = await p.evaluate(`(() => ({ rails: ${RAILS}.length, hidden: document.querySelector('.dc-scrub')?.hidden }))()`);
      if (hide) ok(`${tag}: ${s.rails} rows shown — the index is hidden`, s.rails < 4 && s.hidden === true, s);
      else ok(`${tag}: ${s.rails} rows shown — the index is there`, s.rails === 4 && s.hidden === false, s);
      await ctx.close();
    }
    {
      const tag = `${lang} phone 412`; const { ctx, p } = await F.open(br, { pc: false, w: 412, h: 860, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-poster .dc-poster'); await p.waitForTimeout(600);
      ok(`${tag}: no index on the phone`, (await p.$$('.dc-scrub')).length === 0);
      await ctx.close();
    }
  }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
