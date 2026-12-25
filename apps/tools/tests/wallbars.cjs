// node tests/wallbars.cjs [en|ar]: the WALLPAPER'S EFFECTS (src/theme/wallFx.ts, bgLib.ts Look.fx, bgRun.ts, animbg.ts,
// src/views/bgLibrary.ts) — the picture's opacity, vignette and grain; each bar, the panels and cards, the sheets and
// menus over it: their opacity, the blur behind them, a tint, a hairline, a shadow; presets.
//  1. the rules: a look's effects cleaned (ranges, words, a yellow tint moved out, unset kept as the theme's); each
//     control writes its own surface's variables and no other's; solid instead of blurred; a tint drawn to readable;
//     the presets;
//  2. the page (a computer, 1920×1080, a long Downloads list): each control changes its surface and only it;
//  3. kept: saved, across a reload, through a settings backup and its restore; per look (dark and light);
//  4. text: readable (4.5:1) over every surface at the extremes — clear bars over a bright picture with «Keep text
//     readable» off, a mid-grey tint, light mode over a dark picture; the picture's own opacity, vignette and grain drawn;
//  5. the sheet: the groups, a Reset each, the presets (one chosen and saved; one of the reader's own saved and removed),
//     the previews' surfaces changed by their own group only;
//  6. a phone: the same controls where the surface exists (top and bottom bars, cards, sheets), nothing to tap under
//     48 px, the bars changed on the page, text readable;
//  7. the start JS: none of this in it.
// Only loopback and made-up pictures (drawn here on a canvas).
// Run: NODE_PATH=$(npm root -g) node tests/wallbars.cjs [en|ar]
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const SHOTS = process.env.KT_WALL_SHOTS || '';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); if (!c) fails++; };
const PC = { viewport: { width: 1920, height: 1080 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const T = { en: { mine: 'Your pictures' }, ar: { mine: 'صورك' } }[LANG];
/** Made-up downloads: a long list. */
const TASKS = Array.from({ length: 300 }, (_, i) => ({ id: 'g' + i, kind: i % 3 ? 'http' : 'torrent', name: `Made-up file ${i + 1} — sample episode ${i % 24 + 1}.mkv`, source: { url: `https://files.test/f${i}.mkv` }, dir: '/d', state: ['downloading', 'done', 'queued', 'paused', 'failed'][i % 5], done: (i * 37 % 100) * 1e7, total: 1e9, downSpeed: i % 5 === 0 ? 2.5e6 : 0, upSpeed: 0, files: [], addedAt: 1765000000000 - i * 60000 }));

function init({ settings, phone, lang, tasks }) {
  localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.themeMigrated', '1'); localStorage.setItem('kt.mainTheme', '1');
  if (!sessionStorage.getItem('kt.wall.keep')) localStorage.setItem('kt.settings', JSON.stringify({ themeChosen: true, autoUpdateCheck: false, ...settings }));
  localStorage.setItem('kt.anim.perf', '1');
  // (Made-up pictures: a bright sky with a pale face; a dark room; a busy one — stripes and spots of many colours.)
  const mk = (w, h, paint) => new Promise((res) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; paint(cv.getContext('2d'), w, h); cv.toBlob(res, 'image/png'); });
  window.__mk = {
    bright: (w = 1200, h = 800) => mk(w, h, (g) => { const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#9ccdf2'); sky.addColorStop(1, '#ffffff'); g.fillStyle = sky; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(w * (0.1 + i * 0.17), h * (0.2 + (i % 2) * 0.12), w * 0.1, h * 0.06, 0, 0, Math.PI * 2); g.fill(); } g.fillStyle = '#f7e9e2'; g.beginPath(); g.ellipse(w * 0.55, h * 0.45, w * 0.16, h * 0.3, 0, 0, Math.PI * 2); g.fill(); }),
    dark: (w = 1600, h = 1000) => mk(w, h, (g) => { g.fillStyle = '#10151d'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b2530'; g.fillRect(0, h * 0.25, w, h * 0.5); g.fillStyle = '#5c4a40'; g.beginPath(); g.arc(w * 0.28, h * 0.6, h * 0.08, 0, Math.PI * 2); g.fill(); }),
    busy: (w = 1400, h = 900) => mk(w, h, (g) => { const cols = ['#e8f0ff', '#101820', '#2e86de', '#c0392b', '#27ae60', '#8e44ad', '#ffffff', '#16a085']; for (let i = 0; i < 40; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(i * w / 40, 0, w / 40 + 1, h); } for (let i = 0; i < 120; i++) { g.fillStyle = cols[(i * 7) % cols.length]; g.beginPath(); g.arc((i * 97) % w, (i * 53) % h, 12 + (i % 5) * 9, 0, Math.PI * 2); g.fill(); } }),
  };
  if (phone) { const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }) }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] }; return; }
  const list = tasks || [];
  const base = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => list, onTasks: (cb) => { cb(list); return () => {}; }, defaultDir: async () => '/d' };
  window.kurokawaTools = new Proxy(base, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
}

