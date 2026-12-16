// node tests/postercache.cjs: posters kept small on the disk (src/ui/posterCache.ts) — a made-up 1200 × 1800 poster
// from a stand-in phone plugin is scaled to 600 px wide and kept; asked again it comes from memory, then (memory gone,
// a «next launch») from IndexedDB without the site being asked; a dead picture is asked once; the limits (age, bytes,
// count) let the oldest go; the size and «clear»; a card's <img> filled from the cache, or from the site when the
// cache cannot have it; the cache off on the web and when switched off. Then Settings → Storage in the built app (a
// stand-in computer shell and phone): «Keep small copies of posters» a switch, on; its size and «Clear»; Arabic
// mirrored. No real site is contacted. node tests/postercache.cjs [--shots <dir>]
const { chromium } = require('playwright'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os');
(async () => {
  const esbuild = require(require.resolve('esbuild', { paths: [path.join(__dirname, '..'), path.join(__dirname, '..', '..', '..')] }));
  const out = path.join(os.tmpdir(), `pcache-${process.pid}.js`);
  await esbuild.build({ stdin: { contents: "import * as P from './src/ui/posterCache'; window.P = P;", resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, outfile: out, format: 'iife', logLevel: 'silent' });
  const br = await chromium.launch(); const errors = []; const check = (w, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', w, ok || x === undefined ? '' : JSON.stringify(x)); if (!ok) errors.push(w); };
  const ctx = await br.newContext(); const p = await ctx.newPage(); p.on('pageerror', (e) => check('no page error: ' + e.message, false));
  await p.route('https://app.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>t</title><body></body>' }));
  await p.route('https://posters.test/**', (r) => r.abort('connectionrefused'));
  const boot = async () => {
    await p.goto('https://app.test/');
    await p.evaluate(() => {
      // (The poster: a made-up gradient, 1200 × 1800, as PNG.)
      const c = document.createElement('canvas'); c.width = 1200; c.height = 1800; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 1200, 1800); gr.addColorStop(0, '#203a60'); gr.addColorStop(1, '#3f8f7a'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 1800);
      const png = c.toDataURL('image/png').split(',')[1];
      window.__asked = [];
      window.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { KurokawaTools: { httpRequest: async (o) => { window.__asked.push(o.url); if (o.url.includes('gone')) return { status: 404, url: o.url, headers: {}, body: '' }; if (o.url.includes('page')) return { status: 200, url: o.url, headers: { 'Content-Type': 'text/html' }, body: btoa('<html>') }; return { status: 200, url: o.url, headers: { 'Content-Type': 'image/png' }, body: png }; } } } };
    });
    await p.addScriptTag({ content: fs.readFileSync(out, 'utf8') });
  };
  await boot();
  const dims = (u) => p.evaluate((u) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res(null); i.src = u; }), u);
  check('on by default where the app has its own request path', await p.evaluate(() => window.P.posterCacheOn()));
  const u1 = await p.evaluate(() => window.P.posterUrl('https://posters.test/a.png'));
  check('a poster comes back as a blob address', typeof u1 === 'string' && u1.startsWith('blob:'), u1);
  const d1 = await dims(u1); check('scaled to 600 px wide, its shape kept', d1 && d1[0] === 600 && d1[1] === 900, d1);
  check('kept as WebP (smaller than the PNG it came from)', await p.evaluate(async (u) => { const b = await (await fetch(u)).blob(); return b.type === 'image/webp' && b.size > 0; }, u1));
  const u2 = await p.evaluate(() => window.P.posterUrl('https://posters.test/a.png'));
  check('asked again: from memory, the site not asked', u2 === u1 && (await p.evaluate(() => window.__asked.length)) === 1);
  await p.waitForTimeout(300);
  const sz = await p.evaluate(() => window.P.posterCacheSize());
  check('the size counts it', sz.files === 1 && sz.bytes > 100, sz);
  // (A «next launch»: the page loaded again — memory empty, IndexedDB kept.)
  await boot();
  const u3 = await p.evaluate(() => window.P.posterUrl('https://posters.test/a.png'));
  check('next launch: from the disk, the site not asked', typeof u3 === 'string' && (await p.evaluate(() => window.__asked.length)) === 0, await p.evaluate(() => window.__asked));
  const d3 = await dims(u3); check('the kept copy is the small one', d3 && d3[0] === 600, d3);
  check('a dead picture: null, asked once', await p.evaluate(async () => { const a = await window.P.posterUrl('https://posters.test/gone.png'); const b = await window.P.posterUrl('https://posters.test/gone.png'); return a === null && b === null && window.__asked.filter((x) => x.includes('gone')).length === 1; }));
  check('a page that is not a picture: null', await p.evaluate(async () => (await window.P.posterUrl('https://posters.test/page.html')) === null));
  check('two asks at once: one request', await p.evaluate(async () => { const n = window.__asked.length; const [a, b] = await Promise.all([window.P.posterUrl('https://posters.test/b.png'), window.P.posterUrl('https://posters.test/b.png')]); return a === b && window.__asked.length === n + 1; }));
  // The limits (pure).
  const caps = await p.evaluate(() => { const now = 100 * 86400e3; const m = (k, days, size) => ({ k, at: now - days * 86400e3, size });
    const old = window.P.overCaps([m('a', 31, 1), m('b', 1, 1)], now);
    const big = window.P.overCaps([m('a', 3, 6), m('b', 2, 6), m('c', 1, 6)], now, { maxAgeMs: 30 * 86400e3, maxBytes: 12, maxFiles: 10 });
    const many = window.P.overCaps([m('a', 3, 1), m('b', 2, 1), m('c', 1, 1)], now, { maxAgeMs: 30 * 86400e3, maxBytes: 99, maxFiles: 2 });
    return { old, big, many }; });
  check('past 30 days: let go', JSON.stringify(caps.old) === '["a"]', caps.old);
  check('past the bytes: the oldest let go first', JSON.stringify(caps.big) === '["a"]', caps.big);
  check('past the count: the oldest let go first', JSON.stringify(caps.many) === '["a"]', caps.many);
  // A card's <img>.
  const filled = await p.evaluate(async () => { const i = document.createElement('img'); document.body.append(i); window.P.fillPoster(i, 'https://posters.test/c.png'); for (let k = 0; k < 50 && !i.getAttribute('src'); k++) await new Promise((r) => setTimeout(r, 50)); return i.src; });
  check('a card\'s picture filled from the cache when on screen', filled.startsWith('blob:'), filled);
  const fell = await p.evaluate(async () => { const i = document.createElement('img'); document.body.append(i); window.P.fillPoster(i, 'https://posters.test/gone.png'); for (let k = 0; k < 50 && !i.getAttribute('src'); k++) await new Promise((r) => setTimeout(r, 50)); return i.src; });
  check('a picture the cache cannot have: the site\'s own address (the card\'s fallback runs)', fell === 'https://posters.test/gone.png', fell);
  const off = await p.evaluate(async () => { const i = document.createElement('img'); i.style.marginTop = '5000px'; document.body.append(i); window.P.fillPoster(i, 'https://posters.test/far.png'); await new Promise((r) => setTimeout(r, 400)); return { src: i.getAttribute('src'), asked: window.__asked.includes('https://posters.test/far.png') }; });
  check('a card far off screen is not asked for yet', !off.src && !off.asked, off);
  await p.evaluate(() => window.P.clearPosterCache());
  check('«clear»: nothing kept', (await p.evaluate(() => window.P.posterCacheSize())).files === 0);
  check('switched off: off', await p.evaluate(() => { window.P.setPosterCache(false); const a = window.P.posterCacheOn(); window.P.setPosterCache(true); return !a && window.P.posterCacheOn(); }));
  check('the web (no request path of its own): off', await p.evaluate(() => { const c = window.Capacitor; delete window.Capacitor; const a = window.P.posterCacheOn(); window.Capacitor = c; return !a; }));
  await ctx.close();
  /* ---------- Settings → Storage ---------- */
  const http = require('node:http'); const DIST = path.join(__dirname, '..', 'dist'); const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null; if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
  const web = http.createServer((req, res) => { let q = decodeURIComponent(req.url.split('?')[0]); if (q === '/') q = '/index.html'; const f = path.join(DIST, q); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  for (const [lang, phone] of [['en', false], ['en', true], ['ar', true]]) {
    const L = (x) => `[${lang} ${phone ? 'phone' : 'pc'}] ${x}`;
    const c2 = await br.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1258, height: 820 }, deviceScaleFactor: 2, colorScheme: 'dark', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const q = await c2.newPage(); const errs = []; q.on('pageerror', (e) => errs.push(e.message)); await q.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort('connectionrefused'));
    await q.addInitScript(({ phone, lang }) => {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.settings', JSON.stringify({ uiMode: 'dark' }));
      if (phone) { const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }) }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] }; return; }
      const b = { platform: 'desktop', available: true, os: 'windows', list: async () => [], defaultDir: async () => 'C:\\Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, onShell: () => () => {} };
      window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
    }, { phone, lang });
    await q.goto(`http://127.0.0.1:${web.address().port}/#/settings/storage`); await q.waitForSelector('.poster-cache input', { state: 'attached', timeout: 10000 }).catch(() => undefined);
    const sw = q.locator('.poster-cache input');
    check(L('Settings → Storage: «Keep small copies of posters» is a switch, on'), (await sw.count()) === 1 && (await sw.getAttribute('role')) === 'switch' && (await sw.isChecked()));
    check(L('«Clear» there, off with nothing kept'), (await q.locator('.kt-poster-clear').count()) === 1 && (await q.locator('.kt-poster-clear').isDisabled()));
    if (phone) { const bx = await q.locator('.poster-cache label.switch-row').boundingBox(); check(L('the switch row is a 48 px target'), bx && bx.height >= 47.5, bx); }
    if (lang === 'ar') check(L('mirrored: the switch on the left'), await q.$eval('.poster-cache label.switch-row', (e) => e.querySelector('input').getBoundingClientRect().left < e.querySelector('span').getBoundingClientRect().left));
    if (shotDir && (await sw.count())) { await q.$eval('.poster-cache', (e) => e.scrollIntoView({ block: 'center' })); await q.waitForTimeout(300); await q.screenshot({ path: path.join(shotDir, `postercache-storage-${phone ? 'phone' : 'pc'}-${lang}-dark.png`) }); }
    check(L('no page errors'), errs.length === 0, errs);
    await c2.close();
  }
  web.close();
  console.log(errors.length ? `${errors.length} failed` : 'all passed'); await br.close(); fs.rmSync(out, { force: true }); process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
