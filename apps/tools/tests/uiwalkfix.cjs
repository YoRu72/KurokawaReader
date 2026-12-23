// node tests/uiwalkfix.cjs [en|ar] — the UI walk's phone faults, on a stubbed Android phone (412x860): Settings › Other
// Kurokawa apps keeps the other app's words wide with its buttons under them; the + menu opens with no item cut at its
// top; a torrent's Files keep each name wide, their chips spaced, their boxes the app's round tick (48 px to tap) and
// the folder crumb's icon in view; TV & Movies says why a list failed in the interface's language (not «Failed to
// fetch»); Files with no storage shows a card with Try again, not a spinner for ever; the accent colour's reset sits
// beside its swatch. No real site is contacted: every outside request is refused.
const { chromium, devices } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const LANGS = process.argv.includes('ar') ? ['ar'] : process.argv.includes('en') ? ['en'] : ['en', 'ar'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const INIT = ([lang, longName]) => {
  const now = Date.now(); const F = (i, p, size, done) => ({ index: i, path: p, size, done, priority: 1 });
  const dir = '[Made Up] Lantern Keeper (01-12)';
  const tasks = [{ id: 't', kind: 'torrent', name: longName, source: { magnet: 'magnet:?xt=urn:btih:' + 'd'.repeat(40) }, dir: '/sdcard/Download', state: 'downloading', done: 3.1e9, total: 14e9, downSpeed: 4.2e6, upSpeed: 1.1e5, peers: 23, seeds: 41,
    files: Array.from({ length: 6 }, (_, i) => F(i, `${dir}/[Made Up] Lantern Keeper - ${String(i + 1).padStart(2, '0')} [1080p].mkv`, 1.2e9, i < 2 ? 1.2e9 : i === 2 ? 0.7e9 : 0)).concat([F(6, `${dir}/Extras/NCOP.mkv`, 1e8, 0)]), addedAt: now - 3600e3, engine: 'native' }];
  try {
    localStorage.setItem('kr.lang', lang);
    if (!sessionStorage.getItem('init')) { sessionStorage.setItem('init', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'files', 'video', 'courses'], settingsLayout: 'tabs' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
  } catch { /* none */ }
  const api = {
    addListener: async () => ({ remove() {} }), list: async () => ({ tasks }), defaultDir: async () => ({ dir: '/sdcard/Download' }), freeSpace: async () => ({ free: 5e10, total: 1.28e11 }),
    // (No storage answers — Files' no-storage case; the catalogue unreachable while the phone says it is online.)
    filesRoots: async () => ({ roots: [] }), httpRequest: async () => { throw new TypeError('Failed to fetch'); },
  };
  const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
};

(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const ctx = await br.newContext({ ...devices['Pixel 7'], viewport: { width: 412, height: 860 }, screen: { width: 412, height: 860 }, deviceScaleFactor: 1 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort('blockedbyclient').catch(() => {}));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(INIT, [lang, '[Made Up] Lantern Keeper (01-12) [1080p] [Batch] [Dual Audio] [Extra Long Name]']);
    await p.goto(base + '/#/'); await p.waitForSelector('.view', { timeout: 15000 }); await sleep(600);
    const go = async (hash, ms = 1200) => { await p.evaluate((x) => { location.hash = x; }, hash); await sleep(ms); };
    const L = `[${lang}]`;

    // ui-walk-1: the other app's row
    await go('#/settings/apps'); await p.waitForSelector('.app-row', { timeout: 15000 }).catch(() => undefined);
    const app = await p.evaluate(() => { const r = document.querySelector('.app-row'); if (!r) return null; const g = r.querySelector('.grow').getBoundingClientRect(); const a = r.querySelector('.app-actions'); const ar = a.getBoundingClientRect(); const btns = [...a.children].map((b) => b.getBoundingClientRect()); return { grow: g.width, overlap: !(ar.top >= g.bottom - 1 || ar.bottom <= g.top + 1 || ar.left >= g.right || ar.right <= g.left), inside: btns.every((b) => b.left >= -1 && b.right <= innerWidth + 1), n: btns.length }; });
    ok(`${L} other app: its words at least 200 px wide`, app && app.grow >= 200, app);
    ok(`${L} other app: buttons clear of its words and on the screen`, app && app.n > 0 && !app.overlap && app.inside, app);

    // ui-walk-2: the + menu
    await go('#/'); await p.click('.fab'); await p.waitForSelector('.fab-menu .fab-item'); await sleep(700);
    const fab = await p.evaluate(() => { const m = document.querySelector('.fab-menu'); const box = m.closest('.sheet-body').getBoundingClientRect(); const all = [...m.querySelectorAll('.fab-item')].map((c) => c.getBoundingClientRect()); return { cut: all.filter((b) => b.top < box.top - 1).length, n: all.length, firstIn: all[0].top >= box.top - 1 && all[0].bottom <= box.bottom + 1, wide: all.every((b) => b.left >= 0 && b.right <= innerWidth) }; });
    ok(`${L} + menu: «Link or magnet» in view and no item cut at its top`, fab.n >= 10 && fab.cut === 0 && fab.firstIn && fab.wide, fab);
    await p.keyboard.press('Escape'); await sleep(300);

    // ui-walk-3/4/5/8: a torrent's Files
    await go('#/task/t'); await p.evaluate(() => { const d = document.querySelector('details.kt-files'); if (d) d.open = true; }); await sleep(500);
    const files = await p.evaluate(() => {
      const mains = [...document.querySelectorAll('.kt-files-list .kt-file .kt-file-main')].map((e) => Math.round(e.getBoundingClientRect().width));
      const chips = [...document.querySelectorAll('.kt-files-states > .chip')].map((c) => c.getBoundingClientRect()); const gaps = chips.slice(1).map((c, i) => Math.round(Math.abs(c.left - chips[i].right) < Math.abs(chips[i].left - c.right) ? Math.abs(c.left - chips[i].right) : Math.abs(chips[i].left - c.right)));
      const box = document.querySelector('.kt-file-box'); const br = box.getBoundingClientRect();
      const crumb = document.querySelector('.kt-files-crumbs .chip'); const cr = crumb.getBoundingClientRect(); const sv = crumb.querySelector('svg').getBoundingClientRect(); const nm = crumb.querySelector('.crumb-name');
      return { mains, display: getComputedStyle(document.querySelector('.kt-files-states')).display, gaps, box: { app: getComputedStyle(box).appearance, w: br.width, h: br.height }, crumb: { svgIn: sv.left >= cr.left - 0.5 && sv.right <= cr.right + 0.5, ell: nm && getComputedStyle(nm).textOverflow, clipped: nm && nm.scrollWidth > nm.clientWidth } };
    });
    ok(`${L} files: every name at least 200 px wide`, files.mains.length >= 3 && files.mains.every((w) => w >= 200), files.mains);
    ok(`${L} files: the filter chips a row with gaps`, files.display === 'flex' && files.gaps.every((g) => g >= 6), files);
    ok(`${L} files: the box is the app's round tick, 48 px`, files.box.app === 'none' && files.box.w >= 48 && files.box.h >= 48, files.box);
    ok(`${L} files: the crumb keeps its folder icon, its long name ends in an ellipsis`, files.crumb.svgIn && files.crumb.ell === 'ellipsis' && files.crumb.clipped, files.crumb);

    // ui-walk-6: TV & Movies with the catalogue unreachable
    await go('#/tv', 3000);
    const tv = await p.evaluate(() => document.querySelector('.view').innerText);
    const cut = lang === 'ar' ? 'انقطع الاتصال' : 'The connection dropped';
    ok(`${L} TV: no raw «Failed to fetch»; the reason in the interface's words`, !/Failed to fetch/.test(tv) && tv.includes(cut), tv.slice(0, 300));

    // ui-walk-7: Files with no storage
    await go('#/files', 2500);
    const fl = await p.evaluate(() => ({ spin: !!document.querySelector('.files-body .spinner'), card: !!document.querySelector('.files-list .files-state-retry, .fx-stores .fx-say .btn') }));
    ok(`${L} Files: no storage → a card with Try again, no spinner left`, !fl.spin && fl.card, fl);

    // ui-walk-9: the accent colour's row
    await go('#/settings/player/appearance', 1800);
    const acc = await p.evaluate(() => { const c = document.querySelector('input[type=color]'); if (!c) return null; const b = c.parentElement.querySelector('.btn'); const r1 = c.getBoundingClientRect(), r2 = b.getBoundingClientRect(); return { same: Math.abs((r1.top + r1.bottom) / 2 - (r2.top + r2.bottom) / 2) < 4, w: r2.width }; });
    ok(`${L} accent colour: the reset beside the swatch, as wide as its words`, acc && acc.same && acc.w < 220, acc);

    ok(`${L} no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})();