/** The lowest text contrast over the background and its panels (as tests/wallpaper.cjs measures it). */
const READ = () => {
  const cv = document.querySelector('#kt-animbg .abg-canvas'); const k = cv.width / (innerWidth + 32); const img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const parse = (s) => { let m = /rgba?\(([^)]+)\)/.exec(s); if (m) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [v[0], v[1], v[2], v[3] ?? 1]; } m = /color\(srgb ([^)]+)\)/.exec(s); if (m) { const v = m[1].split(/[ /]+/).filter(Boolean).map(parseFloat); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1]; } return [0, 0, 0, 0]; };
  const over = (t, u) => [t[0] * t[3] + u[0] * (1 - t[3]), t[1] * t[3] + u[1] * (1 - t[3]), t[2] * t[3] + u[2] * (1 - t[3]), 1];
  // (The computer's raised sheet, a fixed layer under the page, is under every text of the page's body.)
  const desk = getComputedStyle(document.body, '::after'); const deskBg = desk.content && desk.content !== 'none' ? parse(desk.backgroundColor) : [0, 0, 0, 0];
  let w = 99, at = null, n = 0; const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue.trim()) continue; const el = node.parentElement; if (!el || el.closest('#kt-animbg,script,style,[hidden],[aria-hidden="true"],.toast')) continue;
    const st = getComputedStyle(el); if (st.visibility === 'hidden' || +st.opacity === 0) continue;
    const range = document.createRange(); range.selectNodeContents(node); const rr = range.getBoundingClientRect();
    if (rr.width < 2 || rr.height < 2 || rr.top < 0 || rr.left < 0 || rr.bottom > innerHeight || rr.right > innerWidth) continue;
    let sum = [0, 0, 0], c = 0; const x0 = Math.floor((rr.left + 16) * k), x1 = Math.ceil((rr.right + 16) * k), y0 = Math.floor((rr.top + 16) * k), y1 = Math.ceil((rr.bottom + 16) * k);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * cv.width + x) * 4; sum[0] += img[j]; sum[1] += img[j + 1]; sum[2] += img[j + 2]; c++; }
    if (!c) continue; let back = [sum[0] / c, sum[1] / c, sum[2] / c, 1];
    if (el.closest('.view>.body')) back = over(deskBg, back);
    const chain = []; for (let a = el; a && a !== document.documentElement; a = a.parentElement) chain.push(a);
    for (const a of chain.reverse()) { const cs = getComputedStyle(a); back = over(parse(cs.backgroundColor), back); const m = /^linear-gradient\((rgba?\([^)]*\)|color\([^)]*\)), \1\)$/.exec(cs.backgroundImage); if (m) back = over(parse(m[1]), back); }
    if (el.closest('[data-abg-halo]')) { const g = getComputedStyle(document.documentElement).getPropertyValue('--abg-g').trim().split(/\s+/).map(Number); if (g.length === 3) back = over([g[0], g[1], g[2], 0.35], back); }
    const fg = parse(st.color); if (fg[3] < 0.05) continue; const ratio = cr(over(fg, back), back); n++;
    if (ratio < w) { w = ratio; at = { text: node.nodeValue.trim().slice(0, 30), ratio: +ratio.toFixed(2) }; }
  }
  return { w: +w.toFixed(2), at, n };
};
/** Each surface's own look now: background colour, backdrop filter, box shadow. */
const SNAP = () => {
  const cs = (el, pseudo) => { if (!el) return null; const s = getComputedStyle(el, pseudo); return { bg: s.backgroundColor, bf: s.backdropFilter || s.webkitBackdropFilter || 'none', bs: s.boxShadow }; };
  return { rail: cs(document.querySelector('.nav-rail')), top: cs(document.querySelector('.view>.topbar')), nav: cs(document.querySelector('.bottom-nav')), status: cs(document.querySelector('.dl-status')),
    // (The computer's raised sheet: its fixed layer, or — while the panels' look is the reader's — each page's body.)
    desk: document.documentElement.classList.contains('pc') ? { after: cs(document.body, '::after'), body: cs(document.querySelector('.view>.body')) } : null, card: cs(document.getElementById('wb-card')), sheet: cs(document.getElementById('wb-sheet')) };
};
const alphaOf = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s) || /color\(srgb ([^)]+)\)/.exec(s); if (!m) return 1; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return v.length > 3 ? v[3] : 1; };

