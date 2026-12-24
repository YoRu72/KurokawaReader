// (0.27.1) The phone player's volume card during a swipe, with the device's own volume (the Android plugin faked): one
// panel only — the stream set with no system panel (KtLevels.setVolume's flags 0; no FLAG_SHOW_UI anywhere in the
// Java), and a change the player did not make (the hardware keys: Android's own panel) followed but not drawn —; the
// card on the side opposite the finger (REX Player's place; a physical side, Arabic too), vertically centred, clear of the centre buttons (prev · play · next) at 360 and 412 px,
// upright and sideways, English and Arabic; it never takes a tap — but for the brightness's «Auto», over no other button —, and gone after it fades nothing is in the way.
// KT_SHOTS=<dir>: pictures of the card during a swipe (412 upright, 915×412 sideways; en, ar).
// Run: node tests/playervolcard.cjs
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const NATIVE = path.join(__dirname, '..', 'native', 'android');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const SHOTS = process.env.KT_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the Java: the stream's volume is set with no system panel
{
  const lv = fs.readFileSync(path.join(NATIVE, 'KtLevels.java'), 'utf8');
  ok('KtLevels.setVolume: setStreamVolume(STREAM_MUSIC, step, 0) — no system panel', /setStreamVolume\(AudioManager\.STREAM_MUSIC, s, 0\)/.test(lv));
  const ui = fs.readdirSync(NATIVE).filter((f) => f.endsWith('.java')).filter((f) => /FLAG_SHOW_UI|adjustStreamVolume\([^)]*,[^)]*,\s*[^0\s)][^)]*\)/.test(fs.readFileSync(path.join(NATIVE, f), 'utf8')));
  ok('no Java asks Android for its volume panel (FLAG_SHOW_UI)', ui.length === 0, ui);
}

