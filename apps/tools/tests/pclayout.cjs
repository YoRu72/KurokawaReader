// node tests/pclayout.cjs [en|ar] : the computer's own layout (src/styles/pclayout.css, src/ui/pcShell.ts), with fakes only.
//   · Menu style (Settings → Appearance, the computer only): a segmented choice «Panel» (the default) / «Floating rail»;
//     switched at once — the same menu element, no page rebuilt —, remembered after a reload, switched back the same way;
//   · the floating rail: a slim pill at the start edge (68 px, 12 px from the window's edges), its buttons at least 40 px
//     and apart, «Add a download» first and in the accent, Settings at its foot, the places in its middle; no names shown,
//     each button named (aria-label) and given a tooltip beside it (pointer and keyboard), the page open on a lighter
//     square (aria-current); Up/Down/Home/End move between its buttons; mirrored right-to-left; the panel's fold button
//     hidden in it (its fold kept for the panel);
//   · the home's hero edge to edge (under the pill too) at 1280 and 1920 in both styles, its text clear of the pill;
//     the downloads' first row clear of the pill;
//   · the window made small (down to the computer's 1024 x 600): the pill stays within the window, every button reachable;
//   · the phone: the same setting chosen changes nothing (no rail, the bottom bar where it was, no Menu style row);
//   · panes and bars per view: the downloads' list and details side by side (Esc closes it), the settings' categories
//     beside one page, the add-ons' page reached at #/addons (not the Add sheet), one bar per view on one edge.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TASKS = (() => { const now = Date.now(); const mk = (id, name, state, extra = {}) => ({ id, kind: 'http', name, source: { url: `https://files.example/${id}` }, dir: '/downloads', state, done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: now - 60e3, engine: 'native', ...extra }); return [mk('a', 'glass-harbour-s01e01.mkv', 'downloading', { done: 4e8, total: 1e9, downSpeed: 2.5e6 }), mk('b', 'orbit.mp4', 'paused', { done: 1e8, total: 5e8 }), mk('c', 'paper-comets.zip', 'done', { done: 7e8, total: 7e8 })]; })();

