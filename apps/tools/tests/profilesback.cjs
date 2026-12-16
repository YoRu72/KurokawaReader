// The profiles' screens on a pretend phone (Android's back key through a faked App plugin):
//   · Back on the PIN pad cancels it — it never presses the keypad's «1» (the fallback took the first labelled button);
//   · a profile chosen at the start, its PIN given, is not asked for again right after the reload that takes it up;
//     a later load (a reload with no choice made) asks again.
// Run: NODE_PATH=$(npm root -g) node tests/profilesback.cjs
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const salt = crypto.randomBytes(16).toString('hex'); const hash = crypto.pbkdf2Sync('4821', Buffer.from(salt, 'hex'), 1000, 32, 'sha256').toString('hex');
const REG = { v: 1, active: 'p1', ask: true, list: [{ id: 'p1', name: 'One', color: 0, glyph: 0, created: 1 }, { id: 'p2', name: 'Two', color: 1, glyph: 0, created: 2, pin: { salt, hash, iter: 1000 } }] };

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript((reg) => {
    if (!localStorage.getItem('kt.profiles')) { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'] })); localStorage.setItem('kt.profiles', JSON.stringify(reg)); }
    const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }) };
    const App = { addListener: (ev, fn) => { if (ev === 'backButton') window.__back = fn; return { remove() {} }; }, minimizeApp: () => {}, exitApp: () => {} };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App }, PluginHeaders: [] };
  }, REG);
  const active = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.profiles')).active);
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.prof-chooser'); await p.waitForFunction(() => !!window.__back);
  await p.click('.prof-card[data-prof="p2"]'); await p.waitForSelector('.prof-pin'); await p.waitForTimeout(200);
  await p.evaluate(() => window.__back()); await p.waitForTimeout(300);
  ok('Back on the PIN pad closes it', !(await p.$('.prof-pin')), await p.evaluate(() => [...document.querySelectorAll('.pin-dots i.on')].length));
  ok('… no digit typed, the chooser still there, the profile unchanged', !(await p.$('.pin-dots i.on')) && !!(await p.$('.prof-chooser')) && (await active()) === 'p1');
  // the PIN given: the reload takes profile 2 up without asking again
  await p.click('.prof-card[data-prof="p2"]'); await p.waitForSelector('.prof-pin'); await p.waitForTimeout(200);
  await Promise.all([p.waitForEvent('load'), p.keyboard.type('4821')]);
  await p.waitForFunction(() => !!window.__back); await p.waitForTimeout(1200);
  ok('a profile chosen at the start is not asked for again after its reload', (await active()) === 'p2' && !(await p.$('.prof-chooser')) && !(await p.$('.prof-pin')), { active: await active(), chooser: !!(await p.$('.prof-chooser')) });
  await p.reload(); await p.waitForSelector('.prof-chooser', { timeout: 5000 }).catch(() => null);
  ok('… a later load asks again', !!(await p.$('.prof-chooser')));
  ok('no page errors', !errors.length, errors);
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
