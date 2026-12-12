// (0.27.1) The subtitles never move because something shows over the picture: the page-drawn line's box (.kt-subs, a
// cue in it) and the styled layer (.kt-ass) the same with the controls hidden, shown, paused, a menu open, and the
// skip chip up with the controls shown or hidden — on a phone upright and sideways and on a computer, English and
// Arabic. The user's own place still moves it. (The phone's mpv: tests/substyle.cjs — sub-pos unchanged and nothing
// written; the computer's ASS dialogue: tests/subslane.cjs.)
// Run: node tests/substeady.cjs
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };

async function run(br, port, lang, W, H, pc) {
  const ctx = await br.newContext(pc ? { viewport: { width: W, height: H } } : { viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(([lang, pc]) => {
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerEngine: 'web' }));
    localStorage.setItem('kt.player', JSON.stringify({ autoRotateFull: false, subPos: 100 }));
    if (pc) { localStorage.setItem('kt.pc.starter', '1'); document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('pc')); }
    const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }), orientation: async () => ({}), systemBars: async () => {}, mpvAvailable: async () => ({ available: false }) };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => ({ remove() {} }) } }, PluginHeaders: [] };
  }, [lang, pc]);
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForFunction(() => !!window.__ktBack); await p.waitForTimeout(300);
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: 'http://127.0.0.1:1/none.mp4', path: '/storage/emulated/0/Movies/none.mp4', name: 'Test video' } }))); await p.waitForSelector('.kt-player'); await p.waitForTimeout(600);
  await p.evaluate(() => { const v = document.querySelector('.kt-player video'); Object.defineProperty(v, 'videoWidth', { configurable: true, get: () => 1920 }); Object.defineProperty(v, 'videoHeight', { configurable: true, get: () => 1080 }); v.dispatchEvent(new Event('resize')); document.querySelectorAll('.toast').forEach((x) => x.remove()); });
  // (A line in the page-drawn box, as the subtitles put it there.)
  await p.evaluate(() => { const b = document.querySelector('.kt-subs:not(.top)'); b.replaceChildren(Object.assign(document.createElement('span'), { className: 'kt-cue', textContent: 'A line at the bottom of the picture' })); document.querySelector('.kt-player').style.setProperty('--kt-bottom-h', '180px'); });
  const box = async () => { await p.waitForTimeout(350); return p.evaluate(() => { const q = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',') : null; }; return { subs: q('.kt-subs:not(.top)'), cue: q('.kt-subs:not(.top) .kt-cue'), ass: q('.kt-ass') }; }); };
  const root = (fn) => p.evaluate(fn);
  const tag = `${pc ? 'pc' : 'phone'} ${lang} ${W}×${H}`;
  await root(() => document.querySelector('.kt-player').classList.add('hide-ui')); const hidden = await box();
  await root(() => document.querySelector('.kt-player').classList.remove('hide-ui')); const shown = await box();
  await root(() => { const v = document.querySelector('.kt-player video'); v.pause(); v.dispatchEvent(new Event('pause')); document.querySelector('.kt-player').classList.add('paused'); }); const paused = await box();
  await root(() => { const b = [...document.querySelectorAll('.kt-player .kt-top button, .kt-player .pcx-top button, .kt-player .kt-bottom button')].find((x) => /subtitle|ترجم|audio|صوت|speed|سرعة/i.test(x.getAttribute('aria-label') || x.title || '')); b?.click(); });
  const menu = await box(); const sheetOpen = await root(() => !!document.querySelector('body > .sheet, .pcx-pop, .kt-menu, .sheet'));
  await root(() => { document.querySelectorAll('body > .sheet, .sheet-scrim').forEach((x) => x.remove()); document.querySelector('.kt-player').classList.add('skip-on'); }); const skipShown = await box();
  await root(() => document.querySelector('.kt-player').classList.add('hide-ui')); const skipHidden = await box();
  await root(() => document.querySelector('.kt-player').classList.remove('skip-on'));
  const all = { hidden, shown, paused, menu, skipShown, skipHidden };
  ok(`[${tag}] the line's box and the styled layer the same: controls hidden, shown, paused, a menu open (${sheetOpen ? 'opened' : 'none found'})`, !!hidden.cue && [shown, paused, menu].every((b) => JSON.stringify(b) === JSON.stringify(hidden)), all);
  ok(`[${tag}] the skip chip up: the same place with the controls shown or hidden`, JSON.stringify(skipShown) === JSON.stringify(skipHidden), [skipShown, skipHidden]);
  // (The user's own place still moves it.)
  await root(() => document.querySelector('.kt-player').style.setProperty('--sub-lift', '0.3')); const placed = await box();
  ok(`[${tag}] the user's place still moves the line`, placed.subs !== hidden.subs, [hidden.subs, placed.subs]);
  ok(`[${tag}] no page errors`, !errors.length, errors);
  await ctx.close();
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of ['en', 'ar']) { for (const [w, h] of [[412, 915], [915, 412]]) await run(br, port, lang, w, h, false); await run(br, port, lang, 1280, 800, true); }
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
