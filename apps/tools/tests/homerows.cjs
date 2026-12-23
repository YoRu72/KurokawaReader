// node tests/homerows.cjs [en|ar] : the home's rows (src/ui/discover.ts rail and landscape card, src/ui/homeRows.ts),
// with fakes only (catalogue, AniList and pictures made here; nothing else reached):
//   · landscape cards: base x 1.9 wide, the picture 16:9, the title's logo over it (its name when it has none), the
//     name and a line of facts under it; on the computer, the card under the pointer grows a little and glows;
//   · ‹ › turn a row by one screen: the card cut at the far edge comes to the near edge; ‹ is greyed at the start;
//   · keys: → / ← (mirrored right-to-left) walk a row, ↓ goes to the next row, Enter opens the title;
//   · «View all» (the computer) / «See all» (the phone, 48 px tall) opens the whole catalogue;
//   · rows load when near: the anime page's studios are asked only once that row is scrolled near;
//   · the first row of tiles: our own icon and name on a tinted surface (no picture, no other service's art); a tile goes
//     to its row; the «Search or paste link» field at the top sends a word to the search and a magnet to «Add»;
//   · «Hide unreleased» keeps a title not out yet out of the rows and the hero;
//   · «Hide what I have watched» keeps finished titles out of both, each number the title's own; a row with nothing left
//     goes; a title marked from its card stays until the page is drawn again;
//   · the phone: no arrows, rows scroll by touch.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const near = (a, b, e = 1) => Math.abs(a - b) <= e;
const BASE = `(() => { const pr = document.createElement('i'); pr.style.cssText = 'position:fixed;visibility:hidden;width:var(--card-base)'; document.body.append(pr); const b = pr.getBoundingClientRect().width; pr.remove(); return b; })()`;

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    // ---------- the computer
    {
      const tag = `${lang} pc 1280`; const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(500);
      const b = await p.evaluate(BASE);
      const g = await p.evaluate(() => [...document.querySelectorAll('.dc-k-land')[0].querySelectorAll('.dc-land')].slice(0, 4).map((c) => { const r = c.getBoundingClientRect(); const pic = c.querySelector('.kc-pic').getBoundingClientRect(); return { key: c.dataset.key, w: r.width, pw: pic.width, ph: pic.height, logo: !!c.querySelector('img.dc-land-logo'), name: c.querySelector('.dc-land-name')?.textContent ?? '', title: c.querySelector('.kc-title').textContent, sub: c.querySelector('.kc-sub').textContent }; }));
      ok(`${tag}: landscape cards are base x 1.9 (${(b * 1.9).toFixed(0)} px), their picture 16:9`, g.every((c) => near(c.w, b * 1.9) && near(c.ph, (c.pw * 9) / 16, 1)), { b, g });
      ok(`${tag}: a title with a logo shows it over the picture; one without shows its name; name and facts under it`, g[0].logo && !g[1].logo && g[1].name.length > 2 && g.every((c) => c.title.length > 2 && c.sub.length > 2), g);
      // hover: grows and glows
      await p.evaluate(() => document.querySelector('.tv-body').scrollTo(0, 380)); await p.waitForTimeout(200);
      await p.hover('.dc-k-land >> nth=0 >> .dc-land >> nth=1'); await p.waitForTimeout(450);
      const hv = await p.evaluate(() => { const pic = document.querySelectorAll('.dc-k-land')[0].querySelectorAll('.dc-land')[1].querySelector('.kc-pic'); const cs = getComputedStyle(pic); const m = new DOMMatrix(cs.transform); return { scale: m.a, shadow: cs.boxShadow }; });
      ok(`${tag}: the card under the pointer grows a little (x${hv.scale.toFixed(3)}) and glows`, hv.scale > 1.02 && hv.scale < 1.08 && /px/.test(hv.shadow) && hv.shadow !== 'none', hv);
      // arrows
      const row0 = p.locator('.dc-rail >> nth=1'); // (the first title row: the continue row is hidden)
      const st0 = await p.evaluate(() => { const rail = [...document.querySelectorAll('.dc-rail')].find((r) => !r.hidden && r.querySelector('.dc-k-land')); const row = rail.querySelector('.kc-row'); const rr = row.getBoundingClientRect(); const cs = getComputedStyle(row); const rtl = cs.direction === 'rtl'; const padS = parseFloat(cs.paddingInlineStart), padE = parseFloat(cs.paddingInlineEnd);
        const cut = [...row.children].findIndex((c) => { const b = c.getBoundingClientRect(); return rtl ? b.left < rr.left + padE - 1 : b.right > rr.right - padE + 1; });
        return { x: row.scrollLeft, cw: row.clientWidth, cut, prevOff: rail.querySelector('.dc-prev').disabled, padS }; });
      await p.evaluate(() => { const rail = [...document.querySelectorAll('.dc-rail')].find((r) => !r.hidden && r.querySelector('.dc-k-land')); rail.querySelector('.dc-next').click(); }); await p.waitForTimeout(900);
      const st1 = await p.evaluate((cut) => { const rail = [...document.querySelectorAll('.dc-rail')].find((r) => !r.hidden && r.querySelector('.dc-k-land')); const row = rail.querySelector('.kc-row'); const rr = row.getBoundingClientRect(); const cs = getComputedStyle(row); const rtl = cs.direction === 'rtl'; const c = row.children[cut].getBoundingClientRect(); return { x: row.scrollLeft, start: rtl ? rr.right - c.right : c.left - rr.left, padS: parseFloat(cs.paddingInlineStart), prevOff: rail.querySelector('.dc-prev').disabled }; }, st0.cut);
      const moved = Math.abs(st1.x - st0.x);
      ok(`${tag}: ‹ is greyed at the start; › turns the row by a screen (${moved.toFixed(0)} of ${st0.cw} px) and the card that was cut comes to the near edge`, st0.prevOff && !st1.prevOff && moved > st0.cw * 0.55 && moved <= st0.cw && near(st1.start, st1.padS, 3), { st0, st1 });
      await p.evaluate(() => { const rail = [...document.querySelectorAll('.dc-rail')].find((r) => !r.hidden && r.querySelector('.dc-k-land')); rail.querySelector('.dc-prev').click(); }); await p.waitForTimeout(900);
      ok(`${tag}: ‹ turns it back to the start`, await p.evaluate(() => Math.abs([...document.querySelectorAll('.dc-rail')].find((r) => !r.hidden && r.querySelector('.dc-k-land')).querySelector('.kc-row').scrollLeft) < 2));
      // keys
      await p.evaluate(() => document.querySelector('.dc-k-land .dc-land').focus());
      await p.keyboard.press(lang === 'ar' ? 'ArrowLeft' : 'ArrowRight');
      const k1 = await p.evaluate(() => { const a = document.activeElement; return { key: a.dataset.key, idx: [...a.parentElement.children].indexOf(a) }; });
      await p.keyboard.press(lang === 'ar' ? 'ArrowRight' : 'ArrowLeft'); const k0 = await p.evaluate(() => [...document.activeElement.parentElement.children].indexOf(document.activeElement));
      await p.keyboard.press('ArrowDown'); const kd = await p.evaluate(() => ({ cls: document.activeElement.className, row: [...document.querySelectorAll('.kc-row')].indexOf(document.activeElement.parentElement) }));
      await p.keyboard.press('ArrowUp'); const ku = await p.evaluate(() => document.activeElement.classList.contains('dc-land'));
      ok(`${tag}: ${lang === 'ar' ? '← / →' : '→ / ←'} walk the row, ↓ goes to the next row (the tiles), ↑ back`, k1.idx === 1 && k0 === 0 && /dc-cat/.test(kd.cls) && ku, { k1, k0, kd, ku });
      await p.keyboard.press('Enter'); await p.waitForFunction(() => location.hash.startsWith('#/tv/series/'));
      ok(`${tag}: Enter opens the title`, /#\/tv\/series\/tt3/.test(await p.evaluate(() => location.hash)));
      await p.goBack(); await p.waitForSelector('.dc-k-land .dc-land');
      // View all
      const va = await p.evaluate(() => { const b = document.querySelector('.dc-k-land').closest('.dc-rail').querySelector('.dc-all'); const r = b.getBoundingClientRect(); return { text: b.innerText.trim(), h: r.height }; });
      ok(`${tag}: «View all» on the computer, at least 40 px tall`, va.h >= 40 && va.text.length > 2 && (lang === 'ar' || !/^See all/i.test(va.text)), va);
      await p.click('.dc-all >> nth=0'); await p.waitForFunction(() => location.hash.includes('browse'));
      ok(`${tag}: «View all» opens the whole catalogue`, true);
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-cat .dc-cat');
      // tiles
      const tl = await p.evaluate(() => { const cs = [...document.querySelectorAll('.dc-cat')]; return { n: cs.length, imgs: document.querySelectorAll('.dc-k-cat img').length, icons: cs.every((c) => c.querySelector('.dc-cat-ic svg')), labels: cs.map((c) => c.querySelector('b').textContent), bg: cs.map((c) => getComputedStyle(c).backgroundColor), w: cs[0].getBoundingClientRect().width, h: cs[0].getBoundingClientRect().height }; });
      ok(`${tag}: the first row of tiles: ${tl.n} tiles, each an icon and a name on a tinted surface, no picture`, tl.n >= 10 && tl.imgs === 0 && tl.icons && tl.labels.every((x) => x.length > 1) && new Set(tl.bg).size > 2 && near(tl.w, tl.h, 1), tl);
      const warm = tl.bg.filter((c) => { const [r, g, bl] = c.match(/[\d.]+/g).map(Number); return r > bl + 30 && g > bl + 10; });
      ok(`${tag}: no tile is yellow, amber or orange`, warm.length === 0, warm);
      const y0 = await p.evaluate(() => document.querySelector('.tv-body').scrollTop);
      await p.click('.dc-cat >> nth=3'); await p.waitForTimeout(900);
      const y1 = await p.evaluate(() => { const body = document.querySelector('.tv-body'); const rail = [...document.querySelectorAll('.dc-rail')].find((r) => r.getAttribute('aria-label') === document.querySelectorAll('.dc-cat')[3].querySelector('b').textContent); return { y: body.scrollTop, top: rail.getBoundingClientRect().top - body.getBoundingClientRect().top }; });
      ok(`${tag}: a catalogue tile goes to its row`, y1.y > y0 + 100 && y1.top >= -2 && y1.top < 60, { y0, y1 });
      // search field
      await p.evaluate(() => document.querySelector('.tv-body').scrollTo(0, 0));
      const sf = await p.evaluate(() => { const f = document.querySelector('.dc-search'); const i = f.querySelector('input'); const g = f.querySelector('.dc-search-go').getBoundingClientRect(); const fr = f.getBoundingClientRect(); const row = document.querySelector('.view > .filter-chips').getBoundingClientRect(); const hero = document.querySelector('.dc-hero-box').getBoundingClientRect(); const rtl = document.dir === 'rtl'; const chips = [...document.querySelectorAll('.filter-chips .chip')]; const last = chips[chips.length - 1].getBoundingClientRect();
        return { ph: i.placeholder, h: fr.height, gw: g.width, gh: g.height, inRow: fr.top >= row.top - 1 && fr.bottom <= row.bottom + 1, aboveHero: fr.bottom <= hero.top + 1, atEnd: rtl ? fr.right <= last.left + 1 : fr.left >= last.right - 1, w: fr.width, fields: document.querySelectorAll('.view input[type=search]').length, searchTab: chips.some((c) => c.querySelector('svg[data-icon="search"], .ic-search') || /^(Search|بحث)$/.test(c.textContent.trim())), tabs: chips.length }; });
      ok(`${tag}: «${sf.ph}» in the tab row, not over the hero; its button at least 40 px`, sf.ph.length > 4 && sf.h >= 40 && sf.gw >= 40 && sf.gh >= 40 && sf.inRow && sf.aboveHero && sf.w <= 430, sf);
      ok(`${tag}: exactly one search field and no Search tab on the PC home`, sf.fields === 1 && !sf.searchTab && sf.tabs === 4, sf);
      await p.fill('.dc-search input', 'harbour'); await p.press('.dc-search input', 'Enter'); await p.waitForFunction(() => location.hash.includes('tab=search'));
      ok(`${tag}: a word goes to the search`, /q=harbour/.test(await p.evaluate(() => location.hash)));
      await p.waitForSelector('.tv-filters, .anime-grid, .empty', { timeout: 8000 }).catch(() => null);
      const rs = await p.evaluate(() => ({ fields: document.querySelectorAll('.view input[type=search]').length, v: document.querySelector('.dc-search input')?.value, focus: document.activeElement?.classList.contains('dc-search-input'), inRow: !!document.querySelector('.view > .filter-chips > .dc-search'), on: document.querySelectorAll('.filter-chips .chip.on').length }));
      ok(`${tag}: the results view: the same one field, in the tab row, filled in and focused`, rs.fields === 1 && rs.v === 'harbour' && rs.focus && rs.inRow && rs.on === 0, rs);
      await p.keyboard.press('Escape'); await p.waitForFunction(() => location.hash.includes('tab=') && !location.hash.includes('tab=search'), null, { timeout: 4000 }).catch(() => null);
      ok(`${tag}: Esc in the field returns to the previous tab`, !(await p.evaluate(() => location.hash)).includes('tab=search') && await p.evaluate(() => !!document.querySelector('.filter-chips .chip.on')));
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-search input');
      await p.fill('.dc-search input', 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567'); await p.press('.dc-search input', 'Enter');
      // (Asked over the page: the sheet is there with the magnet in it, the home stays under it — its address is never «#/add».)
      const ad = await p.waitForFunction(() => { const x = document.querySelector('.sheet .add-input'); return x ? { v: x.value, hash: location.hash, home: !!document.querySelector('.dc-page') } : null; }, null, { timeout: 8000 }).then((x) => x.jsonValue(), () => null);
      ok(`${tag}: a pasted magnet goes to «Add a download», over the home`, !!ad && ad.v === 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567' && ad.hash === '#/tv?tab=discover' && ad.home, ad);
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ---------- lazy rows (the anime home: the studios asked only when near)
    {
      const tag = `${lang} pc 1280 anime`; const counts = {}; const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang });
      await F.anilist(ctx, counts);
      await p.goto(`${base}#/anime?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(1200);
      const before = counts.studios ?? 0;
      await p.evaluate(() => { const r = [...document.querySelectorAll('.dc-rail')].find((x) => x.querySelector('.dc-k-square:not(.dc-k-cat)')); r.scrollIntoView(); }); await p.waitForTimeout(1500);
      ok(`${tag}: the studios row is asked for only when it comes near (${before} → ${counts.studios ?? 0})`, before === 0 && (counts.studios ?? 0) === 1, counts);
      ok(`${tag}: the anime rows are landscape too (trending first)`, (await p.$$('.dc-k-land')).length >= 5);
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ---------- «Hide unreleased»
    for (const hide of [false, true]) {
      const tag = `${lang} pc «Hide unreleased» ${hide ? 'on' : 'off'}`;
      const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang, settings: { hideUnreleased: hide }, meta: (i, type) => (i === 1 && type === 'series' ? { released: '2099-05-01T00:00:00.000Z', releaseInfo: '2099' } : {}) });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForSelector('.dc-hero-slide'); await p.waitForTimeout(300);
      const has = await p.evaluate(() => ({ cards: document.querySelectorAll('.dc-land[data-key="tt300001"]').length, hero: document.querySelectorAll('.dc-hero-slide[data-key="tt300001"]').length }));
      ok(`${tag}: the title not out yet is ${hide ? 'left out of' : 'in'} the rows and the hero`, hide ? has.cards === 0 && has.hero === 0 : has.cards > 0 && has.hero === 1, has);
      await ctx.close();
    }
    // ---------- «Hide what I have watched» (library/hideSeen.ts): two series and every film marked seen, a series begun
    for (const hide of [false, true]) {
      const tag = `${lang} pc «Hide what I have watched» ${hide ? 'on' : 'off'}`; const { ctx, p } = await F.open(br, { pc: true, w: 1280, h: 860, lang });
      await ctx.addInitScript((on) => { if (localStorage.getItem('kt.tv.seen')) return; const films = Array.from({ length: 14 }, (_, i) => [`tt31000${i + 7}`, 1]); localStorage.setItem('kt.tv.seen', JSON.stringify({ tt300000: 1, tt300001: 1, 'tt300003:1:1': 1, ...Object.fromEntries(films) })); localStorage.setItem('kt.home.layout', JSON.stringify({ v: 1, hideSeen: on })); }, hide);
      const see = () => p.evaluate(() => { const shown = (k) => { const r = document.querySelector(`.dc-rail[data-row="${k}"]`); return !!r && r.offsetParent !== null; }; const row = [...document.querySelectorAll('.dc-rail[data-row="series:top"] .dc-land')]; return { first: row.slice(0, 3).map((c) => c.dataset.key), badge: (row[0]?.querySelector('.dc-badge')?.textContent ?? '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)), marked: !!row[0]?.classList.contains('kc-watched-on'), hero: [...new Set([...document.querySelectorAll('.dc-hero-slide')].map((x) => x.dataset.key))], films: ['movie:top', 'movie:year', 'movie:rated'].map(shown) }; });
      const land = async (first = '') => { await p.waitForSelector('.dc-hero-slide'); await p.waitForFunction((f) => { const rs = ['series:top', 'movie:top', 'movie:year', 'movie:rated'].map((k) => document.querySelector(`.dc-rail[data-row="${k}"]`)); return rs.every((r) => r && (r.hidden || r.dataset.state === 'ready')) && (!f || !!rs[0].querySelector(f)); }, first, { timeout: 15000 }).catch(() => undefined); };
      await p.goto(`${base}#/tv?tab=discover`); await land(); const a = await see();
      if (!hide) ok(`${tag}: every title in its place, the films' rows shown`, a.first.join() === 'tt300000,tt300001,tt300002' && a.badge === '#1' && a.films.every(Boolean) && a.hero.includes('tt300000'), a);
      else {
        ok(`${tag}: what was watched is out of the rows and the hero; a series begun stays; the numbers stay the titles' own`, a.first.join() === 'tt300002,tt300003,tt300004' && a.badge === '#3' && a.hero.length > 2 && !a.hero.some((k) => k === 'tt300000' || k === 'tt300001' || k.startsWith('tt31')), a);
        ok(`${tag}: a row with nothing left is not shown`, a.films.every((x) => !x), a.films);
        await p.click('.dc-rail[data-row="series:top"] .dc-land >> nth=0', { button: 'right' }); await p.waitForSelector('.lib-menu'); await p.waitForFunction(() => !document.querySelector('.lib-menu-wait'));
        await p.locator('.lib-menu [role="menuitem"], .lib-menu button').filter({ hasText: lang === 'ar' ? /كمُشاهَد/ : /mark all watched/i }).first().click(); await land('.dc-land.kc-watched-on'); const b = await see();
        ok(`${tag}: marked from its card, a title keeps its place, with its mark`, b.first[0] === 'tt300002' && b.marked, b);
        await p.evaluate(() => { location.hash = '#/tv?tab=browse'; }); await p.waitForFunction(() => !document.querySelector('.dc-rail[data-row="series:top"]')); await p.evaluate(() => { location.hash = '#/tv?tab=discover'; }); await land(); const c = await see();
        ok(`${tag}: …and is gone the next time the page is drawn`, c.first[0] === 'tt300003' && c.badge === '#4' && c.hero.length > 2 && !c.hero.includes('tt300002'), c);
      }
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ---------- the phone: poster rows as before
    for (const [vw, vh] of [[360, 800], [412, 860]]) {
      const tag = `${lang} phone ${vw}`; const { ctx, p } = await F.open(br, { pc: false, w: vw, h: vh, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-poster .dc-poster'); await p.waitForTimeout(400);
      const b = await p.evaluate(BASE);
      // (The first poster row that shows: «Picked for you» sits above it on the phone too, hidden and empty until there is a pick.)
      const ph = await p.evaluate(() => { const rail = [...document.querySelectorAll('.dc-rail')].find((r) => !r.hidden && r.querySelector('.dc-k-poster .dc-poster')); const arrows = [...rail.querySelectorAll('.dc-arrow')].map((a) => getComputedStyle(a).display); const all = rail.querySelector('.dc-all'); const c = rail.querySelector('.dc-poster').getBoundingClientRect(); const row = rail.querySelector('.kc-row'); return { arrows, allH: all ? all.getBoundingClientRect().height : 0, w: c.width, ox: getComputedStyle(row).overflowX, scrollable: row.scrollWidth > row.clientWidth, land: !!document.querySelector('.dc-land'), search: !!document.querySelector('.dc-search'), cats: !!document.querySelector('.dc-cat') }; });
      ok(`${tag}: poster rows, no landscape cards, no search pill, no tile row`, !ph.land && !ph.search && !ph.cats, ph);
      const pt = await p.evaluate(() => ({ fields: document.querySelectorAll('.dc-search, .dc-search-input').length, tabs: [...document.querySelectorAll('.filter-chips .chip')].map((c) => c.textContent.trim()).length }));
      ok(`${tag}: one line of four tabs, Search a button of the bar, no search field on the home`, pt.fields === 0 && pt.tabs === 4 && !!(await p.$('.topbar .hd-search')), pt);
      ok(`${tag}: no arrows; «See all» at least 48 px tall`, ph.arrows.every((d) => d === 'none') && ph.allH >= 48, ph);
      ok(`${tag}: a poster is the phone's base wide, the row scrolls by touch`, near(ph.w, b) && ph.ox === 'auto' && ph.scrollable, { b, ph });
      ok(`${tag}: no index on the phone`, (await p.$$('.dc-scrub')).length === 0);
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
