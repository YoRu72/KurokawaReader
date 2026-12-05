// DL1-B: «no seeding after a download» reaches the engine at start, not only when it is changed in Settings — the
// engine keeps its own copy (the computer's aria2-config.json, the phone's config.json), which a restored backup,
// another profile or a reset leaves saying «seed» while Settings says off. Checked against fake bridges (made-up
// data, nothing real reached): a computer is told { seed: false, seedRatio, seedMinutes } at start; with seeding on it
// is told { seed: true } with the ratio and minutes; a phone is told { seed: false } at start, and nothing about
// seeding when it is on (its engine, told «on», resumes every finished torrent — only a change in Settings may).
// The engine's side (a finished torrent stopped and shown «Done») is kt-core's #[test] dl1_seeding_stops_when_off.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '').slice(0, 300)); if (!ok) fails++; };
(async () => {
  web.listen(0); const port = web.address().port; const br = await chromium.launch();
  const run = async (kind, settings) => {
    const p = await br.newPage({ viewport: { width: kind === 'pc' ? 1280 : 412, height: 800 } }); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(({ kind, settings }) => {
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.settings', JSON.stringify(settings)); window.__cfg = [];
      const rec = async (o) => { window.__cfg.push(o); };
      if (kind === 'pc') {
        const b = { platform: 'desktop', available: true, os: 'linux', list: async () => [], defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, configure: rec };
        window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      } else {
        const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), configure: rec };
        const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
    }, { kind, settings });
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(2500);
    const cfg = await p.evaluate(() => window.__cfg); const seedCalls = cfg.filter((c) => c && 'seed' in c);
    await p.close(); return { seedCalls, errors };
  };
  { const r = await run('pc', { seedAfterDone: false }); check('a computer, seeding off: told { seed: false } at start', r.seedCalls.length >= 1 && r.seedCalls.every((c) => c.seed === false), r.seedCalls); check('…no page errors', !r.errors.length, r.errors); }
  { const r = await run('pc', { seedAfterDone: true, torrent: { dht: true, lsd: true, upnp: true, natpmp: true, enc: 'enabled', seedRatio: 1.5, seedMinutes: 90 } }); check('a computer, seeding on: told { seed: true, seedRatio: 1.5, seedMinutes: 90 }', r.seedCalls.length >= 1 && r.seedCalls.every((c) => c.seed === true && c.seedRatio === 1.5 && c.seedMinutes === 90), r.seedCalls); }
  { const r = await run('phone', { seedAfterDone: false }); check('a phone, seeding off: told { seed: false } at start', r.seedCalls.length >= 1 && r.seedCalls.every((c) => c.seed === false), r.seedCalls); check('…no page errors', !r.errors.length, r.errors); }
  { const r = await run('phone', { seedAfterDone: true }); check('a phone, seeding on: nothing about seeding at start (no finished torrent resumed by itself)', r.seedCalls.length === 0, r.seedCalls); }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