async function run(br, port, lang, W, H) {
  const ctx = await br.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript((lang) => {
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerEngine: 'web' }));
    localStorage.setItem('kt.player', JSON.stringify({ autoRotateFull: false, controlsTimeout: 30 }));
    window.__vol = []; window.__hear = {};
    const api = { addListener: (ev, fn) => { (window.__hear[ev] ||= []).push(fn); return { remove() {} }; }, list: async () => ({ tasks: [] }), orientation: async () => ({}), systemBars: async () => {}, mpvAvailable: async () => ({ available: false }),
      deviceVolume: async () => ({ step: 8, max: 16 }), setDeviceVolume: async (o) => { window.__vol.push(o); return { step: o.step, max: 16 }; }, watchDeviceVolume: async () => ({}),
      screenBrightness: async () => ({ window: -1, system: 0.5 }), setScreenBrightness: async () => ({}) };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => ({ remove() {} }) } }, PluginHeaders: [] };
  }, lang);
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForFunction(() => !!window.__ktBack); await p.waitForTimeout(300);
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: 'http://127.0.0.1:1/none.mp4', path: '/storage/emulated/0/Movies/none.mp4', name: 'Test video' } }))); await p.waitForSelector('.kt-player'); await p.waitForTimeout(700);
  await p.evaluate(() => { const v = document.querySelector('.kt-player video'); Object.defineProperty(v, 'videoWidth', { configurable: true, get: () => 1920 }); Object.defineProperty(v, 'videoHeight', { configurable: true, get: () => 1080 }); v.dispatchEvent(new Event('loadedmetadata')); });
  await p.evaluate(() => document.querySelector('.kt-player').classList.remove('hide-ui')); await p.waitForTimeout(200);
  // (The worst case for the card's room: previous · play · next all there — a file with neighbours.)
  // (The layout lane draws the centre as its own nodes, each button in a .kt-solo span: the hidden previous and next — no
  // neighbours in the made-up file — shown.)
  await p.evaluate(() => document.querySelectorAll('.kt-ctr button[hidden]').forEach((b) => { b.hidden = false; }));
  const tag = `${lang} ${W}×${H}`; const cdp = await ctx.newCDPSession(p);
  const st = await p.evaluate(() => { const r = document.querySelector('.kt-stage').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  // (A swipe up on the right half: the volume, its card at the LEFT edge; on the left half: the brightness, its card at
  // the RIGHT edge — opposite the finger, never under it, the same in Arabic.)
  for (const [kind, fx] of [['volume', 0.8], ['brightness', 0.2]]) {
    // (A start and an end on the picture itself, not on a control nor within 16 px of one — a touch that close is the
    // button's: the first such height nearest the middle.)
    const x = st.x + st.w * fx; const y0 = await p.evaluate(([x, top, hh]) => { for (let d = 0; d < hh / 2; d += 4) for (const y of [top + hh / 2 + d, top + hh / 2 - d]) { const btns = [...document.querySelectorAll('.kt-player button')].filter((b) => b.offsetWidth).map((b) => b.getBoundingClientRect()); const ok = (yy) => !!document.elementFromPoint(x, yy)?.closest('.kt-stage, video') && !btns.some((q) => x > q.left - 16 && x < q.right + 16 && yy > q.top - 16 && yy < q.bottom + 16); if (ok(y) && ok(y - 70)) return y; } return top + hh / 2 + 40; }, [x, st.y, st.h]); const y1 = y0 - 70; let clock = Date.now() / 1000; const tp = (yy) => [{ x, y: yy, id: 0, radiusX: 4, radiusY: 4, force: 0.5 }];
    await p.evaluate(() => { window.__vol.length = 0; document.querySelector('.kt-player').classList.remove('hide-ui'); });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(y0), timestamp: clock });
    for (let i = 1; i <= 10; i++) { clock += 0.016; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(y0 + ((y1 - y0) * i) / 10), timestamp: clock }); await sleep(16); }
    const card = await p.evaluate(() => {
      const l = document.querySelector('.kt-level'); if (!l || l.hidden) return null; const r = l.getBoundingClientRect(); const root = document.querySelector('.kt-player').getBoundingClientRect();
      const others = [...document.querySelectorAll('.kt-player button')].filter((b) => b.offsetWidth && !b.closest('.kt-ctr, .kt-level') && getComputedStyle(b).visibility !== 'hidden').map((b) => { const q = b.getBoundingClientRect(); return { l: q.left, r: q.right, t: q.top, b: q.bottom, c: b.className || b.getAttribute('aria-label') }; });
      const btns = [...document.querySelectorAll('.kt-ctr button')].filter((b) => b.offsetWidth).map((b) => { const q = b.getBoundingClientRect(); return { l: q.left, r: q.right, t: q.top, b: q.bottom, c: b.className }; });
      return { l: r.left, r: r.right, t: r.top, b: r.bottom, cy: (r.top + r.bottom) / 2, rootCy: (root.top + root.bottom) / 2, W: root.width, txt: l.textContent, pe: getComputedStyle(l).pointerEvents, others, bright: !!l.querySelector('.kt-level-icon circle'), btns, auto: (() => { const b = l.querySelector('.kt-level-auto'); if (!b.offsetWidth) return null; const q = b.getBoundingClientRect(); return { l: q.left, r: q.right, t: q.top, b: q.bottom, in: q.left >= root.left && q.right <= root.right }; })(), vol: window.__vol.slice() };
    });
    if (SHOTS) await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));   // (the made-up file's «could not read» note, out of the picture)
    if (SHOTS && ((W === 412 && H > W) || (W === 915 && H === 412))) await p.screenshot({ path: path.join(SHOTS, `${kind}-card-${W}x${H}-${lang}.png`) });
    clock += 0.016; await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: clock });
    const k = `${tag} ${kind}`;
    if (kind === 'volume') ok(`[${k}] the swipe shows the card and sets the device's volume with only a step (no system panel asked)`, !!card && !card.bright && card.vol.length > 0 && card.vol.every((o) => Object.keys(o).join() === 'step' && Number.isInteger(o.step)), card && card.vol);
    else ok(`[${k}] the swipe shows the brightness card`, !!card && card.bright, card);
    if (card) {
      const inLeft = card.r < card.W / 2, inRight = card.l > card.W / 2; const edge = kind === 'volume' ? card.l : card.W - card.r;
      ok(`[${k}] the card opposite the finger (${kind === 'volume' ? 'left' : 'right'} half), 10–72 px from the edge`, (kind === 'volume' ? inLeft : inRight) && edge >= 9.5 && edge <= 72.5, { l: card.l, r: card.r, W: card.W });
      ok(`[${k}] vertically centred, 56 px wide`, Math.abs(card.cy - card.rootCy) <= 2 && Math.abs(card.r - card.l - 56) < 0.5, [card.cy, card.rootCy, card.r - card.l]);
      const hit = card.btns.filter((b) => b.l < card.r && b.r > card.l && b.t < card.b && b.b > card.t);
      ok(`[${k}] clear of the centre buttons (${card.btns.length})`, card.btns.length >= 3 && hit.length === 0, { card: [card.l, card.r], hit });
      const hit2 = card.others.filter((b) => b.l < card.r && b.r > card.l && b.t < card.b && b.b > card.t);
      ok(`[${k}] over no other button of the player (the bars, the chips)`, hit2.length === 0, hit2);
      // (The one thing of it that takes a tap: «Auto», there once a finger set the brightness.)
      const au = card.auto; const hit3 = au ? [...card.btns, ...card.others].filter((b) => b.l < au.r && b.r > au.l && b.t < au.b && b.b > au.t) : [];
      ok(`[${k}] ${kind === 'volume' ? 'no «Auto»' : '«Auto»: 48 px, over no other button either'}`, kind === 'volume' ? !au : !!au && au.in && au.r - au.l >= 47.5 && au.b - au.t >= 47.5 && !hit3.length, { au, hit3 });
      ok(`[${k}] a number on it, the card never takes a tap`, /\d|[٠-٩]/.test(card.txt) && card.pe === 'none', [card.txt, card.pe]);
    }
    await sleep(kind === 'volume' ? 1300 : 2800);   // (a second; two and a half while «Auto» can be tapped: player.ts showLevel)
    const after = await p.evaluate(([cx, cy]) => { const l = document.querySelector('.kt-level'); const at = document.elementFromPoint(cx, cy); return { hidden: !l || l.hidden, onCard: !!at?.closest('.kt-level') }; }, card ? [(card.l + card.r) / 2, card.cy] : [30, H / 2]);
    ok(`[${k}] faded: gone, nothing of it under a tap`, after.hidden && !after.onCard, after);
  }
  // (The hardware keys: Android's own panel shows; the player follows the step but draws no second panel.)
  await p.evaluate(() => (window.__hear.deviceVolume || []).forEach((f) => f({ step: 3, max: 16 }))); await sleep(200);
  ok(`[${tag}] a change the player did not make (the keys): no card beside Android's panel`, await p.evaluate(() => { const l = document.querySelector('.kt-level'); return !l || l.hidden; }));
  ok(`[${tag}] no page errors`, !errors.length, errors);
  await ctx.close();
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of ['en', 'ar']) for (const [w, h] of [[360, 800], [412, 915], [800, 360], [915, 412]]) await run(br, port, lang, w, h);
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
