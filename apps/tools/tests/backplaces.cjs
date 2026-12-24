// The way back, walked (ui/backstack.ts THE RULE): every «Show in folder», «Browse» and hand-over opened from a list that
// is scrolled, then Back until the app is left — each press one step, to the exact place and scroll position the link was
// tapped at, nothing shown twice, no press that does nothing. A pretend phone (tests/filesphone-fixture.cjs: Files, a
// zip, downloads, an app to install) in English and Arabic, then a computer, whose Alt+←, Backspace, mouse button and
// arrow must take the same steps. Nothing is asked of any site.
// Run: NODE_PATH=$(npm root -g) node tests/backplaces.cjs [en|ar]   (SHOTS=<folder>: pictures of the screens passed)
const { chromium } = require('playwright'); const path = require('node:path'); const F = require('./filesphone-fixture.cjs'); const { K, ZIP } = F;
let fails = 0; const ok = (what, cond, x) => { console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!cond) fails++; };
const arc = (inner = '') => `/files?p=${encodeURIComponent(`arc://${encodeURIComponent(`${K}/${ZIP}`)}${inner ? `/${inner}` : ''}`)}`;
const APK = 'Lantern Keeper.apk';
const world = ({ K, ZIP, APK, pc }) => {
  localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files', 'archives', 'anime', 'tv'] }));
  const T = 1760000000000; const http = (id, name, size) => ({ id, kind: 'http', name, state: 'done', done: size, total: size, downSpeed: 0, upSpeed: 0, dir: K, addedAt: T - Number(id.slice(1)) * 60000, engine: 'native', source: { url: `https://example.invalid/${id}` }, files: [{ index: 0, path: name, size, done: size, priority: 1 }] });
  const tasks = [...Array(22).keys()].map((i) => http(`t${i}`, i === 15 ? APK : i === 16 ? ZIP : i === 17 ? 'Song.mp3' : `Made up file ${i}.bin`, 1e6 + i));
  Object.assign(tasks[18], { kind: 'video', name: 'Lantern list', files: [{ index: 0, path: 'Sub/in.txt', size: 10, done: 10, priority: 1 }] });
  if (pc) return;
  window.__put(`${K}/${APK}`, false, 5e7); for (let i = 0; i < 40; i++) window.__put(`${K}/A${String(i).padStart(2, '0')}.txt`, false, 10);
  const pl = window.Capacitor.Plugins.KurokawaTools; window.__sys = 0;
  pl.list = async () => ({ tasks }); pl.open = async (o) => { if (o.fileIndex === -1 || o.index === -1) window.__sys++; return {}; };
  pl.apkInfo = async () => ({ package: 'com.example.keeper', label: 'Lantern Keeper', version: '1.2', versionCode: 12, change: 'new', splits: 0, size: 5e7, supported: true, permissions: [], abis: [], abiFits: true });
};
// (A wait, then the page idle twice over: a machine at work takes longer than any number written here.)
const calm = async (p, ms) => { await p.waitForTimeout(ms); for (let i = 0; i < 2; i++) await p.evaluate(() => new Promise((r) => requestIdleCallback(() => setTimeout(r, 30), { timeout: 8000 }))); };
const until = async (p, fn) => { await p.waitForFunction(fn, null, { timeout: 15000 }).catch(() => {}); };
const watchErrors = (errors) => errors.filter((e) => !/favicon|ERR_|Failed to fetch|NetworkError/i.test(e));

