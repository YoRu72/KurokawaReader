// node tests/dlpopover.cjs [en|ar]: the Downloads place's count and a computer's quick list (D12). On a stubbed computer
// (1280×800): the rail's Downloads item counts the downloads not over (under way, waiting, paused); a right-click opens the
// quick list beside the sidebar — at most eight rows, those under way first, pause/cancel on them, Show in folder/Remove
// on finished ones —, Pause reaches the engine, Escape shuts it, «See all» goes to the page; a hover opens it too. On a
// stubbed phone: the count on the bottom bar's Downloads. No network.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const DIST = path.join(__dirname, '..', 'dist'); const lang = process.argv[2] || 'en'; const SHOTS = process.env.KT_SHOTS;
const srv = http.createServer((q, r) => { let p = q.url.split('?')[0]; if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0, async () => {
  let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
  const b = await chromium.launch(); const errs = [];
  const fixture = ({ lang, kind }) => {
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); window.__calls = []; const now = Date.now();
    const mk = (id, name, state, done, total, ago) => ({ id, kind: 'http', name, source: { url: 'https://x/' + name }, dir: '/d', state, done, total, downSpeed: state === 'downloading' ? 2e6 : 0, upSpeed: 0, files: [], addedAt: now - ago * 60e3, engine: 'native' });
    const tasks = [mk('a', 'Frieren - 07.mkv', 'downloading', 4e8, 1.4e9, 1), mk('b', 'Song.mp3', 'paused', 2e6, 8e6, 2), mk('c', 'Lecture.webm', 'queued', 0, 0, 3)];
    for (let i = 0; i < 9; i++) tasks.push(mk('d' + i, `Done file ${i}.zip`, 'done', 1e6, 1e6, 10 + i));
    tasks.push(mk('f', 'Broken.iso', 'failed', 0, 5e8, 40));
    if (kind === 'pc') window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => tasks, onTasks: (cb) => { cb(tasks); return () => {}; }, defaultDir: async () => '/home/u/Downloads', pause: async (id) => { window.__calls.push(['pause', id]); } }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
    else { const plugin = new Proxy({ addListener: () => ({ remove() {} }), list: async () => ({ tasks }) }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
  };
  const base = `http://127.0.0.1:${srv.address().port}/`;
  // ---- computer
  { const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    await p.addInitScript(fixture, { lang, kind: 'pc' }); await p.goto(base + '#/settings'); await p.waitForSelector('.nav-rail [data-dest="downloads"] .dl-n', { timeout: 15000 }).catch(() => {});
    const n = await p.$eval('.nav-rail [data-dest="downloads"]', (e) => e.querySelector('.dl-n')?.textContent ?? '').catch(() => '');
    ok('rail count: under way, waiting and paused (3)', /^(3|٣)$/.test(n), n);
    await p.click('.nav-rail [data-dest="downloads"]', { button: 'right' }); await p.waitForSelector('.dl-popover .dlp-row', { timeout: 8000 }).catch(() => {});
    const pop = await p.evaluate(() => { const el = document.querySelector('.dl-popover'); if (!el) return null; const r = el.getBoundingClientRect(); const rail = document.querySelector('.nav-rail').getBoundingClientRect(); return { rows: [...el.querySelectorAll('.dlp-row')].map((x) => x.dataset.id), acts: [...el.querySelectorAll('.dlp-row')].map((x) => x.querySelectorAll('.dlp-acts button').length), beside: document.documentElement.dir === 'rtl' ? r.right <= rail.left + 1 : r.left >= rail.right - 1, inView: r.top >= 0 && r.bottom <= innerHeight + 1 }; });
    ok('right-click: the quick list, eight rows, those under way first', pop && pop.rows.length === 8 && pop.rows.slice(0, 3).join() === 'a,b,c', pop);
    ok('beside the sidebar, on screen', pop && pop.beside && pop.inView, pop);
    ok('row actions: two each (pause/resume + cancel; folder + remove)', pop && pop.acts.every((k) => k === 2), pop?.acts);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `dlpopover-pc-${lang}.png`) });
    await p.click('.dlp-row[data-id="a"] .dlp-acts button >> nth=0'); await p.waitForTimeout(200);
    ok('Pause reaches the engine', (await p.evaluate(() => window.__calls)).some((c) => c[0] === 'pause' && c[1] === 'a'), await p.evaluate(() => window.__calls));
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    ok('Escape shuts it', !(await p.$('.dl-popover')));
    await p.hover('.nav-rail [data-dest="downloads"]'); await p.waitForSelector('.dl-popover', { timeout: 3000 }).catch(() => {});
    ok('a hover opens it too', !!(await p.$('.dl-popover')));
    await p.click('.dl-popover .dlp-all'); await p.waitForTimeout(300);
    ok('«See all»: the Downloads page, the list shut', !(await p.$('.dl-popover')) && /^#\/?$/.test(await p.evaluate(() => location.hash || '#/')), await p.evaluate(() => location.hash));
    await ctx.close(); }
  // ---- phone
  { const ctx = await b.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    await p.addInitScript(fixture, { lang, kind: 'phone' }); await p.goto(base + '#/'); await p.waitForSelector('.bottom-nav [data-dest="downloads"] .dl-n', { timeout: 15000 }).catch(() => {});
    const n = await p.$eval('.bottom-nav [data-dest="downloads"]', (e) => e.querySelector('.dl-n')?.textContent ?? '').catch(() => '');
    ok('phone bar count (3)', /^(3|٣)$/.test(n), n);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `dlcount-phone-${lang}.png`), clip: { x: 0, y: 800, width: 412, height: 100 } });
    await ctx.close(); }
  ok('no page errors', !errs.length, errs);
  await b.close(); srv.close(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
});
