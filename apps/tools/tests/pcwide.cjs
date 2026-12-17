// node tests/pcwide.cjs : the computer in a big window (src/styles/pcwide.css, settings.ts applyChrome, views/dlPc.ts),
// with fakes only (a made-up downloads list, the catalogue answered by homefix.cjs):
//   · «Interface size» on Automatic grows the interface with the window — 1 up to 1440 px, about 1.11 at 1920 x 1080,
//     1.25 at 2560, 1.5 at 3840 x 2160 —; a size chosen by name (100 % too) wins; Settings offers «Automatic»;
//   · the Downloads list takes at least 60 % of the sheet, its status bar the sheet's whole width, and with the room
//     two more columns (time left, added); a poster grid has more columns than at 1258; no sideways scroll;
//   · text and pointer targets grow with the scale (CSS px x zoom at least the 1258 size x the scale; targets 40 px x zoom);
//   · 1258 x 976 is as before: no zoom, the same boxes as with 100 % chosen by name, no extra column.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
let fails = 0; const ok = (name, c, x) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const now = Date.now();
const mk = (id, name, state, extra = {}) => ({ id, kind: 'http', name, source: { url: `https://files.example/${id}` }, dir: '/downloads', state, done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: now - 3600e3 * id.charCodeAt(0), engine: 'native', ...extra });
const TASKS = [mk('a', 'glass-harbour-s01e01.mkv', 'downloading', { done: 4e8, total: 1e9, downSpeed: 2.5e6 }), mk('b', 'orbit.mp4', 'paused', { done: 1e8, total: 5e8 }), mk('c', 'paper-comets.zip', 'done', { done: 7e8, total: 7e8 }),
  mk('d', 'unknown-size-stream.ts', 'downloading', { done: 3e7, total: 0, downSpeed: 1e6 }), mk('e', 'broken-link.iso', 'failed', { done: 0, total: 2e9, error: 'HTTP 404 — the server no longer has this file' })];

async function open(br, w, h, hash, settings = {}) {
  const ctx = await br.newContext({ viewport: { width: w, height: h } });
  await F.routes(ctx, {}); await F.anilist(ctx);
  await ctx.addInitScript(({ tasks, settings }) => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'files'], lang: 'en', uiMode: 'dark', themeChosen: true, autoUpdateCheck: false, ...settings }));
    localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.themeMigrated', '1'); localStorage.setItem('kt.mainTheme', '1');
    const b = { platform: 'desktop', available: true, os: 'linux', list: async () => tasks, defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb(tasks); return () => {}; }, on: () => () => {} };
    window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
  }, { tasks: TASKS, settings });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto(F.base + hash); await p.waitForTimeout(1500);
  return { ctx, p };
}
/** The Downloads page, measured: zoom, the sheet, the list, the status bar, a few texts and targets. */
const DL = () => {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1; const R = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height }; };
  const rail = R('.nav-rail'); const vw = document.documentElement.clientWidth; const sheetW = vw - rail.w;
  const font = (s) => { const e = document.querySelector(s); return e ? parseFloat(getComputedStyle(e).fontSize) * z : 0; };
  const shown = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
  const targets = [...document.querySelectorAll('.nav-rail .rail-item, .downloads-view > .topbar .topbar-actions > .icon-btn, .downloads-view .task-actions .icon-btn')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height);
  return { z, vw, sheetW, list: R('.downloads-view .task-list'), status: R('.downloads-view .dl-status'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    fonts: { name: font('.task-card .task-name'), title: font('.downloads-view > .topbar .title > :first-child'), rail: font('.nav-rail .rail-item') }, minTarget: Math.min(...targets), eta: shown('.dl-col[data-k="eta"]'), added: shown('.task-card .dl-added') };
};
const GRID = () => { const g = document.querySelector('.kc-grid'); return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0; };
const BOXES = () => ['.nav-rail', '.downloads-view > .topbar', '.downloads-view .task-list', '.task-card', '.dl-status', '.dl-cols', '.task-card .task-name'].map((s) => { const e = document.querySelector(s); if (!e) return s + ':none'; const r = e.getBoundingClientRect(); return `${s}:${r.left},${r.top},${r.width},${r.height},${getComputedStyle(e).fontSize}`; });

