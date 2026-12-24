// node tests/pckeys.cjs [en|ar] [--menu panel|rail] : the computer's standard keys (src/ui/pcKeys.ts, ui/backnav.ts, the
// views' own), a visible keyboard focus, and the context menus of a right click — with fakes only:
//   · Ctrl+F puts the focus in the page's own search field (the home's, the settings', the downloads' — opened first);
//   · Esc closes a sheet, a menu and the downloads' details pane; Alt+← goes back a page;
//   · Enter opens a focused row or card; Delete on a focused download asks first (the same question as its menu);
//   · F5 makes the page in front anew (its data asked for again), never the app reloaded;
//   · Tab through each page: every control that takes the focus draws it (an outline or a ring);
//   · a right click on a download opens its menu at the pointer, reachable with the keys.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
const argv = process.argv.slice(2); const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar'];
const MENU = argv.includes('rail') ? 'rail' : 'panel';
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TASKS = (() => { const now = Date.now(); const mk = (id, name, state, extra = {}) => ({ id, kind: 'http', name, source: { url: `https://files.example/${id}` }, dir: '/downloads', state, done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: now - 60e3, engine: 'native', ...extra }); return [mk('a', 'glass-harbour-s01e01.mkv', 'downloading', { done: 4e8, total: 1e9, downSpeed: 2.5e6 }), mk('b', 'orbit.mp4', 'paused', { done: 1e8, total: 5e8 }), mk('c', 'paper-comets.zip', 'done', { done: 7e8, total: 7e8 })]; })();
const focusOf = () => { const a = document.activeElement; if (!a || a === document.body) return null; const cs = getComputedStyle(a); const r = a.getBoundingClientRect();
  const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow !== 'none' && /\d/.test(cs.boxShadow));
  // (A card whose picture draws the ring: its picture's box-shadow.)
  const inner = [...a.querySelectorAll('.dc-land-pic, .kc-pic')].some((x) => { const s = getComputedStyle(x).boxShadow; return s !== 'none' && /\d/.test(s); });
  // (A field whose box draws the ring around it: its parent's :focus-within ring.)
  const box = a.matches('input, textarea') && !!a.parentElement && /\d/.test(getComputedStyle(a.parentElement).boxShadow) && getComputedStyle(a.parentElement).boxShadow !== 'none';
  return { sig: a.tagName.toLowerCase() + '.' + [...a.classList].slice(0, 2).join('.') + ' «' + (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 24) + '»', ring: ring || inner || box, shown: r.width > 0 && r.height > 0 }; };

