// Downloaded archives unpacked as they arrive (the phone's plugin faked): a split archive whose volumes are downloads
// of their own is unpacked once, from its first volume, only when the last of them is done, and every volume then
// goes; a single archive as before.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const errors = []; const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  const p = await br.newPage({ viewport: { width: 420, height: 860 } }); p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
  await p.addInitScript(() => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['archives'], autoUnpackAll: true }));
    const listeners = {}; window.__calls = [];
    const task = (id, name, state) => ({ id, name, kind: 'http', state, dir: '/sdcard/Download', total: 100, done: state === 'done' ? 100 : 10, files: [] });
    window.__tasks = [task('a', 'Show.part1.rar', 'downloading'), task('b', 'Show.part2.rar', 'downloading'), task('c', 'One.zip', 'downloading')];
    window.__set = (id, state) => { window.__tasks = window.__tasks.map((x) => (x.id === id ? task(x.id, x.name, state) : x)); (listeners.tasksChanged || []).forEach((f) => f({ tasks: window.__tasks })); };
    const api = {
      addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return Promise.resolve({ remove() {} }); }, list: async () => ({ tasks: window.__tasks }),
      archiveList: async () => ({ entries: [] }), archiveExtract: async (o) => { window.__calls.push(['extract', o.path, o.dest, !!o.deleteAfter]); return { files: 3 }; },
      filesTrash: async (o) => { window.__calls.push(['trash', ...o.paths]); return {}; },
    };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  });
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.downloads-view', { timeout: 15000 }); await p.waitForTimeout(1500);
  const calls = () => p.evaluate(() => window.__calls);
  await p.evaluate(() => window.__set('a', 'done')); await p.waitForTimeout(600);
  check('the first volume done, the second not: nothing unpacked yet', !(await calls()).length);
  await p.evaluate(() => window.__set('b', 'done')); await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'trash'), null, { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(300);
  const c1 = await calls(); console.log('calls:', JSON.stringify(c1));
  const ex = c1.filter((c) => c[0] === 'extract');
  check('the last volume done: unpacked once, from the first volume, into a folder of the set\'s name', ex.length === 1 && ex[0][1] === '/sdcard/Download/Show.part1.rar' && ex[0][2] === '/sdcard/Download/Show' && ex[0][3]);
  check('the other volume gone too', c1.some((c) => c[0] === 'trash' && c[1] === '/sdcard/Download/Show.part2.rar'));
  await p.evaluate(() => window.__set('c', 'done')); await p.waitForFunction(() => window.__calls.some((c) => c[1] === '/sdcard/Download/One.zip'), null, { timeout: 5000 }).catch(() => {});
  const ex2 = (await calls()).filter((c) => c[0] === 'extract' && c[1] === '/sdcard/Download/One.zip');
  check('a single archive unpacked as before', ex2.length === 1 && ex2[0][2] === '/sdcard/Download/One');
  check('no page errors', !errors.length);
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