async function phone(browser, port, z, lang) {
  const L = (s) => `[${lang}-phone] ${s}`; const { page: p, errors } = await F.open(browser, { lang, pc: false, z, many: 120, dense: true });
  await p.route((u) => u.hostname !== 'localhost', (r) => r.abort()); await p.addInitScript(world, { K, ZIP, APK });
  const st = () => p.evaluate(() => ({ h: decodeURIComponent(location.hash.replace(/^#/, '') || '/'), y: Math.round(Math.max(window.scrollY, document.querySelector('.view .body')?.scrollTop ?? 0)), sheets: document.querySelectorAll('.sheet').length, stack: window.__ktBack?.stack.length }));
  const wait = (ms = 550) => calm(p, ms);
  const back = async () => { await p.evaluate(() => window.__back()); await wait(700); return st(); };
  const same = (a, b) => a.h === b.h && Math.abs(a.y - b.y) <= 4 && a.sheets === b.sheets;
  const shot = async (n) => { if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `phone-${lang}-${n}.png`) }); };
  const scrollTo = async (sel) => { await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await wait(300); };
  const card = (id) => `.task-card[data-id="${id}"]`;
  const menuText = async (id, re) => { await p.evaluate((s) => document.querySelector(`${s} .task-actions [data-icon="more"]`).click(), card(id)); await p.waitForSelector('.sheet .dest-row'); await wait(250); await p.locator('.sheet .dest-row', { hasText: re }).first().click(); await wait(800); };
  const songSeen = () => p.evaluate(() => { const r = [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Song.mp3')?.getBoundingClientRect(); return !!r && r.top > 0 && r.bottom < innerHeight; });
  const W = lang === 'ar' ? { show: 'إظهار في المجلد', look: 'تصفح الأرشيف' } : { show: 'Show in folder', look: 'Browse the archive' };
  await p.goto(`http://localhost:${port}/#/`); await p.waitForSelector('.task-card'); await until(p, () => typeof window.__back === 'function'); await wait(900);

  // ---- 1. «Show in folder» from a list scrolled down
  await scrollTo(card('t17')); let was = await st(); ok(L('(the downloads scrolled down)'), was.y > 200 && was.h === '/', was); await shot('1-list');
  await menuText('t17', W.show); let s = await st();
  ok(L('Show in folder: the app\'s own Files at the folder, not another app'), s.h.startsWith(`/files?p=${K}`) && !(await p.evaluate(() => window.__sys)), s);
  await until(p, () => { const r = [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Song.mp3')?.getBoundingClientRect(); return r && r.top > 0 && r.bottom < innerHeight; });
  const found = await p.evaluate(() => { const r = [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Song.mp3')?.getBoundingClientRect(); return r && { t: r.top, b: r.bottom, h: innerHeight }; });
  ok(L('the file itself is on the screen, not somewhere below'), !!found && found.t > 0 && found.b < found.h, found); await shot('2-in-folder');
  await p.evaluate(() => document.querySelector('.files-row').scrollIntoView({ block: 'center' })); await wait(300); const away = await songSeen();
  s = await back(); ok(L('Back: the list, scrolled as it was'), same(s, was), { was, s }); await shot('3-back');

  // ---- 2. deeper from there: each folder once, then the list again; the Files tab keeps a place of its own
  // (A page put away and asked for again is on the screen at once, and stays: being given back is not a press of Back.)
  await p.evaluate(() => { window.__exits = 0; const A = window.Capacitor.Plugins.App; const x = A.exitApp; A.exitApp = (...a) => { window.__exits++; return x?.(...a); }; });
  await menuText('t17', W.show); s = await st(); ok(L('the same file shown again: Files, and it stays'), s.h.startsWith(`/files?p=${K}&f=`) && s.stack === 2 && !!(await p.$('.files-row')), s);
  await until(p, () => { const r = [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Song.mp3')?.getBoundingClientRect(); return r && r.top > 0 && r.bottom < innerHeight; });
  ok(L('…with the file in view again, though the page was left scrolled away from it'), !away && await songSeen(), away);
  await p.evaluate(() => [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Sub').querySelector('.files-main').click()); await wait(700);
  s = await st(); ok(L('a folder opened there'), s.h === `/files?p=${K}/Sub`, s);
  s = await back(); ok(L('Back: the folder shown first'), s.h.startsWith(`/files?p=${K}&f=`), s);
  s = await back(); ok(L('Back: the list — never above the folder shown first'), same(s, was), s);

  await menuText('t18', W.show); s = await st(); ok(L('a file one folder below the download\'s: shown in the folder it is in'), s.h === `/files?p=${K}/Sub&f=in.txt`, s); await back();
  await scrollTo(card('t17')); was = await st();

  // ---- 3. from the download's own page: that page, then the list
  await p.evaluate((x) => document.querySelector(`${x} .task-main`).click(), card('t17')); await wait(800); const page = await st(); ok(L('the download\'s page'), page.h === '/task/t17', page);
  await p.locator('.view button', { hasText: W.show }).first().click(); await wait(800); s = await st(); ok(L('its Show in folder'), s.h.startsWith('/files?p='), s);
  s = await back(); ok(L('Back: the download\'s page'), same(s, page), s); s = await back(); ok(L('Back: the list, scrolled as it was'), same(s, was), s);

  // ---- 4. an app to install, handed over by another app or from the list: «Browse» and back
  await p.evaluate((h) => { location.hash = h; }, `#/install?p=${encodeURIComponent(`${K}/${APK}`)}`); await p.waitForSelector('.sheet'); await wait(700);
  s = await st(); ok(L('an app handed over: its sheet over the list, which stays'), s.sheets === 1 && s.h === '/' && Math.abs(s.y - was.y) <= 4, s); await shot('4-apk');
  s = await back(); ok(L('Back: the sheet closes, nothing else moves — no dead press'), same(s, was), s);
  await p.evaluate((h) => { location.hash = h; }, `#/install?p=${encodeURIComponent(`${K}/${ZIP}`)}`); await p.waitForSelector('.sheet .btn.tonal'); await wait(700);
  await p.locator('.sheet .btn.tonal').first().click(); await wait(900); s = await st();
  ok(L('Browse: what is inside, in Files'), s.h === decodeURIComponent(arc()) && !s.sheets, s); await shot('5-browse');
  await p.evaluate(() => [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Fonts').querySelector('.files-main').click()); await wait(700);
  s = await back(); ok(L('a folder inside, Back: the archive\'s top'), s.h === decodeURIComponent(arc()), s);
  s = await back(); ok(L('Back: the list where Browse was tapped, scrolled as it was'), same(s, was), s);

  // ---- 5. an archive looked through in its sheet: Back walks its folders before it closes
  await menuText('t16', W.look);
  {
    await p.waitForSelector('.archive-browse .kt-folder'); await p.locator('.archive-browse .kt-folder').first().click(); await wait(300);
    s = await back(); ok(L('inside an archive\'s sheet: Back goes up its folder first'), s.sheets === 1 && !(await p.$('.archive-browse .kt-folder.up')), s);
    s = await back(); ok(L('then closes it'), same(s, was), s);
  }

  // ---- 6. a place of its own for each tab; a visit does not move it
  const tab = async (d) => { if (!(await p.$(`.bottom-nav [data-dest="${d}"]`))) { await p.click('.nav-more'); await p.click(`.nav-menu-go[data-dest="${d}"]`); } else await p.click(`.bottom-nav [data-dest="${d}"]`); await wait(800); };
  await tab('files'); await p.evaluate(() => [...document.querySelectorAll('.files-row')].find((x) => x.querySelector('.files-name')?.title === 'Many').querySelector('.files-main').click()); await wait(700); const many = await st();
  await tab('downloads'); s = await st(); ok(L('the downloads\' tab taken up where it was'), same(s, was), s);
  await menuText('t17', W.show); await back(); await tab('files'); s = await st(); ok(L('the Files tab still in its own folder after a visit elsewhere'), s.h === many.h, s);
  s = await back(); ok(L('its Back: the folder above'), /\/files/.test(s.h) && !/Many/.test(s.h), s);
  s = await back(); ok(L('its top, then the start tab'), s.h === '/' , s);

  // ---- 7. handed over while elsewhere: the page there stays under it
  await p.evaluate(() => { location.hash = '#/settings/appearance'; }); await wait(1200); await p.evaluate(() => { const b = document.querySelector('.view .body'); b.scrollTop = 300; window.scrollTo(0, 300); }); await wait(300); const set = await st();
  await p.evaluate(() => { location.hash = '#/open?u=' + encodeURIComponent('https://example.invalid/a.bin'); }); await p.waitForSelector('.sheet'); await wait(400);
  s = await st(); ok(L('a link shared to the app: asked over the page that was open'), s.h === set.h && s.sheets === 1, s);
  s = await back(); ok(L('Back: that page as it was'), same(s, set), { set, s });
  s = await back(); ok(L('a page opened by a link: Back leaves it for where the link was'), s.h === '/', s);

  // ---- a search typed in a page: let go first, the page left after
  for (const sec of ['anime', 'tv']) {
    await p.evaluate((x) => { location.hash = `#/${x}?tab=search`; }, sec); await p.waitForSelector('.view input[type="search"]'); await wait(500); await p.locator('.view input[type="search"]').first().pressSequentially('lantern'); await wait(500);
    s = await back(); ok(L(`${sec}: Back lets go what was typed, the page stays`), new RegExp(`/${sec}`).test(s.h) && (await p.locator('.view input[type="search"]').first().inputValue()) === '', s);
    s = await back(); ok(L(`${sec}: then the page before`), s.h === '/', s);
  }

  // ---- 8. the gesture followed: the page gives way under the finger and comes back
  await tab('settings'); await p.evaluate(() => { for (const d of [{ on: 'start', p: 0 }, { on: 'move', p: 0.5, right: false }]) window.dispatchEvent(new CustomEvent('ktback', { detail: d })); }); await wait(400);
  await p.evaluate(() => { for (const d of [{ on: 'start', p: 0 }, { on: 'move', p: 0.5, right: false }]) window.dispatchEvent(new CustomEvent('ktback', { detail: d })); }); await until(p, () => Number(document.querySelector('#app .view > .topbar').style.scale || 1) < 1);
  const pulled = await p.evaluate(() => { const v = document.querySelector('#app .view > .topbar'); return [v.style.scale, v.style.translate]; }); ok(L('the Back gesture drawn: the page gives way'), Number(pulled[0]) < 1 && parseFloat(pulled[1]) > 0, pulled); await shot('6-gesture');
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktback', { detail: { on: 'cancel', p: 0 } }))); await wait(400);
  ok(L('drawn back: the page as it was, nothing left'), await p.evaluate(() => { return [...document.querySelectorAll('#app .view, #app .view > *')].every((v) => !v.style.scale && !v.style.translate && !v.style.transformOrigin) && location.hash === '#/settings'; }));
  {
    // (A long folder scrolled down: what is on the screen gives way toward its middle, and the round button stays at the screen's edge.)
    await p.evaluate((h) => { location.hash = h; }, `#/files?p=${encodeURIComponent(`${K}/Many`)}`); await p.waitForSelector('.files-row'); await wait(500); await p.evaluate(() => { window.scrollTo(0, 2400); }); await wait(500);
    const look = () => p.evaluate(() => { const row = window.__row ??= [...document.querySelectorAll('.files-row')].find((x) => x.getBoundingClientRect().top > 120); const f = document.querySelector('.files-fab').getBoundingClientRect(); return { row: row.getBoundingClientRect().top, fab: f.top, x: f.left, h: document.querySelector('.view').scrollHeight }; });
    const a = await look(); await p.evaluate(() => { for (const d of [{ on: 'start', p: 0 }, { on: 'move', p: 1, right: false }]) window.dispatchEvent(new CustomEvent('ktback', { detail: d })); }); await wait(200); const b = await look(); await shot('7-gesture-long');
    ok(L('the gesture in a long list: the rows keep their place on the screen'), a.h > 3000 && b.row !== a.row && Math.abs(b.row - a.row) < 30, { a, b }); ok(L('and the round button does not move'), a.fab === b.fab && a.x === b.x, { a, b });
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktback', { detail: { on: 'done', p: 0 } }))); s = await back(); ok(L('let go: the page before'), s.h === '/settings', s);
  }

  // ---- 9. a long walk, tabs and links mixed, then Back to the very end: every press moves, no place twice, then out
  for (const h of ['#/search', '#/anime', '#/anime/101', '#/tv', '#/tv/series/tt0000001', '#/settings/downloads', `#${arc('Fonts')}`, '#/task/t3']) { await p.evaluate((x) => { location.hash = x; }, h); await wait(500); }
  const seen = [(await st()).h]; let steps = 0; const min0 = await p.evaluate(() => window.__min || 0);
  for (; steps < 24; steps++) { const a = await st(); if (a.h === '/' && a.stack === 1) break; const b = await back(); ok(L(`Back ${steps + 1}: ${a.h.slice(0, 40)} -> ${b.h.slice(0, 40)}`), b.h !== a.h && !b.sheets, b); seen.push(b.h); }
  ok(L('the walk back is as long as the way in, and ends at the start'), steps === 9 && new Set(seen).size === seen.length, seen);
  await back(); ok(L('at the start: a warning first'), (await p.evaluate(() => window.__min || 0)) === min0 && !!(await p.$('.toast'))); await p.evaluate(() => window.__back()); await wait(300); ok(L('and again: out of the app'), (await p.evaluate(() => window.__min || 0)) === min0 + 1);
  const left = await p.evaluate(() => window.__ktBack.layers.filter((l) => { try { return l.kind !== 'drill' && (l.on ? l.on() : false); } catch { return false; } }).map((l) => l.name)); ok(L('nothing left open behind'), !left.length, left);
  ok(L('the app never left by itself'), !(await p.evaluate(() => window.__exits)));
  const errs = watchErrors(errors); ok(L('no page errors'), !errs.length, errs); await p.close();
}

async function pc(browser, port, z, lang) {
  const L = (s) => `[${lang}-pc] ${s}`; const { page: p, errors } = await F.open(browser, { lang, pc: true, z, many: 60 }); await p.setViewportSize({ width: 1440, height: 900 });
  await p.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  await p.addInitScript(() => localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files', 'archives', 'anime', 'tv'] })));
  const at = () => p.evaluate(() => decodeURIComponent(location.hash.replace(/^#/, '') || '/')); const wait = (ms = 600) => calm(p, ms);
  const go = async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await wait(700); };
  const mouse = (b, on) => p.evaluate(([n, sel]) => { const el = document.querySelector(sel); for (const t of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: n })); }, [b, on]);
  await p.goto(`http://localhost:${port}/#/search`); await wait(1200);
  const ways = { 'Alt+←': () => p.keyboard.press('Alt+ArrowLeft'), Backspace: () => p.keyboard.press('Backspace'), 'the mouse\'s back button': () => mouse(3, '.files-list'), 'the same over the side bar': () => mouse(3, '.nav-rail'), 'the arrow': () => p.evaluate(() => document.querySelector('.view.pcx .pcx-bar [data-icon="back"]').click()) };
  for (const [n, f] of Object.entries(ways)) {
    await go(`#/files?p=${encodeURIComponent(K)}`); await p.waitForSelector('.files-row'); await p.locator('.files-row:has(.files-name[title="Sub"])').first().dispatchEvent('dblclick'); await wait(700); const deep = await at();
    await f(); await wait(); const one = await at(); await f(); await wait(); const two = await at();
    ok(L(`${n}: the folder before, then the page Files was opened from`), deep.endsWith('/Sub') && one === `/files?p=${K}` && two === '/search', { deep, one, two });
  }
  {
    await go(`#/files?p=${encodeURIComponent(K)}`); await p.waitForSelector('.files-row'); await p.click('.pcx-head', { button: 'right', position: { x: 300, y: 10 } }); await p.waitForSelector('.pcx-menu'); await mouse(3, '.files-list'); await wait(); const kept = await at();
    ok(L('the mouse\'s back button over an open menu: the menu closes, the folder stays'), kept === `/files?p=${K}` && !(await p.$('.pcx-menu')), kept); await mouse(3, '.files-list'); await wait();
  }
  await p.keyboard.press('Alt+ArrowRight'); await wait(); ok(L('Alt+→: forward again'), (await at()) === `/files?p=${K}`, await at());
  await p.keyboard.press('Escape'); await wait(300); ok(L('Escape never leaves a page'), (await at()) === `/files?p=${K}`, await at());
  if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `pc-${lang}-files.png`) });
  const errs = watchErrors(errors); ok(L('no page errors'), !errs.length, errs); await p.close();
}
(async () => {
  const z = await F.zipListing(); const srv = await F.serve(); const port = srv.address().port; const browser = await chromium.launch();
  for (const lang of process.argv[2] ? [process.argv[2]] : ['en', 'ar']) { await phone(browser, port, z, lang); await pc(browser, port, z, lang); }
  await browser.close(); srv.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