/** A page: the computer (a desktop shell's bridge, fakes) or a phone; the menu style given in the settings. */
async function open(br, { pc = true, w = 1280, h = 800, lang = 'en', menu, theme = 'dark' } = {}) {
  const ctx = await br.newContext(pc ? { viewport: { width: w, height: h } } : { viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  await F.routes(ctx, {}); await F.anilist(ctx);
  await ctx.addInitScript(({ lang, menu, pc, tasks, theme }) => {
    if (!sessionStorage.getItem('pl-init')) { sessionStorage.setItem('pl-init', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'files'], lang, uiMode: theme, navOrder: ['downloads'], ...(menu ? { menuStyle: menu } : {}) })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.firstrun', '1'); }
    if (pc) { const b = { platform: 'desktop', available: true, os: 'linux', list: async () => tasks, defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb(tasks); return () => {}; }, on: () => () => {} }; window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) }); }
    else { const api = { list: async () => ({ tasks }), defaultDir: async () => ({ dir: '/x' }), addListener: async () => ({ remove() {} }) }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'httpRequest' ? undefined : async () => ({})) }) }, PluginHeaders: [] }; }
  }, { lang, menu, pc, tasks: TASKS, theme });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  return { ctx, p };
}
const RAIL = () => { const n = document.querySelector('.nav-rail'); const r = n.getBoundingClientRect(); const cs = getComputedStyle(n); const vw = document.documentElement.clientWidth, vh = innerHeight;
  const btns = [...n.querySelectorAll('button')].filter((b) => b.offsetParent !== null).map((b) => { const q = b.getBoundingClientRect(); return { cls: b.className, l: b.getAttribute('aria-label') || '', w: q.width, h: q.height, top: q.top, bottom: q.bottom, left: q.left, right: q.right }; });
  const labels = [...n.querySelectorAll('.rail-label, .rail-name, .rail-fab-label')].some((x) => getComputedStyle(x).display !== 'none');
  const items = n.querySelector('.rail-items').getBoundingClientRect();
  const act = n.querySelector('.rail-item.active'); const idle = n.querySelector('.rail-item:not(.active)');
  return { z: parseFloat(getComputedStyle(document.documentElement).zoom) || 1, menu: document.documentElement.dataset.menu, left: r.left, right: vw - r.right, top: r.top, bottom: vh - r.bottom, w: r.width, h: r.height, radius: parseFloat(cs.borderTopLeftRadius), btns, labels, itemsMid: (items.top + items.bottom) / 2, mid: (r.top + r.bottom) / 2, fold: getComputedStyle(n.querySelector('.rail-fold')).display,
    first: btns[n.querySelector('.rail-brand img:not([hidden])') && getComputedStyle(n.querySelector('.rail-brand')).display !== 'none' ? 0 : 0]?.cls, fab: getComputedStyle(n.querySelector('.rail-fab')).backgroundColor, last: btns[btns.length - 1]?.l,
    act: act && { cur: act.getAttribute('aria-current'), bg: getComputedStyle(act).backgroundColor }, idleBg: idle && getComputedStyle(idle).backgroundColor, scroll: n.scrollHeight - n.clientHeight };
};

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const rtl = lang === 'ar';
    // ---------- the setting: shown on the computer, switched at once, remembered
    {
      const tag = `${lang} pc`; const { ctx, p } = await open(br, { lang });
      await p.goto(base + '#/settings/appearance'); await p.waitForSelector('.menu-style-seg');
      const seg = await p.evaluate(() => { const s = document.querySelector('.menu-style-seg'); return { role: s.getAttribute('role'), n: s.querySelectorAll('[role=radio]').length, on: [...s.querySelectorAll('[aria-checked=true]')].map((b) => b.dataset.menuStyle), checkbox: !!s.closest('.row').querySelector('input[type=checkbox]'), menu: document.documentElement.dataset.menu }; });
      ok(`${tag}: «Menu style» is a segmented choice of two (not a checkbox), «Panel» chosen by default`, seg.role === 'radiogroup' && seg.n === 2 && seg.on.join() === 'panel' && !seg.checkbox && seg.menu === 'panel', seg);
      await p.evaluate(() => { window.__nav = document.querySelector('.nav-rail'); window.__view = document.querySelector('#app > .view'); window.__shifts = 0; new MutationObserver((ms) => { for (const m of ms) for (const n of m.removedNodes) if (n === window.__nav || n === window.__view) window.__shifts++; }).observe(document.body, { childList: true, subtree: true }); });
      await p.click('[data-menu-style="rail"]'); await wait(150);
      const sw = await p.evaluate(() => ({ menu: document.documentElement.dataset.menu, same: document.querySelector('.nav-rail') === window.__nav, removed: window.__shifts, w: document.querySelector('.nav-rail').getBoundingClientRect().width, saved: JSON.parse(localStorage.getItem('kt.settings')).menuStyle, on: document.querySelector('[data-menu-style="rail"]').getAttribute('aria-checked') }));
      ok(`${tag}: «Floating rail» switches at once, nothing rebuilt (the same menu, the same page), saved`, sw.menu === 'rail' && sw.same && sw.removed === 0 && Math.abs(sw.w - 68) < 1.5 && sw.saved === 'rail' && sw.on === 'true', sw);
      await p.reload(); await p.waitForSelector('.nav-rail .rail-item'); await wait(300);
      ok(`${tag}: remembered after a reload`, (await p.evaluate(() => document.documentElement.dataset.menu)) === 'rail');
      // (The arrow keys move the choice.)
      await p.waitForSelector('.menu-style-seg'); await p.focus('[data-menu-style="rail"]'); await p.keyboard.press(rtl ? 'ArrowRight' : 'ArrowLeft'); await wait(200);
      ok(`${tag}: the arrow keys in the choice go back to «Panel»`, (await p.evaluate(() => document.documentElement.dataset.menu)) === 'panel');
      if (p.errs.length) ok(`${tag}: no page errors`, false, p.errs);
      await ctx.close();
    }
    // ---------- the floating rail at both sizes
    for (const [w, hh] of [[1280, 800], [1920, 1080]]) {
      const tag = `${lang} rail ${w}`; const { ctx, p } = await open(br, { lang, menu: 'rail', w, h: hh });
      await p.goto(base + '#/'); await p.waitForSelector('.nav-rail .rail-item.active'); await wait(400);
      const g = await p.evaluate(RAIL);
      ok(`${tag}: a slim pill 68 px wide, 12 px from the window's ${rtl ? 'right' : 'left'}, top and bottom, rounded`, Math.abs(g.w - 68 * g.z) < 1.5 && Math.abs((rtl ? g.right : g.left) - 12 * g.z) < 1.5 && Math.abs(g.top - 12 * g.z) < 1.5 && Math.abs(g.bottom - 12 * g.z) < 1.5 && g.radius >= 30, g); // (× the zoom a big window gets by itself — styles/pcwide.css)
      const small = g.btns.filter((b) => b.w < 40 || b.h < 40); let touch = 0; for (let i = 1; i < g.btns.length; i++) if (g.btns[i].top - g.btns[i - 1].bottom < 4) touch++;
      ok(`${tag}: every button at least 40 px and none touching`, !small.length && !touch, { small, touch });
      ok(`${tag}: no names shown, every button named`, !g.labels && g.btns.every((b) => b.l.length > 1), g.btns.map((b) => b.l));
      ok(`${tag}: «Add a download» first, in the accent; Settings last`, /rail-fab/.test(g.btns[0].cls) && g.fab !== 'rgba(0, 0, 0, 0)' && /Settings|الإعدادات/.test(g.last), { first: g.btns[0], last: g.last, fab: g.fab });
      ok(`${tag}: the places in the pill's middle`, Math.abs(g.itemsMid - g.mid) < 60, g);
      ok(`${tag}: the page open on a lighter square (aria-current)`, g.act && g.act.cur === 'page' && g.act.bg !== g.idleBg && g.act.bg !== 'rgba(0, 0, 0, 0)', { act: g.act, idle: g.idleBg });
      ok(`${tag}: the panel's fold button hidden`, g.fold === 'none', g.fold);
      // tooltips: pointer and keyboard
      await p.hover('.nav-rail .rail-item[data-dest="search"]'); await wait(250);
      const tip = await p.evaluate(() => { const t = document.querySelector('.kt-tip.on'); const b = document.querySelector('.rail-item[data-dest="search"]').getBoundingClientRect(); if (!t) return null; const r = t.getBoundingClientRect(); return { text: t.textContent, label: document.querySelector('.rail-item[data-dest="search"]').getAttribute('aria-label'), l: r.left, r: r.right, bl: b.left, br: b.right, mid: Math.abs((r.top + r.bottom) / 2 - (b.top + b.bottom) / 2) }; });
      ok(`${tag}: a tooltip with the place's name beside the button (${rtl ? 'left' : 'right'} of it)`, tip && tip.text === tip.label && (rtl ? tip.r <= tip.bl - 4 : tip.l >= tip.br + 4) && tip.mid < 3, tip);
      await p.mouse.move(w / 2, hh / 2); await wait(200);
      ok(`${tag}: the tooltip goes with the pointer`, !(await p.$('.kt-tip.on')));
      await p.focus('.nav-rail .rail-fab'); await p.keyboard.press('ArrowDown'); await wait(150);
      const kb = await p.evaluate(() => { const a = document.activeElement; const tip = document.querySelector('.kt-tip.on'); return { dest: a.dataset.dest, outline: getComputedStyle(a).outlineStyle, tip: tip && tip.textContent }; });
      ok(`${tag}: ↓ moves to the next button, its focus drawn, its tooltip shown`, kb.dest === 'downloads' && kb.outline !== 'none' && !!kb.tip, kb);
      await p.keyboard.press('End'); const end = await p.evaluate(() => document.activeElement.dataset.dest); await p.keyboard.press('Home'); const home = await p.evaluate(() => document.activeElement.className);
      ok(`${tag}: End and Home reach the last and the first`, end === 'settings' && /rail-fab/.test(home), { end, home });
      // the downloads clear of the pill
      const dl = await p.evaluate(() => { const n = document.querySelector('.nav-rail').getBoundingClientRect(); const c = document.querySelector('.task-card').getBoundingClientRect(); const t = document.querySelector('.downloads-view .topbar .title').getBoundingClientRect(); return { rtl: document.documentElement.dir === 'rtl', nl: n.left, nr: n.right, cl: c.left, cr: c.right, tl: t.left, tr: t.right }; });
      ok(`${tag}: the downloads' rows and title clear of the pill`, dl.rtl ? dl.cr <= dl.nl - 8 && dl.tr <= dl.nl - 8 : dl.cl >= dl.nr + 8 && dl.tl >= dl.nr + 8, dl);
      // the home's hero edge to edge, its text clear of the pill
      await p.evaluate(() => { location.hash = '#/tv?tab=discover'; }); await p.waitForSelector('.dc-hero-slide.on'); await wait(500);
      const hero = await p.evaluate(() => { const vw = document.documentElement.clientWidth; const n = document.querySelector('.nav-rail').getBoundingClientRect(); const b = document.querySelector('.dc-hero-box').getBoundingClientRect(); const tx = document.querySelector('.dc-hero-slide.on .dc-hero-text').getBoundingClientRect(); const head = [...document.querySelectorAll('.dc-head')].find((x) => x.getBoundingClientRect().width > 0).getBoundingClientRect(); const ttl = document.querySelector('.tv-view > .topbar .title').getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; return { vw, rtl, bl: b.left, br: b.right, nl: n.left, nr: n.right, tl: tx.left, tr: tx.right, hl: head.left, hr: head.right, ttl: ttl.left, ttr: ttl.right, sx: document.querySelector('.dc-page').scrollWidth - document.querySelector('.dc-page').clientWidth }; });
      ok(`${tag}: the hero runs the window's width, under the pill`, hero.bl <= 0.5 && hero.br >= hero.vw - 14 && hero.sx <= 0, hero);
      ok(`${tag}: the hero's text, the rows and the title on one edge clear of the pill`, hero.rtl ? (hero.tr <= hero.nl - 16 && Math.abs(hero.tr - hero.hr) < 2 && Math.abs(hero.ttr - hero.hr) < 2) : (hero.tl >= hero.nr + 16 && Math.abs(hero.tl - hero.hl) < 2 && Math.abs(hero.ttl - hero.hl) < 2), hero);
      if (w === 1280 && lang === 'en') await p.screenshot({ path: '/tmp/pclayout-rail.png' }).catch(() => undefined);
      if (p.errs.length) ok(`${tag}: no page errors`, false, p.errs);
      await ctx.close();
    }
    // ---------- the panel: the hero edge to edge beside it too
    for (const [w, hh] of [[1280, 800], [1920, 1080]]) {
      const tag = `${lang} panel ${w}`; const { ctx, p } = await open(br, { lang, w, h: hh });
      await p.goto(base + '#/tv?tab=discover'); await p.waitForSelector('.dc-hero-slide.on'); await wait(500);
      const hero = await p.evaluate(() => { const vw = document.documentElement.clientWidth; const n = document.querySelector('.nav-rail').getBoundingClientRect(); const b = document.querySelector('.dc-hero-box').getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; return { vw, rtl, bl: b.left, br: b.right, nl: n.left, nr: n.right, menu: document.documentElement.dataset.menu }; });
      ok(`${tag}: the hero from the panel's edge to the window's`, hero.menu === 'panel' && (hero.rtl ? Math.abs(hero.br - hero.nl) < 1.5 && hero.bl <= 14 : Math.abs(hero.bl - hero.nr) < 1.5 && hero.br >= hero.vw - 14), hero);
      await ctx.close();
    }
    // ---------- small windows
    for (const [w, hh] of [[1024, 600], [1100, 640]]) {
      const tag = `${lang} rail ${w}x${hh}`; const { ctx, p } = await open(br, { lang, menu: 'rail', w, h: hh });
      await p.goto(base + '#/'); await p.waitForSelector('.nav-rail .rail-item.active'); await wait(300);
      const g = await p.evaluate(RAIL);
      const inside = g.top >= 0 && g.bottom >= 0 && g.h <= hh; let touch = 0; for (let i = 1; i < g.btns.length; i++) if (g.btns[i].top - g.btns[i - 1].bottom < 4) touch++;
      ok(`${tag}: the pill within the window, its buttons apart and reachable`, inside && !touch && g.btns.every((b) => b.w >= 40 && b.h >= 40), { g: { top: g.top, bottom: g.bottom, h: g.h, scroll: g.scroll }, touch });
      // (Resized from wide to narrow and back: the same pill.)
      await p.setViewportSize({ width: 1920, height: 1080 }); await wait(200); await p.setViewportSize({ width: w, height: hh }); await wait(300);
      const g2 = await p.evaluate(RAIL);
      ok(`${tag}: after a resize, still the pill`, g2.menu === 'rail' && Math.abs(g2.w - 68) < 1.5 && Math.abs(g2.top - 12) < 1.5, g2);
      await ctx.close();
    }
    // ---------- the panel's fold kept apart
    {
      const tag = `${lang} fold`; const { ctx, p } = await open(br, { lang });
      await p.goto(base + '#/'); await p.waitForSelector('.nav-rail .rail-item');
      await p.evaluate(() => localStorage.setItem('kt.rail.mini', '0')); await p.reload(); await p.waitForSelector('.nav-rail .rail-item'); await wait(200);
      await p.click('.rail-fold'); await wait(150); const mini = await p.evaluate(() => document.documentElement.classList.contains('rail-mini'));
      await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.menuStyle = 'rail'; localStorage.setItem('kt.settings', JSON.stringify(s)); }); await p.reload(); await p.waitForSelector('.nav-rail .rail-item'); await wait(300);
      const r = await p.evaluate(RAIL);
      await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); delete s.menuStyle; localStorage.setItem('kt.settings', JSON.stringify(s)); }); await p.reload(); await p.waitForSelector('.nav-rail .rail-item'); await wait(300);
      const back = await p.evaluate(() => ({ mini: document.documentElement.classList.contains('rail-mini'), w: document.querySelector('.nav-rail').getBoundingClientRect().width }));
      ok(`${tag}: the panel folded, the rail the same pill, the panel folded again after`, mini && Math.abs(r.w - 68) < 1.5 && back.mini && back.w <= 90, { mini, r: r.w, back });
      // (The folded panel: the same tooltip.)
      await p.hover('.nav-rail .rail-item[data-dest="search"]'); await wait(250);
      ok(`${tag}: the folded panel shows the tooltip too`, !!(await p.$('.kt-tip.on')));
      await ctx.close();
    }
    // ---------- the phone: nothing changes
    {
      const tag = `${lang} phone`; const bars = [];
      for (const menu of [undefined, 'rail']) {
        const { ctx, p } = await open(br, { pc: false, w: 412, h: 860, lang, menu });
        await p.goto(base + '#/'); await p.waitForSelector('.bottom-nav .nav-item'); await wait(300);
        bars.push(await p.evaluate(() => { const b = document.querySelector('.bottom-nav').getBoundingClientRect(); const rail = document.querySelector('.nav-rail'); return { b: [b.left, b.top, b.width, b.height].map(Math.round), rail: !!rail && rail.getBoundingClientRect().width > 0, pad: getComputedStyle(document.getElementById('app')).paddingInlineStart, pc: document.documentElement.classList.contains('pc'), view: Math.round(document.querySelector('#app > .view').getBoundingClientRect().left) }; }));
        await p.evaluate(() => { location.hash = '#/settings/appearance'; }); await wait(1500);
        bars[bars.length - 1].row = await p.evaluate(() => !!document.querySelector('.menu-style-seg'));
        await ctx.close();
      }
      ok(`${tag}: the setting changes nothing on the phone (no rail, the same bottom bar, no Menu style row)`, JSON.stringify(bars[0]) === JSON.stringify(bars[1]) && !bars[1].rail && !bars[1].pc && !bars[0].row, bars);
    }
    // ---------- panes and bars
    {
      const tag = `${lang} panes`; const { ctx, p } = await open(br, { lang, w: 1280, h: 800 });
      await p.goto(base + '#/'); await p.waitForSelector('.task-card');
      await p.click('.task-card[data-id="a"] .task-main'); await p.waitForSelector('.dl-pane .task-view .kt-hero');
      const two = await p.evaluate(() => { const l = document.querySelector('.task-list').getBoundingClientRect(); const pn = document.querySelector('.dl-pane').getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; return { hash: location.hash, rtl, apart: rtl ? pn.right <= l.left : pn.left >= l.right, on: document.querySelector('.task-card.in-pane')?.dataset.id, cur: document.querySelector('.task-card[data-id="a"] .task-main').getAttribute('aria-current') }; });
      ok(`${tag}: the downloads: a download's details in a pane beside the list (the page stays)`, two.apart && (two.hash === '' || two.hash === '#/') && two.on === 'a' && two.cur === 'true', two);
      await p.click('.task-card[data-id="b"] .task-main'); await wait(400);
      ok(`${tag}: another row shows its own details in the same pane`, (await p.evaluate(() => document.querySelector('.task-card.in-pane')?.dataset.id + '|' + document.querySelectorAll('.dl-pane .task-view').length)) === 'b|1');
      await p.keyboard.press('Escape'); await wait(300);
      ok(`${tag}: Esc closes the pane, the focus back on its row`, await p.evaluate(() => document.querySelector('.dl-pane').hidden && !document.querySelector('.downloads-view').classList.contains('dl-split') && document.activeElement.closest('.task-card')?.dataset.id === 'b'));
      // (A narrow window: the details' own page, as before.)
      await p.setViewportSize({ width: 1024, height: 700 }); await wait(200); await p.click('.task-card[data-id="a"] .task-main'); await wait(500);
      ok(`${tag}: a narrow window opens the details' own page`, (await p.evaluate(() => location.hash)).startsWith('#/task/'));
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.evaluate(() => { location.hash = '#/settings/general'; }); await p.waitForSelector('.kset-rail [data-sec]'); await wait(300);
      const st = await p.evaluate(() => { const nav = document.querySelector('.kset-rail').getBoundingClientRect(); const cards = [...document.querySelectorAll('.settings-body > .card')].filter((c) => !c.hidden); const c = cards[0].getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; return { n: cards.length, apart: rtl ? nav.left >= c.right : nav.right <= c.left }; });
      ok(`${tag}: the settings: the categories beside one page`, st.n === 1 && st.apart, st);
      await p.evaluate(() => { location.hash = '#/addons'; }); await wait(1500);
      const ad = await p.evaluate(() => ({ sheet: !!document.querySelector('.sheet'), settings: !!document.querySelector('.settings-view'), on: document.querySelector('.kset-rail [data-sec].is-on')?.dataset.sec }));
      ok(`${tag}: #/addons is the add-ons' page (not the Add sheet)`, !ad.sheet && ad.settings && /addons/.test(ad.on || ''), ad);
      // one bar per view, on the same edge as its body
      const edges = [];
      for (const hsh of ['#/', '#/tv?tab=discover', '#/anime?tab=discover', '#/files', '#/settings/general', '#/search']) {
        await p.evaluate((x) => { location.hash = x; }, hsh); await wait(1300);
        edges.push(await p.evaluate((x) => { const v = [...document.querySelectorAll('#app .view')].pop(); const bars = v.querySelectorAll(':scope > .topbar').length; const t = v.querySelector(':scope > .topbar .title'); const tabs = v.querySelector(':scope > .filter-chips > *'); const rtl = document.documentElement.dir === 'rtl'; const e = (el) => el && Math.round(rtl ? el.getBoundingClientRect().right : el.getBoundingClientRect().left); const mid = (el) => el && Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2); return { h: x, bars, title: e(t), tabs: e(tabs), titleMid: mid(t), tabsMid: mid(tabs) }; }, hsh));
      }
      // (A view's tabs: under the title on its edge, or — the media pages on a computer, styles/desk.css — in the title bar
      // itself, on the title's line after it.)
      ok(`${tag}: one title bar per view; a view's tabs on its title's edge or on its line`, edges.every((e) => e.bars === 1 && (e.tabs == null || Math.abs(e.tabs - e.title) <= 2 || (Math.abs(e.tabsMid - e.titleMid) <= 6 && (lang === 'ar' ? e.tabs < e.title : e.tabs > e.title)))), edges);
      const one = [];
      for (const hsh of ['#/tv?tab=discover', '#/anime?tab=discover', '#/tv?tab=search&q=gla', '#/anime?tab=search&q=gla']) {
        await p.evaluate((x) => { location.hash = x; }, hsh); await wait(1300);
        one.push(await p.evaluate(() => { const v = [...document.querySelectorAll('#app .view')].pop(); const r = v.querySelector(':scope > .filter-chips'); const f = r.querySelector('.dc-search'); const fr = f.getBoundingClientRect(); const rtl = document.dir === 'rtl'; const cs = [...r.querySelectorAll('.chip')]; const last = cs[cs.length - 1].getBoundingClientRect(); return { fields: v.querySelectorAll('input[type=search]').length, searchTab: cs.some((c) => /^(Search|بحث)$/.test(c.textContent.trim())), atEnd: rtl ? fr.right <= last.left + 1 : fr.left >= last.right - 1, top: Math.round(fr.top - r.getBoundingClientRect().top) }; }));
      }
      ok(`${tag}: exactly one search field, at the end of the tab row, and no Search tab (home and results)`, one.every((e) => e.fields === 1 && !e.searchTab && e.atEnd), one);
      if (p.errs.length) ok(`${tag}: no page errors`, false, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