(async () => {
  const web = F.serve(); F.base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  // ---------- 1258 x 976: as before
  let base;
  {
    const { ctx, p } = await open(br, 1258, 976, '#/'); await p.waitForSelector('.task-card');
    base = await p.evaluate(DL); const boxes = await p.evaluate(BOXES); await ctx.close();
    const { ctx: c2, p: p2 } = await open(br, 1258, 976, '#/', { uiScale: 100, uiScaleFixed: true }); await p2.waitForSelector('.task-card');
    const fixed = await p2.evaluate(BOXES); await c2.close();
    ok('1258 x 976: no zoom, no extra column', base.z === 1 && !base.eta && !base.added && base.overflow <= 0, base);
    ok('1258 x 976: the same boxes and sizes as with 100 % chosen by name', JSON.stringify(boxes) === JSON.stringify(fixed), { boxes, fixed });
  }
  // ---------- the rows at 1258 and the filters at 1000: a third line keeps the tools level, an unknown size says «—»,
  // the open search the desk's field, the filters' chips on whole rows
  for (const w of [1258, 1000]) {
    const { ctx, p } = await open(br, w, 976, '#/'); await p.waitForSelector('.task-card');
    const r = await p.evaluate(() => [...document.querySelectorAll('.task-card')].map((c) => { const a = c.querySelector('.task-actions').getBoundingClientRect(); const n = c.querySelector('.task-name').getBoundingClientRect(); const st = c.querySelector('.task-line > [data-k="st"]').getBoundingClientRect(); const sz = c.querySelector('.task-line > [data-k="sz"]');
      return { id: c.dataset.id, act: Math.round(a.top + a.height / 2), mid: Math.round((n.top + st.bottom) / 2), sz: sz ? sz.textContent : null, szShown: !!sz && sz.getBoundingClientRect().width > 0 }; }));
    if (w === 1258) {
      ok('1258: each row\'s tools level with its first two lines, a third line or not (±3 px)', r.every((x) => Math.abs(x.act - x.mid) <= 3), r);
      const u = r.find((x) => x.id === 'd'); ok(`1258: a download of unknown size says «—» in the Size column (${u?.sz})`, !!u && u.szShown && /—/.test(u.sz), u);
    }
    const chips = await p.evaluate(() => { const cs = document.querySelector('.downloads-view .body > .chips'); const kids = [...cs.children].filter((x) => x.getBoundingClientRect().width > 0); const tops = kids.map((x) => Math.round(x.getBoundingClientRect().top)); const segs = kids.filter((x) => x.matches('.chip:not(.sort-chip, .chip-sep ~ .chip)')); return { lines: new Set(tops).size, segLines: new Set(segs.map((x) => Math.round(x.getBoundingClientRect().top))).size, over: cs.scrollWidth > cs.clientWidth + 1 }; });
    ok(`${w}: the filters' state chips on one line (a segmented strip not broken), nothing past the edge`, chips.segLines === 1 && !chips.over, chips);
    await p.click('.downloads-view > .topbar .topbar-actions > .icon-btn[data-icon="search"]'); await p.waitForTimeout(300);
    const f = await p.evaluate(() => { const i = document.querySelector('.dl-search .search-input'); const cs = getComputedStyle(i); return { h: Math.round(i.getBoundingClientRect().height), r: parseFloat(cs.borderTopLeftRadius) }; });
    ok(`${w}: the open search is the desk's field (${f.h} px, corner ${f.r} px, not a pill)`, f.h === 44 && f.r < 16, f);
    await ctx.close();
  }
  let grid1258;
  { const { ctx, p } = await open(br, 1258, 976, '#/tv?tab=browse'); await p.waitForSelector('.kc-grid .kc', { timeout: 15000 }).catch(() => {}); grid1258 = await p.evaluate(GRID); await ctx.close(); }
  // ---------- big windows
  const SIZES = [[1920, 1080, 1.1], [2560, 1080, 1.25], [2560, 1440, 1.25], [3840, 2160, 1.5]];
  for (const [w, h, want] of SIZES) {
    const tag = `${w} x ${h}`;
    const { ctx, p } = await open(br, w, h, '#/'); await p.waitForSelector('.task-card'); await p.waitForTimeout(300);
    const d = await p.evaluate(DL);
    ok(`${tag}: the automatic size applied (${d.z}, about ${want})`, Math.abs(d.z - want) <= 0.02, d.z);
    ok(`${tag}: the list takes at least 60 % of the sheet`, d.list.w * 1 >= 0.6 * d.sheetW, { list: d.list.w, sheet: d.sheetW });
    ok(`${tag}: the status bar spans the sheet`, d.status.w >= d.sheetW - 2, { status: d.status.w, sheet: d.sheetW });
    ok(`${tag}: no sideways scroll`, d.overflow <= 0, d.overflow);
    ok(`${tag}: the time left and the date added in columns of their own`, d.eta && d.added, d);
    const fontsOk = Object.keys(base.fonts).every((k) => d.fonts[k] >= base.fonts[k] * d.z - 0.05);
    ok(`${tag}: text at least its 1258 size x the scale`, fontsOk, { base: base.fonts, now: d.fonts, z: d.z });
    ok(`${tag}: pointer targets at least 40 px x the scale`, d.minTarget >= 40 * d.z - 0.5, d.minTarget);
    ok(`${tag}: no page errors`, !p.errs.length, p.errs); await ctx.close();
    const g = await open(br, w, h, '#/tv?tab=browse'); await g.p.waitForSelector('.kc-grid .kc', { timeout: 15000 }).catch(() => {});
    const cols = await g.p.evaluate(GRID); const ov = await g.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(`${tag}: the poster grid has more columns than at 1258 (${cols} > ${grid1258}), no sideways scroll`, cols > grid1258 && ov <= 0, { cols, grid1258, ov }); await g.ctx.close();
  }
  // ---------- what script places at the pointer or under a button lands there under the zoom
  {
    const { ctx, p } = await open(br, 2560, 1080, '#/'); await p.waitForSelector('.task-card');
    const btn = p.locator('.downloads-view > .topbar .topbar-actions > .icon-btn[data-icon="more"]'); await btn.hover(); await p.waitForTimeout(900);
    const tip = await p.evaluate(() => { const t = document.querySelector('.kt-tip.on'); const b = document.querySelector('.downloads-view > .topbar .topbar-actions > .icon-btn[data-icon="more"]').getBoundingClientRect(); if (!t) return null; const r = t.getBoundingClientRect(); return { top: r.top, bBottom: b.bottom, fs: parseFloat(getComputedStyle(t).fontSize) * (t.currentCSSZoom || 1) }; });
    ok('2560 x 1080: a toolbar tooltip just under its button, its text grown with the interface', !!tip && tip.top >= tip.bBottom && tip.top - tip.bBottom < 16 && tip.fs >= 13 * 1.25 - 0.5, tip);
    const row = await p.locator('.task-card .task-main').first().boundingBox(); const at = { x: Math.round(row.x + 200), y: Math.round(row.y + 10) };
    await p.mouse.click(at.x, at.y, { button: 'right' }); await p.waitForTimeout(500);
    const menu = await p.evaluate(() => { const m = document.querySelector('.sheet.as-menu'); if (!m) return null; const r = m.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width }; });
    ok('2560 x 1080: a row\'s right-click menu opens at the pointer', !!menu && Math.abs(menu.l - at.x) <= 2 && Math.abs(menu.t - at.y) <= 2 && menu.w >= 220 * 1.25 - 1, { menu, at });
    await ctx.close();
  }
  // ---------- a size chosen by name wins
  for (const [scale, want] of [[100, 1], [110, 1.1]]) {
    const { ctx, p } = await open(br, 2560, 1440, '#/', { uiScale: scale, uiScaleFixed: true }); await p.waitForSelector('.task-card');
    const d = await p.evaluate(DL);
    ok(`2560 x 1440, ${scale} % chosen: the zoom is ${want}, the status bar on screen`, Math.abs(d.z - want) < 0.001 && d.status.h > 0, d); await ctx.close();
  }
  // ---------- Settings: «Automatic» offered and chosen by default
  {
    const { ctx, p } = await open(br, 1920, 1080, '#/settings/general'); await p.waitForTimeout(800);
    const row = await p.evaluate(() => { const r = [...document.querySelectorAll('.row')].find((x) => /Interface size/.test(x.textContent)); return r ? r.querySelector('.pick-btn')?.textContent.trim() : null; });
    ok('Settings: «Interface size» shows «Automatic» by default', /Automatic/.test(row || ''), row);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
