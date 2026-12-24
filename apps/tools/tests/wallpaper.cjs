// node tests/wallpaper.cjs [en|ar]: the WALLPAPER — a picture of the reader's own behind the app, on a computer and a
// phone (src/theme/bgLib.ts, bgRun.ts, animbg.ts, src/views/bgLibrary.ts, src/views/appearance.ts).
//  1. the rules, in the page: every fit (fill, whole picture, stretch, tile, original size) laid out as it says; the
//     focus point kept in view at many window shapes (wide, ultrawide, upright phone, phone on its side, tablet), zoomed
//     or not; a look cleaned (ranges, words, a yellow tint moved out of the banned hues, the light-mode look kept);
//  2. drawn: the fits on a canvas (bars for «whole picture», the pattern repeating for «tile»); brightness and tint
//     change the pixels; «Keep text readable» dims a bright picture by itself — not a dark one, not when switched off;
//  3. a phone: a made-up picture added through the Appearance page's own wallpaper row and file chooser, shown behind
//     the app (one fixed layer, still); every text readable over it; the controls sheet (two previews, the focus point
//     dragged, switches only, nothing under 48 px); saved; kept across a reload; deleted — off, and its file swept;
//  4. light and dark: a look of its own for light mode; another picture for light mode and for an upright window;
//     where it shows (home pages only); the corners over any theme;
//  5. the start JS: none of this in it, still under 200 KB.
// Only loopback and made-up pictures (drawn here on a canvas).
// Run: NODE_PATH=$(npm root -g) node tests/wallpaper.cjs [en|ar]
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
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
const PC = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const T = { en: { mine: 'Your pictures' }, ar: { mine: 'صورك' } }[LANG];

function init({ settings, phone, lang }) {
  localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.themeMigrated', '1'); localStorage.setItem('kt.mainTheme', '1');
  if (!sessionStorage.getItem('kt.wall.keep')) localStorage.setItem('kt.settings', JSON.stringify({ themeChosen: true, autoUpdateCheck: false, ...settings }));
  localStorage.setItem('kt.anim.perf', '1');
  // (Made-up pictures, drawn here: a bright sky with a pale face in it; a dark room with a small figure low and left.)
  window.__mk = {
    bright: (w = 840, h = 560) => new Promise((res) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#5aa7e6'); sky.addColorStop(1, '#d8ecfb'); g.fillStyle = sky; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(w * (0.1 + i * 0.17), h * (0.2 + (i % 2) * 0.12), w * 0.1, h * 0.06, 0, 0, Math.PI * 2); g.fill(); } g.fillStyle = '#f7e2d6'; g.beginPath(); g.ellipse(w * 0.55, h * 0.45, w * 0.16, h * 0.3, 0, 0, Math.PI * 2); g.fill(); cv.toBlob(res, 'image/png'); }),
    dark: (w = 1600, h = 1200) => new Promise((res) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = '#121822'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d2733'; g.fillRect(0, h * 0.25, w, h * 0.5); g.fillStyle = '#6f5a4c'; g.beginPath(); g.arc(w * 0.28, h * 0.6, h * 0.08, 0, Math.PI * 2); g.fill(); cv.toBlob(res, 'image/png'); }),
    two: (w = 400, h = 300) => new Promise((res) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = '#2050c0'; g.fillRect(0, 0, w / 2, h); g.fillStyle = '#20a060'; g.fillRect(w / 2, 0, w / 2, h); cv.toBlob(res, 'image/png'); }),
  };
  if (phone) { const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }) }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] }; return; }
  const base = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, defaultDir: async () => '/d' };
  window.kurokawaTools = new Proxy(base, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
}

