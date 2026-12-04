// node tests/libwalk.cjs [en|ar] [--shots <dir>] : profiles, collections, the home layout, continue watching and the
// library's sort/filter walked in the app (dist/), with made-up titles and fakes only (tests/homefix.cjs):
//   computer 1280 — the menu's profile button; a card's menu (right-click): «Add to collection» (a new list, its switch),
//   the list as a home row; «Remove from continue watching» and Undo; «Customize home»: the first row locked, a row moved
//   by Alt+↑ (the page follows), the hero off, compact, «Reset layout» and Undo; the library: sort/filter chips kept
//   after a reload, the toolbar's one field filters it; profiles: add one, give it a PIN (typed twice on the pad), the
//   chooser, a wrong PIN (tries left), the right one → the new profile, empty (its own library and collections);
//   back to the first; «Who is watching?» at the start;
//   phone 412 / 360 — the settings card (profile, continue watching, collections; nothing about the home's rows), the
//   library's chips and its collection rows, a long press on a card → its menu; no «Customize home»; targets 48 px.
// Never a native dialog; no yellow, amber or orange in the avatars; right-to-left in Arabic. Shots only with --shots.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(650); await p.screenshot({ path: path.join(SHOTS, `P12-${name}.png`) }); };
// (Each P12 dialog: its surface fully opaque, its text at least 4.5:1 against what is really behind it, and nothing of the
// page reachable through it — every point sampled over it belongs to it. Read once its opening animation is over.)
async function surface(p, tag, sel, what) {
  await p.waitForTimeout(650);
  const r = await p.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').pop(); if (!el) return { missing: true };
    const rgba = (c) => { const m = c.match(/[\d.]+/g); if (!m) return [0, 0, 0, 0]; const [r, g, b, a] = m.map(Number); return [r, g, b, a === undefined ? 1 : a]; };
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
const NOW = Date.now();
// (Made-up titles in the library and a part-watched episode: what an install has before profiles.)
const seed = { 'kt.tv.watchlist': JSON.stringify([
  { id: 'tt300001', type: 'series', name: 'Glass Harbour', year: '2021', rating: '7.4', added: NOW - 5000 },
  { id: 'tt310002', type: 'movie', name: 'Echo Valley', year: '2019', rating: '8.1', added: NOW - 4000 },
  { id: 'tt300003', type: 'series', name: 'Paper Comets', year: '2024', added: NOW - 3000 },
  { id: 'tt310004', type: 'movie', name: 'Lumen Street', year: '2022', rating: '6.9', added: NOW - 2000 }]),
  'kt.tv.seen': JSON.stringify({ 'tt310002': NOW - 9000 }),
  'kt.player.memory': JSON.stringify({ '/v/glass-01.mkv': { pos: 700, duration: 1500, at: NOW - 1000, imdbId: 'tt300001', season: 1, episode: 1, show: 'Glass Harbour', cover: 'https://img.example/bg/1.png' } }) };
const warm = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number); return r > b + 30 && g > b + 10; };
async function open(br, o, extra = {}) {
  const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: o.theme ?? 'dark' } });
  await ctx.addInitScript(({ seed, extra }) => { if (localStorage.getItem('kt.test.seeded')) return; localStorage.setItem('kt.test.seeded', '1'); for (const [k, v] of Object.entries({ ...seed, ...extra })) localStorage.setItem(k, v); }, { seed, extra });
  p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
  return { ctx, p };
}
const small = (sel, min) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.w < ${min} - 0.5 || x.h < ${min} - 0.5)`;

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    // ================= the computer
    {
      const tag = `${lang} pc1280`; const { ctx, p } = await open(br, { pc: true, w: 1280, h: 860, lang });
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(600);
      const reg = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.profiles')));
      ok(`${tag}: migration: one profile, the old stores read as its own (watchlist untouched)`, reg.list.length === 1 && reg.active === 'p1' && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tv.watchlist')).length)) === 4, reg);
      ok(`${tag}: the menu has the profile button`, await p.evaluate(() => !!document.querySelector('.nav-rail .rail-profile .prof-av')));
      // continue watching: the part-watched episode; its menu takes it off, Undo puts it back
      await p.waitForSelector('.dc-cont'); const cw0 = await p.evaluate(() => document.querySelectorAll('.dc-cont').length);
      ok(`${tag}: continue watching shows the part-watched episode`, cw0 === 1, cw0);
      await p.click('.dc-cont', { button: 'right' }); await p.waitForSelector('.lib-menu');
      const menu = await p.evaluate(() => [...document.querySelectorAll('.lib-menu .dest-row')].map((b) => b.textContent.trim()));
      ok(`${tag}: a card's menu: open, add to collection, remove from continue watching (last)`, menu.length === 3, menu);
      await surface(p, tag, '.lib-menu', 'card menu'); await shot(p, `cw-menu-pc-${lang}`);
      await p.click('.lib-menu .dest-row.danger'); await p.waitForTimeout(300);
      ok(`${tag}: removed from continue watching`, await p.evaluate(() => [...document.querySelectorAll('.dc-cont')].every((c) => c.offsetParent === null)));
      await p.click('.undo-snack[data-mode=undo] .toast-act'); await p.waitForTimeout(400);
      ok(`${tag}: Undo puts it back`, await p.evaluate(() => [...document.querySelectorAll('.dc-cont')].some((c) => c.offsetParent !== null)));
      // add to collection from a catalogue card
      await p.click('.dc-k-land .dc-land >> nth=0', { button: 'right' }); await p.waitForSelector('.lib-menu');
      await p.click('.lib-menu .dest-row >> nth=1'); await p.waitForSelector('.col-add');
      await p.fill('.col-add .col-new-input', lang === 'ar' ? 'سهرة الجمعة' : 'Friday night'); await p.click('.col-add .col-new-go'); await p.waitForTimeout(200);
      const added = await p.evaluate(() => ({ on: [...document.querySelectorAll('.col-add .switch-row input')].map((i) => i.checked), store: JSON.parse(localStorage.getItem('kt.collections')) }));
      ok(`${tag}: «Add to collection»: a new list made, the title in it (its switch on)`, added.on.length === 1 && added.on[0] && added.store.lists[0].items.length === 1, added);
      await surface(p, tag, '.col-add', '«Add to collection»'); await shot(p, `collection-add-pc-${lang}`);
      await p.keyboard.press('Escape');
      await p.reload(); await p.waitForSelector('.dc-col-rail .dc-land'); await p.waitForTimeout(300);
      const colRow = await p.evaluate(() => { const r = document.querySelector('.dc-col-rail'); const rails = [...document.querySelectorAll('.dc-page > .dc-rail')].filter((x) => x.offsetParent !== null); return { name: r.getAttribute('aria-label'), idx: rails.indexOf(r) }; });
      ok(`${tag}: the collection is a row on the home, after continue watching`, colRow.idx === 1, colRow);
      await p.evaluate(() => document.querySelector('.dc-col-rail').scrollIntoView()); await shot(p, `collection-row-pc-${lang}`);
      // the home layout
      ok(`${tag}: «Customize home» at the page's foot`, await p.evaluate(() => !!document.querySelector('.dc-foot .dc-customize')));
      await p.click('.dc-customize'); await p.waitForSelector('.hl-sheet .hl-row');
      const hl = await p.evaluate(() => { const rows = [...document.querySelectorAll('.hl-row')]; return { n: rows.length, locked: rows[0].classList.contains('hl-locked'), k: rows.map((r) => r.dataset.k) }; });
      ok(`${tag}: the editor lists every row, the first (continue watching) locked`, hl.n >= 10 && hl.locked && hl.k[0] === 'cont', hl);
      await surface(p, tag, '.hl-sheet', 'home layout editor'); await shot(p, `home-layout-pc-${lang}`);
      const target = hl.k[3];
      await p.focus(`.hl-row[data-k="${target}"] .hl-handle`); await p.keyboard.press('Alt+ArrowUp'); await p.waitForTimeout(200);
      const moved = await p.evaluate((k) => ({ list: [...document.querySelectorAll('.hl-row')].map((r) => r.dataset.k).indexOf(k), page: [...document.querySelectorAll('.dc-page > [data-row]')].map((r) => r.dataset.row).indexOf(k), focus: document.activeElement.closest('.hl-row')?.dataset.k }), target);
      ok(`${tag}: Alt+↑ moves a row up — the list and the page follow, the focus stays on it`, moved.list === 2 && moved.page === 2 && moved.focus === target, moved);
      await p.focus(`.hl-row[data-k="${hl.k[1]}"] .hl-handle`); await p.keyboard.press('Alt+ArrowUp'); await p.waitForTimeout(150);
      ok(`${tag}: nothing goes above the locked row`, await p.evaluate(() => document.querySelectorAll('.hl-row')[0].dataset.k === 'cont'));
      // drag
      const b1 = await p.locator(`.hl-row >> nth=5 >> .hl-handle`).boundingBox(); const b2 = await p.locator('.hl-row >> nth=2').boundingBox(); const dk = await p.evaluate(() => document.querySelectorAll('.hl-row')[5].dataset.k);
      await p.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2); await p.mouse.down(); await p.mouse.move(b1.x + b1.width / 2, b2.y + 4, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(200);
      ok(`${tag}: a row dragged by its handle lands where it is dropped`, await p.evaluate((k) => [...document.querySelectorAll('.hl-row')].findIndex((r) => r.dataset.k === k) === 2, dk));
      await p.click('.hl-hero input'); await p.waitForTimeout(150);
      ok(`${tag}: the hero switched off`, await p.evaluate(() => getComputedStyle(document.querySelector('.dc-hero-box')).display === 'none'));
      await p.click('.hl-density .segmented button >> nth=1'); await p.waitForTimeout(150);
      ok(`${tag}: compact rows: smaller cards`, await p.evaluate(() => document.querySelector('.dc-page').classList.contains('dc-compact')));
      await p.click(`.hl-row[data-k="genres"] input[role=switch]`); await p.waitForTimeout(150);
      ok(`${tag}: a row switched off is hidden on the page`, await p.evaluate(() => getComputedStyle(document.querySelector('.dc-page > [data-row="genres"]')).display === 'none'));
      const ts = await p.evaluate(new Function(`return ${small('.hl-sheet button, .hl-sheet input[role=switch]', 40)}`));
      ok(`${tag}: the editor's buttons are at least 40 px`, ts.filter((x) => !/switch|^$/.test(x.c) || x.h < 20).length === 0, ts);
      await p.click('.hl-reset'); await p.waitForTimeout(200);
      const rs = await p.evaluate(() => ({ hero: getComputedStyle(document.querySelector('.dc-hero-box')).display !== 'none', compact: document.querySelector('.dc-page').classList.contains('dc-compact'), genres: getComputedStyle(document.querySelector('.dc-page > [data-row="genres"]')).display !== 'none', order: [...document.querySelectorAll('.hl-row')].map((r) => r.dataset.k).join() }));
      ok(`${tag}: «Reset layout»: hero back, comfortable, every row, default order`, rs.hero && !rs.compact && rs.genres && rs.order === hl.k.join(), rs);
      await p.click('.undo-snack[data-mode=undo] .toast-act'); await p.waitForTimeout(300);
      ok(`${tag}: Undo of the reset: the layout as it was`, await p.evaluate(() => document.querySelector('.dc-page').classList.contains('dc-compact') && getComputedStyle(document.querySelector('.dc-hero-box')).display === 'none'));
      await p.keyboard.press('Escape'); await p.reload(); await p.waitForSelector('.dc-page [data-row]'); await p.waitForTimeout(300);
      ok(`${tag}: the layout is kept after a reload`, await p.evaluate(() => document.querySelector('.dc-page').classList.contains('dc-compact')));
      await p.click('.dc-customize'); await p.waitForSelector('.hl-reset'); await p.click('.hl-reset'); await p.keyboard.press('Escape');
      // the library
      await p.goto(`${base}#/tv?tab=watchlist`); await p.waitForSelector('.lib-bar .lib-sf'); await p.waitForTimeout(200);
      const names = () => p.evaluate(() => [...document.querySelectorAll('.lib-grid .anime-title')].map((x) => x.textContent));
      ok(`${tag}: the library, newest added first`, (await names()).join() === 'Lumen Street,Paper Comets,Echo Valley,Glass Harbour', await names());
      const barH = await p.evaluate(() => document.querySelector('.lib-bar').getBoundingClientRect().height);
      ok(`${tag}: the library's bar is one row («Sort and filter», the sort in force)`, barH <= 56, barH);
      const g = (i, n) => `.lib-sheet .lib-group >> nth=${i} >> .chip >> nth=${n}`;
      await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-group');
      ok(`${tag}: «Sort and filter» opens as a menu beside its button`, await p.evaluate(() => document.querySelector('.lib-sheet').classList.contains('as-menu')));
      await p.click(g(0, 1)); await p.click(g(1, 2));
      await surface(p, tag, '.lib-sheet', '«Sort and filter»'); await shot(p, `library-sheet-pc-${lang}`);
      await p.click('.lib-done'); await p.waitForTimeout(150);
      ok(`${tag}: title order and films only`, (await names()).join() === 'Echo Valley,Lumen Street', await names());
      const badge = await p.evaluate(() => ({ n: document.querySelector('.lib-badge')?.textContent, chips: document.querySelectorAll('.lib-active-chip').length }));
      ok(`${tag}: the button counts the active filters; each is a removable chip`, badge.n === '1' && badge.chips === 1, badge);
      await p.reload(); await p.waitForSelector('.lib-active-chip'); await p.waitForTimeout(200);
      ok(`${tag}: the order and filter are remembered`, (await names()).join() === 'Echo Valley,Lumen Street', await names());
      await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-group'); await p.click(g(2, 2)); await p.click('.lib-done');
      ok(`${tag}: not watched: the film seen is left out`, (await names()).join() === 'Lumen Street', await names());
      await p.click('.lib-active-chip >> nth=1'); await p.click('.lib-active-chip >> nth=0'); await p.waitForTimeout(100);
      ok(`${tag}: a filter chip's × takes it off`, (await p.evaluate(() => document.querySelectorAll('.lib-active-chip').length)) === 0 && (await names()).length === 4);
      await p.fill('.dc-search input', 'harb'); await p.waitForTimeout(200);
      const one = await p.evaluate(() => document.querySelectorAll('.view input[type=search]').length);
      ok(`${tag}: one search field; it filters the library`, one === 1 && (await names()).join() === 'Glass Harbour', { one, n: await names() });
      await p.fill('.dc-search input', '');
      await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-col-chip'); await p.click('.lib-sheet .lib-col-chip'); await p.click('.lib-done'); await p.waitForTimeout(150);
      ok(`${tag}: a collection chosen shows that collection`, (await names()).length === 1);
      const lt = await p.evaluate(new Function(`return ${small('.lib-bar button', 40)}`));
      ok(`${tag}: the library's buttons are at least 40 px`, lt.length === 0, lt);
      await p.click('.lib-sf'); await p.waitForSelector('.lib-reset'); await p.click('.lib-reset'); await p.click('.lib-done'); await shot(p, `library-pc-${lang}`);
      // profiles
      await p.click('.nav-rail .rail-profile'); await p.waitForSelector('.prof-chooser .prof-card');
      await p.click('.prof-manage'); await p.waitForSelector('.prof-manage-sheet .prof-add');
      await p.click('.prof-add'); await p.waitForSelector('.prof-edit .prof-name-input');
      await p.fill('.prof-edit .prof-name-input', lang === 'ar' ? 'منى' : 'Mina'); await p.click('.prof-edit .prof-swatch >> nth=2'); await p.click('.prof-edit .prof-glyph >> nth=1'); await p.click('.prof-save');
      await p.waitForFunction(() => document.querySelectorAll('.prof-manage-sheet .prof-row').length === 2);
      await p.click('.prof-manage-sheet .prof-row >> nth=1 >> .icon-btn >> nth=0'); await p.waitForSelector('.prof-edit .prof-pin-set');
      await p.click('.prof-pin-set'); await p.waitForSelector('.prof-pin .pin-key');
      for (const d of '2468') await p.click(`.pin-key[aria-label="${d}"]`); await p.waitForTimeout(100);
      await surface(p, tag, '.pin-box', 'PIN pad'); await shot(p, `pin-set-pc-${lang}`);
      await p.keyboard.type('2468'); await p.waitForSelector('.prof-pin', { state: 'detached' });
      await p.waitForFunction(() => /"pin"/.test(localStorage.getItem('kt.profiles')), null, { timeout: 5000 }).catch(() => undefined);
      const pinStore = await p.evaluate(() => localStorage.getItem('kt.profiles'));
      ok(`${tag}: a PIN typed twice is kept hashed (never the digits)`, /"pin":\{"salt":"[0-9a-f]{32}","hash":"[0-9a-f]{64}"/.test(pinStore) && !pinStore.includes('2468'), pinStore.slice(0, 200));
      await surface(p, tag, '.prof-edit', 'profile edit'); await shot(p, `profile-edit-pc-${lang}`);
      await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      const cards = await p.evaluate(() => [...document.querySelectorAll('.prof-card')].map((c) => ({ n: c.querySelector('.prof-name').textContent, lock: !!c.querySelector('.prof-meta svg'), bg: getComputedStyle(c.querySelector('.prof-av')).backgroundColor, dir: getComputedStyle(c).direction })));
      ok(`${tag}: «Who is watching?»: two profiles, the new one locked`, cards.length === 2 && !cards[0].lock && cards[1].lock, cards);
      ok(`${tag}: no yellow, amber or orange avatars`, cards.every((c) => !warm(c.bg)), cards);
      ok(`${tag}: ${lang === 'ar' ? 'right-to-left' : 'left-to-right'}`, cards.every((c) => c.dir === (lang === 'ar' ? 'rtl' : 'ltr')));
      await surface(p, tag, '.prof-chooser', '«Who is watching?»'); await shot(p, `profile-chooser-pc-${lang}`);
      await p.click('.prof-card >> nth=1'); await p.waitForSelector('.prof-pin .pin-key');
      await p.keyboard.type('1111'); await p.waitForTimeout(400);
      const wrong = await p.evaluate(() => document.querySelector('.pin-msg').textContent);
      ok(`${tag}: a wrong PIN says how many tries are left`, /4/.test(wrong), wrong);
      await shot(p, `pin-wrong-pc-${lang}`);
      await Promise.all([p.waitForEvent('load'), p.keyboard.type('2468')]); await p.waitForSelector('.nav-rail .rail-profile'); await p.waitForTimeout(400);
      const now = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.profiles')).active);
      ok(`${tag}: the right PIN → the new profile in use (the page started again)`, now !== 'p1', now);
      ok(`${tag}: «Who is watching?» at that start (several profiles, ask at start)`, await p.evaluate(() => !!document.querySelector('.prof-chooser')));
      await p.click('.prof-card.on'); await p.waitForSelector('.prof-pin .pin-key'); await p.keyboard.type('2468'); await p.waitForSelector('.prof-chooser', { state: 'detached' });
      await p.goto(`${base}#/tv?tab=watchlist`); await p.waitForSelector('.lib-bar'); await p.waitForTimeout(200);
      const iso = await p.evaluate(() => ({ grid: document.querySelectorAll('.lib-grid .anime-card').length, cols: JSON.parse(localStorage.getItem('kt.p.' + JSON.parse(localStorage.getItem('kt.profiles')).active + '.collections') ?? '{"lists":[]}').lists.length }));
      ok(`${tag}: the new profile's library and collections are its own (empty)`, iso.grid === 0 && iso.cols === 0, iso);
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-k-land .dc-land'); await p.waitForTimeout(500);
      ok(`${tag}: …and its continue watching too`, await p.evaluate(() => document.querySelector('.dc-page > [data-row="cont"]').hidden));
      // back to the first: its data as it was
      await p.click('.nav-rail .rail-profile'); await p.waitForSelector('.prof-chooser .prof-card');
      await Promise.all([p.waitForEvent('load'), p.click('.prof-card >> nth=0')]); await p.waitForSelector('.prof-chooser .prof-card'); await p.click('.prof-card.on'); await p.waitForSelector('.prof-chooser', { state: 'detached' });
      await p.goto(`${base}#/tv?tab=watchlist`); await p.waitForSelector('.lib-grid'); await p.waitForTimeout(200);
      ok(`${tag}: back on profile 1: its library and collection as they were`, (await p.evaluate(() => document.querySelectorAll('.lib-grid .anime-card').length)) >= 1 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.collections')).lists.length)) === 1);
      ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ================= phones
    for (const w of [412, 360]) {
      const tag = `${lang} phone${w}`;
      const col = JSON.stringify({ v: 1, lists: [{ id: 'c1', name: lang === 'ar' ? 'سهرة الجمعة' : 'Friday night', home: true, created: 1, items: [{ kind: 'tv', id: 'tt300001', type: 'series', name: 'Glass Harbour', added: 1 }, { kind: 'anime', id: '142', name: 'Northbound Lanterns', added: 2 }] }] });
      const { ctx, p } = await open(br, { pc: false, w, h: 860, lang }, { 'kt.collections': col });
      await p.goto(`${base}#/settings/library`); await p.waitForSelector('#library .prof-now'); await p.waitForTimeout(300);
      const st = await p.evaluate(() => { const c = document.querySelector('#library'); return { text: c.textContent, cw: !!c.querySelector('input[type=checkbox]'), colBtn: !!c.querySelector('.col-manage-btn'), sw: !!c.querySelector('.prof-switch') }; });
      ok(`${tag}: settings: profile (switch, manage), continue watching, collections`, st.cw && st.colBtn && st.sw, st);
      ok(`${tag}: settings: nothing about the home's rows on a phone`, !/Customize home|تخصيص الصفحة الرئيسة|Featured title|العنوان المميَّز/.test(st.text));
      await p.evaluate(() => document.querySelector('#library').scrollIntoView()); await shot(p, `settings-phone${w}-${lang}`);
      const sts = await p.evaluate(new Function(`return ${small('#library .btn', 40)}`));
      ok(`${tag}: settings buttons at least 40 px`, sts.length === 0, sts);
      // the library
      await p.goto(`${base}#/tv?tab=watchlist`); await p.waitForSelector('.lib-bar .lib-sf'); await p.waitForTimeout(300);
      const lib = await p.evaluate(() => ({ rows: document.querySelectorAll('.lib-col-row').length, cards: document.querySelectorAll('.lib-col-row .kc').length, grid: document.querySelectorAll('.lib-grid .kc').length, fields: document.querySelectorAll('.view input[type=search]').length }));
      ok(`${tag}: the library shows the collection as a row over the titles (a tv title and an anime)`, lib.rows === 1 && lib.cards === 2 && lib.grid === 4, lib);
      ok(`${tag}: no search field in the library (the phone has its Search tab)`, lib.fields === 0, lib);
      const pt = await p.evaluate(new Function(`return ${small('.lib-bar button, .lib-col-head button', 48)}`));
      ok(`${tag}: the library's controls are 48 px`, pt.length === 0, pt);
      const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('.lib-top')].some((r) => r.scrollWidth > r.clientWidth + 1));
      ok(`${tag}: nothing runs off the screen`, !over);
      const ph = await p.evaluate(() => document.querySelector('.lib-bar').getBoundingClientRect().height);
      ok(`${tag}: the library's bar is one compact row`, ph <= 64, ph);
      await shot(p, `library-phone${w}-${lang}`);
      await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-group');
      const sh = await p.evaluate(() => { const s = document.querySelector('.lib-sheet'); const b = [...s.querySelectorAll('.sheet-actions .btn')].map((x) => Math.round(x.getBoundingClientRect().width)); return { menu: s.classList.contains('as-menu'), groups: s.querySelectorAll('.lib-group').length, b, edit: !!s.querySelector('.lib-col-edit') }; });
      ok(`${tag}: «Sort and filter» is a bottom sheet: sort, type, watched, collection (with its edit), «Reset» and «Done» of equal width`, !sh.menu && sh.groups === 4 && sh.edit && sh.b.length === 2 && Math.abs(sh.b[0] - sh.b[1]) <= 1, sh);
      const sk = await p.evaluate(new Function(`return ${small('.lib-sheet button', 48)}`));
      ok(`${tag}: its controls 48 px`, sk.filter((x) => !/icon-btn/.test(x.c) || x.w < 40).length === 0, sk);
      await p.click('.lib-sheet .lib-group >> nth=1 >> .chip >> nth=1');
      await surface(p, tag, '.lib-sheet', '«Sort and filter»');
      if (w === 412) await shot(p, `library-sheet-phone412-${lang}`);
      await p.click('.lib-reset'); await p.click('.lib-done'); await p.waitForTimeout(200);
      // a long press → the card's menu
      const card = await p.locator('.lib-grid .kc >> nth=0').boundingBox();
      await p.touchscreen.tap(1, 1).catch(() => undefined);
      await p.dispatchEvent('.lib-grid .kc >> nth=0', 'pointerdown', { button: 0, clientX: card.x + 20, clientY: card.y + 20, pointerType: 'touch' }); await p.waitForTimeout(650);
      await p.dispatchEvent('.lib-grid .kc >> nth=0', 'pointerup', { button: 0, pointerType: 'touch' });
      await p.waitForSelector('.lib-menu .dest-row');
      ok(`${tag}: a long press opens the card's menu (as a sheet)`, await p.evaluate(() => !document.querySelector('.lib-menu').classList.contains('as-menu')));
      await p.click('.lib-menu .dest-row >> nth=1'); await p.waitForSelector('.col-add .switch-row');
      ok(`${tag}: «Add to collection» from it: the list with its switch`, await p.evaluate(() => document.querySelectorAll('.col-add .switch-row input[role=switch]').length === 1));
      await surface(p, tag, '.col-add', '«Add to collection»'); await shot(p, `collection-add-phone${w}-${lang}`);
      const at = await p.evaluate(new Function(`return ${small('.col-add .btn, .col-add input[type=text]', 48)}`));
      ok(`${tag}: its controls 48 px`, at.length === 0, at);
      await p.keyboard.press('Escape');
      // the home: no «Customize home»
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-page .dc-poster'); await p.waitForTimeout(300);
      ok(`${tag}: the phone's home has no «Customize home»`, await p.evaluate(() => !document.querySelector('.dc-customize')));
      // the chooser and the PIN pad on a phone
      await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('kt.profiles')); r.list.push({ id: 'p2', name: 'Sam', color: 3, glyph: 2, created: 1 }); localStorage.setItem('kt.profiles', JSON.stringify(r)); });
      await p.reload(); await p.waitForSelector('.prof-chooser .prof-card'); await p.waitForTimeout(200);
      const ch = await p.evaluate(new Function(`return ${small('.prof-chooser button', 48)}`));
      ok(`${tag}: «Who is watching?» at the start; its buttons 48 px`, ch.length === 0, ch);
      await surface(p, tag, '.prof-chooser', '«Who is watching?»'); await shot(p, `profile-chooser-phone${w}-${lang}`);
      await p.click('.prof-manage'); await p.waitForSelector('.prof-manage-sheet .prof-row');
      await p.click('.prof-manage-sheet .prof-row >> nth=1 >> .icon-btn >> nth=0'); await p.waitForSelector('.prof-edit .prof-pin-set'); await p.click('.prof-pin-set'); await p.waitForSelector('.pin-key');
      const pk = await p.evaluate(new Function(`return ${small('.prof-pin button', 48)}`));
      ok(`${tag}: the PIN pad's keys at least 48 px`, pk.length === 0, pk);
      await surface(p, tag, '.pin-box', 'PIN pad'); await shot(p, `pin-phone${w}-${lang}`);
      await p.click('.pin-cancel');
      ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  // ================= the light theme: the same dialogs, opaque and readable there too
  for (const lang of LANGS) for (const pc of [true, false]) {
    const tag = `${lang} ${pc ? 'pc1280' : 'phone412'} light`; const { ctx, p } = await open(br, { pc, w: pc ? 1280 : 412, h: 860, lang, theme: 'light' }, { 'kt.collections': JSON.stringify({ v: 1, lists: [{ id: 'c1', name: 'Friday night', home: true, created: 1, items: [{ kind: 'tv', id: 'tt300001', type: 'series', name: 'Glass Harbour', added: 1 }] }] }) });
    await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-page .dc-poster'); await p.waitForTimeout(500);
    ok(`${tag}: the light theme is in use`, await p.evaluate(() => { const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number); return r + g + b > 600; }));
    if (pc) { await p.click('.dc-customize'); await p.waitForSelector('.hl-sheet .hl-row'); await surface(p, tag, '.hl-sheet', 'home layout editor'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    await p.goto(`${base}#/tv?tab=watchlist`); await p.waitForSelector('.lib-sf'); await p.click('.lib-sf'); await p.waitForSelector('.lib-sheet .lib-group'); await surface(p, tag, '.lib-sheet', '«Sort and filter»'); await p.click('.lib-done');
    const c0 = p.locator('.lib-grid .kc >> nth=0'); if (pc) await c0.click({ button: 'right' }); else { const b = await c0.boundingBox(); await p.dispatchEvent('.lib-grid .kc >> nth=0', 'pointerdown', { button: 0, clientX: b.x + 20, clientY: b.y + 20, pointerType: 'touch' }); await p.waitForTimeout(650); await p.dispatchEvent('.lib-grid .kc >> nth=0', 'pointerup', { button: 0, pointerType: 'touch' }); }
    await p.waitForSelector('.lib-menu .dest-row'); await surface(p, tag, '.lib-menu', 'card menu');
    await p.click('.lib-menu .dest-row >> nth=1'); await p.waitForSelector('.col-add .switch-row'); await surface(p, tag, '.col-add', '«Add to collection»'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await p.goto(`${base}#/settings/library`); await p.waitForSelector('.prof-switch'); await p.click('.prof-switch'); await p.waitForSelector('.prof-chooser .prof-card'); await surface(p, tag, '.prof-chooser', '«Who is watching?»');
    await p.click('.prof-manage'); await p.waitForSelector('.prof-manage-sheet .prof-row'); await surface(p, tag, '.prof-manage-sheet', 'profiles managed');
    await p.click('.prof-manage-sheet .prof-row >> nth=0 >> .icon-btn >> nth=0'); await p.waitForSelector('.prof-edit .prof-pin-set'); await surface(p, tag, '.prof-edit', 'profile edit');
    await p.click('.prof-pin-set'); await p.waitForSelector('.pin-key'); await surface(p, tag, '.pin-box', 'PIN pad'); await p.click('.pin-cancel');
    ok(`${tag}: no page error`, p.errs.length === 0, p.errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
