// node tests/startcold.cjs: what comes after the start, asked for before it is there. The start carries only what the
// first screen draws with (tests/perfstart.cjs); here every other file of the build arrives late (LATE ms), as on a slow
// phone, and the things that can happen in the first moments still work: a link opened with the app or handed to it, the
// place a notification or the held icon asks for, Back, Undo after removing a download, a glass theme chosen earlier (never
// a flash of another), a remote aria2, the profiles of a first start and of a deleted one; and with those files not there
// at all a fault is still told, once. Stand-ins only (a pretend phone and computer, a pretend aria2 on loopback).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const LATE = 150;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const MAGNET = `magnet:?xt=urn:btih:${'a1b2c3d4e5'.repeat(4)}&dn=Glass%20Harbour`;
const REMOTE = { gid: 'r1', status: 'paused', totalLength: '100', completedLength: '40', uploadLength: '0', downloadSpeed: '0', uploadSpeed: '0', connections: '0', dir: '/nas', files: [{ index: '1', path: '/nas/on-the-nas.iso', length: '100', completedLength: '40', selected: 'true', uris: [{ uri: 'http://127.0.0.1/on-the-nas.iso', status: 'used' }] }] };
// (The start's own files: app.js and its static imports.)
const A = path.join(DIST, 'assets'); const start = new Set();
const visit = (f) => { if (start.has(f) || !fs.existsSync(path.join(A, f))) return; start.add(f); for (const m of fs.readFileSync(path.join(A, f), 'utf8').matchAll(/(?:^|[;}\s])import(?:[^"'()]*?from)?\s*["'](\.\/[^"']+\.js)["']/g)) visit(m[1].slice(2)); }; visit('app.js');
let late = LATE; let gone = null;   // (gone: names of files that never come)
const web = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/jsonrpc') { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { const j = JSON.parse(b || '{}'); const r = { 'aria2.tellActive': [], 'aria2.tellWaiting': [REMOTE], 'aria2.tellStopped': [] }[j.method] ?? 'OK'; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: r })); }); return; }
  const f = path.join(DIST, p === '/' ? 'index.html' : p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const name = path.basename(f); const rest = /\.js$/.test(name) && p.startsWith('/assets/') && !start.has(name);
  if (rest && gone?.test(name)) { res.writeHead(404); res.end(); return; }
  setTimeout(() => { res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res); }, rest ? late : 0);
});
/** The pretend shells: one download on this device, `remove` told; the phone's «revived» answer as given. */
function shell({ pc, store, revived }) {
  if (!sessionStorage.getItem('sc')) { sessionStorage.setItem('sc', '1'); localStorage.clear(); for (const [k, v] of Object.entries({ 'kr.lang': 'en', 'kt.pc.starter': '1', 'kt.onboard': 'done', 'kt.update.lastCheck': String(Date.now()), ...store })) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }
  window.__removed = []; window.__rejected = 0; addEventListener('unhandledrejection', () => { window.__rejected++; });
  // (Every look the page is shown in, from its first frame: the theme and whether the page was held back.)
  window.__looks = []; const note = () => { const h = document.documentElement; if (!h || 'themeWait' in h.dataset || !document.querySelector('#app > *')) return; const l = `${h.dataset.theme ?? ''}|${h.dataset.glass ? 'glass' : ''}`; if (window.__looks.at(-1) !== l) window.__looks.push(l); };
  const eachFrame = () => { note(); requestAnimationFrame(eachFrame); }; requestAnimationFrame(eachFrame);
  const T = [{ id: 'a', kind: 'http', name: 'ubuntu.iso', source: { url: 'https://example.invalid/ubuntu.iso' }, dir: '/d', state: 'paused', done: 5, total: 10, downSpeed: 0, upSpeed: 0, files: [], addedAt: 1760000000000, engine: 'native' }];
  if (pc) window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => T, onTasks: (cb) => { setTimeout(() => cb(T), 0); return () => {}; }, remove: async (id) => { window.__removed.push(id); } }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
  else {
    const K = new Proxy({ addListener: () => ({ remove() {} }), list: async () => ({ tasks: T }), remove: async (o) => { window.__removed.push(o.id); return {}; }, revived: async () => revived ?? null }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    const App = { addListener: (ev, fn) => { if (ev === 'backButton') window.__back = fn; return { remove() {} }; }, minimizeApp: () => {}, exitApp: () => {} };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: K, App }, PluginHeaders: [] };
  }
}
(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const open = async (o, at = '#/') => {
    const ctx = await br.newContext(o.pc ? { viewport: { width: 1366, height: 768 } } : { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true }); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); await p.addInitScript(shell, { pc: !!o.pc, store: { 'kt.settings': { addons: ['player', 'files'], ...(o.settings ?? {}) }, 'kt.themeMigrated': '1', 'kt.mainTheme': '1', ...(o.store ?? {}) }, revived: o.revived });
    await p.goto(base + at); p.done = async (name, clean = true) => { if (clean) ok(`${name}: no page errors`, !p.errs.length, p.errs); await ctx.close(); }; return p;
  };
  const until = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  // (What a failed line shows: the address and the outline of the page.)
  const where = (p) => p.evaluate(() => [location.hash, [...document.querySelectorAll('#app > *, #app > * > *')].map((x) => x.className).join(' · '), document.querySelector('.toast')?.textContent ?? '']);
  const part = async (name, fn) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await fn(name); } catch (e) { ok(`${name}: ran through`, false, String(e).split('\n')[0]); } };
  const inSheet = (m) => [...document.querySelectorAll('.sheet textarea, .sheet input')].some((x) => x.value.includes(m));

  await part('a magnet opened with the app', async (n) => { const p = await open({}, `#/open?u=${encodeURIComponent(MAGNET)}`); ok(`${n}: the add sheet comes with it`, await until(p, inSheet, 'a1b2c3d4e5')); await p.done(n); });
  await part('a link handed over in the first moments', async (n) => { const p = await open({}); await p.waitForSelector('.downloads-view'); await p.evaluate((m) => window.dispatchEvent(new CustomEvent('kt:open', { detail: m })), MAGNET); ok(`${n}: the add sheet comes with it`, await until(p, inSheet, 'a1b2c3d4e5')); await p.done(n); });
  await part('the place a notification asks for', async (n) => {
    const p = await open({ revived: { revived: false, go: '/files' } }); ok(`${n}: opened over the first screen`, await until(p, () => location.hash === '#/files' && !!document.querySelector('.view:not(.frame) .topbar') && !document.querySelector('.view.frame')), await p.evaluate(() => location.hash));
    ok(`${n}: Back is wired`, await until(p, () => !!window.__back)); await p.evaluate(() => window.__back({ canGoBack: true })); ok(`${n}: and Back goes to the downloads`, await until(p, () => /^#?\/?$/.test(location.hash) && !!document.querySelector('.downloads-view .task-card')), await p.evaluate(() => location.hash));
    const took = await p.evaluate(() => window.__KT_GO__('/find')); ok(`${n}: asked for by the shell while the app runs`, took && await until(p, () => location.hash === '#/find' && !!document.querySelector('.find-view')), [took, ...await where(p)]); await p.done(n);
  });
  // (Put back on starting — Android's return, or a video that was open —: the place is what is on the screen, so the page
  // put back is not shown again under the downloads' own address.)
  for (const [name, o] of [['a place Android brings back', { revived: { revived: true, go: null }, store: { 'kt.tmp.place': { at: Date.now(), paths: ['/', '/space'], tabs: [], y: 0, body: 0 } } }], ['the page a video was open over, brought back', { store: { 'kt.tmp.playerFrom': { hash: '#/space', at: Date.now(), scroll: 0, paths: ['/', '/space'], tabs: [] } } }]]) await part(name, async (n) => {
    const p = await open(o); ok(`${n}: on the screen`, await until(p, () => location.hash === '#/space' && !!document.querySelector('.space-view')), await where(p)); await p.evaluate(() => { location.hash = '#/settings'; }); await until(p, () => !!document.querySelector('.settings-view'), null, 20000);
    await p.evaluate(() => { location.hash = '#/'; }); ok(`${n}: left for another tab, then the downloads: the downloads`, await until(p, () => !!document.querySelector('.downloads-view .task-card') && !document.querySelector('.space-view')), await where(p)); await p.done(n);
  });
  await part('a page opened by its address', async (n) => {
    const p = await open({}, '#/settings'); ok(`${n}: Settings drawn`, await until(p, () => !!document.querySelector('.settings-view') && !document.querySelector('.view.frame'), null, 20000), await where(p));
    await until(p, () => !!window.__back); await p.evaluate(() => window.__back({ canGoBack: false })); ok(`${n}: Back goes to the downloads`, await until(p, () => /^#?\/?$/.test(location.hash) && !!document.querySelector('.downloads-view .task-card')), await p.evaluate(() => location.hash)); await p.done(n);
  });
  // ---------- Undo
  const removeIt = async (p) => { await p.waitForSelector('.task-card'); await p.click('.task-card', { button: 'right' }); await p.click('.select-bar .icon-btn[data-icon="trash"]'); await p.waitForSelector('.sheet .remove-files'); await p.click('.sheet .btn.primary.danger'); };
  await part('a download removed', async (n) => {
    const p = await open({}); await removeIt(p); ok(`${n}: gone from the list, Undo offered`, await until(p, () => !document.querySelector('.task-card') && !!document.querySelector('.undo-snack .toast-act')));
    await p.click('.undo-snack .toast-act'); ok(`${n}: Undo brings it back, nothing removed`, await until(p, () => !!document.querySelector('.task-card')) && !(await p.evaluate(() => window.__removed.length))); await p.done(n);
  });
  await part('a download removed, Undo\'s own file missing', async (n) => { gone = /^chunk-undo-/; const p = await open({}); await removeIt(p); await p.waitForTimeout(1500); const st = await p.evaluate(() => [document.querySelectorAll('.task-card').length, window.__removed.length]); gone = null; ok(`${n}: the row comes back and nothing is removed`, st[0] === 1 && st[1] === 0, st); await p.done(n, false); });
  // ---------- themes
  for (const [id, pc] of [['frost', false], ['washi', true], ['neon-night', false]]) await part(`the theme «${id}» chosen earlier`, async (n) => {
    const p = await open({ pc, settings: { theme: id, themeChosen: true, uiMode: 'dark' } }); ok(`${n}: in force`, await until(p, (t) => document.documentElement.dataset.theme === t && !!document.querySelector('.task-card') && !('themeWait' in document.documentElement.dataset), id)); await p.waitForTimeout(300);
    const looks = await p.evaluate(() => window.__looks); ok(`${n}: the page never shown in another look`, looks.length === 1 && looks[0] === `${id}|glass`, looks); await p.done(n);
  });
  await part('the main theme', async (n) => { const p = await open({}); await p.waitForSelector('.task-card'); await p.waitForTimeout(300); const looks = await p.evaluate(() => window.__looks); ok(`${n}: shown at once, no wait`, looks.length === 1 && looks[0] === 'classic|', looks); await p.done(n); });
  await part('«Use Frost» on the note', async (n) => { const p = await open({ store: { 'kt.mainThemeNote': { theme: 'frost' } } }); await p.click('.main-note .toast-act', { timeout: 10000 }); ok(`${n}: Frost laid on`, await until(p, () => document.documentElement.dataset.theme === 'frost' && !!document.documentElement.dataset.glass)); await p.done(n); });
  // ---------- a remote aria2
  await part('a remote aria2', async (n) => { const p = await open({ pc: true, settings: { aria2: { url: `${base}jsonrpc`, secret: '', use: true } } }); await p.evaluate(() => { window.__seen = []; new MutationObserver(() => { for (const x of document.querySelectorAll('.task-card .task-name')) if (!window.__seen.includes(x.textContent)) window.__seen.push(x.textContent); }).observe(document, { subtree: true, childList: true }); }); ok(`${n}: its downloads are the list`, await until(p, () => [...document.querySelectorAll('.task-card')].some((x) => /on-the-nas/.test(x.textContent)))); const seen = await p.evaluate(() => window.__seen); ok(`${n}: this device's never shown in their place`, !seen.some((x) => /ubuntu/.test(x)), seen); await p.done(n); });
  // ---------- profiles
  await part('a first start', async (n) => { const p = await open({ settings: { hideUnreleased: true } }); await p.waitForSelector('.task-card'); ok(`${n}: the registry is made, the old setting moved into the first profile's home`, await until(p, () => { const r = JSON.parse(localStorage.getItem('kt.profiles') ?? 'null'); return r?.list.length === 1 && r.active === 'p1' && JSON.parse(localStorage.getItem('kt.home.layout') ?? '{}').hideUnreleased === true; })); await p.done(n); });
  await part('a profile deleted in an earlier run', async (n) => {
    const reg = { v: 1, active: 'p1', ask: false, next: 3, list: [{ id: 'p1', name: 'Ada', color: 0, glyph: 0, created: 1 }, { id: 'p2', name: 'Bo', color: 1, glyph: 1, created: 2, gone: { at: 3, session: 'before' } }] };
    const p = await open({ store: { 'kt.profiles': reg, 'kt.p.p2.tv.seen': '{}', 'kt.tv.seen': '{"a":1}' } }); await p.waitForSelector('.task-card'); ok(`${n}: its stores emptied, the other's kept`, await until(p, () => localStorage.getItem('kt.p.p2.tv.seen') === null && JSON.parse(localStorage.getItem('kt.profiles')).list.length === 1) && (await p.evaluate(() => localStorage.getItem('kt.tv.seen'))) === '{"a":1}'); await p.done(n);
  });
  // ---------- a fault with nothing else there
  await part('a fault with every later file missing', async (n) => { gone = /./; const p = await open({}); await p.waitForSelector('.task-card'); await p.waitForTimeout(1500); const was = await p.evaluate(() => { void Promise.reject(new Error('the drawer is stuck')); return window.__rejected; }); const told = await until(p, () => /the drawer is stuck/.test(document.querySelector('.toast')?.textContent ?? ''), null, 3000); await p.waitForTimeout(1500); const now = await p.evaluate(() => window.__rejected); gone = null; ok(`${n}: told, and not again and again`, told && now - was <= 3, { told, was, now }); await p.done(n, false); });
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