async function open(br, lang) {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 } }); await F.routes(ctx, {}); await F.anilist(ctx);
  ctx.requests = 0; ctx.on('request', (r) => { if (/cinemeta/.test(r.url())) ctx.requests++; });
  await ctx.addInitScript(({ lang, menu, tasks }) => {
    if (!sessionStorage.getItem('pk-init')) { sessionStorage.setItem('pk-init', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'files'], lang, navOrder: ['downloads'], menuStyle: menu === 'rail' ? 'rail' : undefined })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.anime.tab', 'discover'); localStorage.setItem('kt.firstrun', '1'); }
    const b = { platform: 'desktop', available: true, os: 'linux', list: async () => tasks, defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb(tasks); return () => {}; }, on: () => () => {} };
    window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
  }, { lang, menu: MENU, tasks: TASKS });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  return { ctx, p };
}
const go = async (p, hash, sel) => { await p.evaluate((x) => { location.hash = x; }, hash); if (sel) await p.waitForSelector(sel); await wait(700); };
const ctrl = (k) => `Control+${k}`;

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const tag = `${lang} ${MENU}`; const { ctx, p } = await open(br, lang);
    await p.goto(base + '#/'); await p.waitForSelector('.task-card'); await wait(400);
    await p.evaluate(() => { window.__same = 'kept'; });
    // ---- Ctrl+F
    await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press(ctrl('f')); await wait(250);
    ok(`${tag}: Ctrl+F on the downloads: their search field, opened`, await p.evaluate(() => document.activeElement?.matches('input') && !!document.activeElement.closest('.downloads-view')));
    await p.keyboard.press('Escape'); await wait(200);
    await go(p, '#/tv?tab=discover', '.dc-hero-slide.on'); await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press(ctrl('f')); await wait(200);
    ok(`${tag}: Ctrl+F on the home: «Search or paste link»`, await p.evaluate(() => document.activeElement?.classList.contains('dc-search-input')));
    for (const sec of ['tv', 'anime']) {
      await go(p, `#/${sec}?tab=discover`, '.dc-hero-slide.on'); await p.evaluate(() => document.activeElement?.blur());
      const one = await p.evaluate(() => ({ fields: document.querySelectorAll('.view input[type=search]').length, tab: [...document.querySelectorAll('.filter-chips .chip')].some((c) => /^(Search|بحث)$/.test(c.textContent.trim())), inRow: !!document.querySelector('.view > .filter-chips > .dc-search') }));
      ok(`${tag}: ${sec} home: exactly one search field (in the tab row), no Search tab`, one.fields === 1 && !one.tab && one.inRow, one);
      await go(p, `#/${sec}?tab=search&q=gla`, '.dc-search input'); await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press(ctrl('f')); await wait(200);
      ok(`${tag}: ${sec} results view: Ctrl+F focuses that same field, still one`, await p.evaluate(() => document.activeElement?.classList.contains('dc-search-input') && document.querySelectorAll('.view input[type=search]').length === 1));
    }
    await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement?.blur());
    await go(p, '#/settings/general', '.settings-search'); await p.keyboard.press(ctrl('f')); await wait(200);
    ok(`${tag}: Ctrl+F in the settings: their search field`, await p.evaluate(() => document.activeElement?.classList.contains('settings-search')));
    await p.evaluate(() => document.activeElement?.blur());
    // ---- F5: the page made anew, not the app
    await go(p, '#/tv?tab=discover', '.dc-hero-slide.on'); await wait(500);
    const before = ctx.requests; await p.evaluate(() => { window.__view = [...document.querySelectorAll('#app .view')].pop(); });
    await p.keyboard.press('F5'); await p.waitForSelector('.dc-hero-slide.on'); await wait(900);
    const f5 = await p.evaluate(() => ({ same: window.__same, fresh: [...document.querySelectorAll('#app .view')].pop() !== window.__view, hash: location.hash }));
    ok(`${tag}: F5 makes the page anew and asks for its data again, the app not reloaded`, f5.same === 'kept' && f5.fresh && f5.hash === '#/tv?tab=discover' && ctx.requests > before, { ...f5, before, after: ctx.requests });
    // (A long page made anew stays where it was scrolled, not at its top; the language changed likewise.)
    const tall = await p.addStyleTag({ content: '#app .view { min-height: 3000px !important; }' }); await go(p, '#/settings', '.view .card'); await wait(700); await p.evaluate(() => window.scrollTo(0, 700)); await wait(200);
    const scrolled = () => p.evaluate(() => Math.round(window.scrollY)); const y0 = await scrolled(); await p.evaluate(() => { window.__view = [...document.querySelectorAll('#app .view')].pop(); }); await p.keyboard.press('F5'); await wait(1000); const y1 = await scrolled();
    ok(`${tag}: F5 keeps the page where it was scrolled`, y0 > 100 && Math.abs(y1 - y0) < 30 && await p.evaluate(() => [...document.querySelectorAll('#app .view')].pop() !== window.__view), { y0, y1 }); await tall.evaluate((e) => e.remove());
    await go(p, '#/tv?tab=discover', '.dc-hero-slide.on');
    // ---- Enter on a card
    await p.focus('.dc-land'); await p.keyboard.press('Enter'); await wait(900);
    ok(`${tag}: Enter on a home card opens its title`, /^#\/tv\/(series|movie)\//.test(await p.evaluate(() => location.hash)));
    // ---- Alt+←
    await p.keyboard.press('Alt+ArrowLeft'); await wait(900);
    ok(`${tag}: Alt+← goes back a page`, (await p.evaluate(() => location.hash)) === '#/tv?tab=discover');
    // ---- Esc: a sheet, a menu
    await go(p, '#/', '.task-card'); await p.keyboard.press(ctrl('n')); await p.waitForSelector('.sheet'); await wait(250);
    await p.keyboard.press('Escape'); await wait(400);
    ok(`${tag}: Esc closes the Add sheet`, !(await p.$('.sheet')));
    // ---- a right click: the row's menu at the pointer
    const at = await p.evaluate(() => { const r = document.querySelector('.task-card[data-id="b"] .task-name').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 8 }; });
    await p.mouse.click(at.x, at.y, { button: 'right' }); await p.waitForSelector('.sheet.as-menu'); await wait(250);
    const menu = await p.evaluate((at) => { const m = document.querySelector('.sheet.as-menu'); const r = m.getBoundingClientRect(); const items = m.querySelectorAll('.dest-row, .sheet-actions .btn'); return { near: Math.abs(r.top - at.y) < 60 || Math.abs(r.bottom - at.y) < 60, items: items.length }; }, at);
    ok(`${tag}: a right click on a download opens its menu at the pointer`, menu.near && menu.items >= 3, menu);
    const first = await p.evaluate(() => { const a = document.activeElement; return { in: !!a.closest('.sheet.as-menu'), text: a.textContent.trim() }; });
    await p.keyboard.press('ArrowDown'); await wait(100);
    const second = await p.evaluate(() => { const a = document.activeElement; return { in: !!a.closest('.sheet.as-menu'), text: a.textContent.trim(), ring: getComputedStyle(a).outlineStyle !== 'none' }; });
    ok(`${tag}: the menu takes the focus on its first row, ↓ moves to the next, the focus drawn`, first.in && second.in && second.text !== first.text && second.ring, { first, second });
    await p.keyboard.press('Escape'); await wait(300);
    ok(`${tag}: Esc closes the menu`, !(await p.$('.sheet.as-menu')));
    // ---- Enter on a row: the details pane; Esc closes it
    await p.focus('.task-card[data-id="a"] .task-main'); await p.keyboard.press('Enter'); await p.waitForSelector('.dl-pane .kt-hero'); await wait(200);
    await p.keyboard.press('Escape'); await wait(300);
    ok(`${tag}: Enter opens a download's details pane, Esc closes it`, await p.evaluate(() => document.querySelector('.dl-pane').hidden));
    // ---- Delete on a focused row asks first
    await p.focus('.task-card[data-id="c"] .task-main'); await p.keyboard.press('Delete'); await wait(400);
    const del = await p.evaluate(() => ({ sheet: !!document.querySelector('.sheet'), danger: !!document.querySelector('.sheet .btn.danger, .sheet .danger'), still: !!document.querySelector('.task-card[data-id="c"]') }));
    ok(`${tag}: Delete on a focused download asks first (nothing removed yet)`, del.sheet && del.danger && del.still, del);
    await p.keyboard.press('Escape'); await wait(300);
    ok(`${tag}: Esc keeps the download`, !(await p.$('.sheet')) && !!(await p.$('.task-card[data-id="c"]')));
    // ---- the app's own keys (H15a): the places by number and in turn, Search, Settings, /, the size, full screen
    await go(p, '#/', '.task-card'); await p.evaluate(() => document.activeElement?.blur());
    const hashAfter = async (k) => { await p.keyboard.press(k); await wait(500); return p.evaluate(() => location.hash); };
    const places = await p.evaluate(() => [...document.querySelectorAll('.nav-rail [data-dest]')].map((b) => b.dataset.dest));
    ok(`${tag}: Ctrl+2 opens the menu's second place`, places[1] === 'search' && /^#\/search/.test(await hashAfter(ctrl('2'))), places);
    ok(`${tag}: Ctrl+Tab the next place, Ctrl+Shift+Tab back`, /^#\/anime/.test(await hashAfter(ctrl('Tab'))) && /^#\/search/.test(await hashAfter('Control+Shift+Tab')));
    ok(`${tag}: Ctrl+, opens Settings, Ctrl+Shift+K Search`, /^#\/settings/.test(await hashAfter(ctrl('Comma'))) && /^#\/search/.test(await hashAfter('Control+Shift+KeyK')));
    await go(p, '#/tv?tab=discover', '.dc-hero-slide.on'); await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Slash'); await wait(200);
    ok(`${tag}: / puts the focus in the page's search field, and types there after`, await p.evaluate(() => document.activeElement?.classList.contains('dc-search-input') && document.activeElement.value === ''));
    await p.keyboard.press('Slash'); ok(`${tag}: … a second / is a letter in the field`, await p.evaluate(() => document.activeElement.value === '/')); await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement?.blur());
    const scale = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).uiScale);
    await p.keyboard.press(ctrl('Equal')); await wait(150); const up = await scale(); const zoom = await p.evaluate(() => document.documentElement.style.zoom);
    await p.keyboard.press(ctrl('Minus')); await p.keyboard.press(ctrl('Minus')); await wait(150); const down = await scale();
    await p.keyboard.press(ctrl('0')); await wait(150);
    ok(`${tag}: Ctrl+= / Ctrl+- / Ctrl+0 change the interface's size`, up === 110 && zoom === '1.1' && down === 90 && (await scale()) === 100, { up, zoom, down });
    await p.keyboard.press('F11'); await wait(300); const full = await p.evaluate(() => !!document.fullscreenElement); await p.keyboard.press('F11'); await wait(300);
    ok(`${tag}: F11 the window's full screen, again to leave`, full && !(await p.evaluate(() => !!document.fullscreenElement)));
    // (H15b: changed in Settings → Shortcuts, the new key works and the old one is free.)
    await p.evaluate(() => localStorage.setItem('kt.app.keys', JSON.stringify({ goPlace: ['Alt+Digit'] }))); await go(p, '#/', '.task-card');
    ok(`${tag}: the places moved to Alt+digit: Alt+2 opens Search, Ctrl+2 nothing`, /^#\/$/.test(await hashAfter(ctrl('2'))) && /^#\/search/.test(await hashAfter('Alt+2')));
    await p.evaluate(() => localStorage.removeItem('kt.app.keys'));
    // ---- the focus drawn everywhere: Tab through each page
    for (const [hash, sel] of [['#/', '.task-card'], ['#/tv?tab=discover', '.dc-hero-slide.on'], ['#/anime?tab=discover', '.dc-hero-slide.on'], ['#/settings/appearance', '.menu-style-seg'], ['#/settings/general', '.settings-search'], ['#/search', '.view']]) {
      await go(p, hash, sel); await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); await wait(100);
      const bad = []; let n = 0;
      for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); const f = await p.evaluate(focusOf); if (!f || !f.shown) continue; n++; if (!f.ring) bad.push(f.sig); }
      ok(`${tag}: ${hash}: every control the Tab key reaches draws its focus (${n} seen)`, n >= 8 && !bad.length, [...new Set(bad)]);
    }
    if (p.errs.length) ok(`${tag}: no page errors`, false, [...new Set(p.errs)]);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