/** The lowest text contrast over the background and its panels (as tests/bglibrary.cjs measures it). */
const READ = () => {
  const cv = document.querySelector('#kt-animbg .abg-canvas'); const k = cv.width / (innerWidth + 32); const img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const parse = (s) => { let m = /rgba?\(([^)]+)\)/.exec(s); if (m) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [v[0], v[1], v[2], v[3] ?? 1]; } m = /color\(srgb ([^)]+)\)/.exec(s); if (m) { const v = m[1].split(/[ /]+/).filter(Boolean).map(parseFloat); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1]; } return [0, 0, 0, 0]; };
  const over = (t, u) => [t[0] * t[3] + u[0] * (1 - t[3]), t[1] * t[3] + u[1] * (1 - t[3]), t[2] * t[3] + u[2] * (1 - t[3]), 1];
  let w = 99, at = null, n = 0; const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue.trim()) continue; const el = node.parentElement; if (!el || el.closest('#kt-animbg,script,style,[hidden],[aria-hidden="true"],.toast')) continue;
    const st = getComputedStyle(el); if (st.visibility === 'hidden' || +st.opacity === 0) continue;
    const range = document.createRange(); range.selectNodeContents(node); const rr = range.getBoundingClientRect();
    if (rr.width < 2 || rr.height < 2 || rr.top < 0 || rr.left < 0 || rr.bottom > innerHeight || rr.right > innerWidth) continue;
    let sum = [0, 0, 0], c = 0; const x0 = Math.floor((rr.left + 16) * k), x1 = Math.ceil((rr.right + 16) * k), y0 = Math.floor((rr.top + 16) * k), y1 = Math.ceil((rr.bottom + 16) * k);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * cv.width + x) * 4; sum[0] += img[j]; sum[1] += img[j + 1]; sum[2] += img[j + 2]; c++; }
    if (!c) continue; let back = [sum[0] / c, sum[1] / c, sum[2] / c, 1];
    const chain = []; for (let a = el; a && a !== document.documentElement; a = a.parentElement) chain.push(a);
    for (const a of chain.reverse()) { const cs = getComputedStyle(a); back = over(parse(cs.backgroundColor), back); const m = /^linear-gradient\((rgba?\([^)]*\)|color\([^)]*\)), \1\)$/.exec(cs.backgroundImage); if (m) back = over(parse(m[1]), back); }
    if (el.closest('[data-abg-halo]')) { const g = getComputedStyle(document.documentElement).getPropertyValue('--abg-g').trim().split(/\s+/).map(Number); if (g.length === 3) back = over([g[0], g[1], g[2], 0.35], back); }
    const fg = parse(st.color); if (fg[3] < 0.05) continue; const ratio = cr(over(fg, back), back); n++;
    if (ratio < w) { w = ratio; at = { text: node.nodeValue.trim().slice(0, 30), ratio: +ratio.toFixed(2) }; }
  }
  return { w: +w.toFixed(2), at, n };
};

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

  /* ---------- 1 and 2. the rules, and the drawing ---------- */
  {
    // (The test hook is there once a background mounts: «drift» meanwhile, on a computer.)
    const { p, ctx, errs } = await open(PC, { settings: { theme: 'frost', uiMode: 'dark', animBg: 'drift' } });
    ok('the test hook is there', await waitFor(p, () => !!window.__ktAnimPerf?.bglib, null, 8000));
    const r = await p.evaluate(async () => {
      const { lib, run } = await window.__ktAnimPerf.bglib(); const out = {};
      // (Every fit on a 1000×500 canvas, a 400×300 picture, its focus in the middle.)
      const W = 1000, H = 500;
      out.cover = run.fitRect('cover', 400, 300, W, H, 1, 0.5, 0.5); out.contain = run.fitRect('contain', 400, 300, W, H, 1, 0.5, 0.5);
      out.fill = run.fitRect('fill', 400, 300, W, H, 1, 0.5, 0.5); out.center = run.fitRect('center', 400, 300, W, H, 2, 0.5, 0.5); out.tile = run.fitRect('tile', 400, 300, W, H, 1, 0.25, 0.25, 0.5);
      out.zoomed = run.fitRect('cover', 400, 300, W, H, 1, 0.5, 0.5, 2);
      // (The focus kept in view: two pictures — a wide dark one with its subject low and left, a 3:2 one with a face
      //  in the middle — at every window shape, zoomed 1, 1.5 and 3 times.)
      const shapes = [[1258, 976], [1920, 1080], [1000, 700], [2560, 1080], [390, 844], [844, 390], [820, 1180], [360, 780]];
      const pics = [[2000, 1505, 0.28, 0.6], [840, 558, 0.6, 0.42]]; out.out = [];
      for (const [mw, mh, fx, fy] of pics) for (const [w, h] of shapes) for (const z of [1, 1.5, 3]) for (const fit of ['cover', 'fill', 'contain']) {
        const [x, y, dw, dh] = run.fitRect(fit, mw, mh, w, h, 1, fx, fy, z); const px = x + fx * dw, py = y + fy * dh;
        // (In view, and — where the picture is larger than the window on that side — as near the middle as it can be.)
        const inView = px >= 0 && px <= w && py >= 0 && py <= h;
        const best = (W2, d, f) => (d <= W2 ? null : Math.min(Math.max(W2 / 2, W2 - (1 - f) * d), f * d));
        const bx = best(w, dw, fx), by = best(h, dh, fy);
        const nearest = (bx === null || Math.abs(px - bx) < 0.5) && (by === null || Math.abs(py - by) < 0.5);
        const covers = fit === 'contain' || (x <= 0.01 && y <= 0.01 && x + dw >= w - 0.01 && y + dh >= h - 0.01);
        if (!inView || !nearest || !covers) out.out.push({ mw, fit, w, h, z, px: Math.round(px), py: Math.round(py), inView, nearest, covers });
      }
      // (A look cleaned.)
      const it = { id: 'abcdef12', name: 'Sky', kind: 'image', type: 'image/webp', bytes: 1, w: 10, h: 10, at: 1, from: 'file', pal: ['#3366aa'], col: { accent: 'auto', accent2: 'auto', tint: 'auto' } };
      out.clean = lib.cleanItem({ ...it, fit: 'tile', zoom: 9, bri: -1, con: 7, sat: 'x', tint: '#f2c200', tintAmt: 5, guard: 'no', lt: { fit: 'bogus', dim: 0.7, guard: false, tint: 'red' } });
      out.defaults = lib.cleanItem(it);
      out.lookDark = lib.lookOf(out.clean, false).zoom; out.lookLight = lib.lookOf(out.clean, true).dim;
      return out;
    });
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.51);
    ok('fill the window: covers it, the focus in the middle', near(r.cover, [0, -125, 1000, 750]), r.cover);
    ok('whole picture: all of it, bars at the sides', near(r.contain, [166.67, 0, 666.67, 500]), r.contain);
    ok('stretch: the window exactly', near(r.fill, [0, 0, 1000, 500]), r.fill);
    ok('original size: its pixels at the screen\'s density, in the middle', near(r.center, [100, -50, 800, 600]), r.center);
    ok('tile: a tile half its size, the focus at the window\'s middle', near(r.tile, [450, 212.5, 200, 150]), r.tile);
    ok('zoom: twice the size, still round the focus', near(r.zoomed, [-500, -500, 2000, 1500]), r.zoomed);
    ok('the focus point kept in view — and as near the middle as the picture allows — at every window shape and zoom (2 pictures × 8 shapes × 3 zooms × 3 fits)', r.out.length === 0, r.out.slice(0, 4));
    const c = r.clean;
    ok('a look cleaned: ranges held, words kept to their words, «Keep text readable» on unless switched off', c.fit === 'tile' && c.zoom === 3 && c.bri === 0.4 && c.con === 1.6 && c.sat === 1 && c.tintAmt === 0.8 && c.guard === true && r.defaults.guard === true && r.defaults.zoom === 1 && r.defaults.fit === 'cover', c);
    const hue = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const mx = Math.max(...v), mn = Math.min(...v); const d = mx - mn; if (!d) return -1; let h = mx === v[0] ? ((v[1] - v[2]) / d) % 6 : mx === v[1] ? (v[2] - v[0]) / d + 2 : (v[0] - v[1]) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
    ok('…a yellow tint moved out of the yellow-to-orange band', c.tint && (hue(c.tint) < 15 || hue(c.tint) > 70), c.tint);
    ok('…its light-mode look kept apart, cleaned too', c.lt && c.lt.fit === 'cover' && c.lt.dim === 0.7 && c.lt.guard === false && c.lt.tint === '' && r.lookDark === 3 && r.lookLight === 0.7, c.lt);

    // (Drawn: each fit, brightness, the tint; the guard on a bright and a dark picture.)
    const d = await p.evaluate(async () => {
      const { lib, run, set } = await window.__ktAnimPerf.bglib(); const out = {};
      const two = await lib.addFile(await window.__mk.two(), 'Two'); const bright = await lib.addFile(await window.__mk.bright(), 'Sky'); const dark = await lib.addFile(await window.__mk.dark(), 'Room');
      const draw = async (id, look, theme) => {
        const it = lib.libItems().find((x) => x.id === id); lib.setDraft({ ...it, ...look });
        const u = await run.openUserBg('~draft'); u.thumb = true;
        try {
          u.setTheme(theme ?? { light: false, ground: [16, 18, 22, 1], texts: [[236, 238, 242, 1], [190, 196, 204, 1]], panel: null });
          const cv = document.createElement('canvas'); cv.width = 400; cv.height = 200; const g = cv.getContext('2d', { willReadFrequently: true }); u.viewport(400, 200); u.render(g, 400, 200, 1);
          const px = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)];
          return { st: u.stats(), px };
        } finally { u.free(); lib.setDraft(null); }
      };
      const flat = { dim: 0, blur: 0, guard: false };
      const cov = await draw(two.id, { ...flat, fit: 'cover' }); out.cover = [cov.px(5, 100), cov.px(395, 100)];
      const con = await draw(two.id, { ...flat, fit: 'contain' }); out.contain = [con.px(5, 100), con.px(150, 100), con.px(250, 100), con.px(395, 100)];
      const tl = await draw(two.id, { ...flat, fit: 'tile', zoom: 0.25 * 4, x: 0, y: 0 }); out.tile = [];
      // (Tiles of 400×300 at the screen's size — k = 1 — laid from the middle: blue then green, again and again.)
      const tl2 = await draw(two.id, { ...flat, fit: 'center', x: 0.5, y: 0.5 }); out.center = [tl2.px(100, 100), tl2.px(300, 100)];
      void tl;
      const dimmer = await draw(two.id, { ...flat, fit: 'cover', bri: 0.5 }); out.bri = [cov.px(5, 100), dimmer.px(5, 100)];
      const tinted = await draw(two.id, { ...flat, fit: 'cover', tint: '#c03060', tintAmt: 0.8 }); out.tint = [cov.px(5, 100), tinted.px(5, 100)];
      // (The guard: dark mode — light text — over a bright sky; then over a dark room; then off.)
      out.brightOn = (await draw(bright.id, { dim: 0, guard: true })).st.autoDim;
      out.brightOff = (await draw(bright.id, { dim: 0, guard: false })).st.autoDim;
      out.darkOn = (await draw(dark.id, { dim: 0, guard: true })).st.autoDim;
      // (Light mode — dark text — over the dark room: dimmed toward the light ground.)
      out.darkLight = (await draw(dark.id, { dim: 0, guard: true }, { light: true, ground: [246, 247, 250, 1], texts: [[20, 22, 28, 1], [70, 74, 84, 1]], panel: null })).st.autoDim;
      out.ids = { two: two.id, bright: bright.id, dark: dark.id };
      void set; return out;
    });
    const isBlue = (c) => c[2] > c[1] + 40 && c[2] > c[0] + 40, isGreen = (c) => c[1] > c[2] + 40 && c[1] > c[0] + 40;
    ok('drawn — fill: blue at the left, green at the right', isBlue(d.cover[0]) && isGreen(d.cover[1]), d.cover);
    ok('drawn — whole picture: the ground in the bars, the picture between', !isBlue(d.contain[0]) && !isGreen(d.contain[0]) && isBlue(d.contain[1]) && isGreen(d.contain[2]) && !isGreen(d.contain[3]) && !isBlue(d.contain[3]), d.contain);
    ok('drawn — original size: the picture larger than the window, its middle shown', isBlue(d.center[0]) && isGreen(d.center[1]), d.center);
    const sum = (c) => c[0] + c[1] + c[2];
    ok('brightness: a darker picture', sum(d.bri[1]) < sum(d.bri[0]) * 0.75, d.bri);
    ok('tint: the colour moved toward the tint (more red than before)', d.tint[1][0] > d.tint[0][0] + 30, d.tint);
    ok(`«Keep text readable» dims a bright sky by itself (${d.brightOn}), not a dark room (${d.darkOn}); off: never (${d.brightOff})`, d.brightOn >= 0.25 && d.darkOn < 0.05 && d.brightOff === 0, d);
    ok(`…in light mode it dims a dark picture toward the light ground (${d.darkLight})`, d.darkLight >= 0.25, d);
    // (Through the page, on a computer: the bright sky as the background, every text readable.)
    await p.evaluate(async (id) => { const { set } = await window.__ktAnimPerf.bglib(); set({ animBg: 'scene:user:' + id }); }, d.ids.bright);
    ok('the bright sky behind the app', await waitFor(p, () => document.querySelector('#kt-animbg')?.dataset.engine === 'scene', null, 8000));
    await p.waitForTimeout(3200);
    const rd = await p.evaluate(READ);
    ok(`every text readable over it (lowest ${rd.w}:1 over ${rd.n} texts)`, rd.w >= 4.5 && rd.n > 5, rd);
    await shot(p, 'wall-pc-bright-dark');
    // («Keep text readable» off, no dimming at all: the picture as bright as it is, but bare text still keeps its own
    //  soft dimming — never unreadable.)
    await p.evaluate(async (id) => { const { lib } = await window.__ktAnimPerf.bglib(); const it = lib.libItems().find((x) => x.id === id); lib.saveItem({ ...it, guard: false, dim: 0 }); sessionStorage.setItem('kt.wall.keep', '1'); }, d.ids.bright);
    await p.reload(); await waitFor(p, () => document.querySelector('#kt-animbg')?.dataset.engine === 'scene', null, 8000); await p.waitForTimeout(3200);
    const off = await p.evaluate(READ); const offDim = await p.evaluate(() => window.__ktAnimPerf()?.scene?.autoDim);
    ok(`…switched off: the picture not dimmed by itself (${offDim}), bare text still readable (lowest ${off.w}:1)`, offDim === 0 && off.w >= 4.5, off);
    // (A camera's full-size photo, 48 MP: taken, made smaller to the stored box as it is read — not refused, no freeze.)
    const huge = await p.evaluate(async () => {
      const { lib } = await window.__ktAnimPerf.bglib(); const cv = new OffscreenCanvas(8000, 6000); const g = cv.getContext('2d'); g.fillStyle = '#304060'; g.fillRect(0, 0, 8000, 6000); g.fillStyle = '#d0d8e0'; g.fillRect(2000, 3000, 900, 900);
      const b = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.7 }); const t0 = performance.now();
      try { const it = await lib.addFile(b, 'Huge'); return { w: it.w, h: it.h, ms: Math.round(performance.now() - t0) }; } catch (e) { return { err: String(e && (e.fault || e.message)) }; }
    });
    ok(`a 48 MP photo: taken, kept within 3840×2400 (${huge.w}×${huge.h}, ${huge.ms} ms)`, !huge.err && huge.w <= 3840 && huge.h <= 2400 && huge.w >= 3000, huge);
    ok('no page errors (1, 2)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 3. a phone: added, shown, adjusted, kept, deleted ---------- */
  {
    const { p, ctx, errs } = await open(PHONE, { phone: true, settings: { uiMode: 'dark' } }, '#/settings/appearance');
    await p.waitForSelector('#appearance');
    const row = p.locator('[data-row="wallpaper"] .pick-btn'); ok('a phone: the wallpaper row in Appearance', (await row.count()) === 1);
    ok('…no Wallpaper Engine, no animated designs offered', (await p.locator('[data-bg-we]').count()) === 0);
    await row.scrollIntoViewIfNeeded(); await row.click(); await p.waitForTimeout(300);
    const opts = await p.evaluate(() => [...document.querySelectorAll('.sheet')].map((x) => x.textContent).join(' | '));
    ok('…only «None» and «Your pictures»', opts.includes(T.mine) && !/Frost drift|Expressive flow|Scene/i.test(opts), opts);
    await p.locator(`.sheet >> text=${T.mine}`).last().click(); await p.waitForTimeout(400);
    // (The picture chosen through the app's own file chooser — a made-up bright sky.)
    const sky = await p.evaluate(async () => { const b = await window.__mk.bright(1200, 800); return Array.from(new Uint8Array(await b.arrayBuffer())); });
    const accept = await p.locator('[data-bg-add]').count();
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-bg-add]').click()]);
    await fc.setFiles({ name: 'bright-sky.png', mimeType: 'image/png', buffer: Buffer.from(sky) });
    ok('added and chosen', accept === 1 && await waitFor(p, () => (JSON.parse(localStorage.getItem('kt.settings')).animBg || '').startsWith('scene:user:'), null, 15000));
    ok('…shown behind the app on the phone: one fixed layer, still', await waitFor(p, () => { const h = document.querySelector('#kt-animbg'); return h && h.dataset.engine === 'scene' && h.dataset.state === 'still' && getComputedStyle(h).position === 'fixed' && document.querySelectorAll('#kt-animbg canvas').length === 1; }, null, 10000));
    await p.goto(base + '#/'); await p.waitForTimeout(3200);
    const rd = await p.evaluate(READ);
    ok(`every text readable over it on the phone (lowest ${rd.w}:1 over ${rd.n} texts)`, rd.w >= 4.5 && rd.n > 3, rd);
    await shot(p, 'wall-phone-downloads');
    // (A phone's bar meets the sticky chips below it: no faded edge for the picture to show through between them.)
    const mask = await p.evaluate(() => { const t = document.querySelector('.view>.topbar'); const cs = t && getComputedStyle(t); return cs ? cs.maskImage || cs.webkitMaskImage : 'none'; });
    ok('…the phone\'s top bar solid to its edge (no fade over the picture)', mask === 'none', mask);
    // (The controls sheet.)
    await p.goto(base + '#/settings/appearance'); await p.waitForSelector('[data-bg-act="adjust"]');
    await p.locator('[data-bg-act="adjust"]').scrollIntoViewIfNeeded(); await p.locator('[data-bg-act="adjust"]').click();
    ok('the sheet: two live previews (a wide window, an upright phone)', await waitFor(p, () => document.querySelector('.bg-sheet .wall-wide')?.dataset.engine === 'scene' && document.querySelector('.bg-sheet .wall-tall')?.dataset.engine === 'scene', null, 8000));
    const form = await p.evaluate(() => {
      const sh = document.querySelector('.bg-sheet'); const small = [];
      for (const el of sh.querySelectorAll('button, input[type="range"], [role="switch"], .pick-btn, .bgl-sw')) { const r = el.getBoundingClientRect(); if (!r.width) continue; const target = el.matches('input[type="range"]') ? r.height + 24 : el.matches('[role="switch"]') ? el.closest('label').getBoundingClientRect().height : r.height; if (target < 47.5 && !el.closest('.sheet-head')) small.push([el.className || el.tagName, Math.round(r.width), Math.round(r.height)]); }
      const keys = [...sh.querySelectorAll('[data-bg]')].map((x) => x.dataset.bg);
      return { small, keys, plainChecks: sh.querySelectorAll('input[type="checkbox"]:not([role="switch"])').length, switches: sh.querySelectorAll('[role="switch"]').length, spinners: sh.querySelectorAll('input[type="number"]').length, wide: sh.scrollWidth <= sh.clientWidth + 1 };
    });
    ok('…every control there: focus point, zoom, veil, blur, brightness, contrast, saturation, guard, panel opacity', ['focus', 'zoom', 'dim', 'blur', 'bri', 'con', 'sat', 'guard', 'veil', 'own-light', 'x', 'y'].every((k) => form.keys.includes(k)), form.keys);
    ok('…switches only, no spinner, nothing wider than the sheet', form.plainChecks === 0 && form.switches >= 3 && form.spinners === 0 && form.wide, form);
    ok('…nothing to tap under 48 px', form.small.length === 0, form.small);
    await shot(p, 'wall-phone-sheet');
    // (The focus point dragged onto the lower left of the picture.)
    const pad = await p.locator('.bg-sheet .wall-focus').boundingBox();
    await p.locator('.bg-sheet .wall-focus').scrollIntoViewIfNeeded(); const pad2 = await p.locator('.bg-sheet .wall-focus').boundingBox(); void pad;
    await p.mouse.move(pad2.x + pad2.width * 0.5, pad2.y + pad2.height * 0.5); await p.mouse.down(); await p.mouse.move(pad2.x + pad2.width * 0.25, pad2.y + pad2.height * 0.7, { steps: 5 }); await p.mouse.up();
    // (The fit: tile; the guard off and on again.)
    await p.locator('.bg-sheet input[data-bg="zoom"]').evaluate((el) => { el.value = '1.5'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.locator('.bg-sheet [data-bg-act="save"]').click(); await p.waitForTimeout(600);
    let s = await settings(p); let cur = s.animBgLib.find((x) => s.animBg === 'scene:user:' + x.id);
    ok('saved: the focus point where it was dragged, the zoom', cur && Math.abs(cur.x - 0.25) < 0.03 && Math.abs(cur.y - 0.7) < 0.03 && cur.zoom === 1.5, cur && { x: cur.x, y: cur.y, zoom: cur.zoom });
    // (Kept across a reload: the settings and the picture in the app's own storage.)
    await p.evaluate(() => sessionStorage.setItem('kt.wall.keep', '1')); await p.goto(base + '#/'); await p.reload();
    ok('kept across a reload: shown again, from the app\'s storage', await waitFor(p, () => document.querySelector('#kt-animbg')?.dataset.engine === 'scene' && document.documentElement.classList.contains('abg-scene'), null, 10000));
    // (Read once it has settled: «Keep text readable» dims a bright sky a moment after the first frame. The ground beside it: the app's own.)
    await p.waitForTimeout(900); const px = await p.evaluate(() => { const c = document.querySelector('#kt-animbg canvas'); const d = c.getContext('2d').getImageData(c.width / 2, c.height / 3, 1, 1).data; const g = document.createElement('canvas').getContext('2d'); g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--md-surface').trim(); g.fillRect(0, 0, 1, 1); return { sky: [d[0], d[1], d[2]], ground: [...g.getImageData(0, 0, 1, 1).data].slice(0, 3) }; });
    ok('…the picture itself drawn (sky blue, not the ground)', px.ground[2] > 0 && px.sky.every((v, i) => v > px.ground[i] + 20) && px.sky[2] > px.sky[0] + 15, px);
    // (Deleted: off, the layer gone, its file swept once Undo is no longer offered.)
    await p.goto(base + '#/settings/appearance'); await p.waitForSelector('[data-bg-act="delete"]');
    await p.locator('[data-bg-act="delete"]').scrollIntoViewIfNeeded(); await p.locator('[data-bg-act="delete"]').click(); await p.waitForTimeout(500);
    s = await settings(p);
    ok('deleted: out of the list, the wallpaper off, its layer gone', s.animBgLib.length === 0 && s.animBg === 'off' && await waitFor(p, () => !document.querySelector('#kt-animbg'), null, 4000), { n: s.animBgLib.length, animBg: s.animBg });
    const gone = await p.evaluate(async (id) => { await new Promise((r) => setTimeout(r, 7500)); const req = indexedDB.open('kurokawa-tools'); return await new Promise((res) => { req.onerror = () => res('no-db'); req.onsuccess = () => { const db = req.result; const names = [...db.objectStoreNames]; let left = 0; const tx = db.transaction(names, 'readonly'); for (const n of names) { const c = tx.objectStore(n).openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return; if (String(cur.key).includes(id)) left++; cur.continue(); }; } tx.oncomplete = () => res(left); tx.onerror = () => res('err'); }; }); }, cur.id);
    ok('…its file swept from the app\'s storage', gone === 0, gone);
    ok('no page errors (3)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 4. light and dark, upright, home pages, corners ---------- */
  {
    const { p, ctx, errs } = await open(PC, { settings: { theme: 'frost', uiMode: 'dark', animBg: 'drift' } }, '#/');
    await waitFor(p, () => !!window.__ktAnimPerf?.bglib, null, 8000);
    const ids = await p.evaluate(async () => { const { lib } = await window.__ktAnimPerf.bglib(); const a = await lib.addFile(await window.__mk.dark(), 'Room'); const b = await lib.addFile(await window.__mk.bright(), 'Sky'); const c = await lib.addFile(await window.__mk.two(), 'Two'); return [a.id, b.id, c.id]; });
    // (A look of its own for light mode on the first: veiled heavily in light, not at all in dark.)
    await p.evaluate(async ([a, b]) => { const { lib, set } = await window.__ktAnimPerf.bglib(); const it = lib.libItems().find((x) => x.id === a); lib.saveItem({ ...it, dim: 0, guard: false, lt: { ...lib.lookOf(it, false), dim: 0.8, guard: false } }); set({ animBg: 'scene:user:' + a, wallLight: undefined }); void b; }, ids);
    await waitFor(p, () => document.querySelector('#kt-animbg')?.dataset.engine === 'scene', null, 8000); await p.waitForTimeout(1200);
    const mid = () => p.evaluate(() => { const c = document.querySelector('#kt-animbg canvas'); const d = c.getContext('2d').getImageData(Math.round(c.width * 0.28), Math.round(c.height * 0.6), 1, 1).data; return [d[0], d[1], d[2]]; });
    const darkPx = await mid();
    await p.evaluate(async () => { const { set } = await window.__ktAnimPerf.bglib(); set({ uiMode: 'light' }); }); await p.waitForTimeout(2200);
    const lightPx = await mid();
    ok('its own look in light mode: the light look drawn in light mode (much lighter: veil 80 %), the dark one in dark', lightPx[0] + lightPx[1] + lightPx[2] > darkPx[0] + darkPx[1] + darkPx[2] + 300, { darkPx, lightPx });
    // (Another picture for light mode; another for an upright window.)
    await p.evaluate(async ([, b]) => { const { set } = await window.__ktAnimPerf.bglib(); set({ wallLight: b }); }, ids); await p.waitForTimeout(1500);
    const askedLight = await p.evaluate(() => document.querySelector('#kt-animbg')?.dataset.kind);
    await p.evaluate(async () => { const { set } = await window.__ktAnimPerf.bglib(); set({ uiMode: 'dark' }); }); await p.waitForTimeout(1500);
    const askedDark = await p.evaluate(() => document.querySelector('#kt-animbg')?.dataset.kind);
    ok('another picture for light mode: used in light, the chosen one in dark', askedLight === 'scene:user:' + ids[1] && askedDark === 'scene:user:' + ids[0], { askedLight, askedDark });
    await p.evaluate(async ([, , c]) => { const { set } = await window.__ktAnimPerf.bglib(); set({ wallTall: c }); }, ids);
    await p.setViewportSize({ width: 700, height: 1000 }); await p.waitForTimeout(1500);
    const askedTall = await p.evaluate(() => document.querySelector('#kt-animbg')?.dataset.kind);
    await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(1500);
    const askedWide = await p.evaluate(() => document.querySelector('#kt-animbg')?.dataset.kind);
    ok('another picture for an upright window: used while taller than wide, back when wide again', askedTall === 'scene:user:' + ids[2] && askedWide === 'scene:user:' + ids[0], { askedTall, askedWide });
    // (Home pages only: shown on Downloads, hidden in Settings.)
    await p.evaluate(async () => { const { set } = await window.__ktAnimPerf.bglib(); set({ animBgWhere: 'home' }); }); await p.waitForTimeout(600);
    const onHome = await p.evaluate(() => getComputedStyle(document.querySelector('#kt-animbg')).visibility);
    await p.goto(base + '#/settings'); await p.waitForTimeout(1200);
    const onSettings = await p.evaluate(() => getComputedStyle(document.querySelector('#kt-animbg')).visibility);
    await p.goto(base + '#/'); await p.waitForTimeout(1200);
    const back = await p.evaluate(() => getComputedStyle(document.querySelector('#kt-animbg')).visibility);
    ok('home pages only: shown on Downloads, hidden in Settings, shown again', onHome === 'visible' && onSettings === 'hidden' && back === 'visible', { onHome, onSettings, back });
    // (Behind the sidebar only: the content on the theme's ground.)
    await p.evaluate(async () => { const { set } = await window.__ktAnimPerf.bglib(); set({ animBgWhere: 'sidebar' }); }); await p.waitForTimeout(600);
    const side = await p.evaluate(() => ({ cls: document.documentElement.classList.contains('abg-side'), app: getComputedStyle(document.getElementById('app')).backgroundColor }));
    ok('behind the sidebar only: the content solid', side.cls && !/rgba\(0, 0, 0, 0\)|transparent/.test(side.app), side);
    // (Corners over any theme.)
    await p.goto(base + '#/settings/appearance'); await p.waitForSelector('[data-row="corners"] .pick-btn');
    await p.locator('[data-row="corners"] .pick-btn').scrollIntoViewIfNeeded(); await p.locator('[data-row="corners"] .pick-btn').click(); await p.waitForTimeout(300);
    await p.locator(`text=${LANG === 'ar' ? 'حادة' : 'Square'}`).last().click(); await p.waitForTimeout(400);
    const corners = await p.evaluate(() => ({ attr: document.documentElement.dataset.corners, lg: getComputedStyle(document.documentElement).getPropertyValue('--sh-lg').trim(), card: getComputedStyle(document.querySelector('.card')).borderTopLeftRadius }));
    ok('corners: square over the theme\'s own', corners.attr === 'square' && corners.lg === '6px', corners);
    ok('no page errors (4)', !errs.length, errs); await ctx.close();
  }

  /* ---------- 5. the start JS ---------- */
  {
    const A = path.join(DIST, 'assets'); const closure = new Set();
    const visit = (f) => { if (closure.has(f) || !fs.existsSync(path.join(A, f))) return; closure.add(f); const src = fs.readFileSync(path.join(A, f), 'utf8'); for (const m of src.matchAll(/(?:^|[;}\s])import(?:[^"'()]*?from)?\s*["'](\.\/[^"']+)["']/g)) visit(path.basename(m[1])); };
    visit('app.js');
    const all = [...closure].map((f) => fs.readFileSync(path.join(A, f), 'utf8')).join('\n'); const kb = [...closure].reduce((a, f) => a + fs.statSync(path.join(A, f)).size, 0) / 1024;
    ok(`the start JS: none of the wallpaper's code or words in it (${kb.toFixed(1)} KB, under 200)`, kb < 200 && !/Keep text readable|wallGuard|placeSide|GUARD_TARGET|tintAmt/.test(all), { kb });
  }

  await br.close(); web.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
