// The phone's player and the app being left (the Android plugin faked, its calls recorded): the screen is kept awake
// by the app's window while the video plays and let go at pause and when the player closes; leaving the app — the page
// hidden, or the app's own «ktleft» — pauses the video, unless «Play in the background» was turned on or the picture
// floats; playing on in the background is off by default and turned off once for a reader who had the old default.
// Run: NODE_PATH=$(npm root -g) node tests/playerleave.cjs
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };

async function run(br, port, stored) {
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript((stored) => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerEngine: 'web' }));
    if (stored) localStorage.setItem('kt.player', JSON.stringify(stored));
    window.__keep = [];
    const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }), orientation: async () => {}, systemBars: async () => {}, keepScreen: async (o) => { window.__keep.push(o.on); }, mpvAvailable: async () => ({ available: false }) };
    const App = { addListener: () => ({ remove() {} }), minimizeApp: () => {}, exitApp: () => {} };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App }, PluginHeaders: [] };
  }, stored);
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForFunction(() => !!window.__ktBack); await p.waitForTimeout(300);
  const open = async () => { await p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: 'http://127.0.0.1:1/none.mp4', path: '/storage/emulated/0/Movies/none.mp4', name: 'Test video' } }))); await p.waitForSelector('.kt-player video'); await p.waitForTimeout(400); };
  // (The video «plays»: its own word for it, and pause() counted.)
  const playing = () => p.evaluate(() => { const v = document.querySelector('.kt-player video'); window.__paused = 0; let on = true; Object.defineProperty(v, 'paused', { configurable: true, get: () => !on }); v.pause = () => { if (!on) return; on = false; window.__paused++; v.dispatchEvent(new Event('pause')); }; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); });
  const hide = (h) => p.evaluate((h) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  const paused = () => p.evaluate(() => window.__paused);
  return { p, ctx, errors, open, playing, hide, paused };
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  {
    const { p, ctx, errors, open, playing, hide, paused } = await run(br, port, null);
    await open(); await p.evaluate(() => { window.__keep.length = 0; }); await playing();
    ok('playing: the app\'s window keeps the screen awake', await p.evaluate(() => window.__keep.length > 0 && window.__keep.every((x) => x === true)), await p.evaluate(() => window.__keep));
    await hide(true);
    ok('the page hidden (the app left, the screen off): the video is paused', (await paused()) === 1);
    ok('paused: the screen may sleep again', await p.evaluate(() => window.__keep[window.__keep.length - 1] === false));
    await hide(false); await playing(); await p.evaluate(() => window.dispatchEvent(new Event('ktleft')));
    ok('the app\'s own «left» word, the page not told it is hidden: paused too', (await paused()) === 1);
    await playing(); await p.evaluate(() => document.querySelector('.kt-player').classList.add('kt-pip')); await hide(true);
    ok('the picture floats: the video goes on', (await paused()) === 0);
    await p.evaluate(() => document.querySelector('.kt-player').classList.remove('kt-pip')); await hide(false);
    await p.evaluate(() => { window.__keep.length = 0; }); await p.evaluate(() => window.__ktBack.goBack()); await p.waitForTimeout(600);
    ok('the player closed: the screen let go', await p.evaluate(() => !document.querySelector('.kt-player') && window.__keep.includes(false) && !window.__keep.includes(true)), await p.evaluate(() => ({ keep: window.__keep, up: !!document.querySelector('.kt-player') })));
    ok('no page errors', !errors.length, errors); await ctx.close();
  }
  {
    const { ctx, open, playing, hide, paused } = await run(br, port, { backgroundPlay: true });
    await open(); await playing(); await hide(true);
    ok('a reader who had the old default (playing on in the background): turned off once — leaving pauses', (await paused()) === 1);
    await ctx.close();
  }
  {
    const { ctx, open, playing, hide, paused } = await run(br, port, { backgroundPlay: true, bgOnce: true });
    await open(); await playing(); await hide(true);
    ok('«Play in the background» turned on by the reader since: the video goes on', (await paused()) === 0);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