(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const open = async (o, opts, route = '#/') => {
    const ctx = await br.newContext(o); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(init, { lang: LANG, ...opts }); await p.goto(base + route); await p.waitForSelector('.view, body'); await p.waitForTimeout(500);
    return { p, ctx, errs };
  };
  const waitFor = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const settings = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')));
  const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${name}-${LANG}.png`) }); } };
  /** The page shown again from what is saved (the wallpaper drawn, its scrim measured). */
  const again = async (p) => { await p.evaluate(() => sessionStorage.setItem('kt.wall.keep', '1')); await p.reload(); await waitFor(p, () => document.querySelector('#kt-animbg')?.dataset.engine === 'scene' && document.documentElement.classList.contains('wfx'), null, 12000); await p.waitForTimeout(3300); };
  /** The chosen wallpaper's look changed (`dark`, and `light` for its own light-mode look) and saved. */
  const saveLook = (p, id, dark, light) => p.evaluate(async ([id, dark, light]) => { const { lib } = await window.__ktAnimPerf.bglib(); const it = lib.libItems().find((x) => x.id === id); lib.saveItem({ ...it, ...dark, ...(light ? { lt: { ...lib.lookOf(it, false), ...light } } : { lt: undefined }) }); }, [id, dark, light || null]);
  const bars = (s) => ({ rail: { ...s }, top: { ...s }, nav: { ...s }, status: { ...s } });

  /* ---------- 1. the rules ---------- */
  {
    const { p, ctx, errs } = await open(PC, { settings: { theme: 'frost', uiMode: 'dark', animBg: 'drift' } });
    ok('the test hook is there', await waitFor(p, () => !!window.__ktAnimPerf?.bglib, null, 8000));
    const r = await p.evaluate(async () => {
      const { lib, fx } = await window.__ktAnimPerf.bglib(); const out = {};
      out.clean = lib.cleanFx({ op: 3, vig: -1, grain: 'x', link: 'no', bars: { rail: { op: 2, blur: 99, tint: '#f2c200', line: 'yes' }, top: { tint: 'pic', op: 0.3 }, nav: 'x' }, pan: { op: 0.5, shadow: 9, tint: '#123456', line: false }, sht: { op: 0.4, line: true, blur: -3 } });
      const it = { id: 'abcdef12', name: 'Sky', kind: 'image', type: 'image/webp', bytes: 1, w: 10, h: 10, at: 1, from: 'file', pal: ['#3366aa'], col: { accent: 'auto', accent2: 'auto', tint: 'auto' } };
      out.def = lib.cleanItem(it).fx; out.lt = lib.cleanItem({ ...it, lt: { fx: { bars: { top: { op: 0.9 } } } }, fx: { bars: { top: { op: 0.1 } } } });
      // (Each control writes its own surface's variables, no other's.)
      const ctx = { ground: [18, 19, 22, 1], texts: [[236, 238, 242, 1], [196, 200, 208, 1]], pic: [51, 102, 170, 1], solid: false, rtl: false };
      const props = { op: 0.4, blur: 20, line: true, tint: '#3366aa', shadow: 0.5 }; out.iso = [];
      out.none = Object.keys(fx.fxVars(lib.FX_DEFAULTS, ctx).vars).length;
      for (const key of ['rail', 'top', 'nav', 'status', 'pan', 'sht']) for (const [prop, v] of Object.entries(props)) {
        if (key === 'sht' && (prop === 'line' || prop === 'tint' || prop === 'shadow')) continue; if (key !== 'pan' && prop === 'shadow') continue; if (key === 'pan' && prop === 'tint') continue;
        const f = JSON.parse(JSON.stringify(lib.FX_DEFAULTS)); if (key === 'pan' || key === 'sht') f[key] = { [prop]: v }; else f.bars[key] = { [prop]: v };
        const names = Object.keys(fx.fxVars(lib.cleanFx(f), ctx).vars); const bad = !names.length || names.some((n) => !n.startsWith(`--wfx-${key}-`));
        if (bad) out.iso.push({ key, prop, names });
      }
      // (Solid instead of blurred: no blur, a solid tone.)
      const blurred = lib.cleanFx({ bars: { top: { op: 0.3, blur: 20 } } });
      out.solid = fx.fxVars(blurred, { ...ctx, solid: true }).vars; out.glass = fx.fxVars(blurred, ctx).vars;
      // (A tint drawn until the text reads on it; a yellow one moved out of the yellows.)
      const tc = fx.readableTint([200, 200, 205, 1], ctx); const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
      out.tintRatio = Math.min(...ctx.texts.map((t) => (Math.max(L(t), L(tc)) + 0.05) / (Math.min(L(t), L(tc)) + 0.05)));
      out.yellow = fx.readableTint([240, 200, 0, 1], ctx);
      // (The presets: each a clean look; each different; a look «is» a preset when it matches.)
      const cur = lib.cleanItem(it); out.presets = fx.PRESETS.map((x) => { const pl = x.make(cur); return { id: x.id, same: fx.samePreset(pl, x.make(cur)), json: JSON.stringify(pl) }; });
      return out;
    });
    const c = r.clean;
    ok('cleaned: picture opacity, vignette and grain held to their ranges; the bars linked unless switched off', c.op === 1 && c.vig === 0 && c.grain === 0 && c.link === true, c);
    const hue = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const mx = Math.max(...v), mn = Math.min(...v); const d = mx - mn; if (!d) return -1; let h = mx === v[0] ? ((v[1] - v[2]) / d) % 6 : mx === v[1] ? (v[2] - v[0]) / d + 2 : (v[0] - v[1]) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
    ok('…a bar: opacity and blur held (1, 40 px), a yellow tint moved out of the yellows, a word that is not a switch left as the theme\'s', c.bars.rail.op === 1 && c.bars.rail.blur === 40 && (hue(c.bars.rail.tint) < 15 || hue(c.bars.rail.tint) > 70) && c.bars.rail.line === undefined, c.bars.rail);
    ok('…the picture\'s own colour kept as a choice; junk is the theme\'s own', c.bars.top.tint === 'pic' && c.bars.top.op === 0.3 && JSON.stringify(c.bars.nav) === '{}', c.bars);
    ok('…panels: opacity, a shadow held to 1, no tint; sheets: opacity, no hairline, the blur held to 0', c.pan.op === 0.5 && c.pan.shadow === 1 && c.pan.tint === undefined && c.pan.line === false && c.sht.op === 0.4 && c.sht.line === undefined && c.sht.blur === 0, { pan: c.pan, sht: c.sht });
    ok('a new wallpaper: the picture as it is, every surface the theme\'s own', r.def.op === 1 && r.def.vig === 0 && r.def.grain === 0 && r.def.link && Object.values(r.def.bars).every((x) => !Object.keys(x).length) && !Object.keys(r.def.pan).length && !Object.keys(r.def.sht).length && r.none === 0, r.def);
    ok('stored per look: dark and light each their own', r.lt.fx.bars.top.op === 0.1 && r.lt.lt.fx.bars.top.op === 0.9, { dark: r.lt.fx.bars.top, light: r.lt.lt.fx.bars.top });
    ok('each control (opacity, blur, hairline, tint, shadow) writes its own surface\'s variables, no other\'s (6 surfaces)', r.iso.length === 0, r.iso);
    ok('solid instead of blurred: no blur, a solid tone (≥ 92 %)', r.solid['--wfx-top-f'] === 'none' && /9[2-9](\.\d)?%|transparent\)$/.test(r.solid['--wfx-top-bg']) && !/ 30%/.test(r.solid['--wfx-top-bg']) && /blur\(20px\)/.test(r.glass['--wfx-top-f']) && / 30%/.test(r.glass['--wfx-top-bg']), { solid: r.solid, glass: r.glass });
    ok(`a tint drawn toward the ground until every text role reads on it (${r.tintRatio.toFixed(2)}:1)`, r.tintRatio >= 4.9, r.tintRatio);
    const yh = hue('#' + r.yellow.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
    ok('…a yellow one moved out of the yellow-to-orange band', yh < 15 || yh > 70 || yh === -1, r.yellow);
    ok('the presets: six, each its own look, each matching itself', r.presets.length === 6 && r.presets.every((x) => x.same) && new Set(r.presets.map((x) => x.json)).size === 6, r.presets.map((x) => x.id));
    ok('no page errors (1)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 2–4. the page on a computer: each control its own surface; kept; readable ---------- */
  {
    const { p, ctx, errs } = await open(PC, { settings: { theme: 'frost', uiMode: 'dark', animBg: 'drift' }, tasks: TASKS });
    await waitFor(p, () => !!window.__ktAnimPerf?.bglib, null, 8000);
    const ids = await p.evaluate(async () => { const { lib, set } = await window.__ktAnimPerf.bglib(); const a = await lib.addFile(await window.__mk.bright(), 'Sky'); const b = await lib.addFile(await window.__mk.dark(), 'Room'); const c = await lib.addFile(await window.__mk.busy(), 'Busy'); set({ animBg: 'scene:user:' + a.id }); return { bright: a.id, dark: b.id, busy: c.id }; });
    await again(p);
    ok('a computer: the wallpaper behind the app, its effects\' layer on', await p.evaluate(() => document.documentElement.classList.contains('wfx') && !!document.getElementById('kt-wallfx')));
    // (A card and a sheet of the page's own kinds, to be measured beside the bars.)
    await p.evaluate(() => { for (const [id, cls] of [['wb-card', 'card'], ['wb-sheet', 'sheet']]) { const d = document.createElement('div'); d.id = id; d.className = cls; d.style.cssText = 'position:fixed;left:-400px;top:0;width:100px;height:40px'; document.body.append(d); } });
    const iso = await p.evaluate(async (SNAPs) => {
      const SNAP = new Function(`return (${SNAPs})()`); const { lib, fx } = await window.__ktAnimPerf.bglib();
      const ctx = { ground: [18, 19, 22, 1], texts: [[236, 238, 242, 1]], pic: [51, 102, 170, 1], solid: false, rtl: document.documentElement.dir === 'rtl' };
      const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      // (Measured without the bars' own transitions: each change read as it ends, not halfway.)
      const still = document.createElement('style'); still.textContent = '*,*::before,*::after{transition:none!important}'; document.head.append(still);
      fx.applyPageFx(lib.FX_DEFAULTS, ctx); await settle(); const base = SNAP(); const out = [];
      const where = { rail: ['rail'], top: ['top'], status: ['status'], pan: ['desk', 'card'], sht: ['sheet'] };
      const props = { op: 0.3, blur: 22, line: true, tint: '#3366aa', shadow: 0.8 };
      for (const key of Object.keys(where)) for (const [prop, v] of Object.entries(props)) {
        if (key === 'sht' && (prop === 'line' || prop === 'tint' || prop === 'shadow')) continue; if (key !== 'pan' && prop === 'shadow') continue; if (key === 'pan' && prop === 'tint') continue;
        const f = JSON.parse(JSON.stringify(lib.FX_DEFAULTS)); if (key === 'pan' || key === 'sht') f[key] = { [prop]: v }; else f.bars[key] = { [prop]: v };
        fx.applyPageFx(lib.cleanFx(f), ctx); await settle(); const now = SNAP();
        const changed = Object.keys(now).filter((k) => now[k] && base[k] && JSON.stringify(now[k]) !== JSON.stringify(base[k]));
        // (The raised sheet's blur is baked into the picture, not a style: checked below.)
        const want = where[key].filter((k) => !(k === 'desk' && (prop === 'line' || prop === 'shadow' || prop === 'blur')));
        out.push({ key, prop, changed, ok: changed.length === want.length && want.every((k) => changed.includes(k)) });
      }
      still.remove(); return out;
    }, SNAP.toString());
    ok(`a computer, 1920×1080: each control changes its own surface and only it (${iso.length} controls: the sidebar, the title bar, the status bar, the raised sheet and cards, the sheets)`, iso.every((x) => x.ok), iso.filter((x) => !x.ok));

    // (Saved through the app: clear blurred bars, half-clear panels, sheets — then a reload.)
    const look = { guard: true, dim: 0.1, fx: { op: 0.9, vig: 0.3, grain: 0.2, link: true, bars: bars({ op: 0.25, blur: 18, line: false }), pan: { op: 0.4, blur: 10, line: true, shadow: 0.4 }, sht: { op: 0.6, blur: 20 } } };
    await saveLook(p, ids.bright, look); await again(p);
    const s1 = { ...(await p.evaluate(SNAP)), sheetBlur: await p.evaluate(() => window.__ktAnimPerf()?.scene?.sheetBlur) };
    const near = (a, b) => Math.abs(a - b) < 0.03;
    ok('saved, after a reload: the bars clear (25 %) and blurred (18 px), no hairline', near(alphaOf(s1.rail.bg), 0.25) && near(alphaOf(s1.top.bg), 0.25) && /blur\(18px\)/.test(s1.rail.bf) && /blur\(18px\)/.test(s1.top.bf) && s1.rail.bs === 'none', { rail: s1.rail, top: s1.top });
    ok('…the raised sheet at 40 % (the page\'s body), blurred 10 px — baked into the still picture, no live backdrop blur', near(alphaOf(s1.desk.body.bg), 0.4) && s1.sheetBlur === 10 && s1.desk.after.bf === 'none' && s1.desk.body.bf === 'none' && alphaOf(s1.desk.after.bg) === 0, s1.desk);
    // (Through a settings backup: the file made, the settings cleared, the file restored — the same effects.)
    const before = await settings(p);
    const B = await (async () => {
      const out = await esb.build({ entryPoints: [path.join(__dirname, '..', 'src/backup.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [{ name: 'stub', setup(b) { /* (The library's part of a backup has a test of its own: mangastore.cjs.) */ b.onResolve({ filter: /^\.\/(?:backupStream|saveFile)$/ }, (x) => ({ path: x.path, external: true })); b.onResolve({ filter: /^\.\/native$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const saveText = async () => null;', loader: 'js' })); } }] });
      class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
      globalThis.localStorage = new Mem(); globalThis.window = globalThis.window || new EventTarget();
      const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return { B: m.exports, Mem };
    })();
    localStorage.setItem('kt.settings', JSON.stringify({ ...before, wallFxPresets: [{ id: 'mine01', name: 'Mine', look: { dim: 0.2, blur: 4, fx: look.fx } }] }));
    const file = B.B.backupText(); globalThis.localStorage = new B.Mem(); B.B.restoreBackup(file);
    const restored = localStorage.getItem('kt.settings');
    await p.evaluate((v) => { localStorage.removeItem('kt.settings'); localStorage.setItem('kt.settings', v); }, restored); await again(p);
    const s2 = { ...(await p.evaluate(SNAP)), sheetBlur: await p.evaluate(() => window.__ktAnimPerf()?.scene?.sheetBlur) }; const after = await settings(p);
    ok('a settings backup and its restore: the effects and the reader\'s own presets come back, the page the same', JSON.stringify(after.animBgLib) === JSON.stringify(before.animBgLib) && after.wallFxPresets?.[0]?.name === 'Mine' && JSON.stringify(s2) === JSON.stringify(s1), { s1: s1.rail, s2: s2.rail });
    // (Readable at the extremes.)
    const rd1 = await p.evaluate(READ);
    ok(`text readable over clear blurred bars on a bright sky (lowest ${rd1.w}:1 over ${rd1.n} texts)`, rd1.w >= 4.5 && rd1.n > 20, rd1);
    await shot(p, 'wallbars-pc-bright');
    await saveLook(p, ids.bright, { guard: false, dim: 0, blur: 0, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({ op: 0, blur: 0, line: false }), pan: { op: 0, blur: 0 }, sht: { op: 0, blur: 0 } } }); await again(p);
    const rd2 = await p.evaluate(READ); const sc2 = await p.evaluate(() => window.__ktAnimPerf()?.scene);
    ok(`every surface fully clear, «Keep text readable» off, a bright sky: still readable (lowest ${rd2.w}:1 over ${rd2.n} texts; the scrim veils as far as text needs: ${sc2?.panelScrim})`, rd2.w >= 4.5 && rd2.n > 20 && sc2?.autoDim === 0, { rd2, sc2 });
    await saveLook(p, ids.bright, { guard: true, dim: 0.15, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({ op: 1, blur: 0, tint: '#8a9098', line: true }), pan: {}, sht: {} } }); await again(p);
    const rd3 = await p.evaluate(READ); const tintBg = await p.evaluate(() => getComputedStyle(document.querySelector('.nav-rail')).backgroundColor);
    ok(`a mid-grey bar colour: drawn toward the ground until its text reads (lowest ${rd3.w}:1; the bar ${tintBg})`, rd3.w >= 4.5 && !/rgb\(138, 144, 152\)/.test(tintBg), { rd3, tintBg });
    // (The busy picture, clear glass: readable.)
    await p.evaluate(async (id) => { const { set } = await window.__ktAnimPerf.bglib(); set({ animBg: 'scene:user:' + id }); }, ids.busy);
    await saveLook(p, ids.busy, { guard: true, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({ op: 0.3, blur: 14, line: true }), pan: { op: 0.38, blur: 12, line: true, shadow: 0.3 }, sht: { op: 0.62, blur: 24 } } }); await again(p);
    const rd4 = await p.evaluate(READ);
    ok(`a busy picture under clear glass: readable (lowest ${rd4.w}:1)`, rd4.w >= 4.5, rd4);
    await shot(p, 'wallbars-pc-busy');
    // (The picture's own opacity, vignette and grain, drawn: a corner much nearer the ground than without the vignette.)
    const px = (p) => p.evaluate(() => { const c = document.querySelector('#kt-animbg canvas'); const g = c.getContext('2d'); const at = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]; return { corner: at(24, 24), mid: at(Math.round(c.width / 2), Math.round(c.height / 2)) }; });
    const fxOnly = (o) => ({ guard: false, dim: 0, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({}), pan: {}, sht: {}, ...o } });
    /** How much the pixels of a 12×12 block differ (its standard deviation); `find`: the first flat mid-tone block. */
    const block = (p, at) => p.evaluate((at) => {
      const c = document.querySelector('#kt-animbg canvas'); const g = c.getContext('2d'); const sd = (x, y) => { const d = g.getImageData(x, y, 12, 12).data; const v = []; for (let i = 0; i < d.length; i += 4) v.push(d[i] + d[i + 1] + d[i + 2]); const m = v.reduce((a, b) => a + b, 0) / v.length; return { m, sd: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) }; };
      if (at) return { at, ...sd(at[0], at[1]) };
      for (let y = 40; y < c.height - 40; y += 23) for (let x = 40; x < c.width - 40; x += 23) { const r = sd(x, y); if (r.sd < 3 && r.m > 180 && r.m < 560) return { at: [x, y], ...r }; }
      return null;
    }, at);
    await saveLook(p, ids.busy, fxOnly({})); await again(p); const plain = await px(p); const flat = await block(p, null);
    await saveLook(p, ids.busy, fxOnly({ vig: 1 })); await again(p); const vig = await px(p);
    await saveLook(p, ids.busy, fxOnly({ grain: 1 })); await again(p); const grain = flat ? await block(p, flat.at) : null;
    await saveLook(p, ids.busy, fxOnly({ op: 0.2 })); await again(p);
    const faded = await p.evaluate(() => { const c = document.querySelector('#kt-animbg canvas'); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let mx = 0; for (let i = 0; i < d.length; i += 4 * 97) mx = Math.max(mx, d[i] + d[i + 1] + d[i + 2]); return mx; });
    const dist = (c) => Math.abs(c[0] - 18) + Math.abs(c[1] - 19) + Math.abs(c[2] - 22);
    ok(`the vignette: the corner drawn toward the ground (${dist(vig.corner)} from it, ${dist(plain.corner)} without), the middle kept`, dist(vig.corner) < dist(plain.corner) * 0.3 && Math.abs(dist(vig.mid) - dist(plain.mid)) < dist(plain.mid) * 0.25 + 6, { plain, vig });
    ok(`the grain: the pixels of a flat mid-tone place differ from each other (${grain?.sd.toFixed(1)}, ${flat?.sd.toFixed(1)} without)`, !!flat && grain.sd > flat.sd + 6, { flat, grain });
    ok(`the picture\'s opacity at 20 %: faded into the dark ground (brightest ${faded} of 765)`, faded < 260, faded);
    // (Per look: its own bars in light mode.)
    await saveLook(p, ids.busy, { guard: true, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({ op: 0.2 }), pan: {}, sht: {} } }, { guard: true, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({ op: 0.9 }), pan: {}, sht: {} } }); await again(p);
    const dk = await p.evaluate(() => getComputedStyle(document.querySelector('.nav-rail')).backgroundColor);
    await p.evaluate(async () => { const { set } = await window.__ktAnimPerf.bglib(); set({ uiMode: 'light' }); }); await p.waitForTimeout(2500);
    const lt = await p.evaluate(() => getComputedStyle(document.querySelector('.nav-rail')).backgroundColor);
    ok('per look: the dark look\'s bars in dark mode (20 %), the light look\'s in light mode (90 %)', near(alphaOf(dk), 0.2) && near(alphaOf(lt), 0.9), { dk, lt });
    // (Light mode over the dark room, every surface clear.)
    await p.evaluate(async (id) => { const { set } = await window.__ktAnimPerf.bglib(); set({ animBg: 'scene:user:' + id }); }, ids.dark);
    await saveLook(p, ids.dark, { guard: false, dim: 0, fx: { op: 1, vig: 0, grain: 0, link: true, bars: bars({ op: 0, blur: 0 }), pan: { op: 0 }, sht: { op: 0 } } }); await again(p);
    const rd5 = await p.evaluate(READ);
    ok(`light mode over a dark picture, every surface clear, «Keep text readable» off: readable (lowest ${rd5.w}:1)`, rd5.w >= 4.5 && rd5.n > 20, rd5);
    await shot(p, 'wallbars-pc-light-dark');
    ok('no page errors (2–4)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 5. the sheet on a computer ---------- */
  {
    const { p, ctx, errs } = await open(PC, { settings: { theme: 'frost', uiMode: 'dark', animBg: 'drift' } });
    await waitFor(p, () => !!window.__ktAnimPerf?.bglib, null, 8000);
    await p.evaluate(async () => { const { lib, set } = await window.__ktAnimPerf.bglib(); const a = await lib.addFile(await window.__mk.busy(), 'Busy'); set({ animBg: 'scene:user:' + a.id }); sessionStorage.setItem('kt.wall.keep', '1'); });
    await p.goto(base + '#/settings/appearance'); await p.waitForSelector('[data-bg-act="adjust"]');
    await p.locator('[data-bg-act="adjust"]').scrollIntoViewIfNeeded(); await p.locator('[data-bg-act="adjust"]').click();
    ok('the sheet: its previews drawn', await waitFor(p, () => document.querySelector('.bg-sheet .wall-wide')?.dataset.engine === 'scene', null, 8000));
    await p.waitForTimeout(600);
    const form = await p.evaluate(() => { const sh = document.querySelector('.bg-sheet'); return { secs: [...sh.querySelectorAll('[data-sec]')].map((x) => x.dataset.sec), resets: [...sh.querySelectorAll('[data-bg-act^="reset-"]')].map((x) => x.dataset.bgAct), keys: [...sh.querySelectorAll('[data-bg]')].map((x) => x.dataset.bg), presets: [...sh.querySelectorAll('[data-preset]')].map((x) => x.dataset.preset), checks: sh.querySelectorAll('input[type="checkbox"]:not([role="switch"])').length, mock: sh.querySelectorAll('.wall-wide .wfx-m').length }; });
    ok('…grouped: presets at the top, then the picture, the bars, the panels and cards, the sheets and menus', ['presets', 'picture', 'bars', 'pan', 'sht'].every((k) => form.secs.includes(k)) && form.secs.indexOf('presets') < form.secs.indexOf('picture') && form.secs.indexOf('picture') < form.secs.indexOf('bars'), form.secs);
    ok('…a Reset for each group', ['reset-picture', 'reset-bars', 'reset-pan', 'reset-sht'].every((k) => form.resets.includes(k)), form.resets);
    ok('…the controls: the picture\'s opacity, blur, veil, vignette, grain; the bars linked, their opacity, blur, hairline; the panels\' opacity, blur, hairline, shadow; the sheets\' opacity and blur', ['pic-op', 'blur', 'dim', 'vig', 'grain', 'bri', 'con', 'sat', 'bars-link', 'bars-op', 'bars-blur', 'bars-line', 'pan-op', 'pan-blur', 'pan-line', 'pan-shadow', 'sht-op', 'sht-blur'].every((k) => form.keys.includes(k)), form.keys);
    ok('…the presets offered, switches only, the previews carrying the app\'s surfaces', ['theme', 'clear', 'frost', 'solid', 'dim', 'bars'].every((k) => form.presets.includes(k)) && form.checks === 0 && form.mock >= 6, form);
    // (A control changes its own surfaces in the previews, and outlines them.)
    const mockSnap = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.bg-sheet .wall-wide .wfx-m')].map((el, i) => [el.className.replace(/^wfx-m /, '') + i, getComputedStyle(el).backgroundColor + '|' + getComputedStyle(el).backdropFilter])));
    const m0 = await mockSnap();
    const slide = (key, v) => p.locator(`.bg-sheet input[data-bg="${key}"]`).evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await slide('bars-op', 0.2); await p.waitForTimeout(100);
    const m1 = await mockSnap(); const hl = await p.evaluate(() => document.querySelector('.bg-sheet .wall-wide').classList.contains('wfx-hl-bars'));
    const ch1 = Object.keys(m1).filter((k) => m1[k] !== m0[k]);
    ok('the bars\' opacity changes the bars in the previews (and outlines them), not the cards or the menu', ch1.length >= 3 && ch1.every((k) => /rail|top|status|nav/.test(k)) && hl, { ch1 });
    await slide('sht-blur', 30); await p.waitForTimeout(100);
    const m2 = await mockSnap(); const ch2 = Object.keys(m2).filter((k) => m2[k] !== m1[k]);
    ok('the sheets\' blur changes the menu only', ch2.length === 1 && /sht/.test(ch2[0]), ch2);
    // (A preset: chosen, shown chosen; saved with the wallpaper.)
    await p.locator('.bg-sheet [data-preset="frost"]').click(); await p.waitForTimeout(200);
    ok('a preset chosen shows as chosen', (await p.getAttribute('.bg-sheet [data-preset="frost"]', 'aria-checked')) === 'true');
    await p.locator('.bg-sheet [data-bg-act="save"]').click(); await p.waitForTimeout(500);
    let s = await settings(p); let cur = s.animBgLib[0];
    ok('…saved: the frosted look\'s bars, panels and sheets', cur.fx.bars.top.op === 0.55 && cur.fx.bars.rail.blur === 30 && cur.fx.pan.op === 0.6 && cur.fx.sht.blur === 36, cur.fx);
    // (One of the reader's own: tuned, saved under a name, chosen, removed.)
    await p.locator('[data-bg-act="adjust"]').click(); await waitFor(p, () => !!document.querySelector('.bg-sheet [data-bg="bars-link"]'));
    await p.locator('.bg-sheet input[data-bg="bars-link"]').click(); await p.waitForTimeout(150);
    const unlinked = await p.evaluate(() => [...document.querySelectorAll('.bg-sheet [data-surf]')].map((x) => x.dataset.surf));
    ok('the bars unlinked: the sidebar, the title bar and the status bar each on its own (no phone bar on a computer)', ['rail', 'top', 'status'].every((k) => unlinked.includes(k)) && !unlinked.includes('nav'), unlinked);
    await slide('rail-op', 0.7); await p.locator('.bg-sheet [data-bg-act="save-preset"]').click(); await p.waitForSelector('[data-bg="preset-name"]');
    await p.fill('[data-bg="preset-name"]', 'Evening'); await p.locator('[data-bg-act="preset-ok"]').click(); await p.waitForTimeout(300);
    s = await settings(p);
    ok('a preset of one\'s own saved under its name, with the tuning (the sidebar 70 %, the title bar 55 %)', s.wallFxPresets?.length === 1 && s.wallFxPresets[0].name === 'Evening' && s.wallFxPresets[0].look.fx.bars.rail.op === 0.7 && s.wallFxPresets[0].look.fx.bars.top.op === 0.55 && s.wallFxPresets[0].look.fx.link === false, s.wallFxPresets);
    const own = `own:${s.wallFxPresets[0].id}`;
    await p.locator('.bg-sheet [data-preset="theme"]').click(); await p.waitForTimeout(150);
    await p.locator(`.bg-sheet [data-preset="${own}"]`).click(); await p.waitForTimeout(150);
    ok('…chosen again: shown as chosen', (await p.getAttribute(`.bg-sheet [data-preset="${own}"]`, 'aria-checked')) === 'true');
    await shot(p, 'wallbars-pc-sheet');
    await p.locator(`.bg-sheet [data-preset-rm="${s.wallFxPresets[0].id}"]`).click(); await p.waitForTimeout(300);
    s = await settings(p);
    ok('…removed', (s.wallFxPresets || []).length === 0 && !(await p.$(`.bg-sheet [data-preset="${own}"]`)), s.wallFxPresets);
    // (A group's Reset: that group only.)
    await p.locator('.bg-sheet [data-preset="clear"]').click(); await p.locator('.bg-sheet [data-bg-act="reset-sht"]').click(); await p.locator('.bg-sheet [data-bg-act="save"]').click(); await p.waitForTimeout(400);
    s = await settings(p); cur = s.animBgLib[0];
    ok('a group\'s Reset: the sheets back to the theme\'s, the bars and panels kept', JSON.stringify(cur.fx.sht) === '{}' && cur.fx.bars.top.op === 0.3 && cur.fx.pan.op === 0.38, cur.fx);
    // (The Appearance reset: the effects back to the theme's, the picture kept in the library; Undo brings them back.)
    await p.keyboard.press('Escape').catch(() => undefined); await p.waitForTimeout(300);
    const rb = p.locator('#appearance button', { hasText: LANG === 'ar' ? 'إعادة ضبط المظهر' : 'Reset appearance' }).last();
    await rb.scrollIntoViewIfNeeded(); await rb.click(); await p.waitForTimeout(400);
    s = await settings(p); cur = s.animBgLib[0];
    ok('the Appearance reset: the wallpaper\'s effects back to the theme\'s, the picture still in the library', s.animBgLib.length === 1 && cur.fx === undefined && JSON.stringify(cur).indexOf('"fx"') < 0, cur);
    ok('no page errors (5)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 6. a phone ---------- */
  {
    const { p, ctx, errs } = await open(PHONE, { phone: true, settings: { uiMode: 'dark' } }, '#/settings/appearance');
    await p.waitForSelector('#appearance');
    const row = p.locator('[data-row="wallpaper"] .pick-btn'); await row.scrollIntoViewIfNeeded(); await row.click(); await p.waitForTimeout(300);
    await p.locator(`.sheet >> text=${T.mine}`).last().click(); await p.waitForTimeout(400);
    const sky = await p.evaluate(async () => { const b = await window.__mk.bright(1200, 800); return Array.from(new Uint8Array(await b.arrayBuffer())); });
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-bg-add]').click()]);
    await fc.setFiles({ name: 'bright-sky.png', mimeType: 'image/png', buffer: Buffer.from(sky) });
    ok('a phone: a picture added and chosen', await waitFor(p, () => (JSON.parse(localStorage.getItem('kt.settings')).animBg || '').startsWith('scene:user:'), null, 15000));
    await p.waitForSelector('[data-bg-act="adjust"]'); await p.locator('[data-bg-act="adjust"]').scrollIntoViewIfNeeded(); await p.locator('[data-bg-act="adjust"]').click();
    await waitFor(p, () => document.querySelector('.bg-sheet .wall-wide')?.dataset.engine === 'scene', null, 8000); await p.waitForTimeout(500);
    const form = await p.evaluate(() => {
      const sh = document.querySelector('.bg-sheet'); const small = [];
      for (const el of sh.querySelectorAll('button, input[type="range"], [role="switch"], .pick-btn, .bgl-sw, .chip')) { const r = el.getBoundingClientRect(); if (!r.width) continue; const target = el.matches('input[type="range"]') ? r.height : el.matches('[role="switch"]') ? el.closest('label').getBoundingClientRect().height : r.height; if (target < 47.5 && !el.closest('.sheet-head')) small.push([el.className || el.tagName, el.dataset.bg || el.dataset.preset || el.dataset.bgAct || '', Math.round(target)]); }
      const sliders = [...sh.querySelectorAll('.wfx-group input[type="range"]')].map((i) => ({ k: i.dataset.bg, said: i.closest('.mix-slider')?.querySelector('output')?.textContent ?? '' }));
      return { small, keys: [...sh.querySelectorAll('[data-bg]')].map((x) => x.dataset.bg), sliders, wide: sh.scrollWidth <= sh.clientWidth + 1 };
    });
    ok('the phone\'s sheet: the picture, the bars, the cards and the sheets', ['pic-op', 'vig', 'grain', 'bars-link', 'bars-op', 'bars-blur', 'bars-line', 'pan-op', 'pan-blur', 'pan-shadow', 'sht-op', 'sht-blur'].every((k) => form.keys.includes(k)), form.keys);
    ok('…every slider labelled with its value', form.sliders.length >= 10 && form.sliders.every((x) => x.said.trim().length > 0), form.sliders.filter((x) => !x.said.trim()));
    ok('…nothing to tap under 48 px, nothing wider than the sheet', form.small.length === 0 && form.wide, form.small);
    await p.locator('.bg-sheet input[data-bg="bars-link"]').click(); await p.waitForTimeout(150);
    const surf = await p.evaluate(() => [...document.querySelectorAll('.bg-sheet [data-surf]')].map((x) => x.dataset.surf));
    ok('…unlinked: the top bar and the bottom bar (no sidebar, no status bar on a phone)', surf.includes('top') && surf.includes('nav') && !surf.includes('rail') && !surf.includes('status'), surf);
    await shot(p, 'wallbars-phone-sheet');
    await p.locator('.bg-sheet input[data-bg="bars-link"]').click(); await p.waitForTimeout(150);
    await p.locator('.bg-sheet [data-preset="clear"]').click(); await p.locator('.bg-sheet [data-bg-act="save"]').click(); await p.waitForTimeout(500);
    await p.evaluate(() => sessionStorage.setItem('kt.wall.keep', '1')); await p.goto(base + '#/'); await p.reload();
    await waitFor(p, () => document.querySelector('#kt-animbg')?.dataset.engine === 'scene' && document.documentElement.classList.contains('wfx'), null, 12000); await p.waitForTimeout(3300);
    const ph = await p.evaluate(() => ({ top: getComputedStyle(document.querySelector('.view>.topbar')).backgroundColor, nav: getComputedStyle(document.querySelector('.bottom-nav')).backgroundColor, navBf: getComputedStyle(document.querySelector('.bottom-nav')).backdropFilter }));
    ok('the phone\'s top and bottom bars clear glass (30 %, blurred)', Math.abs(alphaOf(ph.top) - 0.3) < 0.03 && Math.abs(alphaOf(ph.nav) - 0.3) < 0.03 && /blur/.test(ph.navBf), ph);
    const rd = await p.evaluate(READ);
    ok(`text readable on the phone over a bright sky (lowest ${rd.w}:1 over ${rd.n} texts)`, rd.w >= 4.5 && rd.n > 3, rd);
    await shot(p, 'wallbars-phone-downloads');
    ok('no page errors (6)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 6b. a small phone (360×640): the pinned previews leave the controls room ---------- */
  {
    const { p, ctx, errs } = await open({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 }, { phone: true, settings: { uiMode: 'dark' } }, '#/settings/appearance');
    await p.waitForSelector('#appearance');
    const row = p.locator('[data-row="wallpaper"] .pick-btn'); await row.scrollIntoViewIfNeeded(); await row.click(); await p.waitForTimeout(300);
    await p.locator(`.sheet >> text=${T.mine}`).last().click(); await p.waitForTimeout(400);
    const sky = await p.evaluate(async () => { const b = await window.__mk.bright(1200, 800); return Array.from(new Uint8Array(await b.arrayBuffer())); });
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-bg-add]').click()]);
    await fc.setFiles({ name: 'bright-sky.png', mimeType: 'image/png', buffer: Buffer.from(sky) });
    await waitFor(p, () => (JSON.parse(localStorage.getItem('kt.settings')).animBg || '').startsWith('scene:user:'), null, 15000);
    await p.waitForSelector('[data-bg-act="adjust"]'); await p.locator('[data-bg-act="adjust"]').scrollIntoViewIfNeeded(); await p.locator('[data-bg-act="adjust"]').click();
    await waitFor(p, () => !!document.querySelector('.bg-sheet .wall-previews'), null, 8000); await p.waitForTimeout(600);
    const m = await p.evaluate(async () => {
      const sh = document.querySelector('.bg-sheet'); const body = sh.querySelector('.sheet-body') || sh; const pv = sh.querySelector('.wall-previews');
      body.scrollTop = 400; await new Promise((r) => setTimeout(r, 250));
      const r = pv.getBoundingClientRect(); const br = body.getBoundingClientRect(); const vis = Math.max(0, Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top));
      const range = [...sh.querySelectorAll('input[type="range"]')].map((i) => Math.round(i.getBoundingClientRect().height));
      body.scrollTop = 0; return { h: Math.round(r.height), vis: Math.round(vis), body: Math.round(br.height), vh: innerHeight, range };
    });
    ok(`a small phone: the previews ${m.h} px tall, at most a quarter of ${m.vh} px`, m.h > 60 && m.h <= m.vh * 0.25, m);
    ok('a small phone: every slider 48 px tall', m.range.length > 5 && m.range.every((x) => x >= 48), m.range);
    await shot(p, 'wallbars-phone360-sheet');
    ok('no page errors (6b)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 7. the start JS ---------- */
  {
    const A = path.join(DIST, 'assets'); const closure = new Set();
    const visit = (f) => { if (closure.has(f) || !fs.existsSync(path.join(A, f))) return; closure.add(f); const src = fs.readFileSync(path.join(A, f), 'utf8'); for (const m of src.matchAll(/(?:^|[;}\s])import(?:[^"'()]*?from)?\s*["'](\.\/[^"']+)["']/g)) visit(path.basename(m[1])); };
    visit('app.js');
    const all = [...closure].map((f) => fs.readFileSync(path.join(A, f), 'utf8')).join('\n'); const kb = [...closure].reduce((a, f) => a + fs.statSync(path.join(A, f)).size, 0) / 1024;
    ok(`the start JS: none of the effects' code or words in it (${kb.toFixed(1)} KB, under 200)`, kb < 200 && !/kt-wallfx|--wfx-|wfxPreset|Picture only behind bars/.test(all), { kb });
  }

  await br.close(); web.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
